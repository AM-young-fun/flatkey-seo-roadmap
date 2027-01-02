"use strict";
require("./register-ui-modules.cjs");
const test=require("node:test"),assert=require("node:assert/strict");
const {advanceSignal,signalSchema}=require("../src/lib/seo-signals.ts");
const {buildSignals}=require("../src/lib/overview-signals.ts");
test("child Ahrefs receipts require a matching site, project and totals",()=>{
 const {readSignalArgs,ahrefsProjects}=require("../src/lib/seo-signals.ts");
 const at=new Date("2026-12-31T07:15:00Z"),day="2026-12-31";
 const rows=Object.entries(ahrefsProjects).map(([site,projectId],i)=>({
   channel:"site-ahrefs",day,site,projectId,scope:"subdomains",observedAt:at.toISOString(),
   source:String(i+1).repeat(64),releaseAllowed:false,
   metrics:{dr:0,ur:0,backlinks:4,referringDomains:3,organicTraffic:0,organicKeywords:0,top3OrganicKeywords:0},
   breakdown:{followLinks:3,nonfollowLinks:1,followDomains:2,nonfollowDomains:1},visibility:{pages:0,prompts:0}
 }));
 const saved=rows.map(report=>advanceSignal(null,{expectedRevision:0,report},at));
 assert.equal(new Set(saved.map(x=>x.digest)).size,3);
 for(const r of rows)assert(readSignalArgs.safeParse({day,site:r.site,channel:r.channel}).success);
 assert(!readSignalArgs.safeParse({day,channel:"site-ahrefs"}).success);
 assert(!readSignalArgs.safeParse({day,site:rows[0].site,channel:"ahrefs"}).success);
 assert(!signalSchema.safeParse({...rows[0],projectId:rows[1].projectId}).success);
 assert(!signalSchema.safeParse({...rows[0],site:"flatkey.ai"}).success);
 assert(!signalSchema.safeParse({...rows[0],metrics:{...rows[0].metrics,backlinks:5}}).success);
 assert.throws(()=>advanceSignal(saved[0],{expectedRevision:1,report:rows[1]},at),/source_conflict/);
 assert.equal(advanceSignal(saved[0],{expectedRevision:0,report:rows[0]},at),saved[0]);
});
const hash="a".repeat(64),day="2026-12-24",now=new Date(day+"T07:00:00Z");
const base={day,observedAt:now.toISOString(),source:hash,site:"flatkey.ai",releaseAllowed:false};
const item={date:"2026-12-18",sourceHash:hash,sourceUrl:"https://ai.google.dev/gemini-api/docs/changelog",title:"New release"};
const report={...base,items:[item],channel:"topics"};
const args={expectedRevision:0,report};
const range={start:"2026-12-18",end:day};
const data={ahrefs:null,ctr:null,topics:[report],loops:[],missing:[]};
test("a sparse historical week selects the exact previous capture weekday and makes no CTR request",async t=>{
 const Module=require("node:module"),load=Module._load,calls=[];
 const table={findMany:async()=>[]};
 t.mock.method(Module,"_load",function(id,...rest){
   if(id==="../prisma")return {prisma:{seoReportVersion:table,seoWorkflowRecord:table}};
   if(id==="./seo-signals"&&rest[0]?.filename.endsWith("services/overview-signals.ts"))
    return {readSignal:async(day,channel,span)=>{
      calls.push([day,channel,span]);
      return {report:{channel,day:span?"2026-12-21":day}};
    }};
   return load.call(this,id,...rest);
 });
 const {overviewSources}=require("../src/lib/services/overview-signals.ts");
 const result=await overviewSources("2026-12-24","2026-12-18",false);
 assert.deepEqual(calls,[["2026-12-24","ahrefs",6],["2026-12-14","ahrefs",0]]);
 assert.equal(result.previousAhrefs.day,"2026-12-14");
 assert.deepEqual(result.missing,[]);
});
test("topic sources bind publication date and a public origin; replay does not write",()=>{
 const saved=advanceSignal(null,args,now);
 assert.equal(advanceSignal(saved,args,now),saved);
 for(const patch of [{date:"2026-12-17"},{date:"2026-12-25"},{sourceUrl:"https://user@ai.google.dev/releases"},{sourceUrl:"https://ai.google.dev.other.com/changelog"}])
   assert(!signalSchema.safeParse({...report,items:[{...item,...patch}]}).success);
 for(const patch of [{releaseAllowed:true},{items:[]},{items:[item,item]},{delivered:1}])
   assert(!signalSchema.safeParse({...report,...patch}).success);
 const changed={...report,items:[{...item,title:"Changed"}]};
 assert.throws(()=>advanceSignal(saved,{...args,report:changed},now),/revision_conflict/);
 assert.throws(()=>advanceSignal(saved,{expectedRevision:1,report:changed},now),/source_conflict/);
 assert.throws(()=>advanceSignal(saved,{expectedRevision:1,report:{...changed,source:"b".repeat(64)}},now),/source_conflict/);
 assert.throws(()=>advanceSignal(null,args,new Date(+now+86400000)),/invalid_date/);
});
test("dated topic leads age out. Repeated model observations, empty scans and stale event orders add no noise",()=>{
 const loop={report:{id:"seo-loop-20261224-models-2",day,actions:[{id:"a",title:"recent",url:"https://flatkey.ai/models/recent"}]},publishedAt:base.observedAt};
 const sources={...data,topics:[report,report],loops:[loop,loop,{...loop,report:{...loop.report,actions:[]}}]};
 const slot={kind:"new",date:day,order:{id:"order",country:"US",date:day,lane:"extra",title:"Model title",state:"research"}};
 const slots=[slot,{...slot,order:{...slot.order,id:"other",story:{kind:"planned_hotspot",expiresAt:day+"T00:00:00Z"}}}];
 const snap={flatkeyWeeks:[{start:range.start,agendaVersion:1,slots,items:[]}],tasks:[]};
 const feed=buildSignals(range,snap,null,sources,now);
 assert.deepEqual(feed.topics.map(t=>t.kind),["lead","model","series"]);
 assert.equal(feed.topics[0].status,"pending");
 assert.equal(buildSignals(range,undefined,null,data,new Date(+now+86400000)).topics.length,0);
});
test("the current execution week does not inherit topics from the preceding Thursday",()=>{
 const current={start:"2026-12-25",end:"2026-12-31",current:"2026-12-25"};
 const sources={...data,topics:[{...report,items:[
   {...item,date:"2026-12-24",title:"old week"},
   {...item,date:"2026-12-25",title:"current week"},
 ]}]};
 const feed=buildSignals(current,undefined,null,sources,new Date("2026-12-25T07:00:00Z"));
 assert.deepEqual(feed.topics.map(t=>t.title),["current week"]);
});
test("Ahrefs does not accept a different target or an all-time total as a second measure",()=>{
 const r={...base,channel:"ahrefs",urUrl:"https://flatkey.ai/",visibility:{prompts:2,pages:1,platforms:[]},
   metrics:{dr:40,ur:4.9,backlinks:8,referringDomains:5,organicTraffic:2,organicKeywords:3,top3OrganicKeywords:1}};
 assert(signalSchema.safeParse(r).success);
 for(const patch of [{urUrl:"https://example.org/"},{metrics:{...r.metrics,allTime:100}},{metrics:{...r.metrics,dr:101}}])
   assert(!signalSchema.safeParse({...r,...patch}).success);
});
test("Top 10 uses the original CTR bands and distinct results, never credits a publication",()=>{
 const comparison={intent:"a",titleSnippet:"b",structure:"c",internalLinks:"d",technical:"e"};
 const result={rank:1,url:"https://www.example.org/path",bodyVerified:false,angle:"demo"};
 const pair={path:"/blog/sample",query:"API",country:"US",queryLanguage:"unknown",impressions:100,clicks:0,position:9.4,
   visits:null,pairVerified:false,finalityConfirmed:false,validThrough:null,comparison,hypotheses:[],gaps:[],results:[result]};
 const check=patch=>signalSchema.safeParse({...base,channel:"ctr",start:"2026-11-25",end:"2026-12-22",items:[{...pair,...patch}]}).success;
 assert(check({}));
 for(const p of [{position:10.01},{impressions:99},{clicks:1},{position:2,clicks:3},{path:"//evil.ai"},
   {results:[result,result]},{results:[{...result,url:"https://127.0.0.1/path"}]},{delivered:true}])assert(!check(p));
});

