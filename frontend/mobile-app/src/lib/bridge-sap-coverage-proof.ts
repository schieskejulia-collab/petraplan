import type { SapSnapshotBatch } from "./bridge-sap-snapshot-adapter.js";
import { sapCatalogueEdmxSha256 } from "./bridge-sap-catalogue-v1.js";

/** Server-owned configuration. Never populate this from uploaded evidence. */
export type SapReadProfile = {
  id: string;
  version: string;
  origin: string;
  servicePath: string;
  sourceScope: string;
  catalogueEdmxSha256: string;
  contractReference: string;
  maxAgeMs: number;
  maxPages: number;
  consistency:
    | { kind: "unproven" }
    | { kind: "atomic_expansion"; contractReference: string }
    | { kind: "snapshot_header"; name: string; contractReference: string };
};
export type SapReadReceipt = {
  method: "GET";
  requestUrl: string;
  responseUrl: string;
  status: number;
  contentType: string;
  receivedAt: string;
  body: string;
  bodySha256: string;
  snapshotToken: string | null;
};
export type SapSignedEvidence = { keyId: string; payload: string; signature: string };
export type SapEvidenceTrust = {
  /** Accepted reader public keys, provisioned outside the uploaded batch. */
  keys: ReadonlyMap<string, CryptoKey>;
  keyProfiles: ReadonlyMap<string, readonly string[]>;
  profiles: ReadonlyMap<string, SapReadProfile>;
};
type Capture = {
  version: 1;
  profileId: string;
  profileDigest: string;
  order: string;
  mode: "expanded" | "expanded_single" | "separate";
  issuedAt: string;
  receipts: SapReadReceipt[];
  batchDigest: string;
};
export type SapReadTransport = (url: string, snapshotHeader?: string) => Promise<{
  url: string; status: number; body: string; contentType: string; snapshotToken: string | null;
}>;
export type SapRowOrigin = { reference: string; path: string };
export type SapCoverageResolution = {
  order: string;
  reference: string;
  canCompare: boolean;
  headerOrigins: SapRowOrigin[];
  itemOrigins: SapRowOrigin[];
};
declare const verifiedBrand: unique symbol;
export type VerifiedSapCoverage = { readonly [verifiedBrand]: true };
type Grant = {
  binding: string; expiresAt: number; resolution: SapCoverageResolution;
  stillTrusted: () => boolean;
};
const grants = new WeakMap<object, Grant>();
const encoder = new TextEncoder();
const MAX_BODY = 10_000_000;
const MAX_TOTAL_BODY = 20_000_000;
const plain = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === "object" && !Array.isArray(value);
const requireThat: (condition: unknown, reason: string) => asserts condition = (condition, reason) => {
  if (!condition) throw new Error(reason);
};

/** Canonical JSON binding; no getters/prototypes supplied by network JSON. */
export function canonicalSapJson(value: unknown): string {
  const ancestors = new Set<object>();
  function sort(item: unknown, depth: number): unknown {
    requireThat(depth <= 64, "JSON_DEPTH_LIMIT");
    if (item === null || typeof item === "string" || typeof item === "boolean") return item;
    if (typeof item === "number") { requireThat(Number.isFinite(item), "NON_JSON_NUMBER"); return item; }
    requireThat(typeof item === "object" && item !== null, "NON_JSON_VALUE");
    requireThat(!ancestors.has(item), "CYCLIC_JSON");
    requireThat(Array.isArray(item) || Object.getPrototypeOf(item) === Object.prototype || Object.getPrototypeOf(item) === null, "NON_JSON_PROTOTYPE");
    ancestors.add(item);
    const result = Array.isArray(item) ? item.map(child => sort(child, depth + 1)) : Object.fromEntries(
      Object.keys(item).sort().filter(key => (item as Record<string, unknown>)[key] !== undefined)
        .map(key => [key, sort((item as Record<string, unknown>)[key], depth + 1)]),
    );
    ancestors.delete(item);
    return result;
  }
  return JSON.stringify(sort(value, 0));
}
const digest = async (value: string) => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(value))))
  .map(byte => byte.toString(16).padStart(2, "0")).join("");
