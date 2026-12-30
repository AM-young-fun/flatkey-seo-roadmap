const test = require("node:test");
const assert = require("node:assert/strict");
require("./register-ui-modules.cjs");
const { browserForDisplay, browserTrafficForDisplay, displayWeekEnd, rangeInDisplayWeek, rollingForDisplay } = require("../src/lib/overview-display-scope.ts");

const current = { start: "2026-12-25", end: "2026-12-31" };
const archive = { start: "2026-12-18", end: "2026-12-24" };
const rolling = range => ({ range, daily: [], metrics: {} });
const browser = cutoff => ({ cutoff, week: [], gsc: [], ga4: [] });

test("a current Friday cannot display the previous rolling week", () => {
  assert.equal(rollingForDisplay(rolling({ start: "2026-12-17", end: "2026-12-23" }), current), null);
  assert.equal(rollingForDisplay(rolling({ start: "2026-12-25", end: "2026-12-31" }), current).range.start, current.start);
});

test("browser quick reports are scoped to the selected week", () => {
  assert.equal(browserForDisplay(browser("2026-12-23"), current), null);
  assert.equal(browserForDisplay(browser("2026-12-25"), current).cutoff, "2026-12-25");
  assert.equal(browserForDisplay(browser("2026-12-23"), archive).cutoff, "2026-12-23");
});

test("traffic aggregates cannot cross the selected week even when their cutoff does", () => {
  const report = browser("2026-12-25");
  report.week = [{ date: "2026-12-24", clicks: 1, impressions: 2 }];
  report.ga4 = [{ site: "flatkey.ai", start: "2026-12-19", end: "2026-12-25", kind: "organicSessions", value: 1, freshness: "observed" }];
  assert.equal(browserTrafficForDisplay(report, current), null);
  report.week = [{ date: "2026-12-25", clicks: 1, impressions: 2 }];
  report.ga4[0].start = "2026-12-25";
  assert.equal(browserTrafficForDisplay(report, current).cutoff, "2026-12-25");
});

test("range checks reject cross-week and malformed ordering without filling gaps", () => {
  assert.equal(rangeInDisplayWeek({ start: "2026-12-24", end: "2026-12-30" }, current), false);
  assert.equal(rangeInDisplayWeek({ start: "2026-12-26", end: "2026-12-25" }, current), false);
  assert.equal(rangeInDisplayWeek(undefined, current), false);
  assert.equal(displayWeekEnd(current.start), current.end);
});

const { overviewDisplayPeriod, buildOverview, emptyDay } = require("../src/lib/library-overview.ts");
const { recentArchive, trafficWeek } = require("../src/lib/overview-display-scope.ts");
const { clusterTraffic } = require("../src/lib/seo-cluster-traffic.ts");
const { clusterWindow } = require("../src/lib/cluster-week.ts");

test("the archive link needs an exact prior LA week and never lends its values to live cards",()=>{
  const live=overviewDisplayPeriod(null,new Date("2026-12-25T07:59:00Z"));
  const old={start:"2026-12-17",end:"2026-12-23"};
  assert.deepEqual(recentArchive(live,old),{planWeek:"2026-12-18",range:old});
  assert.equal(rollingForDisplay(rolling(old),trafficWeek(live)),null);
  assert.equal(clusterWindow(live),null);
  assert.equal(recentArchive(live,{...old,end:"2026-12-22"}),null);
  assert.equal(recentArchive(live,{...old,start:"2026-12-18"}),null);
  assert.equal(recentArchive(live,null),null);
  assert.equal(recentArchive({...live,closed:"2026-12-24"},old),null);
  assert.equal(recentArchive({...live,current:"2027-01-01"},old),null);
  const next=overviewDisplayPeriod(null,new Date("2026-12-25T08:00:00Z"));
  assert.deepEqual(clusterWindow(next),{current:{start:"2026-12-24",end:"2026-12-24"},previous:{start:"2026-12-17",end:"2026-12-17"}});
  const summer=overviewDisplayPeriod(null,new Date("2026-07-03T07:00:00Z"));
  assert.equal(summer.closed,"2026-07-02");
  assert.equal(summer.trafficStart,summer.closed);
});