test("Ahrefs accepts complete market detail only and preserves previous summary-only records",()=>{
 const t={keyword:"test",country:"US",rank:1,url:"https://flatkey.ai/blog/test",updated:"7天前"};
 const r={...base,channel:"ahrefs",urUrl:"https://flatkey.ai/",visibility:{prompts:2,pages:1,platforms:[]},
   metrics:{dr:40,ur:4.9,backlinks:8,referringDomains:5,organicTraffic:2,organicKeywords:3,top3OrganicKeywords:1}};
 assert(signalSchema.safeParse({...r,rankings:[t,{...t,country:"ES"},{...t,keyword:"abc",rank:4},{...t,keyword:"def",rank:100}]}).success);
 for(const rankings of [[],[t,t],[{...t,rank:4}],[{...t,url:"https://example.org/"}],[t,{...t,keyword:"other"}]])
   assert(!signalSchema.safeParse({...r,rankings}).success);
});
test("registration-only evidence never fills a session denominator or a different window",()=>{
 const {buildOverview,overviewPeriod}=require("../src/lib/library-overview.ts");
 const periods=[
  {start:"2026-12-18",end:"2026-12-22",registrations:30,organicRegistrations:5,allSource:"b".repeat(64),organicSource:"c".repeat(64)},
  {start:"2026-12-11",end:"2026-12-15",registrations:20,organicRegistrations:3,allSource:"d".repeat(64),organicSource:"e".repeat(64)}];
 const input={...base,channel:"registration",property:"541304395",timezone:"America/Los_Angeles",
  registrationScope:"property-distinct-first-user-v1",event:"sign_up_success",metric:"totalUsers",periods};
 const saved=advanceSignal(null,{expectedRevision:0,report:input},now);
 assert.equal(advanceSignal(saved,{expectedRevision:0,report:input},now),saved);
 for(const patch of [{site:"rackrate.org"},{periods:periods.slice(1)},{periods:[...periods].reverse()},
    {periods:[{...periods[0],organicRegistrations:31},periods[1]]},{metric:"eventCount"},{timezone:"UTC"},{users:1}]){
   assert(!signalSchema.safeParse({...input,...patch}).success);
 }
 assert.throws(()=>advanceSignal(saved,{expectedRevision:1,report:{...input,source:"f".repeat(64)}},now),/source_conflict/);
 const window=overviewPeriod(null,now),source={daily:new Map(),periods:[],registrationPeriods:periods};
 const v=buildOverview(window,source);
 assert.equal(v.metrics.totalRegistrations.current,30);
 assert.equal(v.metrics.organicRegistrations.previous,3);
 assert.equal(v.site.current.registrations,5);
 assert.equal(v.metrics.organicSessions.current,null);
 assert.equal(buildOverview({...window,closed:"2026-12-21"},source).metrics.totalRegistrations.current,null);
 const conflict={...source,periods:[{start:periods[0].start,end:periods[0].end,totalRegistrations:{value:39}}]};
 assert.equal(buildOverview(window,conflict).metrics.totalRegistrations.current,null);
});

