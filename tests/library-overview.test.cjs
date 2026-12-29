const test = require("node:test"), assert = require("node:assert/strict");
require("./register-ui-modules.cjs");
const { buildOverview, overviewPeriod, overviewDisplayPeriod, emptyDay } = require("../src/lib/library-overview.ts");
const { shiftDay } = require("../src/lib/seo-date-range.ts");
const now = new Date("2026-12-20T04:30:00Z");
const source = () => ({ daily: new Map(), periods: [], keywords: new Map() });

test("an unchecked week keeps known plan counts separate from verified delivery",()=>{
  const {blogDeliveryValue}=require("../src/lib/library-overview.ts");
  assert.equal(blogDeliveryValue({done:0,total:0}),null);
  assert.equal(blogDeliveryValue({done:0,total:0},"2026-12-29T01:00:00Z"),0);
  assert.equal(blogDeliveryValue({done:1,total:2}),1);
  assert.equal(blogDeliveryValue({done:null,total:3},"2026-12-29T01:00:00Z"),null);
});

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

test("paired Friday reports retain their own dates and never fill the broader dashboard interval",()=>{
  const window=overviewDisplayPeriod("2026-12-25",new Date("2026-12-29T03:10:00Z"));
  const evidence=source();
  const current={start:"2026-12-25",end:"2026-12-27",organicSessions:{value:456}};
  const prior={start:"2026-12-18",end:"2026-12-20",organicSessions:{value:459}};
  evidence.periods=[current,prior];
  const report=buildOverview(window,evidence);
  assert.deepEqual(report.ga4PeriodPair,{current,previous:prior});
  assert.equal(report.metrics.organicSessions.current,null);
  evidence.periods=[current];
  assert.equal(buildOverview(window,evidence).ga4PeriodPair,undefined);
  evidence.periods=[current,prior,prior];
  assert.equal(buildOverview(window,evidence).ga4PeriodPair,undefined);
});

test("the next-week archive advances to the latest closed LA day while the live week stays isolated", () => {
  const fridayMorning = new Date("2026-12-25T02:45:00Z");
  const archived = overviewDisplayPeriod("2026-12-18", fridayMorning);
  assert.equal(archived.closed, "2026-12-23");
  assert.equal(archived.start, "2026-12-18");
  assert.equal(archived.trafficStart, "2026-12-17");
  const current=overviewDisplayPeriod("2026-12-25",fridayMorning);
  assert.deepEqual([current.trafficStart,current.trafficEnd,current.closed],["2026-12-24","2026-12-30","2026-12-23"]);
  assert.equal(overviewPeriod("2026-12-25",fridayMorning).closed,"2026-12-22"); // scheduler still pinned
});

