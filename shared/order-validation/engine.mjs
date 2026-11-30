import { createHash } from "node:crypto";

const roles = ["headers", "items"];
const ops = new Set(["unique", "reference", "minimum", "price", "sum", "currency", "negative"]);
const formats = new Set(["string", "digits", "currency", "decimal", "positive_integer", "odata_date"]);
const own = (o, k) => o !== null && typeof o === "object" && Object.hasOwn(o, k);
const object = o => o !== null && typeof o === "object" && !Array.isArray(o);
const text = s => typeof s === "string" && s.length > 0;
const sha = s => createHash("sha256").update(s, "utf8").digest("hex");
const pointer = s => s.replaceAll("~", "~0").replaceAll("/", "~1");
const clone = o => JSON.parse(JSON.stringify(o));
const freeze = value => {
  const stack = [value];
  while (stack.length) {
    const current = stack.pop();
    if (current && typeof current === "object" && !Object.isFrozen(current)) {
      Object.freeze(current);
      stack.push(...Object.values(current));
    }
  }
  return value;
};
const canonical = value => Array.isArray(value) ? "[" + value.map(canonical).join(",") + "]"
  : object(value) ? "{" + Object.keys(value).sort().map(k => JSON.stringify(k) + ":" + canonical(value[k])).join(",") + "}"
    : JSON.stringify(value);
const compare = (a, b) => {
  for (let i = 0; i < a.length; i++) {
    if (a[i] < b[i]) return -1;
    if (a[i] > b[i]) return 1;
  }
  return 0;
};

/** JSON.parse alone would silently overwrite duplicate object member names. */
function parseJson(raw) {
  if (typeof raw !== "string" || Buffer.byteLength(raw, "utf8") > 2 * 1024 * 1024) throw Error("INPUT_SIZE_OR_TYPE");
  const value = JSON.parse(raw);
  const stack = [];
  for (let i = 0; i < raw.length; i++) {
    const c = raw[i];
    if (c === "{") stack.push({ keys: new Set(), expectingKey: true });
    else if (c === "[") stack.push(null);
    else if (c === "}" || c === "]") stack.pop();
    else if (c === ",") { if (stack.at(-1)) stack.at(-1).expectingKey = true; }
    else if (c === '"') {
      const start = i++;
      while (i < raw.length) {
        if (raw[i] === "\\") { i += 2; continue; }
        if (raw[i] === '"') break;
        i++;
      }
      const current = stack.at(-1);
      if (current?.expectingKey) {
        const key = JSON.parse(raw.slice(start, i + 1));
        if (current.keys.has(key)) throw Error("DUPLICATE_JSON_MEMBER");
        current.keys.add(key);
        current.expectingKey = false;
      }
    }
  }
  return freeze(value);
}

const onlyKeys = (o, keys) => Object.keys(o).every(k => keys.includes(k));

