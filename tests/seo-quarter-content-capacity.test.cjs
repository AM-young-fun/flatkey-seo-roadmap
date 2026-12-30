const { test } = require("node:test");
const assert = require("node:assert/strict");
require("./register-ui-modules.cjs");

const { quarterContentDailyMix, assertQuarterContentCapacity, quarterContentBindingProblem } = require("../src/lib/seo-quarter-content-capacity.ts");
const { workflowPlanSchema } = require("../src/lib/seo-workflow.ts");
const { isSeoWorkday } = require("../src/lib/seo-workday.ts");
const { shiftDay } = require("../src/lib/seo-date-range.ts");
const { GROWTH_LANGUAGES } = require("../src/lib/seo-growth-markets.ts");
const start = "2026-11-27";
const end = "2027-02-05";
const quarterHash = "a".repeat(64);
const satelliteHash = "b".repeat(64);
const now = new Date("2026-11-27T07:00:00Z");
const cutoff = "2026-11-27T07:00:00Z";
const quarterPolicy = { quarterStart: start, quarterEnd: end, quarterPlanHash: quarterHash, satelliteQuarterHash: satelliteHash, historicalBefore: cutoff };

function workdays(start, count = 7) {
  return Array.from({ length: count }, (_, index) => shiftDay(start, index))
    .filter(day => isSeoWorkday(new Date(`${day}T00:00:00+08:00`)));
}

function sample(weekStart = start) {
  const days = workdays(weekStart);
  const api = [...quarterContentDailyMix(start, days).values()].reduce((sum, mix) => sum + mix.api, 0);
  const gap = (date, category, siteDomain, count) => ({ date, category, siteDomain, count, reason: "原词及当地意图证据尚未完成，本名额有实际缺口" });
  const gaps = days.flatMap(date => {
    const types = quarterContentDailyMix(start, days).get(date);
    return [gap(date, "apiBlogs", "flatkey.ai", types.api), gap(date, "gpuBlogs", "flatkey.ai", types.gpu),
      gap(date, "modelFitBlogs", "modelfit.cc", 5), gap(date, "contentRefreshPages", "flatkey.ai", 5)];
  });
  const landings = days.length + Math.min(2, days.length);
  gaps.push(gap(days[0], "landing", "flatkey.ai", 2), gap(days[0], "clusterLanding", "rackrate.org", landings));
  const targets = {
    cadence: "growth", executionRange: { start: weekStart, end: shiftDay(weekStart, 6) },
    landing: 2, clusterLanding: landings, apiBlogs: api, gpuBlogs: days.length * 5 - api,
    optimizedPages: 0, maintenanceVersion: "seo-maintenance-v2", contentRefreshPages: days.length * 5,
    blogLanguages: Object.fromEntries(GROWTH_LANGUAGES.map(language => [language, language === "en" ? 3 * days.length : language === "es-ES" ? 2 * days.length : 0])),
  };
  const plan = { id: "next-week-plan-" + weekStart, weekStart: shiftDay(weekStart, 3), status: "scheduled", title: "季度内容原计划",
    quarterlyContent: quarterPolicy, taskIds: [], owner: "Codex SEO", preparedAt: cutoff, reviewedAt: null, reviewedBy: null, targets, gaps,
    evidence: [{ label: "真实排期准备回执", artifact: "/tmp/source.json", observedAt: cutoff }], notes: "" };
  return { plan, days };
}

const task = (id, date, values) => ({ kind: "task", record: {
  id, siteDomain: "flatkey.ai", kind: "blog", business: "API", country: "US", language: "en",
  keyword: "keyword " + id, dueAt: `${date}T17:45:00+08:00`, pageUrl: "https://flatkey.ai/blog/" + id, status: "ready", ...values,
} });
function fill(plan, date, category, rows) {
  plan.taskIds.push(...rows.map(row => row.record.id));
  const gap = plan.gaps.find(item => item.date === date && item.category === category);
  gap.count -= rows.length;
  plan.gaps = plan.gaps.filter(item => item.count > 0);
}

