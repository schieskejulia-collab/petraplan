import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseArchivedSapReport, issuesForHeader, rowsForHeader, originalAtIssue,
  archivedIssueExplanation, archivedReportByteLimit,
} from '../.bridge-test-build/bridge-archived-report.js';

// Small invented envelope for viewer boundaries, not an SAP business-validation fixture.
function report() {
  const headerValues = { SalesOrder: '0000000001', TotalNetAmount: '0.00', TransactionCurrency: 'EUR' };
  const itemValues = { SalesOrder: '0000000001', SalesOrderItem: '000010', NetAmount: 0, note: null, active: false, label: '' };
  const row = (index, values) => ({ index, path: `/d/results/${index}`, sourceScope: 'test', reference: 'sha256:' + 'a'.repeat(64),
    values: structuredClone(values), fieldPaths: {}, key: [values.SalesOrder], structurallyValid: false });
  const source = values => ({ sourceScope: 'test', reference: 'test', payload: { d: { results: values } } });
  return {
    runId: 'viewer-test', completedAt: '2026-11-29T10:00:00Z', runType: 'test',
    implementationCommitReportedByPackage: 'b'.repeat(40), frozenSourceHashes: { 'adapter.ts': 'a'.repeat(64) }, inputHashes: { test: 'c'.repeat(64) },
    summary: { headers: 2, items: 1, orders: 2, issueCount: 1 },
    result: {
      adapterVersion: 'sap-order-snapshot-v1', catalogueVersion: 'test', catalogueEdmxSha256: 'd'.repeat(64), catalogueBinding: 'compiled_catalogue_not_live_metadata',
      sourceSnapshot: { headers: source([headerValues, structuredClone(headerValues)]), items: source([itemValues]) },
      headers: [row(0, headerValues), row(1, headerValues)], items: [row(0, itemValues)],
      orders: [0, 1].map(headerIndex => ({ headerIndex, salesOrder: headerValues.SalesOrder, candidateItemIndices: [], relationStatus: 'unavailable', itemLoadState: 'invalid', coverage: 'unproven', amountComparison: 'not_comparable', itemNetScaledSum: null })),
      issues: [{ kind: 'structure', code: 'INVALID_DECIMAL', source: 'items', path: '/d/results/0/NetAmount', blockingForCanonicalUse: true }],
      structurallyReadable: false, canonicalRecord: null, semanticMapping: 'UNRESOLVED', sourceIdentityVerified: false, releaseAuthority: 'none', writePolicy: 'forbidden',
    },
  };
}

test('duplicate heads remain separate and grouping creates no adapter candidates or amount decision', () => {
  const input = report(); const before = structuredClone(input);
  const parsed = parseArchivedSapReport(JSON.stringify(input));
  assert.equal(parsed.result.headers.length, 2);
  assert.equal(rowsForHeader(parsed, parsed.result.headers[1]).length, 1);
  assert.equal(issuesForHeader(parsed, parsed.result.headers[0]).length, 1);
  assert.ok(parsed.result.orders.every(order => order.candidateItemIndices.length === 0 && order.amountComparison === 'not_comparable'));
  assert.deepEqual(input, before);
});

test('original pointer distinguishes absent, null, false, empty text and numeric zero', () => {
  const parsed = parseArchivedSapReport(JSON.stringify(report()));
  for (const [field, expected] of [['missing', { present: false }], ['note', { present: true, value: null }], ['active', { present: true, value: false }], ['label', { present: true, value: '' }], ['NetAmount', { present: true, value: 0 }]]) {
    assert.deepEqual(originalAtIssue(parsed, { source: 'items', path: `/d/results/0/${field}` }), expected);
  }
  assert.deepEqual(originalAtIssue(parsed, { source: 'items', path: '/d/results/0/constructor' }), { present: false });
});

