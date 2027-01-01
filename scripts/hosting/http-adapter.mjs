// Adapt the existing HTTP handlers. No alternative bridge implementation.
import { sharedCaptureConfig, sharedCaptureSelected } from "../invoice-worker/shared-capture-protocol.mjs";
export const ORIGINAL_DATABASE = 'https://yxhllviostywckxoehgf.supabase.co';
const MAX_JSON = 4 * 1024 * 1024 + 16 * 1024; // 3 MiB binary + base64 + small JSON envelope
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const headers = () => new Headers({'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff', 'X-Robots-Tag':'noindex, nofollow'});
function json(status, data, extra = {}) {
  const h = headers();
  h.set('Content-Type', 'application/json; charset=utf-8');
  for (const [k,v] of Object.entries(extra)) h.set(k,v);
  return new Response(JSON.stringify(data), {status, headers:h});
}
const fail = (status, error) => json(status,{error});
function pilotConfiguration(env, url) {
  const ids = (env.PETRAPLAN_HOSTED_PILOT_UIDS ?? '').split(',').map(s=>s.trim().toLowerCase());
  let expected;
  try { expected = new URL(env.PETRAPLAN_HOSTED_ORIGIN); } catch { return null; }
  if (env.PETRAPLAN_HOSTED_DB_MODE !== 'pilot' || env.SUPABASE_URL !== ORIGINAL_DATABASE
    || expected.protocol !== 'https:' || expected.origin !== env.PETRAPLAN_HOSTED_ORIGIN
    || url.origin !== expected.origin || !ids.length || ids.some(id=>!UUID.test(id))
    || new Set(ids).size !== ids.length) return null;
  return new Set(ids);
}
async function requestBody(request, allowEmpty = false) {
  if (request.method === 'GET') return undefined;
  const isJson = /^application\/json(?:\s*;|$)/i.test(request.headers.get('content-type') ?? '');
  const declared = request.headers.get('content-length');
  if (declared !== null && (!/^\d+$/.test(declared) || Number(declared)>MAX_JSON))
    throw Object.assign(new Error('Request too large'), {status:413});
  if (!allowEmpty && !isJson)
    throw Object.assign(new Error('JSON required'), {status:415});
  let n=0; const chunks=[];
  if (request.body) {
    for await (const chunk of request.body) {
      n+=chunk.byteLength;
      if(n>MAX_JSON) throw Object.assign(new Error('Request too large'),{status:413});
      chunks.push(chunk);
    }
  }
  // An empty stream is also bodyless. Never trust a zero length header
  // as proof of emptiness when there are actual bytes.
  if (declared !== null && ((Number(declared)===0 && n>0) || (Number(declared)>0 && n===0)))
    throw Object.assign(new Error('Inconsistent request body'), {status:400});
  if (allowEmpty && n===0) return undefined;
  if (!isJson) throw Object.assign(new Error('JSON required'), {status:415});
  try {
    const body=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks,n)));
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error();
    return body;
  } catch { throw Object.assign(new Error('Invalid JSON object'),{status:400}); }
}
function responseAdapter() {
  let status=200, result;
  const h=headers();
  const res={
    setHeader(key,value) {
      // No handler may make authenticated outputs cacheable.
      if(key.toLowerCase()!=='cache-control') h.set(key,String(value));
      return res;
    },
    status(code){ status=code;return res; },
    json(data){ if(result) throw Error('Response already sent');
      h.set('Content-Type','application/json; charset=utf-8');
      result=new Response(JSON.stringify(data),{status,headers:h});return res; },
    send(data){ if(result) throw Error('Response already sent');
      result=new Response(data,{status,headers:h});return res; }
  };
  return {res, response:()=>result};
}
export function createHostedHandler({routes,authenticate,environment=()=>process.env}) {
  return async request => {
    try {
      const url=new URL(request.url);
      const env=environment();
      if(url.pathname==='/api/hosting/readiness') {
        if(request.method!=='GET') return fail(405,'Method not allowed');
        return json(200,{service:'PetraPlan',databaseMode:pilotConfiguration(env,url)?'pilot-configured':'locked',
          invoiceWorkerConfigured:sharedCaptureSelected(env)?Boolean(sharedCaptureConfig(env)):Boolean(env.PETRAPLAN_INVOICE_WORKER_URL&&env.PETRAPLAN_INVOICE_WORKER_TOKEN),
          // A configured environment is NOT an E2E proof.
          endToEndVerified:false});
      }
      const route=routes.find(route=>route.pattern.test(url.pathname));
      if(!route) return fail(404,'Unknown API endpoint');
      if(!route.methods.includes(request.method)) return json(405,{error:'Method not allowed'},{Allow:route.methods.join(', ')});
      const match=route.pattern.exec(url.pathname);
      const query=Object.create(null);
      for(const [key,value] of url.searchParams){
        if(Object.hasOwn(query,key)||Object.hasOwn(match.groups??{},key)||['__proto__','constructor','prototype'].includes(key))
          return fail(400,'Ambiguous query parameter');
        query[key]=value;
      }
      Object.assign(query,match.groups??{});
      const req={method:request.method,headers:Object.fromEntries(request.headers),query,body:undefined};
      const {res,response}=responseAdapter();
      if(!route.publicProof) {
        const ids=pilotConfiguration(env,url);
        if(!ids) return fail(503,'Database test route locked pending schema and authorization proof');
        if(!/^Bearer\s+\S+$/i.test(request.headers.get('authorization')??'')) return fail(401,'Authentication required');
        const origin=request.headers.get('origin');
        if(origin!==null&&origin!==url.origin) return fail(403,'Origin not allowed');
        if(request.method!=='GET'&&origin!==url.origin) return fail(403,'Origin required');
        const auth=await authenticate(req,res);
        if(!auth) return response()??fail(401,'Authentication required');
        if(auth.role?.active!==true||!ids.has(String(auth.user?.id).toLowerCase())) return fail(403,'Pilot access required');
      }
      req.body=await requestBody(request,route.allowEmptyBody===true);
      await route.handler(req,res);
      return response()??fail(500,'Handler did not produce a response');
    } catch (error) {
      if([400,413,415].includes(error?.status)) return fail(error.status,error.message);
      return fail(500,'PetraPlan request failed');
    }
  };
}
