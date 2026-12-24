"use strict";
const {test}=require("node:test");
const assert=require("node:assert/strict");
const {buildWeeks,allowedToday}=require("../scripts/lib/flatkey-weekly.cjs");
const {toolDayAllowed,toolUnit,remainingLocales}=require("../scripts/lib/flatkey-tool-day.cjs");
const date="2026-12-23",morning=new Date(date+"T10:15:00+08:00"),pm=new Date(date+"T14:15:00+08:00");
const next=new Date("2026-12-24T10:15:00+08:00");
const task=(id,language="en")=>({id,language,pageType:"tool",siteDomain:"flatkey.ai",kind:"landing",
  pageUrl:"https://flatkey.ai"+(language==="en"?"":"/"+language.slice(0,2))+"/tools/cost-"+id,
  status:"ready",country:language==="en"?"US":"ES",keyword:id,dueAt:date+"T10:15:00+08:00"});
const a=task("alpha"),b=task("beta"),es=task("alpha","es-ES");
function input(tasks){
 const start="2026-12-18",end="2026-12-24";
 const plan={id:"weekly",weekStart:"2026-12-21",status:"scheduled",taskIds:tasks.map(t=>t.id),
   targets:{cadence:"growth",landing:2,executionRange:{start,end}}};
 const orders=tasks.map(t=>({taskId:t.id,keyword:t.keyword,country:t.country,pageUrl:t.pageUrl,lane:"tool",date}));
 return {plans:[plan],tasks,agendas:[{start,orders,version:1}],now:morning};
}
test("different tools cannot share a day in the weekly projection, v2 or a malformed upstream feed",()=>{
 const data=input([b,a]);
 const legacy=buildWeeks({...data,agendas:undefined});
 assert.deepEqual(legacy[0].items.map(t=>t.date),[date,"2026-12-24"]);
 const weeks=buildWeeks(data);
 assert.equal(weeks[0].summary.tool,1);
 assert.equal(weeks[0].items.find(t=>t.taskId===b.id).reason,"daily_tool_limit");
 assert.equal(allowedToday(a,weeks,morning),true);
 assert.equal(allowedToday(b,weeks,pm),false);
 weeks[0].items[1].date=date;
 assert.equal(allowedToday(a,weeks,pm),false);
 assert.equal(data.agendas[0].orders[0].date,date);
});
test("a started original wins over an unstarted tool that sorts first",()=>{
 const resumed={...b,status:"drafting",draftStartedAt:morning.toISOString()};
 const weeks=buildWeeks(input([a,resumed]));
 assert.equal(weeks[0].summary.tool,1);
 assert.equal(allowedToday(a,weeks,pm),false);
 assert.equal(allowedToday(resumed,weeks,pm),true);
 assert.equal(toolDayAllowed(es,[resumed],pm),false);
 assert.equal(toolDayAllowed(a,[{...resumed,status:"verified"}],pm),false);
 assert.equal(toolDayAllowed(a,[resumed],next),false);
 assert.equal(toolDayAllowed({...a,wordLanguage:"en"},[resumed],next),true);
});
test("language identity, source version, staged batches, holidays and existing monitoring remain separate",()=>{
 assert.equal(toolUnit({...a,language:"ja"}),null);
 assert.equal(toolUnit({...a,pageUrl:"https://flatkey.ai/blog/cost"}),null);
 assert.equal(toolUnit({...a,pageUrl:"https://flatkey.ai/compute/gpu-training-cost-calculator",pageType:"landing"}).locale,"en");
 assert.equal(toolDayAllowed(a,[],new Date("2026-12-26T14:15:00+08:00")),false);
 assert.equal(toolDayAllowed(a,[],new Date("2027-01-01T12:00:00+08:00")),false);
 const proof={taskId:a.id,sourceUrl:a.pageUrl,sourceVersion:"v3",verified:true,language:"en"};
 const requests=["es-ES","pt-BR","de","ja"].map(language=>({...proof,language,eligible:true}));
 assert.equal(remainingLocales(a,"v3",[],requests).next,null);
 assert.equal(remainingLocales(a,"v3",[{...proof,sourceVersion:"old"}],requests).next,null);
 const pending=remainingLocales(a,"v3",[proof],requests);
 assert.equal(pending.next,"es");
 assert.equal(pending.releaseAllowed,false);
 assert.equal(pending.pending.length,8);
 assert.equal(remainingLocales(a,"v3",[proof,{...proof,language:"es"}],requests).next,"pt");
});

require("./register-ui-modules.cjs");
const {prepareAgenda}=require("../src/lib/editorial-agenda.ts");
test("two agenda indexes do not create two daily tool slots",()=>{
 const data=input([a,b]);
 const plan=data.plans[0];
 plan.version=3;
 const op={action:"replace",planId:plan.id,planVersion:3,start:data.agendas[0].start,version:0,requestId:"tool-test",
   orders:data.agendas[0].orders.map((o,i)=>({...o,id:"ed-"+o.taskId,title:o.taskId,index:5+i,type:"tool",
      sourceHash:"a".repeat(64),state:"assigned"}))};
 assert.throws(()=>prepareAgenda(op,[],{...data,publications:[]},morning),{code:"invalid_editorial_assignment"});
 op.orders[1].date="2026-12-24";
 assert.deepEqual(prepareAgenda(op,[],{...data,publications:[]},morning).orders,op.orders);
});