test("historical traffic uses the LA source day before the Beijing planning Friday", () => {
  const period = overviewDisplayPeriod("2026-12-18", new Date("2026-12-25T02:45:00Z"));
  const evidence = source();
  for (let i = 0; i < 7; i++) {
    const day = shiftDay("2026-12-17", i);
    evidence.daily.set(day, { ...emptyDay(), organicSessions: 10 + i });
    evidence.daily.set(shiftDay(day, -7), { ...emptyDay(), organicSessions: 5 + i });
  }
  const report = buildOverview(period, evidence);
  assert.deepEqual(report.metrics.organicSessions.range, { start: "2026-12-17", end: "2026-12-23" });
  assert.equal(report.daily[0].date, "2026-12-17");
  assert.equal(report.daily.at(-1).date, "2026-12-23");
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
  const signalReads=[];
  const browserRow={channel:"overview",cutoff:"2025-12-31",status:"preliminary",
    observedAt:"2026-01-01T14:10:00Z",gsc:[{site:"jev-llm.com",clicks:12,impressions:423,position:6,source:"private-hash"}],
    ga4:[],week:null};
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
      if (name === "@/lib/services/seo-signals") return {readSignal:async (date,channel)=>{
        if(channel!=="overview")return null;
        signalReads.push(date);
        return {report:date==="2026-01-01"?browserRow:{...browserRow,cutoff:"2026-01-01"}};
      }};
      if (name === "@/lib/prisma") return { prisma:{
        seoAnalyticsDay: { findMany:async options => { reads++; where = options.where; return sources; } },
        $queryRaw:async () => { reads++; return []; },
      }};
      if (name === "@/lib/services/seo-workflow") return {loadWorkflowSnapshot:async () => {
        reads++;
        const story={kind:"rapid_hotspot",observedAt:"2025-12-26T03:00:00Z",expiresAt:"2025-12-27T03:00:00Z"};
        return {flatkeyWeeks:[{start:base.date,agendaVersion:2,summary:{newTarget:3,refreshTarget:2},
          slots:["held","research","assigned"].map(state=>({kind:"new",lane:"extra",order:{date:base.date,state,story}}))}]};
      }};
      if (name === "@/lib/services/seo-acquisition-period") return {readAcquisitionPeriods:async()=>[]};
      if (name === "@/lib/services/overview-conversions") return { loadOverviewConversions:async()=>null };
      if (name === "@/lib/services/overview-landing-pages") return {
        loadOverviewLandingPages:async(_,range)=>({range,days:7,items:[]}),
        loadOverviewPageMetrics:async(_,range)=>({range,gaDays:7,gscDays:7,items:[]}),
      };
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
  assert.equal(reads, 2); // No daily query export is needed for ranked keywords.
  assert.equal(report.keywords,null);
  assert.equal(where.complete, undefined);
  assert.deepEqual(where.date, {gte:"2025-12-18", lte:"2025-12-31"});
  assert.equal(report.metrics.organicSessions.current, 34);
  assert.equal(report.metrics.organicRegistrations.current, null);
  assert.equal(report.metrics.clicks.current, 8);
  assert.equal(report.metrics.impressions.current, 20);
  assert.equal(report.priorTraffic, null);
  assert.deepEqual(report.landingPages.range,{start:"2025-12-25",end:"2025-12-31"});
  assert.equal(report.rolling,null);
  assert.deepEqual(signalReads.sort(),["2026-01-01","2026-01-02"]);
  assert.equal(report.browserOverview?.cutoff,"2025-12-31");
  assert.equal(report.browserOverview.gsc[0].impressions,423);
  assert.ok(!JSON.stringify(report.browserOverview).includes("private-hash"));
  assert.equal((await (await read("2025-12-19")).json()).browserOverview,null);
  const stats=await GET(new Request("https://example.org/api/seo/library-overview?rankEnd=2026-11-19"));
  assert.deepEqual((await stats.json()).metrics.range,{start:"2026-11-13",end:"2026-11-19"});
  for(const q of ["rankEnd=2099-01-01","rankEnd=x","rankEnd=2026-11-19&planWeek=2025-12-26"])
    assert.equal((await GET(new Request("https://example.org/api/seo/library-overview?"+q))).status,400);
  actor="collector";
  assert.equal((await GET(new Request("https://example.org/api/seo/library-overview?rankEnd=2026-11-19"))).status,403);
  assert.equal(report.editorial.held,1);
  assert.equal(report.editorial.ready,0);
  assert.equal(report.editorial.research,0);
  assert.equal(report.editorial.reserved,0);
  assert.equal(report.daily[2].current.organicSessions,17);
  assert(report.daily.slice(3).every(d => d.current.organicSessions === null && d.current.clicks === null));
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

test("next week has planning only, even when prior reports and future-dated data exist",()=>{
  const period=overviewPeriod("2026-12-25",now);
  const evidence=source();
  for (const day of ["2026-12-18","2026-12-25"]) {
    evidence.daily.set(day,{...emptyDay(),organicSessions:19,clicks:7});
    evidence.keywords.set(day,[["usa","example",2,3,4]]);
  }
  const report=buildOverview(period,evidence);
  assert.equal(report.window.start,"2026-12-25");
  assert.equal(report.window.end,"2026-12-31");
  assert.equal(report.keywords,null);assert.equal(report.priorTraffic,null);
  assert.equal(report.site.current.daily.length,0);assert.equal(report.site.previous.daily.length,0);
  assert.ok(report.daily.every(day=>day.current.organicSessions===null && day.previous.organicSessions===null));
  assert.ok(Object.values(report.metrics).every(m=>m.current===null && m.previous===null));
});

test("six-site totals compare only identical closed dates and weight GSC positions by impressions",()=>{
  const period=overviewPeriod(undefined,new Date("2026-12-21T04:00:00Z"));
  assert.equal(period.closed,"2026-12-19");
  const evidence={...source(),positions:new Map()};
  for (const [day,impressions,position] of [["2026-12-11",20,8],["2026-12-12",20,6],
      ["2026-12-18",10,2],["2026-12-19",30,6]]) {
    evidence.daily.set(day,{...emptyDay(),impressions,clicks:0,organicSessions:5,organicRegistrations:2});
    evidence.positions.set(day,position);
  }
  const report=buildOverview(period,evidence);
  assert.equal(report.site.current.position,5);
  assert.equal(report.site.previous.position,7);
  assert.equal(report.site.current.clicks,0);
  assert.equal(report.site.current.registrations,null);
  assert.equal(report.site.current.sessions,10);
  evidence.periods.push({start:"2026-12-18",end:"2026-12-19",organicRegistrations:{value:3}});
  evidence.positions.delete("2026-12-19");
  const missing=buildOverview(period,evidence);
  assert.equal(missing.site.current.registrations,3);
  assert.equal(missing.site.current.position,null);
  evidence.daily.delete("2026-12-19");
  const short=buildOverview(period,evidence);
  assert.equal(short.metrics.clicks.current,0);
  assert.equal(short.site.current.clicks,null);
  assert.equal(short.site.current.sessions,null);
  assert.equal(short.site.current.position,null);
});

test("overview renders six domains, evidence gaps, monitoring-only and week navigation without duplicating the primary site",()=>{
  const Module=require("node:module"),original=Module._load;
  const React=require("react"),{renderToStaticMarkup:render}=require("react-dom/server");
  const {clusterWeek}=require("../src/lib/cluster-week.ts");
  const period=overviewPeriod(undefined,now);
  const plan={start:period.start,end:period.end,sites:[{
    siteDomain:"rackrate.org",mode:"content",target:15,reserved:12,remaining:3,excess:2,days:[],tasks:[]
  }]};
  const data=clusterWeek(period,[],plan);
  let ClusterSummary,Weeks;
  try {
    Module._load=function(name,...args) {
      if (name.endsWith(".module.css"))return {};
      if (name==="next/navigation")return {useRouter:()=>({push(){}})};
      if (name==="./DirectorySelect")return {DirectorySelect:({options})=>React.createElement("select",null,
        options.map(({value,label})=>React.createElement("option",{value,key:value},label)))};
      if (name==="./AppLink")return ({href,children})=>React.createElement("a",{href},children);
      if (name==="./PageHeader")return {};
      if (name==="./useSeoAnalytics")return {useOverviewRead:()=>({data,error:null,pending:false})};
      return original.call(this,name,...args);
    };
    ({ClusterSummary}=require("../src/components/ClusterDashboard.tsx"));
    ({Weeks}=require("../src/components/OverviewWeeks.tsx"));
  } finally { Module._load=original; }
  const primary={...buildOverview(period,source()),editorial:{target:75,reserved:60,blocked:3,burst:1}};
  const html=render(React.createElement(ClusterSummary,{primary,week:period.start}));
  for (const domain of ["flatkey.ai","rackrate.org","modelfit.cc","rougecue.org","jev-llm.com","mochichatbot.com"])
    assert.ok(html.includes(domain),domain);
  assert.equal((html.match(/仅观察/g)||[]).length,2);
  assert.match(html,/六站 SEO 成果/);assert.match(html,/超额 2/);assert.match(html,/等待依据 3/);
  assert.match(html,/60 \/ 75/);assert.match(html,/GSC 缺 12-18/);
  assert.match(html,/2026-12-18 至 2026-12-18 对比上周同期 2026-12-11 至 2026-12-11/);
  const expanded=render(React.createElement(ClusterSummary,{expanded:true,week:period.start,initialSite:"rackrate.org"}));
  assert.doesNotMatch(expanded,/flatkey\.ai/);assert.match(expanded,/五站表现/);
  const rack=data.sites.find(s=>s.domain==="rackrate.org");
  rack.plan.tasks=[{id:"task-id",kind:"landing",date:"2026-12-18",action:"preserve",counted:false}];
  rack.current.daily=[{date:"2026-12-18",sessions:7,registrations:2},{date:"2026-12-19",sessions:9,registrations:4},
    {date:"2026-12-20",sessions:null,registrations:null}].map(day=>({...day,clicks:null,impressions:null,position:null}));
  rack.current.gaDays=2;
  const partial=render(React.createElement(ClusterSummary,{expanded:true,week:period.start,initialSite:"rackrate.org",tab:"plan"}));
  assert.match(partial,/16<\/b><small[^>]*>12-18 – 12-19<\/small><small>GA4 2\/3 · 不完整/);
  assert.doesNotMatch(partial,/自然注册|缺少区间去重注册|cluster-tab-registrations/);
  assert.match(partial,/library\?site=rackrate\.org&amp;planWeek=2026-12-18&amp;q=task-id/);
  assert.doesNotMatch(partial,/work\/task-id/);
  const rouge=data.sites.find(s=>s.domain==="rougecue.org");
  rouge.plan={...rack.plan,siteDomain:rouge.domain,target:2,reserved:0,remaining:2,excess:0,tasks:[]};
  const noListings=render(React.createElement(ClusterSummary,{expanded:true,week:period.start,initialSite:rouge.domain,tab:"plan"}));
  assert.match(noListings,/未排期/);assert.match(noListings,/空余 2/);
  const options=render(React.createElement(Weeks,{period}));
  assert.match(options,/下周 · 2026.12.25/);assert.match(options,/当前周 · 2026.12.18/);
  assert.match(options,/2026.12.11/);
  const future=render(React.createElement(Weeks,{period:overviewPeriod("2026-12-25",now)}));
  assert.match(future,/返回当前周/);
});

test("the LA traffic period remains stable after a later close and the original plan is retained",()=>{
  const p=overviewDisplayPeriod("2026-12-18",new Date("2027-01-03T13:00:00Z"));
  assert.deepEqual([p.start,p.end,p.trafficStart,p.trafficEnd],["2026-12-18","2026-12-24","2026-12-17","2026-12-23"]);
  assert.equal(buildOverview(p,source()).daily.length,7);
});
