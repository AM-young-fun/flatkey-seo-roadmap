#!/usr/bin/env node
"use strict";

// Invoked by the existing 11:00 collector. The only writes are private evidence.
// A completed lab run does not imply CrUX has a 28-day sample for this URL.
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const crypto = require("node:crypto");
const { spawn, spawnSync } = require("node:child_process");
const { isDeepStrictEqual } = require("node:util");

const ROOT = path.resolve(__dirname, "../..");
const LOCAL = path.join(ROOT, ".local");
const DATA = path.join(LOCAL, "seo-rank-loop/data");
const LOCK = path.join(LOCAL, "seo-local-collector-runs/collector.lock");
// PSI is supported only for offline replay of existing receipts.
const PSI = "PageSpeed Insights API", LOCAL_LH = "Lighthouse local";
const SITES = ["flatkey.ai", "rackrate.org", "modelfit.cc", "rougecue.org"]
  .map(name => ({ name, url: "https://" + name + "/" }));
const STRATEGIES = ["mobile", "desktop"];
const TARGETS = SITES.flatMap(({ name, url }) => STRATEGIES.map(strategy => ({
  site: name, url, strategy, key: name + ":" + strategy,
})));
const CATEGORIES = {performance: "performance", accessibility: "accessibility", bestPractices: "best-practices", seo: "seo"};
const METRICS = {lcp: "largest-contentful-paint", fcp: "first-contentful-paint", tbt: "total-blocking-time", cls: "cumulative-layout-shift"};
const FIELD = {lcp: "LARGEST_CONTENTFUL_PAINT_MS", inp: "INTERACTION_TO_NEXT_PAINT",
  cls: "CUMULATIVE_LAYOUT_SHIFT_SCORE", fcp: "FIRST_CONTENTFUL_PAINT_MS", ttfb: "EXPERIMENTAL_TIME_TO_FIRST_BYTE"};
const GOOD = {lcp: 2500, inp: 200, cls: 0.1, fcp: 1800, ttfb: 800};
const HOLD = {releaseAllowed: false, sendAllowed: false};
const beijing = new Intl.DateTimeFormat("en-CA", {timeZone: "Asia/Shanghai"});
const dayOf = value => beijing.format(new Date(value));
const check = (ok, code = "pagespeed_receipt_invalid") => { if (!ok) throw Error(code); };
const numeric = n => Number.isFinite(n) && n >= 0;
const score = n => numeric(n) && n <= 1;
const hash = bytes => crypto.createHash("sha256").update(bytes).digest("hex");
const read = file => JSON.parse(fs.readFileSync(file, "utf8"));
const safe = e => /^pagespeed_[a-z0-9_]{1,60}$/.test(e.message) ? e.message : "pagespeed_unavailable";
const write = (file, data, replace = false) => {
  const temp = file + "." + crypto.randomUUID() + ".tmp";
  fs.writeFileSync(temp, JSON.stringify(data, null, 2) + "\n", {mode: 0o600, flag: "wx"});
  if (!replace) check(!fs.existsSync(file), "pagespeed_conflict");
  fs.renameSync(temp, file);
};
const fileFor = (target, source) => target.site + "-" + target.strategy +
  (source === PSI ? "-pagespeed.json" : "-lighthouse.json");

function parseArgs(argv, now = new Date()) {
  let day = dayOf(now), verify = false, manual = false;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--day" && argv[i + 1]) day = argv[++i];
    else if (argv[i] === "--verify") verify = true;
    else if (argv[i] === "--manual") manual = true;
    else throw Error("invalid_arguments");
  }
  const start = Date.parse(day + "T00:00:00+08:00");
  check(/^\d{4}-\d{2}-\d{2}$/.test(day) && Number.isFinite(start) && dayOf(start) === day &&
    day <= dayOf(now) && (verify || day === dayOf(now)), "invalid_day");
  check(verify || manual || +now >= start + 11 * 3600000, "before_window");
  return {day, verify, manual};
}

// flock is attached to the open file description shared with the Python
// subprocess. Node keeps that description open until closeSync or process exit.
function acquireLock(file = LOCK) {
  const fd = fs.openSync(file, fs.constants.O_RDWR | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK);
  try {
    const result = spawnSync("python3", ["-B", "-c",
      "import fcntl,sys\ntry: fcntl.flock(3,fcntl.LOCK_EX|fcntl.LOCK_NB)\nexcept BlockingIOError: sys.exit(75)"],
      {stdio: ["ignore", "ignore", "ignore", fd], timeout: 5000});
    check(result.status === 0, result.status === 75 ? "pagespeed_locked" : "pagespeed_lock_failed");
    const entry = fs.lstatSync(file), opened = fs.fstatSync(fd);
    check(entry.isFile() && fs.realpathSync(file) === file && entry.ino === opened.ino && entry.dev === opened.dev,
      "pagespeed_lock_changed");
    return fd;
  } catch (error) { fs.closeSync(fd); throw error; }
}

