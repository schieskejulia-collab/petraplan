// Browser transport only. CSV/XLSX parsing and industry report construction
// are the existing Python engine, staged byte-for-byte at build time.
export type TabularFormat = 'csv' | 'txt' | 'xlsx';
export type TabularDelimiter = '' | ',' | ';' | '\t';
export type TabularCell = {
  column: number; kind: string; observedValue: string | boolean | null; numberFormat?: string;
};
export type TabularSheet = {
  name: string; rowCount: number; columnCount: number; cellCount: number;
  preview: Array<{row: number; cells: TabularCell[]}>;
  previewTruncated: boolean; previewBudgetReached: boolean; varyingRowWidths: boolean;
};
export type TabularReport = {
  contract: 'local-tabular-observation-v1';
  mode: 'free'; status: 'OBSERVATIONS_ONLY';
  industry: {id:string; label:string; mode:'user_selected_context_only'} | null;
  format: TabularFormat; delimiter: string | null;
  receipt: {sha256:string; bytes:number};
  representation: string; previewRowsPerSheet: number; sheets: TabularSheet[];
  sourcePolicy: 'preserve'; semanticPolicy:'do_not_infer';
  gate: {sourceIdentityVerified:false; caseCreationAllowed:false; canonicalRecord:null;
    candidateConfirmation:'not_confirmed'; claimDraft:'not_created'; decisionSnapshot:'not_created';
    releaseAllowed:false; persisted:false; writePolicy:'forbidden'};
};

export const TABULAR_MAX_BYTES = 1024 * 1024;
const RUNTIME = '/tabular-runtime/314.0.8/worker.mjs';
export const tabularFormat = (name:string): TabularFormat|null => {
  const match = /\.(csv|txt|xlsx)$/i.exec(name);
  return match ? match[1].toLowerCase() as TabularFormat : null;
};
const cancelled = () => new DOMException('Abgebrochen', 'AbortError');
const object = (v:unknown): v is Record<string,unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const uint = (v:unknown, max:number): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 && v <= max;

// Validate envelope and fail-closed flags, not source values or their meaning.
// The selected bytes are independently hashed in the browser.
function checkedReport(v:unknown, hash:string, bytes:number, format:TabularFormat, industry:string): TabularReport {
  if (!object(v) || v.contract !== 'local-tabular-observation-v1' || v.mode !== 'free'
    || v.status !== 'OBSERVATIONS_ONLY' || v.format !== format
    || v.sourcePolicy !== 'preserve' || v.semanticPolicy !== 'do_not_infer'
    || !object(v.receipt) || v.receipt.sha256 !== hash || v.receipt.bytes !== bytes
    || !object(v.gate) || v.gate.sourceIdentityVerified !== false
    || v.gate.caseCreationAllowed !== false || v.gate.canonicalRecord !== null
    || v.gate.candidateConfirmation !== 'not_confirmed' || v.gate.claimDraft !== 'not_created'
    || v.gate.decisionSnapshot !== 'not_created' || v.gate.releaseAllowed !== false
    || v.gate.persisted !== false || v.gate.writePolicy !== 'forbidden'
    || (industry ? (!object(v.industry) || v.industry.id !== industry
      || typeof v.industry.label !== 'string' || v.industry.mode !== 'user_selected_context_only') : v.industry !== null)
    || !Array.isArray(v.sheets) || v.sheets.length < 1 || v.sheets.length > 16) {
    throw new Error('Lokaler Prüfbeleg stimmt nicht mit dem Eingangsvertrag überein.');
  }
  for (const sheet of v.sheets) {
    if (!object(sheet) || typeof sheet.name !== 'string' || !uint(sheet.rowCount,2000)
      || !uint(sheet.columnCount,128) || !uint(sheet.cellCount,50000)
      || typeof sheet.previewTruncated !== 'boolean' || typeof sheet.previewBudgetReached !== 'boolean'
      || typeof sheet.varyingRowWidths !== 'boolean'
      || !Array.isArray(sheet.preview) || sheet.preview.length > 20 || sheet.preview.length > sheet.rowCount) {
      throw new Error('Lokaler Tabellenbericht ist ungültig.');
    }
    for (const row of sheet.preview) {
      if (!object(row) || !uint(row.row,2000) || row.row < 1
        || !Array.isArray(row.cells) || row.cells.length > 128) {
        throw new Error('Lokale Zeilenbeobachtung ist ungültig.');
      }
      for (const cell of row.cells) {
        if (!object(cell) || !uint(cell.column,128) || cell.column < 1 || typeof cell.kind !== 'string'
          || !(cell.observedValue === null || typeof cell.observedValue === 'string' || typeof cell.observedValue === 'boolean')
          || (cell.numberFormat !== undefined && typeof cell.numberFormat !== 'string')) {
          throw new Error('Lokale Zellbeobachtung ist ungültig.');
        }
      }
    }
  }
  return v as unknown as TabularReport;
}

