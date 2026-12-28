const intake = require("./editorial-evidence.cjs");
const test=require("node:test"),assert=require("node:assert/strict");
require("./register-ui-modules.cjs");
const {buildWeeks}=require("../scripts/lib/flatkey-weekly.cjs");
const {current,displayOrder}=require("../scripts/lib/flatkey-signals.cjs");
const {prepareAgenda}=require("../src/lib/editorial-agenda.ts");
const start="2026-12-18", date="2026-12-21";
const clock=(day=date,t="20:15")=>new Date(day+"T"+t+":00+08:00");
const plan={id:"next-week",version:5,taskIds:[],weekStart:date,status:"scheduled",targets:{cadence:"growth",executionRange:{start,end:"2026-12-24"}}};
const graph={plans:[plan],tasks:[],publications:[]};
const base={start,planId:plan.id,planVersion:5,requestId:"scan-test"};
const fixed=index=>({id:"ed-fixed-"+index,date,country:"US",index,lane:"extra",model:"series",title:"Research "+index,type:"review",state:"research",sourceHash:"a".repeat(64)});
const agenda=(orders=[])=>prepareAgenda({...base,version:0,action:"replace",orders},[],graph,clock());
const rapid=(country="US",dt=date,stamp=dt)=>({
  id:"ed-rapid-"+country+stamp,date:dt,country,keyword:"model "+stamp,queryLanguage:({US:"en",ES:"es",BR:"pt"})[country],
  pageUrl:"https://flatkey.ai"+({US:"",ES:"/es",BR:"/pt"})[country]+"/blog/launch-"+stamp.replace(/^\d{4}-/,""),title:"Launch "+stamp,type:"comparison",
  comparison:"upgrade",state:"research",sourceHash:"b".repeat(64),
  story:{kind:"rapid_hotspot",origin:"vendor",sourceUrl:"https://openai.com/index/release-"+stamp,
    observedAt:clock(dt,"20:10").toISOString(),eventAt:clock(dt,"19:00").toISOString(),
    eventId:"launch-"+stamp,expiresAt:new Date(+clock(dt,"19:00")+72*3600000).toISOString(),
    marketHash:({US:"1",ES:"2",BR:"3"})[country].repeat(64),researchHash:"c".repeat(64),
    localIntentVerified:true,uniqueIntent:true,factsVerified:true,targetVerified:true}});
