# Henoch: official Relax NG snapshot validation

Date: 2026-12-04. This records a local check; it does not change the runtime adapter's `schema_validation: NOT_RUN` field. Runtime schema validation has not been wired into ingestion.

## Result

The unchanged 713,504-byte Henoch XML **passes** the official BetaMasaheft Relax NG grammar: `lxml.etree.RelaxNG.validate()` returned true, with an empty error log. The source bytes and the schema bytes were separately pinned.

- Source: `BetaMasaheft/Works/1001-2000/LIT1340EnochE.xml`
- Source SHA-256: `61dd5b372894e54c10f661740d0dd3fbfbfaeef4c99c55690eed4b4aae03f6d9`
- Schema: https://github.com/BetaMasaheft/Schema/blob/master/tei-betamesaheft.rng
- Schema Git blob SHA-1: `87c108d598b67eaa747162e2db3ae436b9d9e709`
- Schema SHA-256: `19d9bfd8c7b940c8466ebe8bfa07512f5b0f95f7e09b113d45d44c4bf95b3e3c`
- Schema bytes: 1,514,647; Git blob hash recomputed and matches the GitHub response.
- The grammar contains no Relax NG `include` or `externalRef` dependencies.

## Reproduction

Acquire the schema bytes identified above and verify their digest; a moving `master` URL alone is not the pinned test input. Save them locally as `tei-betamesaheft.rng`. From the repository root, with Python and lxml installed:

```python
from pathlib import Path
from hashlib import sha256
from lxml import etree

schema = Path('tei-betamesaheft.rng').read_bytes()
source = Path('backend/tests/fixtures/tei/LIT1340EnochE.xml').read_bytes()
assert sha256(schema).hexdigest() == '19d9bfd8c7b940c8466ebe8bfa07512f5b0f95f7e09b113d45d44c4bf95b3e3c'
assert sha256(source).hexdigest() == '61dd5b372894e54c10f661740d0dd3fbfbfaeef4c99c55690eed4b4aae03f6d9'
parser = etree.XMLParser(resolve_entities=False, no_network=True)
rng = etree.RelaxNG(etree.fromstring(schema, parser))
assert rng.validate(etree.fromstring(source, parser)), str(rng.error_log)
assert not rng.error_log
```

## Separate checks and limits

The same schema contains 128 embedded Schematron assertions/reports. Those rules were **not executed** in this check. Passing Relax NG does not establish a full project-rule pass, complete source numbering, valid translation, historical truth, source authenticity, or release authority. EOTCed chapter 21's numbering observation remains NEEDS_REVIEW. Neither the original XML nor its digest was changed.

For PR head `abf46f5091d97259f7e1aba87e65448f2a62874d`, the GitHub Actions API reported completed/success for:

- [TEI snapshot case pipeline](https://github.com/schieskejulia-collab/petraplan/actions/runs/47378690733)
- [PetraPlan CI](https://github.com/schieskejulia-collab/petraplan/actions/runs/47378690724)
- [Invoice local verification](https://github.com/schieskejulia-collab/petraplan/actions/runs/47378690548)

These receipts belong to that commit, before this documentation-only addition. Hosted TEI persistence and an independent German translation remain outside this check. PR #78 remains a draft and was not merged.
