const { test } = require("node:test");
const assert = require("node:assert/strict");
require("./register-ui-modules.cjs");
const { mergeTrafficSummaryDay, closedTrafficSummaryDay, trafficSummaryDaySchema, trafficSummaryTrendDay, TRAFFIC_SUMMARY_MODULES } = require("../src/lib/seo-traffic-summary.ts");
const { trafficJobs, trafficPeriodJobs, trafficChannelJobs, trafficDetailJobs, verifyTrafficJob } = require("../scripts/server-seo-traffic-summary.cjs");
const { PILLAR_PAGE_GROUPS } = require("../src/lib/weekly-page-visitors.ts");
const { DAILY_SEO_PAGE_GROUPS } = require("../src/lib/daily-seo-page-groups.ts");
const { FLATKEY_ENTRY_HOSTS } = require("../src/lib/ga4-host-scope.ts");

test("traffic and acquisition use distinct GA4 dimensions with equivalent all-channel cohorts", () => {
  const date = "2026-11-24", now = new Date("2026-11-25T20:00:00Z");
  const jobs = trafficJobs(date, { pillars: PILLAR_PAGE_GROUPS, pageGroups: DAILY_SEO_PAGE_GROUPS, entryHosts: FLATKEY_ENTRY_HOSTS }, now);
  const site = key => jobs.find(row => !row.module && row.key === key);
  assert.equal(jobs.length, 18);
  assert.equal(site("totalRegistrations").metric, "totalUsers");
  assert.match(JSON.stringify(site("totalRegistrations").request), /sign_up_success/);
  assert.doesNotMatch(JSON.stringify(site("totalRegistrations").request), /ChannelGroup|hostName/);
  assert.match(JSON.stringify(site("organicRegistrations").request), /firstUserPrimaryChannelGroup/);
  assert.doesNotMatch(JSON.stringify(site("organicRegistrations").request), /hostName/);
  assert.match(JSON.stringify(site("organicSessions").request), /sessionDefaultChannelGroup/);
  for (const [module] of TRAFFIC_SUMMARY_MODULES) {
    const rows = jobs.filter(row => row.module === module);
    assert.equal(rows.length, 2);
    assert.match(JSON.stringify(rows), /landingPage/);
    assert.ok(rows.every(row => row.request.dimensionFilter.andGroup.expressions.some(expression =>
      expression.filter?.fieldName === "hostName" && expression.filter.inListFilter.values.join() === "flatkey.ai,www.flatkey.ai")));
  }
  assert.equal(closedTrafficSummaryDay(new Date("2026-11-25T07:59:59Z")), "2026-11-23");
});

test("model detail and blog article GA4 filters include localized routes and keep channels separate", () => {
  const date = "2026-11-24", now = new Date("2026-11-25T20:00:00Z");
  const jobs = trafficJobs(date, { pillars: PILLAR_PAGE_GROUPS, pageGroups: DAILY_SEO_PAGE_GROUPS, entryHosts: FLATKEY_ENTRY_HOSTS }, now);
  const readFilters = job => job.request.dimensionFilter.andGroup.expressions;
  for (const [key, positive, negative] of [
    ["modelDetail", ["/models/gpt-6", "/pt/models/gemini/"], ["/models", "/models/prompts", "/en/models/gpt-6/prompts/example"]],
    ["blogArticle", ["/blog/guides", "/ja/blog/article/"], ["/blog", "/blog/category/guides", "/blog/rss.xml"]],
  ]) {
    const total = jobs.find(row => row.module === key && row.key === "totalSessions");
    const organic = jobs.find(row => row.module === key && row.key === "organicSessions");
    const filters = readFilters(total);
    const include = filters.find(row => row.filter?.fieldName === "landingPage").filter.stringFilter.value;
    const exclude = filters.find(row => row.notExpression)?.notExpression.filter.stringFilter.value;
    const matches = page => new RegExp(include).test(page) && !(exclude && new RegExp(exclude).test(page));
    assert.ok(positive.every(matches));
    assert.ok(negative.every(page => !matches(page)));
    assert.deepEqual(readFilters(organic).slice(0, -1), filters);
    assert.equal(readFilters(organic).at(-1).filter.stringFilter.value, "Organic Search");
  }
});

