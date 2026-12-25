const assert = require("node:assert/strict");
const { test } = require("node:test");
const { dueTasks, websiteTaskAllowed } = require("../scripts/lib/seo-task-due.cjs");
const { isSeoWorkday } = require("../scripts/lib/seo-workday.cjs");

const instant = day => new Date(day + "T10:15:00+08:00");
function task(id, day, patch = {}) {
  return { id, title: id, kind: "blog", pageType: "blog", siteDomain: "flatkey.ai",
    channel: "website", status: "ready", dueAt: day + "T10:00:00+08:00",
    dependencies: [], country: "US", language: "en", ...patch };
}
function snapshot(tasks, patch = {}) {
  return { tasks, workWeek: { overdueTaskIds: tasks.map(row => row.id),
    reviewOrReleaseTaskIds: [], dependencyStatuses: {}, ...patch } };
}

test("public article terminology cannot turn authorized SEO work into a product task", () => {
  const original = task("seo-finding:e3025377cbc1198150348276f92162b56a3f22e608aced9807258f760492b8c8:task", "2026-11-26", {
    title: "vLLM原页优化：补齐EP后端默认值与版本条件", kind: "optimization", pageType: "blog",
    pageUrl: "https://flatkey.ai/blog/vllm-expert-parallel-deployment", dueAt: "2026-11-26T17:00:00+08:00",
  });
  const before = structuredClone(original);
  assert.equal(websiteTaskAllowed(original), true);
  const result = dueTasks(snapshot([original]), "optimization", new Date("2026-11-26T17:15:00+08:00"));
  assert.deepEqual(result.candidates.map(row => row.task.id), [original.id]);
  assert.equal(result.candidates[0].task, original); assert.deepEqual(original, before);
  for (const title of ["API后端兼容性教程", "GA4与LLM代理日志的区别", "不修改埋点的调用排障说明"]) assert.equal(websiteTaskAllowed({ ...original, title }), true);
  for (const patch of [{ channel: "product" }, { channel: "github" },
    { pageUrl: "https://console.flatkey.ai/models" }, { pageUrl: "https://router.flatkey.ai/docs" },
    { pageUrl: "https://flatkey.ai/api/models" }, { pageUrl: "https://flatkey.ai/router/models" },
    { id: "api-paid-success-evidence-20261118" }, { title: "【用户已取消】原技术任务" },
    { siteDomain: "jev-llm.com", pageUrl: "https://jev-llm.com/blog/example" }]) assert.equal(websiteTaskAllowed({ ...original, ...patch }), false);
});
const scopeFixtures = [
  ["blog", {}],
  ["modelfit_blog", { siteDomain: "modelfit.cc" }],
  ["optimization", { kind: "optimization", pageType: "comparison" }],
  ["refresh", { kind: "optimization", pageType: "blog", workClass: "content_refresh" }],
  ["cluster", { kind: "landing", siteDomain: "rackrate.org", pageType: "landing" }],
  ["cluster", { kind: "research", siteDomain: "modelfit.cc", pageType: "tool" }],
];

test("Friday carryover is selected first on Monday without changing the original task", () => {
  const friday = task("friday", "2026-11-20");
  const monday = task("monday", "2026-11-23");
  const future = task("future", "2026-11-24");
  const input = snapshot([monday, future, friday]);
  const original = structuredClone(input);
  const result = dueTasks(input, "blog", instant("2026-11-23"));
  assert.equal(result.asOf, "2026-11-23");
  assert.deepEqual(result.candidates.map(row => row.task.id), ["friday", "monday"]);
  assert.equal(result.candidates[0].reason, "overdue");
  assert.equal(result.candidates[0].task, friday);
  assert.deepEqual(input, original);
});

test("refresh has one queue and never reclassifies original optimization or satellite work", () => {
  const tasks = [
    task("flatkey-refresh", "2026-11-23", { kind: "optimization", workClass: "content_refresh" }),
    task("modelfit-refresh", "2026-11-23", { kind: "optimization", siteDomain: "modelfit.cc", workClass: "content_refresh" }),
    task("original-flatkey", "2026-11-20", { kind: "optimization" }),
    task("original-modelfit", "2026-11-20", { kind: "optimization", siteDomain: "modelfit.cc" }),
    task("rackrate-not-blog", "2026-11-23", { kind: "optimization", siteDomain: "rackrate.org", workClass: "content_refresh" }),
  ];
  const input = snapshot(tasks), before = structuredClone(input);
  assert.deepEqual(dueTasks(input, "refresh", instant("2026-11-23")).candidates.map(row => row.task.id), ["flatkey-refresh", "modelfit-refresh"]);
  assert.deepEqual(dueTasks(input, "optimization", instant("2026-11-23")).candidates.map(row => row.task.id), ["original-flatkey"]);
  assert.deepEqual(dueTasks(input, "cluster", instant("2026-11-23")).candidates.map(row => row.task.id), ["original-modelfit"]);
  assert.deepEqual(input, before);
});

