const {test}=require("node:test");
const assert=require("node:assert/strict");
require("./register-ui-modules.cjs");
const intake=require("./editorial-evidence.cjs");
const {prepareAgenda}=require("../src/lib/editorial-agenda.ts");
const {workflowHash,workflowSnapshot}=require("../src/lib/seo-workflow-state.ts");
const {workDirectory}=require("../src/lib/work-directory.ts");
const {directoryView}=require("../src/lib/directory-view.ts");
const {weeklyProgressReport}=require("../src/lib/overview-progress.ts");
const {buildWeeks,editorialSlots}=require("../scripts/lib/flatkey-weekly.cjs");
const start="2026-12-25",date="2026-12-30",now=new Date(date+"T14:16:00+08:00");
const range={start,end:"2026-12-31"};
const plan={id:"current-week",status:"reviewed",weekStart:"2026-12-28",taskIds:[],version:43,
  targets:{cadence:"growth",executionRange:range}};
const graph={plans:[plan],tasks:[],publications:[]};
const base={start,requestId:"local-check",planId:plan.id,planVersion:plan.version};
const initial={start,version:8,orders:[]};
const advance=(agenda,op,at=now)=>prepareAgenda({...base,version:agenda.version,...op},[agenda],graph,at);
const snapshot=agenda=>workflowSnapshot([{kind:"plan",record:plan}],{allHistory:true,agendas:[agenda]},"database",now);
function event(n,country="JP"){
  const [prefix,queryLanguage]=country==="JP"?["/ja","ja"]:["","en"];
  return {id:"ed-release-"+country+n,date,country,keyword:(country==="JP"?"モデル料金 ":"model price ")+n,
    title:"Release "+n,queryLanguage,pageUrl:"https://flatkey.ai"+prefix+"/blog/release-"+n,
    type:"tutorial",state:"research",sourceHash:workflowHash(["source",n,country]),
    story:{kind:"rapid_hotspot",origin:"vendor",originCountry:country,sourceUrl:"https://openai.com/index/release-"+n,
      eventId:"release-"+n,observedAt:now.toISOString(),eventAt:date+"T13:00:00+08:00",
      expiresAt:date+"T21:00:00+08:00",marketHash:workflowHash(["market",n,country]),
      researchHash:workflowHash(["research",n,country]),localIntentVerified:true,
      uniqueIntent:true,factsVerified:true,targetVerified:true}};
}
const admit=(agenda,order)=>advance(agenda,{action:"rapid",order});

test("an unmodified legacy position survives an unrelated save but cannot enter the new calendar",()=>{
  const old={id:"ed-orig",country:"ES",date,lane:"extra",index:2,model:"model",type:"tutorial",
    title:"Previous research",sourceHash:workflowHash("old"),state:"research"};
  const prior={...initial,orders:[old]};
  const saved=admit(prior,event(1));
  assert.deepEqual(saved.orders[0],old);
  assert.equal(snapshot(saved).flatkeyWeeks[0].slots.some(s=>s.order?.id===old.id),false);
  assert.throws(()=>advance(prior,{action:"replace",orders:[{...old,index:1}]}));
  assert.throws(()=>advance(initial,{action:"replace",orders:[old]}));
  for(const change of [{state:"drafting"},{index:6},{country:"JP",index:4},{runId:"started"}])
    assert.throws(()=>admit({...prior,orders:[{...old,...change}]},event(1)));
  const withdraw={...base,version:prior.version,action:"replan",agendaHash:workflowHash(prior),
    reviewHash:workflowHash("review"),withdraw:[{id:old.id,sourceHash:old.sourceHash}]};
  const withdrawn=advance(prior,{...withdraw,requestId:"replan-"+workflowHash({...withdraw,requestId:""})});
  assert.deepEqual(withdrawn.researchPool,[old]);
  assert.deepEqual(withdrawn.orders,[]);
  const again=admit(withdrawn,event(1));
  assert.deepEqual(again.researchPool,[old]);
});

