// Canonical, server-only raw evidence transport. Separate from Mila's summary
// route. PDF is explicitly selected, carries the exact XML and validator report.
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

export const CAPTURE_PATH = '/v1/capture';
export const CAPTURE_LIMIT = 4 * 1024 * 1024;
export const CAPTURE_RESPONSE_LIMIT = 16 * 1024 * 1024;
const REPORT_LIMIT = 8 * 1024 * 1024;
const PDFA_LIMIT = 4 * 1024 * 1024;
export const HYBRID_CONTRACT = 'petraplan-hybrid-capture-v1';
const VERA_SHA='442bf0d7f53f9ce30caa7b4d350ca9b0d86084b8cafe60ed4e6d67778a597c22';
const SKEW = 30_000;
export const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
export const isHash = x => typeof x === 'string' && /^[a-f0-9]{64}$/.test(x);
export const validImage = x => typeof x === 'string' && /^sha256:[a-f0-9]{64}$/.test(x);
const nonceOK = x => typeof x === 'string' && /^[a-f0-9]{32}$/.test(x);
const fail = () => { throw Error('SHARED_CAPTURE_INVALID'); };
const record = x => x && typeof x === 'object' && !Array.isArray(x);
const isolationKeys = ['nonRoot','noCapabilities','noNewPrivileges','seccomp','noExternalInterfaces','readOnlyRoot','ramWorkspace','noSwap','boundedMemory','boundedPids','boundedCPU'];
export const validCaptureIsolation = x => record(x) && Object.keys(x).length === isolationKeys.length && isolationKeys.every(k => x[k] === true);

export function captureSign(key, direction, ts, nonce, hash, payloadHash) {
  if (!isHash(key) || !['request','response'].includes(direction) ||
      !/^\d{13}$/.test(ts) || !nonceOK(nonce) || !isHash(hash) || !isHash(payloadHash)) fail();
  return createHmac('sha256',Buffer.from(key,'hex'))
    .update(JSON.stringify(['PETRAPLAN-CAPTURE-1',CAPTURE_PATH,direction,ts,nonce,hash,payloadHash])).digest('hex');
}
function matches(a,b) { return isHash(a) && isHash(b) && timingSafeEqual(Buffer.from(a,'hex'),Buffer.from(b,'hex')); }
export function captureRequestProof(key,bytes,now=Date.now()) {
  const ts=String(now),nonce=randomBytes(16).toString('hex'),hash=sha256(bytes);
  return {ts,nonce,hash,signature:captureSign(key,'request',ts,nonce,hash,hash)};
}
export function checkCaptureRequest(headers,key,now=Date.now()) {
  const ts=headers.get('x-petraplan-timestamp'),nonce=headers.get('x-petraplan-nonce'),hash=headers.get('x-petraplan-input-sha256');
  if (!/^\d{13}$/.test(ts??'') || Math.abs(now-Number(ts))>SKEW ||
      !nonceOK(nonce) || !isHash(hash) ||
      !matches(headers.get('x-petraplan-signature'),captureSign(key,'request',ts,nonce,hash,hash))) fail();
  return {ts,nonce,hash};
}
export function isCaptureXML(bytes) {
  // Format gate; the engine's bounded, DTD-rejecting XML parser makes the
  // authoritative format decision.
  return bytes instanceof Uint8Array && bytes.length>0 && bytes.length<=CAPTURE_LIMIT &&
    /^(?:\uFEFF)?\s*</u.test(Buffer.from(bytes.subarray(0,512)).toString('utf8'));
}
export const isCapturePDF = bytes => bytes instanceof Uint8Array && bytes.length>=5 && bytes.length<=CAPTURE_LIMIT && Buffer.from(bytes.subarray(0,5)).toString()==='%PDF-';
export const isCaptureInput = (bytes,allowPdf=false) => isCaptureXML(bytes) || (allowPdf===true && isCapturePDF(bytes));
export async function boundedCaptureBody(body,limit,expected=null) {
  if(!body?.getReader) fail();
  const reader=body.getReader(), chunks=[]; let size=0;
  try {
    while(true) {
      const {done,value}=await reader.read(); if(done) break;
      size+=value.byteLength; if(size>limit){void reader.cancel().catch(()=>{});fail();}
      chunks.push(Buffer.from(value));
    }
  } finally { reader.releaseLock(); }
  if(!size || (expected!==null && size!==expected)) fail();
  return Buffer.concat(chunks,size);
}

