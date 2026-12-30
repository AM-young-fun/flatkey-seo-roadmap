"use strict";
const intake = require("./editorial-evidence.cjs");
const {test}=require("node:test");
const assert=require("node:assert/strict");
const {JP_FROM,editorialSlots,weekTemplate,buildWeeks,qualification,allowedToday}=require("../scripts/lib/flatkey-weekly.cjs");
const {rapidSlot,validateStory,burstSlots}=require("../scripts/lib/flatkey-signals.cjs");
const {classify}=require("../scripts/lib/flatkey-editorial-mix.cjs");
const markets={US:"en-US",ES:"es-ES",BR:"pt-BR",JP:"ja-JP"};
const start="2027-01-01",date="2027-01-04",now=new Date(date+"T10:16:00+08:00");
const plan={id:"january",status:"scheduled",version:1,weekStart:date,targets:{cadence:"growth",executionRange:{start,end:"2027-01-07"}},taskIds:[]};
const task={siteDomain:"flatkey.ai",id:"jp-original",keywordId:"kw",topicId:"topic",kind:"blog",pageType:"blog",country:"JP",language:"ja",
  keyword:"API 料金",wordLanguage:"ja",pageUrl:"https://flatkey.ai/ja/blog/api-cost",status:"ready",dueAt:date+"T10:15:00+08:00"};
const order={id:"ed-jp",taskId:task.id,date,index:0,country:"JP",lane:"regular",state:"assigned",
  keyword:task.keyword,queryLanguage:"ja",pageUrl:task.pageUrl,sourceHash:"b".repeat(64)};
