"use strict";
require("./register-ui-modules.cjs");
const {test}=require("node:test"),assert=require("node:assert/strict");
const {advanceSignal,signalSchema,readSignalArgs,overviewForDisplay}=require("../src/lib/seo-signals.ts");
const day="2026-12-24",now=new Date(day+"T12:00:00Z"),at=now.toISOString(),end="2026-12-23",a="a".repeat(64);
const gsc=["flatkey.ai","jev-llm.com","mochichatbot.com","rackrate.org","modelfit.cc","rougecue.org"].map((site,i)=>({
  site,source:String(i).repeat(64),at,clicks:i===5?null:i,impressions:i===5?null:100,position:i===5?null:9.5
}));
const ga4=[{site:"flatkey.ai",source:"6".repeat(64),at,start:end,end,kind:"organicSessions",value:207,freshness:"intraday"}];
const week={source:"7".repeat(64),at,days:Array.from({length:7},(_,i)=>({date:"2026-12-"+(17+i),clicks:0,impressions:100}))};
const report={site:"flatkey.ai",source:a,channel:"overview",observedAt:at,day,cutoff:end,releaseAllowed:false,status:"preliminary",gsc,ga4,week};
const cohort=(kind,start,finish,value,source)=>({...ga4[0],kind,start,end:finish,value,source:source.repeat(64),freshness:"observed"});
// Generated examples only. Browser evidence and exact counts stay private.
const matched=[
 cohort("users","2026-12-18",end,800,"8"),cohort("registeredUsers","2026-12-18",end,64,"9"),
 cohort("users","2026-12-11","2026-12-16",600,"b"),cohort("registeredUsers","2026-12-11","2026-12-16",30,"c")
];
function matchedView(rows,extra={}){
 const r=advanceSignal(null,{report:{...report,ga4:rows,...extra},expectedRevision:0},new Date(extra.observedAt??at));
 return overviewForDisplay(r,r.report.cutoff);
}
test("matched Friday windows isolate session-attributed users from rolling and first-user evidence",()=>{
 const items=[...ga4,cohort("users","2026-12-17",end,900,"d"),cohort("registeredUsers","2026-12-17",end,77,"e"),
  cohort("organicRegistrations","2026-12-18",end,55,"f"),...matched].reverse();
 const result=matchedView(items);
 assert.deepEqual(matchedView([...items].reverse()).sessionPeriods,result.sessionPeriods);
 assert.deepEqual(result.sessionPeriods,[
  {start:"2026-12-18",end,users:800,registrations:64,rate:64/800},
  {start:"2026-12-11",end:"2026-12-16",users:600,registrations:30,rate:30/600}]);
 assert(!JSON.stringify(result).includes("source"));
 assert.equal(matchedView(items.slice(4)).sessionPeriods,null);
 const {createElement:h}=require("react"),{renderToStaticMarkup:html}=require("react-dom/server");
 const ext=require.extensions[".css"];
 try{
  require.extensions[".css"]=m=>{m.exports={}};
  const {BrowserTraffic}=require("../src/components/OverviewBrowser.tsx");
  const page=html(h(BrowserTraffic,{report:result}));
  for(const s of ["8.00%","5.00%","8.56%","12.18","12.11","12.16","12.23","800","600"])assert(page.includes(s),s);
  assert(!page.includes("6.88%")); // first-user count is not the session numerator
  const incomplete=html(h(BrowserTraffic,{report:matchedView([matched[1]])}));
  assert(!/NaN|Infinity|undefined|0\.00%/.test(incomplete));
 }finally{if(ext)require.extensions[".css"]=ext;else delete require.extensions[".css"];}
});
test("a missing or zero denominator stays unknown, observed zero signups are counted",()=>{
 for(const items of [[matched[1]],[matched[0]],[{...matched[0],value:null,freshness:"empty"},matched[1]],
   matched.slice(0,2).map(x=>({...x,value:0}))]){
  const periods=matchedView(items).sessionPeriods;
  assert.equal(periods[0].rate,null);
  assert.deepEqual(periods[1],{start:"2026-12-11",end:"2026-12-16",users:null,registrations:null,rate:null});
 }
 assert.equal(matchedView([matched[0],{...matched[1],value:0}]).sessionPeriods[0].rate,0);
 assert.equal(matchedView([matched[0],matched[3]]).sessionPeriods[1].rate,null);
});
test("the exception covers only exact matched Flatkey user windows and preserves revision protection",()=>{
 for(const patch of [{site:"rougecue.org"},{start:"2026-12-19"},{end:"2026-12-21"},{start:"2026-12-11"},
    {kind:"payers"},{kind:"purchaseAmount"},{kind:"organicSessions"},{kind:"totalSessions"},
    {source:matched[0].source},{value:801},{value:1.25},{freshness:"intraday"}]){
  assert(!signalSchema.safeParse({...report,ga4:[matched[0],{...matched[1],...patch}]}).success,JSON.stringify(patch));
 }
 const prev=advanceSignal(null,{report,expectedRevision:0},now);
 const appended={...report,ga4:[...ga4,...matched],source:"d".repeat(64)};
 const next=advanceSignal(prev,{report:appended,expectedRevision:1},now);
 assert.equal(next.revision,2);
 assert.equal(advanceSignal(next,{report:appended,expectedRevision:1},now),next);
 assert.throws(()=>advanceSignal(prev,{report:appended,expectedRevision:0},now),/revision_conflict/);
 assert.throws(()=>advanceSignal(next,{report:{...report,source:"e".repeat(64)},expectedRevision:2},now),/source_conflict/);
});
test("identical GA4 event bytes need two verified, independent acquisition scopes",()=>{
 const pair={firstUser:"d".repeat(64),session:"e".repeat(64)};
 const acquired={...matched[1],kind:"organicRegistrations",at:"2026-12-24T11:34:45Z"};
 const registered={...matched[1],sameBytesEvidence:pair};
 const accept=(list)=>signalSchema.safeParse({...report,ga4:list}).success;
 for(const rows of [[acquired,registered,matched[0]],[matched[0],registered,acquired]]){
  const v=matchedView(rows);
  assert.equal(v.sessionPeriods[0].rate,.08);
  assert(!JSON.stringify(v).includes(pair.firstUser));
  assert(!JSON.stringify(v).includes(pair.session));
 }
 for(const change of [{sameBytesEvidence:undefined},{sameBytesEvidence:{...pair,session:pair.firstUser}},
  {sameBytesEvidence:{...pair,session:registered.source}},{sameBytesEvidence:{...pair,firstUser:report.source}},
  {at:acquired.at},{at:acquired.at.replace("45Z","45.000Z")},{value:63},{kind:"registrations"},
  {source:"f".repeat(64)},{freshness:"intraday"},{site:"modelfit.cc"},{start:"2026-12-17"}]){
   assert(!accept([acquired,{...registered,...change},matched[0]]),JSON.stringify(change));
 }
 assert(!accept([registered,matched[0]]));
 assert.equal(matchedView([acquired,registered]).sessionPeriods[0].rate,null);
 assert(!accept([acquired,registered,{...acquired,kind:"registrations"},matched[0]]));
 assert(!accept([acquired,{...registered,kind:"users"}]));
 assert(!accept([{...acquired,kind:"registrations"},registered,matched[0]]));
});
test("a Friday cutoff uses single days and a Thursday shares the original seven-day exports",()=>{
 const friday="2026-12-18",thursday="2026-12-17";
 for(const cutoff of [friday,thursday]){
  const seen=(cutoff===friday?"2026-12-19":"2026-12-18")+"T12:00:00.000Z";
  const data=matched.slice(0,2).map(x=>({...x,at:seen,start:cutoff===friday?friday:"2026-12-11",end:cutoff}));
  const patch={observedAt:seen,day:seen.slice(0,10),cutoff,week:null,gsc:gsc.map(x=>({...x,at:seen}))};
  const rows=matchedView(data,patch).sessionPeriods;
  assert.equal(rows[0].rate,64/800);
  if(cutoff===thursday){
   const rolling=matchedView(data.map(x=>({...x,freshness:"intraday"})),patch);
   assert.equal(rolling.sessionPeriods,null);
   assert.equal(rolling.ga4.length,2);
  }
  assert.equal(rows[1].end,cutoff===friday?"2026-12-11":"2026-12-10");
  assert(!signalSchema.safeParse({...report,...patch,ga4:[...data,{...data[0],source:"b".repeat(64)}]}).success);
 }
});
test("browser overview is a dated, provisional channel with six exact origins, never an analytics import",()=>{
 assert(readSignalArgs.safeParse({day,channel:"overview"}).success);
 const rec=advanceSignal(null,{report,expectedRevision:0},now);
 assert.equal(rec.report.gsc[5].impressions,null);
 assert.equal(rec.report.ga4[0].value,207);
 assert.equal(advanceSignal(rec,{report,expectedRevision:0},now),rec);
 assert.equal(overviewForDisplay(rec,end).cutoff,end);
 assert.equal(overviewForDisplay(rec,"2026-12-22"),null);
 assert.equal(overviewForDisplay(rec,"2026-12-24"),null);
 assert.equal(overviewForDisplay(null,end),null);
 for(const patch of [{status:"final"},{releaseAllowed:true},{cutoff:"2026-12-22"},{observedAt:day+"T06:00:00Z"},
  {gsc:gsc.slice(1)},{gsc:gsc.map((r,i)=>i===1?gsc[0]:r)}, {ga4:[...ga4,...ga4]},
  {week:{...week,days:week.days.slice(1)}},{week:{...week,days:week.days.map(r=>({...r,clicks:2}))}},
  {gsc:gsc.map((r,i)=>i===4?{...r,clicks:101}:r)}, {gsc:gsc.map((r,i)=>i===2?{...r,position:null}:r)},
  {ga4:ga4.map(r=>({...r,site:"rackrate.org",kind:"registrations"}))},
  {ga4:ga4.map(r=>({...r,at:day+"T05:00:00Z"}))},{ga4:ga4.map(r=>({...r,at:day+"T13:00:00Z"}))},
  {ga4:ga4.map(r=>({...r,start:"2026-12-16"}))}, {ga4:ga4.map(r=>({...r,freshness:"final"}))},
  {ga4:ga4.map(r=>({...r,source:gsc[0].source}))}, {ga4:ga4.map(r=>({...r,sourceUrl:"private"}))}])
  assert(!signalSchema.safeParse({...report,...patch}).success,JSON.stringify(patch));
});
test("append can fill real gaps without dropping or reinterpreting a captured source",()=>{
 const prev=advanceSignal(null,{report,expectedRevision:0},now);
 const add={...report,source:"9".repeat(64),ga4:[...ga4,{...ga4[0],kind:"totalSessions",value:951,source:"8".repeat(64)}]};
 const rec=advanceSignal(prev,{report:add,expectedRevision:1},now);
 assert.equal(rec.revision,2);
 for(const patch of [{ga4:[]},{week:null},{ga4:[{...ga4[0],value:300}]},
 {gsc:gsc.map((r,i)=>i===1?{...r,clicks:4}:r)}]){
  assert.throws(()=>advanceSignal(prev,{report:{...add,...patch},expectedRevision:1},now));
 }
});
test("the last LA day follows both DST offsets, even before the next scheduled job",()=>{
 const at="2026-07-17T07:01:00.000Z";
 const summer={...report,day:"2026-07-17",cutoff:"2026-07-16",observedAt:at,week:null,ga4:[],gsc:gsc.map(r=>({...r,at}))};
 assert(signalSchema.safeParse(summer).success);
 assert(!signalSchema.safeParse({...summer,cutoff:"2026-07-17"}).success);
});

