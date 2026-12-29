"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
require("./register-ui-modules.cjs");
require.extensions[".css"] = m => { m.exports = {}; };
const { modelPages, modelEffects, modelSearchDates } = require("../src/lib/model-details.ts");
const { ModelDirectory } = require("../src/components/ModelDetailsPage.tsx");
const { createElement } = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
const { shiftDay } = require("../src/lib/seo-date-range.ts");

const now = new Date("2026-12-15T20:00:00Z");
const site = "https://flatkey.ai";
const path = "/de/models/MiniMax-M4";
const url = site + path;
const day = "2026-11-01";
const publishedAt = "2026-11-02T07:30:00Z";
const verifiedAt = "2026-11-02T08:00:00Z";
const evidence = [{ label: "production" }];
const release = {
  id: "de-v2", siteDomain: "flatkey.ai", pageUrl: url, language: "de", taskId: "task-de",
  kind: "optimization", status: "verified", contentVersion: "v2", publishedAt, verifiedAt, verificationRecordedAt: verifiedAt,
  evidence, liveCheck: { checkedAt: verifiedAt, httpStatus: 200, canonicalUrl: url, language: "de",
    contentVersion: "v2", contentMatched: true, linksChecked: true, sourceReceipt: "readback", evidence },
};
const workflow = {
  tasks: [], approvals: [], publications: [release],
  optimizations: [{ ...release, changes: [{ publicationId: release.id, contentVersion: "v2", description: "补充调用示例", evidence }] }],
};
const panel = { kind: "retirements", rows: [
  { kind: "model", path, language: "de", phase: "monitor", views: 1, clicks: null },
  { kind: "model", path: "/models/MiniMax-M4", language: "en", phase: "monitor", views: 10 },
  { kind: "blog", path: "/blog/news", language: "en" },
]};
function pages(source = workflow) {
  return modelPages(panel, [], source, now);
}

