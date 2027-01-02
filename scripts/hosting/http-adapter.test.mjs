import test from 'node:test';
import assert from 'node:assert/strict';
import {createHostedHandler,ORIGINAL_DATABASE} from './http-adapter.mjs';
const origin='https://petraplan.example.test';
const actor='90000000-0000-4000-8000-000000000001';
const env={ PETRAPLAN_HOSTED_ORIGIN:origin,PETRAPLAN_HOSTED_DB_MODE:'pilot',SUPABASE_URL:ORIGINAL_DATABASE,PETRAPLAN_HOSTED_PILOT_UIDS:actor};
let calls=0;
const routes=[
 {pattern:/^\/api\/northwind$/,methods:['GET'],publicProof:true,handler:(_q,res)=>res.status(200).json({proof:true})},
 {pattern:/^\/api\/cases\/(?<recordId>[a-zA-Z0-9-]+)$/,methods:['GET','POST'],handler:(q,res)=>{calls++;res.status(200).json({id:q.query.recordId,body:q.body});}},
 {pattern:/^\/api\/binary$/,methods:['GET'],handler:(_q,res)=>{res.setHeader('content-type','application/pdf');res.setHeader('cache-control','public');res.status(200).send(Buffer.from('%PDF-test'));}}
];
const authenticate=async()=>({user:{id:actor},role:{active:true}});
const call=(handler,path,options)=>handler(new Request(origin+path,options));
const auth={authorization:'Bearer test-token'};
test('public pinned proof stays usable without DB configuration',async()=>{
 const handle=createHostedHandler({routes,authenticate:()=>{throw Error('must not authenticate')},environment:()=>({})});
 assert.equal((await call(handle,'/api/northwind')).status,200);
 assert.equal((await call(handle,'/api/cases/a',{headers:auth})).status,503);
 assert.equal((await call(handle,'/api/hosting/readiness')).status,200);
});
test('wrong database, preview host, missing allowlist fail closed',async()=>{
 for(const bad of [{SUPABASE_URL:'https://mila.example.test'},{PETRAPLAN_HOSTED_ORIGIN:'https://other.example.test'},{PETRAPLAN_HOSTED_PILOT_UIDS:''},{PETRAPLAN_HOSTED_DB_MODE:'read-only'}]){
  const h=createHostedHandler({routes,authenticate,environment:()=>({...env,...bad})});
  assert.equal((await call(h,'/api/cases/a',{headers:auth})).status,503);
 }
});
test('authentication, role and allowlist must all pass',async()=>{
 const h=createHostedHandler({routes,authenticate,environment:()=>env});
 assert.equal((await call(h,'/api/cases/a')).status,401);
 const wrong=createHostedHandler({routes,authenticate:async()=>({user:{id:'other'},role:{active:true}}),environment:()=>env});
 assert.equal((await call(wrong,'/api/cases/a',{headers:auth})).status,403);
 const inactive=createHostedHandler({routes,authenticate:async()=>({user:{id:actor},role:{active:false}}),environment:()=>env});
 assert.equal((await call(inactive,'/api/cases/a',{headers:auth})).status,403);
});
test('path ID cannot be overridden, duplicate query blocked, authenticated GET reaches existing handler',async()=>{
 const h=createHostedHandler({routes,authenticate,environment:()=>env});
 assert.equal((await call(h,'/api/cases/a?recordId=b',{headers:auth})).status,400);
 assert.equal((await call(h,'/api/cases/a?foo=x&foo=y',{headers:auth})).status,400);
 const r=await call(h,'/api/cases/a',{headers:auth});
 assert.equal(r.status,200);assert.deepEqual(await r.json(),{id:'a'});
});
test('POST accepts only same origin bounded JSON',async()=>{
 const h=createHostedHandler({routes,authenticate,environment:()=>env});
 const post=(extra,body)=>call(h,'/api/cases/a',{method:'POST',headers:{...auth,'content-type':'application/json',...extra},body});
 assert.equal((await post({origin:'https://other.example'},'{}')).status,403);
 assert.equal((await post({},'{}')).status,403);
 assert.equal((await post({origin},'[]')).status,400);
 assert.equal((await post({origin},'{"a":"'+ 'X'.repeat(5*1024*1024)+'"}')).status,413);
 assert.equal((await post({origin,'content-type':'text/plain'},'{}')).status,415);
 const r=await post({origin},'{"ok":true}');assert.deepEqual(await r.json(),{id:'a',body:{ok:true}});
});
test('unknown route, method, binary response, no-store',async()=>{
 const h=createHostedHandler({routes,authenticate,environment:()=>env});
 assert.equal((await call(h,'/api/absent')).status,404);
 assert.equal((await call(h,'/api/northwind',{method:'POST'})).status,405);
 const r=await call(h,'/api/binary',{headers:auth});
 assert.equal(r.headers.get('cache-control'),'private, no-store');
 assert.equal(await r.text(),'%PDF-test');
});
test('existing bodyless revalidation requests preserved only for opted-in routes',async()=>{
 const route={pattern:/^\/api\/revalidate$/,methods:['POST'],allowEmptyBody:true,handler:(q,res)=>res.status(200).json({empty:q.body===undefined})};
 const h=createHostedHandler({routes:[route,...routes],authenticate,environment:()=>env});
 const opts={method:'POST',headers:{...auth,origin}};
 assert.deepEqual(await (await call(h,'/api/revalidate',opts)).json(),{empty:true});
 assert.equal((await call(h,'/api/cases/a',opts)).status,415);
});

