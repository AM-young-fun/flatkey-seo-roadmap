const {test}=require("node:test");
const assert=require("node:assert/strict");
require("./register-ui-modules.cjs");
const {blogReadbackSchema,pendingBlogReadbacks}=require("../src/lib/blog-readback.ts");
const {parsePlatformPanel}=require("../src/lib/platform-snapshot.ts");
const {searchRows}=require("../src/lib/weekly-board.ts");
const w={start:"2026-12-18",end:"2026-12-24"};
const v="2026-12-23T18:58:09.100715+08:00";
const row={orderId:"ed-"+"b".repeat(24),sourceHash:"1".repeat(64),contentHash:"2".repeat(64),
  locale:"pt-BR",query:"preço por token",url:"https://flatkey.ai/pt/blog/example",kind:"refresh",planned:"2026-12-21",
  firstPublished:"2026-09-12T03:00:00Z",version:v,score:95,desktop:true,mobile:true,http:200,selfCanonical:true,
  sitemap:true,published:true};
const report={source:"cms-public-readback-v1",checkedAt:"2026-12-23T12:50:00Z",receipt:"a".repeat(64),releaseAllowed:false,rows:[row]};
const slot={kind:"refresh",date:row.planned,language:"pt-BR",country:"BR",
  order:{id:row.orderId,sourceHash:row.sourceHash,keyword:row.query,queryLanguage:"pt",pageUrl:row.url,country:"BR"}};
const snapshot={flatkeyWeeks:[{...w,items:[],slots:[slot]}],publications:[],historicalImports:[],tasks:[],optimizations:[],plans:[],approvals:[],issues:[]};
const withTask={...snapshot,flatkeyWeeks:[{...w,slots:[{...slot,taskId:"task",order:{...slot.order,taskId:"task"}}]}]};
const publication={kind:"optimization",taskId:"task",pageUrl:row.url,country:"BR",language:"pt",contentVersion:"sha256:"+row.contentHash,
  siteDomain:"flatkey.ai",publishedAt:v,status:"verified"};
