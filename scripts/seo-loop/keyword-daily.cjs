"use strict";
// Invoked from the existing 11:00 Beijing review. No scheduler, CMS, paid search,
// publication or database access. The local archive is immutable for a final day.
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { setTimeout: pause } = require("node:timers/promises");
const { KIND, PROPERTY, ROWS, DIMENSIONS, validateDay, validateRows, validDay, shift } = require("../lib/keyword-day.cjs");
const { spawnSync } = require("node:child_process");
const root = path.resolve(__dirname, "../..");
const loop = path.join(root, ".local/seo-rank-loop");
const date = (now, timeZone) => new Intl.DateTimeFormat("en-CA", { timeZone }).format(now);
const hash = raw => crypto.createHash("sha256").update(raw).digest("hex");
const json = file => JSON.parse(fs.readFileSync(file, "utf8"));
function save(file, value, immutable = false) {
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const tmp = file + "." + crypto.randomUUID() + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(value), { mode: 0o600, flag: "wx" });
  if (!immutable) return fs.renameSync(tmp, file);
  try { fs.linkSync(tmp, file); } finally { fs.unlinkSync(tmp); }
}
function windowFor(now) {
  const businessDay = date(now, "Asia/Shanghai");
  const eligible = now.getTime() >= Date.parse(businessDay + "T11:00:00+08:00");
  return { businessDay, eligible, cutoff: shift(date(now, "America/Los_Angeles"), -1) };
}
function liveSource() {
  const local = path.join(root, ".local");
  const runtime = fs.existsSync(path.join(local, "seo-local-collector-runtime/scripts/server-seo-report-scalars.cjs"))
    ? path.join(local, "seo-local-collector-runtime") : root;
  let token;
  return async body => {
    if (!token) {
      const key = path.join(local, "google/flatkey-seo-reader.json");
      if (fs.existsSync(key)) process.env.SEO_GOOGLE_SERVICE_ACCOUNT_JSON = fs.readFileSync(key, "utf8");
      require(path.join(runtime, "scripts/server-seo-report-scalars.cjs")).bootstrap();
      const { getGoogleReadAccessToken } = require(path.join(runtime, "src/lib/google-read-auth.ts"));
      token = await getGoogleReadAccessToken("https://www.googleapis.com/auth/webmasters.readonly");
    }
    const url = "https://www.googleapis.com/webmasters/v3/sites/" + encodeURIComponent(PROPERTY) + "/searchAnalytics/query";
    for (let attempt = 0; ; attempt++) {
      const response = await fetch(url, { method: "POST", redirect: "error", cache: "no-store",
        headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
        body: JSON.stringify(body), signal: AbortSignal.timeout(45000) });
      if (response.ok) return response.json();
      await response.body?.cancel();
      if (attempt >= 2 || response.status !== 429 && response.status < 500) throw Error("gsc_http_" + response.status);
      await pause(1000 * 2 ** attempt);
    }
  };
}
function query(startDate, endDate, aggregationType, dimensions, rowLimit, startRow = 0) {
  return { startDate, endDate, type: "web", dataState: "final", aggregationType, dimensions, rowLimit, startRow };
}
async function coverage(read, cutoff) {
  const start = shift(cutoff, -59);
  const source = await read(query(start, cutoff, "byProperty", ["date"], 60));
  if (source?.responseAggregationType !== "byProperty" || !Array.isArray(source.rows) || !source.rows.length) throw Error("no_coverage");
  const dates = new Set();
  for (const row of source.rows) {
    const d = row?.keys?.[0];
    if (!Array.isArray(row.keys) || row.keys.length !== 1 || !validDay(d) || d < start || d > cutoff || dates.has(d)) throw Error("invalid_coverage");
    dates.add(d);
  }
  return [...dates].sort();
}
function compact(row, type) {
  if (!Array.isArray(row?.keys) || row.keys.length !== DIMENSIONS[type].length) throw Error("invalid_shape");
  return [...row.keys, row.clicks, row.impressions, row.position];
}
async function collectView(type, d, read, clock) {
  const rows = [], pageSizes = [];
  for (let offset = 0; offset < ROWS * 2; offset += ROWS) {
    const result = await read(query(d, d, type, DIMENSIONS[type], ROWS, offset));
    if (result?.responseAggregationType !== type) throw Error("wrong_aggregation");
    const chunk = result.rows === undefined ? [] : result.rows;
    if (!Array.isArray(chunk) || chunk.length > ROWS) throw Error("invalid_page");
    pageSizes.push(chunk.length);
    for (const row of chunk) rows.push(compact(row, type));
    if (chunk.length < ROWS) break;
  }
  return { aggregationType: type, dimensions: DIMENSIONS[type], observedAt: clock().toISOString(), pageSizes,
    rows: validateRows(rows, type) };
}
function reusePage(file, d) {
  if (!fs.existsSync(file)) return null;
  const v = json(file);
  if (v.date !== d || v.startDate !== d || v.endDate !== d || v.type !== "web" || v.dataState !== "final" ||
    v.property !== PROPERTY || v.aggregationType !== "byPage" || v.complete !== true || v.rowLimit !== ROWS ||
    v.dimensionFilterGroups || v.startRow || JSON.stringify(v.dimensions) !== JSON.stringify(DIMENSIONS.byPage) || !Array.isArray(v.rows)) return null;
  const rows = validateRows(v.rows.map(r => compact(r, "byPage")), "byPage");
  return { aggregationType: "byPage", dimensions: DIMENSIONS.byPage, observedAt: v.observedAt, rows,
    pageSizes: rows.length >= ROWS ? [ROWS, rows.length - ROWS] : [rows.length] };
}
function readArchive(file, d, now) {
  const raw = fs.readFileSync(file);
  const record = validateDay(JSON.parse(raw), now);
  if (record.date !== d) throw Error("date_mismatch");
  return { date: d, sha256: hash(raw), propertyRows: record.byProperty.rows.length, pageRows: record.byPage.rows.length };
}
function errorCode(error) {
  return /^(?:gsc_http_\d{3}|wrong_aggregation|invalid_(?:page|shape|day|source|row|coverage)|no_coverage|duplicate_row|date_mismatch|row_limit|incomplete_pages|changed_evidence|missing_coverage|incomplete_window)$/.test(error.message)
    ? error.message : "source_unavailable";
}
async function run({ base = loop, clock = () => new Date(), read = liveSource() } = {}) {
  const { businessDay, cutoff, eligible } = windowFor(clock());
  if (!eligible) return { status: "skipped", businessDay, reason: "before_1100" };
  const dir = path.join(base, "keyword-library");
  const receipt = path.join(base, "data", businessDay, "keyword-library.json");
  const lock = path.join(dir, "collect.lock");
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  try { fs.writeFileSync(lock, JSON.stringify({ pid: process.pid, businessDay, at: clock().toISOString() }), { flag: "wx", mode: 0o600 }); }
  catch (e) { if (e.code === "EEXIST") return { status: "blocked", businessDay, reason: "original_run_unresolved" }; throw e; }
  try {
    const prior = fs.existsSync(receipt) ? json(receipt) : null;
    const result = { kind: KIND, businessDay, property: PROPERTY, sourceTimezone: "America/Los_Angeles",
      cutoff: prior?.cutoff || cutoff, fetchedAt: clock().toISOString(), start: null, end: null, status: "partial", days: [], gaps: [],
      propertyFetched: 0, pageFetched: 0, pageCacheHits: 0, issues: [], paidRequests: 0, productionWrite: false };
    if (prior && (prior.kind !== KIND || prior.businessDay !== businessDay || prior.property !== PROPERTY ||
      !validDay(prior.cutoff) || prior.cutoff > cutoff)) throw Error("invalid_day");
    const known = new Map();
    for (const row of [...prior?.days||[],...prior?.preserved||[]]) {
      if (!validDay(row.date) || !/^[0-9a-f]{64}$/.test(row.sha256) || known.has(row.date)) throw Error("invalid_day");
      known.set(row.date,row.sha256);
    }
    if (prior?.status==="complete" && (known.size!==28 || !Array.isArray(prior.dates) ||
        prior.end!==prior.dates.at(-1) || !validDay(prior.end) || prior.start!==shift(prior.end,-27) ||
        [...known.keys()].some(d=>d<prior.start||d>prior.end))) throw Error("invalid_day");
    const recordGap = (id, reason) => {
      result.gaps.push(id);
      result.issues.push({ id, code: "library-source", reason });
    };
    try {
      // A valid date listing is already sufficient to finish a missing view.
      // Only unresolved coverage needs a second date lookup.
      const listed = prior?.dates;
      const usableListing = Array.isArray(listed) && validDay(prior.end) && listed.at(-1)===prior.end &&
        listed.length>=28 && listed.at(-28)===shift(prior.end,-27);
      const sourceDates = prior?.status === "complete" || usableListing ? listed : await coverage(read, result.cutoff);
      if (!Array.isArray(sourceDates) || !sourceDates.length || sourceDates.some((d,i) =>
        !validDay(d) || d > result.cutoff || i > 0 && d <= sourceDates[i-1])) throw Error("invalid_coverage");
      const end = sourceDates.at(-1), start = shift(end, -27);
      if (prior?.end && end < prior.end) throw Error("incomplete_window");
      Object.assign(result, { dates: sourceDates, start, end });
      for (let d = start; d <= end; d = shift(d, 1)) {
        if (!sourceDates.includes(d)) { recordGap(d, "missing_coverage"); continue; }
        const file = path.join(dir, "days", d + ".json");
        try {
          if (!fs.existsSync(file)) {
            if (known.has(d)) throw Error("changed_evidence");
            const views = {};
            for (const type of Object.keys(DIMENSIONS)) {
              const partial = path.join(dir, "parts", d + "." + type + ".json");
              if (fs.existsSync(partial)) {
                const saved = json(partial);
                if (saved.date !== d || saved.property !== PROPERTY || saved.type !== "web" || saved.dataState !== "final") throw Error("changed_evidence");
                views[type] = saved.view;
                continue;
              }
              if (type === "byPage") {
                const saved = reusePage(path.join(base, "gsc-final", d + ".json"), d);
                if (saved) { views[type] = saved; result.pageCacheHits++; continue; }
              }
              const view = await collectView(type, d, read, clock);
              save(partial, { date: d, property: PROPERTY, type: "web", dataState: "final", view }, true);
              views[type] = view;
              if (type === "byProperty") result.propertyFetched++; else result.pageFetched++;
            }
            const record = { kind: KIND, property: PROPERTY, date: d, dataState: "final", type: "web",
              complete: true, observedAt: clock().toISOString(), ...views };
            save(file, validateDay(record, clock()), true);
          }
          const row = readArchive(file, d, clock());
          if (known.has(d) && known.get(d) !== row.sha256) throw Error("changed_evidence");
          result.days.push(row);
        } catch (e) {
          recordGap(d, errorCode(e));
          if (/^gsc_http_(401|403|429)$/.test(e.message)) {
            for (let next = shift(d, 1); next <= end; next = shift(next, 1)) recordGap(next, "request_stopped");
            break;
          }
        }
      }
      if (result.days.length === 28 && !result.gaps.length) result.status = "complete";
    } catch (e) { recordGap("coverage", errorCode(e)); }
    if (prior?.status === "complete" && result.status === "complete" && result.days.every(r=>known.get(r.date)===r.sha256)) return { ...prior, reused: true };
    if (prior?.status === "complete" && result.status === "complete") throw Error("changed_evidence");
    // A later coverage failure must not discard checksums already reconciled
    // by an earlier partial run. Never silently recreate a missing known day.
    const already=new Set(result.days.map(r=>r.date));
    const preserved=[...known].filter(([d])=>!already.has(d)).map(([date,sha256])=>({date,sha256}));
    if (preserved.length && result.status!=="complete") result.preserved=preserved;
    if (prior) save(path.join(dir, "receipts", businessDay + "-" + hash(JSON.stringify(prior)) + ".json"), prior);
    if (prior?.status !== "complete") save(receipt, result);
    else save(path.join(dir, "receipts", businessDay + "-integrity.json"), result);
    return result;
  } finally { fs.unlinkSync(lock); }
}
module.exports = { windowFor, collectView, coverage, run };
if (require.main === module) run().then(result => {
  const { days, dates, ...brief } = result;
  console.log(JSON.stringify({ ...brief, dayCount: days?.length, coverageCount: dates?.length }));
  if (["partial", "complete"].includes(result.status)) {
    const receipt = path.join(loop, "data", result.businessDay, "keyword-library.json");
    const integrity = path.join(loop, "keyword-library", "receipts", result.businessDay + "-integrity.json");
    const proof = result.status === "partial" && fs.existsSync(integrity) ? integrity : receipt;
    const journal = spawnSync("python3", ["-B", path.join(__dirname, "quality.py"), "scan", "--job", "seo-16-00-ga4-search-console",
      "--step", "keyword-library", "--day", result.businessDay, "--receipt", proof], { cwd: root, encoding: "utf8" });
    if (journal.status !== 0) throw Error("journal_unavailable");
  }
  if (result.status === "partial" || result.status === "blocked") process.exitCode = 1;
}).catch(e => { console.error(errorCode(e)); process.exitCode = 1; });
