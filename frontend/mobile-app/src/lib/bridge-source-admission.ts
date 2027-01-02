import { assessAdapterContract } from './bridge-adapter-contract.js';

/** Shared admission boundary for observations that are NOT independently authenticated.
 * Even a signed, scope-bounded sandbox capture is not business source identity.
 * No caller-supplied authority, UUID, trust key, semantic approval or write option.
 */
export function assessUnverifiedSourceAdmission(input: {
  kind: 'sap' | 'edifact';
  origin: 'local_export' | 'sap_sandbox_run_local';
  adapterVersion: string;
  evidenceReferences: readonly string[];
}) {
  const refs = input.evidenceReferences.filter(ref => /^sha256:[a-f0-9]{64}$/.test(ref));
  const contract = assessAdapterContract({
    sourceAddress: refs[0] ?? '',
    sourceIdentity: input.origin === 'sap_sandbox_run_local' ? 'unverified-sap-sandbox-reader' : 'unverified-local-export',
    sourceIdentityVerified: false,
    adapterKind: input.kind === 'sap' ? 'sap' : 'other',
    adapterName: input.kind === 'sap' ? 'sap-order-snapshot' : 'stinodino',
    adapterVersion: input.adapterVersion,
    accessMode: 'read_only',
    metadataDiscovery: 'unknown', capabilityDiscovery: 'unknown',
    errorSemantics: 'unknown', emptyResultSemantics: 'unknown', portability: 'unknown',
    selfDescription: { tablesOrCollections: 'unknown', fields: 'unknown', dataTypes: 'unknown',
      nullability: 'unknown', precisionAndScale: 'unknown' },
    evidenceReferences: refs,
  });
  return { contract, gate: {
    sourceIdentityVerified: false,
    caseCreationAllowed: false,
    canonicalRecord: null,
    candidateConfirmation: 'not_confirmed',
    claimDraft: 'not_created',
    decisionSnapshot: 'not_created',
    releaseAllowed: false,
    persisted: false,
    writePolicy: 'forbidden',
  } as const };
}