test("daily inventory and quality are locale-specific and never create publication credit", () => {
  const {signalSchema}=require("../src/lib/seo-signals.ts");
  const observedAt="2026-12-15T07:30:00Z";
  const report=signalSchema.parse({channel:"model-quality",site:"flatkey.ai",day:"2026-12-15",
    observedAt,source:"a".repeat(64),releaseAllowed:false,inventory:[["MiniMax-M4",["en","de","ja"]]],
    checks:[{model:"MiniMax-M4",locale:"en",checkedAt:observedAt,proof:"b".repeat(64),issues:[]}],
    revisions:[{model:"MiniMax-M4",revision:2,documentHash:"c".repeat(64),checkedAt:observedAt,withdrawn:false}]});
  const rows=modelPages(panel,[],workflow,now,[],[],report);
  assert.equal(rows.length,3);
  const en=rows.find(r=>r.language==="en"),ja=rows.find(r=>r.language==="ja");
  assert.equal(en.verified,false);
  assert.equal(en.quality.check.issues.length,0);
  assert.equal(ja.quality.check,undefined);
  assert.equal(ja.quality.revision.revision,2);
  assert.equal(ja.views,null);
  assert.equal(rows.find(r=>r.language==="de").verified,true);
  assert.equal(modelPages(null,[],null,new Date("2026-12-14"),[],[],report).length,0);
  assert.equal(signalSchema.safeParse({...report,checks:[...report.checks,...report.checks]}).success,false);
  assert.equal(signalSchema.safeParse({...report,inventory:[["prompts",["en"]]]}).success,false);
  const {advanceSignal}=require("../src/lib/seo-signals.ts");
  const sameDay=new Date("2026-12-15T08:00:00Z");
  const stored=advanceSignal(null,{report,expectedRevision:0},sameDay);
  const next={...report,source:"d".repeat(64),reviewed:[["MiniMax-M4",["ja"]]],findings:[]};
  assert.equal(advanceSignal(stored,{report:next,expectedRevision:1},sameDay).revision,2);
  assert.throws(()=>advanceSignal(stored,{report:{...next,checks:[]},expectedRevision:1},sameDay),/source_conflict/);
  assert.throws(()=>advanceSignal(stored,{report:{...next,revisions:[]},expectedRevision:1},sameDay),/source_conflict/);
  const action={model:"MiniMax-M4",taskId:"original-task",reportId:"original-report",actionId:"original-action"};
  const check={...report.checks[0],issues:["missing_title"]};
  const problem={...report,checks:[check],actions:[action],reviewed:[["MiniMax-M4",["de"]]],
    findings:[{model:"MiniMax-M4",locale:"de",issues:["missing_title"]}]};
  const prior=advanceSignal(null,{report:problem,expectedRevision:0},sameDay);
  const revise=patch=>advanceSignal(prior,{expectedRevision:1,report:{...problem,
    observedAt:"2026-12-15T07:45:00Z",source:"e".repeat(64),...patch}},sameDay);
  const fixed={...check,issues:[],checkedAt:"2026-12-15T07:40:00Z",proof:"d".repeat(64)};
  for(const patch of [{checks:[{...check,issues:[]}]},{checks:[{...fixed,checkedAt:check.checkedAt}]},
    {checks:[{...fixed,proof:check.proof}]},{actions:[]},{actions:[{...action,taskId:"different"}]},{findings:[]},
    {checks:[fixed],actions:[]},{checks:[],reviewed:[["MiniMax-M4",["de","en"]]],actions:[]}])
    assert.throws(()=>revise(patch),/source_conflict/);
  assert.equal(revise({checks:[fixed]}).report.checks[0].issues.length,0);
  assert.equal(revise({checks:[check,{...fixed,locale:"de"}],reviewed:[],findings:[]}).revision,2);
  const html=renderToStaticMarkup(createElement(ModelDirectory,{data:{pages:modelEffects(rows,[],now),qualityAt:observedAt}}));
  assert.match(html,/页面检查通过/);
  assert.match(html,/待检查/);
  assert.match(html,/详情 MCP 第 2 版/);
  assert.match(html,/https:\/\/flatkey.ai\/ja\/models\/MiniMax-M4/);
});
function report(date, clicks = 1) {
  return { kind: "gsc-pages", complete: true, date, property: "sc-domain:flatkey.ai",
    observedAt: "2026-12-10T18:00:00Z", rows: [{ url, clicks, impressions: clicks * 3, position: 1 }] };
}

test("traffic, review jobs and sibling languages cannot establish a release", () => {
  const rows = modelPages(panel, [url, site + "/models/prompts", site + "/models", site + "/es/models/MiniMax-M4"], {
    ...workflow, tasks: [{ id: "review", siteDomain: "flatkey.ai", pageUrl: site + "/models/MiniMax-M4",
      loopWork: { group: "models" }, status: "verified" }],
  }, now);
  assert.equal(rows.length, 3);
  assert.equal(rows.find(r => r.language === "de").change.summary, "补充调用示例");
  for (const row of rows.filter(r => r.language !== "de")) {
    assert.equal(row.progress, "unknown");
    assert.equal(row.change, null);
  }
  for (const patch of [
    { language: "en" }, { pageUrl: url.toLowerCase() }, { verificationRecordedAt: null },
    { liveCheck: { ...release.liveCheck, canonicalUrl: site + "/models/MiniMax-M4" } },
    { liveCheck: { ...release.liveCheck, contentVersion: "v1" } },
    { status: "published" }, { status: "failed" },
  ]) {
    const rows = pages({ ...workflow, publications: [{ ...release, ...patch }] });
    assert.equal(rows[0].verified, false);
    assert.deepEqual(modelSearchDates(rows, now), []);
  }
});

