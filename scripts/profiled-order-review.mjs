import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { createHash } from "node:crypto";
import { createOrderValidator, parseReviewJson } from "../shared/order-validation/engine.mjs";
import { syntheticOrderProfileV2 } from "../shared/order-validation/profiles.mjs";

const sha = b => createHash("sha256").update(b).digest("hex");
const decode = b => new TextDecoder("utf-8", { fatal: true }).decode(b);
async function main() {
  const allowed = new Set(["--report", "--expected-report-sha", "--headers", "--items", "--scope", "--output"]);
  const args = new Map();
  for (let i = 2; i < process.argv.length; i += 2) {
    const key = process.argv[i], value = process.argv[i + 1];
    if (!allowed.has(key) || !value || args.has(key)) throw Error("Invalid or duplicate arguments.");
    args.set(key, value);
  }
  if (!args.has("--output")) throw Error("An --output path is required; existing files will not be overwritten.");
  let headersJson, itemsJson, retrievalJson, archiveBasis = null;
  const inputPaths = [];
  if (args.has("--report")) {
    if (["--headers", "--items", "--scope"].some(k => args.has(k))) throw Error("Choose --report or three original input files.");
    const bytes = await readFile(args.get("--report"));
    const hash = sha(bytes);
    if (args.has("--expected-report-sha") && hash !== args.get("--expected-report-sha")) throw Error("Archived report hash mismatch.");
    const archive = parseReviewJson(decode(bytes));
    headersJson = JSON.stringify(archive.result?.sourceSnapshot?.headers?.payload, null, 2) + "\n";
    itemsJson = JSON.stringify(archive.result?.sourceSnapshot?.items?.payload, null, 2) + "\n";
    retrievalJson = JSON.stringify(archive.retrievalScopeProvidedToRunnerButNotConsumedByAdapter, null, 2) + "\n";
    for (const [key, value] of [["SalesOrder", headersJson], ["SalesOrderItem", itemsJson], ["retrieval_scope", retrievalJson]]) {
      if (archive.inputHashes?.[key] !== sha(value)) throw Error("Original bytes cannot be reconstructed from this archive: " + key + ". Supply the original input files.");
    }
    archiveBasis = { fileSha256: hash, expectedHashChecked: args.has("--expected-report-sha"),
      originalInputHashesMatched: true, sourceAuthenticityProven: false };
    inputPaths.push(resolve(args.get("--report")));
  } else {
    if (!["--headers", "--items", "--scope"].every(k => args.has(k)) || args.has("--expected-report-sha")) throw Error("Supply --headers, --items and --scope, or --report.");
    const paths = ["--headers", "--items", "--scope"].map(k => args.get(k));
    [headersJson, itemsJson, retrievalJson] = await Promise.all(paths.map(async p => decode(await readFile(p))));
    inputPaths.push(...paths.map(p => resolve(p)));
  }
  const output = resolve(args.get("--output"));
  if (inputPaths.includes(output)) throw Error("Output must not replace an input.");
  const validation = createOrderValidator([syntheticOrderProfileV2]).evaluate({
    profileId: syntheticOrderProfileV2.id, service: syntheticOrderProfileV2.service,
    headersJson, itemsJson, retrievalJson,
  });
  const engineSource = await readFile(new URL("../shared/order-validation/engine.mjs", import.meta.url));
  const report = {
    reportType: "profiled-order-review-v1", completedAt: new Date().toISOString(),
    proofScope: "test-only known regression; no blind, live, hosted or release acceptance",
    engineSourceSha256: sha(engineSource), archiveBasis, validation,
  };
  await writeFile(output, JSON.stringify(report, null, 2) + "\n", { flag: "wx" });
  console.log(JSON.stringify({ output, summary: validation.summary ?? null, contractProblems: validation.contractProblems }));
  if (validation.contractProblems.length) process.exitCode = 2;
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
