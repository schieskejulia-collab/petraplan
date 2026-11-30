import { z } from "zod";

/** A view of an existing run, deliberately independent of any evaluation/release code. */
export const archivedReportByteLimit = 2 * 1024 * 1024;
const sha256 = z.string().regex(/^[a-f0-9]{64}$/);
const index = z.number().int().min(0).max(9999);
const text = z.string().max(4000);
const rowSchema = z.object({
  index, path: text, sourceScope: text, reference: text,
  values: z.record(z.unknown()), fieldPaths: z.record(text),
  key: z.array(text).max(10).nullable(), structurallyValid: z.boolean(),
}).passthrough();
const issueSchema = z.object({
  kind: z.enum(["structure", "coverage", "catalogue", "meaning"]),
  code: text, source: z.enum(["headers", "items", "batch"]), path: text,
  blockingForCanonicalUse: z.literal(true),
});
const orderSchema = z.object({
  headerIndex: index, salesOrder: text.nullable(),
  candidateItemIndices: z.array(index).max(10000),
  relationStatus: z.enum(["candidate_only", "ambiguous", "unavailable"]),
  itemLoadState: z.enum(["not_loaded", "deferred", "not_requested", "failed", "invalid", "scope_mismatch", "ambiguous", "partial", "none_observed", "observed", "loaded_empty", "loaded_in_declared_scope"]),
  coverage: z.enum(["unproven", "partial", "caller_declared_complete"]),
  amountComparison: z.enum(["not_comparable", "observed_equal", "observed_different"]),
  itemNetScaledSum: text.nullable(),
});
const sourceSchema = z.object({
  sourceScope: text, reference: text,
  payload: z.object({ d: z.object({ results: z.array(z.unknown()).max(10000) }).passthrough() }).passthrough(),
}).passthrough();
const schema = z.object({
  runId: z.string().min(1).max(300),
  completedAt: z.string().datetime({ offset: true }),
  runType: text,
  implementationCommitReportedByPackage: z.string().regex(/^[a-f0-9]{40}$/),
  frozenSourceHashes: z.record(sha256), inputHashes: z.record(sha256),
  result: z.object({
    adapterVersion: z.literal("sap-order-snapshot-v1"),
    catalogueVersion: text, catalogueEdmxSha256: sha256,
    catalogueBinding: z.literal("compiled_catalogue_not_live_metadata"),
    sourceSnapshot: z.object({ headers: sourceSchema, items: sourceSchema.optional() }).passthrough(),
    headers: z.array(rowSchema).max(10000), items: z.array(rowSchema).max(10000),
    orders: z.array(orderSchema).max(10000), issues: z.array(issueSchema).max(50000),
    structurallyReadable: z.boolean(), canonicalRecord: z.null(),
    semanticMapping: z.literal("UNRESOLVED"), sourceIdentityVerified: z.literal(false),
    releaseAuthority: z.literal("none"), writePolicy: z.literal("forbidden"),
  }).passthrough(),
}).passthrough();

export type ArchivedSapReport = z.infer<typeof schema>;
export type ArchivedRow = z.infer<typeof rowSchema>;
export type ArchivedIssue = z.infer<typeof issueSchema>;
export type ArchivedOrder = z.infer<typeof orderSchema>;

function inconsistent(): never {
  throw new Error("Der Bericht ist widersprüchlich: Zeilen, Fundstellen oder Zähler passen nicht zu den enthaltenen Originaldaten.");
}

function sameJson(left: unknown, right: unknown): boolean {
  if (Object.is(left, right)) return true;
  if (left === null || right === null || typeof left !== "object" || typeof right !== "object") return false;
  if (Array.isArray(left) || Array.isArray(right)) {
    return Array.isArray(left) && Array.isArray(right) && left.length === right.length
      && left.every((value, i) => sameJson(value, right[i]));
  }
  const a = left as Record<string, unknown>, b = right as Record<string, unknown>;
  return Object.keys(a).length === Object.keys(b).length
    && Object.keys(a).every(key => Object.hasOwn(b, key) && sameJson(a[key], b[key]));
}

export function parseArchivedSapReport(raw: string): ArchivedSapReport {
  if (new TextEncoder().encode(raw).byteLength > archivedReportByteLimit) {
    throw new Error("Der Prüfbericht ist zu groß. Erlaubt sind höchstens 2 MiB.");
  }
  let decoded: unknown;
  try { decoded = JSON.parse(raw); }
  catch { throw new Error("Die Datei enthält kein lesbares JSON. Bitte die ursprüngliche JSON-Berichtsdatei öffnen."); }
  const parsed = schema.safeParse(decoded);
  if (!parsed.success) {
    throw new Error("Das ist kein unterstützter archivierter SAP-Adapterlauf. Quelldaten, Lösungsschlüssel und Kontrollauswertungen sind eigene Dokumente.");
  }
  const report = parsed.data;
  const result = report.result;
  for (const source of ["headers", "items"] as const) {
    const rows = result[source];
    const original = result.sourceSnapshot[source]?.payload.d.results ?? [];
    const seen = new Set<number>();
    for (const row of rows) {
      if (seen.has(row.index) || row.path !== `/d/results/${row.index}` || row.index >= original.length
        || !sameJson(row.values, original[row.index])) inconsistent();
      seen.add(row.index);
    }
  }
  const headerIndices = new Set(result.headers.map(row => row.index));
  const itemIndices = new Set(result.items.map(row => row.index));
  const orderIndices = new Set<number>();
  for (const order of result.orders) {
    if (!headerIndices.has(order.headerIndex) || orderIndices.has(order.headerIndex)
      || order.candidateItemIndices.some(i => !itemIndices.has(i))) inconsistent();
    orderIndices.add(order.headerIndex);
  }
  for (const issue of result.issues) {
    if (issue.source === "batch") {
      if (issue.path !== "") inconsistent();
      continue;
    }
    if (issue.path !== "" && !/^\/d\/(?:__count|__next)$/.test(issue.path)) {
      const match = /^\/d\/results\/(0|[1-9]\d*)(?:\/(?:[^~/]|~[01])*)*$/.exec(issue.path);
      const originalCount = result.sourceSnapshot[issue.source]?.payload.d.results.length ?? 0;
      if (!match || Number(match[1]) >= originalCount) inconsistent();
    }
  }
  const summary = report.summary;
  if (summary && typeof summary === "object" && !Array.isArray(summary)) {
    const counts = summary as Record<string, unknown>;
    for (const [key, expected] of Object.entries({ headers: result.headers.length, items: result.items.length, orders: result.orders.length, issueCount: result.issues.length })) {
      if (Object.hasOwn(counts, key) && counts[key] !== expected) inconsistent();
    }
  }
  return report;
}

