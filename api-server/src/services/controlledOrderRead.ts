import { createHash } from 'node:crypto';
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { performance } from 'node:perf_hooks';
import { createOrderValidator, parseReviewJson, type OrderReview } from '#bridge/engine.mjs';
import { createTransferJournal, TransferReadError, TransferProcessingError } from '#bridge/transfer-journal.mjs';
import type { OrderCheckpointScope, OrderCheckpointStore, OrderCheckpointWriter } from './orderCheckpointStore.js';
import { isOrderOperationId } from './orderCheckpointStore.js';
import { checkHttpsReadTarget, isPublicEvidenceAddress, openPinnedHttps, SourceTransportError,
  type ResolvedEvidenceAddress } from './trustedSourceReader.js';

type Profile = {
  id: string; service: string; purpose: 'test-only';
  headers: { collection: string; keys: string[] };
  items: { collection: string; keys: string[] };
  coverage: { assumptions: string[] };
};
export type OrderReadSource = {
  id: string; purpose: 'test-only'; profileId: string; origin: string; servicePath: string;
  credentialEnv: string; allowedActors: string[];
  snapshotHeader: string; snapshotContractReference: string;
  maxPages: number; maxPageBytes: number; maxTotalBytes: number; maxDurationMs: number;
};
export type OrderReadDependencies = {
  resolve(host: string): Promise<ResolvedEvidenceAddress[]>;
  open: typeof openPinnedHttps;
};
export class OrderReadFailure extends Error {
  constructor(readonly code: string) { super(code); }
}
const sha = (v: string | Uint8Array) => createHash('sha256').update(v).digest('hex');
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v));
const object = (v: unknown): v is Record<string, any> => v !== null && typeof v === 'object' && !Array.isArray(v);
const label = (v: unknown): v is string => typeof v === 'string' && /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/.test(v);
const integer = (v: unknown, low: number, high: number): v is number => Number.isInteger(v) && Number(v) >= low && Number(v) <= high;
const freeze = <T>(v: T): T => {
  if (v && typeof v === 'object' && !Object.isFrozen(v)) { Object.freeze(v); Object.values(v).forEach(freeze); }
  return v;
};
const defaults: OrderReadDependencies = {
  resolve: async host => lookup(host, { all: true, verbatim: true }),
  open: openPinnedHttps,
};
function installSource(value: unknown, profiles: Map<string, Profile>): OrderReadSource {
  const fields = ['id', 'purpose', 'profileId', 'origin', 'servicePath', 'credentialEnv', 'allowedActors',
    'snapshotHeader', 'snapshotContractReference', 'maxPages', 'maxPageBytes', 'maxTotalBytes', 'maxDurationMs'];
  if (!object(value) || Object.keys(value).some(k => !fields.includes(k)) || !label(value.id)
    || value.purpose !== 'test-only' || !profiles.has(value.profileId)
    || typeof value.origin !== 'string' || typeof value.servicePath !== 'string'
    || !/^\/[A-Za-z0-9_/-]+\/$/.test(value.servicePath) || value.servicePath.includes('//')
    || !/^PETRAPLAN_ORDER_SOURCE_TOKEN_[A-Z0-9_]{1,64}$/.test(value.credentialEnv)
    || !Array.isArray(value.allowedActors) || !value.allowedActors.length || !value.allowedActors.every(label)
    || new Set(value.allowedActors).size !== value.allowedActors.length
    || !/^x-[a-z0-9-]{1,60}$/.test(value.snapshotHeader) || !label(value.snapshotContractReference)
    || !integer(value.maxPages, 1, 20) || !integer(value.maxPageBytes, 1, 262144)
    || !integer(value.maxTotalBytes, value.maxPageBytes, 524288)
    || !integer(value.maxDurationMs, 10, 60000)) throw Error('INVALID_ORDER_READ_SOURCE');
  const p = profiles.get(value.profileId)!;
  if (!value.servicePath.endsWith('/' + p.service + '/')) throw Error('SOURCE_SERVICE_MISMATCH');
  const url = checkHttpsReadTarget(value.origin + value.servicePath + p.headers.collection, [value.origin]);
  if (new URL(value.origin).origin !== value.origin || url.origin !== value.origin) throw Error('INVALID_SOURCE_ORIGIN');
  return freeze(clone(value)) as OrderReadSource;
}
function pageUrl(raw: string, source: OrderReadSource, profile: Profile, role: 'headers' | 'items', initial: boolean): URL {
  let url: URL;
  try { url = checkHttpsReadTarget(raw, [source.origin]); }
  catch { throw new OrderReadFailure('PAGE_TARGET_NOT_ALLOWED'); }
  if (url.pathname !== source.servicePath + profile[role].collection) throw new OrderReadFailure('PAGE_TARGET_MISMATCH');
  const keys = [...url.searchParams.keys()];
  if (new Set(keys).size !== keys.length || keys.some(k => !['$inlinecount', '$orderby', '$top', '$skiptoken', '$skip'].includes(k))
    || url.searchParams.get('$inlinecount') !== 'allpages' || url.searchParams.get('$top') !== '100'
    || url.searchParams.get('$orderby') !== profile[role].keys.map(k => k + ' asc').join(',')) throw new OrderReadFailure('PAGE_QUERY_MISMATCH');
  const skip = url.searchParams.get('$skip'), token = url.searchParams.get('$skiptoken');
  if (initial ? skip !== null || token !== null : (skip === null) === (token === null))
    throw new OrderReadFailure('PAGE_CONTINUATION_INVALID');
  if (skip !== null && !/^\d{1,12}$/.test(skip)) throw new OrderReadFailure('PAGE_CONTINUATION_INVALID');
  if (token !== null && (!token || token.length > 1024)) throw new OrderReadFailure('PAGE_CONTINUATION_INVALID');
  return url;
}
const firstUrl = (s: OrderReadSource, p: Profile, role: 'headers' | 'items') => {
  const url = new URL(s.origin + s.servicePath + p[role].collection);
  url.searchParams.set('$inlinecount', 'allpages');
  url.searchParams.set('$orderby', p[role].keys.map(k => k + ' asc').join(','));
  url.searchParams.set('$top', '100');
  return url.href;
};

