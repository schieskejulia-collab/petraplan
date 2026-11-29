import { useMemo, useRef, useState } from "react";
import { Link } from "wouter";
import {
  archivedIssueExplanation, archivedIssueKinds, archivedReportByteLimit,
  issuesForHeader, originalAtIssue, parseArchivedSapReport, rowsForHeader,
  type ArchivedIssue, type ArchivedRow, type ArchivedSapReport,
} from "@/lib/bridge-archived-report";

type Loaded = { report: ArchivedSapReport; file: File; sha256: string };
const button = "rounded-xl border px-3 py-2 text-sm font-semibold disabled:opacity-50";
const panel = "rounded-2xl border bg-card p-4 shadow-sm";
const breakAnywhere = { overflowWrap: "anywhere" as const };

function RawValue({ value }: { value: unknown }) {
  return <pre className="max-h-64 overflow-auto whitespace-pre-wrap rounded-lg bg-muted/50 p-3 text-xs" style={breakAnywhere}>{JSON.stringify(value, null, 2)}</pre>;
}

function SourceRow({ row, source }: { row: ArchivedRow; source: "headers" | "items" }) {
  const fields = source === "headers"
    ? ["SalesOrder", "TotalNetAmount", "TransactionCurrency", "CreationDate", "OverallSDProcessStatus"]
    : ["SalesOrder", "SalesOrderItem", "Material", "RequestedQuantity", "RequestedQuantityUnit", "NetPriceAmount", "NetPriceQuantity", "NetPriceQuantityUnit", "NetAmount", "TransactionCurrency"];
  return <article className="min-w-0 rounded-xl border p-3">
    <p className="text-sm font-semibold">{source === "headers" ? "Auftragskopf" : "Position"} · Quellzeile {row.index + 1}</p>
    <p className="mt-1 break-all font-mono text-[11px] text-muted-foreground">{source === "headers" ? "Köpfe" : "Positionen"}:{row.path}</p>
    <dl className="mt-3 divide-y">
      {fields.map(field => <div key={field} className="grid min-w-0 grid-cols-2 gap-3 py-2 text-xs">
        <dt className="text-muted-foreground" style={breakAnywhere}>{field}</dt>
        <dd className="min-w-0 whitespace-pre-wrap font-mono" style={breakAnywhere}>{Object.hasOwn(row.values, field) ? JSON.stringify(row.values[field]) : "Feld fehlt"}</dd>
      </div>)}
    </dl>
    <details className="mt-2">
      <summary className="cursor-pointer py-2 text-xs font-semibold">Alle Originalfelder und Herkunft</summary>
      <RawValue value={row.values} />
      <p className="mt-2 text-xs text-muted-foreground" style={breakAnywhere}>Quelle: {row.sourceScope}<br />Referenz: {row.reference}</p>
    </details>
  </article>;
}

function Issue({ issue, report }: { issue: ArchivedIssue; report: ArchivedSapReport }) {
  const original = originalAtIssue(report, issue);
  return <details className="min-w-0 rounded-xl border p-3">
    <summary className="cursor-pointer text-sm font-semibold" style={breakAnywhere}>{issue.code}</summary>
    <p className="mt-2 text-xs text-muted-foreground">{archivedIssueKinds[issue.kind]}</p>
    <p className="mt-2 text-sm leading-relaxed">{archivedIssueExplanation(issue.code)}</p>
    <p className="mt-2 break-all font-mono text-xs">{issue.source === "headers" ? "Köpfe" : issue.source === "items" ? "Positionen" : "Gesamtlauf"}:{issue.path || "/"}</p>
    <div className="mt-3 text-xs">
      <p className="mb-1 font-semibold">Gespeicherter Originalwert an dieser Fundstelle</p>
      {original.present ? <RawValue value={original.value} /> : <p>Kein Wert an dieser Stelle vorhanden.</p>}
    </div>
  </details>;
}

const amountLabels = {
  not_comparable: "Nicht verglichen", observed_equal: "Beobachtete Gleichheit", observed_different: "Beobachtete Abweichung",
};
const loadLabels: Record<string, string> = {
  invalid: "Quellvertrag nicht erfüllt", ambiguous: "Mehrdeutig", partial: "Teilweise beobachtet",
  not_loaded: "Nicht geladen", deferred: "Nur verlinkt", not_requested: "Nicht angefragt",
  failed: "Abruf fehlgeschlagen", scope_mismatch: "Abweichender Quellenbereich",
  none_observed: "Keine Position beobachtet", observed: "Positionen beobachtet",
  loaded_empty: "Als vollständig und leer erklärt", loaded_in_declared_scope: "Im erklärten Umfang geladen",
};

