const test = require("node:test"), assert = require("node:assert/strict"), fs = require("node:fs"), Module = require("node:module"), ts = require("typescript");
const load = Module._load;
Module._load = function(name, ...args) { return name === "server-only" ? {} : load.call(this, name, ...args); };
require.extensions[".ts"] = (module, file) => module._compile(ts.transpileModule(fs.readFileSync(file, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, file);
const { fetchGa4AcquisitionPeriod } = require("../src/lib/services/ga4-organic.ts");
const { rollingAcquisitionRanges, latestClosedLa7DayRange, acquisitionComparisonRanges } = require("../src/lib/seo-date-range.ts");
const { acquisitionPeriodTotal, acquisitionPeriodSchema, weeklyAcquisitionRanges } = require("../src/lib/seo-acquisition-period.ts");
const { seoAcquisitionSites } = require("../src/lib/seo-earned-acquisition.ts");
function mock(t, zone, change = x => x) {
 process.env.SEO_GA4_ACCESS_TOKEN = "fictional-test-token"; t.after(() => delete process.env.SEO_GA4_ACCESS_TOKEN);
 const calls=[]; t.mock.method(globalThis,"fetch",async (url,init)=>{const query=JSON.parse(init.body);calls.push(query);
 const bucket=query.dimensionFilter.andGroup.expressions.find(x=>x.filter?.fieldName==="dateHour")?.filter.inListFilter.values;
 const dimensions=query.dimensions;
 return Response.json(change({ dimensionHeaders:query.dimensions ?? [],metricHeaders:query.metrics, metadata:{timeZone:zone}, rowCount:1, rows:[{ ...(dimensions ? {dimensionValues:[{value:bucket?.[0] ?? "20261202"}]} : {}),metricValues:[{value:"17"}] }] },query)); }); return calls;
}
test("BJT 11:00 uses actual LA yesterday and rolling 7/30, fixed reports remain fixed",()=>{
 const end=latestClosedLa7DayRange(new Date("2026-12-10T03:00:00Z")).end;
 assert.equal(end,"2026-12-08"); const ranges=rollingAcquisitionRanges(end);
 assert.deepEqual(ranges.week.current,{start:"2026-12-02",end:"2026-12-08"});
 assert.deepEqual(ranges.month.current,{start:"2026-11-09",end:"2026-12-08"});
 assert.deepEqual(ranges.month.previous,{start:"2026-10-10",end:"2026-11-08"});
 assert.equal(acquisitionComparisonRanges(end).week.current.end,"2026-12-02");
});
test("weekly trend uses eight consecutive complete LA calendar weeks", () => {
 const weeks = weeklyAcquisitionRanges("2026-12-12");
 assert.equal(weeks.length, 8);
 assert.deepEqual(weeks[0], { start: "2026-10-18", end: "2026-10-24" });
 assert.deepEqual(weeks[6], { start: "2026-11-29", end: "2026-12-05" });
 assert.deepEqual(weeks[7], { start: "2026-12-06", end: "2026-12-12" });
 assert.deepEqual(weeklyAcquisitionRanges("2026-12-13"), weeks);
 assert.deepEqual(weeklyAcquisitionRanges("2026-12-18"), weeks);
 assert.deepEqual(weeklyAcquisitionRanges("2026-12-19").slice(0, 7), weeks.slice(1));
});
test("Shanghai property uses exact LA hour filter and dimensionless distinct-user scalar",async t=>{
 const site=seoAcquisitionSites.find(site=>site.domain==="modelfit.cc"), calls=mock(t,"Asia/Shanghai");
 const result=await fetchGa4AcquisitionPeriod(site,{start:"2026-12-02",end:"2026-12-08"},new Date("2026-12-10T03:00:00Z"));
 assert.equal(result.method,"source_hour_filter_scalar"); assert.equal(result.intervalStart,"2026-12-02T08:00:00.000Z");
 assert.equal(result.intervalEnd,"2026-12-09T08:00:00.000Z");
 const scalar=calls.filter(x=>!x.dimensions);assert.equal(scalar.length,27);
 const interval=scalar.slice(0,6);
 for(const q of interval){const buckets=q.dimensionFilter.andGroup.expressions.find(x=>x.filter?.fieldName==="dateHour").filter.inListFilter.values;
 assert.equal(buckets.length,168);assert.equal(buckets[0],"2026120216");assert.equal(buckets.at(-1),"2026120915");}
 const registrations=scalar.filter(q=>JSON.stringify(q).includes("sign_up_success"));
 assert.equal(registrations.length,2); for(const q of registrations) assert.equal(JSON.stringify(q).includes("hostName"),false);
 assert.equal(result.registrations,17);assert.equal(result.daily.length,7);assert.equal(acquisitionPeriodSchema.safeParse(result).success,true);
});
test("ModelFit daily reports deduplicate within each LA day and reuse verified overlapping days", async t => {
 const site = seoAcquisitionSites.find(site => site.domain === "modelfit.cc");
 const range = { start: "2026-12-06", end: "2026-12-12" };
 const now = new Date("2026-12-14T03:00:00Z");
 const calls = mock(t, "Asia/Shanghai", (response, query) => {
  const expressions = query.dimensionFilter.andGroup.expressions;
  const hours = expressions.find(item => item.filter?.fieldName === "dateHour").filter.inListFilter.values;
  const organic = JSON.stringify(expressions.at(-1)).includes("Organic Search");
  if (query.metrics[0].name !== "sessions") return response;
  response.rows[0].metricValues[0].value = organic && (hours.length === 168 || ["2026121116", "2026121216"].includes(hours[0])) ? "1" : "0";
  return response;
 });
 const cache = new Map();
 const weekly = await fetchGa4AcquisitionPeriod(site, range, now, undefined, cache);
 assert.equal(weekly.organic, 1);
 assert.equal(weekly.daily.reduce((total, day) => total + day.organic, 0), 2);
 assert.deepEqual(weekly.daily[5], { date: "2026-12-11", organic: 1, external: 0, owned: 0 });
 assert.deepEqual(weekly.daily[0], { date: "2026-12-06", organic: 0, external: 0, owned: 0 });
 assert.equal(acquisitionPeriodSchema.safeParse(weekly).success, true);
 for (const query of calls.slice(6)) {
  assert.equal(query.dimensions, undefined);
  assert.equal(query.metrics[0].name, "sessions");
  assert.equal(query.dimensionFilter.andGroup.expressions[1].filter.inListFilter.values.length, 24);
  assert.match(JSON.stringify(query.dimensionFilter.andGroup.expressions[0]), /modelfit/);
 }

 const { daily, ...archived } = weekly;
 calls.length = 0;
 const backfill = await fetchGa4AcquisitionPeriod(site, range, now, archived, cache);
 assert.equal(calls.length, 0);
 assert.deepEqual(backfill.daily, daily);
 assert.equal(backfill.registrations, archived.registrations);
 assert.equal(backfill.organic, archived.organic);
 assert.ok(backfill.references.length >= archived.references.length);
});

test("ModelFit queries the 23 and 25-hour LA days and leaves an unverified day out of the archive", async t => {
 const site = seoAcquisitionSites.find(site => site.domain === "modelfit.cc");
 const now = new Date("2026-12-14T03:00:00Z");
 const calls = mock(t, "Asia/Shanghai", (response, query) => {
  const hours = query.dimensionFilter.andGroup.expressions[1].filter.inListFilter.values;
  if (hours.length === 23 && query.metrics[0].name === "sessions" && calls.length > 6) {
   return { ...response, rows: [], rowCount: 0 };
  }
  return response;
 });
 const spring = await fetchGa4AcquisitionPeriod(site, { start: "2026-03-08", end: "2026-03-08" }, now);
 assert.equal(spring.daily, undefined);
 assert.equal(spring.organic, 17);
 assert.equal(calls.at(-1).dimensionFilter.andGroup.expressions[1].filter.inListFilter.values.length, 23);
 calls.length = 0;
 const fall = await fetchGa4AcquisitionPeriod(site, { start: "2026-11-01", end: "2026-11-01" }, now);
 assert.equal(fall.daily.length, 1);
 assert.equal(calls.at(-1).dimensionFilter.andGroup.expressions[1].filter.inListFilter.values.length, 25);
});

test("DST windows use 167/169 source hours and preserve exact scalar",async t=>{
 const site=seoAcquisitionSites.find(site=>site.domain==="rackrate.org"), calls=mock(t,"Asia/Shanghai");
 for(const [start,end,hours] of [["2026-03-05","2026-03-11",167],["2026-10-29","2026-11-04",169]]){
 const row=await fetchGa4AcquisitionPeriod(site,{start,end},new Date("2026-12-10T03:00:00Z"));
 assert.equal((Date.parse(row.intervalEnd)-Date.parse(row.intervalStart))/3600000,hours);assert.equal(row.organic,17);}
 assert.equal(calls.length,18);
});
test("source quality rejection and open interval never become zero",async t=>{
 const site=seoAcquisitionSites[0],calls=mock(t,"America/Los_Angeles",x=>({...x,metadata:{timeZone:"America/Los_Angeles",subjectToThresholding:true}}));
 await assert.rejects(fetchGa4AcquisitionPeriod(site,{start:"2026-12-02",end:"2026-12-08"},new Date("2026-12-09T07:59:00Z")));
 assert.equal(calls.length,0);
 await assert.rejects(fetchGa4AcquisitionPeriod(site,{start:"2026-12-02",end:"2026-12-08"},new Date("2026-12-10T03:00:00Z")));
});
test("missing site cannot be silently excluded from six-site total",()=>{
 const rows=seoAcquisitionSites.map(site=>({site:site.domain,complete:true,organic:5,external:2,owned:1}));
 assert.equal(acquisitionPeriodTotal(rows).sessions,48);assert.equal(acquisitionPeriodTotal(rows.slice(1)),null);
});

test("overview uses one archived cutoff for both rolling windows when the new closed day is missing", async () => {
 const { acquisitionPeriodKind } = require("../src/lib/seo-acquisition-period.ts");
 const latest = "2026-12-09";
 const previous = "2026-12-08";
 const exact = rollingAcquisitionRanges(latest);
 const fallback = rollingAcquisitionRanges(previous);
 const sourceRows = new Map();
 function populate(range, sites = seoAcquisitionSites) {
  for (const site of sites) {
   const key = acquisitionPeriodKind(site.domain, range.start);
   sourceRows.set(`${range.end}:${key}`, { payload: {
    site: site.domain, property: site.ga4, sourceTimezone: site.ga4TimeZone, timezone: "America/Los_Angeles",
    start: range.start, end: range.end, intervalStart: `${range.start}T08:00:00Z`,
    intervalEnd: new Date(Date.parse(range.end+"T08:00:00Z")+86400000).toISOString(),
    observedAt: new Date(Date.parse(range.end+"T09:00:00Z")+86400000).toISOString(),
    scope: "seo-earned-sessions-v2", registrationScope: "property-distinct-first-user-v1",
    method: site.ga4TimeZone === "Asia/Shanghai" ? "source_hour_filter_scalar" : "native_scalar", organic: 10, external: 5, owned: 0, users: null, registrations: null,
    organicRegistrations: null, references: ["source-a", "source-b", "source-c"], complete: true,
   } });
  }
 }
 populate(exact.week.current, seoAcquisitionSites.slice(1));
 populate(fallback.week.current);
 populate(fallback.month.current);
 let fallbackQueries = 0;
 const originalLoad = Module._load;
 Module._load = function(name,parent,...args) {
  if (name === "@/lib/prisma" && parent.filename.endsWith("/services/seo-acquisition-period.ts")) {
   return { prisma: {
    seoAnalyticsDay: { findMany: async ({where}) => (where.OR ?? [where]).flatMap(window => window.kind.in.flatMap(kind => {
     const row = sourceRows.get(`${window.date}:${kind}`);
     return row ? [row] : [];
    })) },
    $queryRaw: async sql => {
     assert.equal(sql.values[0], latest);
     assert.equal(sql.values.at(-1), 2 * seoAcquisitionSites.length);
     fallbackQueries++;
     return [{ end: previous }];
    },
   } };
  }
  return originalLoad.call(this,name,parent,...args);
 };
 try {
  const { readOverviewAcquisition, readWeeklyAcquisitionTrend } = require("../src/lib/services/seo-acquisition-period.ts");
  const archived = await readOverviewAcquisition(latest);
  assert.deepEqual(archived.week, fallback.week.current);
  assert.deepEqual(archived.month, fallback.month.current);
  assert.equal(archived.weekTotal.sessions, 90);
  assert.equal(archived.monthTotal.sessions, 90);
  assert.equal(archived.requested.week.end, latest);
  assert.equal(archived.requested.coverage.week.status, "partial");
  assert.equal(archived.requested.coverage.week.sites[0].organic, null);
  assert.equal(archived.requested.coverage.week.sites[1].organic, 10);
  assert.equal(archived.requested.coverage.month.status, "missing");
  assert.equal(archived.requested.weekTotal, null);
  const fixed = await readOverviewAcquisition(latest, false);
  assert.deepEqual(fixed.week, exact.week.current);
  assert.equal(fixed.weekTotal, null);
  assert.equal(fallbackQueries, 1);
  populate(exact.week.current);
  populate(exact.month.current);
  const current = await readOverviewAcquisition(latest);
  assert.deepEqual(current.week, exact.week.current);
  assert.deepEqual(current.month, exact.month.current);
  assert.equal(fallbackQueries, 1);
  const rack = seoAcquisitionSites.find(site => site.domain === "rackrate.org");
  const key = latest+":"+acquisitionPeriodKind(rack.domain,exact.week.current.start);
  const saved = sourceRows.get(key);
  for (const patch of [{method:"native_scalar"},{property:"541304395"},{intervalEnd:latest+"T08:00:00Z"}]) {
   sourceRows.set(key,{payload:{...saved.payload,...patch}});
   const partial = await readOverviewAcquisition(latest,false);
   assert.equal(partial.weekTotal,null);
   assert.equal(partial.requested.coverage.week.sites.find(s=>s.site===rack.domain).organic,null);
   assert.equal(partial.monthTotal.sessions,90);
  }
  sourceRows.set(key,saved);
  const weeks = weeklyAcquisitionRanges("2026-12-12");
  populate(weeks[5]);
  populate(weeks[6], seoAcquisitionSites.slice(1));
  populate(weeks[7]);
  const trend = await readWeeklyAcquisitionTrend("2026-12-12");
  assert.deepEqual(trend.slice(-3), [
   { ...weeks[5], sessions: 90 }, { ...weeks[6], sessions: null }, { ...weeks[7], sessions: 90 },
  ]);
 } finally {
  Module._load = originalLoad;
 }
});