function fieldData(payload, url) {
  const origin = new URL(url).origin;
  for (const [scope, exp] of [["url", payload.loadingExperience], ["origin", payload.originLoadingExperience]]) {
    if (!exp || (scope === "url" && exp.origin_fallback)) continue;
    if (scope === "url" ? exp.id !== url : ![origin, origin + "/"].includes(exp.id)) continue;
    const metrics = {};
    for (const [name, id] of Object.entries(FIELD)) {
      const metric = exp.metrics?.[id];
      // PSI v5 returns CLS as integer hundredths. CrUX durations are already ms.
      metrics[name] = numeric(metric?.percentile) ? {
        percentile: name === "cls" ? metric.percentile / 100 : metric.percentile,
        unit: name === "cls" ? "ratio" : "ms", category: metric.category ?? null,
      } : null;
    }
    if (!Object.values(metrics).some(Boolean)) continue;
    return {source: "CrUX via PageSpeed Insights", scope, id: exp.id,
      overallCategory: exp.overall_category ?? null, metrics};
  }
  return {source: "unavailable", scope: "unavailable", overallCategory: null,
    metrics: Object.fromEntries(Object.keys(FIELD).map(key => [key, null]))};
}

function labData(lh, target, day, now = new Date()) {
  check(lh && !lh.runtimeError && lh.requestedUrl === target.url &&
    (lh.finalDisplayedUrl ?? lh.finalUrl) === target.url, "pagespeed_wrong_url");
  const settings = lh.configSettings;
  check((settings?.formFactor ?? settings?.emulatedFormFactor) === target.strategy &&
    (settings.screenEmulation?.mobile == null || settings.screenEmulation.mobile === (target.strategy === "mobile")),
    "pagespeed_wrong_strategy");
  check(Date.parse(lh.fetchTime) <= +now && dayOf(lh.fetchTime) === day, "pagespeed_wrong_date");
  check(typeof lh.lighthouseVersion === "string" && lh.lighthouseVersion && lh.categories && lh.audits,
    "pagespeed_incomplete_lighthouse");
  const documents = lh.audits["network-requests"]?.details?.items?.filter(x => x.resourceType === "Document");
  if (documents?.length) check(documents.some(x => x.url === target.url && x.statusCode === 200), "pagespeed_document_error");
  const categories = {}, metrics = {}, audits = [];
  for (const [name, id] of Object.entries(CATEGORIES)) {
    const category = lh.categories[id];
    check(score(category?.score) && Array.isArray(category.auditRefs), "pagespeed_incomplete_category");
    categories[name] = category.score;
    for (const ref of category.auditRefs) {
      const audit = lh.audits[ref.id];
      if (!score(audit?.score) || audit.score >= .9 || ["notApplicable", "informative"].includes(audit.scoreDisplayMode)) continue;
      audits.push({id: ref.id, category: name, title: audit.title ?? ref.id, score: audit.score,
        displayValue: audit.displayValue ?? null});
    }
  }
  for (const [name, id] of Object.entries(METRICS)) {
    const audit = lh.audits[id];
    check(numeric(audit?.numericValue), "pagespeed_incomplete_metric");
    metrics[name] = {numericValue: audit.numericValue, displayValue: audit.displayValue ?? null,
      numericUnit: name === "cls" ? "unitless" : "millisecond"};
  }
  return {lighthouseVersion: lh.lighthouseVersion, fetchedAt: lh.fetchTime, categories, metrics, audits};
}

function issueSummary({field, lab, source}, previous) {
  const issues = [];
  for (const [name, value] of Object.entries(field.metrics)) {
    if (value && value.percentile > GOOD[name]) issues.push({type: "field-metric", metric: name,
      percentile: value.percentile, threshold: GOOD[name], scope: field.scope});
  }
  const comparable = previous?.source === source && previous?.lab?.lighthouseVersion === lab.lighthouseVersion;
  const delta = comparable ? {} : null;
  for (const [category, value] of Object.entries(lab.categories)) {
    if (value < .9) issues.push({type: "lab-category", category, score: value});
    if (comparable) {
      delta[category] = Number((value - previous.lab.categories[category]).toFixed(4));
      if (delta[category] <= -.05) issues.push({type: "regression", category, delta: delta[category]});
    }
  }
  for (const audit of lab.audits) issues.push({type: "lab-audit", ...audit});
  return {issues, count: issues.length, delta, previousDay: comparable ? dayOf(previous.checkedAt) : null,
    needsAttention: issues.length > 0, recheckSuggested: issues.some(x => x.type === "regression")};
}