const admit=(previous,o=rapid(),now=clock(),g=graph)=>prepareAgenda({...base,version:previous.version,action:"rapid",order:o},[previous],g,now);
test("late scan can admit an event only into a genuine vacancy, never displacing research or regular work",()=>{
 const a=agenda([fixed(1)]), b=admit(a);
 assert.deepEqual(b.orders[0],a.orders[0]);
 const row=b.orders[1];
 assert.equal(row.index,2);assert.equal(row.lane,"extra");
 assert.equal(displayOrder(row,clock()).channel,"rapid_hotspot");
 assert.equal(buildWeeks({...graph,agendas:[b],now:clock()})[0].slots.length,60);
 const full=agenda([fixed(1),fixed(2)]);
 assert.throws(()=>admit(full));
 assert.equal(full.orders.length,2);
 // A prior stored overflow is still visible and keeps its original identity.
 const withBurst={...full,version:2,orders:[...full.orders,{...rapid(),lane:"rapid",index:7}]};
 assert.deepEqual(withBurst.orders.slice(0,2),[fixed(1),fixed(2)]);
 assert.equal(withBurst.orders[2].index,7);
 const w=buildWeeks({...graph,agendas:[withBurst],now:clock()})[0];
 assert.equal(w.slots.length,61);assert.equal(w.summary.fixedNew,2);
 assert.equal(w.summary.rapidEvents,1);assert.equal(w.summary.newTarget,36);
 assert.equal(w.summary.burst,1);assert.equal(w.summary.new,3);
 assert.equal(w.releaseAllowed,false);
 const replan=prepareAgenda({...base,action:"replace",version:2,orders:[fixed(1),fixed(2)]},[withBurst],graph,clock());
 assert.deepEqual(replan.orders.find(o=>o.index===7),withBurst.orders[2]);
});
test("one event per day and three per Friday week, independent local evidence, at most one version per locale",()=>{
 const a=admit(agenda()), es=rapid("ES");
 assert.throws(()=>admit(a));
 assert.throws(()=>admit(a,rapid("ES",date,"different")));
 assert.throws(()=>admit(a,{...es,story:{...es.story,marketHash:"1".repeat(64)}}));
 const b=admit(admit(a,es),rapid("BR"));
 const w=buildWeeks({...graph,agendas:[b],now:clock()})[0];
 assert.equal(w.summary.rapid,3);assert.equal(w.summary.rapidEvents,1);
 const later=(a,dt)=>admit(a,rapid("US",dt),clock(dt));
 const c=later(later(b,"2026-12-22"),"2026-12-23");
 assert.throws(()=>later(c,"2026-12-24"));
});
test("cannot extend an event from discovery, reuse a prior day or originate a launch from missing evidence",()=>{
 const a=agenda(),o=rapid();
 for(const patch of [{eventAt:clock("2026-12-18","20:15").toISOString()},{eventAt:clock(date,"20:11").toISOString()},
   {observedAt:clock(date,"20:16").toISOString()},{expiresAt:clock(date).toISOString()},{eventId:undefined},
   {sourceUrl:"https://example.com/release?token=private"},{sourceUrl:"javascript:alert(0)"},{origin:"catalog"},
   {origin:"history"},{origin:"competitor"},{localIntentVerified:false},{targetVerified:false},{marketHash:undefined}])
   assert.throws(()=>admit(a,{...o,story:{...o.story,...patch}}));
 for(const patch of [{keyword:undefined},{queryLanguage:"pt"},{pageUrl:"https://flatkey.ai/es/blog/test"},{pageUrl:"https://flatkey.ai/blog/launch-2026-12-21"},{index:1},{taskId:"legacy"},{lane:"rapid"}])
   assert.throws(()=>admit(a,{...o,...patch}));
 assert.throws(()=>admit(a,o,clock("2026-12-22")));
 assert.throws(()=>admit(a,o,clock(),{...graph,publications:[{siteDomain:"flatkey.ai",status:"published",pageUrl:o.pageUrl}]}));
 const story={...o.story,origin:"catalog",catalogHash:"d".repeat(64),sourceUrl:"https://flatkey.ai/models/model-a"};
 assert.throws(()=>admit(a,{...o,model:"model-b",story}));
 assert.equal(admit(a,{...o,model:"model-a",story}).orders[0].model,"model-a");
});
test("late evidence is fenced through claim, review, and hold including next day and version conflicts",()=>{
 const o=rapid(),a=admit(agenda()),now=clock(),stamp=now.toISOString();
 const claim={action:"claim",start,id:o.id,intake:intake(o),version:2,requestId:"claim",runId:"writer",queryLanguage:o.queryLanguage,
  keyword:o.keyword,pageUrl:o.pageUrl,evidenceHash:"5".repeat(64),sourceHash:o.sourceHash,checkedAt:stamp,
  localIntentVerified:true,uniqueIntent:true,factsVerified:true,targetVerified:true};
 assert.throws(()=>prepareAgenda(claim,[{...a,orders:[{...a.orders[0],lane:"rapid",index:7}]}],graph,now));
 const b=prepareAgenda(claim,[a],graph,now);
 assert.throws(()=>prepareAgenda(claim,[b],graph,now),{code:"agenda_conflict"});
 const review={action:"review",start,id:o.id,version:3,requestId:"review",runId:"writer",draftHash:"6".repeat(64),evidenceHash:claim.evidenceHash};
 assert.throws(()=>prepareAgenda(review,[b],graph,clock("2026-12-22")));
 const c=prepareAgenda(review,[b],graph,now);
 const hold={...review,action:"hold",version:4,reviewRun:"independent",score:92,checksPassed:true,independentAI:true,reviewHash:"7".repeat(64)};
 assert.throws(()=>prepareAgenda(hold,[c],graph,clock("2026-12-22")));
 const prior={start:"2026-11-13",version:1,orders:[{id:"ed-prior",runId:"older",reviewHash:hold.reviewHash,reviewRun:"prior-review",draftHash:"a".repeat(64)}]};
 assert.throws(()=>prepareAgenda(hold,[c,prior],graph,now));
 assert.throws(()=>prepareAgenda({...hold,reviewHash:"9".repeat(64),reviewRun:"prior-review"},[c,prior],graph,now));
 assert.throws(()=>prepareAgenda({...claim,runId:"prior-review"},[a,prior],graph,now));
 assert.equal(prepareAgenda(hold,[c],graph,now).orders[0].state,"held");
 assert.equal(current(a.orders[0],clock("2026-12-22")),false);
});
test("a fixed local search topic can be planned without a model; no dated event can be disguised as a fixed slot",()=>{
 const original=rapid();
 const {eventAt,eventId,...proof}=original.story;
 const story={...proof,kind:"planned_hotspot",origin:"gsc",sourceUrl:"https://flatkey.ai/blog/reference"};
 const o={...original,lane:"extra",index:1,story};
 assert.equal(agenda([o]).orders[0].story.kind,"planned_hotspot");
 assert.throws(()=>agenda([{...o,story:{...story,eventAt,eventId}}]));
 assert.throws(()=>agenda([{...o,story:{...story,kind:"rapid_hotspot"}}]));
 assert.throws(()=>agenda([{...o,story:{...story,kind:"planned_model_series"}}]));
 assert.equal(displayOrder(fixed(1),clock()).proofMissing,true);
});