function decodeBytes(value,limit) {
  if(typeof value!=='string'||value.length>Math.ceil(limit/3)*4)fail();
  const bytes=Buffer.from(value,'base64');
  if(!bytes.length||bytes.length>limit||bytes.toString('base64')!==value)fail();
  return bytes;
}
export function validateCaptureArtifact(bytes,artifact) {
  const pdf=isCapturePDF(bytes);
  if(!isCaptureInput(bytes,true)||!record(artifact)||
     Object.keys(artifact).sort().join(',')!==(pdf?'invoice,report,result':'report,result')) fail();
  const invoice=pdf?decodeBytes(artifact.invoice,CAPTURE_LIMIT):Buffer.from(bytes);
  if(!isCaptureXML(invoice))fail();
  const report=decodeBytes(artifact.report,REPORT_LIMIT),r=artifact.result,hash=sha256(invoice);
  const e=r?.technicalEvidence,d=r?.decision;
  if (!record(r) || r.contract!=='en16931-invoice-v1' || !['UBL','CII'].includes(r.syntax) ||
      !record(r.fields) || !Array.isArray(r.lines) || r.sourceSha256!==hash ||
      !record(e) || e.invoiceSha256!==hash || e.reportSha256!==sha256(report) || typeof e.accepted!=='boolean' ||
      !isHash(e.validatorJarSha256) || !isHash(e.scenariosSha256) || !isHash(e.ruleResourcesSha256) ||
      !record(d) || d.releaseAllowed!==false || !['BLOCKED','READY_FOR_REVIEW'].includes(d.status) ||
      !Array.isArray(d.blockers) || !d.blockers.every(x=>typeof x==='string' && x.length>0) ||
      (d.status==='BLOCKED')!==(d.blockers.length>0)) fail();
  if(d.status==='READY_FOR_REVIEW' && (e.accepted!==true || e.validatorDecision!=='accept' ||
      e.reportContract?.status!=='MATCHED')) fail();
  if(pdf){
    const h=r.strictHybrid,p=r.pdfComparison,v=h?.pdfaEvidence,c=h?.hybridEvidence,pdfHash=sha256(bytes);
    if(r.syntax!=='CII'||!record(h)||h.contract!==HYBRID_CONTRACT||h.manualVisualConfirmationRequired!==true||
       !record(p)||p.pdfSha256!==pdfHash||p.xmlSha256!==hash||
       !['NEEDS_VISUAL_CONFIRMATION','DIFFERENT','NOT_COMPARABLE'].includes(p.status)||
       !record(c)||c.policy!=='MILA-PP-HYBRID-PILOT-1'||c.pdfSha256!==pdfHash||c.xmlSha256!==hash||
       c.attachmentName!==p.attachmentName||!['MATCHED','BLOCKED'].includes(c.status)||
       !Array.isArray(c.codes)||!c.codes.every(x=>typeof x==='string'&&x.length>0)||
       (c.status==='MATCHED')!==(c.codes.length===0)||
       !record(v)||v.validator!=='veraPDF'||v.version!=='1.28.2'||v.profile!=='3b'||v.pdfSha256!==pdfHash||
       v.jarSha256!==VERA_SHA||typeof v.accepted!=='boolean'||
       v.code!==(v.accepted?null:'PDFA_NOT_COMPLIANT')||
       v.reportSha256!==sha256(decodeBytes(h.reportBase64,PDFA_LIMIT))||
       d.blockers.includes('PDF_VISUAL_AMOUNT_CONFLICT'))fail();
    const names={'XRECHNUNG':'xrechnung.xml','EN 16931':'factur-x.xml'};
    const matched=c.status==='MATCHED'&&Object.hasOwn(names,c.profile)&&names[c.profile]===p.attachmentName&&p.status==='NEEDS_VISUAL_CONFIRMATION';
    if(c.status==='MATCHED'&&!matched)fail();
    if(d.status==='READY_FOR_REVIEW'&&(!matched||v.accepted!==true))fail();
  }else if(Object.hasOwn(r,'pdfComparison')||Object.hasOwn(r,'strictHybrid'))fail();
  return {invoice,report,pdf:pdf?Buffer.from(bytes):null,result:r};
}

