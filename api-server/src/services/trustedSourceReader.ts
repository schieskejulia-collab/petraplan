import { createHash } from 'node:crypto';
import { lookup } from 'node:dns/promises';
import { request } from 'node:https';
import { BlockList, isIP } from 'node:net';
import type { TLSSocket } from 'node:tls';

export type TrustedEvidenceSource = {
  id: string;
  source_url: string;
  expected_sha256: string;
  media_type: string;
  max_bytes: number;
  version_reference: string;
};
export type ResolvedEvidenceAddress = { address: string; family: number };
export type RetrievedEvidence = {
  bytes: Buffer;
  mediaType: string;
  resolvedAddress: string;
  tlsPeerSha256: string;
};

const MAX_BYTES = 2 * 1024 * 1024;
const MEDIA_TYPES = new Set(['text/plain','text/markdown','application/json','application/xml','text/xml']);
const blocked4 = new BlockList();
for (const [network, prefix] of [
  ['0.0.0.0',8],['10.0.0.0',8],['100.64.0.0',10],['127.0.0.0',8],
  ['169.254.0.0',16],['172.16.0.0',12],['192.0.0.0',24],['192.0.2.0',24],
  ['192.88.99.0',24],['192.168.0.0',16],['198.18.0.0',15],
  ['198.51.100.0',24],['203.0.113.0',24],['224.0.0.0',4],['240.0.0.0',4],
] as const) blocked4.addSubnet(network,prefix,'ipv4');
const global6 = new BlockList();global6.addSubnet('2000::',3,'ipv6');
const blocked6 = new BlockList();
for (const [network,prefix] of [['2001::',23],['2001:db8::',32],['2002::',16],['3fff::',20]] as const)
  blocked6.addSubnet(network,prefix,'ipv6');

export function isPublicEvidenceAddress(address: string): boolean {
  const family=isIP(address);
  return family===4 ? !blocked4.check(address,'ipv4')
    : family===6 && global6.check(address,'ipv6') && !blocked6.check(address,'ipv6');
}

/** Administrator-pinned URL and independent server origin configuration are both
 * required. No request body can introduce a URL, digest, resolver or credentials. */
export function checkHttpsReadTarget(sourceUrl: string, allowedOrigins: string[]): URL {
  const url=new URL(sourceUrl);
  if(url.protocol!=='https:' || url.username || url.password || url.hash
    || (url.port && url.port!=='443') || isIP(url.hostname.replace(/^\[|\]$/g,''))
    || !allowedOrigins.includes(url.origin)) throw new Error('Source origin is not explicitly trusted');
  return url;
}
export function checkTrustedSourcePolicy(source: TrustedEvidenceSource, allowedOrigins: string[]): URL {
  const url = checkHttpsReadTarget(source.source_url, allowedOrigins);
  if(!/^[a-f0-9]{64}$/.test(source.expected_sha256) || !source.version_reference?.trim()
    || !MEDIA_TYPES.has(source.media_type) || !Number.isSafeInteger(source.max_bytes)
    || source.max_bytes<1 || source.max_bytes>MAX_BYTES) throw new Error('Trusted source policy is incomplete');
  return url;
}

export type PinnedHttpOptions = {
  signal?: AbortSignal;
  bearerToken?: string;
  timeoutMs?: number;
  snapshotHeader?: string;
};
export class SourceTransportError extends Error {
  constructor(readonly code: string, readonly httpStatus: number | null = null) { super(code); }
}

