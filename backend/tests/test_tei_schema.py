"""Integration tests use explicit pinned local schema resources, never downloads."""
import copy
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory
import unittest
from backend.ingestion.tei import project_tei, export_case, import_case, render_case
from backend.ingestion.tei_schema import PinnedTEISchemaValidator
from backend.tests.test_tei import RAW, TRUST

SCHEMA = os.environ.get('TEI_SCHEMA')
COMPILER = os.environ.get('TEI_COMPILER_DIRECTORY')


@unittest.skipUnless(SCHEMA and COMPILER, 'Requires explicit pinned TEI schema/compiler resources')
class TEISchemaTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.validator = PinnedTEISchemaValidator(Path(SCHEMA), Path(COMPILER))

    def changed(self, kind):
        from lxml import etree
        root = etree.fromstring(RAW)
        ns = {'t': 'http://www.tei-c.org/ns/1.0'}
        if kind == 'schematron':
            root.xpath('//t:change[@when]', namespaces=ns)[0].set('notBefore', '2016-01-01')
        else:
            root.xpath('//t:title', namespaces=ns)[0].set('madeUp', 'yes')
        raw = etree.tostring(root, encoding='UTF-8', xml_declaration=True)
        return raw, hashlib.sha256(raw).hexdigest()

    def test_full_schema_evidence_survives_case_view_and_reimport(self):
        data = export_case(RAW, TRUST, self.validator)
        original, case = import_case(data, TRUST, self.validator)
        self.assertEqual(original, RAW)
        self.assertEqual(case['projection']['schema_validation'], 'PASS')
        self.assertEqual(case['projection']['gate'], 'NEEDS_REVIEW')
        self.assertEqual(case['schemaEvidence']['conditions_compiled'], 128)
        self.assertEqual(case['schemaEvidence']['active_patterns'], 75)
        self.assertEqual(case['schemaEvidence']['fired_rule_events'], 2475)
        self.assertEqual(case['schemaEvidence']['findings'], [])
        self.assertIn('Schemaprüfung: PASS', render_case(case))
        self.assertFalse(case['release_allowed'])
        self.assertFalse(case['validation_allowed'])
        self.assertEqual(case['translation_status'], 'UNPROVEN')

    def test_schematron_control_blocks_despite_matching_source_digest(self):
        raw, digest = self.changed('schematron')
        case = project_tei(raw, digest, self.validator)
        self.assertEqual(case['projection']['byte_identity'], 'MATCH')
        self.assertEqual(case['schemaEvidence']['rng_passed'], True)
        self.assertEqual(case['projection']['gate'], 'BLOCKED')
        self.assertEqual(len(case['schemaEvidence']['findings']), 1)
        with self.assertRaises(ValueError):
            export_case(raw, digest, self.validator)

    def test_rng_control_blocks_even_with_matching_source_digest(self):
        raw, digest = self.changed('rng')
        case = project_tei(raw, digest, self.validator)
        self.assertFalse(case['schemaEvidence']['rng_passed'])
        self.assertEqual(case['projection']['gate'], 'BLOCKED')

    def test_schema_evidence_tampering_is_rejected(self):
        original = json.loads(export_case(RAW, TRUST, self.validator))
        for field in ['status', 'schema_sha256', 'source_sha256', 'conditions_compiled']:
            with self.subTest(field=field):
                envelope = copy.deepcopy(original)
                envelope['case']['schemaEvidence'][field] = 'invented'
                with self.assertRaises(ValueError):
                    import_case(json.dumps(envelope).encode(), TRUST, self.validator)

    def test_schema_checked_export_cannot_be_silently_downgraded(self):
        with self.assertRaises(ValueError):
            import_case(export_case(RAW, TRUST, self.validator), TRUST)

    def test_unchecked_projection_explicitly_remains_not_run(self):
        case = project_tei(RAW, TRUST)
        self.assertEqual(case['schemaEvidence']['status'], 'NOT_RUN')
        self.assertEqual(case['projection']['schema_validation'], 'NOT_RUN')

    def test_changed_schema_resource_is_rejected(self):
        with TemporaryDirectory() as temp:
            p = Path(temp) / 'schema.rng'
            p.write_bytes(Path(SCHEMA).read_bytes() + b' ')
            with self.assertRaises(ValueError):
                PinnedTEISchemaValidator(p, COMPILER)

    def test_changed_compiler_is_rejected(self):
        with TemporaryDirectory() as temp:
            p = Path(temp)
            (p / 'iso_svrl_for_xslt2.xsl').write_text('forged')
            with self.assertRaises(ValueError):
                PinnedTEISchemaValidator(SCHEMA, p)

    def test_cli_writes_no_case_for_schema_rejected_control(self):
        raw, digest = self.changed('schematron')
        with TemporaryDirectory() as temp:
            root = Path(__file__).resolve().parents[2]
            p = Path(temp)
            (p / 'control.xml').write_bytes(raw)
            result = subprocess.run([sys.executable, str(root / 'scripts/inspect-tei.py'), str(p / 'control.xml'),
                                     '--sha256', digest, '--schema', SCHEMA,
                                     '--compiler-directory', COMPILER, '--output', str(p / 'out')],
                                    capture_output=True, text=True)
            self.assertNotEqual(result.returncode, 0)
            self.assertIn('ValueError: Blocked source cannot become an exported case', result.stderr)
            self.assertFalse((p / 'out').exists())