const encodeSignature = (bytes: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(bytes)));
const decodeSignature = (value: string) => Uint8Array.from(atob(value), character => character.charCodeAt(0));

function profileCheck(profile: SapReadProfile) {
  requireThat(profile && typeof profile.id === "string" && profile.id.length > 0 && typeof profile.version === "string" && profile.version.length > 0, "PROFILE_ID_MISSING");
  const origin = new URL(profile.origin);
  requireThat(origin.protocol === "https:" && origin.origin === profile.origin && !origin.username && !origin.password, "PROFILE_ORIGIN_INVALID");
  requireThat(/^\/[A-Za-z0-9_/-]+$/.test(profile.servicePath) && !profile.servicePath.endsWith("/") && !profile.servicePath.includes("//"), "PROFILE_PATH_INVALID");
  requireThat(profile.sourceScope && profile.contractReference, "PROFILE_CONTRACT_MISSING");
  requireThat(profile.catalogueEdmxSha256 === sapCatalogueEdmxSha256, "PROFILE_CATALOGUE_MISMATCH");
  requireThat(Number.isSafeInteger(profile.maxPages) && profile.maxPages > 0 && profile.maxPages <= 100, "PAGE_LIMIT_INVALID");
  requireThat(Number.isSafeInteger(profile.maxAgeMs) && profile.maxAgeMs > 0 && profile.maxAgeMs <= 86400000, "AGE_LIMIT_INVALID");
  requireThat(["unproven", "atomic_expansion", "snapshot_header"].includes(profile.consistency.kind), "CONSISTENCY_RULE_INVALID");
  if (profile.consistency.kind !== "unproven") requireThat(profile.consistency.contractReference, "CONSISTENCY_CONTRACT_MISSING");
  if (profile.consistency.kind === "snapshot_header") {
    requireThat(/^[a-z0-9-]+$/.test(profile.consistency.name) && !/authorization|cookie|api-key/.test(profile.consistency.name), "SNAPSHOT_HEADER_INVALID");
  }
}
function paths(profile: SapReadProfile, order: string, mode: Capture["mode"]) {
  requireThat(/^[A-Za-z0-9_-]{1,10}$/.test(order), "ORDER_SCOPE_INVALID");
  const root = profile.origin + profile.servicePath;
  const entity = `${root}/A_SalesOrder('${order}')`;
  const expanded = new URL(`${root}/A_SalesOrder`);
  expanded.searchParams.set("$filter", `SalesOrder eq '${order}'`);
  expanded.searchParams.set("$expand", "to_Item");
  const singleExpanded = new URL(entity);
  singleExpanded.searchParams.set("$expand", "to_Item");
  return { headers: mode === "expanded" ? expanded.href : mode === "expanded_single" ? singleExpanded.href : entity, items: entity + "/to_Item" };
}
function checkUrl(url: string, profile: SapReadProfile, pathname: string, continuation = false) {
  const parsed = new URL(url);
  requireThat(parsed.origin === profile.origin && parsed.pathname === pathname && !parsed.username && !parsed.password && !parsed.hash, "RECEIPT_SCOPE_INVALID");
  requireThat(!/[{}]/.test(decodeURIComponent(parsed.pathname)) && !Array.from(parsed.searchParams.keys()).some(key => /^(api_?key|access_token|authorization)$/i.test(key)), "REQUEST_SCOPE_INVALID");
  // This version supports opaque skiptoken continuation only. Other paging
  // dialects need their own reviewed profile/implementation, not a guessed URL.
  if (continuation) requireThat(Array.from(parsed.searchParams.keys()).length === 1 && parsed.searchParams.has("$skiptoken") && (parsed.searchParams.get("$skiptoken")?.length ?? 0) > 0, "CONTINUATION_QUERY_UNSUPPORTED");
}
function rootOf(receipt: SapReadReceipt) {
  const parsed: unknown = JSON.parse(receipt.body);
  requireThat(plain(parsed) && plain(parsed.d), "INVALID_RECEIPT_JSON");
  return parsed.d;
}
function countOf(collection: Record<string, unknown>): bigint | null {
  if (!Object.hasOwn(collection, "__count")) return null;
  requireThat(typeof collection.__count === "string" && /^\d{1,20}$/.test(collection.__count), "INVALID_RECEIPT_COUNT");
  return BigInt(collection.__count);
}

