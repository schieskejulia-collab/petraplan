import { assessAdapterContract } from './bridge-adapter-contract.js';
import { observeSourceStructure } from './bridge-source-observation.js';
import { adaptSapOrderSnapshots, type SapRowObservation, type SapSnapshotSource } from './bridge-sap-snapshot-adapter.js';
import { proposeStinoDinoBridgeHandoff } from './bridge-edifact/stinodino-bridge-handoff.mjs';

// Local export inspection, NOT a source connection or an ingestion endpoint.
// Real source authentication, coverage, semantics and persistence stay separate.
export const localSourceLimits = { sap: 1024 * 1024, edifact: 256 * 1024 } as const;
export type LocalSourceKind = keyof typeof localSourceLimits;
export type LocalSourceInput =
  | { kind: 'sap'; headers: Uint8Array<ArrayBuffer>; items?: Uint8Array<ArrayBuffer> }
  | { kind: 'edifact'; message: Uint8Array<ArrayBuffer> };

type Receipt = { role: 'headers' | 'items' | 'message'; sha256: string; bytes: number };
type Observation = { locator: string; field: string; rawValue: unknown; state: 'candidate_only' };
type Finding = { code: string; location: string; kind: string };
export type LocalSourceInspection = {
  kind: LocalSourceKind;
  adapterVersion: string;
  files: Receipt[];
  observationCount: number;
  observations: Observation[];
  findings: Finding[];
  structure: ReturnType<typeof observeSourceStructure>;
  contract: ReturnType<typeof assessAdapterContract>;
  parseState: 'BLOCKED' | 'OBSERVATIONS_ONLY';
  gate: {
    sourceIdentityVerified: false;
    caseCreationAllowed: false;
    canonicalRecord: null;
    candidateConfirmation: 'not_confirmed';
    claimDraft: 'not_created';
    decisionSnapshot: 'not_created';
    releaseAllowed: false;
    persisted: false;
    writePolicy: 'forbidden';
  };
};

export function checkLocalSourceSize(kind: LocalSourceKind, bytes: number) {
  if (!Number.isSafeInteger(bytes) || bytes < 1 || bytes > localSourceLimits[kind]) {
    throw new Error(kind === 'sap' ? 'SAP: je Datei 1 Byte bis 1 MiB.' : 'EDIFACT: 1 Byte bis 256 KiB.');
  }
}

async function readSource(kind: LocalSourceKind, role: Receipt['role'], source: Uint8Array<ArrayBuffer>) {
  checkLocalSourceSize(kind, source.byteLength);
  // Copy to prevent changes to the caller's buffer while WebCrypto awaits.
  const bytes = new Uint8Array(source);
  let text: string;
  try { text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes); }
  catch { throw new Error('Nur gültiges UTF-8 für diese lokale Vorprüfung.'); }
  if (text.startsWith('\uFEFF') || text.includes('\u0000')) throw new Error('BOM oder NUL ist in diesem begrenzten Eingangsvertrag nicht unterstützt.');
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  const sha256 = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
  return { text, receipt: { role, sha256, bytes: bytes.byteLength }, ref: 'sha256:' + sha256 };
}

// Only constrain resource consumption; this does not become a second SAP parser.
function jsonSource(text: string): unknown {
  let payload: unknown;
  try { payload = JSON.parse(text); }
  catch { throw new Error('Die Datei enthält kein lesbares JSON. SAP-OData-Collection erwartet.'); }
  const stack: Array<{ value: unknown; depth: number }> = [{ value: payload, depth: 0 }];
  let seen = 0;
  while (stack.length) {
    const { value, depth } = stack.pop()!;
    if (++seen > 50000 || depth > 32) throw new Error('JSON-Struktur überschreitet die lokale Prüfgrenze.');
    if (typeof value === 'number' && (!Number.isFinite(value) || (Number.isInteger(value) && !Number.isSafeInteger(value)))) {
      throw new Error('Nicht sicher darstellbarer JSON-Zahlenwert; SAP-Originaldezimaltexte verwenden.');
    }
    if (value !== null && typeof value === 'object') {
      for (const child of Object.values(value)) stack.push({ value: child, depth: depth + 1 });
    }
  }
  return payload;
}

function sapObservations(rows: SapRowObservation[], fields: readonly string[]): Observation[] {
  return rows.flatMap(row => fields.flatMap(field => {
    if (!Object.hasOwn(row.values, field)) return [];
    return [{ locator: row.reference + '#' + row.fieldPaths[field], field,
      rawValue: row.values[field], state: 'candidate_only' as const }];
  }));
}

