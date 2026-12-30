const { test, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");
const ts = require("typescript");

let tasks, queries;
const prisma = {
  async $queryRaw(query) {
    queries.push(query);
    if (!tasks) throw Error("unavailable");
    return tasks;
  },
};
const originalLoad = Module._load;
Module._load = function (name, parent, ...args) {
  if (name === "server-only") return {};
  if (name === "@/lib/prisma") return { prisma };
  if (name === "./seo-workflow" && parent.filename.endsWith("/services/growth-workspace.ts")) return {};
  return originalLoad.call(this, name.startsWith("@/") ? path.resolve(__dirname, "../src", name.slice(2)) : name, parent, ...args);
};
require.extensions[".ts"] = (m, file) => m._compile(ts.transpileModule(fs.readFileSync(file, "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
}).outputText, file);
const { loadBacklinkTargets } = require("../src/lib/services/backlink-targets.ts");
const spanishBacklinkCore = [{ keyword: "precio de ejemplo", url: "https://flatkey.ai/es/blog/ejemplo", market: "ES", language: "es", core: true, token: true }];
Module._load = originalLoad;

const now = new Date("2026-12-16T04:00:00Z");
const checkedAt = new Date("2026-12-10T12:00:00Z");
const usPricing = "https://flatkey.ai/blog/gemini-api-pricing";
const load = () => loadBacklinkTargets(false, now, spanishBacklinkCore);
beforeEach(() => { tasks = []; queries = []; });

function receipt(keyword, url, rankGroup, region = "US") {
  const [locationCode, languageCode] = region === "ES" ? [2724, "es"] : [2840, "en"];
  return {
    id: "original-task", runId: "original-run", periodKey: "2026-12-01", keyword, checkedAt, providerTaskId: "provider-receipt",
    region, state: "COMPLETE", scope: "SCHEDULED", targetsJson: [{ siteDomain: "flatkey.ai", keywordId: "id", keyword }],
    requestJson: { device: "desktop", depth: 100, location_code: locationCode, language_code: languageCode },
    normalizedJson: { keyword, queryStatus: "EXACT", rankingVerified: true, locationCode, languageCode,
      captureComplete: true, completeDepth: true, organicResults: [{ url, rankGroup }] },
  };
}

test("current overview bindings and Spanish backlink words are available offline without database reads", async () => {
  const { targets, period, warning } = await loadBacklinkTargets(true, now, spanishBacklinkCore);
  assert.equal(queries.length, 0);
  assert.equal(period, "2026-12-01");
  assert.match(warning, /本地预览/);
  assert.match(warning, /洛杉矶时间 2026-12-17 00:00/);
  assert.ok(targets.every(t => t.core && !t.position && t.url.startsWith("https://flatkey.ai/")));
  const us = targets.filter(t => t.market === "US");
  assert.equal(us.length, 16);
  assert.equal(us.find(t => t.keyword === "ai gateway").url, "https://flatkey.ai/gateway");
  assert.equal(us.find(t => t.keyword === "ai api gateway").url, "https://flatkey.ai/blog/ai-api-gateway");
  assert.deepEqual(us.filter(t => t.keyword === "h100 rental").map(t => t.url), ["https://flatkey.ai/compute/gpus/h100"]);
  assert.ok(!us.find(t => t.keyword === "gpu rental prices").token);
  assert.equal(us.filter(t => t.token).length, 4);
  assert.equal(targets.filter(t => t.market === "BR").length, 10);
  const es = targets.filter(t => t.market === "ES");
  assert.deepEqual(es.filter(t => t.keyword === spanishBacklinkCore[0].keyword), spanishBacklinkCore);
  assert.deepEqual(es.filter(t => t.keyword !== spanishBacklinkCore[0].keyword).map(t => [t.keyword, t.url]), [
    ["deepseek sin censura", "https://flatkey.ai/es/models/deepseek-v4.1-1214-uncensored"],
    ["minimax h3 sin censura", "https://flatkey.ai/es/models/minimax-h3-uncensored"],
    ["plataforma de infraestructura de ia", "https://flatkey.ai/es/ai-infrastructure-platform"],
  ]);
  assert.ok(!us.some(t => t.keyword === "uncensored llm api"));
  assert.equal(us.find(t => t.keyword === "deepseek v4.1 flash uncensored api").url, "https://flatkey.ai/models/deepseek-v4.1-1214-uncensored");
  assert.equal(us.find(t => t.keyword === "minimax h3 uncensored api").url, "https://flatkey.ai/models/minimax-h3-uncensored");
  assert.equal(us.find(t => t.keyword === "ai infrastructure platform").url, "https://flatkey.ai/ai-infrastructure-platform");
  assert.doesNotMatch(warning, /西语暂未/);
});

test("confirmed Spanish core loads offline; duplicate private bindings cannot inject rankings", async () => {
  const empty = await loadBacklinkTargets(true, now);
  assert.doesNotMatch(empty.warning, /西语暂未/);
  assert.equal(empty.targets.filter(t => t.market === "ES").length, 3);
  const injected = { ...spanishBacklinkCore[0], position: 1, period: "2026-12-01", evidenceId: "fake", checkedAt: checkedAt.toISOString() };
  const result = await loadBacklinkTargets(false, now, [injected, ...spanishBacklinkCore, { ...injected, url: usPricing }]);
  assert.deepEqual(result.targets.filter(t => t.market === "ES" && t.keyword === injected.keyword), spanishBacklinkCore);
});

test("rank data comes only from matching saved English/Spanish receipts and stays on the actual page", async () => {
  const es = spanishBacklinkCore[0];
  tasks = [
    receipt("ＧＥＭＩＮＩ  API pricing", usPricing + "?utm_source=test", 8),
    receipt("gemini api pricing", usPricing, 5),
    receipt("gemini api pricing", "https://flatkey.ai/pricing", 3),
    receipt("claude api pricing", "https://flatkey.ai/blog/claude-api-pricing", 16),
    receipt(es.keyword, es.url, 10, "ES"),
    receipt("mejor precio de prueba", "https://flatkey.ai/es/blog/prueba", 1, "ES"),
    receipt("price of examples", "https://flatkey.ai/blog/test", 11),
  ];
  const { targets, warning } = await load();
  assert.equal(queries.length, 1);
  assert.match(queries[0].sql, /"SerpMonitorTask".*"SerpMonitorRun"/);
  assert.match(queries[0].sql, /r\."periodKey" = .* t\.region IN \('US', 'ES', 'BR', 'JP'\)/);
  assert.ok(queries[0].values.includes("2026-12-01"));
  assert.ok(queries[0].values.some(v => v instanceof Date && v.toISOString() === "2026-12-03T08:00:00.000Z"));
  assert.doesNotMatch(warning, /读取失败/);
  assert.match(warning, /巴西、日本本期未取得/);
  assert.deepEqual(targets.filter(t => t.keyword === "gemini api pricing").map(t => [t.core, t.position, t.url]), [
    [true, 5, usPricing], [false, 3, "https://flatkey.ai/pricing"],
  ]);
  assert.equal(targets.find(t => t.keyword === "claude api pricing").position, 16);
  assert.deepEqual(targets.filter(t => t.market === "ES" && t.position).map(t => [
    t.core, t.language, t.position, t.checkedAt, t.evidenceId, t.period,
  ]), [[true, "es", 10, checkedAt.toISOString(), "original-task", "2026-12-01"],
       [false, "es", 1, checkedAt.toISOString(), "original-task", "2026-12-01"]]);
  assert.equal(targets.filter(t => !t.core).length, 3);
  assert.equal(targets.find(t=>t.keyword==="price of examples").position,11);
  tasks = [];
  assert.ok((await load()).targets.every(t => !t.position));
});

test("rejects old, premature, corrected, wrong-market, wrong-language and off-site hits and newer misses supersede stale ranks", async () => {
  const valid = receipt("gemini api pricing", usPricing, 4);
  const old = receipt("api cost example", "https://flatkey.ai/a", 2);
  const missed = receipt("api cost example", "https://flatkey.ai/a", 23);
  const incomplete = receipt("gemini api pricing", usPricing, 5);
  missed.checkedAt = incomplete.checkedAt = new Date("2026-12-11T12:00:00Z");
  incomplete.normalizedJson.captureComplete = false;
  const probe = receipt("ai gateway", "https://flatkey.ai/gateway", 2);
  tasks = [valid, incomplete, missed, old,
    { ...probe, periodKey: "2026-11-17" },
    { ...probe, checkedAt: new Date("2026-12-03T07:59:59Z") },
    { ...probe, checkedAt: new Date(now.getTime() + 1) },
    { ...probe, normalizedJson: { ...probe.normalizedJson, queryStatus: "CORRECTED" } },
    { ...probe, requestJson: { ...probe.requestJson, location_code: 2724 } },
    receipt("precio de la api", usPricing, 5, "ES"),
    receipt("price of tokens", "https://flatkey.ai/es/pricing", 3, "ES"),
    receipt("price of tokens", "https://flatkey.ai.es/blog/tokens", 5),
    receipt("flatkey api pricing", "https://flatkey.ai/blog/brand", 3),
  ];
  const result = await load();
  assert.doesNotMatch(result.warning, /读取失败/);
  assert.deepEqual(result.targets.filter(t=>t.position).map(t=>t.keyword),["flatkey api pricing"]);
});

test("switches at the original due time and keeps cores when no receipt exists or the read fails", async () => {
  tasks = [receipt("gemini api pricing", usPricing, 4)];
  const due = await loadBacklinkTargets(false, new Date("2026-12-17T08:00:00Z"), spanishBacklinkCore);
  assert.equal(due.period, "2026-12-15");
  assert.match(due.warning, /美国、西班牙、巴西、日本本期未取得/);
  assert.ok(due.targets.every(t => t.core && !t.position));
  tasks = null;
  const unavailable = await load();
  assert.match(unavailable.warning, /读取失败/);
  assert.deepEqual(unavailable.targets, due.targets);
});

function fullReceipt(keyword, region = "US") {
  const task = receipt(keyword, "https://example.org/1", 1, region);
  task.normalizedJson.organicResults = Array.from({ length: 10 }, (_, i) => ({
    rankGroup: i + 1, url: "https://example.org/post/" + (i + 1),
  })).reverse();
  return task;
}

test("approved brand and category assignments retain their own exact pages beyond the first twenty", async () => {
  const names = ["Flatkey API", "new gateway", "other api"];
  tasks = names.map((keyword, index) => {
    const task = fullReceipt(keyword);
    task.scope = "GROWTH_APPROVED";
    task.queryKey = "US:en:" + keyword.toLowerCase();
    const url = "https://flatkey.ai/blog/topic-" + index;
    task.targetsJson[0].targetUrls = [url];
    task.normalizedJson.organicResults.push({rankGroup:30,url});
    return task;
  });
  const hits = (await load()).targets.filter(t=>!t.core);
  assert.deepEqual(hits.map(t=>[t.keyword,t.brandKeyword,t.categoryKeyword,t.serp.pages.length]), [
    ["Flatkey API",true,false,10],["new gateway",false,true,10]
  ]);
});

test("a Japanese category receipt outside the top twenty counts as coverage but cannot bypass comparison conflicts", async () => {
  const task = fullReceipt("example gateway", "JP");
  const url = "https://flatkey.ai/ja/blog/example";
  task.scope = "GROWTH_APPROVED";
  task.queryKey = "JP:ja:example gateway";
  task.targetsJson[0].targetUrls = [url];
  Object.assign(task.requestJson, {location_code:2392, language_code:"ja"});
  Object.assign(task.normalizedJson, {locationCode:2392, languageCode:"ja"});
  task.normalizedJson.organicResults.push({rankGroup:30, url});
  tasks = [task];
  const result = await load();
  const target = result.targets.find(t => t.keyword === task.keyword);
  assert.equal(target.url, url);
  assert.equal(target.categoryKeyword, true);
  assert.equal(target.position, undefined);
  assert.equal(target.serp.pages.length, 10);
  assert.doesNotMatch(result.warning, /日本/);

  const other = structuredClone(task);
  other.id = "conflicting-task";
  other.normalizedJson.organicResults.shift();
  for (const pair of [[task, other], [other, task]]) {
    tasks = pair;
    const targets = (await load()).targets.filter(t => t.keyword === task.keyword);
    assert.equal(targets.length, 1);
    assert.equal(targets[0].serp, undefined);
  }
});

test("keeps the original positions and Flatkey slots, including an exact ten with no Flatkey ranking or full top 100", async () => {
  const main = fullReceipt("gemini api pricing");
  main.normalizedJson.organicResults.find(x => x.rankGroup === 3).url = usPricing;
  main.normalizedJson.organicResults.push({ rankGroup: 11, url: "https://example.org/post/11" });
  const missing = fullReceipt(spanishBacklinkCore[0].keyword, "ES");
  missing.state = "INCOMPLETE";
  missing.id = "es-original";
  missing.normalizedJson.completeDepth = false;
  missing.targetsJson = [];
  tasks = [main, missing];
  const { targets } = await load();
  assert.match(queries[0].sql, /item->'rankGroup' BETWEEN '1'::jsonb AND '10'::jsonb/);
  const us = targets.find(t => t.keyword === main.keyword);
  assert.equal(us.position, 3);
  assert.equal(us.serp.pages[2].url, usPricing);
  assert.deepEqual(us.serp.pages.map(x => x.position), [1,2,3,4,5,6,7,8,9,10]);
  const es = targets.find(t => t.market === "ES" && t.keyword === missing.keyword);
  assert.equal(es.position, undefined);
  assert.deepEqual(es.serp, {
    period: "2026-12-01", checkedAt: checkedAt.toISOString(), evidenceId: "es-original",
    pages: Array.from({ length: 10 }, (_, i) => ({ position: i + 1, url: "https://example.org/post/" + (i + 1) })),
  });
});

test("withholds the whole comparison for gaps, conflicts, invalid URLs and superseded receipts", async () => {
  const gap = fullReceipt("ai gateway");
  gap.normalizedJson.organicResults[3].rankGroup = 11;
  const conflict = fullReceipt("gemini api pricing");
  conflict.normalizedJson.organicResults.push({ rankGroup: 4, url: "https://example.org/other" });
  const unsafe = fullReceipt("claude api pricing");
  unsafe.normalizedJson.organicResults[0].url = "javascript:alert(1)";
  const earlier = fullReceipt("deepseek api pricing");
  const newer = structuredClone(earlier);
  newer.checkedAt = new Date(earlier.checkedAt.getTime() + 1000);
  newer.normalizedJson.captureComplete = false;
  const corrected = fullReceipt("ai api gateway");
  corrected.normalizedJson.queryStatus = "AUTOCORRECTED";
  const wrong = fullReceipt(spanishBacklinkCore[0].keyword, "ES");
  wrong.requestJson.language_code = "en";
  tasks = [gap, conflict, unsafe, earlier, newer, corrected, wrong];
  const { targets, warning } = await load();
  assert.doesNotMatch(warning, /读取失败/);
  assert.ok(targets.every(t => !t.serp));
});

test("approved main and supplemental published targets recover unknown-language technical words only in their own market", async () => {
  function frozen(keyword, region, scope) {
    const task = fullReceipt(keyword, region);
    task.scope = scope;
    task.queryKey = [region, region === "ES" ? "es-ES" : "en", keyword.toLowerCase()].join(":");
    const prefix = "https://flatkey.ai/" + (region === "ES" ? "es/" : "");
    task.targetsJson[0].targetUrls = [prefix + "blog/original"];
    task.normalizedJson.organicResults.find(x => x.rankGroup === 7).url = prefix + "blog/actual";
    return task;
  }
  const us = frozen("ZXY 700 API", "US", "GROWTH_APPROVED");
  const es = frozen("ZXY 800 API", "ES", "GROWTH_APPROVED_SUPPLEMENT");
  const wrongPage = frozen("ZXY 900 API", "ES", "GROWTH_APPROVED");
  wrongPage.targetsJson[0].targetUrls = ["https://flatkey.ai/blog/en"];
  const wrongKey = frozen("ZXY 600 API", "US", "GROWTH_APPROVED");
  wrongKey.queryKey = "ES:es-ES:zxy 600 api";
  const otherSite = frozen("ZXY 500 API", "US", "GROWTH_APPROVED");
  otherSite.targetsJson[0].siteDomain = "rackrate.org";
  tasks = [us, es, wrongKey, wrongPage, otherSite, frozen("ZXY 400 API", "US", "SCHEDULED")];
  const hits = (await load()).targets.filter(t => !t.core);
  assert.deepEqual(hits.map(t => [t.keyword, t.market, t.url, t.position, t.serp.pages[6].url]), [
    [us.keyword, "US", "https://flatkey.ai/blog/actual", 7, "https://flatkey.ai/blog/actual"],
    [es.keyword, "ES", "https://flatkey.ai/es/blog/actual", 7, "https://flatkey.ai/es/blog/actual"],
  ]);
});