function validateProfile(profile) {
  if (!object(profile) || !onlyKeys(profile, ["id", "version", "purpose", "service", "evidenceReferences", "requiredRuleId", "formatRuleId", "headers", "items", "relationPairs", "coverage", "rules"]) || !text(profile.id) || !text(profile.version) || !text(profile.service)
    || profile.purpose !== "test-only" || !Array.isArray(profile.evidenceReferences)
    || !profile.evidenceReferences.length || !profile.evidenceReferences.every(text)
    || !text(profile.requiredRuleId) || !text(profile.formatRuleId)
    || !Array.isArray(profile.rules) || !profile.rules.length || profile.rules.length > 100) throw Error("INVALID_PROFILE");
  for (const role of roles) {
    const s = profile[role];
    if (!object(s) || !onlyKeys(s, ["collection", "keys", "fields"]) || !text(s.collection) || !/^[A-Za-z_][A-Za-z0-9_]{0,63}$/.test(s.collection) || !object(s.fields) || Object.keys(s.fields).length > 200 || !Array.isArray(s.keys) || !s.keys.length
      || s.keys.length > 8 || new Set(s.keys).size !== s.keys.length || !s.keys.every(k => text(k) && own(s.fields, k) && s.fields[k].required === true)) throw Error("INVALID_PROFILE_FIELDS");
    for (const [name, f] of Object.entries(s.fields)) {
      if (!text(name) || !object(f) || !formats.has(f.kind)
        || !onlyKeys(f, ["kind", "required", ...(f.kind === "digits" ? ["length"] : f.kind === "string" ? ["maxLength"] : f.kind === "decimal" ? ["minScale", "maxScale", "signed"] : [])]) || typeof f.required !== "boolean"
        || (f.kind === "digits" && (!Number.isInteger(f.length) || f.length < 1 || f.length > 128))
        || (f.maxLength !== undefined && (!Number.isInteger(f.maxLength) || f.maxLength < 0 || f.maxLength > 4096))
        || (f.kind === "decimal" && (!Number.isInteger(f.minScale) || !Number.isInteger(f.maxScale)
          || f.minScale < 0 || f.maxScale < f.minScale || f.maxScale > 18 || typeof f.signed !== "boolean"))) throw Error("UNSUPPORTED_FIELD_FORMAT");
    }
  }
  const pairs = profile.relationPairs;
  if (!Array.isArray(pairs) || pairs.length !== profile.headers.keys.length
    || !pairs.every((p, i) => Array.isArray(p) && p.length === 2 && p[0] === profile.headers.keys[i]
      && own(profile.items.fields, p[1]) && profile.items.fields[p[1]].required === true)) throw Error("INVALID_RELATION");
  const ids = new Set();
  const fields = (role, names) => names.every(name => text(name) && own(profile[role].fields, name));
  for (const r of profile.rules) {
    if (!object(r) || !text(r.id) || ids.has(r.id) || !text(r.ruleId) || !ops.has(r.op)) throw Error("UNSUPPORTED_RULE");
    ids.add(r.id);
    const parameters = {
      unique: ["collection", "errorCode"], reference: ["errorCode", "unknownCode"],
      minimum: ["min", "policy", "errorCode", "unknownCode"],
      price: ["quantity", "price", "priceQuantity", "amount", "unit", "priceUnit", "errorCode", "unitCode", "roundingCode"],
      sum: ["headerAmount", "itemAmount", "headerCurrency", "itemCurrency", "errorCode", "keyCode", "currencyCode", "incompleteCode"],
      currency: ["headerCurrency", "itemCurrency", "errorCode"], negative: ["fields", "unknownCode"],
    };
    if (!onlyKeys(r, ["id", "ruleId", "op", ...parameters[r.op]])) throw Error("UNSUPPORTED_RULE_PARAMETER");
    if (r.op === "unique" && (!roles.includes(r.collection) || !text(r.errorCode))) throw Error("INVALID_UNIQUE_RULE");
    if (r.op === "reference" && (!text(r.errorCode) || !text(r.unknownCode))) throw Error("INVALID_REFERENCE_RULE");
    if (r.op === "minimum" && (!Number.isInteger(r.min) || r.min < 1 || r.min > 100
      || !["complete_scope_only", "witness_suffices"].includes(r.policy) || !text(r.errorCode) || !text(r.unknownCode))) throw Error("INVALID_MINIMUM_RULE");
    if (r.op === "price" && (!fields("items", [r.quantity, r.price, r.priceQuantity, r.amount, r.unit, r.priceUnit])
      || !["decimal"].includes(profile.items.fields[r.quantity].kind)
      || profile.items.fields[r.price].kind !== "decimal" || profile.items.fields[r.amount].kind !== "decimal"
      || profile.items.fields[r.priceQuantity].kind !== "positive_integer"
      || !text(r.errorCode) || !text(r.unitCode) || !text(r.roundingCode))) throw Error("INVALID_PRICE_RULE");
    if (["sum", "currency"].includes(r.op) && (!fields("headers", [r.headerCurrency])
      || !fields("items", [r.itemCurrency]) || !text(r.errorCode))) throw Error("INVALID_CURRENCY_FIELDS");
    if (r.op === "sum" && (!fields("headers", [r.headerAmount]) || !fields("items", [r.itemAmount])
      || profile.headers.fields[r.headerAmount].kind !== "decimal" || profile.items.fields[r.itemAmount].kind !== "decimal"
      || !text(r.keyCode) || !text(r.currencyCode) || !text(r.incompleteCode))) throw Error("INVALID_SUM_RULE");
    if (r.op === "negative" && (!Array.isArray(r.fields) || !r.fields.length
      || !fields("items", r.fields) || !r.fields.every(f => profile.items.fields[f].kind === "decimal")
      || !text(r.unknownCode))) throw Error("INVALID_NEGATIVE_RULE");
  }
  if (!object(profile.coverage) || !onlyKeys(profile.coverage, ["comparator", "assumptions"]) || !Array.isArray(profile.coverage.assumptions)
    || !profile.coverage.assumptions.length || !profile.coverage.assumptions.every(text)
    || profile.coverage.comparator !== "ascii_lexical"
    || !profile.relationPairs.every((p, i) => profile.items.keys[i] === p[1])) throw Error("INVALID_COVERAGE_POLICY");
}

