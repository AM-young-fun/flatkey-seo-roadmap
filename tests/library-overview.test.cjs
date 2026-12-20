const test = require("node:test"), assert = require("node:assert/strict");
require("./register-ui-modules.cjs");
const { buildOverview, overviewPeriod, emptyDay } = require("../src/lib/library-overview.ts");
const { shiftDay } = require("../src/lib/seo-date-range.ts");
const now = new Date("2026-12-20T04:30:00Z");
const source = () => ({ daily: new Map(), periods: [], keywords: new Map() });

test("each historical Friday has a distinct range, including across the planning cutoff and year boundary", () => {
  assert.equal(overviewPeriod(undefined, now).start, "2026-12-18");
  assert.equal(overviewPeriod("past", now).start, "2026-12-11");
  assert.equal(overviewPeriod("2026-12-04", now).end, "2026-12-10");
  assert.equal(overviewPeriod("2025-12-26", now).end, "2026-01-01");
  assert.equal(overviewPeriod("2026-12-18", now).closed, "2026-12-18");
  assert.throws(() => overviewPeriod("2026-12-17", now), /invalid_week/);
  assert.throws(() => overviewPeriod("2026-02-30", now), /invalid_week/);
  assert.throws(() => overviewPeriod("../../secrets", now), /invalid_week/);
});

test("partial weeks compare matching weekdays, respect LA closure, and keep observed zero", () => {
  const evidence = source();
  for (const [date, organicSessions] of [["2026-12-11", 6], ["2026-12-17", 7], ["2026-12-18", 0], ["2026-12-19", 9]]) {
    evidence.daily.set(date, { ...emptyDay(), organicSessions });
  }
  const data = buildOverview(overviewPeriod(undefined, now), evidence);
  assert.deepEqual(data.metrics.organicSessions, {current: 0, previous: 6, range: {start:"2026-12-18",end:"2026-12-18"}});
  assert.equal(data.daily.length, 7);
  assert.equal(data.daily[1].current.organicSessions, null);
  assert.equal(data.metrics.totalSessions.current, null);
});

test("daily GA4 fallback never adds distinct registrations and never sums across gaps", () => {
  const evidence = source(), period = overviewPeriod("2026-12-11", now);
  for (let i = -7; i < 7; i++) evidence.daily.set(shiftDay(period.start, i), {
    ...emptyDay(), organicSessions: 12, organicRegistrations: 5, clicks: 7,
  });
  const data = buildOverview(period, evidence);
  assert.equal(data.metrics.organicSessions.current, 84);
  assert.equal(data.metrics.organicRegistrations.current, null);
  assert.equal(data.metrics.clicks.current, 49);
  evidence.daily.delete("2026-12-14");
  assert.equal(buildOverview(period, evidence).metrics.clicks.current, null);
  evidence.periods.push({start: period.start, end: period.end, organicSessions:{value:81}, organicRegistrations:{value:31}});
  const exact = buildOverview(period, evidence);
  assert.equal(exact.metrics.organicSessions.current, 81);
  assert.equal(exact.metrics.organicRegistrations.current, 31);
  assert.equal(exact.metrics.organicRegistrations.previous, null);
});

test("period-only archives stay usable when per-day receipts are absent", () => {
  const evidence = source();
  evidence.periods.push({start:"2026-12-04", end:"2026-12-10", organicSessions:{value:75}},
    {start:"2026-12-11",end:"2026-12-17", organicSessions:{value:70}});
  const data = buildOverview(overviewPeriod("2026-12-11", now), evidence);
  assert.equal(data.metrics.organicSessions.current, 70);
  assert.equal(data.metrics.organicSessions.previous, 75);
  assert(data.daily.every(day => day.current.organicSessions === null));
});

