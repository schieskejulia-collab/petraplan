import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, writeFileSync, readFileSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import {
  createTransferJournal, TransferReadError, TransferProcessingError, describeDeclaredRetrieval,
} from "../../../shared/order-validation/transfer-journal.mjs";
import { syntheticOrderProfileV2 as profile } from "../../../shared/order-validation/profiles.mjs";

const hash = b => createHash("sha256").update(b).digest("hex");
const encode = s => Buffer.from(s);
const journal = (resources = [{ id: "page" }]) => createTransferJournal({
  operationId: "test-operation", sourceKind: "api_response", scope: "test-capture", resources,
});
const reader = (...chunks) => async function* () { for (const chunk of chunks) yield typeof chunk === "string" ? encode(chunk) : chunk; };
const decoded = bytes => ({ value: new TextDecoder().decode(bytes) });
const snapshotAttempt = j => j.snapshot().resources[0].attempts.at(-1);

test("actual chunk receipts bind bytes and expectations, with separate processing and monotonic duration", async () => {
  const raw = '[{"id":1},{"id":2}]';
  const j = journal([{ id: "page", expected: { reference: "sender-manifest", byteLength: Buffer.byteLength(raw), sha256: hash(raw), recordCount: 2 } }]);
  const receipt = await j.receive("page", reader(raw.slice(0, 8), raw.slice(8)));
  assert.equal(receipt.state, "accepted");
  assert.equal(snapshotAttempt(j).processingState, "not_started");
  assert.equal(j.snapshot().resources[0].state, "received");
  const value = await j.process(receipt.attemptId, bytes => {
    const parsed = JSON.parse(new TextDecoder().decode(bytes));
    bytes[0] = 0; // The processor received a copy.
    return { value: parsed, recordsObserved: parsed.length };
  });
  assert.equal(value.length, 2);
  const result = j.finish(), a = result.resources[0].attempts[0];
  assert.equal(a.observedSha256, hash(raw));
  assert.equal(a.byteLengthComparison, "match");
  assert.equal(a.hashComparison, "match");
  assert.equal(a.recordCountComparison, "match");
  assert.equal(a.processingState, "completed");
  assert.equal(result.state, "completed");
  assert.equal(result.durationClock, "process_monotonic");
  assert.ok(a.durationMs >= 0 && a.processingDurationMs >= 0 && result.durationMs >= a.durationMs);
  assert.ok(Number.isFinite(Date.parse(a.startedAt)) && Number.isFinite(Date.parse(a.endedAt)));
  assert.deepEqual(result.events.map(e => e.sequence), result.events.map((_, i) => i + 1));
  assert.ok(result.events.every((e, i, a) => !i || e.elapsedMs >= a[i - 1].elapsedMs));
  assert.ok(Object.isFrozen(result.resources[0].attempts[0]));
  assert.equal(result.resources[0].expected.independentlyVerified, false);
});

test("empty streams are explicit zero bytes, not evidence that an ERP collection is empty", async () => {
  const j = journal([{ id: "page", expected: { reference: "manifest", byteLength: 0, sha256: hash(""), recordCount: 0 } }]);
  const receipt = await j.receive("page", reader());
  await j.process(receipt.attemptId, () => ({ value: null, recordsObserved: 0 }));
  const r = j.finish();
  assert.equal(r.resources[0].attempts[0].bytesObserved, 0);
  assert.equal(r.resources[0].attempts[0].observedSha256, hash(""));
  assert.equal(r.sourceIdentityVerified, false);
  assert.equal(r.dataLossProven, false);
  assert.equal(r.releaseAuthority, "none");
});

test("EOF with no sender comparison is received but makes no independent integrity or completeness claim", async () => {
  const j = journal();
  const receipt = await j.receive("page", reader("body"));
  const s = j.finish();
  assert.equal(receipt.state, "accepted");
  assert.equal(s.state, "restricted"); // Processing was never confirmed.
  assert.equal(snapshotAttempt(j).hashComparison, "not_available");
  assert.equal(s.independentlyTimestamped, false);
  assert.equal(s.rootCause, "unknown");
  assert.equal(Object.hasOwn(s, "collectionComplete"), false);
});

test("an expected record count without a counter remains unconfirmed", async () => {
  const j = journal([{ id: "page", expected: { recordCount: 3, reference: "manifest" } }]);
  const r = await j.receive("page", reader("valid text"));
  await j.process(r.attemptId, decoded);
  const s = j.finish();
  assert.equal(s.resources[0].state, "processing_unconfirmed");
  assert.equal(s.resources[0].attempts[0].recordCountComparison, "not_available");
  assert.equal(s.state, "restricted");
});

