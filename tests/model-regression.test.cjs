"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
require("./register-ui-modules.cjs");
require.extensions[".css"] = m => { m.exports = {}; };
const { modelPages, modelEffects } = require("../src/lib/model-details.ts");
const { regressionSchema } = require("../src/lib/model-regression.ts");
const { createElement } = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
const { ModelDirectory } = require("../src/components/ModelDetailsPage.tsx");
const { shiftDay } = require("../src/lib/seo-date-range.ts");
const path = "/fr/models/Model-1.0";
const now = new Date("2027-01-10T14:00:00Z");
const first = "2026-12-29", next = "2027-01-03";
const evidence = [{ label: "live" }];
function publish(id, day, target = path, language = "fr-FR") {
  const pageUrl = "https://flatkey.ai" + target;
  const publishedAt = day + "T23:00:00Z";
  return { id, siteDomain: "flatkey.ai", pageUrl, language, taskId: "task",
    kind: "optimization", status: "verified", contentVersion: id, publishedAt, verifiedAt: publishedAt,
    verificationRecordedAt: publishedAt, evidence, liveCheck: { checkedAt: publishedAt, httpStatus: 200,
      canonicalUrl: pageUrl, language, contentVersion: id, contentMatched: true, linksChecked: true,
      sourceReceipt: "readback", evidence } };
}
const publications = [publish("A", first), publish("B", next), publish("new", next, "/models/Model-1.0", "en-US")];
const workflow = { tasks: [], publications, approvals: [], optimizations: [] };
const period = (start, clicks, h) => ({ start, end: shiftDay(start, 6), source: h.repeat(64), clicks,
  impressions: 100, rows: [{ path, clicks, impressions: 100, position: 6.5 }] });
const measurement = { kind: "window", model: "Model-1.0", launch: first, days: 7, observedAt: now.toISOString(),
  property: "sc-domain:flatkey.ai", search: "web", market: "all", finalThrough: "2027-01-06",
  finalityProof: "b".repeat(64), before: period("2026-12-22", 1, "c"), after: period("2026-12-30", 6, "d") };

test("earlier version stays visible when a localized update ships during observation", () => {
  const pages = modelPages(null, [path], workflow, now);
  const result = modelEffects(pages, [], now, [], [], [regressionSchema.parse(measurement)]);
  const fr = result.find(row => row.language === "fr");
  assert.equal(fr.change.version, "B");
  assert.equal(fr.effects[0].after.totals, null);
  assert.deepEqual(fr.history[0].effects[0].overlap, [next]);
  assert.equal(fr.history[0].effects[0].after.totals.clicks, 6);
  const html = renderToStaticMarkup(createElement(ModelDirectory, { data: { pages: result } }));
  assert.match(html, /历史版本 · 2026-12-29 · A/);
  assert.match(html, /点击 \+5 · 展示 0/);
  assert.match(html, /平均排名 6.50/);
  assert.match(html, /观察期未满 · 2027-01-10/);
  for (const patch of [{ model: "model-1.0" }, { market: "US" }, { launch: next },
    { finalThrough: "2027-01-04" }, { after: measurement.before }, { days: 8 }]) {
    assert.equal(regressionSchema.safeParse({ ...measurement, ...patch }).success, false);
  }
});

test("plan and save use exact verification, LA boundaries, immutable keys and independent readback", async () => {
  const Module = require("node:module"), load = Module._load;
  const rows = [];
  const db = {
    seoWorkflowRecord: { findMany: async () => publications.map(payload => ({ payload })) },
    seoReportVersion: {
      findMany: async ({ where }) => rows.filter(r => !where.id || r.id === where.id),
      createMany: async ({ data }) => rows.push(...data),
    },
  };
  try {
    Module._load = function(name, ...args) {
      if (name === "../prisma") return { prisma: db };
      return load.call(this, name, ...args);
    };
    const { readRegression, saveRegression, regressionPlan } = require("../src/lib/services/model-regression.ts");
    const firstPlan = await readRegression({}, now);
    assert.equal(firstPlan.due.length, 1);
    assert.equal(firstPlan.waiting.length, 5);
    assert.deepEqual(firstPlan.due[0].paths, [path]);
    assert.equal((await readRegression({}, new Date("2027-01-11T08:00:00Z"))).due.length, 2);
    assert.equal(regressionPlan([{ ...publications[0], status: "published" }], [], [], now).length, 0);
    const release = { kind: "release", model: "Test", taskId: "seo-improve-models-" + "0".repeat(28),
      actionId: "abc", reportId: "xyz", publishedAt: now.toISOString(), checkedAt: now.toISOString(),
      version: "v3", proof: "a".repeat(64), readback: "d".repeat(64), locales: ["vi"] };
    const scheduled = regressionPlan([], [release], [], now);
    assert.deepEqual(scheduled.map(p => p.days), [7, 14, 28]);
    assert.deepEqual(scheduled[0].paths, ["/vi/models/Test"]);
    const preview = await saveRegression({ report: measurement }, now);
    assert.equal(rows.length, 0);
    const args = { report: measurement, expectedRevision: 0, expectedDigest: preview.digest };
    await assert.rejects(saveRegression({ ...args, expectedDigest: "f".repeat(64) }, now));
    assert.equal((await saveRegression(args, now)).write, true);
    assert.equal((await saveRegression(args, now)).write, false);
    assert.equal(rows.length, 1);
    assert.equal((await readRegression({ key: preview.key }, now)).record.digest, preview.digest);
    assert.equal((await readRegression({}, now)).due.length, 0);
    await assert.rejects(saveRegression({ report: { ...measurement, finalThrough: "2027-01-07" } }, now));
  } finally { Module._load = load; }
});
