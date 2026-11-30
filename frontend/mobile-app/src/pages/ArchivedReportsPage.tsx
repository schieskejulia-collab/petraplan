import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "wouter";
import {
  archivedIssueExplanation,
  archivedIssueKinds,
  archivedReportByteLimit,
  issuesForHeader,
  originalAtIssue,
  parseArchivedSapReport,
  rowsForHeader,
  type ArchivedIssue,
  type ArchivedRow,
  type ArchivedSapReport,
} from "@/lib/bridge-archived-report";

type Loaded = { report: ArchivedSapReport; file: File; sha256: string };
type Stage = "source" | "relations" | "checks" | "trace";
type View = "overview" | "order" | Stage | "issues" | "file";
const button =
  "rounded-xl border px-3 py-2 text-sm font-semibold disabled:opacity-50";
const panel = "rounded-2xl border bg-card p-4";
const breakAnywhere = { overflowWrap: "anywhere" as const };
const stages: { id: Stage; title: string; question: string }[] = [
  {
    id: "source",
    title: "Quelle",
    question: "Welche Originalwerte liegen vor?",
  },
  {
    id: "relations",
    title: "Zuordnung",
    question: "Was wurde miteinander verbunden?",
  },
  {
    id: "checks",
    title: "Prüfung",
    question: "Was wurde geprüft, was bleibt offen?",
  },
  { id: "trace", title: "Belege", question: "Worauf beruht dieser Stand?" },
];
const amountLabels = {
  not_comparable: "Nicht verglichen",
  observed_equal: "Beobachtete Gleichheit",
  observed_different: "Beobachtete Abweichung",
};
const loadLabels: Record<string, string> = {
  invalid: "Quellvertrag nicht erfüllt",
  ambiguous: "Mehrdeutig",
  partial: "Teilweise beobachtet",
  not_loaded: "Nicht geladen",
  deferred: "Nur verlinkt",
  not_requested: "Nicht angefragt",
  failed: "Abruf fehlgeschlagen",
  scope_mismatch: "Abweichender Quellenbereich",
  none_observed: "Keine Position beobachtet",
  observed: "Positionen beobachtet",
  loaded_empty: "Als vollständig und leer erklärt",
  loaded_in_declared_scope: "Im erklärten Umfang geladen",
};
const issueTitles: Record<string, string> = {
  REQUIRED_FIELD_MISSING: "Pflichtfeld des Quellprofils fehlt",
  INVALID_STRING: "Textformat oder Länge weicht ab",
  ENTITY_TYPE_MISMATCH: "Anderer Entity-Typ als im Quellprofil",
  FIELD_ABSENT_FROM_CATALOGUE: "Feld fehlt in der Katalogbeschreibung",
  INVALID_DECIMAL: "Dezimalformat weicht ab",
  INVALID_ODATA_DATE: "Datumsformat weicht ab",
  DUPLICATE_SOURCE_KEY: "Quellschlüssel mehrfach vorhanden",
  ORPHAN_ITEM: "Position ohne beobachteten Kopf",
  COLLECTION_HAS_NEXT_OR_INVALID_NEXT:
    "Folgeseite ist nicht abschließend geklärt",
  COLLECTION_COUNT_EXCEEDS_ROWS: "Mehr Zeilen gemeldet als geliefert",
  ITEM_COVERAGE_UNPROVEN: "Abdeckung des Auftrags nicht belegt",
  SEMANTIC_MAPPING_UNCONFIRMED: "Bedeutungszuordnung nicht bestätigt",
};

function RawValue({ value }: { value: unknown }) {
  return (
    <pre
      className="max-h-64 overflow-auto whitespace-pre-wrap rounded-lg bg-muted/50 p-3 text-xs"
      style={breakAnywhere}
    >
      {JSON.stringify(value, null, 2)}
    </pre>
  );
}