/** Open one HTTPS GET. Callers apply origin/DNS policy before using this primitive. */
export async function openPinnedHttps(
  source: Pick<TrustedEvidenceSource, 'source_url' | 'media_type' | 'max_bytes'>,
  address: ResolvedEvidenceAddress,
  options: PinnedHttpOptions = {},
  httpsRequest: typeof request = request,
): Promise<{
  body: AsyncIterable<Uint8Array>;
  mediaType: string;
  resolvedAddress: string;
  tlsPeerSha256: string;
  snapshotToken: string | null;
}> {
  if (options.bearerToken !== undefined && !/^[A-Za-z0-9._~+/-]+=*$/.test(options.bearerToken))
    throw new SourceTransportError('INVALID_CREDENTIAL');
  const url = new URL(source.source_url), controller = new AbortController();
  const abort = () => controller.abort();
  options.signal?.addEventListener('abort', abort, { once: true });
  if (options.signal?.aborted) abort();
  const timer = setTimeout(abort, options.timeoutMs ?? 10_000);
  const cleanup = () => { clearTimeout(timer); options.signal?.removeEventListener('abort', abort); };
  return new Promise((resolve, reject) => {
    let settled = false;
    const fail = (error: unknown) => {
      cleanup();
      if (!settled) {
        const code = (error as { code?: string })?.code ?? '';
        const tlsCodes = ['CERT_HAS_EXPIRED', 'DEPTH_ZERO_SELF_SIGNED_CERT', 'SELF_SIGNED_CERT_IN_CHAIN',
          'UNABLE_TO_VERIFY_LEAF_SIGNATURE', 'ERR_TLS_CERT_ALTNAME_INVALID', 'CERT_NOT_YET_VALID'];
        reject(error instanceof SourceTransportError ? error
          : new SourceTransportError(tlsCodes.includes(code) ? 'TLS_VALIDATION_FAILED' : 'TRANSPORT_FAILED'));
      }
    };
    const req = httpsRequest(url, {
      method: 'GET', agent: false, rejectUnauthorized: true, servername: url.hostname,
      signal: controller.signal, family: address.family,
      lookup: ((_host: unknown, opts: any, callback: any) => opts?.all
        ? callback(null, [address]) : callback(null, address.address, address.family)) as any,
      headers: { Accept: source.media_type, 'Accept-Encoding': 'identity', 'User-Agent': 'PetraPlan-Read-Only/1',
        ...(options.bearerToken ? { Authorization: 'Bearer ' + options.bearerToken } : {}) },
    }, res => {
      const rejectResponse = (code: string) => {
        const error = new SourceTransportError(code, res.statusCode ?? null);
        res.destroy(); req.destroy(); fail(error);
      };
      if (res.statusCode !== 200) { rejectResponse('HTTP_STATUS'); return; }
      const mediaType = String(res.headers['content-type'] ?? '').split(';')[0].trim().toLowerCase();
      if (mediaType !== source.media_type || !['', 'identity'].includes(String(res.headers['content-encoding'] ?? ''))) {
        rejectResponse('CONTENT_TYPE_OR_ENCODING'); return;
      }
      const socket = res.socket as TLSSocket;
      const fingerprint = socket.getPeerCertificate?.()?.fingerprint256?.replaceAll(':', '').toLowerCase() ?? '';
      if (!socket.authorized || !/^[0-9a-f]{64}$/.test(fingerprint) || socket.remoteAddress !== address.address) {
        rejectResponse('TLS_PEER_MISMATCH'); return;
      }
      const declaredLength = res.headers['content-length'];
      if (declaredLength !== undefined && (!/^\d+$/.test(String(declaredLength)) || Number(declaredLength) > source.max_bytes)) {
        rejectResponse('SIZE_LIMIT'); return;
      }
      const token = options.snapshotHeader ? res.headers[options.snapshotHeader] : undefined;
      const snapshotToken = typeof token === 'string' && token.length > 0 && token.length <= 256 ? token : null;
      settled = true;
      const body = (async function* () {
        let size = 0;
        try {
          for await (const chunk of res) {
            if (!(chunk instanceof Uint8Array)) throw new SourceTransportError('INVALID_CHUNK');
            size += chunk.length;
            if (size > source.max_bytes) throw new SourceTransportError('SIZE_LIMIT');
            yield chunk;
          }
          if (!res.complete || (declaredLength !== undefined && size !== Number(declaredLength)))
            throw new SourceTransportError('TRUNCATED_RESPONSE');
        } catch (error) {
          throw error instanceof SourceTransportError ? error : new SourceTransportError('TRUNCATED_OR_ABORTED');
        } finally { cleanup(); res.destroy(); }
      })();
      resolve({ body, mediaType, resolvedAddress: address.address, tlsPeerSha256: fingerprint, snapshotToken });
    });
    req.on('error', fail);
    req.end();
  });
}

/** Existing fixed-document API retains its policy, return shape and hash check. */
export async function fetchPinnedHttps(
  source: TrustedEvidenceSource,
  address: ResolvedEvidenceAddress,
  httpsRequest: typeof request = request,
): Promise<RetrievedEvidence> {
  const response = await openPinnedHttps(source, address, {}, httpsRequest);
  const chunks: Buffer[] = [];
  for await (const chunk of response.body) chunks.push(Buffer.from(chunk));
  return { bytes: Buffer.concat(chunks), mediaType: response.mediaType,
    resolvedAddress: response.resolvedAddress, tlsPeerSha256: response.tlsPeerSha256 };
}

export async function retrieveTrustedSource(
  source: TrustedEvidenceSource,
  allowedOrigins: string[],
  dependencies={
    resolve:async(host:string):Promise<ResolvedEvidenceAddress[]>=>lookup(host,{all:true,verbatim:true}),
    transport:fetchPinnedHttps,
  },
) {
  const url=checkTrustedSourcePolicy(source,allowedOrigins);
  let timer:ReturnType<typeof setTimeout>|undefined;
  const addresses=await Promise.race([
    dependencies.resolve(url.hostname),
    new Promise<never>((_resolve,reject)=>{timer=setTimeout(()=>reject(new Error('Evidence DNS lookup timed out')),5000);}),
  ]).finally(()=>{if(timer)clearTimeout(timer);});
  if(!addresses.length || addresses.some(item=>![4,6].includes(item.family)
      || isIP(item.address)!==item.family || !isPublicEvidenceAddress(item.address)))
    throw new Error('Evidence DNS must resolve exclusively to public addresses');
  const startedAt=new Date().toISOString();
  const document=await dependencies.transport(source,addresses[0]);
  if(document.bytes.length<1 || document.bytes.length>source.max_bytes || document.mediaType!==source.media_type
    || document.resolvedAddress!==addresses[0].address || !/^[a-f0-9]{64}$/.test(document.tlsPeerSha256))
    throw new Error('Evidence transport result does not match the pinned source');
  // Fatal decoding prevents silently replacing malformed bytes in later anchors.
  new TextDecoder('utf-8',{fatal:true}).decode(document.bytes);
  const digest=createHash('sha256').update(document.bytes).digest('hex');
  if(digest!==source.expected_sha256) throw new Error('Retrieved evidence digest does not match its registered source version');
  return {...document,sha256:digest,startedAt};
}
