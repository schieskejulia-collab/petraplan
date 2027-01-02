import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, appendFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { createSapSandboxTransport, captureSapSandboxMetadata, SAP_SANDBOX_SERVICE } from './sap-sandbox-transport.mjs';
import { sealOrderCapture } from './sap-metadata-seal.mjs';
import { createSapEvidenceReader, verifySapCoverageEvidence, canonicalSapJson } from '../frontend/mobile-app/.bridge-test-build/bridge-sap-coverage-proof.js';
import { adaptSapOrderSnapshots } from '../frontend/mobile-app/.bridge-test-build/bridge-sap-snapshot-adapter.js';
import { assessUnverifiedSourceAdmission } from '../frontend/mobile-app/.bridge-test-build/bridge-source-admission.js';
import { sapCatalogueEdmxSha256 } from '../frontend/mobile-app/.bridge-test-build/bridge-sap-catalogue-v1.js';

export const reviewedMetadataSha256 = '8806ce73bb22dfa48b305a122fc305bb5d16098723278e61be085278046ddf2d';
const digest = value => createHash('sha256').update(value).digest('hex');
const code = error => /^[A-Z_]{1,80}$/.test(error?.message ?? '') ? error.message : 'ORDER_OBSERVATION_FAILED';

/** Fixed order 1; reviewed metadata binding; observation only, never canonical use. */
export async function observeOneOrder({ apiKey, fetchImpl = globalThis.fetch, runId = 'constructed', commit = 'constructed' }) {
  const base = createSapSandboxTransport({ apiKey, order: '1', fetchImpl });
  const responses = [];
  const transport = async (url, snapshotHeader) => {
    const response = await base(url, snapshotHeader);
    if (response.body.includes(apiKey)) throw new Error('CREDENTIAL_ECHO_REJECTED');
    responses.push({ method: 'GET', requestUrl: url, responseUrl: response.url, status: response.status,
      contentType: response.contentType, receivedAt: new Date().toISOString(), body: response.body, bodySha256: digest(response.body) });
    return response;
  };
  const bundle = { kind: 'sap_one_order_private_bundle_v1', order: '1', workflowRun: runId, codeCommit: commit,
    metadata: null, profile: null, readerPublicKey: null, capture: null, observations: null, responses };
  const summary = { kind: 'sap_one_order_observation_v1', status: 'blocked', reason: null,
    sourceMetadataMatched: false, requestedOrderCount: 1, observedHeaderCount: 0, observedItemCount: 0,
    receiptSignatureVerifiedAtCapture: false, readerKeyTrust: 'run_local_self_check',
    coverage: 'unproven', amountComparison: 'not_comparable', semanticMapping: 'UNRESOLVED',
    structurallyReadable: false, canonicalUseBlocked: true,
    originalsPreserved: false, unmodelledFieldObservations: 0, issueCounts: {}, releaseAuthority: 'none', writePolicy: 'forbidden' };
  try {
    const reviewBytes = readFileSync(new URL('../docs/evidence/sap-metadata-comparison-summary-2026-12-03.json', import.meta.url));
    const review = JSON.parse(reviewBytes);
    if (review.sourceHashes.original !== sapCatalogueEdmxSha256 || review.sourceHashes.current !== reviewedMetadataSha256 || !review.exactByteExplanation.restoredOriginalByteIdentical) throw new Error('METADATA_REVIEW_BINDING_INVALID');
    bundle.metadata = await captureSapSandboxMetadata(transport);
    if (bundle.metadata.bodySha256 !== reviewedMetadataSha256) throw new Error('REVIEWED_METADATA_CHANGED');
    summary.sourceMetadataMatched = true;
    // Controlled read profile accepts only this reviewed schema for observations.
    // Extra fields stay preserved and unmodelled; no business or snapshot approval.
    const profile = {
      id: 'sap-sandbox-order-one-observation-v1', version: '1', origin: 'https://sandbox.api.sap.com',
      servicePath: new URL(SAP_SANDBOX_SERVICE).pathname,
      sourceScope: 'sap-sandbox:order-one:reviewed-metadata-' + reviewedMetadataSha256,
      catalogueEdmxSha256: sapCatalogueEdmxSha256,
      contractReference: 'docs/sap-one-order-observation.md', maxAgeMs: 300000, maxPages: 100,
      consistency: { kind: 'unproven' }, sourceMetadataSha256: reviewedMetadataSha256,
      metadataReviewSha256: digest(reviewBytes), extensionPolicy: 'preserve_unmodelled_block_canonical',
    };
    bundle.profile = profile;
    const pair = await crypto.subtle.generateKey('Ed25519', false, ['sign', 'verify']);
    const publicJwk = await crypto.subtle.exportKey('jwk', pair.publicKey);
    const keyId = 'run-local-reader';
    bundle.readerPublicKey = { keyId, jwk: publicJwk, sha256: digest(canonicalSapJson(publicJwk)), trust: 'run_local_self_check' };
    const read = createSapEvidenceReader(profile, keyId, pair.privateKey, transport);
    const capture = await read('1', 'expanded_single');
    bundle.capture = capture;
    // Trust is provisioned in this job, not accepted from uploaded evidence.
    const trust = { keys: new Map([[keyId, pair.publicKey]]), keyProfiles: new Map([[keyId, [profile.id]]]), profiles: new Map([[profile.id, profile]]) };
    const verified = await verifySapCoverageEvidence(capture.batch, capture.evidence, trust);
    if (verified.status !== 'verified' || verified.canCompare) throw new Error('OBSERVATION_VERIFICATION_FAILED');
    summary.receiptSignatureVerifiedAtCapture = true;
    const observations = adaptSapOrderSnapshots(capture.batch, { coverage: verified.proof });
    bundle.observations = observations;
    summary.observedHeaderCount = observations.headers.length;
    summary.observedItemCount = observations.items.length;
    summary.structurallyReadable = observations.structurallyReadable;
    summary.originalsPreserved = canonicalSapJson(observations.sourceSnapshot) === canonicalSapJson(capture.batch);
    summary.unmodelledFieldObservations = [...observations.headers, ...observations.items].reduce((n, row) => n + row.unmodelledFields.length, 0);
    for (const issue of observations.issues) summary.issueCounts[issue.code] = (summary.issueCounts[issue.code] ?? 0) + 1;
    summary.coverage = observations.orders[0]?.coverage ?? 'unproven';
    summary.amountComparison = observations.orders[0]?.amountComparison ?? 'not_comparable';
    if (observations.headers.length !== 1 || !summary.originalsPreserved || observations.releaseAuthority !== 'none' || observations.writePolicy !== 'forbidden') throw new Error('OBSERVATION_INVARIANT_FAILED');
    if (!observations.structurallyReadable) throw new Error('SOURCE_STRUCTURE_BLOCKED');
    summary.status = 'observed';
  } catch (error) { summary.reason = code(error); }
  const admission = assessUnverifiedSourceAdmission({ kind: 'sap', origin: 'sap_sandbox_run_local',
    adapterVersion: bundle.observations?.adapterVersion ?? 'sap-order-snapshot-v3',
    evidenceReferences: responses.map(r => 'sha256:' + r.bodySha256) });
  bundle.admission = admission;
  // Only booleans and fixed codes in the public summary. Signed retrieval alone
  // is never a verified business source or authorisation to persist a case.
  summary.sourceIdentityVerified = admission.gate.sourceIdentityVerified;
  summary.caseCreationAllowed = admission.gate.caseCreationAllowed;
  summary.claimDraft = admission.gate.claimDraft;
  summary.releaseAllowed = admission.gate.releaseAllowed;
  summary.adapterReadyForReadIntrospection = admission.contract.readyForReadIntrospection;
  bundle.summary = summary;
  return { bundle, summary };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    // Do not make any live request unless a private capture destination exists.
    if (!process.env.SAP_ORDER_ENCRYPTED_OUT) throw new Error('PRIVATE_CAPTURE_DESTINATION_REQUIRED');
    const { bundle, summary } = await observeOneOrder({ apiKey: process.env.SAP_SANDBOX_API_KEY, runId: process.env.GITHUB_RUN_ID, commit: process.env.GITHUB_SHA });
    const body = canonicalSapJson(bundle);
    if (Buffer.byteLength(body) > 14_000_000) throw new Error('PRIVATE_CAPTURE_LIMIT');
    const envelope = sealOrderCapture({ body, bodySha256: digest(body) }, readFileSync(new URL('./fixtures/sap-metadata-recipient-public.pem', import.meta.url), 'utf8'));
    writeFileSync(process.env.SAP_ORDER_ENCRYPTED_OUT, JSON.stringify(envelope), { mode: 0o600, flag: 'wx' });
    const output = JSON.stringify({ ...summary, bundleSha256: digest(body), readerPublicKeySha256: bundle.readerPublicKey?.sha256 ?? null, encryptedCaptureWritten: true });
    if (output.includes(process.env.SAP_SANDBOX_API_KEY)) throw new Error('REPORT_REJECTED');
    console.log('SAP_ONE_ORDER_OBSERVATION ' + output);
    if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, 'Single-order observation; no raw business values published. No canonical release.\n\n```json\n' + output + '\n```\n');
    if (summary.status !== 'observed') process.exitCode = 1;
  } catch (error) { console.error(code(error)); process.exitCode = 1; }
}