export default function ArchivedReportsPage() {
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<number | null>(null);
  const [tab, setTab] = useState<"orders" | "issues">("orders");
  const [kind, setKind] = useState("");
  const [code, setCode] = useState("");
  const [visible, setVisible] = useState(30);
  const fileInput = useRef<HTMLInputElement>(null);
  const generation = useRef(0);
  const report = loaded?.report;
  const header = report?.result.headers.find(row => row.index === selected);
  const order = report?.result.orders.find(row => row.headerIndex === selected);
  const matchingItems = useMemo(() => report && header ? rowsForHeader(report, header) : [], [report, header]);
  const orderIssues = useMemo(() => report && header ? issuesForHeader(report, header) : [], [report, header]);
  const codes = useMemo(() => report ? [...new Set(report.result.issues.map(issue => issue.code))].sort() : [], [report]);
  const filtered = useMemo(() => report?.result.issues.filter(issue => (!kind || issue.kind === kind) && (!code || issue.code === code)) ?? [], [report, kind, code]);
  const globalIssues = report?.result.issues.filter(issue => issue.source === "batch" || !issue.path.startsWith("/d/results/")) ?? [];

  function clear() {
    generation.current++;
    setLoaded(null); setSelected(null); setError(null); setBusy(false);
    if (fileInput.current) fileInput.current.value = "";
  }

  async function open(file: File) {
    const current = ++generation.current;
    setLoaded(null); setSelected(null); setError(null); setBusy(true);
    try {
      if (file.size > archivedReportByteLimit) throw new Error("Der Prüfbericht ist zu groß. Erlaubt sind höchstens 2 MiB.");
      const bytes = await file.arrayBuffer();
      const parsed = parseArchivedSapReport(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
      const digest = await crypto.subtle.digest("SHA-256", bytes);
      const sha = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
      if (current !== generation.current) return;
      setLoaded({ report: parsed, file, sha256: sha });
      setSelected(parsed.result.headers[0]?.index ?? null);
      setKind(""); setCode(""); setVisible(30); setTab("orders");
    } catch (err) {
      if (current === generation.current) setError(err instanceof Error ? err.message : "Der Bericht konnte nicht geöffnet werden.");
    } finally {
      if (current === generation.current) setBusy(false);
    }
  }

  function download() {
    if (!loaded) return;
    const url = URL.createObjectURL(loaded.file);
    const anchor = document.createElement("a");
    anchor.href = url; anchor.download = loaded.file.name; anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return <main className="min-h-screen bg-background text-foreground">
    <div className="mx-auto max-w-3xl space-y-4 px-4 py-6">
      <header className="space-y-3">
        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-muted-foreground">PetraPlan · Archivierte Läufe</p>
        <h1 className="text-3xl font-semibold">Prüfberichte</h1>
        <p className="text-sm leading-relaxed text-muted-foreground">Gesicherte Ergebnisse mit Originalwerten und Fundstellen ansehen.</p>
        <nav className="flex flex-wrap gap-2" aria-label="App-Navigation"><Link className={button} href="/cases">Fälle</Link><Link className={button} href="/translator">Übersetzer</Link></nav>
      </header>

      <section className={panel} aria-labelledby="open-report">
        <h2 id="open-report" className="text-lg font-semibold">Gespeicherten Lauf öffnen</h2>
        <p className="mt-2 text-sm leading-relaxed text-muted-foreground">Wähle die JSON-Berichtsdatei aus dem gesicherten Erstlauf. Sie wird nur in diesem Browser angezeigt. Es wird keine neue Prüfung gestartet und nichts als Fall gespeichert.</p>
        <label htmlFor="archived-report-file" className="sr-only">JSON-Prüfbericht auswählen</label>
        <input ref={fileInput} id="archived-report-file" type="file" accept=".json,application/json" className="sr-only" disabled={busy} onChange={event => {
          const file = event.currentTarget.files?.[0];
          event.currentTarget.value = "";
          if (file) void open(file);
        }} />
        <div className="mt-4 flex flex-wrap gap-2"><button type="button" className={button} disabled={busy} onClick={() => fileInput.current?.click()}>{busy ? "Bericht wird gelesen…" : "Prüfbericht öffnen"}</button>{loaded && <button type="button" className={button} onClick={clear}>Bericht schließen</button>}</div>
        {error && <p role="alert" className="mt-3 rounded-xl border p-3 text-sm">{error}</p>}
      </section>

      {report && loaded && <>
        <section className={panel} aria-labelledby="run-state">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Archivierter lokaler Lauf · Ansicht</p>
          <h2 id="run-state" className="mt-1 text-xl font-semibold">{report.result.structurallyReadable ? "Struktur im Lauf lesbar" : "Quellvertrag im Lauf nicht erfüllt"}</h2>
          <p className="mt-2 text-sm leading-relaxed">Diese Ansicht zeigt, was der damalige Adapter ausgegeben hat. Meldungen enthalten auch Unterschiede zum Quellvertrag. Ihre Anzahl ist keine Anzahl bestätigter Geschäftsfehler.</p>
          <p className="mt-2 text-sm font-semibold">Keine aktuelle fachliche Freigabe aus dieser Ansicht.</p>
          <div className="mt-4 grid grid-cols-2 gap-2">
            {[["Kopfsätze", report.result.headers.length], ["Positionssätze", report.result.items.length], ["Adaptermeldungen", report.result.issues.length], ["Nicht verglichene Auftragsstände", report.result.orders.filter(item => item.amountComparison === "not_comparable").length]].map(([label, count]) => <div key={label} className="rounded-xl border p-3"><p className="text-2xl font-semibold">{count}</p><p className="mt-1 text-xs text-muted-foreground">{label}</p></div>)}
          </div>
          <details className="mt-4 rounded-xl border p-3">
            <summary className="cursor-pointer text-sm font-semibold">Lauf und Dateiidentität</summary>
            <dl className="mt-3 space-y-3 text-xs" style={breakAnywhere}>
              <div><dt className="text-muted-foreground">Datei</dt><dd>{loaded.file.name}</dd></div>
              <div><dt className="text-muted-foreground">SHA-256 dieser geladenen Datei</dt><dd className="font-mono">{loaded.sha256}</dd></div>
              <div><dt className="text-muted-foreground">Laufkennung</dt><dd>{report.runId}</dd></div>
              <div><dt className="text-muted-foreground">Im Bericht angegebener Zeitpunkt</dt><dd>{report.completedAt}</dd></div>
              <div><dt className="text-muted-foreground">Im Bericht angegebener Implementierungscommit</dt><dd className="font-mono">{report.implementationCommitReportedByPackage}</dd></div>
              <div><dt className="text-muted-foreground">Adapter / Katalog</dt><dd>{report.result.adapterVersion} / {report.result.catalogueVersion}</dd></div>
            </dl>
            <p className="mt-3 text-xs leading-relaxed text-muted-foreground">Die Datei-Prüfsumme wird hier berechnet. Herkunft, Eingabe-Prüfsummen, Codeversion und Zeitpunkt sind Angaben des Berichts und werden durch das Öffnen nicht unabhängig bestätigt. Der hinterlegte Katalog wurde in diesem Lauf nicht live gelesen.</p>
            <details className="mt-3"><summary className="cursor-pointer text-xs font-semibold">Im Bericht angegebene Quell- und Codeprüfsummen</summary><RawValue value={{ inputs: report.inputHashes, code: report.frozenSourceHashes }} /></details>
            <button type="button" className={`${button} mt-3`} onClick={download}>Originalbericht herunterladen</button>
          </details>
        </section>

        <div className="grid grid-cols-2 gap-2 rounded-xl border p-1" aria-label="Berichtsansicht">
          <button type="button" className={`${button} ${tab === "orders" ? "bg-muted" : ""}`} aria-pressed={tab === "orders"} onClick={() => setTab("orders")}>Aufträge</button>
          <button type="button" className={`${button} ${tab === "issues" ? "bg-muted" : ""}`} aria-pressed={tab === "issues"} onClick={() => setTab("issues")}>Alle Meldungen</button>
        </div>

        {tab === "orders" && <section className={`${panel} space-y-4`} aria-labelledby="orders-title">
          <h2 id="orders-title" className="text-lg font-semibold">Auftragsstände im Original</h2>
          <label className="block text-sm font-semibold">Auftragskopf auswählen
            <select className="mt-2 block w-full min-w-0 rounded-xl border bg-background p-3 text-sm" value={selected ?? ""} onChange={event => setSelected(Number(event.target.value))} disabled={!report.result.headers.length}>
              {!report.result.headers.length && <option value="">Keine Kopfzeilen enthalten</option>}
              {report.result.headers.map(row => <option key={row.index} value={row.index}>{typeof row.values.SalesOrder === "string" ? row.values.SalesOrder : "Unbekannte Kennung"} · Kopfzeile {row.index + 1}</option>)}
            </select>
          </label>
          <p className="text-xs leading-relaxed text-muted-foreground">Mehrfach vorhandene Schlüssel bleiben eigene Quellzeilen. Es wird keine Fassung automatisch ausgewählt oder zusammengeführt.</p>
          {header && <>
            <div className="rounded-xl bg-muted/50 p-3 text-sm">
              <p><strong>Ladezustand:</strong> {order ? loadLabels[order.itemLoadState] : "Kein Auftragsbefund gespeichert"}</p>
              <p className="mt-1"><strong>Betragsvergleich:</strong> {order ? amountLabels[order.amountComparison] : "Kein Vergleich gespeichert"}</p>
              <p className="mt-1"><strong>Abdeckung:</strong> {order?.coverage === "partial" ? "Teilweise beobachtet" : order?.coverage === "caller_declared_complete" ? "Vom Aufrufer als vollständig erklärt" : "Nicht belegt"}</p>
              <p className="mt-2 text-xs text-muted-foreground">Auch beobachtete Betragsgleichheit ist keine fachliche Freigabe.</p>
            </div>
            <SourceRow row={header} source="headers" />
            <div className="space-y-3">
              <h3 className="font-semibold">Gleiche Auftragskennung in den Positionen ({matchingItems.length})</h3>
              <p className="text-xs leading-relaxed text-muted-foreground">Diese Anzeige gruppiert identische Quellkennungen. Sie bestätigt keine fachliche Beziehung und ersetzt die damalige Kandidatenzuordnung nicht.</p>
              {matchingItems.length ? matchingItems.map(row => <SourceRow key={row.index} row={row} source="items" />) : <p className="text-sm">Keine Position mit gleicher Kennung in dieser Datei beobachtet. Ob Positionen tatsächlich fehlen, ist damit nicht entschieden.</p>}
            </div>
            <div className="space-y-2"><h3 className="font-semibold">Adaptermeldungen zu diesen Quellzeilen ({orderIssues.length})</h3>{orderIssues.length ? orderIssues.map((issue, n) => <Issue key={n} issue={issue} report={report} />) : <p className="text-sm">Keine zeilenbezogene Meldung gespeichert. Das ist kein Nachweis einer vollständigen fachlichen Prüfung.</p>}</div>
          </>}
          <details className="rounded-xl border p-3"><summary className="cursor-pointer text-sm font-semibold">Übergreifende Meldungen ({globalIssues.length})</summary><div className="mt-3 space-y-2">{globalIssues.map((issue, n) => <Issue key={n} issue={issue} report={report} />)}</div></details>
        </section>}

        {tab === "issues" && <section className={`${panel} space-y-3`} aria-labelledby="issues-title">
          <h2 id="issues-title" className="text-lg font-semibold">Gespeicherte Adaptermeldungen</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="text-sm font-semibold">Bereich<select className="mt-2 block w-full rounded-xl border bg-background p-2 text-sm" value={kind} onChange={event => { setKind(event.target.value); setVisible(30); }}><option value="">Alle Bereiche</option>{Object.entries(archivedIssueKinds).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
            <label className="min-w-0 text-sm font-semibold">Meldungscode<select className="mt-2 block w-full min-w-0 rounded-xl border bg-background p-2 text-xs" value={code} onChange={event => { setCode(event.target.value); setVisible(30); }}><option value="">Alle Codes</option>{codes.map(value => <option key={value} value={value}>{value}</option>)}</select></label>
          </div>
          <p className="text-xs text-muted-foreground">{filtered.length} Meldungen im Filter · ursprüngliche Reihenfolge</p>
          {filtered.slice(0, visible).map((issue, n) => <Issue key={`${kind}-${code}-${n}`} issue={issue} report={report} />)}
          {visible < filtered.length && <button type="button" className={`${button} w-full`} onClick={() => setVisible(value => value + 30)}>Weitere Meldungen anzeigen</button>}
        </section>}

        <p className="pb-6 text-xs leading-relaxed text-muted-foreground">Separate Kontrollauswertungen und Lösungsschlüssel werden hier nicht als Adapterergebnisse angezeigt. Beim Schließen oder Neuladen der Seite endet die Anzeige; die Originaldatei bleibt bei dir.</p>
      </>}
    </div>
  </main>;
}