test("keyword movers use exact country and raw query, weight positions, and skip absent pairs", () => {
  const evidence = source(), raw = "Preço GPU +";
  evidence.keywords.set("2026-12-04", [["bra", raw, 2, 10, 4], ["esp", raw, 5, 8, 2], ["usa", "missing", 4, 10, 1]]);
  evidence.keywords.set("2026-12-05", []);
  evidence.keywords.set("2026-12-11", [["bra", raw, 3, 10, 2], ["esp", raw, 1, 20, 7], ["bra", raw.toUpperCase(), 20, 30, 1]]);
  evidence.keywords.set("2026-12-12", [["bra", raw, 5, 30, 6]]);
  const data = buildOverview(overviewPeriod("2026-12-11", now), evidence);
  const { keywords } = data;
  assert.equal(keywords.count, 3);
  assert.equal(keywords.rising.length, 1);
  assert.equal(keywords.falling.length, 1);
  assert.equal(keywords.rising[0].query, raw);
  assert.equal(keywords.rising[0].country, "BR");
  assert.equal(keywords.rising[0].change, 6);
  assert.equal(keywords.rising[0].position, 5);
  assert.equal(keywords.falling[0].country, "ES");
  assert.equal(keywords.falling[0].change, -4);
  assert.equal(keywords.popular[0].change, null);
  assert.equal(data.metrics.clicks.current, null);
  evidence.keywords.delete("2026-12-05");
  assert.equal(buildOverview(overviewPeriod("2026-12-11", now), evidence).keywords.risingCount, null);
  evidence.keywords.set("2026-12-14", []);
  assert.equal(buildOverview(overviewPeriod("2026-12-11", now), evidence).keywords, null);
});

test("a complete previous traffic week is separate, visible only for the empty current week", () => {
  const evidence = source();
  evidence.periods.push({start:"2026-12-04", end:"2026-12-10", organicSessions:{value:75}},
    {start:"2026-12-11",end:"2026-12-17", organicSessions:{value:70}});
  evidence.keywords.set("2026-12-18", [["esp", "Search", 1, 5, 8]]);
  const data = buildOverview(overviewPeriod(undefined, now), evidence);
  assert.equal(data.metrics.organicSessions.current, null);
  assert.equal(data.priorTraffic.metrics.organicSessions.current, 70);
  assert.equal(data.priorTraffic.metrics.organicSessions.previous, 75);
  assert.deepEqual(data.priorTraffic.range, {start:"2026-12-11",end:"2026-12-17"});
  assert.deepEqual(data.keywords.range, {start:"2026-12-18",end:"2026-12-18"});
  evidence.periods.pop();
  assert.equal(buildOverview(overviewPeriod("2026-12-11", now), evidence).priorTraffic, null);
  evidence.daily.set("2026-12-11", {...emptyDay(), organicSessions:5});
  assert.equal(buildOverview(overviewPeriod(undefined, now), evidence).priorTraffic, null);
});