test("partial and stale reads never erase a known count and verified zero survives", () => {
  const evidence = (value, observedAt) => ({ value, observedAt, sourceSha256: "a".repeat(64) });
  const dates = ["2026-11-25T08:00:30Z", "2026-11-25T09:00:00Z"];
  const day = {
    kind: "flatkey-traffic-summary-v1", date: "2026-11-24", property: "541304395", timezone: "America/Los_Angeles",
    site: { totalSessions: evidence(30, dates[1]), organicSessions: evidence(12, dates[1]), totalRegistrations: null, organicRegistrations: null },
    modules: Object.fromEntries(TRAFFIC_SUMMARY_MODULES.map(([key]) => [key, { totalSessions: null, organicSessions: null }])),
  };
  delete day.modules.modelDetail;
  delete day.modules.blogArticle;
  const original = trafficSummaryDaySchema.parse(day);
  assert.deepEqual(trafficSummaryTrendDay(day.date, original).modules.modelDetail, { totalSessions: null, organicSessions: null });
  const update = structuredClone(day);
  update.modules.modelDetail = { totalSessions: evidence(0, dates[1]), organicSessions: null };
  update.site = { totalSessions: evidence(5, dates[0]), organicSessions: null, totalRegistrations: evidence(0, dates[1]), organicRegistrations: null };
  const merged = trafficSummaryDaySchema.parse(mergeTrafficSummaryDay(day, update));
  assert.equal(merged.site.totalSessions.value, 30);
  assert.equal(merged.site.organicSessions.value, 12);
  assert.equal(merged.site.totalRegistrations.value, 0);
  assert.equal(merged.site.organicRegistrations, null);
  assert.equal(trafficSummaryTrendDay(day.date, merged).modules.modelDetail.totalSessions, 0);
  assert.equal(mergeTrafficSummaryDay(merged, original).modules.modelDetail.totalSessions.value, 0);
});

test("the latest complete seven-day window moves back across a gap and retains observed zeros", () => {
  const { trafficOverview } = require("../src/lib/seo-traffic-overview.ts");
  const { rangeDays } = require("../src/lib/seo-analytics.ts");
  const scan = {start:"2026-11-14",end:"2026-11-24"};
  const dates = rangeDays(scan);
  const metric = {value:0, observedAt:"2026-11-25T10:00:00Z", sourceSha256:"a".repeat(64)};
  const site = dates.map(date => ({
    date, site:{totalSessions:metric,organicSessions:metric,totalRegistrations:metric,organicRegistrations:metric},
    modules:Object.fromEntries(TRAFFIC_SUMMARY_MODULES.map(([key])=>[key,{totalSessions:metric,organicSessions:metric}])),
  }));
  const pages = dates.filter(date=>date!=="2026-11-22").map(date=>({
    date, property:"541304395", kind:"ga4-pages", sessionsComplete:true,
    rows:[{hostname:"flatkey.ai",path:"/blog/example",sessions:1,registrations:null}],
  }));
  const automatic = trafficOverview(scan,null,site,pages);
  assert.equal(automatic.start,"2026-11-15");
  assert.equal(automatic.end,"2026-11-21");
  assert.equal(automatic.daily.length,7);
  assert.ok(automatic.daily.every(row=>row.site.organicSessions===0));
  assert.deepEqual(automatic.modules,{sessions:{blog:7},complete:true});
  assert.equal(automatic.moduleDays[0].sessions.blog,1);
  const custom = trafficOverview(scan,{start:"2026-11-22",end:scan.end},site,pages);
  assert.equal(custom.start,"2026-11-22");
  assert.equal(custom.end,scan.end);
  assert.equal(custom.modules.complete,false);
  assert.equal(trafficOverview(scan,null,[],pages).completeWeekEnd,null);
});

