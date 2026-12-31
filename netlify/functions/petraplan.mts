// The original API implementations, not a rewrite. Only pinned public Northwind is available by default.
import { requireBridgeRole } from '../../api/_lib/auth.js';
import { createHostedHandler } from '../../scripts/hosting/http-adapter.mjs';
import h0 from '../../api/address/resolve.js';
import h1 from '../../api/bridge/existing.js';
import h2 from '../../api/bridge/ingest.js';
import h3 from '../../api/bridge/invoice-upload.js';
import h4 from '../../api/cases/[recordId].js';
import h5 from '../../api/cases/[recordId]/claim-checks.js';
import h6 from '../../api/cases/[recordId]/claim.js';
import h7 from '../../api/cases/[recordId]/decision.js';
import h8 from '../../api/cases/[recordId]/invoice-duplicate-decision.js';
import h9 from '../../api/cases/[recordId]/invoice-duplicates.js';
import h10 from '../../api/cases/[recordId]/invoice-exception.js';
import h11 from '../../api/cases/[recordId]/invoice-pdf.js';
import h12 from '../../api/cases/[recordId]/revalidate.js';
import h13 from '../../api/cases/[recordId]/semantic-rules.js';
import h14 from '../../api/cases/[recordId]/test-negative-validation-page.js';
import h15 from '../../api/cases/[recordId]/test-negative-validation.js';
import h16 from '../../api/cases/[recordId]/verified-evidence.js';
import h17 from '../../api/cases/index.js';
import h18 from '../../api/idempotency-claim.js';
import h19 from '../../api/northwind/[orderId].js';
import h20 from '../../api/northwind/index.js';
import h21 from '../../api/sources/index.js';
import h22 from '../../api/sources/northwind/health.js';
import h23 from '../../api/sources/order-review-recovery.js';
import h24 from '../../api/sources/order-review.js';
const routes = [
  { pattern: /^\/api\/address\/resolve$/, methods: ["GET"], handler: h0 },
  { pattern: /^\/api\/bridge\/existing$/, methods: ["GET"], handler: h1 },
  { pattern: /^\/api\/bridge\/ingest$/, methods: ["POST"], handler: h2 },
  { pattern: /^\/api\/bridge\/invoice-upload$/, methods: ["POST"], handler: h3 },
  { pattern: /^\/api\/cases\/(?<recordId>[0-9a-fA-F-]{36})$/, methods: ["GET"], handler: h4 },
  { pattern: /^\/api\/cases\/(?<recordId>[0-9a-fA-F-]{36})\/claim-checks$/, methods: ["GET","POST"], handler: h5 },
  { pattern: /^\/api\/cases\/(?<recordId>[0-9a-fA-F-]{36})\/claim$/, methods: ["POST"], handler: h6 },
  { pattern: /^\/api\/cases\/(?<recordId>[0-9a-fA-F-]{36})\/decision$/, methods: ["GET","POST"], handler: h7 },
  { pattern: /^\/api\/cases\/(?<recordId>[0-9a-fA-F-]{36})\/invoice-duplicate-decision$/, methods: ["GET","POST"], handler: h8 },
  { pattern: /^\/api\/cases\/(?<recordId>[0-9a-fA-F-]{36})\/invoice-duplicates$/, methods: ["GET"], handler: h9 },
  { pattern: /^\/api\/cases\/(?<recordId>[0-9a-fA-F-]{36})\/invoice-exception$/, methods: ["POST"], handler: h10 },
  { pattern: /^\/api\/cases\/(?<recordId>[0-9a-fA-F-]{36})\/invoice-pdf$/, methods: ["GET"], handler: h11 },
  { pattern: /^\/api\/cases\/(?<recordId>[0-9a-fA-F-]{36})\/revalidate$/, methods: ["POST"], handler: h12, allowEmptyBody: true },
  { pattern: /^\/api\/cases\/(?<recordId>[0-9a-fA-F-]{36})\/semantic-rules$/, methods: ["GET","POST"], handler: h13 },
  { pattern: /^\/api\/cases\/(?<recordId>[0-9a-fA-F-]{36})\/test-negative-validation-page$/, methods: ["GET"], handler: h14 },
  { pattern: /^\/api\/cases\/(?<recordId>[0-9a-fA-F-]{36})\/test-negative-validation$/, methods: ["POST"], handler: h15 },
  { pattern: /^\/api\/cases\/(?<recordId>[0-9a-fA-F-]{36})\/verified-evidence$/, methods: ["GET","POST"], handler: h16 },
  { pattern: /^\/api\/cases$/, methods: ["GET"], handler: h17 },
  { pattern: /^\/api\/idempotency-claim$/, methods: ["POST"], handler: h18, allowEmptyBody: true },
  { pattern: /^\/api\/northwind\/(?<orderId>[0-9]+)$/, methods: ["GET"], handler: h19, publicProof: true },
  { pattern: /^\/api\/northwind$/, methods: ["GET"], handler: h20, publicProof: true },
  { pattern: /^\/api\/sources$/, methods: ["GET"], handler: h21, publicProof: true },
  { pattern: /^\/api\/sources\/northwind\/health$/, methods: ["GET"], handler: h22, publicProof: true },
  { pattern: /^\/api\/sources\/order-review-recovery$/, methods: ["POST"], handler: h23 },
  { pattern: /^\/api\/sources\/order-review$/, methods: ["POST"], handler: h24 },
];
export const config = { path: '/api/*' };
export default createHostedHandler({ routes, authenticate: requireBridgeRole });
