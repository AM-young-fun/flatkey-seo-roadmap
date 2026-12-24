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