function SourceRow({
  row,
  source,
}: {
  row: ArchivedRow;
  source: "headers" | "items";
}) {
  const fields =
    source === "headers"
      ? [
          "SalesOrder",
          "TotalNetAmount",
          "TransactionCurrency",
          "CreationDate",
          "OverallSDProcessStatus",
        ]
      : [
          "SalesOrder",
          "SalesOrderItem",
          "Material",
          "RequestedQuantity",
          "RequestedQuantityUnit",
          "NetPriceAmount",
          "NetPriceQuantity",
          "NetPriceQuantityUnit",
          "NetAmount",
          "TransactionCurrency",
        ];
  return (
    <details
      name="archived-source-rows"
      className="min-w-0 rounded-xl border p-3"
      data-source-row={`${source}-${row.index}`}
    >
      <summary className="cursor-pointer text-sm font-semibold">
        {source === "headers"
          ? "Auftragskopf"
          : `Position ${typeof row.values.SalesOrderItem === "string" ? row.values.SalesOrderItem : "ohne Kennung"}`}{" "}
        · Quellzeile {row.index + 1}
      </summary>
      <p className="mt-3 break-all font-mono text-[11px] text-muted-foreground">
        {source === "headers" ? "Köpfe" : "Positionen"}:{row.path}
      </p>
      <dl className="mt-2 divide-y">
        {fields.map((field) => (
          <div
            key={field}
            className="grid min-w-0 grid-cols-2 gap-3 py-2 text-xs"
          >
            <dt className="text-muted-foreground" style={breakAnywhere}>
              {field}
            </dt>
            <dd
              className="min-w-0 whitespace-pre-wrap font-mono"
              style={breakAnywhere}
            >
              {Object.hasOwn(row.values, field)
                ? JSON.stringify(row.values[field])
                : "Feld fehlt"}
            </dd>
          </div>
        ))}
      </dl>
      <details className="mt-2">
        <summary className="cursor-pointer py-2 text-xs font-semibold">
          Alle Originalfelder und Herkunft
        </summary>
        <RawValue value={row.values} />
        <p className="mt-2 text-xs text-muted-foreground" style={breakAnywhere}>
          Quelle: {row.sourceScope}
          <br />
          Referenz: {row.reference}
        </p>
      </details>
    </details>
  );
}

function Issue({
  issue,
  report,
}: {
  issue: ArchivedIssue;
  report: ArchivedSapReport;
}) {
  const original = originalAtIssue(report, issue);
  const title = Object.hasOwn(issueTitles, issue.code)
    ? issueTitles[issue.code]
    : "Gespeicherte Adaptermeldung";
  return (
    <details
      className="min-w-0 rounded-xl border p-3"
      data-issue-code={issue.code}
    >
      <summary
        className="cursor-pointer text-sm font-semibold"
        style={breakAnywhere}
      >
        {title}
      </summary>
      <p className="mt-2 font-mono text-xs" style={breakAnywhere}>
        {issue.code}
      </p>
      <p className="mt-2 text-xs text-muted-foreground">
        {archivedIssueKinds[issue.kind]}
      </p>
      <p className="mt-2 text-sm leading-relaxed">
        {archivedIssueExplanation(issue.code)}
      </p>
      <p className="mt-2 break-all font-mono text-xs">
        {issue.source === "headers"
          ? "Köpfe"
          : issue.source === "items"
            ? "Positionen"
            : "Gesamtlauf"}
        :{issue.path || "/"}
      </p>
      <details className="mt-3 text-xs">
        <summary className="cursor-pointer py-2 font-semibold">
          Originalwert an dieser Fundstelle
        </summary>
        {original.present ? (
          <RawValue value={original.value} />
        ) : (
          <p>Kein Wert an dieser Stelle vorhanden.</p>
        )}
      </details>
    </details>
  );
}

function Identity({
  loaded,
  download,
}: {
  loaded: Loaded;
  download: () => void;
}) {
  const report = loaded.report;
  return (
    <div className="space-y-3">
      <dl className="space-y-3 text-xs" style={breakAnywhere}>
        <div>
          <dt className="text-muted-foreground">Datei</dt>
          <dd>{loaded.file.name}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">
            SHA-256 dieser geladenen Datei
          </dt>
          <dd className="font-mono">{loaded.sha256}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Laufkennung</dt>
          <dd>{report.runId}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">
            Im Bericht angegebener Zeitpunkt
          </dt>
          <dd>{report.completedAt}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">
            Im Bericht angegebener Implementierungscommit
          </dt>
          <dd className="font-mono">
            {report.implementationCommitReportedByPackage}
          </dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Adapter / Katalog</dt>
          <dd>
            {report.result.adapterVersion} / {report.result.catalogueVersion}
          </dd>
        </div>
      </dl>
      <p className="text-xs leading-relaxed text-muted-foreground">
        Nur die Prüfsumme dieser Datei wird hier berechnet. Herkunft,
        Codeversion, Eingabe-Prüfsummen und Zeitpunkt sind Angaben des Berichts,
        keine unabhängig bestätigten Nachweise.
      </p>
      <details>
        <summary className="cursor-pointer py-2 text-xs font-semibold">
          Angegebene Quell- und Codeprüfsummen
        </summary>
        <RawValue
          value={{
            inputs: report.inputHashes,
            code: report.frozenSourceHashes,
          }}
        />
      </details>
      <button type="button" className={button} onClick={download}>
        Originalbericht herunterladen
      </button>
    </div>
  );
}

