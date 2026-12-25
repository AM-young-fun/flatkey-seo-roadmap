"use strict";
require("./register-ui-modules.cjs");
const assert=require("node:assert/strict"),test=require("node:test");
const {clusterWeek,clusterWindow}=require("../src/lib/cluster-week.ts");
const {overviewDisplayPeriod}=require("../src/lib/library-overview.ts");
const {clusterReporting,browserDayLA}=require("../src/lib/cluster-reporting.ts");
const {analyticsObservationSchema}=require("../src/lib/seo-analytics.ts");
const period=overviewDisplayPeriod("2026-12-18",new Date("2026-12-25T01:00Z"));
const ga=(property,sessions)=>analyticsObservationSchema.parse({date:"2026-12-23",kind:"ga4-site",source:"google-api",
   complete:true,observedAt:"2026-12-25T01:00:00Z",property,scope:"session-organic-search",sessions,registrations:1,registrationEvidence:"reported_daily_row"});
const gsc=analyticsObservationSchema.parse({date:"2026-12-23",kind:"gsc-site",source:"google-api",
  complete:true,observedAt:"2026-12-25T01:00:00Z",property:"https://modelfit.cc/",clicks:2,impressions:5,position:1});
const raw=()=>clusterWeek(period,[ga("558978062",100),ga("565596386",2),gsc]);
const site=(view,domain="modelfit.cc")=>view.sites.find(s=>s.domain===domain);
const reading=(sessions,start="2026-12-17",end="2026-12-23",fields={})=>({
   channel:"module-traffic",reportingZone:"America/Los_Angeles",windows:[{start,end,peers:[
    {site:"modelfit.cc",method:"source_hour_filter_scalar",sourceTimezone:"Asia/Shanghai",
     at:"2026-12-25T01:00Z",source:"a".repeat(64),sessions,freshness:sessions==null?"empty":"observed",...fields}]}]});
const day="2026-12-23";
test("closed archive stays on the same two LA weeks even after the Beijing date advances",()=>{
 for(const when of ["2026-12-25T02:00Z","2026-12-25T16:00Z","2026-12-29T16:00Z"]){
  const p=overviewDisplayPeriod("2026-12-18",new Date(when));
  assert.deepEqual(clusterWindow(p),{current:{start:"2026-12-17",end:day},previous:{start:"2026-12-10",end:"2026-12-16"}});
  assert.equal(p.start,"2026-12-18");
 }
});
test("hide unaligned GA4 only, retain original evidence, all GSC samples and LA-native traffic",()=>{
 const archive=raw(),view=clusterReporting(archive,[]);
 assert.equal(site(archive).current.daily.at(-1).sessions,100);
 assert.equal(site(view).current.daily.at(-1).sessions,null);
 assert.equal(site(view).current.daily.at(-1).clicks,2);
 assert.equal(site(view,"rougecue.org").current.daily.at(-1).sessions,2);
 assert.ok(view.sites.every(r=>r.current.registrations===null && r.current.daily.every(d=>d.registrations===null)));
});
test("weekly scalars cannot be distributed across missing days or counted as a registration",()=>{
 const view=clusterReporting(raw(),[reading(6,undefined,undefined,{freshness:"intraday"}),reading(3,"2026-12-10","2026-12-16")]);
 assert.equal(view.provisional,true);assert.equal(site(view).current.sessions,6);
 assert.equal(site(view).previous.sessions,3);assert.equal(site(view).current.gaDays,0);
 assert.ok(site(view).current.daily.every(d=>d.sessions===null));assert.ok(!JSON.stringify(view).includes("a".repeat(64)));
});
test("empty, unverified and shifted rows stay unknown; true zero is measurable",()=>{
 for(const r of [[reading(null)],[reading(4,day,day)],[reading(2,undefined,undefined,{method:"native_scalar"})],
   [reading(5,"2026-12-16","2026-12-22")],[reading(5),reading(7)],[reading(5,undefined,undefined,{source:null})]]){
   assert.equal(site(clusterReporting(raw(),r)).current.sessions,null);
 }
 const zero=site(clusterReporting(raw(),[reading(0),reading(0,day,day)]));
 assert.equal(zero.current.sessions,0);assert.equal(zero.current.daily.at(-1).sessions,0);
 assert.equal(zero.current.gaDays,1);
});
test("single-day browser projection never inherits a Shanghai native observation",()=>{
 const row={kind:"organicSessions",start:day,end:day,freshness:"observed",value:700};
 const browser={cutoff:day,ga4:[{...row,site:"modelfit.cc"},{...row,site:"rackrate.org"},{...row,site:"flatkey.ai"}]};
 assert.deepEqual(browserDayLA(browser,[reading(6)]).ga4,[browser.ga4[2]]);
 const result=browserDayLA(browser,[reading(5,day,day)]).ga4;
 assert.equal(result.find(r=>r.site==="modelfit.cc").value,5);
 assert.equal(browser.ga4[0].value,700);assert.equal(result.length,2);
 assert.equal(browserDayLA(null,[reading(3)]),null);
});

const jev="jev-llm.com";
const jevWeek=(sessions,other={})=>reading(sessions,undefined,undefined,
  {site:jev,sourceTimezone:"America/Los_Angeles",method:"native_scalar",...other});
const fullSeries=()=>clusterWeek(period,Array.from({length:14},(_,i)=>({
  ...ga("555043733",22),date:"2026-12-"+(10+i),
})));
test("JEV uses the native period sessions before a full daily sum and retains both original series",()=>{
 const archive=fullSeries(),prior=jevWeek(150);
 Object.assign(prior.windows[0],{start:"2026-12-10",end:"2026-12-16"});
 const row=site(clusterReporting(archive,[jevWeek(153),prior]),jev);
 assert.equal(row.current.sessions,153);
 assert.equal(row.previous.sessions,150);
 assert.equal(row.current.sessionBasis,"period");
 assert.equal(row.previous.sessionBasis,"period");
 assert.equal(row.current.daily.reduce((n,d)=>n+d.sessions,0),154);
 assert.equal(row.current.gaDays,7);
 assert.equal(site(archive,jev).current.sessions,154);
 assert.equal(row.current.registrations,null);
 assert.equal(site(clusterReporting(archive,[jevWeek(0)]),jev).current.sessions,0);
});
test("unaligned and conflicting period values never override complete native daily evidence",()=>{
 const archive=fullSeries();
 for(const reports of [[jevWeek(null)],[jevWeek(153),jevWeek(156)],[jevWeek(121,{method:"source_hour_filter_scalar"})]]){
   const row=site(clusterReporting(archive,reports),jev);
   assert.equal(row.current.sessions,154);
   assert.equal(row.current.sessionBasis,"daily");
 }
 const view=clusterReporting(archive,[jevWeek(153,{freshness:"intraday"})]);
 assert.equal(view.provisional,true);
 assert.equal(site(view,jev).current.sessionProvisional,true);
 assert.equal(site(view,jev).previous.sessionBasis,"daily");
 assert.equal(site(view,jev).previous.sessionProvisional,false);
});