export async function inspectLocalSource(input: LocalSourceInput): Promise<LocalSourceInspection> {
  const files: Receipt[] = [];
  let adapterVersion: string;
  let observations: Observation[];
  let findings: Finding[];
  let structure: ReturnType<typeof observeSourceStructure>;
  let parseState: LocalSourceInspection['parseState'];
  let refs: string[];
  if (input.kind === 'sap') {
    const [heads, items] = await Promise.all([
      readSource('sap', 'headers', input.headers),
      input.items === undefined ? undefined : readSource('sap', 'items', input.items),
    ]);
    files.push(heads.receipt);
    if (items) files.push(items.receipt);
    refs = [heads.ref, ...(items ? [items.ref] : [])];
    // No browser-provided source identity, coverage receipt or business rules.
    const headers: SapSnapshotSource = { sourceScope: 'unverified-local-export', reference: heads.ref,
      payload: jsonSource(heads.text), status: 'received' };
    const separate: SapSnapshotSource | undefined = items ? {
      sourceScope: 'unverified-local-export', reference: items.ref,
      payload: jsonSource(items.text), status: 'received',
    } : undefined;
    const adapted = adaptSapOrderSnapshots({ headers, ...(separate ? { items: separate } : {}) });
    adapterVersion = adapted.adapterVersion;
    observations = [
      ...sapObservations(adapted.headers, ['SalesOrder', 'SoldToParty', 'TotalNetAmount', 'TransactionCurrency']),
      ...sapObservations(adapted.items, ['SalesOrder', 'SalesOrderItem', 'Material', 'RequestedQuantity',
        'RequestedQuantityUnit', 'NetAmount', 'TransactionCurrency']),
    ];
    findings = adapted.issues.map(issue => ({ code: issue.code,
      location: (issue.source === 'headers' ? heads.ref : issue.source === 'items' ? (items?.ref ?? heads.ref) : 'batch') + '#' + issue.path,
      kind: issue.kind }));
    structure = observeSourceStructure({ headers: headers.payload, ...(separate ? { items: separate.payload } : {}) });
    parseState = adapted.structurallyReadable ? 'OBSERVATIONS_ONLY' : 'BLOCKED';
  } else if (input.kind === 'edifact') {
    const file = await readSource('edifact', 'message', input.message);
    files.push(file.receipt); refs = [file.ref];
    // The existing fixture-limited handoff is authoritative for segment shape.
    const handoff = proposeStinoDinoBridgeHandoff(file.text, { sourceId: file.ref });
    adapterVersion = 'stinodino-readonly-proof-v1';
    observations = handoff.candidates.map(item => ({
      locator: item.address, field: 'QTY ' + item.qualifier,
      // Preserve source text/unit, not Number conversion as a business value.
      rawValue: { rawValue: item.rawValue, rawUnit: item.rawUnit }, state: item.claimStatus,
    }));
    findings = handoff.findings.map(item => ({ code: item.code,
      location: typeof item.segment === 'number' ? file.ref + '#segment-' + item.segment : file.ref,
      kind: item.state }));
    structure = observeSourceStructure(handoff.candidates);
    parseState = handoff.ingestionState === 'BLOCKED' ? 'BLOCKED' : 'OBSERVATIONS_ONLY';
  } else {
    throw new Error('Unbekannter Adapter.');
  }
  const contract = assessAdapterContract({
    sourceAddress: refs[0], sourceIdentity: 'unverified-local-export', sourceIdentityVerified: false,
    adapterKind: input.kind === 'sap' ? 'sap' : 'other',
    adapterName: input.kind === 'sap' ? 'sap-order-snapshot' : 'stinodino',
    adapterVersion, accessMode: 'read_only',
    metadataDiscovery: 'unknown', capabilityDiscovery: 'unknown',
    errorSemantics: 'unknown', emptyResultSemantics: 'unknown', portability: 'unknown',
    selfDescription: { tablesOrCollections: 'unknown', fields: 'unknown', dataTypes: 'unknown',
      nullability: 'unknown', precisionAndScale: 'unknown' },
    evidenceReferences: refs,
  });
  return { kind: input.kind, adapterVersion, files, observations, observationCount: observations.length,
    findings, structure, contract, parseState,
    gate: { sourceIdentityVerified: false, caseCreationAllowed: false, canonicalRecord: null,
      candidateConfirmation: 'not_confirmed', claimDraft: 'not_created', decisionSnapshot: 'not_created',
      releaseAllowed: false, persisted: false, writePolicy: 'forbidden' } };
}