test("plan-side market checks use the rotated fixed slots, independently of rapid additions",()=>{
  const {seoExtraCapacityProblem}=require("../src/lib/seo-extra-capacity.ts");
  const tasks=["US","US","JP","JP"].map((country,n)=>({id:String(n),country,kind:"blog",siteDomain:"flatkey.ai",
    capacityClass:"authorized_hotspot_extra",dueAt:now.toISOString()}));
  const ids=new Set(tasks.map(t=>t.id));
  assert.ok(seoExtraCapacityProblem(tasks,ids,new Set(["1"])));
  assert.equal(seoExtraCapacityProblem(tasks,ids,new Set(["3"])),null);
});

test("multiple verified additions leave every fixed market, date and index intact",()=>{
  const slots=editorialSlots(start);
  const fixed=slots.filter(s=>s.date===date&&s.lane==="extra").map(({date,country,index,lane},n)=>({
    id:"ed-fixed-"+n,title:"Fixed "+n,date,country,index,lane,model:"source",type:"review",
    state:"research",sourceHash:workflowHash(["fixed",n])}));
  let agenda=advance(initial,{action:"replace",orders:fixed});
  for(let n=1;n<=8;n++)agenda=admit(agenda,event(n));
  assert.deepEqual(agenda.orders.slice(0,6),fixed);
  assert.deepEqual(agenda.orders.slice(6).map(o=>o.index),[7,8,9,10,11,12,13,14]);
  const [week]=buildWeeks({...graph,agendas:[agenda],now});
  assert.deepEqual(week.slots.filter(s=>s.lane!=="rapid").map(({order:_,...s})=>s),slots);
  assert.deepEqual(week.slots.filter(s=>s.lane==="rapid").map(s=>s.order),agenda.orders.slice(6));
  assert.deepEqual([week.summary.newTarget,week.summary.refreshTarget,week.summary.fixedNew,
    week.summary.burst,week.summary.rapidEvents,week.summary.readyNew],[50,30,6,8,8,0]);
  assert.throws(()=>admit(agenda,event(1)));
  const forged=event(9);
  assert.throws(()=>admit(agenda,{...forged,index:8}));
  assert.throws(()=>admit(agenda,{...forged,lane:"extra"}));
  assert.throws(()=>advance(agenda,{action:"replace",orders:[...fixed,{...forged,lane:"extra",index:1}]}));
  assert.deepEqual(advance(agenda,{action:"replace",orders:fixed}).orders.filter(o=>o.lane==="rapid"),agenda.orders.slice(6));
});

test("regional proof applies to planned and rapid topics, with independent demand for global events",()=>{
  const order=event(1);
  const {eventId:_,eventAt:__,...baseProof}=order.story;
  const planned={...order,lane:"extra",index:1,story:{...baseProof,kind:"planned_hotspot"}};
  const replace=row=>advance(initial,{action:"replace",orders:[row]});
  assert.deepEqual(replace(planned).orders[0],planned);
  assert.doesNotThrow(()=>replace({...planned,model:"model-a",story:{...baseProof,kind:"planned_model_series",originCountry:undefined}}));
  for(const originCountry of [undefined,"XX","ES"]){
    assert.throws(()=>replace({...planned,story:{...planned.story,originCountry}}));
    assert.throws(()=>admit(initial,{...order,story:{...order.story,originCountry}}));
  }
  const foreign=event(1,"US");
  const global=admit(initial,{...order,story:{...order.story,originCountry:"global"}});
  assert.throws(()=>admit(global,{...foreign,story:{...global.orders[0].story}}));
  assert.throws(()=>admit(global,foreign));
  const both=admit(global,{...foreign,story:{...foreign.story,originCountry:"global"}});
  assert.deepEqual(both.orders.map(o=>[o.country,o.index]),[["JP",7],["US",7]]);
});