test("49 weekdays excluding holidays and makeup weekends yield 122 API and 123 GPU sources", () => {
  const dates = workdays(start, 71);
  const mix = [...quarterContentDailyMix(start, dates).values()];
  assert.equal(dates.length, 49);
  assert.ok(!dates.includes("2027-01-01") && !dates.includes("2027-01-31"));
  assert.ok(dates.every(day => [1, 2, 3, 4, 5].includes(new Date(day).getUTCDay())));
  assert.equal(mix.reduce((sum, item) => sum + item.api, 0), 122);
  assert.equal(mix.reduce((sum, item) => sum + item.gpu, 0), 123);
  for (const [week, count, total] of [[start, 5, 84], ["2027-01-01", 4, 68], ["2027-01-29", 5, 84]]) {
    const { plan, days } = sample(week);
    assert.equal(days.length, count);
    assert.equal(plan.gaps.reduce((sum, gap) => sum + gap.count, 0), total);
    assert.ok(workflowPlanSchema.safeParse(plan).success);
    assert.doesNotThrow(() => assertQuarterContentCapacity(plan, undefined, [], days, now));
  }
});

test("an unrelated plan edit preserves only the exact approved December budget",()=>{
  const {assertGrowthPlan}=require("../src/lib/seo-growth-plan.ts");
  const {plan,days}=sample("2026-12-25");
  const old=quarterContentDailyMix(start,days,true,true);
  for(const gap of plan.gaps){
    if(gap.category==="apiBlogs")gap.count=old.get(gap.date).api;
    if(gap.category==="gpuBlogs")gap.count=old.get(gap.date).gpu;
    if(gap.category==="contentRefreshPages")gap.count=6;
  }
  const apiBlogs=[...old.values()].reduce((total,row)=>total+row.api,0);
  Object.assign(plan.targets,{apiBlogs,gpuBlogs:15-apiBlogs,contentRefreshPages:30,
    blogLanguages:Object.fromEntries(GROWTH_LANGUAGES.map(lang=>[lang,["en","es-ES","pt-BR"].includes(lang)?5:0]))});
  const previous=structuredClone(plan);
  const changed={...plan,notes:"reference"};
  assert.doesNotThrow(()=>assertGrowthPlan(changed,previous,[],now));
  assert.deepEqual(plan,previous);
  for(const patch of [{id:"different"},{status:"reviewed"},{taskIds:["extra"]},{gaps:plan.gaps.slice(1)}])
    assert.throws(()=>assertGrowthPlan({...changed,...patch},previous,[],now),{code:"flatkey_locale_targets"});
  assert.throws(()=>assertGrowthPlan(plan,undefined,[],now),{code:"flatkey_locale_targets"});
});