function lighthousePath() {
  // Never install a tool or download a package during a scheduled run.
  const candidates = [path.join(ROOT, "node_modules/lighthouse")];
  const cache = path.join(os.homedir(), ".npm/_npx");
  if (fs.existsSync(cache)) {
    for (const name of fs.readdirSync(cache).sort()) {
      if (/^[0-9a-f]{16}$/.test(name)) candidates.push(path.join(cache, name, "node_modules/lighthouse"));
    }
  }
  for (const dir of candidates) {
    const manifest = path.join(dir, "package.json"), cli = path.join(dir, "cli/index.js");
    if (!fs.existsSync(manifest) || !fs.existsSync(cli) || fs.realpathSync(cli) !== cli) continue;
    const pkg = read(manifest);
    if (pkg.name === "lighthouse" && pkg.version === "13.6.0") return cli;
  }
  throw Error("pagespeed_lighthouse_missing");
}

async function requestLocal({url, strategy}) {
  const args = [lighthousePath(), url, "--quiet", "--output=json", "--output-path=stdout",
    "--only-categories=performance,accessibility,best-practices,seo",
    "--chrome-flags=--headless --disable-extensions --disable-background-networking --no-first-run"];
  if (strategy === "desktop") args.push("--preset=desktop");
  const child = spawn(process.execPath, args, {cwd: ROOT, detached: true, stdio: ["ignore", "pipe", "ignore"]});
  const chunks = [];
  child.stdout.on("data", chunk => chunks.push(chunk));
  const timer = setTimeout(() => {
    try { process.kill(-child.pid, "SIGTERM"); } catch { /* already exited */ }
  }, 85000);
  try {
    const code = await new Promise((resolve, reject) => {
      child.once("error", reject);
      child.once("close", resolve);
    });
    check(code === 0, "pagespeed_lighthouse_failed");
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } finally { clearTimeout(timer); }
}

function measured(payload, source, target, day, now) {
  const lab = labData(source === PSI ? payload.lighthouseResult : payload, target, day, now);
  return {source, lab, field: fieldData(source === PSI ? payload : {}, target.url)};
}

function summary(results) {
  const count = predicate => results.filter(predicate).length;
  return {requested: results.length, available: count(x => x.status === "available"),
    unavailable: count(x => x.status === "unavailable"), fieldAvailable: count(x => ["url", "origin"].includes(x.field?.scope)),
    attention: count(x => x.needsAttention), recheckSuggested: count(x => x.recheckSuggested)};
}

function validateReceipt(receipt, day, folder, now = new Date()) {
  check(receipt?.schema === "pagespeed-daily-v1" && receipt.day === day && receipt.releaseAllowed === false &&
    receipt.sendAllowed === false && receipt.results?.length === TARGETS.length && dayOf(receipt.finishedAt) === day &&
    Date.parse(receipt.finishedAt) <= +now && Date.parse(receipt.startedAt) <= Date.parse(receipt.finishedAt));
  for (const target of TARGETS) {
    const row = receipt.results.find(x => x.key === target.key);
    check(row && row.site === target.site && row.strategy === target.strategy && row.url === target.url &&
      row.releaseAllowed === false && row.sendAllowed === false && dayOf(row.checkedAt) === day &&
      Date.parse(row.checkedAt) <= Date.parse(receipt.finishedAt));
    if (row.status === "unavailable") {
      check(typeof row.error === "string" && !row.lab && !row.field);
      continue;
    }
    check(row.status === "available" && [PSI, LOCAL_LH].includes(row.source) &&
      row.evidence === fileFor(target, row.source) && /^[0-9a-f]{64}$/.test(row.sha256) &&
      dayOf(row.lab?.fetchedAt) === day && Date.parse(row.lab.fetchedAt) <= Date.parse(row.checkedAt) &&
      Object.keys(CATEGORIES).every(k => score(row.lab.categories?.[k])) &&
      Object.keys(METRICS).every(k => numeric(row.lab.metrics?.[k]?.numericValue)) &&
      ["url", "origin", "unavailable"].includes(row.field?.scope) && Array.isArray(row.issues));
    if (folder) {
      const raw = fs.readFileSync(path.join(folder, row.evidence));
      check(hash(raw) === row.sha256, "pagespeed_evidence_changed");
      const values = measured(JSON.parse(raw), row.source, target, day, now);
      check(isDeepStrictEqual(values.lab, row.lab) && isDeepStrictEqual(values.field, row.field), "pagespeed_evidence_changed");
    }
  }
  const totals = summary(receipt.results);
  check(isDeepStrictEqual(receipt.summary, totals) && receipt.status === (totals.unavailable ? "partial" : "verified"));
  return receipt;
}

