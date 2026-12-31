# Henoch local technical case: runtime schema integration

This completion record supersedes the earlier reports' statement that schema validation is not wired into the local ingestion path. The historical reports retain their original scope. It does not declare hosted deployment or an independent translation complete.

## Accepted local path

Pinned original bytes -> TEI projection -> pinned official Relax NG and embedded Schematron -> case view -> version 2 export -> independent source digest check and recomputed projection/schema evidence on reimport -> original bytes restored exactly.

For the unchanged Henoch fixture this path observes 216 chapter records and 1,058 source-numbered line records, schema PASS, 128 compiled conditions, 75 active patterns and 2,475 fired-rule events with no findings. The source observation EOTCed/21 remains NEEDS_REVIEW. The unchanged generic bridge structure observer consumes the resulting arrays without modifying them or inferring meaning.

18 local TEI tests passed, including:

- All original chapter/line anchors resolve to exact original byte fragments.
- Original -> displayed case -> schema-checked export -> reimport retains original bytes and schema evidence.
- A deliberately contradictory date blocks export through Schematron even when the supplied source digest matches the altered test bytes; this isolates the schema gate from byte-identity checks.
- An unknown metadata attribute fails Relax NG even when the source digest matches.
- Changed source bytes, projection text, anchors, release flags and schema evidence fail verification.
- A schema-checked export cannot be silently downgraded by omitting the validator at reimport.
- Modified schema/compiler resources are rejected against fixed SHA-256 values.
- A schema-rejected CLI input creates no output case directory.

The explicit resource-preparation helper was exercised against the three public immutable Git blobs; all three digests matched. The complete CLI was run locally and the existing Node 24 bridge structure observer accepted its arrays and no-inference policy. CI uses the same pinned dependencies, resource helper, tests and full CLI path.

## What remains deliberately open

The chapter 21 numbering observation is not repaired. Schema compliance does not establish missing textual content, correct German translation or historical truth. The local case always retains validation_allowed=false, release_allowed=false and translation_status=UNPROVEN.

The complete CLI requires its configured schema engine. The lower-level projection-only Python API explicitly returns NOT_RUN if used without a validator and creates no semantic authority. Old version 1 exports are not silently upgraded or accepted as checked version 2 evidence.

Hosted authenticated intake/database persistence, scan comparison of numbering, independent German translation and scoped linguistic review are not implemented by this local completion. PR #78 remains a separate review/merge decision; the source data and database schema are unchanged. Earlier green CI receipts belong to their recorded commit; the updated runtime path requires its own CI result.
