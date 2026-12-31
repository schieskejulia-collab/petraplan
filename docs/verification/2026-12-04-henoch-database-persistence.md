# Henoch: persistence in the user-confirmed database

Date: 2026-12-04. The user identified the real petraplan project, explicitly distinguished it from the incomplete PetraPlanTest copy, authorized reactivation, and authorized bringing the Henoch case into that real database. Reactivation reached ACTIVE_HEALTHY and a read-only connectivity query succeeded before data access.

## Scope and method

The actual core table columns, constraints and triggers were inspected. No schema migration was needed. Existing ingestion_logs, records and representation_evidence tables can hold a document case without fabricating order fields. No DDL, RLS or permission changes were applied.

scripts/build-tei-db-import.py revalidates the v2 export with the pinned schema engine and produces an append-only, idempotent SQL import. It is an explicit management workflow, not an end-user web intake endpoint. The SQL pins the original source bytes, checks their size/hash, independently counts edition/chapter/line elements with PostgreSQL XML functions, checks all source byte intervals and fragment hashes, and inserts source, case and anchors in one transaction. Failure rolls back the transaction. An advisory transaction lock and strict existing-case checks prevent a repeated invocation from silently creating or overwriting a case.

## Readback evidence

The authorized import was executed in the real database and independently queried afterward:

- 1 source snapshot and 1 TEI case.
- Original XML reconstructs to 713,504 UTF-8 bytes.
- Recomputed source SHA-256 matches 61dd5b372894e54c10f661740d0dd3fbfbfaeef4c99c55690eed4b4aae03f6d9.
- PostgreSQL XML counts: 2 editions, 216 chapters and 1,058 source-numbered lines.
- 1,274 persisted source anchors; 0 mismatching fragment digests.
- Existing database triggers generated one operation observation and one runtime observation for this case.
- Repeating the import retained the same source/case IDs, counts, flags and observations: no duplicate and no rewrite.
- 0 release certificates for this case. Existing certificates for unrelated cases were not changed or treated as Henoch evidence.

Private source/case IDs and the exact database receipt are retained in the user's separate import report rather than published in this repository. A successful direct database readback is not a browser or authenticated end-user upload test.

## Remaining boundaries

The stored local schema result is PASS, but PostgreSQL did not rerun Saxon or Relax NG. The SQL verifies that this local evidence is bound to the exact persisted original. Case status remains warning, EOTCed/21 remains NEEDS_REVIEW, translation remains UNPROVEN and no semantic validation or release was issued. representation_evidence rows record verified byte addresses; fidelity_status remains unknown for the unperformed rendered-text/translation comparison.

Original text remains in ingestion_logs.raw_payload.original_xml. Its UTF-8 reconstruction and stored byte spans were independently rehashed. No source values, existing cases or protection rules were rewritten.

## Reproduce the preparation

After schema inspection, with the same optional schema dependencies/resources as the complete local CLI:

```sh
python3 scripts/build-tei-db-import.py /local/case.json --schema /local/tei-betamesaheft.rng --compiler-directory /local/iso-schematron --output /local/new-import.sql
```

The generated SQL contains the original public source and anchors, is bounded below the management query size limit, and refuses conflicting existing data rather than updating it. Execute only against the user-confirmed project through an authorized connection. No schema files or code were copied out of PetraPlanTest.
