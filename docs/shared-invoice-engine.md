# Shared invoice engine — consolidation step 1 (2027-01-01)

The original PetraPlan repository is the source of invoice-domain code. The
existing deployed capture flow keeps the payable-only **legacy evidence
contract**: `backend.ingestion.invoice_pdf.inspect(pdf)` and the CLI retain
original attachment scope, candidate keys, comparison statuses and the
existing API/review/release gates. This change does not add authority, touch the
database, enable upload, or change the hosting worker's public route.

The archived, already tested Mila hybrid pilot at
`d9c592a4d7e6b6e277f3efbd2810893302e36b0b` adds a stricter, explicit extraction
mode `inspect_hybrid(pdf)`. The shared implementation computes OCR geometry
and amount observations once; the opt-in adds EUR, DE IBAN, attachment/hash
observations and size checks, including the original pypdf fallback. The
original `hybrid_pdf.py` and `fachchecks.py` from that Mila commit are
preserved byte-for-byte, as is the dependency list in
`scripts/invoice-worker/hybrid-requirements.txt`. The transferred original
`pruefen.py` changes the extraction entry point only; this keeps the existing
Mila JSON/report protocol and strict hash-checked KoSIT and veraPDF gates.
The v1.2 report version is a compatibility marker, not a deployment identity.
Retain the canonical **commit and file hashes** when building its consumers.

The four identical engine/rule files invoice.py, invoice_duplicate_signals.py,
kosit_contract.py and tests/invoice-resources.json are not rewritten.
The ten archived fictional case hashes are retained for testing, not as a new
invoice corpus.

## Verification

Run the existing invoice tests, including the old KoSIT report corpus:

    python3 -m unittest backend.tests.test_invoice backend.tests.test_invoice_pdf backend.tests.test_kosit_contract backend.tests.test_invoice_duplicate_signals -v
    node --test tests/decision-integrity/invoice-worker.test.mjs

To exercise the exact synthetic PDF corpus from Mila, provide its local
directory (no external/customer documents):

    PETRAPLAN_HYBRID_FIXTURES=/absolute/path/to/archived/fixtures python3 -m unittest backend.tests.test_invoice_pdf -v

Every fixture must match the pinned SHA-256. These renderer and metadata
tests are **not** a fresh complete real KoSIT/veraPDF or isolation proof.
The existing Mila container-proof workflow must be exercised against the
same newly pinned source before any host activation. No changes to either
runtime's trusted roles or deployment settings are authorized by this source
migration. The two transports remain distinct until one isolated execution
service is verified; do not make a stateless report silently persistent.