test("expired assigned stories retain their original slot but lose task eligibility even on the same day",()=>{
 const {allowedToday,executionMap}=require("../scripts/lib/flatkey-weekly.cjs");
 const original=rapid(),{eventAt:_eventAt,eventId:_eventId,...proof}=original.story;
 const order={...original,state:"assigned",taskId:"original-launch",lane:"extra",index:1,
   story:{...proof,kind:"planned_hotspot",expiresAt:clock(date,"20:30").toISOString()}};
 order.intake=intake(order);
 const task={id:order.taskId,wordLanguage:"en",siteDomain:"flatkey.ai",kind:"blog",country:"US",language:"en",status:"ready",
   dueAt:clock(date,"10:30").toISOString(),capacityClass:"authorized_hotspot_extra",keyword:order.keyword,pageUrl:order.pageUrl};
 const g={...graph,plans:[{...plan,taskIds:[task.id]}],tasks:[task]};
 const a=prepareAgenda({...base,version:0,action:"replace",orders:[order]},[],g,clock());
 const before=buildWeeks({...g,agendas:[a],now:clock()});
 assert.equal(allowedToday(task,before,clock()),true);
 const expiredAt=clock(date,"20:30");
 assert.equal(allowedToday(task,before,expiredAt),false);
 const weeks=buildWeeks({...g,agendas:[a],now:expiredAt}), item=executionMap(weeks).get(task.id);
 assert.equal(item.reason,"expired");assert.equal(item.date,null);assert.equal(item.original,date);
 assert.equal(allowedToday(task,weeks,expiredAt),false);
 assert.equal(weeks[0].summary.readyNew,0);
 assert.deepEqual(weeks[0].slots.find(s=>s.taskId===task.id).order,order);
 const changed=prepareAgenda({...base,version:1,action:"replace",orders:[fixed(2)]},[a],g,expiredAt);
 assert.deepEqual(changed.orders[0],order);
 assert.throws(()=>prepareAgenda({...base,version:0,action:"replace",orders:[order]},[],g,expiredAt));
 assert.equal(weeks[0].releaseAllowed,false);
});

test("an expired rapid story remains in its original day and event budget without research or claim eligibility",()=>{
 const o=rapid(),a=admit(agenda()),later=clock("2026-12-23");
 const week=buildWeeks({...graph,agendas:[a],now:later})[0];
 assert.equal(week.summary.rapidEvents,1);assert.equal(week.summary.research,0);
 const slot=week.slots.find(s=>s.order?.id===o.id);
 assert.equal(slot.date,date);assert.equal(displayOrder(slot.order,later).expired,true);
 assert.throws(()=>prepareAgenda({action:"claim",start,id:o.id,version:a.version,requestId:"late",runId:"writer",
   queryLanguage:o.queryLanguage,keyword:o.keyword,pageUrl:o.pageUrl,evidenceHash:"5".repeat(64),sourceHash:o.sourceHash,
   checkedAt:later.toISOString(),localIntentVerified:true,uniqueIntent:true,factsVerified:true,targetVerified:true},[a],graph,later));
});