function previousRows(root, day) {
  const previous = new Map();
  const date = require("../lib/keyword-day.cjs").shift(day, -1);
  const folder = path.join(root, date, "pagespeed"), file = path.join(folder, "pagespeed.json");
  if (fs.existsSync(file)) {
    try {
      for (const row of validateReceipt(read(file), date, folder).results) {
        if (row.status === "available") previous.set(row.key, row);
      }
    } catch { /* A missing or damaged previous day is never replaced with another day. */ }
  }
  return previous;
}

async function collect({day, verify, manual}, {root = DATA, clock = () => new Date(),
  local = requestLocal} = {}) {
  const folder = path.join(root, day, "pagespeed"), file = path.join(folder, "pagespeed.json");
  const old = fs.existsSync(file) ? validateReceipt(read(file), day, folder, clock()) : null;
  if (verify || old?.status === "verified") {
    check(old, "pagespeed_receipt_missing");
    return {...old, reused: true};
  }
  const startedAt = clock().toISOString(), mode = manual ? "manual" : "scheduled";
  check(dayOf(startedAt) === day, "pagespeed_day_changed");
  fs.mkdirSync(folder, {mode: 0o700, recursive: true});
  const previous = previousRows(root, day), results = [];
  for (const target of TARGETS) {
    const reuse = old?.results.find(x => x.key === target.key && x.status === "available");
    if (reuse) { results.push(reuse); continue; }
    check(dayOf(clock()) === day, "pagespeed_day_changed");
    const location = source => path.join(folder, fileFor(target, source));
    const saved = [PSI, LOCAL_LH].find(source => fs.existsSync(location(source)));
    const capture = async (source, request) => {
      const evidence = fileFor(target, source), filename = location(source);
      const payload = saved ? read(filename) : await request(target);
      const values = measured(payload, source, target, day, clock());
      if (!saved) write(filename, payload);
      return {...target, status: "available", checkedAt: clock().toISOString(), mode, ...values,
        apiFallback: null,
        ...issueSummary(values, previous.get(target.key)), evidence, sha256: hash(fs.readFileSync(filename)), ...HOLD};
    };
    if (saved) {
      // A crash may leave one valid report without a completed daily receipt.
      results.push(await capture(saved));
      continue;
    }
    try { results.push(await capture(LOCAL_LH, local)); }
    catch (e) {
      results.push({...target, status: "unavailable", checkedAt: clock().toISOString(), mode,
        source: LOCAL_LH, apiFallback: null, error: safe(e), ...HOLD});
    }
  }
  const totals = summary(results);
  const receipt = {schema: "pagespeed-daily-v1", day, mode, startedAt, finishedAt: clock().toISOString(),
    status: totals.unavailable ? "partial" : "verified", results, summary: totals, ...HOLD};
  validateReceipt(receipt, day, folder, clock());
  write(path.join(folder, mode + "-" + hash(JSON.stringify(receipt)) + ".json"), receipt);
  write(file, receipt, true);
  return validateReceipt(read(file), day, folder, clock());
}

async function run(argv = process.argv.slice(2)) {
  const options = parseArgs(argv);
  if (options.verify) return collect(options);
  const fd = acquireLock();
  try { return await collect(options); } finally { fs.closeSync(fd); }
}

if (require.main === module) run().then(receipt => {
  const {day, status, summary, results} = require("./pagespeed-field.cjs").attachFields(receipt,
    path.join(DATA,receipt.day,"pagespeed"));
  console.log(JSON.stringify({day, status, summary, reused: !!receipt.reused, results: results.map(row => ({
    key: row.key, status: row.status, source: row.source, performance: row.lab?.categories.performance ?? null,
    field: row.field?.scope ?? null, error: row.error ?? null, apiFallback: row.apiFallback ?? null,
  }))}));
  if (status !== "verified") process.exitCode = 2;
}).catch(e => {
  console.error(JSON.stringify({status: "blocked", issue: /^[a-z0-9_]{1,60}$/.test(e.message) ? e.message : "pagespeed_unavailable"}));
  process.exitCode = e.message === "pagespeed_locked" ? 75 : 2;
});

module.exports = {SITES, STRATEGIES, TARGETS, fieldData, labData, issueSummary, parseArgs,
  validateReceipt, acquireLock, collect, run};
