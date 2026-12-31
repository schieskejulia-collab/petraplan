import base64
import copy
import json
from pathlib import Path
import unittest
from backend.ingestion.tei import MAX_BYTES, export_case, import_case, project_tei, render_case

FIXTURE = Path(__file__).parent / 'fixtures/tei'
RAW = (FIXTURE / 'LIT1340EnochE.xml').read_bytes()
TRUST = json.loads((FIXTURE / 'trusted_snapshot.json').read_text())['sha256']


class TEICaseTests(unittest.TestCase):
    def test_complete_source_through_case_view_export_and_restore(self):
        exported = export_case(RAW, TRUST)
        restored, case = import_case(exported, TRUST)
        self.assertEqual(restored, RAW)
        p = case['projection']
        self.assertEqual(len(p['chapters']), 216)
        self.assertEqual(len(p['lines']), 1058)
        self.assertEqual(p['gate'], 'NEEDS_REVIEW')
        self.assertEqual([(w['code'], w['location']) for w in p['warnings']], [('LINE_NUMBER_SEQUENCE', 'EOTCed/21')])
        view = render_case(case)
        self.assertEqual(view.count('<section>'), 216)
        for chapter in p['chapters']:
            import html
            self.assertIn(html.escape(chapter['text']), view)
        self.assertFalse(case['release_allowed'])
        self.assertFalse(case['validation_allowed'])

    def test_every_exported_anchor_matches_exact_original_fragment(self):
        from xml.etree import ElementTree as ET
        p = project_tei(RAW, TRUST)['projection']
        for row in p['chapters'] + p['lines']:
            fragment = RAW[row['byte_start']:row['byte_end']]
            root = ET.fromstring(b'<root xmlns="http://www.tei-c.org/ns/1.0">' + fragment + b'</root>')
            self.assertEqual(''.join(root[0].itertext()), row['raw_text'])

    def test_self_closing_element_spans_preserve_exact_bytes(self):
        from backend.ingestion.tei_projection import byte_locations
        # The '>' inside each quoted attribute is not a tag boundary.
        # The last self-closing child must not include the parent's closing tag.
        first = b'<l n="a>b"/>'
        last = b"<l n='c>d' />"
        explicit = '<l>ቃለ</l>'.encode()
        raw = b'<root>' + first + explicit + last + b'</root>'
        actual = [(name, raw[start:end]) for name, start, end in byte_locations(raw)]
        self.assertEqual(actual, [('root', raw), ('l', first), ('l', explicit), ('l', last)])
        self.assertEqual(byte_locations(b'<root/>'), [('root', 0, 7)])

    def test_roundtrip_cli_mismatch_is_rejected_even_with_optimization(self):
        import subprocess
        import sys
        from tempfile import TemporaryDirectory
        root = Path(__file__).resolve().parents[2]
        with TemporaryDirectory() as temp:
            path = Path(temp)
            (path / 'source.xml').write_bytes(b'<root/>')
            runner = '''
import runpy, sys
from unittest.mock import patch
script, source, output = sys.argv[1:]
sys.argv = [script, source, '--sha256', '0'*64, '--output', output,
            '--schema', 'unused', '--compiler-directory', 'unused']
with patch('backend.ingestion.tei.export_case', return_value=b'export'), \
     patch('backend.ingestion.tei.import_case', return_value=(b'changed', {})), \
     patch('backend.ingestion.tei_schema.PinnedTEISchemaValidator'):
    runpy.run_path(script, run_name='__main__')
'''
            result = subprocess.run(
                [sys.executable, '-O', '-c', runner, str(root / 'scripts/inspect-tei.py'),
                 str(path / 'source.xml'), str(path / 'out')],
                cwd=root, capture_output=True, text=True)
            self.assertNotEqual(result.returncode, 0)
            self.assertIn('Original bytes were not restored', result.stderr)
            self.assertFalse((path / 'out').exists())

    def test_export_tampering_is_rejected(self):
        original = json.loads(export_case(RAW, TRUST))
        for mutation in ['text', 'policy', 'translation', 'original', 'anchor', 'digest']:
            with self.subTest(mutation=mutation):
                e = copy.deepcopy(original)
                if mutation == 'text': e['case']['projection']['chapters'][0]['text'] = 'invented'
                if mutation == 'policy': e['case']['release_allowed'] = True
                if mutation == 'translation': e['case']['translation_status'] = 'CONFIRMED'
                if mutation == 'original': e['original_base64'] = base64.b64encode(RAW.replace(b'<body>', b'<body> ', 1)).decode()
                if mutation == 'anchor': e['case']['projection']['chapters'][0]['byte_start'] += 1
                if mutation == 'digest': e['case']['projection']['source_sha256'] = '0' * 64
                with self.assertRaises(ValueError): import_case(json.dumps(e).encode(), TRUST)

    def test_invalid_inputs_stay_blocked(self):
        for raw in [RAW[:-50], RAW.replace(b'http://www.tei-c.org/ns/1.0', b'urn:wrong', 1), RAW.replace(b'Book of Enoch', b'Book of Test', 1), RAW.replace('ቃለ'.encode(), 'ቃል'.encode(), 1), b'<!DOCTYPE TEI [<!ENTITY x "a">]><TEI/>']:
            with self.subTest(size=len(raw)):
                self.assertEqual(project_tei(raw, TRUST)['projection']['gate'], 'BLOCKED')
                with self.assertRaises(ValueError): export_case(raw, TRUST)

    def test_encoding_size_and_missing_trust(self):
        for data, trust in [(RAW.decode().encode('utf-16'), TRUST), (b'x' * (MAX_BYTES + 1), TRUST), (RAW, ''), (RAW, None)]:
            with self.subTest(trust=trust):
                with self.assertRaises((ValueError, UnicodeError)): project_tei(data, trust)

    def test_bom_changes_byte_identity_even_if_text_is_same(self):
        self.assertEqual(project_tei(b'\xef\xbb\xbf' + RAW, TRUST)['projection']['byte_identity'], 'MISMATCH')

    def test_export_requires_external_trust(self):
        with self.assertRaises(ValueError): import_case(export_case(RAW, TRUST), '0' * 64)

    def test_missing_duplicate_reordered_chapters_and_editions(self):
        from xml.etree import ElementTree as ET
        from backend.ingestion.tei_projection import NS, X
        for mutation in ['remove', 'duplicate', 'reorder', 'edition', 'line']:
            with self.subTest(mutation=mutation):
                root = ET.fromstring(RAW)
                editions = root.findall('.//t:body/t:div[@type="edition"]', NS)
                chapters = editions[0].findall('.//t:div[@subtype="chapter"]', NS)
                parent = next(e for e in editions[0].iter() if chapters[0] in list(e))
                if mutation == 'remove': parent.remove(chapters[0])
                if mutation == 'duplicate': parent.insert(0, copy.deepcopy(chapters[0]))
                if mutation == 'reorder': parent.remove(chapters[1]); parent.insert(0, chapters[1])
                if mutation == 'edition': editions[1].set(X('id'), 'ed1')
                if mutation == 'line':
                    ab = editions[1].find('.//t:ab', NS)
                    ab.append(copy.deepcopy(list(ab)[0]))
                candidate = ET.tostring(root, encoding='utf-8')
                p = project_tei(candidate, TRUST)['projection']
                self.assertTrue(p['errors'])
                self.assertEqual(p['gate'], 'BLOCKED')

    def test_invalid_envelope_and_base64(self):
        for envelope in [{}, {'case': {}, 'original_base64': '!'}, {'case': {}, 'original_base64': 'x' * (4 * MAX_BYTES)}]:
            with self.subTest(envelope_size=len(str(envelope))):
                with self.assertRaises(ValueError): import_case(json.dumps(envelope).encode(), TRUST)


if __name__ == '__main__': unittest.main()