test("a native JP original is available only on its date and a matching release has its own acceptance status",()=>{
  const task={siteDomain:"flatkey.ai",id:"jp-original",keywordId:"kw",topicId:"topic",kind:"blog",pageType:"blog",country:"JP",language:"ja",
    keyword:"API 料金",wordLanguage:"ja",pageUrl:"https://flatkey.ai/ja/blog/api-cost",status:"ready",dueAt:date+"T10:15:00+08:00"};
  const order={id:"ed-native",taskId:task.id,date,index:0,country:"JP",lane:"regular",state:"assigned",
    keyword:task.keyword,queryLanguage:"ja",pageUrl:task.pageUrl,sourceHash:workflowHash("native")};
  order.intake=intake(order, date+"T09:00:00+08:00");
  const {weeklyAssignments}=require("../src/lib/overview-progress.ts");
  const data={plans:[{...plan,taskIds:[task.id]}],tasks:[task],agendas:[{...initial,orders:[order]}],historicalImports:[]};
  const counts=(clock,publications=[])=>weeklyAssignments(range,{...data,publications,
    flatkeyWeeks:buildWeeks({...data,publications,now:clock})},null,clock).schedule;
  const before=counts(new Date(date+"T10:14:00+08:00"));
  assert.deepEqual([before.regular,before.topicMap,before.executable,before.today],[1,1,1,0]);
  assert.equal(counts(now).today,1);
  const receipt={kind:"source_blog",taskId:task.id,siteDomain:task.siteDomain,pageUrl:task.pageUrl,
    country:"JP",language:"ja",publishedAt:now.toISOString(),status:"published",contentVersion:"v2"};
  task.contentVersion="v2";
  const published=counts(now,[receipt]);
  assert.deepEqual([published.today,published.published,published.accepted],[0,1,0]);
  assert.equal(counts(now,[{...receipt,status:"verified"}]).accepted,1);
  assert.equal(counts(now,[{...receipt,status:"verified",contentVersion:"v1"}]).accepted,0);
});

test("a rapid order uses its own claim, independent review, hold and reporting channel",()=>{
  const o=event(1), prior=admit(initial,o);
  const claim={action:"claim",start,version:prior.version,requestId:"claim",id:o.id,runId:"writer",
    keyword:o.keyword,queryLanguage:o.queryLanguage,pageUrl:o.pageUrl,sourceHash:o.sourceHash,
    intake:intake(o,now.toISOString()),evidenceHash:workflowHash("evidence"),checkedAt:now.toISOString(),
    localIntentVerified:true,uniqueIntent:true,factsVerified:true,targetVerified:true};
  const act=(op,agenda,at=now)=>prepareAgenda(op,[agenda],graph,at);
  assert.throws(()=>act({...claim,intake:{...claim.intake,sourceReceipt:workflowHash("wrong")}},prior));
  assert.throws(()=>act(claim,{...prior,orders:[{...prior.orders[0],index:1}]}));
  assert.throws(()=>act(claim,prior,new Date(o.story.expiresAt)));
  const drafted=act(claim,prior);
  assert.throws(()=>act(claim,drafted),{code:"agenda_conflict"});
  const snap=snapshot(drafted),work=workDirectory(snap,new Map(),start,now);
  const ids=query=>directoryView(work,new URLSearchParams("view=plan&"+query)).rows.map(r=>r.id);
  assert.deepEqual(ids("writing=new&when=week"),[]);
  assert.deepEqual(ids("stage=all&channel=rapid_hotspot"),[o.id]);
  assert.equal(work.schedule.summary.readyNew,0);
  const counts=work.schedule.breakdown;
  assert.deepEqual([counts.rapid,counts.planned,counts.regular,counts.refresh,counts.executable],[1,0,0,0,1]);
  assert.deepEqual(weeklyProgressReport(range,snap,null,now).rows,[{id:o.id,channel:"rapid_hotspot",deferred:false,done:null}]);
  const request={action:"review",requestId:"review",start,version:drafted.version,id:o.id,runId:"writer",
    draftHash:workflowHash("draft"),evidenceHash:claim.evidenceHash};
  assert.throws(()=>act(request,drafted,new Date(o.story.expiresAt)));
  const reviewed=act(request,drafted);
  const hold={...request,action:"hold",requestId:"hold",version:reviewed.version,score:91,reviewRun:"reviewer",
    reviewHash:workflowHash("review"),checksPassed:true,independentAI:true};
  assert.throws(()=>act({...hold,reviewRun:"writer"},reviewed));
  const held=act(hold,reviewed);
  assert.equal(held.orders[0].state,"held");
  const review=workDirectory(snapshot(held),new Map(),start,now);
  const result=review.schedule.breakdown;
  assert.deepEqual([result.held,result.drafted,result.executable,result.rapid,result.published,result.accepted],[1,1,0,0,0,0]);
  assert.deepEqual(directoryView(review,new URLSearchParams("view=plan&stage=check")).rows.map(r=>r.id),[o.id]);
  assert.equal(snapshot(held).flatkeyWeeks[0].releaseAllowed,false);
});
