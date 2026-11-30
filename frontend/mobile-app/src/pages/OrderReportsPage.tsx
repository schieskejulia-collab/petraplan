import { useEffect, useRef, useState } from "react";
import { Link } from "wouter";
import { originalAtLocation, orderReportByteLimit, outcomeLabels, parseOrderReport, reviewCounts,
  type DisplayAssessment, type OrderReport } from "@/lib/bridge-order-report";

const button = "rounded-xl border px-3 py-2 text-sm font-semibold disabled:opacity-50";
const panel = "min-w-0 rounded-2xl border bg-card p-4";
const wrap = { overflowWrap: "anywhere" as const };
type View = "overview" | "checks" | "transfer" | "sources" | "file";
const titles: Record<View, string> = { overview: "Gesamtbild", checks: "Regelprüfungen", transfer: "Übertragung", sources: "Originaldaten", file: "Belegbasis" };
const stateLabels: Record<string, string> = {
  complete: "vollständig laut Abrufannahmen", ordered_prefix: "nur geordneter Anfang", unknown: "ungeklärt",
  running: "läuft", completed: "abgeschlossen", restricted: "eingeschränkt", failed: "fehlgeschlagen",
  accepted: "empfangen", duplicate: "Wiederholung", conflict: "Konflikt", integrity_mismatch: "Sollabweichung",
  not_started: "nicht begonnen", received: "empfangen", unreceived: "nicht empfangen", processed: "verarbeitet",
  processing_unconfirmed: "Verarbeitung unbestätigt", processing_failed: "Verarbeitung fehlgeschlagen",
  not_available: "kein Vergleich belegt", match: "stimmt überein", mismatch: "weicht ab",
};
const readableState = (value: string) => Object.hasOwn(stateLabels, value) ? stateLabels[value] : value;
const codeTitles: Record<string, string> = {
  TOTAL_MISMATCH: "Kopfsumme weicht von den Positionen ab", ITEM_AMOUNT_MISMATCH: "Positionsbetrag weicht von der Berechnung ab",
  CURRENCY_MISMATCH: "Währungen stimmen nicht überein", NO_ITEMS: "Auftrag ohne Positionen im vollständigen Abrufumfang",
  DUP_HEADER_KEY: "Auftragskopf mehrfach vorhanden", DUP_ITEM_KEY: "Positionsschlüssel mehrfach vorhanden", ORPHAN_ITEM: "Position ohne Auftragskopf",
  U_RETRIEVAL_INCOMPLETE: "Abrufumfang reicht für die Entscheidung nicht aus", U_KEY_CONFLICT: "Schlüsselkonflikt verhindert die Entscheidung",
  U_CURRENCY_NO_RATE: "Währungsumrechnung nicht belegt", U_UNIT_CONVERSION: "Einheitenumrechnung nicht belegt",
  U_ROUNDING_UNDEFINED: "Rundungsregel fehlt", U_SEMANTICS_UNDOCUMENTED: "Fachliche Bedeutung nicht dokumentiert",
  FORMAT_ERROR: "Feldformat weicht vom Profil ab", MISSING_FIELD: "Pflichtfeld fehlt", DEPENDENCY_INVALID: "Benötigte Grundlage ist ungültig",
};
const readableCode = (code: string) => Object.hasOwn(codeTitles, code) ? codeTitles[code] : "Gespeicherte Regelbewertung";
const assessmentTitle = (a: DisplayAssessment) => a.outcome === "passed" ? "Diese Regel ist laut Bericht erfüllt"
  : a.outcome === "not_evaluated" ? "Diese Regel wurde nicht ausgewertet" : readableCode(a.code);