test("a current partial LA week is fixed before and after archival, with exact matched weekdays",()=>{
  const live=overviewDisplayPeriod(null,new Date("2026-12-26T08:01:00Z"));
  const old=overviewDisplayPeriod(live.start,new Date("2027-01-13T04:31:00Z"));
  assert.deepEqual(trafficWeek(live),trafficWeek(old));
  const data={daily:new Map(),periods:[]};
  for(const [date,n] of [["2026-12-17",8],["2026-12-18",0],["2026-12-24",9],["2026-12-25",2],["2026-12-26",99]])
    data.daily.set(date,{...emptyDay(),organicSessions:n,organicRegistrations:n});
  const report=buildOverview(live,data);
  assert.equal(report.metrics.organicSessions.current,11);
  assert.equal(report.metrics.organicSessions.previous,8);
  assert.equal(report.metrics.organicRegistrations.current,null);
  assert.equal(report.site.current.daily.length,2);
  assert.equal(report.site.current.sessions,11);
  data.daily.delete("2026-12-24");
  const gaps=buildOverview(live,data);
  assert.equal(gaps.metrics.organicSessions.current,null);
  assert.equal(gaps.site.current.sessions,null);
  data.periods.push({start:"2026-12-24",end:"2026-12-25",organicSessions:{value:16}});
  assert.equal(buildOverview(live,data).metrics.organicSessions.previous,null);
  data.periods.push({start:"2026-12-17",end:"2026-12-18",organicSessions:{value:11}});
  assert.equal(buildOverview(live,data).metrics.organicSessions.previous,11);
});

test("cluster trend excludes unaligned native dates, honors zero and never splits a period",()=>{
  const now={start:"2026-12-17",end:"2026-12-23"}, prior={start:"2026-12-10",end:"2026-12-16"};
  const site="modelfit.cc";
  const peer=(sessions,method="source_hour_filter_scalar")=>({site,method,sessions,sourceTimezone:"Asia/Shanghai",
    at:"2026-12-25T03:21:00Z",source:"a".repeat(64),freshness:"intraday"});
  const report={reportingZone:"America/Los_Angeles",channel:"module-traffic",windows:[
    {...now,peers:[peer(6)]},{...prior,peers:[peer(3)]},
    {start:now.end,end:now.end,peers:[peer(0)]},
    {start:now.start,end:now.start,peers:[peer(71,"native_scalar")]}]};
  const rows=[{property:"558978062",date:now.end,kind:"ga4-site",sessions:100},
    {property:"555043733",date:now.start,kind:"ga4-site",sessions:0}];
  const view=clusterTraffic(now,prior,rows,[report]);
  const row=view.sites.find(r=>r.domain===site);
  assert.equal(row.current.total,6);assert.equal(row.previous.total,3);
  assert.equal(row.comparable,true);assert.equal(row.provisional,true);
  assert.deepEqual(row.daily.map(p=>p.sessions),[null,null,null,null,null,null,0]);
  assert.equal(view.sites.find(r=>r.domain==="jev-llm.com").daily[0].sessions,0);
  const conflict={...report,windows:[{...now,peers:[peer(2)]}]};
  assert.equal(clusterTraffic(now,prior,rows,[report,conflict]).sites.find(r=>r.domain===site).current.total,null);
});

test("subtotal is scoped to observed days including zero, without manufacturing missing registrations or prior data",()=>{
  const {displayTrafficCard}=require("../src/lib/library-overview.ts");
  const missing={current:null,previous:null,range:null};
  const daily=[[191,205],[134,145],[142,152],[181,161],[null,70],[null,8]].map(([c,p])=>({current:{organicSessions:c},previous:{organicSessions:p}}));
  const card=()=>displayTrafficCard(daily,"organicSessions",missing);
  assert.deepEqual(card(),{current:648,previous:663,days:4,partial:true,range:null});
  daily[1].previous.organicSessions=null;
  assert.equal(card().previous,null);
  daily[0].current.organicSessions=0;
  assert.equal(card().days,4);
  assert.equal(card().current,457);
  assert.equal(displayTrafficCard(daily,"clicks",missing).current,null);
  assert.equal(displayTrafficCard(daily,"organicSessions",{current:0,previous:1}).current,0);
});
