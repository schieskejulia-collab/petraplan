# Henoch: embedded Schematron evidence

Date: 2026-12-04. This completes the previously unexecuted embedded Schematron step for the same pinned source and schema used by the earlier Relax NG evidence. Runtime ingestion still correctly reports schema_validation=NOT_RUN: these are optional local evidence runs, not a connected runtime gate.

## Result

- Original unchanged: SHA-256 61dd5b372894e54c10f661740d0dd3fbfbfaeef4c99c55690eed4b4aae03f6d9.
- Official schema SHA-256: 19d9bfd8c7b940c8466ebe8bfa07512f5b0f95f7e09b113d45d44c4bf95b3e3c.
- Relax NG passes with no messages.
- All 128 embedded assert/report conditions extracted and compiled successfully: 75 concrete patterns, 109 rule declarations.
- Original run: 75 active patterns, 2,475 fired-rule events, zero failed assertions, zero triggered reports.
- Control: add notBefore=2016-01-01 to the first change element already carrying when. This triggers exactly one nonfatal report that the two date specifications must not coexist. The original source remains unchanged.

SVRL successful-report means that a report condition triggered, not that the document passed. Repeated rule matches are not independent test cases. Contexts absent from this document do not demonstrate the corresponding rules individually. The chapter 21 numbering observation remains NEEDS_REVIEW even though these schema rules do not flag it.

## Reproduce

Optional dependencies: lxml==6.1.1 and saxonche==13.1.1. Processor: SaxonC-HE 13.1. From the repository root:

```sh
python3 scripts/verify-tei-schema.py --schema /local/tei-betamesaheft.rng --compiler-directory /local/iso-schematron --output /tmp/new-henoch-schema-evidence
```

The runner pins both original source and schema and both compiler inputs by SHA-256, performs no downloads, refuses an existing output directory, and emits extracted Schematron, a generated validator, original/control SVRL reports and result.json. The runner was successfully executed before publication. A changed input, original finding or undetected control fails the run. The standard ingestion adapter retains its standard-library-only dependencies.

Official schema location:
https://github.com/BetaMasaheft/Schema/blob/master/tei-betamesaheft.rng

Upstream ISO compiler locations:
https://raw.githubusercontent.com/Schematron/schematron/master/trunk/schematron/code/iso_svrl_for_xslt2.xsl
https://raw.githubusercontent.com/Schematron/schematron/master/trunk/schematron/code/iso_schematron_skeleton_for_saxon.xsl

Moving URLs identify upstream locations only. Digests in the runner and JSON receipt identify the tested bytes. No external XSL sources are vendored. No remote-document XPath calls occur in the pinned embedded tests.

## Boundary

This supplements docs/verification/2026-12-04-henoch-schema.md. It does not confirm a translation, historical truth, source authority or release. Hosted authentication/persistence, runtime schema-gate integration and independent German translation remain open. No original values, database schema or release policy were changed.