test("only the public landing subset and dated totals reach the browser, without raw files or an inferred delta",()=>{
 const enriched={...report,ga4:[...ga4,{...ga4[0],start:"2026-12-17",source:"8".repeat(64),value:1200}],
  landing:{source:"9".repeat(64),at,rows:400,visibleSum:1198,sessions:1200,items:[{path:"/prompts",sessions:52}]}};
 const saved=advanceSignal(null,{report:enriched,expectedRevision:0},now);
 const display=overviewForDisplay(saved,end);
 assert(!JSON.stringify(display).includes("source"));
 for(const path of ["/profile","/blog?user=1","/tools/private","//test.com","/models/token","/blog/123456789","/dashboard/overview"]){
   assert(!signalSchema.safeParse({...enriched,landing:{...enriched.landing,items:[{path,sessions:2}]}}).success,path);
 }
 assert(!signalSchema.safeParse({...enriched,landing:{...enriched.landing,sessions:1198}}).success);
 const {createElement:h}=require("react"),{renderToStaticMarkup:html}=require("react-dom/server");
 const ext=require.extensions[".css"];
 try{
   require.extensions[".css"]=m=>{m.exports={}};
   const {BrowserTraffic,ObservationSwitch}=require("../src/components/OverviewBrowser.tsx");
   const page=html(h(BrowserTraffic,{report:display}));
   assert.match(page,/12\.17 – 12\.23/);assert.match(page,/1,200/);assert.match(page,/207/);
   assert.match(page,/https:\/\/flatkey\.ai\/prompts/);assert.match(page,/1,198/);
   assert(!page.includes("undefined"));assert(!page.includes("上期"));
   const toggle=html(h(ObservationSwitch,{current:"new",prior:"old",label:"selection",showCurrent:true,onChange(){}}));
   assert.match(toggle,/aria-pressed="true">new/);assert.match(toggle,/aria-pressed="false">old/);
 } finally {if(ext)require.extensions[".css"]=ext;else delete require.extensions[".css"];}
});
test("GA4 attribution and count checks reject mis-scoped numbers without blocking a real empty report",()=>{
 const item=ga4[0], ui={...item,site:"rackrate.org",source:"8".repeat(64),freshness:"empty",value:null};
 assert(signalSchema.safeParse({...report,ga4:[item,ui]}).success);
 for(const r of [{...ui,value:0},{...ui,site:"invalid.io"},{...ui,source:item.source},{...ui,kind:"totalSessions"}])
   assert(!signalSchema.safeParse({...report,ga4:[item,r]}).success);
 const unique={...item,kind:"users",source:"9".repeat(64),start:"2026-12-17",value:150};
 const signups={...unique,kind:"registeredUsers",value:12,source:"8".repeat(64)};
 assert(signalSchema.safeParse({...report,ga4:[unique,signups]}).success);
 assert(!signalSchema.safeParse({...report,ga4:[unique,{...signups,value:151}]}).success);
});
test("LA midnight advances the closed date inside a single Beijing day without reusing prior exports",()=>{
 const t=day+"T05:20:00.000Z",prior="2026-12-22";
 const am={...report,cutoff:prior,observedAt:t,source:"b".repeat(64),week:null,
   gsc:gsc.map((r,i)=>({...r,source:("f"+i).repeat(32),at:t})),
   ga4:ga4.map(x=>({...x,start:prior,end:prior,at:t,source:"c".repeat(64)}))};
 const first=advanceSignal(null,{report:am,expectedRevision:0},new Date(t));
 const second=advanceSignal(first,{report,expectedRevision:1},now);
 assert.equal(second.revision,2);
 assert.equal(first.report.cutoff,prior);
 assert.equal(overviewForDisplay(first,end),null);
 assert.equal(overviewForDisplay(second,end).ga4[0].value,207);
 assert.throws(()=>advanceSignal(second,{report:am,expectedRevision:2},now),/source_conflict/);
 for(const reuse of [
    {...report,ga4:[{...ga4[0],source:am.ga4[0].source}]},
    {...report,week:{...week,source:am.gsc[0].source}},
    {...report,gsc:gsc.map((x,i)=>i?x:{...x,source:am.gsc[0].source})}
 ])assert.throws(()=>advanceSignal(first,{report:reuse,expectedRevision:1},now),/source_conflict/);
});