test("archived weeks have their own topics and distinct comparable Ahrefs dates, never live CTR or neighbouring captures",()=>{
 const previous={...range,current:"2026-12-25"};
 const a={...base,channel:"ahrefs",overviewObservedAt:base.observedAt,urUrl:"https://flatkey.ai/",metrics:{dr:12}};
 const before={...a,day:"2026-12-17",overviewObservedAt:"2026-12-17T07:00:00Z",source:"b".repeat(64),metrics:{dr:9}};
 const later=new Date("2027-01-01T08:00:00Z");
 const project=(ahrefs,previousAhrefs)=>buildSignals(previous,undefined,null,{...data,ahrefs,previousAhrefs,ctr:{day:"2027-01-01"}},later);
 const r=project(a,before);
 assert.equal(r.start,range.start);assert.equal(r.day,range.end);
 assert.equal(r.topics[0].title,item.title);assert.equal(r.previousMetrics.dr,9);assert.equal(r.ctr,null);
 assert.equal(project({...a,day:"2026-12-25"},before).ahrefs,null);
 const ref=buildSignals({...previous,start:"2026-12-25",end:"2026-12-31",current:"2026-12-25"},undefined,null,{...data,referenceAhrefs:a},later);
 assert.equal(ref.ahrefs,null);
 assert.equal(ref.referenceAhrefs.day,"2026-12-24");
 assert.equal(ref.previousMetrics,null);
 for(const bad of [{...before,source:hash},{...before,overviewObservedAt:null},{...before,day:"2026-12-16"},
   {...before,overviewObservedAt:"2026-12-17T15:00:00Z"}])
   assert.equal(project(a,bad).previousMetrics,null);
});