function Raw({ value }: { value: unknown }) {
  return <pre className="max-h-72 overflow-auto whitespace-pre-wrap rounded-xl bg-muted/50 p-3 text-xs" style={wrap}>{JSON.stringify(value, null, 2)}</pre>;
}
function Assessment({ value, report }: { value: DisplayAssessment; report: OrderReport }) {
  return <div className={`${panel} space-y-3`}>
    <p className="text-sm font-semibold">{outcomeLabels[value.outcome]} · {value.ruleId}</p>
    <h2 className="font-semibold">{assessmentTitle(value)}</h2>
    <p className="font-mono text-sm" style={wrap}>{value.code}</p>
    <p className="text-xs text-muted-foreground">Gespeichertes Regelergebnis; hier nicht neu berechnet.</p>
    <details><summary className="cursor-pointer py-2 text-sm font-semibold">Beobachtete und berechnete Werte</summary><Raw value={value.observed} /></details>
    {[...value.locations.map(location => ({ location, related: false })), ...value.related.map(location => ({ location, related: true }))].map(({ location, related }, i) => {
      const original = originalAtLocation(report, location);
      return <details key={`${i}-${location}`} className="rounded-xl border p-3">
        <summary className="cursor-pointer text-xs" style={wrap}>{related ? "Zugehörige Fundstelle" : "Fundstelle"}: {location}</summary>
        {original.state === "present" ? <Raw value={original.value} /> : <p className="mt-2 text-sm">{original.state === "missing"
          ? "An dieser Fundstelle ist kein Wert vorhanden."
          : "Originalzuordnung für dieses Profil hier nicht bestätigt. Die enthaltenen Originaldaten stehen separat bereit."}</p>}
      </details>;
    })}
    <details><summary className="cursor-pointer py-2 text-sm font-semibold">Regelbasis und Quellprüfsummen</summary><Raw value={value.basis} /></details>
  </div>;
}