test("all production scopes pause on ordinary weekends and official weekday holidays", () => {
  for (const day of ["2026-11-21", "2026-11-22", "2027-01-01", "2027-02-08"]) {
    assert.equal(isSeoWorkday(instant(day)), false);
    for (const [scope, patch] of scopeFixtures) {
      const input = snapshot([task("delayed", "2026-11-20", patch)]);
      assert.deepEqual(dueTasks(input, scope, instant(day)).candidates, [], `${scope} on ${day}`);
    }
  }
});

test("Flatkey blog follow-ups cannot enqueue sibling translations, while tool pages stay independent",()=>{
 const {websiteTaskAllowed}=require("../scripts/lib/seo-task-due.cjs");
 const a=task("one","2026-12-25",{pageUrl:"https://flatkey.ai/blog/example"});
 assert.equal(websiteTaskAllowed(a),true);
 for(const patch of [{kind:"translation"},{kind:"backfill_translation"},{autoTranslate:true},{translationOf:a.id},{targetLanguages:["en","es"]}]){
   assert.equal(websiteTaskAllowed({...a,...patch}),false);
 }
 assert.equal(websiteTaskAllowed({...a,kind:"translation",sourcePublicationId:"tool",pageType:"tool",pageUrl:"https://flatkey.ai/es/tools/x"}),true);
});

test("makeup weekends do not start overdue production", () => {
  for (const day of ["2026-10-10", "2027-01-31", "2027-05-08"]) {
    assert.equal(isSeoWorkday(instant(day)), false);
    for (const [scope, patch] of scopeFixtures) {
      const input = snapshot([task("delayed", "2026-10-09", patch)]);
      assert.deepEqual(dueTasks(input, scope, instant(day)).candidates.map(row => row.task.id), [], `${scope} on ${day}`);
    }
  }
});

test("a weekday does not bypass future due times, dependencies, approval or paused landing scope", () => {
  const day = "2027-01-29";
  const input = snapshot([
    task("future-day", "2027-02-01"),
    task("future-time", day, { dueAt: day + "T10:16:00+08:00" }),
    task("dependency", day, { dependencies: ["unverified"] }),
    task("review", day, { status: "review_pending" }),
    task("missing-research", day, { status: "researching" }),
    task("allowed", day,{keyword:"allowed",pageUrl:"https://flatkey.ai/blog/allowed"}),
    task("paused-flatkey-landing", day, { kind: "landing", pageType: "landing" }),
    task("product", day, { channel: "product" }),
  ], { reviewOrReleaseTaskIds: ["review"], dependencyStatuses: { unverified: "researching" } });
  assert.deepEqual(dueTasks(input, "blog", instant(day)).candidates,[]);
  input.flatkeyWeeks=[{policy:"locale-workdays-v1",releaseAllowed:false,start:day,end:"2027-02-04",items:[{taskId:"allowed",date:day,original:day,kind:"new",language:"en-US",country:"US"}]}];
  assert.deepEqual(dueTasks(input, "blog", instant(day)).candidates.map(row => row.task.id), ["allowed"]);
  assert.deepEqual(dueTasks(input, "landing", instant(day)).candidates, []);
});

test("weekly growth waits behind normal work and the scanner excludes it after its own business week", () => {
  const boost = task("boost", "2026-11-24", { kind: "optimization", capacityClass: "authorized_weekly_growth_extra" });
  const routine = task("routine", "2026-11-25", { kind: "optimization" });
  const future = task("future", "2026-11-25", { dueAt: "2026-11-25T17:00:00+08:00" });
  assert.deepEqual(dueTasks(snapshot([boost, routine, future]), "optimization", instant("2026-11-25")).candidates.map(row => row.task.id), ["routine"]);
  assert.deepEqual(dueTasks(snapshot([boost, routine]), "optimization", instant("2026-11-25")).candidates.map(row => row.task.id), ["routine", "boost"]);
  assert.deepEqual(dueTasks(snapshot([boost, routine]), "optimization", instant("2026-11-27")).candidates.map(row => row.task.id), ["routine"]);
});

test("Beijing 10:15 is the earliest production claim, even for overdue work", () => {
  const input = snapshot([task("overdue", "2026-11-20")]);
  assert.deepEqual(dueTasks(input, "blog", new Date("2026-11-23T02:14:59.999Z")).candidates, []);
  assert.equal(dueTasks(input, "blog", new Date("2026-11-23T02:15:00.000Z")).candidates.length, 1);
});