const check=(data,base=report)=>pendingBlogReadbacks(base,data,w);
const altered=(p)=>({...report,rows:[{...row,...p}]});
test("only the human-facing knowledge panel accepts strict public observations",()=>{
 const panel={kind:"knowledge",status:"partial",sourceDay:w.end,releaseAllowed:false,checkedAt:report.checkedAt,blogReadback:report};
 const parse=x=>parsePlatformPanel(x,x.kind,Date.parse(report.checkedAt));
 assert.ok(parse(panel));
 for(const patch of [{releaseAllowed:true},{checkedAt:"2026-12-22T10:00:00Z"},{kind:"competitors"},
   {blogReadback:{...report,releaseAllowed:true}},{blogReadback:{...report,rows:[row,row]}}])
   assert.equal(parse({...panel,...patch}),null);
 for(const p of [{url:"https://flatkey.ai.evil.com/pt/blog/example"},{url:row.url+"?token=123"},{locale:"en-US"},{locale:"ja-JP"},
  {kind:"tool"},{query:"Bearer topsecret"},{query:"user@example.test"},{query:" "},{orderId:"bad"},{score:89},{score:101},
  {http:301},{sitemap:false},{selfCanonical:false},{published:false},{desktop:false},{mobile:false},{contentHash:row.sourceHash},
  {version:"2026-12-25T00:00:00Z"},{version:"bad"},{firstPublished:v},{rawBody:"private"},{unknown:"other"}]){
   assert.equal(parse({...panel,blogReadback:altered(p)}),null,JSON.stringify(p));
 }
});
test("new post is grouped by Beijing publication day even when the CMS update precedes it by milliseconds",()=>{
 const r=altered({kind:"new",firstPublished:"2026-12-23T18:58:09.108352+08:00"});
 assert.ok(blogReadbackSchema.safeParse(r).success);
 assert.equal(check(snapshot,r).rows[0].date,"2026-12-23");
 assert.equal(pendingBlogReadbacks(r,snapshot,{start:"2026-12-25",end:"2026-12-31"}),undefined);
 const next=altered({version:"2026-12-17T16:00:00.012Z",planned:"2026-12-18"});
 assert.equal(check(snapshot,next).rows[0].date,"2026-12-18");
});
test("an observation cannot change production totals or supply an order binding",()=>{
 const before=JSON.stringify(snapshot);
 const outcome=check(snapshot);
 assert.equal(outcome.rows[0].state,"binding");
 assert.equal(outcome.rows[0].query,row.query);
 assert.equal(JSON.stringify(snapshot),before);
 assert.equal(check(withTask).rows[0].state,"receipt");
 assert.equal(check(withTask,altered({sourceHash:"3".repeat(64)})).rows[0].state,"recheck");
 assert.equal(check(withTask,altered({query:"Preço por token"})).rows[0].state,"recheck");
 assert.equal(check({...withTask,flatkeyWeeks:[...withTask.flatkeyWeeks,...withTask.flatkeyWeeks]}).rows[0].state,"recheck");
 assert.equal(pendingBlogReadbacks(undefined,withTask,w),undefined);
 assert.equal(JSON.stringify(outcome).includes(row.contentHash),false);
 assert.equal(JSON.stringify(outcome).includes(row.sourceHash),false);
 assert.deepEqual(searchRows({...snapshot,blogReadback:report},w).published,{blogs:0,landings:0,refresh:0,languages:0});
});
test("only an exact observed version, original task and same-market receipt close reconciliation",()=>{
 const match=p=>check({...withTask,publications:[{...publication,...p}]});
 assert.equal(match({}),undefined);
 for(const change of [{taskId:"other"},{siteDomain:"example.test"},{language:"es"},{country:"US"},{pageUrl:row.url+"-other"},
   {contentVersion:"old"},{publishedAt:"2026-11-11T01:00:00Z"},{status:"failed"},{kind:"source_blog"}])
   assert.equal(match(change).rows[0].state,"receipt");
 const archive=verificationState=>check({...withTask,historicalImports:[{siteDomain:"flatkey.ai",
   publications:[{...publication,sourceTaskId:"task",verificationState}]}]});
 assert.equal(archive("live_verified"),undefined);
 assert.equal(archive("published_unverified").rows[0].state,"receipt");
});

