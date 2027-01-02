import { useEffect, useRef, useState } from 'react';
import TabularInspectionPanel from './TabularInspectionPanel';
import { checkLocalSourceSize, inspectLocalSource, type LocalSourceInspection, type LocalSourceKind } from '@/lib/bridge-local-source-intake';

const display = (value: unknown) => {
  const text = JSON.stringify(value) ?? 'nicht vorhanden';
  return text.length > 300 ? text.slice(0, 300) + '…' : text;
};

export default function LocalSourceInspectionPanel({ openReports, industry }: { openReports: () => void; industry:string }) {
  const [kind, setKind] = useState<LocalSourceKind|'tabular'>('sap');
  const [file, setFile] = useState<File | null>(null);
  const [items, setItems] = useState<File | null>(null);
  const [result, setResult] = useState<LocalSourceInspection | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [inputVersion, setInputVersion] = useState(0);
  const generation = useRef(0);

  useEffect(() => () => { generation.current += 1; }, []);

  const reset = () => {
    generation.current += 1;
    setFile(null); setItems(null); setResult(null); setError(null); setBusy(false);
    setInputVersion(v => v + 1);
  };

  const inspect = async () => {
    if (!file || busy || kind==='tabular') return;
    const run = ++generation.current;
    setResult(null); setError(null); setBusy(true);
    try {
      checkLocalSourceSize(kind, file.size);
      if (items && kind === 'sap') checkLocalSourceSize(kind, items.size);
      const primary = new Uint8Array(await file.arrayBuffer());
      const inspection = kind === 'sap'
        ? await inspectLocalSource({ kind, headers: primary, ...(items ? { items: new Uint8Array(await items.arrayBuffer()) } : {}) })
        : await inspectLocalSource({ kind, message: primary });
      if (generation.current === run) setResult(inspection);
    } catch (reason) {
      if (generation.current === run) setError(reason instanceof Error ? reason.message : 'Lokale Vorprüfung fehlgeschlagen.');
    } finally {
      if (generation.current === run) setBusy(false);
    }
  };

  return <section className="space-y-4 rounded-2xl border bg-card p-4 shadow-sm" aria-labelledby="local-export-title">
    <div>
      <h2 id="local-export-title" className="text-xl font-semibold">Lokale Quellen prüfen</h2>
      <p className="mt-1 text-sm text-muted-foreground">Testexporte auf diesem Gerät lesen, ohne Upload, Live-Verbindung oder Fallanlage.</p>
    </div>
    <div className="grid grid-cols-2 gap-2" role="group" aria-label="Quellformat">
      {(['sap', 'edifact', 'tabular'] as const).map(value => <button key={value} type="button" aria-pressed={kind === value}
        onClick={() => { if (kind !== value) { reset(); setKind(value); } }}
        className={`min-h-11 rounded-xl border px-3 py-2 text-sm font-semibold ${kind === value ? 'bg-foreground text-background' : 'bg-background'}`}>
        {value === 'sap' ? 'SAP OData V2' : value==='edifact'?'EDIFACT ORDERS':'CSV / TXT / XLSX'}
      </button>)}
    </div>
    {kind==='tabular'?<TabularInspectionPanel key={industry} industry={industry}/>:<>
    <div className="space-y-3" key={inputVersion}>
      <label className="block text-sm font-medium">
        {kind === 'sap' ? 'Auftragsköpfe / A_SalesOrder (.json)' : 'Einzelne ORDERS D96A-Nachricht (.edi, .txt)'}
        <input type="file" accept={kind === 'sap' ? '.json,application/json' : '.edi,.edifact,.txt,text/plain'}
          disabled={busy} className="mt-2 block w-full min-w-0 text-xs file:mr-2 file:rounded-lg file:border file:bg-background file:px-3 file:py-2"
          onChange={event => { generation.current += 1; setFile(event.target.files?.[0] ?? null); setResult(null); setError(null); }} />
      </label>
      {kind === 'sap' && <label className="block text-sm font-medium">
        Auftragspositionen / A_SalesOrderItem (optional)
        <input type="file" accept=".json,application/json" disabled={busy}
          className="mt-2 block w-full min-w-0 text-xs file:mr-2 file:rounded-lg file:border file:bg-background file:px-3 file:py-2"
          onChange={event => { generation.current += 1; setItems(event.target.files?.[0] ?? null); setResult(null); setError(null); }} />
      </label>}
      <p className="text-xs text-muted-foreground">{kind === 'sap'
        ? 'Originale OData-Collection mit d.results; je Datei max. 1 MiB. Bei eingebetteten Positionen keine zweite Datei wählen.'
        : 'Nur der vorhandene begrenzte ORDERS-D96A-Testinspektor, UTF-8, max. 256 KiB; keine vollständige EDIFACT-Validierung.'}</p>
    </div>
    <div className="flex flex-wrap gap-2">
      <button type="button" className="min-h-11 flex-1 rounded-xl bg-foreground px-4 py-2 text-sm font-semibold text-background disabled:opacity-40"
        disabled={!file || busy} onClick={() => void inspect()}>{busy ? 'Prüfe lokal…' : 'Vorprüfung starten'}</button>
      <button type="button" className="min-h-11 rounded-xl border px-4 py-2 text-sm" onClick={reset}>Leeren</button>
    </div>
    {error && <p role="alert" className="rounded-xl border p-3 text-sm">{error}</p>}
    {result && <div className="space-y-3 rounded-xl border p-3" aria-live="polite">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <h3 className="font-semibold">{result.parseState === 'BLOCKED' ? 'Struktur blockiert' : 'Quellbeobachtungen vorhanden'}</h3>
        <span className="rounded-full border px-2 py-1 text-xs font-medium">Keine Fallfreigabe</span>
      </div>
      <p className="text-xs text-muted-foreground">Quellidentität unbestätigt · Keine Fallanlage · Keine bestätigte Zuordnung oder Aussage</p>
      <div className="grid grid-cols-2 gap-2 text-sm">
        <div className="rounded-lg border p-2"><strong className="block text-lg">{result.observationCount}</strong>Beobachtete Felder</div>
        <div className="rounded-lg border p-2"><strong className="block text-lg">{result.findings.length}</strong>Adapterbefunde</div>
      </div>
      <div className="space-y-2">
        {result.files.map(receipt => <div key={receipt.role} className="rounded-lg border p-2 text-xs">
          <strong>{receipt.role === 'headers' ? 'Auftragsköpfe' : receipt.role === 'items' ? 'Positionen' : 'Nachricht'} · {receipt.bytes.toLocaleString('de-DE')} Byte</strong>
          <code className="mt-1 block break-all text-muted-foreground">SHA-256: {receipt.sha256}</code>
        </div>)}
      </div>
      <details className="rounded-lg border p-3 text-xs">
        <summary className="cursor-pointer font-semibold">Beobachtete Werte und Fundstellen</summary>
        <p className="mt-2 text-muted-foreground">Gelesene Darstellung, keine fachliche Bedeutung. Original-Hash oben.</p>
        <div className="mt-2 space-y-2">
          {result.observations.slice(0, 40).map((observation, index) => <div key={index} className="rounded-lg border p-2">
            <strong>{observation.field}</strong><pre className="mt-1 whitespace-pre-wrap break-all">{display(observation.rawValue)}</pre>
            <code className="block break-all text-muted-foreground">{observation.locator}</code>
          </div>)}
          {result.observationCount > 40 && <p>Anzeige auf die ersten 40 Beobachtungen begrenzt.</p>}
        </div>
      </details>
      <details className="rounded-lg border p-3 text-xs">
        <summary className="cursor-pointer font-semibold">Befunde und offener Adaptervertrag</summary>
        <div className="mt-2 space-y-2">{result.findings.slice(0, 40).map((finding, i) => <div key={i} className="rounded-lg border p-2">
          <strong className="break-all">{finding.code}</strong><code className="block break-all text-muted-foreground">{finding.location}</code>
        </div>)}
        {result.findings.length > 40 && <p>Anzeige auf die ersten 40 Befunde begrenzt.</p>}
        {result.contract.checks.filter(check => !check.passed).map(check => <p key={check.id}><strong>{check.label}</strong><br/>{check.safeAction}</p>)}</div>
      </details>
      <p className="text-xs text-muted-foreground">Nur diese lokale Vorprüfung. Die Datei wird nicht in einer Fallakte gespeichert. Erst verifizierte Quelle und bestätigte fachliche Zuordnung erlauben weitere Schritte.</p>
    </div>}
    </>}
    <button type="button" className="text-sm font-medium underline underline-offset-2" onClick={openReports}>Vorhandenen archivierten SAP-Prüfbericht öffnen</button>
  </section>;
}