test("a preliminary site report stays separate and rejects mixed dates, conflicting measurements and missing quality",()=>{
 const row={metric:"totalSessions",observedAt:"2026-12-28T09:31:00Z",sessions:20,quality:"intraday",sampled:false,coverage:100};
 const report={...base,day:"2026-12-28",observedAt:row.observedAt,channel:"native-preview",
  property:"541304395",timezone:"America/Los_Angeles",date:"2026-12-27",rows:[row]};
 const search={property:"sc-domain:flatkey.ai",type:"web",status:"partial",observedAt:row.observedAt,clicks:1,impressions:10,position:4};
 assert.equal(signalSchema.safeParse({...report,search}).success,true);
 for(const patch of [{status:"observed"},{clicks:12},{property:"sc-domain:other.ai"},{observedAt:"2026-12-27T10:00:00Z"}])
  assert.equal(signalSchema.safeParse({...report,search:{...search,...patch}}).success,false);
 const now=new Date("2026-12-28T10:00:00Z");
 const stored=advanceSignal(null,{report,expectedRevision:0},now);
 assert.equal(stored.revision,1);
 assert.equal(advanceSignal(stored,{report,expectedRevision:1},now),stored);
 assert.throws(()=>advanceSignal(stored,{report:{...report,source:"c".repeat(64)},expectedRevision:1},now),/source_conflict/);
 for(const patch of [{date:report.day},{site:"other.ai"},{rows:[]},{rows:[row,row]},
  {rows:[{...row,coverage:99}]},{rows:[{...row,sampled:true}]},{rows:[{...row,sessions:0}]},
  {rows:[{...row,quality:"observed"}]},{rows:[row,{...row,metric:"organicSessions",sessions:21}]},
  {rows:[row,{...row,metric:"organicSessions",observedAt:"2026-12-27T10:00:00Z"}]}])
  assert.equal(signalSchema.safeParse({...report,...patch}).success,false);
 assert.equal(signalSchema.safeParse({...report,rows:[row,{...row,metric:"organicSessions",sessions:5}]}).success,true);
});