test("all supported language and main-market pairs can enter content production", () => {
  const pairs = [
    ["en", "US", "model pricing"], ["es-ES", "ES", "precio del modelo"],
    ["zh-CN", "SG", "模型价格"], ["ja", "JP", "モデル価格"],
    ["pt-BR", "BR", "preço do modelo"], ["fr", "FR", "prix du modèle"],
    ["de", "DE", "Modellpreis"], ["ru", "RU", "цена модели"],
    ["vi", "VN", "giá mô hình"], ["id", "ID", "harga model"],
  ];
  for (const [language, country, keyword] of pairs) {
    const row = task(`${language}-${country}`, "2026-11-25", { language, country, keyword });
    assert.equal(dueTasks(snapshot([row]), "blog", instant("2026-11-25")).candidates.length, 1, `${language}/${country}`);
  }
  for (const [language, country] of [["ja", "US"], ["en", "JP"], ["ko", "KR"]]) {
    const row = task(`${language}-${country}`, "2026-11-25", { language, country, keyword: "model pricing" });
    assert.equal(dueTasks(snapshot([row]), "blog", instant("2026-11-25")).candidates.length, 0, `${language}/${country}`);
  }
});

test("keyword claims use supported language/main-market pairs and keep maintenance checks intact", () => {
  const day = "2026-11-25";
  const rows = [
    task("es", day, { country: "ES", language: "es-ES", keyword: "precios de API" }),
    task("en", day, { country: "US", language: "en", keyword: "API pricing" }),
    task("pt", day, { country: "BR", language: "pt-BR", keyword: "preço API" }),
    task("old-failure", day, { country: "JP", language: "ja", keyword: "料金", status: "failed" }),
    task("hot", day, { country: "DE", language: "de", capacityClass: "authorized_hotspot_extra", keyword: "Preise" }),
    task("legacy-refresh", day, { kind: "optimization", country: "VN", language: "vi", keywordId: "old", workClass: "content_refresh" }),
    task("conflict", day, { language: "en", keyword: "模型价格" }),
    task("no-language", day, { language: null, keywordId: "test" }),
    task("old-optimization", day, { kind: "optimization", country: "FR", language: "fr", keyword: "coût API" }),
    task("old-landing", day, { kind: "landing", country: "FR", language: "fr", workflowContract: "growth-v1.5", keyword: "coût API", dueAt: "2026-11-27T00:00:00+08:00" }),
    task("technical", day, { kind: "technical", country: "JP", language: "ja", keyword: "料金" }),
    task("no-keyword", day, { kind: "optimization", language: "pt-BR", keyword: null }),
    task("legacy-research", day, { kind: "research", country: "CN", language: "zh-CN", siteDomain: "rackrate.org", pageType: "tool", keyword: "接口费用" }),
  ];
  const input = snapshot(rows), before = structuredClone(input);
  const ids = scope => dueTasks(input, scope, instant("2026-11-27")).candidates.map(row => row.task.id);
  assert.deepEqual(ids("blog"), ["en", "es", "old-failure", "pt", "hot"]);
  assert.deepEqual(ids("optimization"), ["no-keyword", "old-optimization", "technical"]);
  assert.deepEqual(ids("refresh"), ["legacy-refresh"]);
  assert.deepEqual(ids("cluster"), []);
  assert.deepEqual(ids("landing"), ["old-landing"]);
  assert.equal(websiteTaskAllowed({ ...rows[2], status: "published" }), true);
  assert.deepEqual(input, before);
});

test("a deferred supported-language task reserves today's production slot", () => {
  const day = "2026-11-25";
  const tasks = [
    task("boost", day, { capacityClass: "authorized_weekly_growth_extra", keyword: "API pricing" }),
    task("old", day, { country: "JP", language: "ja", keyword: "料金", dueAt: day + "T17:00:00+08:00" }),
  ];
  assert.deepEqual(dueTasks(snapshot(tasks), "blog", instant(day)).candidates.map(row => row.task.id), []);
});