/** Application-owned registry, credentials and authorizer; requests choose only sourceId. */
export function createControlledOrderReader(options: {
  profiles: readonly unknown[];
  sources: readonly unknown[];
  authorize(actor: string, sourceId: string): Promise<boolean>;
  credential(name: string): string | undefined;
  checkpointStore?: OrderCheckpointStore;
}, dependencies: OrderReadDependencies = defaults) {
  if (!object(options) || typeof options.authorize !== 'function' || typeof options.credential !== 'function'
    || !Array.isArray(options.profiles) || !Array.isArray(options.sources) || !options.sources.length || options.sources.length > 20)
    throw Error('INVALID_ORDER_READER');
  if (options.checkpointStore && (typeof options.checkpointStore.create !== 'function'
    || typeof options.checkpointStore.recover !== 'function' || typeof options.checkpointStore.list !== 'function'))
    throw Error('INVALID_CHECKPOINT_STORE');
  const pinnedProfiles = clone(options.profiles), validator = createOrderValidator(pinnedProfiles);
  const profiles = new Map<string, Profile>();
  for (const raw of pinnedProfiles) {
    const p = raw as Profile;
    if (profiles.has(p.id)) throw Error('DUPLICATE_PROFILE');
    profiles.set(p.id, freeze(p));
  }
  const sources = new Map<string, OrderReadSource>();
  for (const raw of options.sources) {
    const source = installSource(raw, profiles);
    if (sources.has(source.id)) throw Error('DUPLICATE_SOURCE');
    sources.set(source.id, source);
  }
  const checkpointScope = (actor: string, source: OrderReadSource): OrderCheckpointScope => ({ actor, sourceId: source.id,
    sourceBindingSha256: sha(JSON.stringify({ source, profile: profiles.get(source.profileId) })) });
  const assertArtifactAccess = async (source: OrderReadSource | undefined, actor: string) => {
    if (!source || !label(actor) || !source.allowedActors.includes(actor)) throw new OrderReadFailure('READ_NOT_AUTHORIZED');
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const permitted = await Promise.race([options.authorize(actor, source.id), new Promise<false>(resolve => {
        timer = setTimeout(() => resolve(false), 5000);
      })]);
      if (!permitted) throw new OrderReadFailure('READ_NOT_AUTHORIZED');
    } catch { throw new OrderReadFailure('READ_NOT_AUTHORIZED'); }
    finally { if (timer) clearTimeout(timer); }
  };
  const artifactSource = async (request: unknown, actor: string, detail: boolean) => {
    if (!object(request) || !label(request.sourceId) || Object.keys(request).some(k => !['sourceId', ...(detail ? ['operationId'] : [])].includes(k))
      || (detail && !isOrderOperationId(request.operationId))) throw new OrderReadFailure('INVALID_RECOVERY_REQUEST');
    const source = sources.get(request.sourceId);
    const authorize = () => assertArtifactAccess(source, actor);
    await authorize();
    if (!options.checkpointStore) throw new OrderReadFailure('CHECKPOINT_RECOVERY_UNAVAILABLE');
    return { source: source!, authorize, store: options.checkpointStore, operationId: request.operationId as string };
  };
  return Object.freeze({
    async listCheckpoints(request: unknown, actor: string) {
      const context = await artifactSource(request, actor, false);
      const result = await context.store.list(checkpointScope(actor, context.source));
      await context.authorize();
      return freeze(clone({ sourceId: context.source.id, ...result, releaseAuthority: 'none', writePolicy: 'forbidden' }));
    },
    async recover(request: unknown, actor: string) {
      const context = await artifactSource(request, actor, true);
      const report = await context.store.recover(checkpointScope(actor, context.source), context.operationId);
      await context.authorize();
      return freeze(clone(report));
    },
    async run(request: unknown, actor: string) {
      const validRequest = object(request) && Object.keys(request).length === 1 && label(request.sourceId);
      const source = validRequest ? sources.get(request.sourceId) : undefined;
      const profile = source ? profiles.get(source.profileId)! : null;
      const journal = createTransferJournal({ sourceKind: 'api_response', scope: 'controlled_test_order_read',
        resources: [{ id: 'headers:1' }, { id: 'items:1' }] });
      const started = performance.now(), authorizationChecks: Array<Record<string, unknown>> = [];
      const network: Array<Record<string, unknown>> = [], requests: Array<Record<string, unknown>> = [];
      const assemblies: Record<string, Array<{ requestId: string; payloadJson: string }>> = { headers: [], items: [] };
      const values: Record<string, Record<string, any>[]> = { headers: [], items: [] };
      let validation: OrderReview | null = null, phase = 'request', failure: string | null = null;
      let totalBytes = 0, snapshotDigest: string | null = null;
      let active = true;
      let checkpointWriter: OrderCheckpointWriter | null = null;
      let checkpointState: 'disabled' | 'not_created' | 'open' | 'closed' | 'failed' = options.checkpointStore ? 'not_created' : 'disabled';
      const checkpointFailed = () => checkpointState === 'failed';
      const remaining = () => {
        const left = (source?.maxDurationMs ?? 30000) - (performance.now() - started);
        if (left <= 0) throw new OrderReadFailure('OPERATION_TIMEOUT');
        return Math.max(1, Math.floor(left));
      };
      const bounded = async <T>(promise: Promise<T>, maxMs = 60000): Promise<T> => {
        let timer: ReturnType<typeof setTimeout> | undefined;
        try { return await Promise.race([promise, new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new OrderReadFailure('OPERATION_TIMEOUT')), Math.min(remaining(), maxMs));
        })]); } finally { if (timer) clearTimeout(timer); }
      };
      const authorize = async () => {
        const tick = performance.now(), at = new Date().toISOString();
        const permitted = Boolean(source && label(actor) && source.allowedActors.includes(actor)
          && await bounded(options.authorize(actor, source.id)));
        authorizationChecks.push({ at, durationMs: performance.now() - tick, permitted, basis: 'server_authorizer' });
        if (!permitted) throw new OrderReadFailure('READ_NOT_AUTHORIZED');
      };
      const checkpoint = async (boundary: string) => {
        if (!checkpointWriter || !active) return;
        try { await checkpointWriter.append(boundary, journal.snapshot()); }
        catch { checkpointState = 'failed'; phase = 'checkpoint'; throw new OrderReadFailure('CHECKPOINT_WRITE_FAILED'); }
        remaining();
      };
      try {
        if (!source || !profile) throw new OrderReadFailure('SOURCE_UNAVAILABLE_OR_REQUEST_INVALID');
        phase = 'authorization';
        await journal.step('initial_authorization', async () => { await authorize(); return { state: 'completed', value: null }; });
        if (options.checkpointStore) {
          phase = 'checkpoint';
          try { checkpointWriter = await options.checkpointStore.create(checkpointScope(actor, source), journal.snapshot()); checkpointState = 'open'; }
          catch { checkpointState = 'failed'; throw new OrderReadFailure('CHECKPOINT_STORAGE_UNAVAILABLE'); }
          remaining();
        }
        phase = 'credential';
        const credential = options.credential(source.credentialEnv);
        if (!credential || credential.length > 8192 || !/^[A-Za-z0-9._~+/-]+=*$/.test(credential)) throw new OrderReadFailure('CREDENTIAL_UNAVAILABLE');
        for (const role of ['headers', 'items'] as const) {
          let url = firstUrl(source, profile, role), reportedCount: string | null = null;
          const seen = new Set<string>();
          for (let page = 1; ; page++) {
            if (page > source.maxPages) throw new OrderReadFailure('PAGE_LIMIT');
            const id = role + ':' + page;
            if (page > 1) journal.plan({ id });
            phase = 'authorization'; await authorize();
            phase = 'page_policy';
            const target = pageUrl(url, source, profile, role, page === 1);
            if (seen.has(target.href)) throw new OrderReadFailure('CONTINUATION_LOOP');
            seen.add(target.href);
            let metadata: Awaited<ReturnType<typeof openPinnedHttps>> | null = null;
            let transportFailure: string | null = null;
            let responseStatus: number | null = null;
            phase = 'receive';
            const receipt = await journal.receive(id, async signal => {
              await checkpoint('receive_started');
              try {
                const addresses = await bounded(dependencies.resolve(target.hostname), 5000);
                if (signal.aborted || !active) throw new OrderReadFailure('OPERATION_TIMEOUT');
                if (!addresses.length || addresses.some(a => ![4, 6].includes(a.family) || isIP(a.address) !== a.family
                  || !isPublicEvidenceAddress(a.address))) throw new OrderReadFailure('DNS_TARGET_NOT_ALLOWED');
                metadata = await dependencies.open({
                  source_url: target.href, media_type: 'application/json', max_bytes: source.maxPageBytes,
                }, addresses[0], { signal, bearerToken: credential, timeoutMs: Math.min(10000, remaining()), snapshotHeader: source.snapshotHeader });
                responseStatus = 200;
                return (async function* () {
                  try {
                    for await (const chunk of metadata!.body) {
                      yield chunk;
                      if (signal.aborted || !active) return;
                      await checkpoint('receive_progress');
                    }
                  }
                  catch (error) {
                    transportFailure = error instanceof SourceTransportError ? error.code : 'TRANSPORT_FAILED';
                    throw new TransferReadError('SOURCE_IO');
                  }
                })();
              } catch (error) {
                transportFailure = error instanceof SourceTransportError || error instanceof OrderReadFailure ? error.code : 'TRANSPORT_FAILED';
                responseStatus = error instanceof SourceTransportError ? error.httpStatus : null;
                if (responseStatus !== null) throw new TransferReadError('HTTP_STATUS', responseStatus);
                throw new TransferReadError('SOURCE_IO');
              }
            }, { timeoutMs: remaining(), maxBytes: source.maxPageBytes });
            await checkpoint('receive_finished');
            // The request URL and page token remain only in the authorized source snapshot.
            const observed = journal.snapshot().resources.find(r => r.id === id)!.attempts.at(-1)!;
            const received = metadata as Awaited<ReturnType<typeof openPinnedHttps>> | null;
            network.push({ resourceId: id, targetSha256: sha(target.href), status: responseStatus,
              tlsPeerSha256: received?.tlsPeerSha256 ?? null, resolvedAddress: received?.resolvedAddress ?? null,
              observedFailure: transportFailure ?? observed.observation?.code ?? null,
              startedAt: observed.startedAt, endedAt: observed.endedAt, durationMs: observed.durationMs });
            if (receipt.state !== 'accepted') throw new OrderReadFailure(checkpointFailed() ? 'CHECKPOINT_WRITE_FAILED' : transportFailure ?? observed.observation?.code ?? 'RECEIVE_FAILED');
            totalBytes += observed.bytesRetained;
            if (totalBytes > source.maxTotalBytes) throw new OrderReadFailure('TOTAL_SIZE_LIMIT');
            phase = 'processing';
            const parsed: any = await journal.process(receipt.attemptId, async bytes => {
              await checkpoint('processing_started');
              if (!received?.snapshotToken) throw new OrderReadFailure('SNAPSHOT_TOKEN_MISSING');
              const tokenDigest = sha(received.snapshotToken);
              if (snapshotDigest !== null && snapshotDigest !== tokenDigest) throw new OrderReadFailure('SNAPSHOT_CHANGED');
              snapshotDigest = tokenDigest;
              let raw: string, payload: any;
              try { raw = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes); }
              catch { throw new TransferProcessingError('INVALID_UTF8'); }
              try { payload = parseReviewJson(raw); } catch { throw new TransferProcessingError('INVALID_JSON'); }
              if (!object(payload?.d) || !Array.isArray(payload.d.results) || payload.d.results.some((r: unknown) => !object(r))
                || typeof payload.d.__count !== 'string' || !/^\d{1,12}$/.test(payload.d.__count))
                throw new OrderReadFailure('INVALID_ODATA_PAGE');
              if (reportedCount !== null && reportedCount !== payload.d.__count) throw new OrderReadFailure('COUNT_CHANGED');
              reportedCount = payload.d.__count;
              if (Object.hasOwn(payload.d, '__next') && (typeof payload.d.__next !== 'string' || !payload.d.__next || !payload.d.results.length))
                throw new OrderReadFailure('INVALID_CONTINUATION');
              assemblies[role].push({ requestId: id, payloadJson: raw });
              requests.push({ id, collection: profile[role].collection, url: target.href, httpStatus: 200,
                recordsReturned: payload.d.results.length, 'd.__count': payload.d.__count,
                'd.__next': payload.d.__next ?? null, storedIn: id, bodySha256: sha(bytes) });
              return { value: payload, recordsObserved: payload.d.results.length };
            });
            await checkpoint('processing_finished');
            values[role].push(...parsed.d.results);
            if (values[role].length > 10000 || BigInt(reportedCount!) < BigInt(values[role].length)) throw new OrderReadFailure('COUNT_MISMATCH');
            if (!Object.hasOwn(parsed.d, '__next')) {
              if (BigInt(reportedCount!) !== BigInt(values[role].length)) throw new OrderReadFailure('COUNT_MISMATCH');
              break;
            }
            url = parsed.d.__next;
          }
        }
        phase = 'authorization'; await authorize();
        phase = 'validation';
        const collection = (role: 'headers' | 'items') => JSON.stringify({ d: { __count: String(values[role].length), results: values[role] } });
        const retrievalJson = JSON.stringify({ service: profile.service, assumptions: profile.coverage.assumptions,
          requests, assemblies, snapshotContractReference: source.snapshotContractReference });
        validation = await journal.step('order_validation', async () => {
          await checkpoint('order_validation_started');
          const value = validator.evaluate({ profileId: profile.id, service: profile.service,
            headersJson: collection('headers'), itemsJson: collection('items'), retrievalJson });
          remaining();
          const covered = value.coverage?.headers.state === 'complete' && value.coverage?.items.state === 'complete';
          return { state: value.contractProblems.length || !covered ? 'restricted' : 'completed', value,
            code: value.contractProblems.length || !covered ? 'CAPTURE_OR_CONTRACT_REJECTED' : 'VALIDATION_RETURNED' };
        });
        await checkpoint('order_validation_finished');
        phase = 'authorization'; await authorize();
      } catch (error) {
        validation = null;
        failure = error instanceof OrderReadFailure || error instanceof TransferProcessingError ? error.code : 'READ_PATH_FAILED';
      } finally { active = false; }
      const trace = journal.finish(failure ? 'failed' : validation?.contractProblems.length ? 'restricted' : 'completed');
      if (checkpointWriter) {
        try {
          await checkpointWriter.append('operation_closed', trace); await checkpointWriter.close();
          if (!checkpointFailed()) checkpointState = 'closed';
        }
        catch {
          try { await checkpointWriter.close(); } catch { /* The failed local storage never becomes a successful receipt. */ }
          checkpointState = 'failed'; validation = null;
          if (failure !== 'READ_NOT_AUTHORIZED') { failure = 'CHECKPOINT_WRITE_FAILED'; phase = 'checkpoint'; }
        }
      }
      if (options.checkpointStore && source && failure !== 'READ_NOT_AUTHORIZED') {
        // Delivery has its own short authorization budget even if the transfer budget expired.
        const tick = performance.now(), at = new Date().toISOString();
        try {
          await assertArtifactAccess(source, actor);
          authorizationChecks.push({ at, durationMs: performance.now() - tick, permitted: true, basis: 'server_authorizer' });
        } catch {
          authorizationChecks.push({ at, durationMs: performance.now() - tick, permitted: false, basis: 'server_authorizer' });
          validation = null; failure = 'READ_NOT_AUTHORIZED'; phase = 'authorization';
        }
      }
      return freeze({
        reportType: 'controlled-order-read-v1', state: failure ? 'blocked' : trace.state === 'completed' ? 'completed' : 'restricted',
        sourceId: source?.id ?? null, sourceConfigSha256: source ? sha(JSON.stringify(source)) : null,
        purpose: 'test-only', releaseAuthority: 'none', writePolicy: 'forbidden',
        failure: failure ? { phase, code: failure, rootCause: 'unknown', dataLossProven: false } : null,
        authorizationChecks: clone(authorizationChecks), network: clone(network),
        consistency: { state: snapshotDigest ? 'token_observed' : 'unobserved', tokenSha256: snapshotDigest,
          contractReference: source?.snapshotContractReference ?? null, guaranteeIndependentlyVerified: false },
        executionTrace: trace, executionTraceSha256: sha(JSON.stringify(trace)), validation,
        checkpoints: { mode: options.checkpointStore ? 'scoped_local_metadata' : 'memory_only', state: checkpointState,
          durableStorageIndependentlyVerified: false },
        limitations: ['OData-v2 two-collection test path only', 'Snapshot guarantee depends on registered source contract',
          'No hosted ERP acceptance, tenant isolation, durable audit log or business release authority'],
      });
    },
  });
}
