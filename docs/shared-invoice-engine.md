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

## Shared execution — XML capture candidate (step 2)

The existing Mila isolation image gains a second **server-selected** mode:
`/v1/check` still returns only the summary, whereas `/v1/capture` returns the
original KoSIT bytes and the same strict XML projection/decision, using the
already existing captureEvidence option. The former cannot return raw evidence.
Two independently configured HMAC keys and signing domains, one immutable
image ID, one shared admission slot, no database access inside the worker.

PetraPlan uses this transport only when the four server-side variables
`PETRAPLAN_SHARED_CAPTURE_ENABLED=1`, `PETRAPLAN_SHARED_CAPTURE_URL` (HTTPS
and exactly /v1/capture), `PETRAPLAN_SHARED_CAPTURE_KEY` (independent 32-byte
hex secret) and `PETRAPLAN_SHARED_CAPTURE_IMAGE_ID` (sha256 image ID) are
configured. Any partial configuration fails closed; neither old HTTP nor
local parser is used as fallback. Existing role, case, database and review
constraints remain. The API derives the original XML bytes from its own input
and checks the original and report SHA-256, signed envelope, image and isolation.

Capture is deliberately XML-only, 4 MiB transport input limit (hosted PetraPlan
JSON envelope still has its smaller bound), 8 MiB KoSIT report limit and 16 MiB
encoded response limit. PDF/A and the original embedded XML must have an
explicit persistent evidence contract before hybrid capture is enabled.
Mila's strict PDF/XML summary check remains available in the separate mode.
No new migration, activation, host purchase or production environment change.
The older worker remains as inactive compatibility/rollback code, not a
fallback for shared capture. Local synthetic tests are not a real image proof.