test("content production admits all supported languages after task selection", () => {
  const day = "2026-12-16";
  const source = task("source", day, { language: "ja", country: "JP", keyword: "モデルの価格", keywordId: "ja-source",
    pageUrl: "https://flatkey.ai/ja/blog/model-pricing", contentVersion: "v1", status: "drafting" });
  const receipt = { id: "pub", taskId: source.id, siteDomain: source.siteDomain, kind: "source_blog",
    pageUrl: source.pageUrl, language: source.language, country: source.country, keyword: source.keyword,
    contentVersion: source.contentVersion, status: "verified" };
  const work = { kind: "optimization", language: "pt-BR", country: "BR", keyword: "preços da API", keywordId: "k",
    pageUrl: "https://flatkey.ai/pt/blog/api-pricing" };
  const rows = [source, task("sync", day, work), task("links", day, { ...work, workClass: "internal_linking" }),
    task("refresh", day, { ...work, workClass: "content_refresh" }),
    task("new-intent", day, { ...work, changeScope: "search_intent" }),
    task("new-keyword", day, { ...work, kind: "blog", title: "Translation of an existing page" }),
    task("other-task", day, { ...source, id: "other-task" })];
  const input = { ...snapshot(rows), publications: [receipt] };
  const before = structuredClone(input);
  const ids = (scope, data = input) => dueTasks(data, scope, instant(day)).candidates.map(row => row.task.id);
  assert.deepEqual(ids("optimization"), ["links", "new-intent", "sync"]);
  assert.deepEqual(ids("refresh"), ["refresh"]);
  assert.deepEqual(ids("blog"), ["new-keyword", "other-task", "source"]);
  for (const patch of [{ contentVersion: "v2" }, { language: "en" }, { keyword: "changed" }, { kind: "translation" },
    { status: "failed" }, { pageUrl: "https://flatkey.ai/blog/api" }, { siteDomain: "modelfit.cc" }]) {
    assert.deepEqual(ids("blog", { ...input, publications: [{ ...receipt, ...patch }] }),
      ["new-keyword", "other-task", "source"]);
  }
  assert.deepEqual(input, before);
});

test("translation and backfill receipts require a real same-task source even when the translation has a keyword ID", () => {
  const { isSeoKeywordWork, isSeoPageFollowUp } = require("../scripts/lib/seo-keyword-scope.cjs");
  const source = { id: "pub-1", siteDomain: "flatkey.ai", taskId: "blog", kind: "source_blog", status: "verified",
    pageUrl: "https://flatkey.ai/blog/api", language: "en" };
  for (const kind of ["translation", "backfill_translation"]) {
    const translated = { ...source, id: "pub-2", kind, sourcePublicationId: "pub-1", language: "ja", keywordId: "ja-1",
      pageUrl: "https://flatkey.ai/ja/blog/api", keyword: "API 料金" };
    assert.ok(isSeoPageFollowUp(translated, [source]));
    assert.equal(isSeoKeywordWork(translated, [source]), false);
    for (const patch of [{ taskId: "other" }, { id: "wrong" }, { siteDomain: "other.example" }, { status: "unknown" }]) {
      assert.equal(isSeoPageFollowUp(translated, [{ ...source, ...patch }]), false);
    }
  }
  assert.equal(isSeoKeywordWork({ kind: "review", language: "ja", keywordId: "k" }), false);
  assert.ok(isSeoKeywordWork({ kind: "research", language: "ja", keywordId: "k", pageUrl: source.pageUrl }, [source]));
});

test("localized tools keep verified source records without consuming new tool slots", () => {
  const { seoToolLocalizationSource } = require("../scripts/lib/seo-keyword-scope.cjs");
  const day = "2026-12-18";
  const pair = [
    [task("seo-20261224-flatkey-jp-google-search-rank-api-japanese-localization", day, {
      kind: "landing", workflowContract: "growth-v1.5", country: "JP", language: "ja", pageType: "tool",
      keyword: "google 検索 順位 api", keywordId: "cmx05mkn3000vjv07o5syjioj",
      pageUrl: "https://flatkey.ai/ja/tools/google-search-api" }), "https://flatkey.ai/tools/google-search-api"],
    [task("seo-20261224-flatkey-br-web-scraping-api-brazil-localization", day, {
      kind: "landing", workflowContract: "growth-v1.5", country: "BR", language: "pt-BR", pageType: "tool",
      keyword: "web scraping api", keywordId: "cmx05xii40001jw08gb24ggnm",
      pageUrl: "https://flatkey.ai/pt/tools/web-scraping-api" }), "https://flatkey.ai/tools/web-scraping-api"],
  ];
  for (const [row, sourceUrl] of pair) {
    const allowed = (record, workWeek) => dueTasks(snapshot([record], workWeek), "landing", instant(day)).candidates.length;
    assert.equal(seoToolLocalizationSource(row).url, sourceUrl);
    assert.equal(allowed(row), 0);
    assert.equal(allowed(row, { reviewOrReleaseTaskIds: [row.id] }), 0);
    assert.equal(seoToolLocalizationSource({ ...row, id: "other" }), null);
    assert.equal(allowed({ ...row, id: "other" }), 0);
    for (const patch of [{ keywordId: "different" }, { keyword: "new query" }, { country: "US" },
      { pageUrl: "https://flatkey.ai/ja/tools/different" }, { kind: "research" }, { siteDomain: "modelfit.cc" }]) {
      assert.equal(seoToolLocalizationSource({ ...row, ...patch }), null);
      assert.equal(allowed({ ...row, ...patch }), 0);
    }
    assert.equal(allowed({ ...row, dependencies: ["unverified"] }), 0);
    assert.equal(allowed({ ...row, workflowContract: undefined }), 0);
  }
});
