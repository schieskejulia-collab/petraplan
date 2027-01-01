# Henoch TEI snapshot case pipeline

The local Python ingestion package now supports the explicitly bounded `henoch-tei-snapshot-v2` profile. A pinned original is projected into 216 separate edition/chapter records and 1,058 source-numbered line records. It can be rendered as an offline case view, exported with its original bytes, and reimported with byte-exact reconstruction. Source text, edition identities, numbering, XPath anchors and byte spans remain separate from translation and interpretation.

This is a repository-local ingestion path and case view. It is not connected to the hosted order-ingestion endpoint or its database case table. It does not create Claims, Validation, Review or Release records. No schema migration or existing invoice/order contract is changed.

## Run

Python 3.12. The projection-only library API uses the standard library. The complete CLI path requires the pinned schema resources and lxml/SaxonC:

```sh
python3 -m pip install lxml==6.1.1 saxonche==13.1.1
python3 scripts/prepare-tei-schema.py --output /tmp/tei-schema
export TEI_SCHEMA=/tmp/tei-schema/tei-betamesaheft.rng
export TEI_COMPILER_DIRECTORY=/tmp/tei-schema
python3 -m unittest backend.tests.test_tei backend.tests.test_tei_schema -v
python3 scripts/inspect-tei.py backend/tests/fixtures/tei/LIT1340EnochE.xml \
  --sha256 61dd5b372894e54c10f661740d0dd3fbfbfaeef4c99c55690eed4b4aae03f6d9 \
  --schema /tmp/tei-schema/tei-betamesaheft.rng \
  --compiler-directory /tmp/tei-schema \
  --output /tmp/new-henoch-tei-case
```

Open `case.html` in the output directory. `case.json` contains the projection and Base64-encoded original. Existing output directories are refused. Input files are read with a 2 MiB bound. Exports must be reimported with an independently supplied trusted digest; trust is never taken from the export itself. A projection or policy change invalidates import even if the embedded original is unchanged. The source remains read-only. Export hashes are integrity checks, not signatures or authenticated business authority.

## Current source observation

`ed1` and `EOTCed` each contain chapters 1–108. EOTCed chapter 21 starts its line labels at `2`. This produces `NEEDS_REVIEW`, not an invented line 1. Numbering alone does not establish missing textual content. The first edition has chapter blocks without source verse segmentation; no verse numbers are manufactured for it.

Successful local processing always leaves `validation_allowed=false`, `release_allowed=false` and `translation_status=UNPROVEN`. `SNAPSHOT_VERIFIED` in the internal projection denotes a local byte/profile result only, never persisted source authentication or semantic approval. Unsupported roots, malformed XML, changed snapshots, missing/duplicate/reordered chapters, ambiguous source IDs and unsupported inline structures block processing. The UTF-8-only boundary rejects alternate encodings before XML processing; DTD and ENTITY declarations are forbidden. The complete CLI additionally runs the pinned official Relax NG grammar and all 128 embedded Schematron conditions. A schema FAIL or ERROR blocks export. Passing the schema does not clear unrelated source observations or confer semantic approval.

## Fixture provenance

Original: https://github.com/BetaMasaheft/Works/blob/master/1001-2000/LIT1340EnochE.xml

- Git blob SHA-1: `319e0500df5c468c299a056ff5c3bec4f0bc58af`
- SHA-256: `61dd5b372894e54c10f661740d0dd3fbfbfaeef4c99c55690eed4b4aae03f6d9`
- Size: 713,504 bytes; fetched 2026-12-04.

The XML retains its full licensing and attribution notices. The general file notice is CC BY-SA 4.0; Edition 1 also carries the 1995 Library of Ethiopian Texts noncommercial-use notice. See the fixture NOTICE. The original source is real; deliberately altered tests are constructed counterexamples. These open regression tests are not a blind benchmark.

## Remaining work

Hosted authenticated TEI intake and persistence need their own contract and authorization bindings. The current order API must not be used by pretending chapters are orders. An independently reviewed German translation, scoped translation alignment and scan verification of numbering remain open. Local runtime schema validation is now implemented; hosted persistence remains outside this CLI. No result here establishes historical truth.

The generated export is also consumed by the existing unmodified bridge structure observer (Node 24):

```sh
node scripts/check-tei-case.mjs /tmp/new-henoch-tei-case/case.json
```

This verifies its 216/1,058 array observations, unchanged input and `do_not_infer` policy. It does not authenticate the export or grant semantic approval; Python reimport performs the separate pinned-source integrity check.

## Version 2 schema evidence

The full CLI requires schema configuration, validates at intake, stores source-bound schema evidence in the case, displays its status and recomputes it on reimport. A checked export cannot be silently reimported without its validator or with changed evidence. The optional projection-only Python API remains available for read-only inspection; without a validator it explicitly says NOT_RUN and cannot grant release. Neither schema PASS nor byte identity enables validation_allowed or release_allowed.

Version 1 exports are historical and are not silently upgraded by the version 2 importer. Re-ingest their original bytes under an independently pinned digest to produce a new version 2 case. The archived version 1 export is not modified.

The resource preparation helper explicitly downloads only three immutable public Git blobs and verifies their SHA-256 digests. Intake itself performs no downloads. Runtime evidence and completion limits are recorded in docs/verification/2026-12-04-henoch-runtime-v2.md.