function wellFormed(value, f) {
  if (typeof value !== "string") return false;
  if (f.kind === "string") return f.maxLength === undefined || value.length <= f.maxLength;
  if (f.kind === "digits") return new RegExp("^\\d{" + f.length + "}$").test(value);
  if (f.kind === "currency") return /^[A-Z]{3}$/.test(value);
  if (f.kind === "odata_date") return /^\/Date\(-?\d{1,20}\)\/$/.test(value);
  if (value.length > 96) return false;
  if (f.kind === "positive_integer") return /^\d+$/.test(value) && BigInt(value) > 0n;
  const m = /^(-?)(\d+)(?:\.(\d+))?$/.exec(value);
  return !!m && (f.signed || m[1] !== "-") && (m[3]?.length ?? 0) >= f.minScale
    && (m[3]?.length ?? 0) <= f.maxScale && m[2].length <= 64;
}
function fraction(value) {
  const negative = value.startsWith("-");
  const [a, b = ""] = (negative ? value.slice(1) : value).split(".");
  return { n: BigInt(a + b) * (negative ? -1n : 1n), d: 10n ** BigInt(b.length) };
}
function fixed(n, d, scale) {
  const factor = 10n ** BigInt(scale);
  if ((n * factor) % d !== 0n) return null;
  const v = n * factor / d;
  const a = (v < 0n ? -v : v).toString().padStart(scale + 1, "0");
  return (v < 0n ? "-" : "") + (scale ? a.slice(0, -scale) + "." + a.slice(-scale) : a);
}

/**
 * Pinned registry is supplied by application code, never installed from a payload.
 * This first version accepts test-only profiles and has no release/write authority.
 */