test("four-site observations extend a historical single-site report without replacing original evidence",()=>{
 const observedAt="2026-12-28T09:31:00Z";
 const original={...base,day:"2026-12-28",observedAt,channel:"native-preview",property:"541304395",
   date:"2026-12-27",timezone:"America/Los_Angeles",rows:[{observedAt,metric:"totalSessions",
     sessions:20,quality:"intraday",coverage:100,sampled:false}]};
 const now=new Date("2026-12-28T10:30:00Z");
 const previous=advanceSignal(null,{report:original,expectedRevision:0},now);
 const site=(site,property,ga4Timezone)=>({site,property,ga4Timezone,rows:[]});
 const flat=site("flatkey.ai","541304395","America/Los_Angeles");
 flat.rows=[{...original.rows[0],source:original.source}];
 const rack=site("rackrate.org","558899190","Asia/Shanghai");
 rack.search={observedAt,property:"https://rackrate.org/",type:"web",clicks:0,impressions:6,position:72.2,status:"partial",source:"c".repeat(64)};
 const model=site("modelfit.cc","558978062","Asia/Shanghai"),rouge=site("rougecue.org","565596386","America/Los_Angeles");
 const {property:_property,rows:_rows,...scope}=original;
 const report={...scope,source:"f".repeat(64),sites:[flat,rack,model,rouge]};
 const append=changes=>advanceSignal(previous,{report:{...report,...changes},expectedRevision:1},now);
 const extended=append({});
 assert.equal(extended.revision,2);
 const {nativePreviewForDisplay}=require("../src/lib/native-preview.ts");
 const {dashboardRange}=require("../src/lib/seo-date-range.ts");
 const atSlot=new Date("2026-12-29T03:00:00Z");
 assert.equal(dashboardRange(1,atSlot).end,report.date);
 assert.equal(nativePreviewForDisplay(extended.report,atSlot).pendingDate,undefined);
 const next=nativePreviewForDisplay(extended.report,new Date("2026-12-29T08:00:00Z"));
 assert.equal(next.date,report.date);
 assert.equal(next.pendingDate,"2026-12-28");
 assert.equal(next.sites[1].search.clicks,0);
 assert.equal(next.sites[1].rows.length,0);
 assert.equal(JSON.stringify(next).includes(report.source),false);
 assert.equal(nativePreviewForDisplay(extended.report,new Date("2026-12-28T07:59:59Z")),null);
 assert.equal(nativePreviewForDisplay(previous.report,new Date("2026-12-29T08:00:00Z")).date,original.date);
 const empty={...flat.rows[0],metric:"organicSessions",sessions:null,quality:"empty",source:"d".repeat(64)};
 const supplement={...report,source:"e".repeat(64),sites:[flat,{...rack,rows:[empty]},model,rouge]};
 const advance=sites=>advanceSignal(extended,{report:{...supplement,sites},expectedRevision:2},now);
 const added=advance(supplement.sites);
 assert.equal(added.revision,3);
 assert.equal(nativePreviewForDisplay(added.report,now).sites[1].rows[0].sessions,null);
 assert.equal(extended.report.sites[1].rows.length,0);
 assert.equal(advanceSignal(added,{report:supplement,expectedRevision:2},now),added);
 for(const value of [{...empty,sessions:0},{...empty,quality:"observed"},{...empty,source:""}]){
   assert.equal(signalSchema.safeParse({...report,sites:[flat,{...rack,rows:[value]},model,rouge]}).success,false);
 }
 const zero={...empty,sessions:0,quality:"observed"};
 assert.equal(signalSchema.parse({...report,sites:[flat,{...rack,rows:[zero]},model,rouge]}).sites[1].rows[0].sessions,0);
 assert.throws(()=>advance([flat,{...rack,rows:[zero]},model,rouge]),/source_conflict/);
 const later="2026-12-28T10:05:31.456789Z";
 const fresh={...zero,observedAt:later};
 const recovered={...model,search:{...rack.search,status:"observed",property:"https://modelfit.cc/",
   source:"2".repeat(64),observedAt:later}};
 const complete={...supplement,observedAt:later,sites:[flat,{...rack,rows:[fresh]},recovered,rouge]};
 const submit=sites=>advanceSignal(extended,{report:{...complete,sites},expectedRevision:2},now);
 const saved=submit(complete.sites);
 const display=nativePreviewForDisplay(saved.report,now);
 assert.equal(display.sites[1].rows[0].sessions,0);
 assert.equal(display.sites[2].search.impressions,6);
 assert.equal(display.sites[3].search,undefined);
 assert.equal(advanceSignal(saved,{report:complete,expectedRevision:2},now),saved);
 for(const change of [{quality:"intraday"},{source:rack.search.source},{observedAt}]){
   assert.throws(()=>submit([flat,{...rack,rows:[{...fresh,...change}]},recovered,rouge]),/source_conflict/);
 }
 assert.throws(()=>submit([flat,{...rack,rows:[fresh]},{
   ...recovered,search:{...recovered.search,source:rack.search.source}},rouge]),/source_conflict/);
 assert.throws(()=>submit([flat,{...rack,search:{...rack.search,clicks:1},rows:[fresh]},recovered,rouge]),/source_conflict/);
 assert.throws(()=>advanceSignal(added,{report:{...complete,source:"3".repeat(64)},expectedRevision:3},now),/source_conflict/);
 assert.throws(()=>advance([flat,{...rack,rows:[empty],search:undefined},model,rouge]),/source_conflict/);
 assert.throws(()=>advance([{...flat,rows:[{...flat.rows[0],sessions:1}]},...supplement.sites.slice(1)]),/source_conflict/);
 assert.throws(()=>advance(report.sites),/source_conflict/);
 assert.equal(previous.report.rows[0].sessions,20);
 assert.equal(append({}).report.sites[1].search.clicks,0);
 assert.throws(()=>append({sites:[{...flat,rows:[{...flat.rows[0],sessions:10}]},rack,model,rouge]}),/source_conflict/);
 assert.throws(()=>append({sites:[{...flat,rows:[{...flat.rows[0],source:"c".repeat(64)}]},rack,model,rouge]}),/source_conflict/);
 for(const sites of [[flat,rack,model],[flat,rack,rack,rouge],[flat,{...rack,property:model.property},model,rouge],
   [flat,{...rack,ga4Timezone:flat.ga4Timezone},model,rouge],
   [flat,{...rack,search:{...rack.search,property:"sc-domain:flatkey.ai"}},model,rouge],
   [flat,{...rack,rows:[{...flat.rows[0],sessions:null}]},model,rouge]])
  assert.equal(signalSchema.safeParse({...report,sites}).success,false);
 assert.equal(signalSchema.safeParse({...report,sites:[{...flat,rows:[]},rack,model,rouge]}).success,true);
 assert.equal(signalSchema.safeParse({...report,sites:[{...flat,rows:[]},{...rack,search:undefined},model,rouge]}).success,false);
});