test("a mid-stream I/O failure preserves the received prefix and last confirmed boundary", async () => {
  const j = journal();
  const r = await j.receive("page", async function* () {
    yield encode("abc");
    throw Object.assign(new Error("secret credentials must not be logged"), { code: "ECONNRESET" });
  });
  assert.equal(r.state, "failed");
  const a = snapshotAttempt(j);
  assert.equal(a.bytesObserved, 3);
  assert.equal(a.observedSha256, hash("abc"));
  assert.equal(a.hashScope, "retained_prefix");
  assert.equal(a.streamEnded, false);
  assert.equal(a.lastConfirmedBoundary, "bytes_observed");
  assert.equal(a.observation.ioCode, "ECONNRESET");
  assert.equal(a.rootCause, "unknown");
  assert.equal(JSON.stringify(j.finish()).includes("secret"), false);
});

test("timeout aborts observation without inventing loss, even when a reader ignores cancellation", async () => {
  const j = journal();
  let release, signal;
  const pending = j.receive("page", s => {
    signal = s;
    return new Promise(resolve => { release = resolve; });
  }, { timeoutMs: 5 });
  assert.throws(() => j.finish(), /INVALID_FINISH/);
  const r = await pending;
  assert.equal(r.state, "failed");
  assert.equal(signal.aborted, true);
  assert.equal(snapshotAttempt(j).observation.code, "TIMEOUT");
  const before = j.finish();
  release(reader("late bytes")());
  await Promise.resolve(); await Promise.resolve();
  assert.deepEqual(j.snapshot(), before);
  assert.equal(before.dataLossProven, false);
  assert.equal(before.resources[0].attempts[0].bytesObserved, 0);
});

test("size limit retains a bounded prefix and distinguishes observed from hashed bytes", async () => {
  const j = journal();
  await j.receive("page", reader("ab", "cdef"), { maxBytes: 3 });
  const a = snapshotAttempt(j);
  assert.equal(a.receiveState, "failed");
  assert.equal(a.observation.code, "SIZE_LIMIT");
  assert.equal(a.bytesObserved, 6);
  assert.equal(a.bytesRetained, 2);
  assert.equal(a.observedSha256, hash("ab"));
  assert.equal(a.hashScope, "retained_prefix");
});

test("string chunks are rejected instead of implicitly changing their encoding", async () => {
  const j = journal();
  await j.receive("page", async function* () { yield "not bytes"; });
  assert.equal(snapshotAttempt(j).observation.code, "INVALID_CHUNK");
  assert.equal(snapshotAttempt(j).streamEnded, false);
});

test("byte and digest mismatches block processing despite a normally ended stream", async () => {
  const j = journal([{ id: "page", expected: { reference: "manifest", byteLength: 4, sha256: hash("good") } }]);
  const r = await j.receive("page", reader("bad"));
  const a = snapshotAttempt(j);
  assert.equal(r.state, "integrity_mismatch");
  assert.equal(a.streamEnded, true);
  assert.equal(a.byteLengthComparison, "mismatch");
  assert.equal(a.hashComparison, "mismatch");
  await assert.rejects(j.process(r.attemptId, decoded), /PROCESSING_NOT_ALLOWED/);
  assert.equal(j.finish().state, "restricted");
});

test("failed HTTP attempt, successful retry and identical duplicate remain separate and count once", async () => {
  const j = journal();
  await j.receive("page", () => { throw new TransferReadError("HTTP_STATUS", 503); });
  const good = await j.receive("page", reader("[]"));
  await j.process(good.attemptId, bytes => ({ value: JSON.parse(new TextDecoder().decode(bytes)), recordsObserved: 0 }));
  const again = await j.receive("page", reader("[]"));
  const s = j.finish(), a = s.resources[0].attempts;
  assert.deepEqual(a.map(x => x.receiveState), ["failed", "accepted", "duplicate"]);
  assert.equal(a[0].observation.httpStatus, 503);
  assert.equal(a[0].rootCause, "unknown");
  assert.equal(again.state, "duplicate");
  assert.equal(a[2].duplicateOf, good.attemptId);
  assert.equal(s.summary.uniqueReceivedBytes, 2);
  assert.equal(s.summary.duplicateAttempts, 1);
  assert.equal(s.summary.processedResources, 1);
});