test("period comparison uses two exact windows and GA4 dimensionless registration totals", () => {
  const { trafficPeriodComparison } = require("../src/lib/seo-traffic-overview.ts");
  const { mergeTrafficSummaryPeriod } = require("../src/lib/seo-traffic-summary.ts");
  const current = {start:"2026-11-18",end:"2026-11-24"};
  const prior = {start:"2026-11-11",end:"2026-11-17"};
  const metric = (value,observedAt="2026-11-25T10:00:00Z") => ({value,observedAt,sourceSha256:"a".repeat(64)});
  const jobs = trafficPeriodJobs(current, FLATKEY_ENTRY_HOSTS);
  assert.deepEqual(jobs.map(job => job.request.dateRanges), Array.from({length:4},()=>[{startDate:current.start,endDate:current.end}]));
  assert.deepEqual(jobs.map(job => job.metric), ["sessions","sessions","totalUsers","totalUsers"]);
  assert.ok(jobs.every(job=>!job.request.dimensions));
  assert.match(JSON.stringify(jobs[2].request), /sign_up_success/);
  assert.doesNotMatch(JSON.stringify(jobs[2].request), /hostName|channel/i);
  const currentRecord = {...current,totalSessions:metric(10),organicSessions:metric(6),totalRegistrations:metric(4),organicRegistrations:metric(2)};
  const old = {...prior,totalSessions:metric(0),organicSessions:metric(0),totalRegistrations:metric(3),organicRegistrations:metric(1)};
  const falsePrevious = {...prior,end:"2026-11-16",totalRegistrations:metric(100)};
  assert.deepEqual(trafficPeriodComparison(current,[falsePrevious,currentRecord,old]),
    {previous:prior,totalSessions:{current:10,previous:0},organicSessions:{current:6,previous:0},totalRegistrations:{current:4,previous:3},organicRegistrations:{current:2,previous:1}});
  assert.equal(trafficPeriodComparison(current,[falsePrevious,currentRecord]).totalRegistrations.previous, null);
  assert.deepEqual(mergeTrafficSummaryPeriod(currentRecord,{...currentRecord,totalSessions:metric(8,"2026-11-25T09:00:00Z"),totalRegistrations:null}), currentRecord);
});


test("channel evidence preserves the independent GA4 total and rejects incomplete or sampled data", () => {
  const job = trafficChannelJobs("2026-12-12").find(job => job.module === "blogArticle");
  const observedAt = "2026-12-14T12:00:00Z", now = new Date(observedAt);
  const data = {
    dimensionHeaders: [{ name: "sessionDefaultChannelGroup" }], metricHeaders: [{ name: "sessions" }],
    metadata: { timeZone: "America/Los_Angeles" }, rowCount: 2,
    rows: [["Direct", "9"], ["Organic Search", "2"]].map(([channel, count]) =>
      ({ dimensionValues: [{ value: channel }], metricValues: [{ value: count }] })),
    totals: [{ metricValues: [{ value: "11" }] }],
  };
  const proof = { propertyId: "541304395", request: job.request, status: 200, observedAt, data };
  assert.deepEqual(verifyTrafficJob(job, proof, now).value, { Direct: 9, "Organic Search": 2 });
  assert.equal(verifyTrafficJob(job, { ...proof, data: { ...data, rowCount: 3 } }, now).value, null);
  assert.equal(verifyTrafficJob(job, { ...proof, data: { ...data, totals: [{ metricValues: [{ value: "12" }] }] } }, now).reportTotal, 12);
  assert.equal(verifyTrafficJob(job, { ...proof, data: { ...data, metadata: { ...data.metadata, subjectToThresholding: true } } }, now).value, null);
});


test("page report splits channel rows by exact landing path and rejects a category in the article cohort", () => {
  const job = trafficDetailJobs("2026-12-12").find(row => row.module === "blogArticle");
  const observedAt = "2026-12-14T12:00:00Z", now = new Date(observedAt);
  const rows = [["/blog/api", "Direct", "3"], ["/blog/api", "Organic Search", "1"], ["/ja/blog/api", "Organic Search", "2"]]
    .map(([path, channel, value]) => ({ dimensionValues: [{ value: path }, { value: channel }], metricValues: [{ value }] }));
  const evidence = { propertyId: "541304395", request: job.request, status: 200, observedAt, data: {
    dimensionHeaders: job.request.dimensions, metricHeaders: [{ name: "sessions" }], metadata: { timeZone: "America/Los_Angeles" },
    rowCount: 3, rows, totals: [{ metricValues: [{ value: "6" }] }],
  } };
  assert.deepEqual(verifyTrafficJob(job, evidence, now).value, [["/blog/api", 4, 1], ["/ja/blog/api", 2, 2]]);
  rows[0].dimensionValues[0].value = "/blog/category/api";
  assert.equal(verifyTrafficJob(job, evidence, now).value, null);
});