export async function inspectTabularInBrowser(input:{
  file: File; industry:string; delimiter:TabularDelimiter; signal:AbortSignal;
  onProcessing:()=>void;
}): Promise<TabularReport> {
  const {file,industry,delimiter,signal,onProcessing}=input;
  const format=tabularFormat(file.name);
  if (!format) throw new Error('Nur .csv, tabellarische .txt und .xlsx werden unterstützt.');
  if (file.size < 1 || file.size > TABULAR_MAX_BYTES) throw new Error('Datei muss 1 Byte bis 1 MiB groß sein.');
  if (signal.aborted) throw cancelled();
  if (!globalThis.crypto?.subtle || typeof Worker === 'undefined') throw new Error('Sichere lokale Browserprüfung nicht verfügbar.');
  const source=await file.arrayBuffer();
  const byteCount=source.byteLength;
  if (byteCount!==file.size) throw new Error('Dateigröße hat sich geändert.');
  if (signal.aborted) throw cancelled();
  const digest=await crypto.subtle.digest('SHA-256',source);
  const hash=Array.from(new Uint8Array(digest), b=>b.toString(16).padStart(2,'0')).join('');
  if (signal.aborted) throw cancelled();
  return new Promise((resolve,reject) => {
    const worker=new Worker(new URL(RUNTIME,window.location.origin),{type:'module',name:'petraplan-tabular'});
    let finished=false;
    const complete=(error:unknown,report?:TabularReport) => {
      if (finished) return;
      finished=true; clearTimeout(timer);
      signal.removeEventListener('abort',abort);
      worker.terminate();
      if (error) reject(error); else resolve(report!);
    };
    const abort=()=>complete(cancelled());
    const timer=window.setTimeout(()=>complete(new Error('Lokale Laufzeit hat das Zeitlimit erreicht.')),90000);
    signal.addEventListener('abort',abort,{once:true});
    worker.onerror=()=>complete(new Error('Lokale Tabellenlaufzeit konnte nicht gestartet werden.'));
    worker.onmessageerror=()=>complete(new Error('Lokaler Prüfbeleg konnte nicht gelesen werden.'));
    worker.onmessage=({data})=>{
      if (finished) return;
      if (data?.type==='processing') { onProcessing(); return; }
      if (data?.type!=='result') {
        complete(new Error('Datei oder lokale Laufzeit konnte unter dem begrenzten Prüfvertrag nicht verarbeitet werden.'));
        return;
      }
      try { complete(null,checkedReport(data.report,hash,byteCount,format,industry)); }
      catch (reason) { complete(reason); }
    };
    if (signal.aborted) { abort(); return; }
    try {
      // Transfer ownership only to the same-device worker. Never fetch the file.
      worker.postMessage({type:'inspect',format,industry,delimiter:format==='xlsx'?'':delimiter,bytes:source},[source]);
    } catch (reason) { complete(reason); }
  });
}