test('source fields containing JSON pointer escapes resolve without reading inherited properties', () => {
  const input = report();
  for (const values of [input.result.items[0].values, input.result.sourceSnapshot.items.payload.d.results[0]]) values['a/b~c'] = 'original';
  const parsed = parseArchivedSapReport(JSON.stringify(input));
  assert.deepEqual(originalAtIssue(parsed, { source: 'items', path: '/d/results/0/a~1b~0c' }), { present: true, value: 'original' });
});

test('an analyst review or solution key is never accepted as adapter output', () => {
  for (const input of [{ provenance: 'Analyst', findings: [] }, { synthetic: true, findings: [], expectedCounts: { total: 23 } }]) {
    assert.throws(() => parseArchivedSapReport(JSON.stringify(input)), /kein unterstützter/);
  }
});

test('JSON property order alone is not a source-value discrepancy', () => {
  const input = report();
  input.result.items[0].values = Object.fromEntries(Object.entries(input.result.items[0].values).reverse());
  assert.equal(parseArchivedSapReport(JSON.stringify(input)).result.items.length, 1);
});

test('inconsistent source values, counters, pointers and references are rejected', () => {
  const mutations = [
    x => { x.result.items[0].values.NetAmount = 'invented'; },
    x => { x.summary.issueCount = 0; },
    x => { x.result.headers[0].path = '/d/results/10'; },
    x => { x.result.orders[0].candidateItemIndices = [999]; },
    x => { x.result.orders[1].headerIndex = 0; },
    x => { x.result.issues[0].path = '/d/results/999/NetAmount'; },
    x => { x.result.issues[0].path = '/d/results/0/a~2b'; },
  ];
  for (const mutate of mutations) { const input = report(); mutate(input); assert.throws(() => parseArchivedSapReport(JSON.stringify(input)), /widersprüchlich/); }
});

test('the viewer cannot accept an archive as release or source-identity authority', () => {
  for (const change of [x => { x.releaseAuthority = 'granted'; }, x => { x.sourceIdentityVerified = true; }, x => { x.canonicalRecord = {}; }, x => { x.writePolicy = 'allowed'; }]) {
    const input = report(); change(input.result);
    assert.throws(() => parseArchivedSapReport(JSON.stringify(input)), /kein unterstützter/);
  }
});

test('invalid original rows retain their report-level findings instead of disappearing', () => {
  const input = report(); input.result.sourceSnapshot.items.payload.d.results.push(null);
  input.result.issues.push({ kind: 'structure', code: 'INVALID_ROW', source: 'items', path: '/d/results/1', blockingForCanonicalUse: true });
  input.summary.issueCount++;
  const parsed = parseArchivedSapReport(JSON.stringify(input));
  assert.equal(parsed.result.issues.length, 2);
  assert.deepEqual(originalAtIssue(parsed, parsed.result.issues[1]), { present: true, value: null });
});

test('malformed and oversized input fail explicitly; unknown codes remain uninterpreted', () => {
  assert.throws(() => parseArchivedSapReport('{'), /kein lesbares JSON/);
  assert.throws(() => parseArchivedSapReport(' '.repeat(archivedReportByteLimit + 1)), /zu groß/);
  assert.match(archivedIssueExplanation('constructor'), /keine zusätzliche Erklärung/);
});

test('a row-1 issue is not attached to row 10 by prefix matching', () => {
  const input = report();
  const values = { SalesOrder: '0000000010' };
  for (let i = 2; i <= 10; i++) input.result.sourceSnapshot.headers.payload.d.results.push(structuredClone(values));
  input.result.headers.push({ ...structuredClone(input.result.headers[0]), index: 10, path: '/d/results/10', values });
  input.result.issues.push({ kind: 'structure', code: 'OTHER', source: 'headers', path: '/d/results/1/TotalNetAmount', blockingForCanonicalUse: true });
  input.summary.headers = 3; input.summary.issueCount++;
  const parsed = parseArchivedSapReport(JSON.stringify(input));
  assert.equal(issuesForHeader(parsed, parsed.result.headers[2]).length, 0);
});