export function createOrderValidator(profileRegistry) {
  if (!Array.isArray(profileRegistry) || profileRegistry.length > 50) throw Error("INVALID_REGISTRY");
  const registry = new Map();
  for (const input of profileRegistry) {
    const p = clone(input);
    validateProfile(p);
    if (registry.has(p.id)) throw Error("DUPLICATE_PROFILE_ID");
    registry.set(p.id, { profile: freeze(p), hash: sha(canonical(p)) });
  }
  return freeze({
    evaluate(request) {
      const response = {
        engineVersion: "profiled-order-review-v1", profile: null, sourceHashes: {},
        contractProblems: [], assessments: [], findings: [], coverage: null,
        sourceSnapshot: null, canonicalRecord: null, sourceIdentityVerified: false,
        releaseAuthority: "none", writePolicy: "forbidden",
      };
      const stop = code => { response.contractProblems.push({ code }); return freeze(response); };
      if (!object(request) || own(request, "profile") || own(request, "rules") || own(request, "registry")) return stop("INLINE_PROFILE_FORBIDDEN");
      const entry = registry.get(request.profileId);
      if (!entry) return stop("PROFILE_UNAVAILABLE");
      const p = entry.profile;
      response.profile = { id: p.id, version: p.version, sha256: entry.hash, purpose: p.purpose, evidenceReferences: p.evidenceReferences, binding: "pinned_application_registry" };
      if (request.service !== p.service) return stop("SOURCE_PROFILE_MISMATCH");
      let h, it, scope;
      try {
        h = parseJson(request.headersJson); it = parseJson(request.itemsJson);
        scope = request.retrievalJson === undefined ? null : parseJson(request.retrievalJson);
      } catch (e) { return stop(e.message === "DUPLICATE_JSON_MEMBER" ? e.message : "INVALID_JSON_INPUT"); }
      for (const [name, raw] of [["headers", request.headersJson], ["items", request.itemsJson], ["retrieval", request.retrievalJson]]) {
        if (raw !== undefined) response.sourceHashes[name] = sha(raw);
      }
      response.sourceSnapshot = { headers: h, items: it, retrieval: scope };
      if (!object(h?.d) || !Array.isArray(h.d.results) || !object(it?.d) || !Array.isArray(it.d.results)
        || h.d.results.length > 10000 || it.d.results.length > 10000) return stop("INVALID_COLLECTIONS");
      const rows = { headers: h.d.results, items: it.d.results };
      if (roles.some(role => rows[role].some(row => !object(row)))) return stop("INVALID_ROW");
      const bad = new Set();
      const stamp = (role, i, field) => JSON.stringify([role, i, field]);
      const path = (role, i, field) => p[role].collection + ":/d/results/" + i + (field === undefined ? "" : "/" + pointer(field));
      const valid = (role, i, fields) => fields.every(f => !bad.has(stamp(role, i, f)) && own(rows[role][i], f)
        && rows[role][i][f] !== null && rows[role][i][f] !== "");
      const emit = (r, outcome, code, locations, related = [], observed = {}) => {
        const a = { ruleId: r.ruleId, ruleInstance: r.id, outcome, code, locations, related, observed,
          basis: { profileId: p.id, profileVersion: p.version, profileSha256: entry.hash, sourceHashes: response.sourceHashes, sourceIdentityVerified: false } };
        response.assessments.push(a);
        if (outcome === "error" || outcome === "undecidable") response.findings.push(a);
      };
      for (const role of roles) rows[role].forEach((row, i) => {
        for (const [field, f] of Object.entries(p[role].fields)) {
          const location = [path(role, i, field)];
          const missing = !own(row, field) || row[field] === null || row[field] === "";
          if (f.required && missing) {
            bad.add(stamp(role, i, field));
            emit({ id: "required:" + role + ":" + field, ruleId: p.requiredRuleId }, "error", "MISSING_FIELD", location);
          } else if (own(row, field) && !wellFormed(row[field], f)) {
            bad.add(stamp(role, i, field));
            emit({ id: "format:" + role + ":" + field, ruleId: p.formatRuleId }, "error", "FORMAT_ERROR", location, [], { value: row[field] });
          }
        }
      });
      const tuple = (role, i, fields) => valid(role, i, fields) && fields.every(f => typeof rows[role][i][f] === "string")
        ? fields.map(f => rows[role][i][f]) : null;
      const group = (role, fields) => {
        const out = new Map();
        rows[role].forEach((row, i) => { const t = tuple(role, i, fields); if (t) { const k = JSON.stringify(t); out.set(k, [...(out.get(k) ?? []), i]); } });
        return out;
      };
      const heads = group("headers", p.headers.keys);
      const itemKeys = group("items", p.items.keys);
      const children = group("items", p.relationPairs.map(pair => pair[1]));

      function coverage(role, payload) {
        const unknown = reason => ({ state: "unknown", reason, conditionalOnDeclaredCapture: true, independentlyVerified: false });
        if (!object(scope) || scope.service !== p.service || !Array.isArray(scope.assumptions)
          || !p.coverage.assumptions.every(s => scope.assumptions.includes(s)) || !Array.isArray(scope.requests)) return unknown("CAPTURE_ASSUMPTIONS_UNAVAILABLE");
        const requests = scope.requests.filter(r => object(r) && r.collection === p[role].collection);
        if (scope.assemblies !== undefined) {
          // Every aggregate is bound to original page bytes and actual capture entries.
          const assembly = scope.assemblies?.[role];
          if (!Array.isArray(assembly) || !assembly.length || assembly.length > 20
            || own(payload.d, "__next") || typeof payload.d.__count !== "string" || !/^\d{1,12}$/.test(payload.d.__count))
            return unknown("INVALID_PAGE_ASSEMBLY");
          const allRows = [], seenUrls = new Set(), requestIds = [];
          let previousNext = null;
          for (let index = 0; index < assembly.length; index++) {
            const part = assembly[index];
            if (!object(part) || !text(part.requestId) || !text(part.payloadJson)) return unknown("INVALID_PAGE_ASSEMBLY");
            const matches = requests.filter(r => r.id === part.requestId);
            if (matches.length !== 1 || requestIds.includes(part.requestId)) return unknown("ASSEMBLY_REQUEST_MISMATCH");
            const request = matches[0];
            let page, url;
            try { page = parseJson(part.payloadJson); url = new URL(request.url); } catch { return unknown("INVALID_ASSEMBLY_PAGE"); }
            if (!object(page?.d) || !Array.isArray(page.d.results) || page.d.results.some(row => !object(row))
              || request.httpStatus !== 200 || !text(request.storedIn) || request.bodySha256 !== sha(part.payloadJson)
              || request.recordsReturned !== page.d.results.length || request["d.__count"] !== page.d.__count
              || page.d.__count !== payload.d.__count || request["d.__next"] !== (page.d.__next ?? null))
              return unknown("ASSEMBLY_PAGE_NOT_BOUND");
            if (url.protocol !== "https:" || url.username || url.password || url.hash
              || url.searchParams.has("$filter") || url.searchParams.has("$select")
              || !url.pathname.includes("/" + p.service + "/") || !url.pathname.endsWith("/" + p[role].collection)
              || seenUrls.has(url.href) || (index > 0 && request.url !== previousNext))
              return unknown("ASSEMBLY_CHAIN_NOT_BOUND");
            if (index === 0 && (url.searchParams.has("$skiptoken") || url.searchParams.has("$skip")))
              return unknown("ASSEMBLY_INITIAL_PAGE_NOT_BOUND");
            if (index > 0 && (url.origin !== new URL(requests.find(r => r.id === requestIds[0]).url).origin
              || url.pathname !== new URL(requests.find(r => r.id === requestIds[0]).url).pathname))
              return unknown("ASSEMBLY_ORIGIN_MISMATCH");
            seenUrls.add(url.href); requestIds.push(part.requestId);
            if (index < assembly.length - 1 && (!text(page.d.__next) || !page.d.results.length))
              return unknown("ASSEMBLY_CONTINUATION_MISSING");
            if (index === assembly.length - 1 && own(page.d, "__next")) return unknown("ASSEMBLY_NOT_FINISHED");
            previousNext = page.d.__next ?? null;
            allRows.push(...page.d.results);
          }
          if (requests.length !== requestIds.length || BigInt(payload.d.__count) !== BigInt(allRows.length)
            || canonical(allRows) !== canonical(rows[role])) return unknown("ASSEMBLY_ROWS_OR_COUNT_MISMATCH");
          return { state: "complete", reason: "PAGE_BYTES_AND_CHAIN_BOUND", requestIds,
            conditionalOnDeclaredCapture: true, independentlyVerified: false };
        }
        const pages = requests.filter(r => r.httpStatus === 200 && text(r.storedIn));
        if (pages.length !== 1) return unknown("MULTI_PAGE_OR_MISSING_CAPTURE_UNSUPPORTED");
        const page = pages[0], count = payload.d.__count;
        if (page.recordsReturned !== rows[role].length || typeof count !== "string" || !/^\d{1,12}$/.test(count)
          || BigInt(count) < BigInt(rows[role].length) || page["d.__count"] !== count) return unknown("CAPTURE_COUNT_MISMATCH");
        let url;
        try { url = new URL(page.url); } catch { return unknown("INVALID_CAPTURE_URL"); }
        if (url.protocol !== "https:" || url.username || url.password || url.hash
          || url.searchParams.has("$filter") || url.searchParams.has("$select")
          || !url.pathname.includes("/" + p.service + "/") || !url.pathname.endsWith("/" + p[role].collection)) return unknown("CAPTURE_SCOPE_NOT_BOUND");
        const hasNext = own(payload.d, "__next");
        if (!hasNext) {
          if (page["d.__next"] !== null || BigInt(count) !== BigInt(rows[role].length)) return unknown("CAPTURE_NOT_COMPLETE");
          return { state: "complete", reason: "COUNT_AND_UNFILTERED_CAPTURE", requestIds: [page.id], conditionalOnDeclaredCapture: true, independentlyVerified: false };
        }
        if (typeof payload.d.__next !== "string" || !payload.d.__next || payload.d.__next !== page["d.__next"]
          || BigInt(count) <= BigInt(rows[role].length) || !rows[role].length) return unknown("INVALID_CONTINUATION");
        let next;
        try { next = new URL(payload.d.__next); } catch { return unknown("INVALID_CONTINUATION"); }
        if (next.origin !== url.origin || next.pathname !== url.pathname || next.username || next.password || next.hash
          || next.searchParams.has("$filter") || next.searchParams.has("$select")) return unknown("CONTINUATION_SCOPE_MISMATCH");
        if (role === "headers") return unknown("HEADER_COLLECTION_PARTIAL");
        const expectedOrder = p[role].keys.map(f => f + " asc").join(",");
        const actualOrder = (url.searchParams.get("$orderby") ?? "").split(",").map(s => s.trim().replace(/\s+/g, " ")).join(",");
        if (actualOrder !== expectedOrder) return unknown("ORDERING_NOT_BOUND");
        const tuples = rows[role].map((row, i) => tuple(role, i, p[role].keys));
        if (tuples.some(t => !t || t.some(v => !/^[\x20-\x7e]+$/.test(v))) || tuples.some((t, i) => i > 0 && compare(tuples[i - 1], t) > 0)) return unknown("ORDERING_NOT_OBSERVED");
        const continuation = requests.filter(r => r.url === payload.d.__next);
        if (continuation.some(r => r.httpStatus === 200)) return unknown("FOLLOWUP_PAGE_NOT_INCLUDED");
        const cutoff = p.relationPairs.map(pair => rows[role].at(-1)[pair[1]]);
        return { state: "ordered_prefix", cutoff, reason: "ASCENDING_PARENT_KEY_PREFIX", requestIds: [page.id, ...continuation.map(r => r.id)], conditionalOnDeclaredCapture: true, independentlyVerified: false };
      }
      let headCoverage = coverage("headers", h), itemCoverage = coverage("items", it);
      if (rows.headers.some((row, i) => !tuple("headers", i, p.headers.keys))) {
        headCoverage = { state: "unknown", reason: "INVALID_PARENT_KEY_IN_CAPTURE", conditionalOnDeclaredCapture: true, independentlyVerified: false };
      }
      if (rows.items.some((row, i) => !tuple("items", i, p.relationPairs.map(pair => pair[1])))) {
        itemCoverage = { state: "unknown", reason: "INVALID_PARENT_REFERENCE_IN_CAPTURE", conditionalOnDeclaredCapture: true, independentlyVerified: false };
      }
      const complete = key => itemCoverage.state === "complete"
        || (itemCoverage.state === "ordered_prefix" && compare(key, itemCoverage.cutoff) < 0);
      response.coverage = { headers: headCoverage, items: itemCoverage,
        orders: [...heads].map(([key, indices]) => ({ key: JSON.parse(key), headerIndices: indices, state: complete(JSON.parse(key)) ? "complete" : "unknown", conditionalOnDeclaredCapture: true, independentlyVerified: false })) };
      for (const r of p.rules) {
        if (r.op === "unique") {
          for (const indices of group(r.collection, p[r.collection].keys).values()) {
            emit(r, indices.length > 1 ? "error" : "passed", r.errorCode, indices.map(i => path(r.collection, i)));
          }
        } else if (r.op === "reference") {
          for (const [key, indices] of children) for (const i of indices) {
            emit(r, heads.has(key) ? "passed" : headCoverage.state === "complete" ? "error" : "undecidable",
              heads.has(key) || headCoverage.state === "complete" ? r.errorCode : r.unknownCode, [path("items", i)]);
          }
        } else if (r.op === "minimum" || r.op === "sum") {
          for (const [encodedKey, hi] of heads) {
            const key = JSON.parse(encodedKey), ii = children.get(encodedKey) ?? [];
            const locations = hi.map(i => path("headers", i)), related = ii.map(i => path("items", i));
            if (r.op === "minimum") {
              if (ii.some(i => !tuple("items", i, p.items.keys))) {
                emit(r, "not_evaluated", "DEPENDENCY_INVALID", locations, related); continue;
              }
              const known = complete(key) || (r.policy === "witness_suffices" && ii.length >= r.min);
              emit(r, !known ? "undecidable" : ii.length < r.min ? "error" : "passed", !known ? r.unknownCode : r.errorCode, locations, related);
              continue;
            }
            if (!hi.every(i => valid("headers", i, [r.headerAmount, r.headerCurrency])) || !ii.every(i => valid("items", i, [r.itemAmount, r.itemCurrency, ...p.items.keys]))) {
              emit(r, "not_evaluated", "DEPENDENCY_INVALID", locations, related); continue;
            }
            if (!complete(key)) { emit(r, "undecidable", r.incompleteCode, locations, related); continue; }
            if (hi.length > 1 || ii.some(i => itemKeys.get(JSON.stringify(tuple("items", i, p.items.keys)))?.length > 1)) {
              emit(r, "undecidable", r.keyCode, locations, related); continue;
            }
            if (!ii.length) { emit(r, "not_evaluated", "NO_CHILDREN", locations); continue; }
            const head = rows.headers[hi[0]];
            if (ii.some(i => rows.items[i][r.itemCurrency] !== head[r.headerCurrency])) {
              emit(r, "undecidable", r.currencyCode, locations, related); continue;
            }
            let total = { n: 0n, d: 1n };
            for (const i of ii) {
              const v = fraction(rows.items[i][r.itemAmount]);
              total = { n: total.n * v.d + v.n * total.d, d: total.d * v.d };
              // Bound the denominator by retaining only the largest decimal scale.
              while (total.d > 1n && total.n % 10n === 0n && total.d % 10n === 0n) { total.n /= 10n; total.d /= 10n; }
            }
            const target = fraction(head[r.headerAmount]);
            emit(r, total.n * target.d === target.n * total.d ? "passed" : "error", r.errorCode, locations, related,
              { header: head[r.headerAmount], sum: fixed(total.n, total.d, p.headers.fields[r.headerAmount].maxScale), currency: head[r.headerCurrency] });
          }
        } else if (r.op === "price" || r.op === "negative") {
          rows.items.forEach((row, i) => {
            if (r.op === "negative") {
              const fields = r.fields.filter(f => valid("items", i, [f]) && fraction(row[f]).n < 0n);
              if (fields.length) emit(r, "undecidable", r.unknownCode, fields.map(f => path("items", i, f)));
              return;
            }
            if (!valid("items", i, [r.quantity, r.price, r.priceQuantity, r.amount, r.unit, r.priceUnit])) {
              emit(r, "not_evaluated", "DEPENDENCY_INVALID", [path("items", i)]); return;
            }
            if (row[r.unit] !== row[r.priceUnit]) {
              emit(r, "undecidable", r.unitCode, [path("items", i)]); return;
            }
            const q = fraction(row[r.quantity]), price = fraction(row[r.price]), denominator = BigInt(row[r.priceQuantity]);
            const n = q.n * price.n, d = q.d * price.d * denominator;
            const expected = fixed(n, d, p.items.fields[r.amount].maxScale);
            if (expected === null) { emit(r, "undecidable", r.roundingCode, [path("items", i)]); return; }
            const actual = fraction(row[r.amount]);
            emit(r, n * actual.d === actual.n * d ? "passed" : "error", r.errorCode, [path("items", i, r.amount)], [],
              { quantity: row[r.quantity], price: row[r.price], priceQuantity: row[r.priceQuantity], actual: row[r.amount], expected });
          });
        } else if (r.op === "currency") {
          for (const [key, ii] of children) {
            const hi = heads.get(key) ?? [];
            for (const i of ii) {
              if (!hi.length || !valid("items", i, [r.itemCurrency]) || !hi.every(j => valid("headers", j, [r.headerCurrency]))) {
                emit(r, "not_evaluated", "DEPENDENCY_INVALID", [path("items", i)]); continue;
              }
              const currencies = [...new Set(hi.map(j => rows.headers[j][r.headerCurrency]))];
              emit(r, currencies.length > 1 ? "undecidable" : currencies[0] === rows.items[i][r.itemCurrency] ? "passed" : "error",
                currencies.length > 1 ? "U_KEY_CONFLICT" : r.errorCode, [path("items", i, r.itemCurrency)],
                hi.map(j => path("headers", j, r.headerCurrency)));
            }
          }
        }
      }
      response.summary = {
        errors: response.findings.filter(f => f.outcome === "error").length,
        undecidable: response.findings.filter(f => f.outcome === "undecidable").length,
        notEvaluated: response.assessments.filter(f => f.outcome === "not_evaluated").length,
      };
      return freeze(response);
    },
  });
}

export { parseJson as parseReviewJson };
