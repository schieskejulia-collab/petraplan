import csv
from io import StringIO
import unittest
import os
from pathlib import Path

from backend.ingestion.invoice_pdf import visible_amount, inspect


def tsv(lines):
    output = StringIO()
    writer = csv.DictWriter(output, fieldnames=["level", "left", "top", "width", "height", "text"], delimiter="\t")
    writer.writeheader()
    for y, words in lines:
        for text, x, width in words:
            writer.writerow({"level": 5, "left": x, "top": y, "width": width, "height": 12, "text": text})
    return output.getvalue()


class InvoicePdfLabelTest(unittest.TestCase):
    def test_split_french_and_english_labels_keep_the_amount_on_the_same_line(self):
        for label in [("NET", "A", "PAYER"), ("NET", "À", "PAYER:"), ("Amount", "due"), ("Zahlbetrag",)]:
            with self.subTest(label=label):
                words = [(word, 10 + i * 35, 30) for i, word in enumerate(label)]
                self.assertEqual(visible_amount(tsv([(20, words + [("104,90", 160, 45), ("EUR", 210, 30)])]), 2),
                                 [{"page": 2, "amount": "104.90"}])

    def test_standalone_due_and_other_totals_are_not_payment_amounts(self):
        for words in [[("due", 10, 30), ("104,90", 100, 40)],
                      [("Bruttosumme", 10, 80), ("104,90", 100, 40)],
                      [("NET", 10, 30), ("A", 300, 20), ("PAYER", 330, 45), ("104,90", 400, 40)]]:
            self.assertEqual(visible_amount(tsv([(20, words)]), 1), [])

    def test_unreadable_missing_or_different_line_never_borrows_another_amount(self):
        self.assertEqual(visible_amount(tsv([(20, [("Zahlbetrag", 10, 70)]),
                                            (60, [("104,90", 160, 45)])]), 1), [{"page": 1, "amount": None}])
        self.assertEqual(visible_amount(tsv([(20, [("Zahlbetrag", 10, 70), ("1.234", 160, 45)])]), 1),
                         [{"page": 1, "amount": None}])

    def test_two_labels_or_two_amounts_stay_two_candidates(self):
        two_lines = tsv([(20, [("Zahlbetrag", 10, 70), ("104,90", 160, 45)]),
                         (60, [("NET", 10, 30), ("A", 45, 20), ("PAYER", 70, 40), ("105,90", 160, 45)])])
        self.assertEqual([x["amount"] for x in visible_amount(two_lines, 1)], ["104.90", "105.90"])
        self.assertEqual([x["amount"] for x in visible_amount(tsv([(20, [("Zahlbetrag", 10, 70),
                            ("104,90", 160, 45), ("105,90", 230, 45)])]), 1)], ["104.90", "105.90"])

    def test_split_thousands_and_sign_are_preserved_without_duplicate_candidates(self):
        for words, value in [([("1", 160, 8), ("234,56", 175, 45)], "1234.56"),
                              ([("-225.14", 160, 55)], "-225.14"),
                              ([("0,00", 160, 40)], "0.00")]:
            self.assertEqual(visible_amount(tsv([(20, [("Zahlbetrag", 10, 70), *words])]), 1),
                             [{"page": 1, "amount": value}])


@unittest.skipUnless(os.environ.get("PETRAPLAN_INVOICE_FIXTURES"), "Requires controlled PDF fixtures and Tesseract")
class InvoicePdfRenderedTest(unittest.TestCase):
    def test_rendered_matching_different_and_duplicate_amounts_preserve_the_same_xml(self):
        directory = Path(os.environ["PETRAPLAN_INVOICE_FIXTURES"])
        original = (directory / "01.01a-uncefact.xml").read_bytes()
        for filename, status, amounts in [("positive.pdf", "NEEDS_VISUAL_CONFIRMATION", ["336.90"]),
                                          ("different.pdf", "DIFFERENT", ["337.90"]),
                                          ("ambiguous.pdf", "NOT_COMPARABLE", ["336.90", "337.90"])]:
            with self.subTest(filename=filename):
                xml, comparison = inspect((directory / filename).read_bytes())
                self.assertEqual(xml, original)
                self.assertEqual(comparison["status"], status)
                self.assertEqual([item["amount"] for item in comparison["candidates"]], amounts)


