import importlib.util
import json
from pathlib import Path
import subprocess
import tempfile
import unittest

SPEC = importlib.util.spec_from_file_location("audit", Path(__file__).parents[1] / "audit-sap-publication.py")
AUDIT = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(AUDIT)


class FragmentTests(unittest.TestCase):
    def test_literal_identifies_location_without_printing_source_value(self):
        value = "private-example-customer"
        report = AUDIT.fragment_scan({"test.txt": value.encode()}, {"customer": value})
        self.assertEqual(report["unresolvedMatches"], 1)
        self.assertEqual(report["matches"][0]["sourcePath"], "/customer")
        self.assertNotIn(value, json.dumps(report))

    def test_short_amount_decimal_comma_is_checked(self):
        result = AUDIT.fragment_scan({"test.txt": b'"15,70"'}, {"NetAmount": "15.70"})
        self.assertEqual(result["unresolvedMatches"], 1)
        self.assertEqual(result["matches"][0]["forms"], ["decimal-comma"])

    def test_json_ascii_encoding_is_checked(self):
        value = "invented-\u00fc-customer"
        result = AUDIT.fragment_scan({"test.json": json.dumps(value).encode()}, {"customer": value})
        self.assertEqual(result["unresolvedMatches"], 1)
        self.assertIn("json-ascii-escaped", result["matches"][0]["forms"])

    def test_public_schema_is_classified_separately(self):
        value = "API_SALES_ORDER_SRV.A_SalesOrderItemType"
        result = AUDIT.fragment_scan({"test.txt": value.encode()}, {"type": value})
        self.assertEqual(result["unresolvedMatches"], 0)
        self.assertEqual(result["matches"][0]["classification"], "public-schema-identifier")

    def test_no_match_does_not_make_an_unbounded_claim(self):
        result = AUDIT.fragment_scan({"test.txt": b"unrelated"}, {"customer": "invented-customer"})
        self.assertEqual(result["matches"], [])
        self.assertEqual(result["selectedSourceStrings"], 1)


class GitAuditTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.repo = Path(self.tmp.name)
        self.git("init", "-q")
        self.git("config", "user.name", "Audit Test")
        self.git("config", "user.email", "audit@example.invalid")
        (self.repo / "README.md").write_text("constructed test repository\n")
        self.git("add", ".")
        self.git("commit", "-qm", "base")
        self.base = self.git("rev-parse", "HEAD").decode().strip()
        self.source = b'{"customer":"invented-source-customer"}\n'

    def git(self, *args):
        return subprocess.check_output(["git", "-C", str(self.repo), *args], stderr=subprocess.DEVNULL)

    def test_removed_source_in_reachable_history_is_reported(self):
        source = self.repo / "source.json"
        source.write_bytes(self.source)
        self.git("add", ".")
        self.git("commit", "-qm", "add source")
        source.unlink()
        self.git("add", "-u")
        self.git("commit", "-qm", "remove source")
        report = AUDIT.audit(self.repo, self.base, "HEAD", self.source)
        self.assertEqual(report["sourceIdenticalFiles"], [])
        self.assertEqual(len(report["sourceIdenticalFilesInBranchHistory"]), 1)

    def test_amended_orphan_commit_is_not_part_of_exported_history(self):
        source = self.repo / "source.json"
        source.write_bytes(self.source)
        self.git("add", ".")
        self.git("commit", "-qm", "candidate")
        source.unlink()
        (self.repo / "new.txt").write_text("constructed clean candidate\n")
        self.git("add", "-A")
        self.git("commit", "--amend", "--no-edit", "-q")
        report = AUDIT.audit(self.repo, self.base, "HEAD", self.source)
        self.assertEqual(report["sourceIdenticalFilesInBranchHistory"], [])
        self.assertEqual(len(report["branchCommitsChecked"]), 1)
        self.assertEqual(report["fragmentScan"]["unresolvedMatches"], 0)
        self.assertEqual(len(report["manifestSha256"]), 64)

    def test_unicode_filename_is_included_in_scan_and_manifest(self):
        (self.repo / "pr\u00fcfung.txt").write_text("invented-source-customer")
        self.git("add", ".")
        self.git("commit", "-qm", "candidate")
        report = AUDIT.audit(self.repo, self.base, "HEAD", self.source)
        self.assertEqual(report["fragmentScan"]["unresolvedMatches"], 1)
        self.assertIn("pr\u00fcfung.txt", report["changedFilesScanned"])


if __name__ == "__main__":
    unittest.main()