for(const week of ["2026-12-25","2027-01-01"])test(week+" growth plans require four local originals and six refreshes with no separate GPU ceiling", () => {
  const { assertGrowthPlan } = require("../src/lib/seo-growth-plan.ts");
  const { plan, days } = sample(week);
  const languages = { US: "en", ES: "es-ES", BR: "pt-BR", JP: "ja" };
  const originals = Object.entries(languages).map(([country, language]) => {
    const id = "original-" + country.toLowerCase();
    const prefix = country === "US" ? "" : "/" + language.slice(0, 2);
    return task(id, days[0], { country, language, wordLanguage: language.slice(0, 2),
      keyword: country === "JP" ? "API 料金" : id, pageUrl: "https://flatkey.ai" + prefix + "/blog/" + id });
  });
  const targets = plan.targets;
  Object.assign(targets, { apiBlogs: 4 * days.length, gpuBlogs: 0, contentRefreshPages: 6 * days.length,
    blogLanguages: Object.fromEntries(GROWTH_LANGUAGES.map(lang => [lang, Object.values(languages).includes(lang) ? days.length : 0])) });
  plan.gaps = plan.gaps.filter(gap => gap.category !== "gpuBlogs");
  for (const gap of plan.gaps) {
    if (gap.category === "apiBlogs") gap.count = 4;
    if (gap.category === "contentRefreshPages") gap.count = 6;
  }
  fill(plan, days[0], "apiBlogs", originals);
  const check = (rows = originals) => assertGrowthPlan({ ...plan, taskIds: rows.map(row => row.record.id) }, undefined, rows, now);
  assert.ok(workflowPlanSchema.safeParse(plan).success);
  assert.doesNotThrow(() => check());
  targets.blogLanguages.ja--;
  targets.blogLanguages.en++;
  assert.throws(() => check(), { code: "flatkey_locale_targets" });
  targets.blogLanguages.ja++;
  targets.blogLanguages.en--;
  targets.contentRefreshPages--;
  assert.throws(() => check(), { code: "flatkey_refresh_targets" });
  targets.contentRefreshPages++;
  const jpExtra = id => task(id, days[0], { country: "JP", language: "ja", wordLanguage: "ja",
    keyword: "料金 " + id, pageUrl: "https://flatkey.ai/ja/blog/" + id, capacityClass: "authorized_hotspot_extra" });
  const extras = week==="2026-12-25" ? [jpExtra("first")] : [jpExtra("first"), jpExtra("second")];
  assert.doesNotThrow(() => check([...originals, ...extras]));
  assert.throws(() => check([...originals, ...extras, jpExtra("overflow")]), { code: "flatkey_locale_capacity" });
  for (const row of originals.slice(0, 3)) row.record.business = "GPU";
  targets.apiBlogs -= 3;
  targets.gpuBlogs = 3;
  assert.doesNotThrow(() => check());
  extras[0].record.keyword = "クラウドGPU料金";
  assert.doesNotThrow(() => check([...originals, extras[0]]));
  targets.apiBlogs--;
  targets.gpuBlogs++;
  originals[3].record.business = "GPU";
  assert.doesNotThrow(() => check());
  targets.gpuBlogs++;
  assert.throws(() => check(), { code: "growth_plan_capacity" });
});

test("five US ModelFit blogs and five historical Flatkey rewrites use separate capacity from new API blogs and extras", () => {
  const { plan, days } = sample();
  const date = days[0];
  const blogs = Array.from({ length: 5 }, (_, i) => task("model-" + i, date, { siteDomain: "modelfit.cc" }));
  const originals = Array.from({ length: 5 }, (_, i) => task("old-" + i, date, { kind: "optimization", workClass: "content_refresh",
    maintenance: { refresh: { originalPublishedAt: "2026-09-01T06:00:00Z" } } }));
  const extra = task("real-extra", date, { capacityClass: "authorized_weekly_growth_extra" });
  const api = task("new-api", date, {});
  fill(plan, date, "apiBlogs", [api]);
  fill(plan, date, "modelFitBlogs", blogs);
  fill(plan, date, "contentRefreshPages", originals);
  plan.taskIds.push(extra.record.id);
  const all = [...blogs, ...originals, api, extra];
  assert.doesNotThrow(() => assertQuarterContentCapacity(plan, undefined, all, days, now));
  originals[0].record.maintenance.refresh.originalPublishedAt = cutoff;
  assert.throws(() => assertQuarterContentCapacity(plan, undefined, all, days, now), { code: "quarter_content_refresh_history" });
  originals[0].record.maintenance.refresh.originalPublishedAt = "2026-09-01T06:00:00Z";
  originals[1].record.pageUrl = originals[0].record.pageUrl + "/";
  assert.throws(() => assertQuarterContentCapacity(plan, undefined, all, days, now), { code: "quarter_content_duplicate_refresh" });
});

