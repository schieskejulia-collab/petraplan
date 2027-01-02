import { useState } from 'react';
import { Link } from 'wouter';
import catalogue from '@/lib/industry-catalog.generated.json';

/** Existing industry catalogue, explicit human context only. No API calls,
 * capability inference, permissions, source selection or persistence. */
export default function IndustrySourceGuide() {
  const [selected, setSelected] = useState('');
  const industry = catalogue.industries.find(item => item.id === selected);
  return (
    <section className="space-y-3 rounded-2xl border bg-card p-4 shadow-sm" aria-labelledby="industry-source-title">
      <div>
        <h2 id="industry-source-title" className="text-xl font-semibold">Branchen & Datenwege</h2>
        <p className="mt-1 text-sm text-muted-foreground">Ein Prüfablauf für alle vorhandenen Branchenprofile. Das Datenformat entscheidet über den Adapter, nicht die Branche.</p>
      </div>
      <label className="block text-sm font-medium">
        Branchenprofil (optional)
        <select className="mt-2 block w-full min-w-0 rounded-lg border bg-background px-3 py-2 text-sm"
          value={selected} onChange={event => setSelected(event.target.value)}>
          <option value="">Branchenübergreifend</option>
          {catalogue.industries.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
        </select>
      </label>
      {industry && <div className="rounded-lg border p-3 text-xs">
        <p className="font-semibold">Typische Schnittstellen für {industry.label}</p>
        <p className="mt-1 break-words">{industry.typicalIntegrations.join(' · ')}</p>
        <p className="mt-1 text-muted-foreground">Vorhandene Branchenhinweise, keine nachgewiesenen Verbindungen. Die Auswahl erteilt keine Berechtigung und bestätigt keine fachliche Zuordnung.</p>
      </div>}
      <div className="space-y-2 text-sm">
        <div className="rounded-lg border p-3">
          <strong>Auftragsexporte · SAP / EDIFACT</strong>
          <p className="mt-1 text-xs text-muted-foreground">Unten lokal im Browser lesbar. Keine Fallanlage und keine Live-Verbindung.</p>
        </div>
        <Link href="/translator" className="block rounded-lg border p-3 hover:bg-muted">
          <strong>Aufträge · Northwind / manuell</strong>
          <p className="mt-1 text-xs text-muted-foreground">Vorhandenen Übersetzer öffnen. Northwind ist ein Referenz-Snapshot, kein Kundensystem.</p>
        </Link>
        <Link href="/cases" className="block rounded-lg border p-3 hover:bg-muted">
          <strong>Rechnungen · XML / PDF</strong>
          <p className="mt-1 text-xs text-muted-foreground">Vorhandene Fallprüfung öffnen. Geschützt; Online-Worker und Datenbankzugriff müssen abgenommen sein.</p>
        </Link>
        <div className="rounded-lg border p-3">
          <strong>Tabellen · CSV / TXT / XLSX</strong>
          <p className="mt-1 text-xs text-muted-foreground">Gemeinsame lokale Entwicklerprüfung. Noch kein Browser-Upload oder Live-Anschluss.</p>
        </div>
      </div>
    </section>
  );
}
