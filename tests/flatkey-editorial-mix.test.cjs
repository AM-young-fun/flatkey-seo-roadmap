"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {classify,rank,weeklyMix,permitsUpdate,deferredSlots}=require("../scripts/lib/flatkey-editorial-mix.cjs");
const {buildWeeks,allowedToday}=require("../scripts/lib/flatkey-weekly.cjs");

const start="2026-12-18",date="2026-12-21",now=new Date(date+"T10:16:00+08:00");
const plan={id:"week-one",version:1,weekStart:date,taskIds:[],status:"scheduled",
  targets:{cadence:"growth",executionRange:{start,end:"2026-12-24"}}};
const order=(n,title,day=date,country="US",index=0)=>({
  id:"ed-article-"+n,title,sourceHash:String(n).repeat(64),country,date:day,index,
  lane:index<3?"regular":"refresh",state:"research",type:"tutorial",
  ...(index<3?{}:{keyword:title,pageUrl:"https://flatkey.ai"+({US:"",ES:"/es",BR:"/pt"}[country])+"/blog/test-"+n})
});
const rows=[order(1,"Preço da placa de vídeo H200",date,"BR",4),order(2,"Precio de la H100",date,"ES",3),
  order(3,"GB200 vs B200",date,"US",3),order(4,"MI455X availability","2026-12-22"),order(5,"Token metering"),
  order(6,"API gateways","2026-12-23")];
test("recognizes hardware beyond GPU labels and leaves unrelated copy unclassified",()=>{
  for(const title of ["NVLink e NVSwitch","GPU token throughput","B300","AMD MI455X","VRAM","GB200",
    "placas de vídeo","tarjetas gráficas","HBM3e","GPUDirect","NVIDIA Vera Rubin"])assert.equal(classify({title}),"GPU");
  assert.equal(classify({title:"Model pricing",pageUrl:"https://flatkey.ai/blog/nvidia-h100"}),"GPU");
  assert.equal(classify({title:"Uso de caché de prefijos"}),"Token");
  assert.equal(classify({title:"Conteo de tokens da API"}),"Token");
  assert.equal(classify({title:"API credentials"}),"API");
  assert.equal(classify({title:"CI workflow"}),"Other");
  const list=[rows[1],rows[5],rows[4]];
  assert.deepEqual([...list].sort((a,b)=>rank(a)-rank(b)).map(o=>o.id),[rows[4].id,rows[5].id,rows[1].id]);
});
test("one weekly cap across languages, new posts and rewrites, no tools or ModelFit work",()=>{
  const before=structuredClone(rows);
  const mix=weeklyMix([...rows].reverse().concat(rows[0],{...rows[0],id:"tool",lane:"tool"},
    {...rows[0],id:"external",siteDomain:"modelfit.cc"}));
  assert.equal(mix.gpuCount,4);
  assert.deepEqual([...mix.selected],[rows[2].id,rows[1].id,rows[0].id]);
  assert.deepEqual([...mix.deferred],[rows[3].id]);
  assert.deepEqual(rows,before);
  const held={...rows[3],state:"held",draftHash:"b".repeat(64)};
  const live=weeklyMix([...rows.slice(0,3),held]);
  assert.ok(live.selected.has(held.id));
  assert.ok(live.deferred.has(rows[0].id));
  assert.deepEqual([...deferredSlots(rows.map(order=>({order})))],[rows[3].id]);
});
test("preexisting overflow can shrink but a claim cannot promote itself or add a hidden GPU by URL",()=>{
  const before=rows.slice(0,3);
  assert.equal(permitsUpdate(before,rows,"replace"),false);
  assert.equal(permitsUpdate(rows,before,"replace"),true);
  assert.equal(permitsUpdate(rows,rows.map(o=>o.id===rows[3].id?{...o,state:"drafting",runId:"writer"}:o),"claim",rows[3].id),false);
  assert.equal(permitsUpdate(rows,rows.map(o=>o.id===rows[0].id?{...o,state:"drafting",runId:"writer"}:o),"claim",rows[0].id),true);
  const active=[...before,rows[4]];
  const newBinding=active.map(o=>o.id===rows[4].id?{...o,pageUrl:"https://flatkey.ai/blog/nvlink-vs-nvswitch"}:o);
  assert.equal(permitsUpdate(active,newBinding,"bind",rows[4].id),false);
  assert.equal(permitsUpdate(active,[...active,{...rows[3],lane:"rapid"}],"rapid"),false);
});
test("Friday restarts the cap and keeps original order fields, dates, IDs and target capacity",()=>{
  const friday="2026-12-25";
  const next={...plan,id:"week-two",weekStart:"2026-12-28",targets:{cadence:"growth",executionRange:{start:friday,end:"2026-12-31"}}};
  const agendas=[{start,version:55,orders:rows},{start:friday,version:43,orders:[order(7,"GPU next week",friday)]}];
  const hash=JSON.stringify(agendas);
  const [first,second]=buildWeeks({plans:[plan,next],tasks:[],agendas,now});
  assert.equal(JSON.stringify(agendas),hash);
  assert.equal(first.summary.gpuDeferred,1);
  assert.equal(first.summary.newTarget,36);
  assert.equal(first.summary.refreshTarget,24);
  assert.deepEqual(first.summary.topics,{Token:1,API:1,GPU:3,Other:0});
  assert.equal(first.summary.research,5);
  assert.equal(first.slots.find(s=>s.order?.id===rows[3].id).gpuDeferred,true);
  assert.equal(second.summary.gpuDeferred,0);
  assert.equal(second.summary.topics.GPU,1);
  assert.equal(second.summary.newTarget,45);
  assert.equal(second.releaseAllowed,false);
});
test("an assigned task over the cap is retained, never executable",()=>{
  const target=rows[3];
  const task={siteDomain:"flatkey.ai",kind:"blog",id:"original",title:target.title,keyword:"AMD MI455X",country:"US",language:"en",
    pageUrl:"https://flatkey.ai/blog/mi455x",dueAt:target.date+"T10:15:00+08:00",status:"ready",source:"automation"};
  const agenda={start,version:4,orders:[...rows.slice(0,3),{...target,taskId:task.id,keyword:task.keyword,pageUrl:task.pageUrl,state:"assigned"}]};
  const t=new Date(target.date+"T14:15:00+08:00");
  const weeks=buildWeeks({plans:[{...plan,taskIds:[task.id]}],tasks:[task],agendas:[agenda],now:t});
  assert.equal(weeks[0].items[0].reason,"gpu_limit");
  assert.equal(weeks[0].items[0].date,null);
  assert.equal(weeks[0].slots.find(s=>s.taskId===task.id).order.date,target.date);
  assert.equal(weeks[0].summary.readyNew,0);
  assert.equal(allowedToday(task,weeks,t),false);
});