export function issueWithinRow(issue: ArchivedIssue, source: "headers" | "items", row: ArchivedRow): boolean {
  return issue.source === source && (issue.path === row.path || issue.path.startsWith(`${row.path}/`));
}

/** Equality is a display grouping, never a new confirmed relationship. */
export function rowsForHeader(report: ArchivedSapReport, header: ArchivedRow): ArchivedRow[] {
  const key = header.values.SalesOrder;
  return typeof key === "string" && key.length > 0
    ? report.result.items.filter(row => row.values.SalesOrder === key)
    : [];
}

export function issuesForHeader(report: ArchivedSapReport, header: ArchivedRow): ArchivedIssue[] {
  const items = rowsForHeader(report, header);
  return report.result.issues.filter(issue => issueWithinRow(issue, "headers", header)
    || items.some(row => issueWithinRow(issue, "items", row)));
}

/** Own properties only: absent, null, false, zero and empty string remain distinct. */
export function originalAtIssue(report: ArchivedSapReport, issue: ArchivedIssue): { present: boolean; value?: unknown } {
  if (issue.source === "batch") return { present: false };
  let value: unknown = report.result.sourceSnapshot[issue.source]?.payload;
  for (const token of issue.path.split("/").slice(1)) {
    const key = token.replaceAll("~1", "/").replaceAll("~0", "~");
    if (value === null || typeof value !== "object" || !Object.hasOwn(value, key)) return { present: false };
    value = (value as Record<string, unknown>)[key];
  }
  return { present: true, value };
}

export const archivedIssueKinds = {
  structure: "Struktur und Quellvertrag", coverage: "Abdeckung",
  catalogue: "Kataloglücken", meaning: "Bedeutung",
} as const;

const explanations: Record<string, string> = {
  REQUIRED_FIELD_MISSING: "Ein nach dem damaligen Quellvertrag erforderliches Feld fehlt. Ob der fremde Quellvertrag dieses Feld ebenfalls verlangt, ist damit nicht entschieden.",
  INVALID_STRING: "Der gespeicherte Wert erfüllt Typ oder Längengrenze des damaligen Quellkatalogs nicht.",
  ENTITY_TYPE_MISMATCH: "Der Entity-Typ unterscheidet sich vom fest hinterlegten SAP-Profil. Das allein ist kein Geschäftsfehler.",
  FIELD_ABSENT_FROM_CATALOGUE: "Das Original enthält ein Feld, das im damaligen Katalog nicht beschrieben ist. Sein Inhalt bleibt erhalten.",
  INVALID_DECIMAL: "Der Originalwert erfüllt das im Quellkatalog festgelegte Dezimalformat nicht.",
  INVALID_ODATA_DATE: "Das Originaldatum entspricht nicht der vom Adapter erwarteten OData-Darstellung.",
  DUPLICATE_SOURCE_KEY: "Derselbe Quellschlüssel wurde mehrfach beobachtet. Die betroffenen Zeilen bleiben getrennt erhalten.",
  ORPHAN_ITEM: "Für die Positionskennung wurde in den gelieferten Köpfen kein passender Kopf beobachtet.",
  COLLECTION_HAS_NEXT_OR_INVALID_NEXT: "Die Antwort enthält einen Folgeseitenverweis. Die Collection ist damit nicht als vollständig belegt.",
  COLLECTION_COUNT_EXCEEDS_ROWS: "Die gemeldete Gesamtanzahl ist größer als die Zahl der gelieferten Zeilen. Das beschreibt eine Abruflücke.",
  ITEM_COVERAGE_UNPROVEN: "Der Adapter hat für diesen Auftrag keine ausreichende Vollständigkeitsgrundlage verwendet.",
  SEMANTIC_MAPPING_UNCONFIRMED: "Für diesen Lauf ist keine bestätigte fachliche Bedeutungszuordnung hinterlegt.",
  CURRENCY_MISMATCH_OR_MISSING: "Beobachtete Kopf- und Positionswährungen unterscheiden sich oder sind nicht ausreichend angegeben.",
  AMOUNT_DIFFERENCE_REQUIRES_RULE: "Der Adapter beobachtete einen Betragsunterschied; seine fachliche Bewertung benötigt einen bestätigten Regelvertrag.",
};

export function archivedIssueExplanation(code: string): string {
  return Object.hasOwn(explanations, code) ? explanations[code]
    : "Gespeicherte Adaptermeldung. Für diesen Code ist hier keine zusätzliche Erklärung hinterlegt.";
}