const {overviewProgress}=require("../src/lib/overview-progress.ts");
const intake=require("./editorial-evidence.cjs");
function reviewedSlot(s) {
 const lane=s.order.lane||"refresh";
 const order={...s.order,date:s.date,lane,index:lane==="refresh"?3:1,state:"drafting",
   runId:"original-author",evidenceHash:"7".repeat(64)};
 order.intake=intake(order, "2026-12-20");
 return {...s,lane,index:order.index,order};
}
test("weekly progress counts the original order once with CMS evidence, a platform binding, or both",()=>{
 const week={...withTask.flatkeyWeeks[0],agendaVersion:1,toolCap:2};
 const progress=(changes={},blogReadback=report)=>overviewProgress(w,{...withTask,flatkeyWeeks:[week],...changes},
   {blogReadback,sourceDay:"2026-12-23"},null,0,new Date(report.checkedAt));
 assert.deepEqual(progress().refresh,{done:1,total:1});
 assert.deepEqual(progress({publications:[publication,publication]}).refresh,{done:1,total:1});
 assert.deepEqual(progress({publications:[publication]},null).refresh,{done:1,total:1});
 assert.equal(progress({},altered({sourceHash:"a".repeat(64)})).refresh.done,0);
 assert.equal(progress({publications:[{...publication,status:"failed"}]},altered({query:"other"})).refresh.done,0);
 // A deferral never fills an active slot. Confirmed delivery remains independently visible.
 const deferred=progress({flatkeyWeeks:[{...week,slots:[{...slot,gpuDeferred:true}]}]});
 assert.deepEqual(deferred.refresh,{done:0,total:0});
 assert.deepEqual(deferred.deferredBlogs,{done:1,total:1});
 const legacyUnknown={...slot,gpuDeferred:true,order:{...slot.order,queryLanguage:undefined}};
 const legacyProgress=(s=legacyUnknown,readback=report)=>progress({flatkeyWeeks:[{...week,slots:[s]}]},readback);
 assert.deepEqual(legacyProgress().refresh,{done:0,total:0});
 assert.deepEqual(legacyProgress().deferredBlogs,{done:1,total:1});
 assert.deepEqual(legacyProgress(legacyUnknown,null).deferredBlogs,{done:null,total:1});
 for(const p of [{draftHash:"a".repeat(64)},{queryLanguage:"es"},{sourceHash:"a".repeat(64)},{keyword:"preco"}]){
  assert.equal(legacyProgress({...legacyUnknown,order:{...legacyUnknown.order,...p}}).deferredBlogs.done,0);
 }
 assert.equal(legacyProgress({...legacyUnknown,taskId:"task",order:{...legacyUnknown.order,taskId:"other"}}).deferredBlogs.total,0);
 assert.equal(legacyProgress(legacyUnknown,altered({version:"2026-12-24T16:00:00Z"})).deferredBlogs.done,0);
 assert.deepEqual(progress({flatkeyWeeks:[{...week,slots:[slot]}]}).refresh,{done:1,total:1});
 assert.deepEqual(progress({},null).refresh,{done:0,total:0});
 assert.deepEqual(progress({flatkeyWeeks:[{...week,slots:[reviewedSlot(slot)]}]},null).refresh,{done:null,total:1});
 assert.deepEqual(progress().links,{done:0,total:2});
 assert.deepEqual(progress().retirement,{done:null,total:null});
});
test("series and planned hotspots are blogs, model reviews and the current 410 inventory stay separate",()=>{
 const slots=["planned_model_series","planned_hotspot","rapid_hotspot"].map((kind,i)=>reviewedSlot({
  ...slot,kind:"new",date:w.end,order:{...slot.order,id:"order"+i,date:w.end,lane:i===2?"rapid":"extra",
    model:"alpha",pageUrl:row.url+"-"+i,keyword:row.query+" "+i,
    story:{kind,observedAt:"2026-12-24T02:00:00Z",expiresAt:"2026-12-24T11:00:00Z",
      origin:"vendor",sourceUrl:"https://openai.com/index/alpha",marketHash:"a".repeat(64),
      researchHash:"b".repeat(64),localIntentVerified:true,uniqueIntent:true,factsVerified:true,targetVerified:true,
      ...(i===2?{eventId:"launch",eventAt:"2026-12-24T01:30:00Z"}:{})}}}));
 const task={id:"a",siteDomain:"flatkey.ai",kind:"review",loopWork:{group:"models"},dueAt:v,status:"verified"};
 const tasks=[task,task,{...task,id:"b",status:"planned"},{...task,id:"c",loopWork:{group:"models",withdrawn:true}},
   {...task,id:"d",dueAt:"2026-12-24T16:01:00Z"},{...task,id:"e",siteDomain:"other.ai"}];
 const panel={rows:[],sourceDay:w.end,productionChecks:[{path:"/blog/test",http:410,checkedAt:"2020-01-01T00:00:00Z"}]};
 const result=overviewProgress(w,{...snapshot,tasks,flatkeyWeeks:[{...w,slots,agendaVersion:2}]},
   {blogReadback:report,sourceDay:"2026-12-23"},panel,null,new Date("2026-12-24T03:00:00Z"));
 assert.deepEqual(result.models,{done:1,total:2});
 assert.deepEqual(result.trending,{done:0,total:2});
 assert.deepEqual(result.rapid,{done:0,total:1});
 assert.deepEqual(result.retirement,{done:1,total:1});
 assert.deepEqual(result.links,{done:null,total:2});
});

