import { createReadStream } from "node:fs";
import { readFile, writeFile, open } from "node:fs/promises";
import { resolve } from "node:path";
import { createHash } from "node:crypto";
import { performance } from "node:perf_hooks";
import { createOrderValidator, parseReviewJson } from "../shared/order-validation/engine.mjs";
import { syntheticOrderProfileV2 } from "../shared/order-validation/profiles.mjs";
import { createTransferJournal, describeDeclaredRetrieval, TransferProcessingError } from "../shared/order-validation/transfer-journal.mjs";
import { createTransferCheckpointLog } from "../shared/order-validation/transfer-checkpoints.mjs";

const sha = b => createHash("sha256").update(b).digest("hex");
const safeCode = error => error instanceof TransferProcessingError ? error.code
  : ["EEXIST", "ENOENT", "EACCES", "EPERM", "EIO"].includes(error?.code) ? error.code : "OPERATION_FAILED";
async function main() {
  const allowed = new Set(["--report", "--expected-report-sha", "--headers", "--items", "--scope", "--output", "--trace-output", "--checkpoint-output"]);
  const args = new Map();
  for (let i = 2; i < process.argv.length; i += 2) {
    const key = process.argv[i], value = process.argv[i + 1];
    if (!allowed.has(key) || !value || args.has(key)) throw Error("Invalid or duplicate arguments.");
    args.set(key, value);
  }
  if (!args.has("--output")) throw Error("An --output path is required; existing files will not be overwritten.");
  const archived = args.has("--report");
  if (archived && ["--headers", "--items", "--scope"].some(k => args.has(k))) throw Error("Choose --report or three original input files.");
  if (!archived && (!["--headers", "--items", "--scope"].every(k => args.has(k)) || args.has("--expected-report-sha"))) throw Error("Supply --headers, --items and --scope, or --report.");
  if (args.has("--expected-report-sha") && !/^[a-f0-9]{64}$/.test(args.get("--expected-report-sha"))) throw Error("Invalid expected report SHA-256.");
  const inputSpecs = archived ? [{ id: "archive", path: args.get("--report"),
    ...(args.has("--expected-report-sha") ? { expected: { sha256: args.get("--expected-report-sha"), reference: "cli.expected-report-sha" } } : {}) }]
    : ["headers", "items", "scope"].map(id => ({ id: id === "scope" ? "retrieval" : id, path: args.get("--" + id) }));
  const output = resolve(args.get("--output"));
  const traceOutput = resolve(args.get("--trace-output") ?? output + ".transfer.json");
  const checkpointOutput = resolve(args.get("--checkpoint-output") ?? output + ".checkpoints.ndjson");
  if (new Set([output, traceOutput, checkpointOutput]).size !== 3
    || inputSpecs.some(s => [output, traceOutput, checkpointOutput].includes(resolve(s.path)))) throw Error("Outputs must not replace inputs or each other.");

  const journal = createTransferJournal({
    sourceKind: "local_file", scope: "local_source_files_to_order_validation",
    resources: inputSpecs.map(({ id, expected }) => ({ id, ...(expected ? { expected } : {}) })),
  });
  // Reserve before reading so failures can also leave a separate trace. Never overwrite.
  const traceHandle = await open(traceOutput, "wx", 0o600);
  let checkpoints, trace, report, outputSummary, reportPersistence = { state: "not_written", rootCause: "unknown" };
  const persistedReport = () => ({ state: reportPersistence.state,
    ...(reportPersistence.state === "written" ? { sha256: reportPersistence.sha256 } : {}) });
  const checkpoint = boundary => checkpoints.append(boundary, trace ?? journal.snapshot(), persistedReport());
  const step = async (name, task) => {
    try {
      return await journal.step(name, async () => {
        await checkpoint(name + ":started");
        return task();
      });
    } finally { await checkpoint(name + ":finished"); }
  };
  try {
    checkpoints = await createTransferCheckpointLog(checkpointOutput, journal.snapshot());
    try {
      const loaded = {};
      for (const spec of inputSpecs) {
        const receipt = await journal.receive(spec.id, async signal => {
          await checkpoint("receive_started");
          return (async function* () {
            for await (const chunk of createReadStream(spec.path, { signal })) {
              yield chunk;
              // The receiver has counted the yielded chunk before requesting the next one.
              await checkpoint("receive_progress");
            }
          })();
        });
        await checkpoint("receive_finished");
        if (receipt.state !== "accepted") throw Error("INPUT_RECEIPT_REJECTED");
        loaded[spec.id] = await journal.process(receipt.attemptId, async bytes => {
          await checkpoint("processing_started");
          let raw, value;
          try { raw = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes); }
          catch { throw new TransferProcessingError("INVALID_UTF8"); }
          try { value = parseReviewJson(raw); }
          catch { throw new TransferProcessingError("INVALID_JSON"); }
          return { value: { raw, value, sha256: sha(bytes) },
            ...(Array.isArray(value?.d?.results) ? { recordsObserved: value.d.results.length } : {}) };
        });
        await checkpoint("processing_finished");
      }
      let headersJson, itemsJson, retrievalJson, archiveBasis = null;
      if (archived) {
        const archive = loaded.archive.value;
        [headersJson, itemsJson, retrievalJson] = await step("archive_reconstruction", () => {
          const reconstructed = [
            JSON.stringify(archive.result?.sourceSnapshot?.headers?.payload, null, 2) + "\n",
            JSON.stringify(archive.result?.sourceSnapshot?.items?.payload, null, 2) + "\n",
            JSON.stringify(archive.retrievalScopeProvidedToRunnerButNotConsumedByAdapter, null, 2) + "\n",
          ];
          ["SalesOrder", "SalesOrderItem", "retrieval_scope"].forEach((key, i) => {
            if (archive.inputHashes?.[key] !== sha(reconstructed[i])) throw new TransferProcessingError("SOURCE_HASH_MISMATCH");
          });
          return { state: "completed", value: reconstructed };
        });
        archiveBasis = { fileSha256: loaded.archive.sha256, expectedHashChecked: args.has("--expected-report-sha"),
          originalInputHashesMatched: true, sourceAuthenticityProven: false };
      } else {
        headersJson = loaded.headers.raw; itemsJson = loaded.items.raw; retrievalJson = loaded.retrieval.raw;
      }
      const validation = await step("order_validation", () => {
        const value = createOrderValidator([syntheticOrderProfileV2]).evaluate({
          profileId: syntheticOrderProfileV2.id, service: syntheticOrderProfileV2.service, headersJson, itemsJson, retrievalJson,
        });
        return { state: value.contractProblems.length ? "restricted" : "completed", value,
          code: value.contractProblems.length ? "CONTRACT_REJECTED" : "VALIDATION_RETURNED" };
      });
      const engineSource = await step("engine_identity", async () => ({
        state: "completed", value: await readFile(new URL("../shared/order-validation/engine.mjs", import.meta.url)),
      }));
      trace = journal.finish();
      await checkpoint("evaluation_finished");
      report = {
        reportType: "profiled-order-review-v1", completedAt: new Date().toISOString(),
        proofScope: "test-only known regression; no blind, live, hosted or release acceptance",
        engineSourceSha256: sha(engineSource), archiveBasis, validation,
        executionTrace: trace, executionTraceSha256: sha(JSON.stringify(trace)),
        checkpointPolicy: "local_synced_checkpoints_no_automatic_resume",
        processingMeaning: "resource processing = strict UTF-8 and JSON parse; order_validation = separate rule evaluation",
        declaredUpstream: validation.sourceSnapshot ? describeDeclaredRetrieval(validation, [
          { role: "headers", collection: syntheticOrderProfileV2.headers.collection },
          { role: "items", collection: syntheticOrderProfileV2.items.collection },
        ]) : null,
      };
      if (validation.contractProblems.length) process.exitCode = 2;
    } catch (error) {
      trace = trace ?? journal.finish("failed");
      process.exitCode = 1;
      console.error(JSON.stringify({ stage: "local_read_or_processing", code: safeCode(error), operationId: trace.operationId, rootCause: "unknown" }));
      await checkpoint("operation_failed");
    }
    if (report) {
      const startedAt = new Date().toISOString(), tick = performance.now();
      const bytes = JSON.stringify(report, null, 2) + "\n";
      await checkpoint("report_write_started");
      try {
        await writeFile(output, bytes, { flag: "wx", mode: 0o600 });
        reportPersistence = { state: "written", startedAt, endedAt: new Date().toISOString(), durationMs: performance.now() - tick,
          sha256: sha(bytes), acknowledgement: "filesystem_write_resolved", durableStorageProven: false };
      } catch (error) {
        process.exitCode = 1;
        reportPersistence = { state: "write_failed", startedAt, endedAt: new Date().toISOString(), durationMs: performance.now() - tick, code: safeCode(error), rootCause: "unknown" };
        console.error(JSON.stringify({ stage: "report_write", code: safeCode(error), operationId: trace.operationId, rootCause: "unknown" }));
      }
      // A checkpoint failure must not rewrite a successful file write as a failed write.
      await checkpoint("report_write_finished");
      if (reportPersistence.state === "written") outputSummary = { output, traceOutput, checkpointOutput,
        operationId: trace.operationId, summary: report.validation.summary ?? null, contractProblems: report.validation.contractProblems };
    }
  } finally {
    try {
      await traceHandle.writeFile(JSON.stringify({
        schema: "profiled-review-transfer-evidence-v1", processingMeaning: "strict_utf8_json_parse_then_separate_order_validation",
        executionTrace: trace ?? journal.finish("failed"),
        executionTraceSha256: sha(JSON.stringify(trace ?? journal.snapshot())), reportPersistence,
        tracePersistenceIndependentlyVerified: false,
      }, null, 2) + "\n");
      if (checkpoints) await checkpoint("operation_closed");
    } finally {
      try { await traceHandle.close(); }
      finally { if (checkpoints) await checkpoints.close(); }
    }
  }
  if (outputSummary && process.exitCode !== 1) console.log(JSON.stringify(outputSummary));
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
