// Fabricated proof bytes for contract and persistence tests only, not a validator result.
import {sha256,makeCaptureArtifact,HYBRID_CONTRACT} from '../../scripts/invoice-worker/shared-capture-protocol.mjs';
export const pdf=Buffer.from('%PDF-1.7\nSynthetic contract fixture only');
export const xml=Buffer.from('<SyntheticCII/>');
export const veraJar='442bf0d7f53f9ce30caa7b4d350ca9b0d86084b8cafe60ed4e6d67778a597c22';
export function hybridFixture({stamp='first',blocked=false}={}){
 const hash=sha256(xml),pdfHash=sha256(pdf),report=Buffer.from('<SyntheticKoSIT>'+stamp+'</SyntheticKoSIT>');
 const pdfaRaw=Buffer.from('<SyntheticVeraPDF>'+stamp.repeat(30)+'</SyntheticVeraPDF>');
 const projection={contract:'en16931-invoice-v1',syntax:'CII',sourceSha256:hash,fields:{},lines:[]};
 const H='1'.repeat(64);
 const technicalEvidence={invoiceSha256:hash,reportSha256:sha256(report),validatorJarSha256:H,scenariosSha256:H,ruleResourcesSha256:H,accepted:true,validatorDecision:'accept',reportContract:{status:'MATCHED'},messages:[]};
 const decision={status:blocked?'BLOCKED':'READY_FOR_REVIEW',releaseAllowed:false,blockers:blocked?['PDF_XML_PAYABLE_DIFFERENT','HYBRID_VISIBLE_PAYABLE_UNCLEAR_OR_DIFFERENT','PDFA_NOT_COMPLIANT']:[]};
 const pdfEvidence={pdfSha256:pdfHash,xmlSha256:hash,attachmentName:'factur-x.xml',status:blocked?'DIFFERENT':'NEEDS_VISUAL_CONFIRMATION',candidates:[{page:1,amount:'119.00'}]};
 const hybridEvidence={policy:'MILA-PP-HYBRID-PILOT-1',pdfSha256:pdfHash,xmlSha256:hash,status:blocked?'BLOCKED':'MATCHED',attachmentName:'factur-x.xml',profile:'EN 16931',codes:blocked?['HYBRID_VISIBLE_PAYABLE_UNCLEAR_OR_DIFFERENT']:[]};
 const pdfaEvidence={validator:'veraPDF',version:'1.28.2',profile:'3b',pdfSha256:pdfHash,jarSha256:veraJar,accepted:!blocked,code:blocked?'PDFA_NOT_COMPLIANT':null,reportSha256:sha256(pdfaRaw),reportBase64:pdfaRaw.toString('base64')};
 const raw=Buffer.from(JSON.stringify({inputSha256:pdfHash,resourceVerification:true,pdfEvidence,projection,technicalEvidence,decision,references:[],hybridEvidence,pdfaEvidence,manualVisualConfirmationRequired:true}));
 const runner={status:decision.status,inputSha256:pdfHash,resourceVerification:true,technicalAccepted:true,releaseAllowed:false,requiresApproval:true,manualVisualConfirmationRequired:true,pdfaAccepted:!blocked,hybridMatched:!blocked,reportSha256:sha256(raw),kositReportSha256:sha256(report),pdfaReportSha256:sha256(pdfaRaw),evidence:{reportBytes:raw,kositBytes:report,invoiceBytes:xml,exitCode:blocked?1:0}};
 const wire=makeCaptureArtifact(pdf,runner);
 return {runner,wire,pdfaRaw,artifact:{pdf,invoice:xml,report,result:wire.result}};
}