test("different bytes for the same resource conflict even after the first processing completed", async () => {
  const j = journal();
  const first = await j.receive("page", reader("first"));
  await j.process(first.attemptId, decoded);
  const second = await j.receive("page", reader("second"));
  assert.equal(second.state, "conflict");
  const s = j.finish();
  assert.equal(s.state, "failed");
  assert.equal(s.summary.processedResources, 0);
  assert.equal(s.summary.conflictedResources, 1);
  assert.equal(s.resources[0].attempts[0].processingState, "completed"); // History is preserved.
});

test("a changed retry cannot hide behind an expectation mismatch", async () => {
  const j = journal([{ id: "page", expected: { reference: "manifest", sha256: hash("first") } }]);
  const first = await j.receive("page", reader("first"));
  const second = await j.receive("page", reader("second"));
  assert.equal(second.state, "conflict");
  assert.equal(snapshotAttempt(j).hashComparison, "mismatch");
  await assert.rejects(j.process(first.attemptId, decoded), /PROCESSING_NOT_ALLOWED/);
  assert.equal(j.finish().state, "failed");
});

test("record count mismatch is a processing failure while the byte receipt stays accepted", async () => {
  const j = journal([{ id: "page", expected: { recordCount: 2, reference: "manifest" } }]);
  const r = await j.receive("page", reader("[1]"));
  await assert.rejects(j.process(r.attemptId, bytes => ({
    value: JSON.parse(new TextDecoder().decode(bytes)), recordsObserved: 1,
  })), /RECORD_COUNT_MISMATCH/);
  const a = snapshotAttempt(j);
  assert.equal(a.receiveState, "accepted");
  assert.equal(a.processingState, "failed");
  assert.equal(a.recordCountComparison, "mismatch");
  assert.equal(a.lastConfirmedBoundary, "stream_ended");
  assert.equal(j.finish().state, "failed");
});

test("parse failure is distinct from transfer failure and raw errors are not persisted", async () => {
  const j = journal(), r = await j.receive("page", reader("{"));
  await assert.rejects(j.process(r.attemptId, () => { throw Error("secret source payload"); }));
  const s = j.finish();
  assert.equal(s.resources[0].attempts[0].receiveState, "accepted");
  assert.equal(s.resources[0].attempts[0].processingObservation.code, "PROCESSING_FAILED");
  assert.equal(JSON.stringify(s).includes("secret"), false);
  await assert.rejects(j.receive("page", reader("again")), /OPERATION_FINISHED/);
});

test("manifest, labels and observed error contracts reject invalid or authority-bearing input", () => {
  for (const resources of [
    [{ id: "a" }, { id: "a" }], [{ id: "https://user:password@host/" }],
    [{ id: "a", expected: { reference: "m", byteLength: -1 } }],
    [{ id: "a", expected: { reference: "m", sha256: "invalid" } }],
    [{ id: "a", expected: { reference: "m", recordCount: 1.5 } }],
    [{ id: "a", expected: { reference: "m", complete: true } }],
  ]) assert.throws(() => journal(resources));
  assert.throws(() => createTransferJournal({ sourceKind: "local_file", scope: "x", resources: [{ id: "a" }], sourceIdentityVerified: true }));
  assert.throws(() => new TransferReadError("HTTP_STATUS", 99));
  assert.throws(() => new TransferReadError("invented"));
});

test("planned resources, busy resources and restricted evaluation cannot become a completed operation", async () => {
  const j = journal([{ id: "page" }, { id: "never-started" }]);
  const receipt = await j.receive("page", reader("{}"));
  let release;
  const processing = j.process(receipt.attemptId, () => new Promise(resolve => { release = resolve; }));
  await assert.rejects(j.receive("page", reader("{}")), /RESOURCE_BUSY/);
  release({ value: {} }); await processing;
  await j.step("validation", () => ({ state: "restricted", value: null, code: "CONTRACT_REJECTED" }));
  const s = j.finish();
  assert.equal(s.state, "restricted");
  assert.equal(s.resources[1].state, "not_started");
  assert.equal(s.stages[0].state, "restricted");
});