/** Reconstructs exactly the batch a configured reader may attest. */
async function derive(profile: SapReadProfile, capture: Capture): Promise<{ batch: SapSnapshotBatch; canCompare: boolean; expiresAt: number }> {
  profileCheck(profile);
  requireThat(capture.version === 1 && capture.profileId === profile.id && capture.profileDigest === await digest(canonicalSapJson(profile)), "PROFILE_BINDING_MISMATCH");
  requireThat(capture.mode === "expanded" || capture.mode === "expanded_single" || capture.mode === "separate", "CAPTURE_MODE_INVALID");
  const expected = paths(profile, capture.order, capture.mode);
  requireThat(Array.isArray(capture.receipts) && capture.receipts.length > 0 && capture.receipts.length <= profile.maxPages + 1, "RECEIPT_LIMIT");
  requireThat(capture.receipts.reduce((total, receipt) => total + (typeof receipt.body === "string" ? encoder.encode(receipt.body).byteLength : MAX_TOTAL_BODY + 1), 0) <= MAX_TOTAL_BODY, "BODY_LIMIT");
  const now = Date.now();
  const issued = Date.parse(capture.issuedAt);
  requireThat(Number.isFinite(issued) && issued <= now + 5000 && now - issued <= profile.maxAgeMs, "EVIDENCE_EXPIRED_OR_FUTURE");
  let expiresAt = issued + profile.maxAgeMs;
  let previousTime = -Infinity;
  for (const receipt of capture.receipts) {
    requireThat(receipt.method === "GET" && receipt.status === 200 && typeof receipt.body === "string" && encoder.encode(receipt.body).byteLength <= MAX_BODY, "RECEIPT_FAILED");
    requireThat(/^application\/(?:[a-z0-9.+-]+\+)?json(?:\s*;|$)/i.test(receipt.contentType), "RESPONSE_CONTENT_TYPE_INVALID");
    requireThat(receipt.responseUrl === receipt.requestUrl, "REDIRECT_OR_RESPONSE_SCOPE_MISMATCH");
    requireThat(receipt.bodySha256 === await digest(receipt.body), "RECEIPT_BYTES_MISMATCH");
    const time = Date.parse(receipt.receivedAt);
    requireThat(Number.isFinite(time) && time >= previousTime && time <= issued && now - time <= profile.maxAgeMs, "RECEIPT_TIME_INVALID");
    expiresAt = Math.min(expiresAt, time + profile.maxAgeMs);
    previousTime = time;
  }
  const first = capture.receipts[0];
  requireThat(first.requestUrl === expected.headers, "HEADER_REQUEST_MISMATCH");
  checkUrl(first.requestUrl, profile, new URL(expected.headers).pathname);
  const firstRoot = rootOf(first);
  if (capture.mode === "expanded") {
    const headerCount = countOf(firstRoot);
    requireThat(headerCount === null || headerCount === 1n, "HEADER_COUNT_MISMATCH");
  }
  const header = capture.mode === "expanded" ? (Array.isArray(firstRoot.results) && firstRoot.results.length === 1 ? firstRoot.results[0] : null) : firstRoot;
  requireThat(plain(header) && header.SalesOrder === capture.order, "HEADER_ORDER_MISMATCH");
  requireThat(!Object.hasOwn(firstRoot, "__next"), "HEADER_SCOPE_NOT_CLOSED");
  const headerRef = `sha256:${first.bodySha256}`;
  const batch: SapSnapshotBatch = { headers: {
    sourceScope: profile.sourceScope, reference: headerRef, status: "received",
    payload: capture.mode === "expanded" ? JSON.parse(first.body) : { d: { results: [header] } },
    receipts: [first], rowOrigins: [{ reference: headerRef, path: capture.mode === "expanded" ? "/d/results/0" : "/d" }],
  } };
  let rows: unknown[] = [];
  if (capture.mode !== "separate") {
    requireThat(capture.receipts.length === 1 && plain(header.to_Item) && Array.isArray(header.to_Item.results) && !Object.hasOwn(header.to_Item, "__deferred"), "EXPANSION_SHAPE_INVALID");
    requireThat(!Object.hasOwn(header.to_Item, "__next"), "EXPANDED_PAGING_REQUIRES_SEPARATE_READ");
    rows = header.to_Item.results;
    const count = countOf(header.to_Item);
    requireThat(count === null || count === BigInt(rows.length), "ITEM_COUNT_MISMATCH");
  } else {
    requireThat(capture.receipts.length >= 2 && (!Object.hasOwn(header, "to_Item") || (plain(header.to_Item) && Object.hasOwn(header.to_Item, "__deferred") && !Object.hasOwn(header.to_Item, "results"))), "SEPARATE_READ_SHAPE_INVALID");
    const origins: SapRowOrigin[] = [];
    let next: string | null = expected.items;
    let count: bigint | null = null;
    const seen = new Set<string>();
    for (const receipt of capture.receipts.slice(1)) {
      requireThat(next !== null && receipt.requestUrl === next && !seen.has(next), "PAGING_CHAIN_MISMATCH");
      checkUrl(next, profile, new URL(expected.items).pathname, next !== expected.items);
      seen.add(next);
      const collection = rootOf(receipt);
      requireThat(Array.isArray(collection.results), "INVALID_ITEM_COLLECTION");
      const pageCount = countOf(collection);
      requireThat(pageCount === null || count === null || pageCount === count, "COUNT_CHANGED");
      if (pageCount !== null) count = pageCount;
      for (let index = 0; index < collection.results.length; index++) {
        rows.push(collection.results[index]);
        origins.push({ reference: `sha256:${receipt.bodySha256}`, path: `/d/results/${index}` });
      }
      if (Object.hasOwn(collection, "__next")) {
        requireThat(typeof collection.__next === "string" && collection.__next.length > 0, "INVALID_NEXT_LINK");
        next = new URL(collection.__next, receipt.requestUrl).href;
      } else next = null;
    }
    requireThat(next === null, "PAGING_CHAIN_OPEN");
    requireThat(count === null || count === BigInt(rows.length), "ITEM_COUNT_MISMATCH");
    const itemReceipts = capture.receipts.slice(1);
    batch.items = {
      sourceScope: profile.sourceScope, reference: `sha256:${await digest(canonicalSapJson(itemReceipts.map(receipt => receipt.bodySha256)))}`,
      status: "received", requestedSalesOrders: [capture.order], payload: { d: { results: rows } },
      receipts: itemReceipts, rowOrigins: origins,
    };
  }
  requireThat(rows.length <= 10000, "ROW_LIMIT");
  const keys = new Set<string>();
  for (const row of rows) {
    requireThat(plain(row) && row.SalesOrder === capture.order && typeof row.SalesOrderItem === "string" && row.SalesOrderItem.trim().length > 0, "ITEM_ORDER_OR_KEY_INVALID");
    requireThat(!keys.has(row.SalesOrderItem), "DUPLICATE_ITEM_KEY");
    keys.add(row.SalesOrderItem);
  }
  // The new single-entity mode has no accepted comparison guarantee yet.
  let canCompare = profile.consistency.kind === "atomic_expansion" && capture.mode === "expanded";
  if (profile.consistency.kind === "snapshot_header" && capture.mode !== "expanded_single") {
    const snapshot = first.snapshotToken;
    canCompare = typeof snapshot === "string" && snapshot.length > 0 && capture.receipts.every(receipt => receipt.snapshotToken === snapshot);
  }
  return { batch, canCompare, expiresAt };
}