class SharedHybridParserTest(unittest.TestCase):
    def test_exact_legacy_shape_and_opt_in_currency_and_iban(self):
        from backend.ingestion.invoice_pdf import visible_ibans
        scan = tsv([(20, [("Zahlbetrag", 10, 70), ("104,90", 160, 45), ("EUR", 210, 30)]),
                    (60, [("IBAN:", 10, 35), ("DE89370400440532013000", 60, 200)])])
        self.assertEqual(visible_amount(scan, 2), [{"page": 2, "amount": "104.90"}])
        self.assertEqual(visible_amount(scan, 2, include_currency=True),
                         [{"page": 2, "amount": "104.90", "currency": "EUR"}])
        self.assertEqual(visible_ibans(scan, 2), [{"page": 2, "iban": "DE89370400440532013000"}])

    def test_missing_pdfa_validator_never_accepts(self):
        from backend.ingestion.hybrid_pdf import verify_pdfa
        result = verify_pdfa(b"%PDF-synthetic", None)
        self.assertIs(result["accepted"], False)
        self.assertEqual(result["code"], "PDFA_VALIDATOR_NOT_CONFIGURED")

    def test_hybrid_mode_never_implicitly_activates_from_legacy_entry_point(self):
        from unittest.mock import patch
        from backend.ingestion.invoice_pdf import inspect_hybrid
        with patch("backend.ingestion.invoice_pdf.inspect") as parser:
            inspect_hybrid(b"%PDF-synthetic")
            parser.assert_called_once_with(b"%PDF-synthetic", hybrid=True)


@unittest.skipUnless(os.environ.get("PETRAPLAN_HYBRID_FIXTURES"),
                     "Requires the archived hash-pinned synthetic Mila PDFs and Tesseract")
class SharedHybridFixtureTest(unittest.TestCase):
    def test_original_mila_hybrid_cases_and_legacy_evidence_contract(self):
        import json
        from hashlib import sha256
        from backend.ingestion.invoice import InvoiceInputError, project_invoice
        from backend.ingestion.invoice_pdf import inspect_hybrid
        from backend.ingestion.hybrid_pdf import check_container
        directory = Path(os.environ["PETRAPLAN_HYBRID_FIXTURES"])
        # Digest pins are from the original Mila V0.5 synthetic proof set.
        pins = json.loads((Path(__file__).parent / "fixtures" / "hybrid-pins.json").read_text())
        cases = {
            "valid-xrechnung": ("NEEDS_VISUAL_CONFIRMATION", "MATCHED", None),
            "valid-facturx-en16931": ("NEEDS_VISUAL_CONFIRMATION", "MATCHED", None),
            "visible-amount-conflict": ("DIFFERENT", "BLOCKED", "HYBRID_VISIBLE_PAYABLE_UNCLEAR_OR_DIFFERENT"),
            "visible-bank-conflict": ("NEEDS_VISUAL_CONFIRMATION", "BLOCKED", "HYBRID_VISIBLE_IBAN_UNCLEAR_OR_DIFFERENT"),
            "metadata-name-conflict": ("NEEDS_VISUAL_CONFIRMATION", "BLOCKED", "HYBRID_XMP_CONFLICT"),
            "ordinary-pdf-with-xml": ("NEEDS_VISUAL_CONFIRMATION", "BLOCKED", "HYBRID_CONTAINER_UNSUPPORTED"),
            "no-association": ("NEEDS_VISUAL_CONFIRMATION", "BLOCKED", "HYBRID_CONTAINER_UNSUPPORTED"),
            "ambiguous-amount": ("NOT_COMPARABLE", "BLOCKED", "HYBRID_VISIBLE_PAYABLE_UNCLEAR_OR_DIFFERENT"),
            "duplicate-attachment": None,
            "no-xml": None,
        }
        self.assertEqual(set(pins), {key+".pdf" for key in cases})
        for name, expected in cases.items():
            with self.subTest(case=name):
                filename = name + ".pdf"
                pdf = (directory / filename).read_bytes()
                self.assertEqual(sha256(pdf).hexdigest(), pins[filename])
                if expected is None:
                    with self.assertRaises(InvoiceInputError):
                        inspect_hybrid(pdf)
                    continue
                xml, observation = inspect_hybrid(pdf)
                self.assertEqual(observation["status"], expected[0])
                self.assertEqual(observation["xmlSha256"], sha256(xml).hexdigest())
                hybrid = check_container(pdf, xml, project_invoice(xml), observation)
                self.assertEqual(hybrid["status"], expected[1])
                if expected[2]:
                    self.assertIn(expected[2], hybrid["codes"])
                else:
                    self.assertEqual(hybrid["codes"], [])
                if name == "valid-facturx-en16931":
                    # Legacy-compatible fixture with the exact archived XML bytes.
                    # The older path deliberately does not claim PDF/A/IBAN compliance.
                    import fitz
                    with fitz.open() as document:
                        page = document.new_page()
                        page.insert_text((72, 100), "Zahlbetrag: " + observation["xmlPayable"] + " EUR", fontsize=24)
                        document.embfile_add("factur-x.xml", xml)
                        reduced_pdf = document.tobytes()
                    original_xml, legacy = inspect(reduced_pdf)
                    self.assertEqual(original_xml, xml)
                    self.assertEqual(legacy["status"], "NEEDS_VISUAL_CONFIRMATION")
                    self.assertEqual(set(legacy), {"pdfSha256","method","pages","status","xmlPayable","candidates"})
                    self.assertTrue(all(set(c) == {"page","amount"} for c in legacy["candidates"]))
                if name == "valid-xrechnung":
                    with self.assertRaises(InvoiceInputError):
                        inspect(pdf)