test("declared historical gap and HTTP 503 never acquire current execution timings", () => {
  const review = {
    sourceHashes: { headers: hash("h"), items: hash("i") },
    sourceSnapshot: { headers: { d: { results: [], __count: "0" } },
      items: { d: { results: Array.from({ length: 31 }, () => ({})), __count: "36", __next: "not-used-as-a-network-request" } },
      retrieval: { requests: [{ id: "I2", collection: "Items", httpStatus: 503, startedAt: "caller-claim", durationMs: 1 }] } },
    coverage: { headers: { state: "complete" }, items: { state: "ordered_prefix" } },
  };
  const s = describeDeclaredRetrieval(review, [{ role: "items", collection: "Items" }]);
  assert.equal(s.collections[0].reportedGap, 5);
  assert.equal(s.collections[0].attempts[0].httpStatus, 503);
  assert.equal(s.collections[0].attempts[0].startedAt, null);
  assert.equal(s.collections[0].attempts[0].durationMs, null);
  assert.equal(s.basis, "supplied_capture_log_not_live_observation");
  assert.equal(s.dataLossProven, false);
  review.sourceSnapshot.items.d.__count = "1";
  assert.equal(describeDeclaredRetrieval(review, [{ role: "items", collection: "Items" }]).collections[0].reportedGap, null);
});

function withFiles(fn) {
  const dir = mkdtempSync(join(tmpdir(), "petraplan-transfer-"));
  try { return fn(dir); } finally { rmSync(dir, { recursive: true, force: true }); }
}
const cli = fileURLToPath(new URL("../../../scripts/profiled-order-review.mjs", import.meta.url));
function inputs(dir) {
  const base = "https://synthetic.invalid/sap/opu/odata/sap/" + profile.service + "/";
  const heads = { d: { __count: "1", results: [{ SalesOrder: "0000000001", TotalNetAmount: "10.00", TransactionCurrency: "EUR" }] } };
  const items = { d: { __count: "1", results: [{
    SalesOrder: "0000000001", SalesOrderItem: "000010", RequestedQuantity: "1.000", RequestedQuantityUnit: "PC",
    NetPriceAmount: "10.00", NetPriceQuantity: "1", NetPriceQuantityUnit: "PC", NetAmount: "10.00", TransactionCurrency: "EUR",
  }] } };
  const scope = { service: profile.service, assumptions: profile.coverage.assumptions, requests: [
    { id: "H", collection: profile.headers.collection, url: base + profile.headers.collection, httpStatus: 200, recordsReturned: 1, "d.__count": "1", "d.__next": null, storedIn: "heads.json" },
    { id: "I", collection: profile.items.collection, url: base + profile.items.collection, httpStatus: 200, recordsReturned: 1, "d.__count": "1", "d.__next": null, storedIn: "items.json" },
  ] };
  const values = [heads, items, scope], paths = ["headers", "items", "scope"].map(n => join(dir, n + ".json"));
  const raw = values.map(v => JSON.stringify(v, null, 2) + "\n");
  paths.forEach((p, i) => writeFileSync(p, raw[i]));
  return { paths, raw, values, args: ["--headers", paths[0], "--items", paths[1], "--scope", paths[2]] };
}
const runCli = args => spawnSync(process.execPath, [cli, ...args], { encoding: "utf8" });

test("CLI records actual filesystem inputs, rule evaluation and separate write receipt", () => withFiles(dir => {
  const f = inputs(dir), output = join(dir, "review.json");
  const run = runCli([...f.args, "--output", output]);
  assert.equal(run.status, 0, run.stderr);
  const report = JSON.parse(readFileSync(output, "utf8"));
  const evidence = JSON.parse(readFileSync(output + ".transfer.json", "utf8"));
  assert.equal(report.validation.summary.errors, 0);
  assert.equal(report.executionTrace.sourceKind, "local_file");
  assert.equal(report.executionTrace.state, "completed");
  assert.deepEqual(evidence.executionTrace, report.executionTrace);
  assert.equal(evidence.executionTraceSha256, hash(JSON.stringify(report.executionTrace)));
  assert.equal(report.executionTraceSha256, evidence.executionTraceSha256);
  assert.equal(evidence.reportPersistence.sha256, hash(readFileSync(output)));
  assert.equal(evidence.reportPersistence.durableStorageProven, false);
  report.executionTrace.resources.forEach((r, i) => {
    assert.equal(r.attempts[0].observedSha256, hash(f.raw[i]));
    assert.equal(r.attempts[0].bytesRetained, Buffer.byteLength(f.raw[i]));
    assert.equal(readFileSync(f.paths[i], "utf8"), f.raw[i]);
  });
  assert.ok(report.executionTrace.stages.some(s => s.name === "order_validation" && s.state === "completed"));
  assert.equal(report.declaredUpstream.timing, "not_observed");
  assert.notEqual(runCli([...f.args, "--output", output]).status, 0);
}));