export default function ArchivedReportsPage() {
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<number | null>(null);
  const [view, setView] = useState<View>("overview");
  const [kind, setKind] = useState("");
  const [code, setCode] = useState("");
  const [visible, setVisible] = useState(30);
  const fileInput = useRef<HTMLInputElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const generation = useRef(0);
  const report = loaded?.report;
  const header = report?.result.headers.find((row) => row.index === selected);
  const order = report?.result.orders.find(
    (row) => row.headerIndex === selected,
  );
  const matchingItems = useMemo(
    () => (report && header ? rowsForHeader(report, header) : []),
    [report, header],
  );
  const orderIssues = useMemo(
    () => (report && header ? issuesForHeader(report, header) : []),
    [report, header],
  );
  const codes = useMemo(
    () =>
      report
        ? [...new Set(report.result.issues.map((issue) => issue.code))].sort()
        : [],
    [report],
  );
  const filtered = useMemo(
    () =>
      report?.result.issues.filter(
        (issue) =>
          (!kind || issue.kind === kind) && (!code || issue.code === code),
      ) ?? [],
    [report, kind, code],
  );
  const globalIssues =
    report?.result.issues.filter(
      (issue) =>
        issue.source === "batch" || !issue.path.startsWith("/d/results/"),
    ) ?? [];
  const inOrder = view === "order" || stages.some((stage) => stage.id === view);
  const activeStage = stages.find((stage) => stage.id === view);
  const comparison = order
    ? amountLabels[order.amountComparison]
    : "Kein Vergleich gespeichert";
  const coverage =
    order?.coverage === "partial"
      ? "Teilweise beobachtet"
      : order?.coverage === "caller_declared_complete"
        ? "Vom Aufrufer als vollständig erklärt"
        : "Nicht belegt";
  const title = !report
    ? "Prüfberichte"
    : view === "overview"
      ? "Gesamtbild"
      : view === "order"
        ? "Auftrag im Überblick"
        : (activeStage?.title ??
          (view === "issues" ? "Alle Meldungen" : "Berichtsdatei"));

  useEffect(() => {
    if (!report) return;
    window.scrollTo({ top: 0, behavior: "instant" });
    heading.current?.focus({ preventScroll: true });
  }, [view, report]);

  function clear() {
    generation.current++;
    setLoaded(null);
    setSelected(null);
    setError(null);
    setBusy(false);
    setView("overview");
    if (fileInput.current) fileInput.current.value = "";
  }
  async function open(file: File) {
    const current = ++generation.current;
    setLoaded(null);
    setSelected(null);
    setError(null);
    setBusy(true);
    setView("overview");
    try {
      if (file.size > archivedReportByteLimit)
        throw new Error(
          "Der Prüfbericht ist zu groß. Erlaubt sind höchstens 2 MiB.",
        );
      const bytes = await file.arrayBuffer();
      const parsed = parseArchivedSapReport(
        new TextDecoder("utf-8", { fatal: true }).decode(bytes),
      );
      const digest = await crypto.subtle.digest("SHA-256", bytes);
      const sha = Array.from(new Uint8Array(digest), (byte) =>
        byte.toString(16).padStart(2, "0"),
      ).join("");
      if (current !== generation.current) return;
      setLoaded({ report: parsed, file, sha256: sha });
      setSelected(parsed.result.headers[0]?.index ?? null);
      setKind("");
      setCode("");
      setVisible(30);
    } catch (err) {
      if (current === generation.current)
        setError(
          err instanceof Error
            ? err.message
            : "Der Bericht konnte nicht geöffnet werden.",
        );
    } finally {
      if (current === generation.current) setBusy(false);
    }
  }
  function download() {
    if (!loaded) return;
    const url = URL.createObjectURL(loaded.file);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = loaded.file.name;
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  const chooseHeader = (
    <label className="block text-sm font-semibold">
      Auftragskopf auswählen
      <select
        className="mt-2 block w-full min-w-0 rounded-xl border bg-background p-3 text-sm"
        value={selected ?? ""}
        onChange={(event) => setSelected(Number(event.target.value))}
        disabled={!report?.result.headers.length}
      >
        {!report?.result.headers.length && (
          <option value="">Keine Kopfzeilen enthalten</option>
        )}
        {report?.result.headers.map((row) => (
          <option key={row.index} value={row.index}>
            {typeof row.values.SalesOrder === "string"
              ? row.values.SalesOrder
              : "Unbekannte Kennung"}{" "}
            · Kopfzeile {row.index + 1}
          </option>
        ))}
      </select>
    </label>
  );

  return (
    <main className="min-h-screen bg-background text-foreground">
      {!report && <nav className="mx-auto max-w-3xl px-4 pt-4 text-sm underline"><Link href="/reports/orders">Regel- und Übertragungsbericht öffnen →</Link></nav>}
      {report && (
        <header
          data-testid="report-context"
          className="sticky top-0 z-20 border-b bg-background"
          style={{ paddingTop: "max(0.5rem, env(safe-area-inset-top))" }}
        >
          <div className="mx-auto max-w-3xl space-y-1 px-4 pb-3">
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                className="rounded-lg py-1 pr-2 text-sm font-semibold underline underline-offset-4"
                aria-label="Zum Gesamtbild"
                onClick={() => setView("overview")}
              >
                Gesamtbild
              </button>
              <span className="text-[11px] text-muted-foreground">
                Archiv · keine Freigabe
              </span>
              <button
                type="button"
                className="rounded-lg py-1 pl-2 text-sm"
                onClick={() => setView("file")}
              >
                Datei
              </button>
            </div>
            {inOrder && header ? (
              <>
                <p className="text-sm font-semibold" style={breakAnywhere}>
                  Auftrag{" "}
                  {typeof header.values.SalesOrder === "string"
                    ? header.values.SalesOrder
                    : "ohne Kennung"}{" "}
                  · Kopfzeile {header.index + 1}
                </p>
                <p className="text-xs text-muted-foreground">
                  Betrag: {comparison} · Abdeckung: {coverage}
                </p>
                {activeStage && (
                  <nav
                    className="grid grid-cols-4 gap-1 pt-2"
                    aria-label="Stufen der Belegkette"
                  >
                    {stages.map((stage, i) => (
                      <button
                        key={stage.id}
                        type="button"
                        className={`rounded-lg py-2 text-xs font-semibold ${view === stage.id ? "bg-muted" : ""}`}
                        aria-current={view === stage.id ? "step" : undefined}
                        onClick={() => setView(stage.id)}
                      >
                        {i + 1} {stage.title}
                      </button>
                    ))}
                  </nav>
                )}
              </>
            ) : (
              <p className="text-xs text-muted-foreground">
                Gesamter Lauf · {report.result.headers.length} Köpfe ·{" "}
                {report.result.items.length} Positionen ·{" "}
                {report.result.issues.length} Meldungen
              </p>
            )}
          </div>
        </header>
      )}
      <div className="mx-auto max-w-3xl space-y-4 px-4 py-5">
        {report && view !== "overview" && (
          <button
            type="button"
            className="py-1 text-sm font-semibold underline underline-offset-4"
            onClick={() => setView(activeStage ? "order" : "overview")}
          >
            {activeStage ? "← Zur Auftragsübersicht" : "← Zum Gesamtbild"}
          </button>
        )}
        <h1
          ref={heading}
          tabIndex={-1}
          className="text-2xl font-semibold outline-none"
        >
          {title}
        </h1>
        {!report && (
          <>
            <p className="text-sm leading-relaxed text-muted-foreground">
              Erst den Überblick sehen, dann den Weg bis zum Original verfolgen.
            </p>
            <section className={panel} aria-labelledby="open-report">
              <h2 id="open-report" className="text-lg font-semibold">
                Gespeicherten Lauf öffnen
              </h2>
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                Wähle die JSON-Berichtsdatei. Sie bleibt in diesem Browser; es
                wird keine neue Prüfung gestartet.
              </p>
              <button
                type="button"
                className={`${button} mt-4`}
                disabled={busy}
                onClick={() => fileInput.current?.click()}
              >
                {busy ? "Bericht wird gelesen…" : "Prüfbericht öffnen"}
              </button>
              {error && (
                <p role="alert" className="mt-3 rounded-xl border p-3 text-sm">
                  {error}
                </p>
              )}
            </section>
            <nav className="flex gap-2" aria-label="App-Navigation">
              <Link className={button} href="/cases">
                Fälle
              </Link>
              <Link className={button} href="/translator">
                Übersetzer
              </Link>
            </nav>
          </>
        )}
        <label htmlFor="archived-report-file" className="sr-only">
          JSON-Prüfbericht auswählen
        </label>
        <input
          ref={fileInput}
          id="archived-report-file"
          type="file"
          accept=".json,application/json"
          className="sr-only"
          disabled={busy}
          onChange={(event) => {
            const file = event.currentTarget.files?.[0];
            event.currentTarget.value = "";
            if (file) void open(file);
          }}
        />
        {report && loaded && (
          <>
            {view === "overview" && (
              <section
                data-testid="run-overview"
                className="space-y-4"
                aria-label="Gesamtübersicht des Laufs"
              >
                <div className="rounded-xl bg-muted/50 p-4">
                  <h2 className="font-semibold">
                    {report.result.structurallyReadable
                      ? "Struktur im Lauf lesbar"
                      : "Quellvertrag im Lauf nicht erfüllt"}
                  </h2>
                  <p className="mt-1 text-sm">
                    {
                      report.result.orders.filter(
                        (item) => item.amountComparison === "not_comparable",
                      ).length
                    }{" "}
                    von {report.result.orders.length} Auftragsständen wurden
                    beim Betrag nicht verglichen.
                  </p>
                  <p className="mt-2 text-xs text-muted-foreground">
                    Keine aktuelle fachliche Freigabe aus dieser Ansicht.
                  </p>
                </div>
                <dl className="grid grid-cols-3 gap-x-3 border-y py-3">
                  {[
                    ["Kopfsätze", report.result.headers.length],
                    ["Positionssätze", report.result.items.length],
                    ["Adaptermeldungen", report.result.issues.length],
                  ].map(([label, count]) => (
                    <div key={label}>
                      <dd className="text-2xl font-semibold">{count}</dd>
                      <dt className="text-xs text-muted-foreground">{label}</dt>
                    </div>
                  ))}
                </dl>
                <p className="text-xs leading-relaxed text-muted-foreground">
                  Meldungen enthalten auch Vertragsabweichungen. Ihre Anzahl ist
                  keine Anzahl bestätigter Geschäftsfehler.
                </p>
                {chooseHeader}
                <button
                  type="button"
                  data-testid="open-order-chain"
                  className={`${button} w-full bg-primary text-primary-foreground`}
                  disabled={!header}
                  onClick={() => setView("order")}
                >
                  Auftrag und Kette ansehen
                </button>
                <button
                  type="button"
                  className={`${button} w-full`}
                  onClick={() => setView("issues")}
                >
                  Alle Meldungen ansehen
                </button>
              </section>
            )}
            {view === "order" && header && (
              <section
                data-testid="order-overview"
                className="space-y-4"
                aria-label="Gesamtübersicht des Auftrags"
              >
                <dl className="space-y-2 rounded-xl bg-muted/50 p-3 text-sm">
                  <div className="flex justify-between gap-3">
                    <dt>Quellzustand</dt>
                    <dd className="text-right font-semibold">
                      {order
                        ? loadLabels[order.itemLoadState]
                        : "Kein Auftragsbefund gespeichert"}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-3">
                    <dt>Betragsvergleich</dt>
                    <dd className="text-right font-semibold">{comparison}</dd>
                  </div>
                  <div className="flex justify-between gap-3">
                    <dt>Abdeckung</dt>
                    <dd className="text-right font-semibold">{coverage}</dd>
                  </div>
                </dl>
                <p className="text-sm text-muted-foreground">
                  Wähle eine Stufe. Der Auftragsstand bleibt dabei oben
                  sichtbar.
                </p>
                <nav
                  className="divide-y rounded-xl border px-3"
                  aria-label="Kette des Auftrags"
                >
                  {stages.map((stage, i) => (
                    <button
                      key={stage.id}
                      type="button"
                      className="flex w-full items-center gap-3 py-3 text-left"
                      onClick={() => setView(stage.id)}
                    >
                      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border text-xs font-semibold">
                        {i + 1}
                      </span>
                      <span className="min-w-0 flex-1">
                        <strong className="block text-sm">{stage.title}</strong>
                        <span className="text-xs text-muted-foreground">
                          {stage.question}
                        </span>
                      </span>
                      <span aria-hidden="true">→</span>
                    </button>
                  ))}
                </nav>
              </section>
            )}
            {view === "source" && header && (
              <section
                className="space-y-3"
                aria-label="Originalwerte des Auftrags"
              >
                <p className="text-sm text-muted-foreground">
                  Öffne nur die Quellzeile, die du verfolgen möchtest.
                </p>
                <SourceRow row={header} source="headers" />
                <h2 className="pt-2 text-sm font-semibold">
                  Gleiche Auftragskennung in den Positionen (
                  {matchingItems.length})
                </h2>
                <p className="text-xs text-muted-foreground">
                  Gleiche Kennung ist hier eine Anzeigegruppe, keine bestätigte
                  Beziehung.
                </p>
                {matchingItems.length ? (
                  matchingItems.map((row) => (
                    <SourceRow key={row.index} row={row} source="items" />
                  ))
                ) : (
                  <p className="text-sm">
                    Keine Position mit gleicher Kennung in dieser Datei
                    beobachtet. Ob Positionen tatsächlich fehlen, ist damit
                    nicht entschieden.
                  </p>
                )}
              </section>
            )}
            {view === "relations" && header && (
              <section className="space-y-4" aria-label="Zuordnungsgrundlage">
                <div className="rounded-xl bg-muted/50 p-4">
                  <h2 className="font-semibold">
                    {order?.relationStatus === "candidate_only"
                      ? "Nur Kandidaten gespeichert"
                      : order?.relationStatus === "ambiguous"
                        ? "Zuordnung mehrdeutig"
                        : "Zuordnung im Lauf nicht verfügbar"}
                  </h2>
                  <p className="mt-2 text-sm">
                    {order?.candidateItemIndices.length ?? 0} Positionszeilen
                    sind als Kandidaten gespeichert. {matchingItems.length}{" "}
                    Zeilen tragen in der Datei dieselbe Auftragskennung.
                  </p>
                </div>
                <p className="text-sm leading-relaxed text-muted-foreground">
                  Die Ansicht wählt bei doppelten Schlüsseln keine Fassung aus
                  und bestätigt keine neue Beziehung.
                </p>
                <details className={panel}>
                  <summary className="cursor-pointer text-sm font-semibold">
                    Gespeicherte Zuordnung im Detail
                  </summary>
                  <RawValue
                    value={{
                      headerIndex: header.index,
                      salesOrder: order?.salesOrder ?? null,
                      relationStatus: order?.relationStatus ?? null,
                      candidateItemIndices: order?.candidateItemIndices ?? [],
                    }}
                  />
                </details>
              </section>
            )}
            {view === "checks" && header && (
              <section
                className="space-y-3"
                aria-label="Gespeicherte Prüfungen des Auftrags"
              >
                <div className="rounded-xl bg-muted/50 p-3">
                  <p className="text-sm">
                    <strong>Betragsvergleich:</strong> {comparison}
                  </p>
                  <p className="mt-1 text-sm">
                    <strong>Abdeckung:</strong> {coverage}
                  </p>
                  <p className="mt-2 text-xs text-muted-foreground">
                    Fehlende Meldungen und beobachtete Gleichheit sind keine
                    vollständige fachliche Prüfung.
                  </p>
                </div>
                <h2 className="pt-1 text-sm font-semibold">
                  Meldungen zu diesen Quellzeilen ({orderIssues.length})
                </h2>
                {Object.entries(archivedIssueKinds).map(([key, label]) => {
                  const entries = orderIssues.filter(
                    (issue) => issue.kind === key,
                  );
                  return (
                    entries.length > 0 && (
                      <details
                        key={key}
                        name="archived-issue-groups"
                        className={panel}
                      >
                        <summary className="cursor-pointer text-sm font-semibold">
                          {label} ({entries.length})
                        </summary>
                        <div className="mt-3 space-y-2">
                          {entries.map((issue, n) => (
                            <Issue key={n} issue={issue} report={report} />
                          ))}
                        </div>
                      </details>
                    )
                  );
                })}
                {!orderIssues.length && (
                  <p className="text-sm">
                    Keine zeilenbezogene Meldung gespeichert. Das ist kein
                    Nachweis einer vollständigen fachlichen Prüfung.
                  </p>
                )}
                <details className={panel}>
                  <summary className="cursor-pointer text-sm font-semibold">
                    Übergreifende Meldungen ({globalIssues.length})
                  </summary>
                  <div className="mt-3 space-y-2">
                    {globalIssues.map((issue, n) => (
                      <Issue key={n} issue={issue} report={report} />
                    ))}
                  </div>
                </details>
              </section>
            )}
            {view === "trace" && header && (
              <section className="space-y-4" aria-label="Belege und Herkunft">
                <div className={panel}>
                  <h2 className="mb-3 font-semibold">
                    Herkunft der Kopfzeile {header.index + 1}
                  </h2>
                  <p className="text-xs" style={breakAnywhere}>
                    Quelle: {header.sourceScope}
                    <br />
                    Fundstelle: {header.path}
                    <br />
                    Referenz: {header.reference}
                  </p>
                </div>
                <Identity loaded={loaded} download={download} />
              </section>
            )}
            {view === "issues" && (
              <section className="space-y-3" aria-labelledby="issues-title">
                <h2 id="issues-title" className="text-sm text-muted-foreground">
                  Gespeicherte Adaptermeldungen · ursprüngliche Reihenfolge
                </h2>
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="text-sm font-semibold">
                    Bereich
                    <select
                      className="mt-2 block w-full rounded-xl border bg-background p-2 text-sm"
                      value={kind}
                      onChange={(event) => {
                        setKind(event.target.value);
                        setVisible(30);
                      }}
                    >
                      <option value="">Alle Bereiche</option>
                      {Object.entries(archivedIssueKinds).map(
                        ([key, label]) => (
                          <option key={key} value={key}>
                            {label}
                          </option>
                        ),
                      )}
                    </select>
                  </label>
                  <label className="min-w-0 text-sm font-semibold">
                    Meldungscode
                    <select
                      className="mt-2 block w-full min-w-0 rounded-xl border bg-background p-2 text-xs"
                      value={code}
                      onChange={(event) => {
                        setCode(event.target.value);
                        setVisible(30);
                      }}
                    >
                      <option value="">Alle Codes</option>
                      {codes.map((value) => (
                        <option key={value} value={value}>
                          {value}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
                <p className="text-xs text-muted-foreground">
                  {filtered.length} Meldungen im Filter
                </p>
                {filtered.slice(0, visible).map((issue, n) => (
                  <Issue
                    key={`${kind}-${code}-${n}`}
                    issue={issue}
                    report={report}
                  />
                ))}
                {visible < filtered.length && (
                  <button
                    type="button"
                    className={`${button} w-full`}
                    onClick={() => setVisible((value) => value + 30)}
                  >
                    Weitere Meldungen anzeigen
                  </button>
                )}
              </section>
            )}
            {view === "file" && (
              <section
                className="space-y-4"
                aria-label="Dateiverwaltung und Laufidentität"
              >
                <Identity loaded={loaded} download={download} />
                <p className="text-xs leading-relaxed text-muted-foreground">
                  Separate Kontrollauswertungen und Lösungsschlüssel sind keine
                  Adapterausgaben. Schließen und Neuladen entfernen die Anzeige,
                  nicht deine Originaldatei.
                </p>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    className={button}
                    disabled={busy}
                    onClick={() => fileInput.current?.click()}
                  >
                    Andere Berichtsdatei öffnen
                  </button>
                  <button type="button" className={button} onClick={clear}>
                    Bericht schließen
                  </button>
                </div>
                <nav className="flex gap-2" aria-label="App-Navigation">
                  <Link className={button} href="/cases">
                    Fälle
                  </Link>
                  <Link className={button} href="/translator">
                    Übersetzer
                  </Link>
                </nav>
              </section>
            )}
          </>
        )}
      </div>
    </main>
  );
}