// Inside isolated container, use the exact same projection, local-review
// decision, extracted XML & original KoSIT/veraPDF bytes. No second parser.
export function makeCaptureArtifact(bytes,runner) {
  const pdf=isCapturePDF(bytes),ev=runner?.evidence;
  if(!isCaptureInput(bytes,true)||!ev||!Buffer.isBuffer(ev.reportBytes)||!Buffer.isBuffer(ev.kositBytes)||
      runner.releaseAllowed!==false||runner.requiresApproval!==true||runner.resourceVerification!==true||
      runner.inputSha256!==sha256(bytes)||runner.reportSha256!==sha256(ev.reportBytes)||
      runner.kositReportSha256!==sha256(ev.kositBytes))fail();
  const r=JSON.parse(ev.reportBytes.toString('utf8'));
  const invoice=pdf?ev.invoiceBytes:Buffer.from(bytes);
  if(!Buffer.isBuffer(invoice)||!isCaptureXML(invoice)||r.inputSha256!==runner.inputSha256||
     r.resourceVerification!==true||r.projection?.sourceSha256!==sha256(invoice)||
     r.decision?.status!==runner.status||r.technicalEvidence?.accepted!==runner.technicalAccepted||
     r.decision?.releaseAllowed!==false||r.technicalEvidence?.reportSha256!==runner.kositReportSha256||
     ev.exitCode!==(runner.status==='BLOCKED'?1:0)||!record(r.projection)||
     !Array.isArray(r.references)||r.references.length)fail();
  const result={...r.projection,technicalEvidence:r.technicalEvidence,decision:r.decision};
  const artifact={report:ev.kositBytes.toString('base64'),result};
  if(pdf){
    if(!record(r.pdfEvidence)||!record(r.hybridEvidence)||!record(r.pdfaEvidence)||
       r.manualVisualConfirmationRequired!==true||runner.manualVisualConfirmationRequired!==true||
       r.pdfaEvidence.reportSha256!==runner.pdfaReportSha256||r.pdfaEvidence.accepted!==runner.pdfaAccepted||
       (r.hybridEvidence.status==='MATCHED')!==runner.hybridMatched)fail();
    const {reportBase64,...pdfaEvidence}=r.pdfaEvidence;
    result.pdfComparison=r.pdfEvidence;
    result.strictHybrid={contract:HYBRID_CONTRACT,manualVisualConfirmationRequired:true,
       hybridEvidence:r.hybridEvidence,pdfaEvidence,reportBase64};
    artifact.invoice=invoice.toString('base64');
  } else if(r.pdfEvidence!==null)fail();
  validateCaptureArtifact(bytes,artifact);
  return artifact;
}

export const sharedCaptureSelected = env => ['PETRAPLAN_SHARED_CAPTURE_ENABLED','PETRAPLAN_SHARED_CAPTURE_KEY','PETRAPLAN_SHARED_CAPTURE_URL','PETRAPLAN_SHARED_CAPTURE_IMAGE_ID','PETRAPLAN_SHARED_CAPTURE_PDF_ENABLED'].some(k=>env[k]!==undefined);
export function sharedCaptureConfig(env) {
  if (env.PETRAPLAN_SHARED_CAPTURE_PDF_ENABLED!==undefined&&!['0','1'].includes(env.PETRAPLAN_SHARED_CAPTURE_PDF_ENABLED))return null;
  if (env.PETRAPLAN_SHARED_CAPTURE_ENABLED!=='1' || !isHash(env.PETRAPLAN_SHARED_CAPTURE_KEY) ||
      !validImage(env.PETRAPLAN_SHARED_CAPTURE_IMAGE_ID)) return null;
  try {
    const url=new URL(env.PETRAPLAN_SHARED_CAPTURE_URL);
    if(url.protocol!=='https:' || url.pathname!==CAPTURE_PATH || url.username || url.password ||
       url.search || url.hash || url.port) return null;
    return {endpoint:url.href,key:env.PETRAPLAN_SHARED_CAPTURE_KEY,image:env.PETRAPLAN_SHARED_CAPTURE_IMAGE_ID,allowPdf:env.PETRAPLAN_SHARED_CAPTURE_PDF_ENABLED==='1'};
  } catch { return null; }
}
export async function inspectSharedCapture(bytes,config,{fetcher=fetch,now=Date.now}={}) {
  if (!isCaptureInput(bytes,config?.allowPdf) || !isHash(config?.key) || !validImage(config?.image)) fail();
  const p=captureRequestProof(config.key,bytes,now());
  const response=await fetcher(config.endpoint,{method:'POST',redirect:'error',cache:'no-store',
    signal:AbortSignal.timeout(50_000),body:bytes,headers:{
      'content-type':'application/octet-stream','content-length':String(bytes.length),
      'x-petraplan-timestamp':p.ts,'x-petraplan-nonce':p.nonce,'x-petraplan-input-sha256':p.hash,'x-petraplan-signature':p.signature,
    }});
  if(response.status!==200 || response.headers.get('content-type')!=='application/json'){
    await response.body?.cancel();fail();
  }
  const raw=await boundedCaptureBody(response.body,CAPTURE_RESPONSE_LIMIT);
  if(!matches(response.headers.get('x-petraplan-response-signature'),captureSign(config.key,'response',p.ts,p.nonce,p.hash,sha256(raw)))) fail();
  const payload=JSON.parse(raw.toString('utf8'));
  if(payload?.success!==true || payload.releaseAllowed!==false || !validCaptureIsolation(payload.isolation) ||
      payload.image!==config.image) fail();
  return validateCaptureArtifact(bytes,payload.artifact);
}