test("missing file leaves a failure trace and does not invent a validation result", () => withFiles(dir => {
  const f = inputs(dir), output = join(dir, "missing-review.json");
  const run = runCli(["--headers", join(dir, "missing.json"), "--items", f.paths[1], "--scope", f.paths[2], "--output", output]);
  assert.equal(run.status, 1);
  assert.equal(existsSync(output), false);
  const evidence = JSON.parse(readFileSync(output + ".transfer.json", "utf8"));
  assert.equal(evidence.executionTrace.state, "failed");
  assert.equal(evidence.executionTrace.resources[0].attempts[0].observation.ioCode, "ENOENT");
  assert.equal(evidence.executionTrace.resources[1].state, "not_started");
  assert.equal(evidence.reportPersistence.state, "not_written");
}));

test("invalid UTF-8 and invalid JSON arrive physically but fail processing with evidence", () => withFiles(dir => {
  const f = inputs(dir);
  for (const [i, data, code] of [[0, Buffer.from([0xff]), "INVALID_UTF8"], [1, encode("{"), "INVALID_JSON"]]) {
    writeFileSync(f.paths[0], data);
    const output = join(dir, "invalid-" + i + ".json"), run = runCli([...f.args, "--output", output]);
    assert.equal(run.status, 1, run.stderr);
    assert.equal(existsSync(output), false);
    const a = JSON.parse(readFileSync(output + ".transfer.json", "utf8")).executionTrace.resources[0].attempts[0];
    assert.equal(a.receiveState, "accepted");
    assert.equal(a.processingState, "failed");
    assert.equal(a.processingObservation.code, code);
  }
}));

test("archive expected-hash failure produces an integrity trace without reconstructing inputs", () => withFiles(dir => {
  const input = join(dir, "archive.json"), output = join(dir, "review.json");
  writeFileSync(input, "{}");
  const run = runCli(["--report", input, "--expected-report-sha", "0".repeat(64), "--output", output]);
  assert.equal(run.status, 1);
  const evidence = JSON.parse(readFileSync(output + ".transfer.json", "utf8"));
  assert.equal(evidence.executionTrace.resources[0].attempts[0].receiveState, "integrity_mismatch");
  assert.equal(evidence.executionTrace.resources[0].attempts[0].processingState, "not_started");
  assert.equal(existsSync(output), false);
}));

test("trace and report collisions cannot overwrite source files or existing output", () => withFiles(dir => {
  const f = inputs(dir), output = join(dir, "review.json"), trace = join(dir, "trace.json");
  writeFileSync(output, "KEEP_REPORT");
  const run = runCli([...f.args, "--output", output, "--trace-output", trace]);
  assert.equal(run.status, 1);
  assert.equal(readFileSync(output, "utf8"), "KEEP_REPORT");
  assert.equal(JSON.parse(readFileSync(trace, "utf8")).reportPersistence.state, "write_failed");
  assert.equal(runCli([...f.args, "--output", join(dir, "new.json"), "--trace-output", f.paths[0]]).status, 1);
  assert.equal(readFileSync(f.paths[0], "utf8"), f.raw[0]);
  assert.equal(runCli([...f.args, "--output", output, "--trace-output", trace]).status, 1);
}));

test("TypeScript consumers see receipt distinctions and immutable no-authority evidence", () => withFiles(dir => {
  const file = join(dir, "consumer.mts");
  const modulePath = fileURLToPath(new URL("../../../shared/order-validation/transfer-journal.mjs", import.meta.url));
  writeFileSync(file, 'import { createTransferJournal } from ' + JSON.stringify(modulePath) + ';\n'
    + 'const journal = createTransferJournal({sourceKind:"local_file",scope:"test",resources:[{id:"page"}]});\n'
    + 'const receipt = await journal.receive("page", async function*(){yield new Uint8Array([1]);});\n'
    + 'const value: number = await journal.process(receipt.attemptId, bytes => ({value:bytes.length,recordsObserved:1}));\n'
    + 'const snapshot = journal.finish(); const authority: "none" = snapshot.releaseAuthority;\n'
    + 'const identity: false = snapshot.sourceIdentityVerified;\n'
    + '// @ts-expect-error snapshot is immutable\nsnapshot.state = "completed";\n');
  const compiler = fileURLToPath(new URL("../node_modules/typescript/bin/tsc", import.meta.url));
  const run = spawnSync(process.execPath, [compiler, file, "--noEmit", "--strict", "--skipLibCheck", "--target", "ES2022", "--module", "NodeNext", "--moduleResolution", "NodeNext"], { encoding: "utf8" });
  assert.equal(run.status, 0, run.stdout + run.stderr);
}));
