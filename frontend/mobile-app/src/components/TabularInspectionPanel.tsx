import { useEffect, useRef, useState } from 'react';
import { inspectTabularInBrowser, tabularFormat, type TabularDelimiter, type TabularReport } from '@/lib/bridge-tabular-browser';

const PAGE_COLUMNS=8;
const visible=(value:string)=>value.length>240?value.slice(0,240)+'…':value;
const kindLabel:Record<string,string> = {
  formula_text:'Formeltext · nicht ausgeführt', parsed_number:'Zahlenbeobachtung',
  parsed_datetime:'Datumsbeobachtung', parsed_duration:'Zeitdauer', error_text:'Fehlertext',
  text:'Text', boolean:'Boolesch', empty:'Leer',
};

function TabularReportView({report}:{report:TabularReport}) {
  const [sheetIndex,setSheetIndex]=useState(0);
  const [columnPage,setColumnPage]=useState(0);
  const sheet=report.sheets[sheetIndex];
  const start=columnPage*PAGE_COLUMNS+1;
  const end=Math.min(start+PAGE_COLUMNS-1,sheet.columnCount);
  const columns=Array.from({length:Math.max(0,end-start+1)},(_,i)=>start+i);
  return <div className="space-y-3 rounded-xl border p-3" aria-live="polite">
    <div className="flex flex-wrap items-start justify-between gap-2">
      <h3 className="font-semibold">Tabellenbeobachtungen vorhanden</h3>
      <span className="rounded-full border px-2 py-1 text-xs font-medium">Keine Fallfreigabe</span>
    </div>
    <p className="text-xs text-muted-foreground">Quellidentität unbestätigt · Keine Fallanlage · Keine fachliche Zuordnung</p>
    {report.industry && <p className="text-xs" data-testid="tabular-industry">Kontext: {report.industry.label} · nur Benutzerauswahl</p>}
    <div className="rounded-lg border p-2 text-xs">
      <strong>{report.format.toUpperCase()} · {report.receipt.bytes.toLocaleString('de-DE')} Byte</strong>
      <code className="mt-1 block break-all text-muted-foreground">SHA-256: {report.receipt.sha256}</code>
    </div>
    <label className="block text-sm font-medium">Tabelle
      <select aria-label="Tabelle" value={sheetIndex} onChange={event=>{setSheetIndex(Number(event.target.value));setColumnPage(0);}}
        className="mt-1 block w-full min-w-0 rounded-lg border bg-background px-2 py-2 text-sm">
        {report.sheets.map((item,i)=><option key={i} value={i}>{item.name}</option>)}
      </select>
    </label>
    <div className="grid grid-cols-3 gap-1 text-xs">
      {[['Zeilen',sheet.rowCount],['Spalten',sheet.columnCount],['Zellen',sheet.cellCount]].map(([label,count])=>
        <div key={label} className="rounded-lg border p-2"><strong className="block text-base">{count}</strong>{label}</div>)}
    </div>
    {sheet.varyingRowWidths&&<p className="text-xs">Unterschiedliche Zeilenbreiten beobachtet.</p>}
    {sheet.previewTruncated&&<p className="text-xs text-muted-foreground">Vorschau: {sheet.preview.length} von {sheet.rowCount} Zeilen.
      {sheet.previewBudgetReached?' Größenlimit der Vorschau erreicht.':''} Die Quellzählung bleibt vollständig.</p>}
    {columns.length>0&&sheet.preview.length>0&&<>
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <button type="button" className="rounded-lg border px-2 py-2 disabled:opacity-40" disabled={columnPage===0}
          onClick={()=>setColumnPage(p=>p-1)}>Vorherige Spalten</button>
        <span>Spalten {start}–{end}</span>
        <button type="button" className="rounded-lg border px-2 py-2 disabled:opacity-40" disabled={end>=sheet.columnCount}
          onClick={()=>setColumnPage(p=>p+1)}>Weitere Spalten</button>
      </div>
      <div className="min-w-0 overflow-x-auto rounded-lg border">
        <table className="w-full border-collapse text-left text-xs" aria-label="Beobachtete Tabellenwerte">
          <thead><tr><th className="border-b p-2">Zeile</th>{columns.map(col=><th className="border-b p-2" key={col}>{col}</th>)}</tr></thead>
          <tbody>{sheet.preview.map(row=><tr key={row.row}><th scope="row" className="border-b p-2 align-top">{row.row}</th>
            {columns.map(col=>{
              const cell=row.cells.find(item=>item.column===col);
              const value=cell?.observedValue;
              return <td key={col} className="min-w-24 max-w-48 border-b border-l p-2 align-top">
                {cell?<><span className="block whitespace-pre-wrap break-all">{value===null?'(leer)':value===''?'(leerer Text)':visible(String(value))}</span>
                  <span className="mt-1 block text-muted-foreground">{kindLabel[cell.kind]??'Beobachtung'}</span>
                  {cell.numberFormat&&cell.numberFormat!=='General'&&<span className="mt-1 block break-all text-muted-foreground">Format: {visible(cell.numberFormat)}</span>}
                </>:<span className="text-muted-foreground">—</span>}
              </td>;
            })}</tr>)}</tbody>
        </table>
      </div>
    </>}
    {sheet.preview.length===0&&<p className="text-xs text-muted-foreground">Keine Zeile im Vorschaufenster.</p>}
    <p className="text-xs text-muted-foreground">Anzeige je Feld auf 240 Zeichen begrenzt. Zeilen und Spalten sind physische Positionen, keine bestätigten Feldbedeutungen. Excel-Formeln werden nicht ausgeführt.</p>
  </div>;
}