test("latest version, exact LA windows, launch-day exclusion and real zero totals", () => {
  const rows = pages({ ...workflow, publications: [release, { ...release, id: "older",
    contentVersion: "v1", publishedAt: "2026-10-20T14:00:00Z" }] });
  const dates = modelSearchDates(rows, now);
  assert.equal(dates.length, 56);
  assert.ok(!dates.includes(day));
  assert.equal(rows[0].change.day, day);
  const input = dates.map(date => report(date, date < day ? 0 : 2));
  const result = modelEffects(rows, [...input, report(day, 900)], now);
  for (const effect of result[0].effects) {
    assert.equal(effect.before.start, shiftDay(day, -effect.days));
    assert.equal(effect.after.end, shiftDay(day, effect.days));
    assert.deepEqual(effect.before.totals, { clicks: 0, impressions: 0 });
    assert.deepEqual(effect.after.totals, { clicks: effect.days * 2, impressions: effect.days * 6 });
  }
  assert.deepEqual(result[0].effects[0].overlap, []);
  assert.deepEqual(result[0].effects[1].overlap, ["2026-10-20"]);
  assert.equal(result[1].effects.length, 0);
  const html = renderToStaticMarkup(createElement(ModelDirectory, {
    data: { pages: result, unavailable: [], window: null, snapshot: null },
  }));
  assert.match(html, /上线已核验/);
  assert.match(html, /点击 \+14 · 展示 \+42/);
  assert.match(html, /发布重叠/);
  assert.match(html, /无已核实发布日期/);
});

test("missing report, missing URL, partial and foreign market rows never contribute zeros", () => {
  const rows = pages();
  const dates = modelSearchDates(rows, now);
  const input = dates.map(date => report(date));
  const after = dates.indexOf("2026-11-02");
  input[after].rows = [{ ...input[after].rows[0], url: site + "/models/MiniMax-M4" }];
  input[after + 1].country = "DE";
  input[after + 2].complete = false;
  input[after + 3].property = "https://www.flatkey.ai/";
  const result = modelEffects(rows, input, now)[0];
  for (const effect of result.effects) {
    assert.equal(effect.after.totals, null);
    assert.deepEqual(effect.after.gaps.incomplete, ["2026-11-02"]);
    assert.deepEqual(effect.after.gaps.missing, ["2026-11-03", "2026-11-04", "2026-11-05"]);
  }
  const early = modelEffects(rows, [], new Date("2026-11-04T01:00:00Z"))[0].effects[0];
  assert.equal(early.after.gaps.pending[0], "2026-11-03");
  assert.equal(early.after.totals, null);
});

test("archived workbench proof preserves the original observation cohort and partial reviews", () => {
  const { signalSchema, advanceSignal } = require("../src/lib/seo-signals.ts");
  const identity = {
    path: "/models/MiniMax-M4", taskId: "seo-improve-models-" + "a".repeat(28),
    actionId: "b".repeat(22), reportId: "seo-loop-20261102-models",
    locales: ["en","zh","ja","de","fr","ru","pt","es","id","vi"],
    checkedAt: verifiedAt, proof: "c".repeat(64),
  };
  const change = {
    ...identity, cohort: "retained-13",
    release: { version: "d".repeat(40), run: 100, publishedAt },
    baseline: { version: "e".repeat(40), run: 99, publishedAt: "2026-11-01T06:00:00Z" },
  };
  const review = { ...identity, path: "/models/second", taskId: "seo-improve-models-" + "f".repeat(28),
    locales: ["en"], gaps: ["production_readback"] };
  const source = { channel: "model-evidence", day: "2026-12-16", source: "f".repeat(64),
    observedAt: now.toISOString(), site: "flatkey.ai", releaseAllowed: false, releases: [change], reviews: [review] };
  const saved = advanceSignal(null, { expectedRevision: 0, report: source }, now);
  assert.throws(() => advanceSignal(saved, { expectedRevision: 1, report: { ...source, source: "0".repeat(64) } }, now));
  assert.equal(signalSchema.safeParse({ ...source, releases: [{ ...change, locales: ["de"] }] }).success, false);
  const rows = modelPages(panel, [site + review.path, site + "/es" + review.path], null, now, [saved.report]);
  const result = modelEffects(rows, [], now);
  const de = result.find(r => r.path === path);
  assert.equal(result.filter(r => r.historical).length, 8);
  assert.equal(result.filter(r => !r.historical).length, 4);
  assert.equal(result.find(r => r.path === "/es/models/MiniMax-M4").change.version, change.release.version);
  assert.equal(result.find(r => r.path === "/es/models/MiniMax-M4").historical, true);
  assert.equal(de.progress, "verified");
  assert.equal(de.change.day, day);
  assert.equal(de.effects[0].before.end, "2026-10-30");
  assert.deepEqual(de.effects[0].overlap, [day]);
  assert.equal(result.find(r => r.path === review.path).progress, "review");
  assert.equal(result.find(r => r.path === "/es" + review.path).progress, "unknown");
  const html = renderToStaticMarkup(createElement(ModelDirectory, {
    data: { pages: result, unavailable: [], window: null, snapshot: null },
  }));
  assert.match(html, /历史核验记录/);
  assert.doesNotMatch(html, /\/es\/models\/MiniMax-M4/);
  assert.match(html, /Playground/);
  assert.match(html, /缺少生产环境回读/);
  assert.match(html, /发布重叠/);
});

