import hashlib
from io import BytesIO
import json
from pathlib import Path
import tempfile
import unittest
from zipfile import ZipFile, ZIP_DEFLATED

from openpyxl import Workbook
from backend.ingestion_main import CATALOG, ingest_file
from backend.ingestion.tabular_contract import MAX_BYTES, MAX_ROWS

class TabularIntakeTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name)

    def put(self, name, data):
        file = self.root / name
        file.write_bytes(data)
        return file

    def workbook(self):
        wb = Workbook()
        a = wb.active
        a.title = 'Auftrag'
        a.append(['ID', 'ID', 'Betrag', 'Formel'])
        a.append(['001024', 1024, 12.5, '=1+2'])
        a['B2'].number_format = '000000'
        b = wb.create_sheet('Stunden')
        b.append(['Datum', 'Text'])
        b.append(['2026-12-01', '  Original  '])
        buf = BytesIO()
        wb.save(buf)
        wb.close()
        return buf.getvalue()

    def gate_is_closed(self, result):
        g = result['gate']
        for field in ('sourceIdentityVerified', 'caseCreationAllowed', 'releaseAllowed', 'persisted'):
            self.assertIs(g[field], False, field)
        self.assertIsNone(g['canonicalRecord'])
        self.assertEqual(g['claimDraft'], 'not_created')
        self.assertEqual(g['candidateConfirmation'], 'not_confirmed')
        self.assertEqual(g['writePolicy'], 'forbidden')

    def test_all_ten_original_industries_share_identical_observations(self):
        data = b'ID;ID;Amount\r\n001024;NA;"1.250,50"\r\n'
        p = self.put('orders.csv', data)
        baseline = ingest_file(p, delimiter=';')
        labels = json.loads(CATALOG.read_text())['industries']
        self.assertEqual(len(labels), 10)
        self.assertEqual(len({row['id'] for row in labels}), 10)
        for profile in labels:
            with self.subTest(industry=profile['id']):
                got = ingest_file(p, industry=profile['id'], delimiter=';')
                self.assertEqual(got['industry']['label'], profile['label'])
                self.assertEqual(got['industry']['mode'], 'user_selected_context_only')
                self.assertEqual({**got, 'industry': None}, baseline)
                self.gate_is_closed(got)
        self.assertEqual(baseline['receipt']['sha256'], hashlib.sha256(data).hexdigest())
        cells = baseline['sheets'][0]['preview'][1]['cells']
        self.assertEqual([x['observedValue'] for x in cells], ['001024','NA','1.250,50'])
        self.assertEqual([x['kind'] for x in cells], ['text']*3)
        self.assertEqual(p.read_bytes(), data)

    def test_csv_quotes_newline_empty_whitespace_and_formula_like_text(self):
        data = b'ID,Description,Empty\r\n0001,"a,b\nline",\r\n0002,"  =SUM(A1:A2)  ",NULL\r\n'
        result = ingest_file(self.put('sample.csv',data))
        rows = result['sheets'][0]['preview']
        self.assertEqual(rows[1]['cells'][1]['observedValue'],'a,b\nline')
        self.assertEqual(rows[1]['cells'][2]['observedValue'],'')
        self.assertEqual(rows[2]['cells'][1]['observedValue'],'  =SUM(A1:A2)  ')
        self.assertEqual(rows[2]['cells'][2]['observedValue'],'NULL')
        self.assertEqual(result['sheets'][0]['rowCount'],3)

    def test_txt_reuses_delimited_reader_and_ragged_rows_visible(self):
        p = self.put('sample.txt', b'ID\tText\n001\tfirst\n002\n')
        result = ingest_file(p)
        self.assertEqual(result['delimiter'],'\t')
        self.assertTrue(result['sheets'][0]['varyingRowWidths'])
        self.assertEqual(result['sheets'][0]['preview'][1]['cells'][0]['observedValue'],'001')

    def test_preview_bounded_but_row_count_complete(self):
        data = ('id\n'+'001\n'*30).encode()
        sheet = ingest_file(self.put('long.csv',data))['sheets'][0]
        self.assertEqual(sheet['rowCount'],31)
        self.assertEqual(len(sheet['preview']),20)
        self.assertTrue(sheet['previewTruncated'])

    def test_preview_budget_bounds_serialized_observations(self):
        # Repeated wide text would otherwise produce a large JSON preview.
        raw = ("x"*30000 + "," + "y"*30000 + "\n")*5
        report = ingest_file(self.put("wide-preview.csv",raw.encode()))
        sheet=report["sheets"][0]
        self.assertEqual(sheet["rowCount"],5)
        self.assertEqual(sheet["cellCount"],10)
        self.assertTrue(sheet["previewBudgetReached"])
        self.assertTrue(sheet["previewTruncated"])
        self.assertLessEqual(len(json.dumps(sheet["preview"],ensure_ascii=True)),65536)
        self.gate_is_closed(report)

    def test_workbook_observes_multiple_sheets_and_never_evaluates_formulas(self):
        data = self.workbook()
        p = self.put('sample.xlsx',data)
        result = ingest_file(p, industry='handwerk')
        self.assertEqual(result['receipt']['sha256'],hashlib.sha256(data).hexdigest())
        self.assertEqual([s['name'] for s in result['sheets']],['Auftrag','Stunden'])
        cells = result['sheets'][0]['preview'][1]['cells']
        self.assertEqual(cells[0]['observedValue'],'001024')
        self.assertEqual(cells[0]['kind'],'text')
        self.assertEqual(cells[1]['observedValue'],'1024')
        self.assertEqual(cells[1]['numberFormat'],'000000')
        self.assertEqual(cells[1]['kind'],'parsed_number')
        self.assertEqual(cells[3]['kind'],'formula_text')
        self.assertEqual(cells[3]['observedValue'],'=1+2')
        self.assertEqual(result['sheets'][1]['preview'][1]['cells'][1]['observedValue'],'  Original  ')
        self.assertEqual(p.read_bytes(),data)
        self.gate_is_closed(result)

    def test_real_workbook_same_adapter_for_every_industry(self):
        data = self.workbook()
        p = self.put('shared.xlsx',data)
        baseline = ingest_file(p)
        for profile in json.loads(CATALOG.read_text())['industries']:
            with self.subTest(profile=profile['id']):
                got = ingest_file(p, industry=profile['id'])
                self.assertEqual({**got,'industry':None},baseline)
                self.gate_is_closed(got)

    def test_no_premium_or_unknown_profile_can_trigger_read(self):
        nonexistent = self.root / 'absent.csv'
        result = ingest_file(nonexistent, premium=True)
        self.assertEqual(result['status'],'BLOCKED')
        self.assertTrue(result['approval_required'])
        self.gate_is_closed(result)
        with self.assertRaisesRegex(ValueError,'Unknown industry'):
            ingest_file(nonexistent, industry='invented-profile')

    def test_reject_unsupported_invalid_or_oversized_input(self):
        samples = [('old.xls',b'not supported'),('macro.xlsm',b'not supported'),
                   ('bad.xlsx',b'not zip'),('bad.csv',b'\xff'),('bad.txt',b'a\x00b'),
                   ('broken.csv',b'"unterminated'),('empty.csv',b''),('huge.csv',b'x'*(MAX_BYTES+1)),
                   ('many.csv',b'a\n'*(MAX_ROWS+1)),('wide.csv',b'x,'*128+b'x')]
        for name,data in samples:
            with self.subTest(name=name), self.assertRaises(ValueError):
                ingest_file(self.put(name,data))

    def change_xml(self, raw, target, transform):
        out = BytesIO()
        with ZipFile(BytesIO(raw)) as original, ZipFile(out,'w',ZIP_DEFLATED) as updated:
            for name in original.namelist():
                value = original.read(name)
                updated.writestr(name,transform(value) if name==target else value)
        return out.getvalue()

    def test_sparse_worksheet_rejected_before_parser(self):
        data = self.change_xml(self.workbook(),'xl/worksheets/sheet1.xml',
                               lambda x:x.replace(b'r="A2"',b'r="A1000000"'))
        with self.assertRaises(ValueError):
            ingest_file(self.put('sparse.xlsx',data))

    def test_declared_dimension_cannot_hide_actual_cells(self):
        raw = self.workbook()
        modified = self.change_xml(raw,'xl/worksheets/sheet1.xml',
                                    lambda x:x.replace(b'ref="A1:D2"', b'ref="A1:A1"'))
        cells = ingest_file(self.put('dimension.xlsx',modified))['sheets'][0]['preview'][1]['cells']
        self.assertEqual(cells[3]['observedValue'],'=1+2')

    def test_active_external_and_dtd_content_rejected(self):
        raw = self.workbook()
        for name, data in [
            ('dtd.xlsx', self.change_xml(raw,'xl/worksheets/sheet1.xml',
                        lambda x:b'<!DOCTYPE worksheet [<!ENTITY z "x">]>'+x)),
            ('remote.xlsx', self.change_xml(raw,'xl/_rels/workbook.xml.rels',
                        lambda x:x.replace(b'<Relationship ',b'<Relationship TargetMode="External" ',1))),
        ]:
            with self.subTest(name=name),self.assertRaises(ValueError):
                ingest_file(self.put(name,data))
        out = BytesIO()
        with ZipFile(BytesIO(raw)) as original, ZipFile(out,'w',ZIP_DEFLATED) as updated:
            for name in original.namelist():
                updated.writestr(name,original.read(name))
            updated.writestr('xl/vbaProject.bin',b'not code')
        with self.assertRaises(ValueError):
            ingest_file(self.put('macro-disguised.xlsx',out.getvalue()))

    def test_expanded_archive_limit(self):
        raw = self.workbook()
        out = BytesIO()
        with ZipFile(BytesIO(raw)) as original, ZipFile(out,'w',ZIP_DEFLATED) as updated:
            for name in original.namelist():
                updated.writestr(name,original.read(name))
            updated.writestr('large.txt',b'x'*(8*1024*1024))
        with self.assertRaisesRegex(ValueError,'Expanded workbook'):
            ingest_file(self.put('compressed.xlsx',out.getvalue()))

if __name__ == '__main__':
    unittest.main()