/** Outbound transport uses no redirects and never records authorization headers. */
const defaultTransport: SapReadTransport = async (url, snapshotHeader) => {
  const response = await fetch(url, { method: "GET", headers: { Accept: "application/json" }, redirect: "error", cache: "no-store", signal: AbortSignal.timeout(15000) });
  const stream = response.body?.getReader();
  requireThat(stream, "RESPONSE_BODY_MISSING");
  const chunks: Uint8Array[] = [];
  let length = 0;
  while (true) {
    const part = await stream.read();
    if (part.done) break;
    length += part.value.byteLength;
    if (length > MAX_BODY) { await stream.cancel(); throw new Error("BODY_LIMIT"); }
    chunks.push(part.value);
  }
  const bytes = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  // Fatal UTF-8 decoding with BOM preservation makes re-encoding lossless.
  // This binds decoded HTTP representation bytes, not compressed wire packets.
  const body = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
  return { url: response.url, status: response.status, contentType: response.headers.get("content-type") ?? "", body, snapshotToken: snapshotHeader ? response.headers.get(snapshotHeader) : null };
};

/** Provision only inside a trusted reader. Injected transports are privileged code. */
export function createSapEvidenceReader(configuration: SapReadProfile, keyId: string, signingKey: CryptoKey, transport: SapReadTransport = defaultTransport) {
  const profile = structuredClone(configuration);
  profileCheck(profile);
  requireThat(signingKey.algorithm.name === "Ed25519" && signingKey.type === "private" && signingKey.usages.includes("sign"), "READER_KEY_INVALID");
  return async (order: string, mode: Capture["mode"] = "expanded"): Promise<{ batch: SapSnapshotBatch; evidence: SapSignedEvidence }> => {
    const expected = paths(profile, order, mode);
    const receipts: SapReadReceipt[] = [];
    async function read(url: string) {
      checkUrl(url, profile, new URL(receipts.length === 0 ? expected.headers : expected.items).pathname, receipts.length > 1);
      const received = await transport(url, profile.consistency.kind === "snapshot_header" ? profile.consistency.name : undefined);
      requireThat(typeof received.body === "string" && encoder.encode(received.body).byteLength <= MAX_BODY, "BODY_LIMIT");
      const receipt: SapReadReceipt = { method: "GET", requestUrl: url, responseUrl: received.url, status: received.status, contentType: received.contentType, receivedAt: new Date().toISOString(), body: received.body, bodySha256: await digest(received.body), snapshotToken: received.snapshotToken };
      requireThat(receipt.status === 200 && receipt.responseUrl === url, "RECEIPT_FAILED_OR_REDIRECTED");
      receipts.push(receipt);
      requireThat(receipts.reduce((total, item) => total + encoder.encode(item.body).byteLength, 0) <= MAX_TOTAL_BODY, "BODY_LIMIT");
      return receipt;
    }
    await read(expected.headers);
    if (mode === "separate") {
      const seen = new Set<string>();
      let next: string | null = expected.items;
      while (next !== null) {
        requireThat(receipts.length <= profile.maxPages && !seen.has(next), "PAGING_LIMIT_OR_LOOP");
        seen.add(next);
        const receipt = await read(next);
        const root = rootOf(receipt);
        if (Object.hasOwn(root, "__next")) {
          requireThat(typeof root.__next === "string" && root.__next.length > 0, "INVALID_NEXT_LINK");
          next = new URL(root.__next, receipt.requestUrl).href;
        } else next = null;
      }
    }
    const capture: Capture = { version: 1, profileId: profile.id, profileDigest: await digest(canonicalSapJson(profile)), order, mode, issuedAt: new Date().toISOString(), receipts, batchDigest: "" };
    const { batch } = await derive(profile, capture);
    capture.batchDigest = await digest(canonicalSapJson(batch));
    const payload = canonicalSapJson(capture);
    requireThat(payload.length <= 30_000_000, "EVIDENCE_SIZE_LIMIT");
    const signature = await crypto.subtle.sign("Ed25519", signingKey, encoder.encode(payload));
    return { batch, evidence: { keyId, payload, signature: encodeSignature(signature) } };
  };
}