export default function TabularInspectionPanel({industry}:{industry:string}) {
  const [file,setFile]=useState<File|null>(null);
  const [delimiter,setDelimiter]=useState<TabularDelimiter>(',');
  const [report,setReport]=useState<TabularReport|null>(null);
  const [error,setError]=useState<string|null>(null);
  const [phase,setPhase]=useState<'idle'|'loading'|'processing'>('idle');
  const [version,setVersion]=useState(0);
  const current=useRef<AbortController|null>(null);
  useEffect(()=>()=>{current.current?.abort();current.current=null;},[]);
  const busy=phase!=='idle';
  const reset=()=>{
    current.current?.abort(); current.current=null;
    setFile(null);setReport(null);setError(null);setPhase('idle');setVersion(v=>v+1);
  };
  const inspect=async()=>{
    if(!file||current.current)return;
    const run=new AbortController();current.current=run;
    setReport(null);setError(null);setPhase('loading');
    try{
      const result=await inspectTabularInBrowser({file,industry,delimiter,signal:run.signal,
        onProcessing:()=>{if(current.current===run)setPhase('processing');}});
      if(current.current===run)setReport(result);
    }catch(reason){
      if(current.current===run&&!run.signal.aborted)setError(reason instanceof Error?reason.message:'Lokale Prüfung fehlgeschlagen.');
    }finally{
      if(current.current===run){current.current=null;setPhase('idle');}
    }
  };
  return <div className="space-y-3" aria-label="Tabellenimport">
    <label className="block text-sm font-medium" key={version}>Tabellendatei (.csv, .txt, .xlsx)
      <input type="file" accept=".csv,.txt,.xlsx,text/csv,text/plain,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        disabled={busy} className="mt-2 block w-full min-w-0 text-xs file:mr-2 file:rounded-lg file:border file:bg-background file:px-3 file:py-2"
        onChange={e=>{const selected=e.target.files?.[0]??null;setFile(selected);setReport(null);setError(null);
          setDelimiter(selected&&tabularFormat(selected.name)==='txt'?'\t':',');}}/>
    </label>
    {file&&tabularFormat(file.name)!=='xlsx'&&<label className="block text-sm font-medium">Trennzeichen
      <select value={delimiter} disabled={busy} onChange={e=>{setDelimiter(e.target.value as TabularDelimiter);setReport(null);setError(null);}}
        className="mt-1 block w-full rounded-lg border bg-background px-3 py-2 text-sm">
        <option value=",">Komma (,)</option><option value=";">Semikolon (;)</option><option value={'\t'}>Tabulator</option>
      </select>
    </label>}
    <p className="text-xs text-muted-foreground">Max. 1 MiB, UTF-8 für Texttabellen. Beim ersten Start werden ca. 14 MB Programmdaten geladen. Deine Datei wird nicht hochgeladen.</p>
    <div className="flex flex-wrap gap-2">
      <button type="button" disabled={!file||busy} onClick={()=>void inspect()}
        className="min-h-11 flex-1 rounded-xl bg-foreground px-4 py-2 text-sm font-semibold text-background disabled:opacity-40">
        {phase==='loading'?'Lokale Laufzeit lädt…':phase==='processing'?'Prüfe lokal…':'Vorprüfung starten'}
      </button>
      <button type="button" className="min-h-11 rounded-xl border px-4 py-2 text-sm" onClick={reset}>{busy?'Abbrechen':'Leeren'}</button>
    </div>
    {error&&<p role="alert" className="rounded-xl border p-3 text-sm">{error}</p>}
    {report&&<TabularReportView report={report}/>}
  </div>;
}