test("native windows preserve daily gaps, reject conflicting totals and never borrow sibling rows", () => {
  const { signalSchema, signalDigest, matchesModelSearch } = require("../src/lib/seo-signals.ts");
  const base = { day: "2026-12-16", observedAt: now.toISOString(), site: "flatkey.ai", releaseAllowed: false };
  const anchor = signalSchema.parse({ ...base, channel: "model-evidence", source: "a".repeat(64), reviews: [],
    releases: [{ path: "/models/MiniMax-M4", taskId: "seo-improve-models-" + "b".repeat(28),
      actionId: "c".repeat(22), reportId: "seo-loop-20261102-models", checkedAt: verifiedAt,
      locales: ["en","zh","ja","de","fr","ru","pt","es","id","vi"], proof: "d".repeat(64),
      cohort: "retained-13", release: { version: "d".repeat(40), run: 100, publishedAt },
      baseline: { version: "e".repeat(40), run: 99, publishedAt: "2026-11-01T06:00:00Z" } }] });
  const pages = modelPages(panel, [], null, now, [anchor]);
  const period = (start, clicks, id) => ({ start, end: shiftDay(start, 6), source: id.repeat(64),
    clicks, impressions: 10, rows: [{ path, clicks, impressions: 10 }] });
  const sample = signalSchema.parse({ ...base, channel: "model-gsc", source: "1".repeat(64),
    evidenceDay: anchor.day, evidenceDigest: signalDigest(anchor), property: "sc-domain:flatkey.ai",
    search: "web", market: "all", windows: [
      { cohort: "retained-13", launch: "2026-10-31", days: 7,
        before: period("2026-10-24", 0, "2"), after: period("2026-11-01", 1, "3") },
      { cohort: "all", launch: day, days: 7,
        before: period("2026-10-25", 0, "4"), after: period("2026-11-02", 2, "5") },
    ] });
  const compare = (observations = []) => modelEffects(pages, observations, now, [sample], [anchor]);
  const results = compare();
  const de = results.find(r => r.path === path);
  assert.equal(de.effects[0].before.totals.clicks, 0);
  assert.equal(de.effects[0].before.gaps.missing.length, 7);
  assert.equal(de.effects[0].after.totals.clicks, 1);
  assert.equal(de.latestEffects[0].after.totals.clicks, 2);
  assert.deepEqual(de.latestEffects[0].overlap, ["2026-10-31"]);
  assert.equal(de.effects[1].before.totals, null);
  assert.equal(results.find(r => r.language === "en").effects[0].after.totals, null);
  assert.equal(compare([report("2026-10-27")]).find(r => r.path === path).effects[0].before.conflict, true);
  assert.equal(matchesModelSearch({ ...sample, evidenceDigest: "6".repeat(64) }, anchor), false);
  assert.equal(signalSchema.safeParse({ ...sample, market: "US" }).success, false);
  sample.windows[0].before.rows[0].impressions++;
  assert.equal(signalSchema.safeParse(sample).success, false);
});
