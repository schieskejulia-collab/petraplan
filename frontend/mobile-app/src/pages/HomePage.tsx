import { Link } from "wouter";
import { ArrowUpRight, ArrowRight, Database, FileCheck2, Files, MapPin, Workflow, ShieldCheck } from "lucide-react";

const areas = [
  { href: "/translator", title: "Aufträge übersetzen", description: "Northwind-Referenzdaten oder eigene manuelle Eingaben prüfen.", icon: Workflow, note: "Lesende Prüfung" },
  { href: "/cases", title: "Fälle & Rechnungen", description: "Rechnung importieren, Fälle prüfen und Entscheidungen nachvollziehen.", icon: FileCheck2, note: "Anmeldung · Datenbank gesperrt" },
  { href: "/reports", title: "SAP-Prüfberichte", description: "Gespeicherte Adapterläufe öffnen und Originalbelege verfolgen.", icon: Files, note: "Lokale Berichtsdatei" },
  { href: "/reports/orders", title: "Regel- & Übertragungsberichte", description: "Gespeicherte Regelläufe und kontrollierte Abrufe untersuchen.", icon: ShieldCheck, note: "Lokale Berichtsdatei" },
  { href: "/sources", title: "Branchen & Quellen", description: "Vorhandene Branchenprofile, lokale Auftragsexporte und geprüfte Datenwege.", icon: Database, note: "Read-only · Quellen und Grenzen" },
  { href: "/address", title: "Direktzugriff", description: "Datenadressen und Zuordnungsvorschläge untersuchen.", icon: MapPin, note: "Serverzugriff gesperrt" },
] as const;

export default function HomePage() {
  return (
    <main className="min-h-screen bg-background text-foreground">
      <div className="mx-auto max-w-3xl space-y-6 px-4 py-6 sm:py-10">
        <header className="space-y-2">
          <p className="text-sm font-semibold text-muted-foreground">PetraPlan</p>
          <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">Die Brücke</h1>
          <p className="max-w-lg text-sm leading-relaxed text-muted-foreground">Daten aus unterschiedlichen Systemen lesen, prüfen und nachvollziehbar übersetzen. Die Originalquelle bleibt unverändert.</p>
        </header>
        <section aria-label="Arbeitsbereiche" className="grid gap-3 sm:grid-cols-2">
          {areas.map(({ href, title, description, icon: Icon, note }) => (
            <Link href={href} key={href} className="group flex min-h-32 flex-col justify-between rounded-2xl border bg-card p-4 text-card-foreground transition-colors hover:bg-muted focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2">
              <div className="flex items-start gap-3">
                <Icon aria-hidden="true" className="mt-1 h-5 w-5 shrink-0" />
                <div className="min-w-0 flex-1">
                  <h2 className="font-semibold">{title}</h2>
                  <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{description}</p>
                </div>
                <ArrowRight aria-hidden="true" className="mt-1 h-4 w-4 shrink-0" />
              </div>
              <p className="mt-3 text-xs font-medium text-muted-foreground">{note}</p>
            </Link>
          ))}
        </section>
        <section aria-label="Entwicklung und Prüfnachweise" className="rounded-2xl border p-4">
          <h2 className="font-semibold">Entwicklung & Prüfnachweise</h2>
          <p className="mt-1 text-sm leading-relaxed text-muted-foreground">SAP, Henoch/TEI, EDIFACT, E-Rechnung und weitere vorhandene Prüfmotoren mit ihrem jeweiligen Entwicklungs- und Nachweisstand.</p>
          <a className="mt-3 inline-flex items-center gap-2 text-sm font-semibold underline underline-offset-4" href="https://github.com/schieskejulia-collab/petraplan/blob/deployment/petraplan-standalone/docs/projektlandkarte.md">Projektlandkarte <ArrowUpRight aria-hidden="true" className="h-4 w-4" /></a>
        </section>
      </div>
    </main>
  );
}