test('opted-in empty request streams are accepted, but length headers cannot hide data',async()=>{
 const route={pattern:/^\/api\/revalidate$/,methods:['POST'],allowEmptyBody:true,handler:(q,res)=>res.status(200).json({empty:q.body===undefined})};
 const h=createHostedHandler({routes:[route,...routes],authenticate,environment:()=>env});
 const opts={method:'POST',headers:{...auth,origin}};
 const empty=()=>new ReadableStream({start(controller){controller.close();}});
 for(const headers of [opts.headers,{...opts.headers,'content-length':'0'},{...opts.headers,'content-type':'application/json','content-length':'0'}]){
  const r=await call(h,'/api/revalidate',{...opts,headers,body:empty(),duplex:'half'});
  assert.equal(r.status,200);assert.deepEqual(await r.json(),{empty:true});
 }
 assert.equal((await call(h,'/api/revalidate',{...opts,body:'{}',headers:{...opts.headers,'content-length':'0','content-type':'application/json'}})).status,400);
 assert.equal((await call(h,'/api/revalidate',{...opts,body:empty(),duplex:'half',headers:{...opts.headers,'content-length':'12'}})).status,400);
 assert.equal((await call(h,'/api/revalidate',{...opts,body:'not-json'})).status,415);
 assert.equal((await call(h,'/api/cases/a',{...opts,body:empty(),duplex:'half',headers:{...opts.headers,'content-type':'application/json','content-length':'0'}})).status,400);
});
test('case-insensitive duplicate UUIDs lock pilot before authentication',async()=>{
 const id='90000000-abcd-4000-8000-000000000001';
 const h=createHostedHandler({routes,authenticate:()=>{throw Error('must not authenticate')},environment:()=>({...env,PETRAPLAN_HOSTED_PILOT_UIDS:id+','+id.toUpperCase()})});
 assert.equal((await call(h,'/api/cases/a',{headers:auth})).status,503);
 assert.equal((await (await call(h,'/api/hosting/readiness')).json()).databaseMode,'locked');
 const h2=createHostedHandler({routes,authenticate:async()=>({user:{id},role:{active:true}}),environment:()=>({...env,PETRAPLAN_HOSTED_PILOT_UIDS:id.toUpperCase()})});
 assert.equal((await call(h2,'/api/cases/a',{headers:auth})).status,200);
});

test('readiness never reports a partially configured shared capture transport ready', async()=>{
 const H='a'.repeat(64), origin='https://petraplan.example.invalid';
 const old={PETRAPLAN_INVOICE_WORKER_URL:'http://127.0.0.1:8080',PETRAPLAN_INVOICE_WORKER_TOKEN:'old'};
 const ready={PETRAPLAN_SHARED_CAPTURE_ENABLED:'1',PETRAPLAN_SHARED_CAPTURE_URL:'https://worker.example.invalid/v1/capture',PETRAPLAN_SHARED_CAPTURE_KEY:H,PETRAPLAN_SHARED_CAPTURE_IMAGE_ID:'sha256:'+H};
 for(const [env,expected] of [[old,true],[{...old,PETRAPLAN_SHARED_CAPTURE_ENABLED:'1'},false],[{...old,...ready},true]]){
   const h=createHostedHandler({routes:[],authenticate:()=>null,environment:()=>env});
   const result=await (await h(new Request(origin+'/api/hosting/readiness'))).json();
   assert.equal(result.invoiceWorkerConfigured,expected); assert.equal(result.endToEndVerified,false);
 }
});
