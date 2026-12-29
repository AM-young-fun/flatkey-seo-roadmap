"use strict";

// Offline diagnosis of one existing platform verification. No collection,
// imports or edits. Each diagnostic retains its original ordinal and ID.
const fs = require("node:fs");
const path = require("node:path");
const {createHash} = require("node:crypto");
const {strict: assert} = require("node:assert");
const {validDay} = require("../lib/keyword-day.cjs");
const sha = bytes => createHash("sha256").update(bytes).digest("hex");

function review(platform, dashboard, run) {
  const {day, cutoff, steps, sources} = platform;
  assert.equal(run.day, day);
  assert.equal(run.observed.cutoff, cutoff);
  assert.equal(run.observed.finished, platform.finished);
  assert.equal(run.observed.issues, platform.issues.length);
  assert.equal(dashboard.cutoff, cutoff);
  assert.equal(dashboard.mode, "verify");
  assert.equal(steps.readback.status, "verified");
  const coverage = new Map();
  for (const row of [...dashboard.sites, ...dashboard.queries]) {
    const key = row.kind + (row.site && row.site !== "flatkey.ai" ? ":" + row.site : "");
    assert(!coverage.has(key));
    assert.equal(row.received + row.partial.length + row.missing.length, row.expected);
    assert.equal(new Set([...row.partial,...row.missing]).size, row.partial.length + row.missing.length);
    coverage.set(key, row);
  }
  const diagnostics = platform.issues.map(({id, reason}, ordinal) => {
    const row = coverage.get(id.slice("dashboard-".length));
    const source = sources[id];
    const out = {ordinal, id, reason};
    if (id.startsWith("dashboard-") && row && reason === "missing_or_partial") {
      return {...out, cause:row.site ? "site-coverage" : "page-coverage",
        missing:row.missing, partial:row.partial, received:row.received,
        alignmentRequired:row.kind === "ga4-site" && ["rackrate.org","modelfit.cc"].includes(row.site)};
    }
    if (id.startsWith("traffic-") && steps.traffic.rows.some(r =>
      id === "traffic-"+r.date && r.missing.join(",") === reason)) {
      return {...out, cause:"traffic-summary-fields", fields:reason.split(",")};
    }
    if (source && reason === source.status) {
      return {...out, cause:reason === "unknown" ? "source-window-unknown" : "source-days",
        missing:source.missing ?? [], partial:source.partial ?? [], end:source.end};
    }
    if (reason === "missing_registration") {
      const window = dashboard.ranges.find(r=>id==="dashboard-flatkey.ai:"+r.start);
      assert(window);
      return {...out,cause:"registration-period",window};
    }
    if (id === "ga4-page-sessions" && reason === "unconfirmed") {
      return {...out,cause:"landing-sessions",gaps:steps["ga4-pages"].days
        .filter(r=>r.sessions!==true).map(r=>[r.market,r.date])};
    }
    if (id === "ga4-site" && reason === "metric_mismatch") {
      return {...out,cause:"site-metric-validation",missing:source?.missing ?? [],
        exactMismatch:"unverified"};
    }
    if (id === "local-gsc" || reason === "source_unknown") {
      return {...out,cause:"final-window-unavailable"};
    }
    if (reason === "missing_browser_export") return {...out,cause:"historical-export-absent"};
    if (reason === "dashboard_incomplete") return {...out,cause:"dashboard-dependency"};
    if (reason === "period_missing" || reason === "rolling_missing") {
      return {...out,cause:reason === "period_missing" ? "period-scalar" : "rolling-scalar"};
    }
    return {...out,cause:"unclassified"};
  });
  const counts = {};
  for (const item of diagnostics) counts[item.cause] = (counts[item.cause] ?? 0) + 1;
  const market = steps["market-ga4"].days;
  const pages = steps["ga4-pages"].days;
  return {day,cutoff,finished:platform.finished,status:platform.status,counts,diagnostics,
    verified:{marketSessions:market.filter(r=>Number.isSafeInteger(r.sessions)).length,
      marketRegistrations:market.filter(r=>Number.isSafeInteger(r.registrations)).length,
      landingSessions:pages.filter(r=>r.sessions===true).length,
      landingRegistrations:pages.filter(r=>r.registrations===true).length,
      trafficDays:steps.traffic.rows.filter(r=>!r.missing.length).length,
      periods:steps.periods.windows.filter(r=>r.status==="verified").length},
    displayStatus:run.display?.status ?? "unknown", releaseAllowed:false, write:false};
}

function readback(local,day) {
  assert(validDay(day));
  const folder = path.resolve(local,"seo-rank-loop/data",day);
  const platformFile = path.join(folder,"platform-readback.json");
  const raw = fs.readFileSync(platformFile);
  const platform = JSON.parse(raw);
  assert.equal(platform.day,day);
  const file = platform.steps.dashboard.file;
  assert.equal(path.dirname(path.dirname(file)),path.join(folder,"dashboard-daily"));
  assert.equal(path.basename(file),"progress.json");
  const dashboard = fs.readFileSync(file);
  assert.equal(sha(dashboard),platform.steps.dashboard.hash);
  const run = fs.readFileSync(path.resolve(local,"seo-mcp",day+"-verify-after-sync.json"));
  const result = review(platform, JSON.parse(dashboard), JSON.parse(run));
  return {...result, evidence:{platform:sha(raw),dashboard:sha(dashboard),run:sha(run)}};
}
module.exports = {review, readback};
if (require.main === module) {
  const [local,day] = process.argv.slice(2);
  assert(path.isAbsolute(local));
  console.log(JSON.stringify(readback(local,day)));
}