test("weekly progress counts deferred and in-scope work as disjoint sets and distinguishes unavailable receipts",()=>{
 const {weeklyProgressReport}=require("../src/lib/overview-progress.ts");
 const slots=Array.from({length:24},(_,i)=>reviewedSlot({...slot,gpuDeferred:i>=18,
   order:{...slot.order,id:"ed-"+String(i).padStart(24,"0"),date:slot.date,pageUrl:row.url+"-"+i,
     queryLanguage:i===19?undefined:"pt",lane:"refresh"}}));
 const published=slots.filter((s,i)=>i<15 || [18,19].includes(i));
 const knowledge={sourceDay:w.end,blogReadback:{...report,rows:published.map(s=>({...row,orderId:s.order.id,url:s.order.pageUrl}))}};
 const data={...snapshot,flatkeyWeeks:[{...w,slots,items:[],agendaVersion:3,planIds:["weekly-test"]}]};
 const result=overviewProgress(w,data,knowledge,null,0,new Date("2026-12-24T14:00:00Z"));
 assert.deepEqual(result.refresh,{done:15,total:18});
 assert.deepEqual(result.deferredBlogs,{done:2,total:6});
 const summary=weeklyProgressReport(w,data,knowledge,new Date("2026-12-24T14:00:00Z"));
 assert.equal(summary.rows.filter(r=>r.done).length,17);
 assert.equal(summary.rows.filter(r=>r.done&&!r.deferred).length,15);
 assert.equal(summary.rows.filter(r=>!r.done&&!r.deferred).length,3);
 assert.equal(summary.rows.filter(r=>!r.done&&r.deferred).length,4);
 assert.equal(new Set(summary.rows.map(r=>r.id)).size,24);
 assert.deepEqual(summary.refresh,result.refresh);assert.deepEqual(summary.deferredBlogs,result.deferredBlogs);
 assert.equal(summary.releaseAllowed,false);assert.equal(summary.write,false);
 assert.equal(JSON.stringify(summary).includes(row.url),false);
 assert.equal(JSON.stringify(summary).includes(row.query),false);
 const missing=weeklyProgressReport(w,data,null,new Date(v));
 assert.equal(missing.refresh.done,null);assert.equal(missing.deferredBlogs.done,null);
 assert.ok(missing.rows.every(r=>r.done===null));
 const next=weeklyProgressReport(w,data,knowledge,new Date("2026-12-17T02:00:00Z"));
 assert.ok(next.rows.every(r=>r.done===null));
 assert.equal(next.deferredBlogs.done,null);
});

test("prior-week checks carried by a newer panel cannot prove current-week delivery",()=>{
 const {weeklyProgressReport}=require("../src/lib/overview-progress.ts");
 const range={start:"2026-12-25",end:"2026-12-31"};
 const planned=reviewedSlot({...slot,date:"2026-12-28",order:{...slot.order,date:"2026-12-28",lane:"refresh"}});
 const data={...snapshot,flatkeyWeeks:[{...range,slots:[planned],agendaVersion:1,planIds:["test"]}]};
 const now=new Date("2026-12-29T04:12:34Z");
 const panel={sourceDay:"2026-12-26",blogReadback:{...report,checkedAt:"2026-12-24T08:49:55.702Z"}};
 const read=(checkedAt,sourceDay=panel.sourceDay)=>weeklyProgressReport(range,data,{sourceDay,blogReadback:{...report,checkedAt}},now);
 const stale=read(panel.blogReadback.checkedAt);
 assert.equal(stale.checkedAt,null);
 assert.equal(stale.sourceDay,null);
 assert.deepEqual(stale.refresh,{done:null,total:1});
 assert.equal(stale.rows[0].done,null);
 assert.equal(overviewProgress(range,data,panel,null,0,now).checkedAt,undefined);
 assert.equal(read("2026-12-24T15:59:59Z").checkedAt,null);
 assert.equal(read("2026-12-24T16:00:00Z").refresh.done,0);
 assert.equal(read("2026-12-26T02:00:00Z","2026-12-24").checkedAt,null);
 assert.equal(read("2026-12-30T02:00:00Z").checkedAt,null);
 assert.equal(read("2026-12-26T02:00:00Z","2026-12-30").checkedAt,null);
});