test("authorized same-week catch-up uses recorded historical vacancies and preserves today's scheduled capacity", () => {
  const { plan: original, days } = sample();
  const today = days[1];
  const current = new Date(`${today}T15:00:00+08:00`);
  const todayRows = Array.from({ length: 5 }, (_, index) => task(`routine-${index}`, today, { siteDomain: "modelfit.cc" }));
  fill(original, today, "modelFitBlogs", todayRows);
  const plan = structuredClone(original);
  const catchUpRows = [task("catch-up-gpu", today, { business: "GPU" }), task("catch-up-modelfit", today, { siteDomain: "modelfit.cc" })];
  fill(plan, start, "gpuBlogs", [catchUpRows[0]]);
  fill(plan, start, "modelFitBlogs", [catchUpRows[1]]);
  const authorization = { label: "用户授权原空位当天补做", artifact: "/tmp/user-authorization.json", observedAt: current.toISOString() };
  plan.catchUpDeliveries = catchUpRows.map(row => ({ taskId: row.record.id, originalDate: start, authorization }));
  const all = [...todayRows, ...catchUpRows, { kind: "plan", record: original }];
  assert.ok(workflowPlanSchema.safeParse(plan).success);
  assert.doesNotThrow(() => assertQuarterContentCapacity(plan, original, all, days, current));

  const withoutAuthorization = { ...plan, catchUpDeliveries: undefined };
  assert.throws(() => assertQuarterContentCapacity(withoutAuthorization, original, all, days, current), { code: "quarter_content_daily_gaps" });
  const restored = { ...plan, gaps: [...plan.gaps, { ...original.gaps.find(gap => gap.date === start && gap.category === "gpuBlogs"), count: 1 }] };
  assert.throws(() => assertQuarterContentCapacity(restored, original, all, days, current), { code: "quarter_catch_up_gap" });
  const overlapping = { ...plan, catchUpDeliveries: [...plan.catchUpDeliveries, plan.catchUpDeliveries[0]] };
  assert.throws(() => assertQuarterContentCapacity(overlapping, original, all, days, current), { code: "quarter_catch_up_identity" });
  const badDate = { ...plan, catchUpDeliveries: [...plan.catchUpDeliveries.slice(0, 1), { ...plan.catchUpDeliveries[1], originalDate: today }] };
  assert.throws(() => assertQuarterContentCapacity(badDate, original, all, days, current), { code: "quarter_catch_up_scope" });
  assert.throws(() => assertQuarterContentCapacity(plan, original, all, days, new Date(`${today}T18:00:00+08:00`)), { code: "quarter_content_past_slot" });

  const after = all.map(row => row.kind === "plan" ? { kind: "plan", record: plan } : row);
  assert.doesNotThrow(() => assertQuarterContentCapacity(plan, plan, after, days, new Date(`${days[2]}T09:00:00+08:00`)));
  assert.throws(() => assertQuarterContentCapacity(withoutAuthorization, plan, after, days, current), { code: "quarter_catch_up_identity" });
});

test("a plan uses exact frozen hashes, preserves legacy commitments, and does not create new routine optimizations", () => {
  const { plan, days } = sample();
  const date = days[0];
  const opt = task("legacy-opt", date, { kind: "optimization" });
  const previous = { ...plan, quarterlyContent: undefined, taskIds: [opt.record.id] };
  plan.taskIds.push(opt.record.id);
  assert.doesNotThrow(() => assertQuarterContentCapacity(plan, previous, [opt, { kind: "plan", record: previous }], days, now));
  assert.throws(() => assertQuarterContentCapacity(plan, undefined, [opt], days, now), { code: "quarter_content_scope" });
  const strategy = { baseline: { planHash: quarterHash }, quarterPlanning: { hash: quarterHash,
    approval: { hash: quarterHash }, plan: { executionStart: start, executionEnd: end } },
  satelliteQuarter: { baselinePlanHash: quarterHash, selectionHash: satelliteHash } };
  assert.equal(quarterContentBindingProblem(plan, strategy, now), null);
  assert.match(quarterContentBindingProblem(plan, { ...strategy, baseline: { planHash: "c".repeat(64) } }, now), /已审批冻结/);
});