export async function verifySapCoverageEvidence(batch: SapSnapshotBatch, evidence: unknown, trust: SapEvidenceTrust): Promise<
  { status: "verified"; proof: VerifiedSapCoverage; canCompare: boolean } | { status: "rejected"; reason: string }
> {
  try {
    requireThat(plain(evidence) && typeof evidence.keyId === "string" && typeof evidence.payload === "string" && evidence.payload.length <= 30_000_000 && typeof evidence.signature === "string" && evidence.signature.length <= 256, "EVIDENCE_SHAPE_INVALID");
    const keyId = evidence.keyId;
    const key = trust.keys.get(keyId);
    requireThat(key && key.algorithm.name === "Ed25519" && key.type === "public", "UNTRUSTED_READER_KEY");
    requireThat(await crypto.subtle.verify("Ed25519", key, decodeSignature(evidence.signature), encoder.encode(evidence.payload)), "EVIDENCE_SIGNATURE_INVALID");
    const capture = JSON.parse(evidence.payload) as Capture;
    const profile = trust.profiles.get(capture.profileId);
    requireThat(profile, "UNTRUSTED_SERVICE_PROFILE");
    requireThat(trust.keyProfiles.get(keyId)?.includes(profile.id), "READER_PROFILE_NOT_AUTHORIZED");
    const profileBinding = canonicalSapJson(profile);
    const { batch: reconstructed, canCompare, expiresAt } = await derive(profile, capture);
    const binding = canonicalSapJson(batch);
    requireThat(capture.batchDigest === await digest(binding) && binding === canonicalSapJson(reconstructed), "BATCH_BINDING_MISMATCH");
    const proof = Object.freeze({}) as VerifiedSapCoverage;
    const resolution: SapCoverageResolution = {
      order: capture.order, reference: `sha256:${await digest(evidence.payload)}`, canCompare,
      headerOrigins: reconstructed.headers.rowOrigins ?? [], itemOrigins: reconstructed.items?.rowOrigins ?? [],
    };
    grants.set(proof, { binding, expiresAt, resolution, stillTrusted: () => trust.keys.get(keyId) === key && trust.keyProfiles.get(keyId)?.includes(profile.id) === true && canonicalSapJson(trust.profiles.get(capture.profileId)) === profileBinding });
    return { status: "verified", proof, canCompare };
  } catch (error) {
    // Error messages are static codes, never URLs, response bodies or credentials.
    const message = error instanceof Error ? error.message : "EVIDENCE_INVALID";
    return { status: "rejected", reason: /^[A-Z_]+$/.test(message) ? message : "EVIDENCE_INVALID" };
  }
}

/** Runtime capability cannot be forged by JSON. Persist signed evidence, reverify after restart. */
export function resolveSapCoverage(proof: unknown, batch: SapSnapshotBatch): SapCoverageResolution | null {
  try {
    if (!plain(proof)) return null;
    const grant = grants.get(proof);
    if (!grant || Date.now() > grant.expiresAt || !grant.stillTrusted() || grant.binding !== canonicalSapJson(batch)) return null;
    return structuredClone(grant.resolution);
  } catch { return null; }
}