order.intake=intake(order);
const project=(t,o)=>buildWeeks({plans:[{...plan,taskIds:[t.id]}],tasks:[t],agendas:[{start,version:1,orders:[o]}],now});
test("December retains the old archive and uses the four-market calendar without shifting January",()=>{
  assert.equal(JP_FROM,"2026-12-25");
  const active=editorialSlots(JP_FROM);
  assert.equal(active.length,80);
  for(const [code,n] of Object.entries({US:7,ES:8,BR:8,JP:7})){
    const counts=["regular","extra","refresh"].map(lane=>active.filter(r=>r.country===code&&r.lane===lane).length);
    assert.deepEqual(counts,[5,n,15-n]);
  }
  const historic=require("../scripts/lib/flatkey-weekly.cjs").agendaSlots(JP_FROM,[],true);
  const expected=["25","28","29","30","31"].flatMap(d=>["US","ES","BR"].flatMap(country=>
    ["regular","extra","extra","refresh","refresh"].map((lane,index)=>({
      date:"2026-12-"+d,kind:lane==="refresh"?"refresh":"new",country,language:markets[country],lane,index,taskId:null
    }))));
  assert.equal(JSON.stringify(historic),JSON.stringify(expected));
  const slots=editorialSlots(start);
  assert.deepEqual(slots,weekTemplate(start).slots);
  assert.equal(slots.length,64);
  assert.equal(editorialSlots("2027-01-08").length,80);
  assert.deepEqual(editorialSlots("2027-02-05"),[]);
  for(const [index,extras] of [["US","JP"],["US","ES"],["ES","BR"],["BR","JP"]].entries()){
    const rows=slots.filter(s=>s.date==="2027-01-0"+(4+index));
    assert.equal(rows.length,16);
    assert.deepEqual(rows.filter(s=>s.lane==="regular").map(s=>s.country),Object.keys(markets));
    assert.equal(rows.filter(s=>s.lane==="extra").length,6);
    assert.equal(rows.filter(s=>s.lane==="refresh").length,6);
    for(const [country,locale] of Object.entries(markets)){
      assert.deepEqual(rows.filter(s=>s.country===country&&s.language===locale).map(s=>s.index),
        extras.includes(country)?[0,1,2,3]:[0,1,3,4]);
    }
  }
  const [week]=buildWeeks({plans:[plan],agendas:[],now});
  assert.deepEqual([week.summary.newTarget,week.summary.refreshTarget,week.summary.new,week.summary.refresh],[40,24,0,0]);
  assert.equal(week.releaseAllowed,false);
  assert.ok(week.slots.every(s=>s.taskId===null&&!s.order));
});
test("JP requires its own ja language, exact canonical and original date, with no year token on new slugs",()=>{
  const original=structuredClone(order),weeks=project(task,order);
  assert.equal(qualification(task),"");
  assert.equal(qualification({...task,language:"ja-JP"}),"");
  assert.equal(allowedToday(task,weeks,now),true);
  assert.equal(weeks[0].slots.find(s=>s.taskId===task.id).language,"ja-JP");
  assert.deepEqual(order,original);
  for(const bad of [{wordLanguage:null},{wordLanguage:undefined},{wordLanguage:"ja-JP"},{wordLanguage:"en"},
    {language:"zh-CN"},{country:"US"},{dueAt:"2026-12-24T10:15:00+08:00"},{dueAt:"2027-01-01T10:15:00+08:00"},
    {pageUrl:"https://flatkey.ai/blog/api-cost"},{pageUrl:task.pageUrl+"-2027"},{pageUrl:task.pageUrl+"-1999-edition"}]){
    assert.ok(qualification({...task,...bad}));
    assert.equal(allowedToday({...task,...bad},weeks,now),false);
  }
  assert.equal(qualification({...task,pageUrl:task.pageUrl+"-h200"}),"");
  assert.equal(qualification({...task,kind:"optimization",pageUrl:task.pageUrl+"-2027"}),"");
  for(const patch of [{queryLanguage:null},{queryLanguage:"ja-JP"},{lane:"extra"},{index:1}]){
    assert.equal(allowedToday(task,project(task,{...order,...patch}),now),false);
  }
});
test("a stored publication with a dated slug still occupies its original slot, an unstarted prior-week draft never rolls in",()=>{
  const old={...task,country:"US",language:"en",wordLanguage:"en",keyword:"API cost",pageUrl:"https://flatkey.ai/blog/api-cost-2026",
    dueAt:"2026-12-31T10:15:00+08:00",contentVersion:"version-1",status:"published",id:"done"};
  const other={...old,pageUrl:"https://flatkey.ai/blog/other",id:"old",keyword:"billing",status:"ready"};
  const prior={...plan,id:"december",weekStart:"2026-12-28",taskIds:[old.id,other.id],
    targets:{cadence:"growth",executionRange:{start:"2026-12-25",end:"2026-12-31"}}};
  assert.ok(qualification(old));
  const [a,b]=buildWeeks({plans:[prior,plan],tasks:[old,other],publications:[
    {...old,taskId:old.id,publishedAt:"2026-12-31T11:15:00+08:00",kind:"source_blog"}],now});
  assert.equal(a.slots.find(s=>s.taskId===old.id).date,"2026-12-31");
  assert.equal(b.items.length,0);
});
test("rapid events use distinct additive slots with market, recency and duplicate checks",()=>{
  const story={kind:"rapid_hotspot",originCountry:"JP",origin:"vendor",sourceUrl:"https://openai.com/index/source",eventId:"event",
    observedAt:now.toISOString(),eventAt:now.toISOString(),expiresAt:new Date(+now+3600000).toISOString(),
    marketHash:"a".repeat(64),researchHash:"b".repeat(64),localIntentVerified:true,uniqueIntent:true,factsVerified:true,targetVerified:true};
  const jp={...order,index:1,lane:"extra",story};
  const used=editorialSlots(start).filter(s=>s.date===date);
  assert.deepEqual(rapidSlot(jp,[],[],now),{index:7,lane:"rapid"});
  const events=[];
  for(let i=0;i<8;i++){
    const o={...jp,id:"original-"+i,story:{...story,eventId:"event-"+i,sourceUrl:story.sourceUrl+i}};
    const slot=rapidSlot(o,events,[],now,used);
    assert.deepEqual(slot,{index:7+i,lane:"rapid"});
    events.push({...o,...slot});
  }
  assert.equal(rapidSlot(events[0],events,[],now).reason,"event_duplicate");
  assert.deepEqual(burstSlots(events,[date]).map(x=>x.index),events.map(x=>x.index));
  assert.equal(validateStory({...jp,story:{...story,originCountry:"global"}},now),true);
  const other={...jp,country:"ES",queryLanguage:"es",keyword:"precio",pageUrl:"https://flatkey.ai/es/blog/costo",
    story:{...story,marketHash:"d".repeat(64),originCountry:"ES"}};
  assert.equal(rapidSlot(other,[jp],[],now).reason,"event_duplicate");
  const international=o=>({...o,story:{...o.story,originCountry:"global"}});
  assert.deepEqual(rapidSlot(international(other),[international(jp)],[],now),{index:7,lane:"rapid"});
  for(const patch of [{story:{...story,originCountry:"US"}},{story:{...story,originCountry:undefined}},
     {queryLanguage:"ja-JP"},{queryLanguage:null},{pageUrl:task.pageUrl+"-2027"},{lane:"rapid",index:6}]){
    assert.equal(validateStory({...jp,...patch},now),false);
  }
  assert.equal(validateStory(events[0],new Date(+now+3600001)),false);
});
test("hardware queries are classified in all four markets",()=>{
  for(const keyword of ["グラフィックボードの選び方","専用H100の性能","クラウドGPU料金"])assert.equal(classify({keyword}),"GPU");
  assert.equal(classify({keyword:"H1000"}),"Other");
  const set=Object.keys(markets).map(country=>({id:country,country,date,index:0,lane:"regular",keyword:"GPU料金"}));
  assert.deepEqual(set.map(classify),["GPU","GPU","GPU","GPU"]);
});
