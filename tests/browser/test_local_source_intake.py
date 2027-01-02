"""Browser-level regression of the existing sources page with fictional files.
No production server, credentials, database or external requests are needed.
"""
import hashlib
from io import BytesIO
from openpyxl import Workbook
import os
from pathlib import Path
import subprocess
import time
from urllib.request import urlopen
from playwright.sync_api import sync_playwright, expect

ROOT = Path(__file__).resolve().parents[2]
ORIGIN = "http://127.0.0.1:4173"
SAP = ROOT / "frontend/mobile-app/tests/fixtures/sap/constructed-expanded-order.json"
EDI = ROOT / "tests/edifact/fixtures/orders-d96a-synthetic.edi"

def main():
    process = subprocess.Popen(
        ["npm", "run", "start", "--prefix", "frontend/mobile-app", "--", "--host", "127.0.0.1", "--port", "4173", "--strictPort"],
        cwd=ROOT, stdout=subprocess.DEVNULL, stderr=subprocess.STDOUT,
    )
    try:
        for attempt in range(80):
            if process.poll() is not None:
                raise RuntimeError("Built frontend preview stopped")
            try:
                with urlopen(ORIGIN + "/sources", timeout=1) as response:
                    if response.status == 200:
                        break
            except OSError:
                time.sleep(.2)
        else:
            raise RuntimeError("Built sources page unavailable")
        with sync_playwright() as pw:
            browser = pw.chromium.launch(executable_path=os.environ.get("PETRAPLAN_CHROMIUM_PATH"))
            page = browser.new_page(viewport={"width":390, "height":844}, is_mobile=True, has_touch=True)
            page.set_default_timeout(15000)
            errors, unexpected, during = [], [], []
            page.on("pageerror", lambda error: errors.append(str(error)))
            page.on("request", lambda request: during.append((request.method, request.url)))
            def route(request_route):
                request = request_route.request
                if request.url == ORIGIN + "/api/sources" and request.method == "GET":
                    # Local file inspection must remain independent of live source availability.
                    return request_route.fulfill(status=503, content_type="application/json", body='{"error":"isolated source offline"}')
                if request.url.startswith(ORIGIN + "/") and request.method == "GET":
                    return request_route.continue_()
                # Existing app shell references a web font; block it, too.
                if request.method == "GET" and request.url.startswith(("https://fonts.googleapis.com/", "https://fonts.gstatic.com/")):
                    return request_route.abort()
                unexpected.append((request.method, request.url))
                return request_route.abort()
            page.route("**/*",route)
            page.goto(ORIGIN + "/sources")
            panel = page.get_by_role("region", name="Lokale Quellen prüfen")
            expect(panel).to_be_visible()
            expect(page.get_by_text("isolated source offline",exact=True)).to_be_visible()
            baseline = page.evaluate("JSON.stringify(localStorage)")
            during.clear()
            guide = page.get_by_role("region", name="Branchen & Datenwege")
            expect(guide).to_be_visible()
            profiles = guide.get_by_label("Branchenprofil (optional)")
            assert profiles.locator("option").count() == 11
            profile_ids = profiles.locator("option").evaluate_all("options => options.slice(1).map(o => o.value)")
            for profile in profile_ids:
                profiles.select_option(profile)
                expect(guide.get_by_text("Vorhandene Branchenhinweise, keine nachgewiesenen Verbindungen.", exact=False)).to_be_visible()
                expect(panel).to_be_visible()
            profiles.select_option("")
            expect(guide.get_by_role("link", name="Aufträge · Northwind / manuell")).to_have_attribute("href", "/translator")
            expect(guide.get_by_role("link", name="Rechnungen · XML / PDF")).to_have_attribute("href", "/cases")
            expect(guide.get_by_text("Unten lokal im Browser prüfen. Kein Datei-Upload, kein Live-Anschluss.", exact=True)).to_be_visible()
            print("PASS industry catalogue: 10 selectable original profiles, existing routes, no new requests or storage")
            panel.get_by_label("Auftragsköpfe / A_SalesOrder (.json)").set_input_files(SAP)
            panel.get_by_role("button", name="Vorprüfung starten").click()
            expect(panel.get_by_text("Quellbeobachtungen vorhanden", exact=True)).to_be_visible()
            expect(panel.get_by_text("SHA-256: " + hashlib.sha256(SAP.read_bytes()).hexdigest(), exact=True)).to_be_visible()
            expect(panel.get_by_text("Keine Fallfreigabe", exact=True)).to_be_visible()
            panel.get_by_text("Beobachtete Werte und Fundstellen",exact=True).click()
            expect(panel.get_by_text("sha256:"+hashlib.sha256(SAP.read_bytes()).hexdigest()+"#/d/results/0/to_Item/results/0/NetAmount",exact=True)).to_be_visible()
            print("PASS SAP: original SHA-256, nested address, blocked case creation")
            panel.get_by_role("button",name="EDIFACT ORDERS",exact=True).click()
            expect(panel.get_by_text("Quellbeobachtungen vorhanden",exact=True)).to_have_count(0)
            panel.get_by_label("Einzelne ORDERS D96A-Nachricht (.edi, .txt)").set_input_files(EDI)
            panel.get_by_role("button",name="Vorprüfung starten").click()
            expect(panel.get_by_text("Quellbeobachtungen vorhanden",exact=True)).to_be_visible()
            expect(panel.get_by_text("SHA-256: "+hashlib.sha256(EDI.read_bytes()).hexdigest(),exact=True)).to_be_visible()
            expect(panel.get_by_text("Keine Fallfreigabe",exact=True)).to_be_visible()
            panel.get_by_label("Einzelne ORDERS D96A-Nachricht (.edi, .txt)").set_input_files(
                {"name":"unsupported.edi","mimeType":"text/plain","buffer":b"UNA:+.? '"})
            panel.get_by_role("button",name="Vorprüfung starten").click()
            expect(panel.get_by_text("Struktur blockiert",exact=True)).to_be_visible()
            panel.get_by_role("button",name="Leeren",exact=True).click()
            expect(panel.get_by_text("Struktur blockiert",exact=True)).to_have_count(0)
            expect(panel.get_by_role("button",name="Vorprüfung starten")).to_be_disabled()
            assert page.evaluate("JSON.stringify(localStorage)") == baseline, "localStorage changed"
            assert not [r for r in during if r[0] != "GET" or "/api/" in r[1]], during
            assert not unexpected, unexpected
            assert not errors, errors
            for width in (390, 320):
                page.set_viewport_size({"width":width,"height":844})
                assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth"), f"horizontal overflow {width}"
            print("PASS EDIFACT: exact hash, malformed source blocked, reset, no upload/API mutation or localStorage persistence")
            assert not [r for r in during if "/tabular-runtime/" in r[1]], "Interpreter loaded before explicit request"
            profiles.select_option("handwerk")
            panel.get_by_role("button", name="CSV / TXT / XLSX", exact=True).click()
            data=b'ID;ID;Amount\r\n001024;NA;"1.250,50"\r\n'
            panel.get_by_label("Tabellendatei (.csv, .txt, .xlsx)").set_input_files(
                {"name":"synthetic.csv","mimeType":"text/csv","buffer":data})
            panel.get_by_label("Trennzeichen").select_option(";")
            assert not [r for r in during if "/tabular-runtime/" in r[1]], "Interpreter loaded merely by selecting the file"
            panel.get_by_role("button", name="Vorprüfung starten").click()
            expect(panel.get_by_text("Tabellenbeobachtungen vorhanden",exact=True)).to_be_visible(timeout=90000)
            expect(panel.get_by_text("SHA-256: "+hashlib.sha256(data).hexdigest(),exact=True)).to_be_visible()
            expect(panel.get_by_text("001024",exact=True)).to_be_visible()
            expect(panel.get_by_text("1.250,50",exact=True)).to_be_visible()
            expect(panel.get_by_test_id("tabular-industry")).to_contain_text("Handwerk")
            expect(panel.get_by_text("Keine Fallfreigabe",exact=True)).to_be_visible()
            print("PASS mobile CSV: lazy same-origin runtime, exact hash, preserved text and selected industry")
            wb=Workbook()
            ws=wb.active
            ws.title="Auftrag"
            ws.append(["ID","Betrag","Formel"])
            ws.append(["0001",1024,"=1+2"])
            ws["B2"].number_format="000000"
            second=wb.create_sheet("Stunden")
            second.append(["002","  Original  "])
            buf=BytesIO()
            wb.save(buf)
            wb.close()
            xlsx=buf.getvalue()
            panel.get_by_label("Tabellendatei (.csv, .txt, .xlsx)").set_input_files(
                {"name":"synthetic.xlsx","mimeType":"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet","buffer":xlsx})
            expect(panel.get_by_text("Tabellenbeobachtungen vorhanden",exact=True)).to_have_count(0)
            panel.get_by_role("button", name="Vorprüfung starten").click()
            expect(panel.get_by_text("Tabellenbeobachtungen vorhanden",exact=True)).to_be_visible(timeout=90000)
            expect(panel.get_by_text("SHA-256: "+hashlib.sha256(xlsx).hexdigest(),exact=True)).to_be_visible()
            expect(panel.get_by_text("0001",exact=True)).to_be_visible()
            expect(panel.get_by_text("=1+2",exact=True)).to_be_visible()
            expect(panel.get_by_text("Formeltext · nicht ausgeführt",exact=True)).to_be_visible()
            expect(panel.get_by_text("Format: 000000",exact=True)).to_be_visible()
            panel.get_by_label("Tabelle",exact=True).select_option("1")
            expect(panel.get_by_text("002",exact=True)).to_be_visible()
            for width in (390,320):
                page.set_viewport_size({"width":width,"height":844})
                assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth"), f"horizontal overflow {width}"
            print("PASS mobile XLSX: real worksheet selection, formula text and number-format observation")
            # Changing only industry cancels and clears the previous observation.
            profiles.select_option("retail")
            expect(panel.get_by_text("Tabellenbeobachtungen vorhanden",exact=True)).to_have_count(0)
            expect(panel.get_by_role("button",name="Vorprüfung starten")).to_be_disabled()
            panel.get_by_label("Tabellendatei (.csv, .txt, .xlsx)").set_input_files(
                {"name":"bad.xlsx","mimeType":"application/octet-stream","buffer":b"not a workbook"})
            panel.get_by_role("button",name="Vorprüfung starten").click()
            expect(panel.get_by_role("alert")).to_be_visible(timeout=90000)
            expect(panel.get_by_text("Tabellenbeobachtungen vorhanden",exact=True)).to_have_count(0)
            panel.get_by_label("Tabellendatei (.csv, .txt, .xlsx)").set_input_files(
                {"name":"cancel.csv","mimeType":"text/csv","buffer":data})
            panel.get_by_role("button",name="Vorprüfung starten").click()
            panel.get_by_role("button",name="Abbrechen").click()
            expect(panel.get_by_role("button",name="Vorprüfung starten")).to_be_disabled()
            expect(panel.get_by_text("Tabellenbeobachtungen vorhanden",exact=True)).to_have_count(0)
            assert page.evaluate("JSON.stringify(localStorage)")==baseline
            assert not [r for r in during if r[0]!="GET" or "/api/" in r[1]], during
            assert not unexpected,unexpected
            assert not errors,errors
            print("PASS malformed workbook blocked, context change and cancellation clear results; no API/upload/storage")
            browser.close()
    finally:
        process.terminate()
        try:
            process.wait(timeout=5)
        except subprocess.TimeoutExpired:
            process.kill()

if __name__ == "__main__":
    main()