test("49 workdays provide 265 Flatkey slots and new keyword assignments are limited to English and Spanish", () => {
  const { CLOSEOUT_MARKET_POLICY, closeoutBusinessWeeks, closeoutMarketTargets, closeoutTrafficMilestones } = require("../src/lib/seo-quarter-targets.ts");
  const weeks = closeoutBusinessWeeks();
  assert.equal(weeks.length, 10);
  assert.deepEqual(weeks.flatMap(week => week.dates), workdays(start, 71));
  assert.deepEqual(weeks.at(-1).dates, ["2027-01-29", "2027-02-01", "2027-02-02", "2027-02-03", "2027-02-04"]);
  assert.equal(weeks.reduce((sum, week) => sum + week.flatkeyBlogs + week.flatkeyLandings, 0), 265);
  assert.equal(weeks.reduce((sum, week) => sum + week.newKeywords + week.refreshes, 0), 824);
  assert.equal(weeks.reduce((sum, week) => sum + week.newKeywords, 0), 579);
  // Historical market splits are still reproducible for the frozen 270-slot plan.
  assert.deepEqual(closeoutMarketTargets(270).map(row => row.target), [95, 67, 49, 32, 9, 7, 5, 3, 3]);
  assert.deepEqual(closeoutTrafficMilestones.at(-1), { start: "2027-01-28", end: "2027-02-03", target: 1075 });
  const { plan, days } = sample();
  plan.quarterlyContent = { ...plan.quarterlyContent, marketPolicy: CLOSEOUT_MARKET_POLICY };
  const english = task("en", days[0], { keyword: "api pricing" });
  const spanish = task("es", days[0], { country: "ES", language: "es-ES", keyword: "precios de API" });
  fill(plan, days[0], "apiBlogs", [english, spanish]);
  assert.doesNotThrow(() => assertQuarterContentCapacity(plan, undefined, [english, spanish], days, now));
  const legacy = task("es", days[0], { country: "BR", language: "pt-BR", keyword: "preço da API" });
  assert.throws(() => assertQuarterContentCapacity(plan, undefined, [english, legacy], days, now), { code: "keyword_language_scope" });
  const committed = structuredClone(plan);
  const before = structuredClone(legacy);
  assert.doesNotThrow(() => assertQuarterContentCapacity(plan, committed, [english, legacy, { kind: "plan", record: committed }], days, now));
  assert.deepEqual(legacy, before);
});

test("core keyword snapshots require the fixed query, market, page and full window", () => {
  const { coreKeywordArchiveSchema } = require("../src/lib/seo-core-keyword-evidence.ts");
  const { closeoutCoreKeywords, CLOSEOUT_CORE_BASELINE } = require("../src/lib/seo-quarter-targets.ts");
  const rows = closeoutCoreKeywords.map(({ keyword, country, language, path }) => ({
    keyword, country, language, url: "https://flatkey.ai" + path, clicks: null, impressions: null,
  }));
  const snapshot = { ...CLOSEOUT_CORE_BASELINE, source: "gsc-search-analytics-final", property: "sc-domain:flatkey.ai",
    observedAt: "2026-11-27T08:00:00Z", sourceHash: "c".repeat(64), rows };
  assert.ok(coreKeywordArchiveSchema.safeParse(snapshot).success);
  assert.ok(!coreKeywordArchiveSchema.safeParse({ ...snapshot, end: "2026-11-25" }).success);
  assert.ok(!coreKeywordArchiveSchema.safeParse({ ...snapshot, rows: [...rows.slice(1), rows[1]] }).success);
  rows[0] = { ...rows[0], clicks: 0, impressions: 46 };
  assert.ok(coreKeywordArchiveSchema.safeParse(snapshot).success);
  rows[0].url = "https://example.com";
  assert.ok(!coreKeywordArchiveSchema.safeParse(snapshot).success);
});