export default function OrderReportsPage() {
  const [loaded, setLoaded] = useState<{ report: OrderReport; file: File } | null>(null);
  const [view, setView] = useState<View>("overview");
  const [selected, setSelected] = useState<number | null>(null);
  const [filter, setFilter] = useState("findings");
  const [limit, setLimit] = useState(30);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const generation = useRef(0), input = useRef<HTMLInputElement>(null), heading = useRef<HTMLHeadingElement>(null);
  const report = loaded?.report, validation = report?.validation, trace = report?.trace;
  const counts = reviewCounts(validation ?? null);
  const checks = validation?.assessments ?? [];
  const rows = checks.map((value, index) => ({ value, index })).filter(({ value }) => filter === "all"
    || (filter === "findings" ? value.outcome === "error" || value.outcome === "undecidable" : value.outcome === filter));
  const active = selected === null ? undefined : checks[selected];
  const failure = report?.controlled?.failure;
  const status = !report ? "Kein Bericht geöffnet" : report.recovery ? "Wiederhergestellter Speicherpunkt · keine fachliche Auswertung"
    : failure ? "Abruf blockiert · keine fachliche Auswertung"
    : !validation && trace?.state === "failed" ? "Übertragung fehlgeschlagen · keine fachliche Auswertung"
    : validation?.contractProblems.length ? "Quellvertrag nicht auswertbar"
    : counts.errors ? "Fehler im gespeicherten Prüflauf"
    : counts.undecidable || counts.notEvaluated ? "Prüflauf mit offenen Punkten"
    : !checks.length ? "Keine Regelprüfung belegt" : "Gespeicherte Regeln erfüllt · keine Freigabe";
  useEffect(() => {
    if (!report) return;
    window.scrollTo({ top: 0, behavior: "instant" }); heading.current?.focus({ preventScroll: true });
  }, [view, selected, report]);
  useEffect(() => () => { generation.current++; }, []);
  function clear() {
    generation.current++; setLoaded(null); setSelected(null); setView("overview"); setError(""); setBusy(false);
    if (input.current) input.current.value = "";
  }
  async function open(file: File) {
    const current = ++generation.current;
    setLoaded(null); setSelected(null); setView("overview"); setError(""); setBusy(true);
    try {
      if (file.size > orderReportByteLimit) throw Error("Der Prüfbericht ist zu groß. Erlaubt sind höchstens 2 MiB.");
      const parsed = await parseOrderReport(await file.arrayBuffer());
      if (current !== generation.current) return;
      setLoaded({ report: parsed, file }); setFilter("findings"); setLimit(30);
    } catch (e) { if (current === generation.current) setError(e instanceof Error ? e.message : "Öffnen fehlgeschlagen."); }
    finally { if (current === generation.current) setBusy(false); }
  }
  function download() {
    if (!loaded) return;
    const url = URL.createObjectURL(loaded.file), anchor = document.createElement("a");
    anchor.href = url; anchor.download = loaded.file.name; anchor.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  function navigate(next: View) { setSelected(null); setView(next); }
  return <main className="min-h-screen bg-background text-foreground">
    {report && <header className="sticky top-0 z-20 border-b bg-background px-4 py-3" data-testid="order-report-context">
      <div className="mx-auto max-w-3xl space-y-2">
        <div className="flex items-center justify-between gap-2"><button className={button} onClick={() => navigate("overview")}>Gesamtbild</button><span className="text-xs">Testlauf · keine Freigabe</span><button className={button} onClick={clear}>Schließen</button></div>
        <p className="text-xs font-semibold" style={wrap}>{status}</p>
        <p className="text-xs text-muted-foreground" style={wrap}>{trace?.operationId ?? loaded?.file.name}{active ? ` · ${active.ruleId} · ${active.code}` : ""}</p>
      </div>
    </header>}
    <div className="mx-auto max-w-3xl space-y-4 px-4 py-6" style={wrap}>
      <nav className="flex flex-wrap gap-4 text-sm underline"><Link href="/cases">Fälle</Link><Link href="/reports">Alter SAP-Adapterlauf</Link></nav>
      <h1 ref={heading} tabIndex={-1} className="text-2xl font-semibold">{report ? active ? "Befund und Belegkette" : titles[view] : "Regel- und Übertragungsberichte"}</h1>
      {!report && <section className={`${panel} space-y-4`}>
        <p>Öffne einen gespeicherten Regellauf oder kontrollierten Abruf. Du siehst zuerst das Gesamtbild und kannst danach jede Prüfung bis zu ihren Belegen verfolgen.</p>
        <p className="text-sm text-muted-foreground">Die Datei bleibt im Arbeitsspeicher dieses Browsers. Sie wird nicht hochgeladen oder gespeichert. Beim Schließen oder Neuladen endet diese Ansicht.</p>
        <input ref={input} type="file" accept=".json,application/json" className="block w-full min-w-0 text-sm" aria-label="Regel- oder Abrufbericht öffnen" disabled={busy}
          onChange={e => { const file = e.target.files?.[0]; if (file) void open(file); }} />
        {busy && <p role="status">Bericht und Journalprüfsumme werden geprüft …</p>}
        {error && <p role="alert" className="rounded-xl border p-3">{error}</p>}
      </section>}
      {report && <>
        {view === "overview" && <>
          <section className={`${panel} space-y-3`}><h2 className="text-lg font-semibold">{status}</h2>
            <p className="text-sm">{report.recovery ? "Letzter vollständig lesbarer Speicherpunkt aus einem lokalen Protokoll" : report.kind === "controlled" ? "Kontrollierter HTTPS-Testabruf" : trace ? "Lokaler Dateilauf" : "Gespeicherte Regelauswertung ohne Übertragungsjournal"}</p>
            {validation && <div className="grid grid-cols-2 gap-3">{[["Fehler", counts.errors], ["Unentscheidbar", counts.undecidable], ["Nicht geprüft", counts.notEvaluated], ["Regel erfüllt", counts.passed]].map(([name, n]) => <div key={name} className="rounded-xl border p-3"><p className="text-2xl font-semibold">{n}</p><p className="text-xs">{name}</p></div>)}</div>}
            <p className="text-sm text-muted-foreground">Gezählt werden Regelbewertungen, nicht Dateien oder Aufträge. Ein abgeschlossener Empfang ist keine fachliche Freigabe.</p>
            {failure && <p className="text-sm">Beobachteter Abbruch: {failure.phase} · {failure.code}. Ursache unbekannt; Datenverlust nicht nachgewiesen.</p>}
            {report.controlled && <p className="text-sm text-muted-foreground">{!report.controlled.checkpoints ? "Für diesen Abruf ist keine Speicherpunktablage ausgewiesen."
              : report.controlled.checkpoints.mode === "memory_only" ? "Dieser Abruf hat seine Nachweise nur im Arbeitsspeicher des Servers erzeugt."
              : `Lokale Speicherpunktablage: ${report.controlled.checkpoints.state === "closed" ? "Protokoll abgeschlossen" : report.controlled.checkpoints.state === "failed" ? "Speichern fehlgeschlagen" : "Abschluss nicht belegt"}. Die dauerhafte Aufbewahrung ist nicht unabhängig bestätigt.`}</p>}
            {validation?.contractProblems.map((p, i) => <p key={i} className="font-mono text-xs">{p.code}</p>)}
            {report.recovery && <>
              <p className="text-sm">Letzte protokollierte Grenze: {report.recovery.lastBoundary}. {report.recovery.verifiedRecords} vollständige Speicherpunkte gelesen.</p>
              <p className="text-xs text-muted-foreground">Zeitangabe des Speicherpunkts (lokale Uhr): {report.recovery.lastCheckpointCreatedAt}</p>
              <p className="text-sm">{report.recovery.state === "closed_record_observed" ? "Eine Abschlussmarkierung ist enthalten. Daraus wird kein fachliches Ergebnis wiederhergestellt." : "Ein vollständiger Abschluss ist nicht belegt. Ursache und spätere Ereignisse bleiben unbekannt."}</p>
              <p className="text-sm">Berichtsausgabe laut Speicherpunkt: {report.recovery.reportPersistence.state === "written" ? "geschrieben; Dateiinhalt hier nicht erneut geprüft" : report.recovery.reportPersistence.state === "write_failed" ? "Schreiben fehlgeschlagen" : "Schreiben nicht bestätigt"}.</p>
              {report.recovery.ignoredTailBytes > 0 && <p className="text-sm">{report.recovery.ignoredTailBytes} Bytes eines unvollständigen Endes wurden verworfen. Sie gelten nicht als bestätigter Speicherpunkt.</p>}
              <p className="text-sm font-semibold">Keine automatische Fortsetzung. Ein Neustart braucht einen neuen Vorgang und erneut geprüfte Eingaben.</p>
              <details><summary className="cursor-pointer py-2 text-sm">Wiederherstellungsbasis und Grenzen</summary><Raw value={report.recovery} /></details>
            </>}
          </section>
          <section className="grid grid-cols-2 gap-3" aria-label="Belegkette">{(["transfer", "checks", "sources", "file"] as View[]).map(next => <button key={next} className={`${panel} text-left text-sm font-semibold`} onClick={() => navigate(next)}>{titles[next]} →</button>)}</section>
          <section className={`${panel} space-y-3`}><h2 className="font-semibold">Abdeckung laut Bericht</h2>
            {validation?.coverage ? <><p className="text-sm">Köpfe: {readableState(validation.coverage.headers.state)} · Positionen: {readableState(validation.coverage.items.state)}</p>
              <p className="text-sm">{validation.coverage.orders.filter(o => o.state === "complete").length} Aufträge im erklärten Umfang vollständig · {validation.coverage.orders.filter(o => o.state === "unknown").length} ungeklärt.</p>
              <details><summary className="cursor-pointer py-2 text-sm">Abdeckung je Auftrag und ihre Grundlage</summary><Raw value={validation.coverage} /></details></> : <p className="text-sm">Keine auswertbare Abdeckung gespeichert.</p>}
            <p className="text-xs text-muted-foreground">Vollständigkeit gilt nur unter den dokumentierten Abrufannahmen. Die Quellgarantie ist nicht unabhängig bestätigt.</p>
          </section>
        </>}
        {view === "checks" && (active ? <><button className={button} onClick={() => setSelected(null)}>← Zur Prüfungsliste</button><Assessment value={active} report={report} /></> : <>
          <label className="block text-sm">Prüfungen anzeigen<select className="mt-2 block w-full rounded-xl border bg-background p-3" value={filter} onChange={e => { setFilter(e.target.value); setLimit(30); }}>
            <option value="findings">Fehler und Unentscheidbares</option><option value="all">Alle Regelbewertungen</option>{Object.entries(outcomeLabels).map(([value, title]) => <option key={value} value={value}>{title}</option>)}</select></label>
          <p className="text-sm">{rows.length} Regelbewertungen in dieser Auswahl.</p>
          {rows.slice(0, limit).map(({ value, index }) => <button key={index} className={`${panel} block w-full space-y-2 text-left`} onClick={() => setSelected(index)}>
            <p className="text-sm font-semibold">{outcomeLabels[value.outcome]} · {value.ruleId}</p><p className="text-sm">{assessmentTitle(value)}</p><p className="font-mono text-xs">{value.code}</p><p className="text-xs text-muted-foreground">{value.locations[0] ?? "Ohne Fundstelle"}</p></button>)}
          {rows.length > limit && <button className={button} onClick={() => setLimit(n => n + 30)}>Weitere 30 anzeigen</button>}
          {!rows.length && <p className={panel}>Keine Einträge in dieser Auswahl. Das belegt keine vollständige oder fehlerfreie Prüfung.</p>}
        </>)}
        {view === "transfer" && <>
          <section className={`${panel} space-y-3`}><h2 className="font-semibold">Empfang und Verarbeitung getrennt</h2>
            {trace ? <><p className="text-sm">Journalstatus: {readableState(trace.state)} · Dauer: {trace.durationMs === null ? "nicht belegt" : `${trace.durationMs.toFixed(1)} ms`}</p>
              <p className="text-xs text-muted-foreground">Dauer aus monotoner Prozessuhr; Zeitstempel aus lokaler Uhr. Kein unabhängiger Zeitstempel. Lokale Speicherpunkte ermöglichen das Lesen eines protokollierten Stands; sie garantieren keine Hardware-Sicherheit oder automatische Wiederaufnahme nach Stromausfall.</p>
              <details><summary className="cursor-pointer py-2 text-sm">Phasen und zeitliche Ereigniskette</summary><Raw value={{ startedAt: trace.startedAt, endedAt: trace.endedAt, stages: trace.stages, events: trace.events }} /></details></>
              : <p>Dieser Bericht enthält kein Übertragungsjournal. Dauer und Empfang sind hier nicht belegt.</p>}
          </section>
          {trace?.resources.map(resource => <section key={resource.id} className={`${panel} space-y-3`}>
            <h2 className="font-semibold">{resource.id} · {readableState(resource.state)}</h2>
            <p className="text-xs">{resource.expected ? "Erwartung vom Aufrufer deklariert, nicht unabhängig bestätigt." : "Keine Sollgröße oder Sollprüfsumme deklariert. Ein vollständiger Empfang ist damit kein Soll-Ist-Nachweis."}</p>
            {resource.attempts.map(a => <details key={a.id} className="rounded-xl border p-3"><summary className="cursor-pointer text-sm">Versuch {a.attempt} · Empfang: {readableState(a.receiveState)} · Verarbeitung: {readableState(a.processingState)}</summary>
              <p className="my-2 text-sm">{a.bytesRetained} Bytes behalten · {a.recordsObserved ?? "unbekannte Anzahl"} Datensätze · {a.durationMs === null ? "Dauer unbekannt" : `${a.durationMs.toFixed(1)} ms`}</p>
              <p className="text-xs">Hashumfang: {a.hashScope === "retained_prefix" ? "Nur empfangenes Präfix" : "Vollständig empfangener Stream"}. Letzte bestätigte Grenze: {a.lastConfirmedBoundary}.</p>
              <p className="my-2 text-xs">Sollvergleich Bytes: {readableState(a.byteLengthComparison)} · Hash: {readableState(a.hashComparison)} · Datensätze: {readableState(a.recordCountComparison)}</p>
              <Raw value={a} />
            </details>)}
          </section>)}
          {report.controlled && <details className={panel}><summary className="cursor-pointer text-sm font-semibold">Berechtigungsprüfungen, Netzwerkbeobachtungen und Snapshot-Grundlage</summary><Raw value={{ authorization: report.controlled.authorizationChecks, network: report.controlled.network, consistency: report.controlled.consistency }} /></details>}
        </>}
        {view === "sources" && <section className={`${panel} space-y-3`}><h2 className="font-semibold">Enthaltene Originaldaten</h2><p className="text-sm">Diese Werte stammen aus der geöffneten Berichtsdatei. Ihre Herkunft ist nicht unabhängig bestätigt.</p>
          {validation?.sourceSnapshot ? <Raw value={validation.sourceSnapshot} /> : <p className="text-sm">Keine Originaldaten enthalten.</p>}</section>}
        {view === "file" && <section className={`${panel} space-y-3`}><h2 className="font-semibold">Datei und Nachweisgrenzen</h2>
          <p className="text-sm">{loaded?.file.name} · {loaded?.file.size} Bytes</p><p className="font-mono text-xs">SHA-256 dieser geöffneten Datei: {report.fileSha256}</p>
          <p className="text-sm">{report.traceHashChecked ? "Journalprüfsumme innerhalb der Datei stimmt." : "Kein Journalhash zum Gegenprüfen enthalten."} Das beweist weder einen unveränderten historischen Stand noch die Echtheit des Absenders.</p>
          <details><summary className="cursor-pointer py-2 text-sm">Angegebene Profil- und Quellbasis</summary><Raw value={{ profile: validation?.profile, sourceHashes: validation?.sourceHashes }} /></details>
          <p className="text-sm">Lesende Ansicht. Keine Freigabe, keine ERP-Schreibaktion. Die fachlichen Ergebnisse werden hier nicht erneut berechnet.</p>
          <button className={button} onClick={download}>Originalbericht herunterladen</button>
        </section>}
      </>}
    </div>
  </main>;
}