test("private GET enforces human access, dates, complete site data and exact domains before reporting", async () => {
  const Module = require("node:module"), original = Module._load;
  const base = { date:"2025-12-26", complete:true, source:"google-api", observedAt:"2026-01-05T11:00:00.000Z" };
  const gsc = {...base, property:"sc-domain:flatkey.ai", kind:"gsc-site", clicks:8, impressions:20, position:3};
  const ga4 = {...base, property:"541304395", kind:"ga4-site", sessions:17, registrations:2,
    scope:"session-organic-search", hostScope:"production-hosts-v1"};
  const sources = [gsc, ga4,
    {...gsc, date:"2025-12-27", property:"https://flatkey.ai/"},
    {...gsc, date:"2025-12-28", country:"BR"},
    {...gsc, date:"2025-12-29", complete:false},
    {...ga4, date:"2025-12-27", complete:false, registrations:null},
    {...ga4, date:"2025-12-28", hostScope:undefined},
    {...ga4, date:"2025-12-29", country:"US"},
  ].map(payload => ({date:payload.date, kind:payload.kind, payload}));
  let reads = 0, actor = "collector", where, GET;
  class Failure extends Error {
    constructor(code, message, status) { super(message); this.status = status; }
  }
  try {
    Module._load = function (name, parent, ...rest) {
      if (name === "@/lib/seo-workflow-http") return {
        authorizeWorkflow: async () => ({actor, localPreview:false}),
        workflowHeaders: {"cache-control":"private, no-store"},
        workflowErrorResponse: error => new Response(null, {status:error.status ?? 503}),
      };
      if (name === "@/lib/seo-workflow-state") return { WorkflowError:Failure };
      if (name === "@/lib/prisma") return { prisma:{
        seoAnalyticsDay: { findMany:async options => { reads++; where = options.where; return sources; } },
        $queryRaw:async () => { reads++; return []; },
      }};
      if (name === "@/lib/services/seo-workflow") return {loadWorkflowSnapshot:async () => {reads++; return {}; }};
      if (name === "@/lib/weekly-board") return {searchRows:()=>({published:null})};
      return original.call(this, name, parent, ...rest);
    };
    GET = require("../src/app/api/seo/library-overview/route.ts").GET;
  } finally { Module._load = original; }
  const read = (query, headers) => GET(new Request("https://example.org/api/seo/library-overview?planWeek="+query, {headers}));
  const friday = base.date;
  assert.equal((await read(friday)).status, 403);
  actor = "human";
  assert.equal((await read(friday, {authorization:"Bearer test"})).status, 403);
  assert.equal((await read(friday+"&planWeek="+friday)).status, 400);
  assert.equal((await read("2025-12-30")).status, 400);
  assert.equal(reads, 0);
  const response = await read(friday);
  assert.equal(response.headers.get("cache-control"), "private, no-store");
  const report = await response.json();
  assert.equal(reads, 3);
  assert.equal(where.complete, true);
  assert.deepEqual(where.date, {gte:"2025-12-19", lte:"2026-01-01"});
  assert.equal(report.metrics.organicSessions.current, 17);
  assert.equal(report.metrics.organicRegistrations.current, null);
  assert.equal(report.metrics.clicks.current, 8);
  assert.equal(report.metrics.impressions.current, 20);
  assert.equal(report.priorTraffic, null);
  assert(report.daily.slice(1).every(d => d.current.organicSessions === null && d.current.clicks === null));
});

test("an empty current week can show the preceding matched days when Thursday is missing", () => {
  const evidence = source(), period = overviewPeriod(undefined, now);
  for (let i=0; i<13; i++) {
    evidence.daily.set(shiftDay("2026-12-04",i), {
      ...emptyDay(), organicSessions:i<7?10:8, clicks:5, organicRegistrations:2,
    });
  }
  evidence.daily.set("2026-12-17", {...emptyDay(), clicks:22});
  evidence.keywords.set("2026-12-18", [["bra","preço",1,5,4]]);
  const report = buildOverview(period,evidence), prior=report.priorTraffic;
  assert.equal(report.metrics.organicSessions.current,null);
  assert.deepEqual(report.keywords.range,{start:"2026-12-18",end:"2026-12-18"});
  assert.deepEqual(prior.range,{start:"2026-12-11",end:"2026-12-16"});
  assert.deepEqual(prior.metrics.organicSessions,{current:48,previous:60,range:prior.range});
  assert.deepEqual(prior.metrics.clicks,{current:30,previous:30,range:prior.range});
  assert.equal(prior.metrics.organicRegistrations.current,null);
  assert.equal(prior.daily.length,7);
  assert.deepEqual(prior.daily[6].current,emptyDay());
  assert.deepEqual(prior.daily[6].previous,emptyDay());
  evidence.daily.set("2026-12-18", {...emptyDay(),organicSessions:0});
  assert.equal(buildOverview(period,evidence).priorTraffic,null);
  evidence.daily.delete("2026-12-18");
  for (const missing of ["2026-12-04","2026-12-08","2026-12-11","2026-12-14"]) {
    const copy=source();
    copy.daily=new Map(evidence.daily);
    copy.daily.delete(missing);
    assert.equal(buildOverview(period,copy).priorTraffic,null,missing);
  }
});
