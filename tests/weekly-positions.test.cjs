const {test}=require("node:test");
const assert=require("node:assert/strict");
require("./register-ui-modules.cjs");
require.extensions[".css"]=m=>{m.exports={};};
const {createElement}=require("react");
const {renderToStaticMarkup}=require("react-dom/server");
const {parse}=require("next/dist/compiled/node-html-parser");
const {WeeklyPositions}=require("../src/components/EditorialMarker.tsx");
const {KeywordSchedule}=require("../src/components/KeywordSchedule.tsx");
const {weekTemplate}=require("../scripts/lib/flatkey-weekly.cjs");
const {weeklyAssignments,overviewProgress}=require("../src/lib/overview-progress.ts");
const {workDirectory,proposedWeek}=require("../src/lib/work-directory.ts");
const {directoryView}=require("../src/lib/directory-view.ts");
const {buildLibrary}=require("../src/lib/keyword-library.ts");
const {libraryPage}=require("../src/lib/keyword-library-view.ts");
const cells=(counts,selected)=>Object.fromEntries(parse(renderToStaticMarkup(
  createElement(WeeklyPositions,{counts,selected}))).querySelectorAll("dl div")
  .map(el=>[el.querySelector("dt").text,el.querySelector("dd").text]));
const day="2027-01-04",now=new Date(day+"T12:00:00+08:00");
function fixture(start,n){
 const week={...weekTemplate(start),agendaVersion:1,items:[],summary:{newTarget:3},planIds:[]};
 const snapshot={flatkeyWeeks:[week],tasks:[],issues:[],publications:[],historicalImports:[],optimizations:[]};
 for(const [index,s] of week.slots.slice(0,n).entries()){
   s.order={id:"order-"+index,country:s.country,keyword:"sample "+index,date:s.date,lane:s.lane,index:s.index,
     state:"research",pageUrl:"https://flatkey.ai/blog/example-"+index};
 }
 return {week,snapshot};
}
test("original orders stay separate from keyword coverage, tools, rapid additions and day-of access",()=>{
 const {week,snapshot}=fixture("2027-01-01",7);
 week.slots[1].order.keyword=undefined;
 for(const lane of ["rapid","tool"])week.slots.push({...week.slots[0],lane,
   order:{...week.slots[0].order,id:lane,lane},kind:lane==="tool"?"tool":"new"});
 const overview=overviewProgress(week,snapshot,null,null,null,now).schedule;
 const directory=workDirectory(snapshot,new Map(),week.start,now,null);
 const signal={channel:"keyword-plan",week:week.start,site:"flatkey.ai",releaseAllowed:false,observedAt:now.toISOString(),
   rows:week.slots.slice(0,64).map(({country,lane,index,date},i)=>({country,lane,index,date,keyword:"candidate-"+i,
     topic:"topic",origin:"TopicMap",note:"selected",...(lane==="refresh"?{target:"https://flatkey.ai/blog/refresh-"+i}:{})}))};
 const plan=proposedWeek(directory.schedule,signal);
 assert.equal(plan.rows.filter(r=>r.stage==="proposed").length,57);
 assert.equal(plan.rows.filter(r=>r.stage==="research").length,7);
 const schedule=parse(renderToStaticMarkup(createElement(KeywordSchedule,{plan:{...plan,asOf:now.toISOString()}})));
 assert.equal(schedule.querySelectorAll('[data-stage="pending"]').length,64);
 assert.equal(schedule.querySelectorAll('[data-stage="proposed"]').length,0);
 const library=buildLibrary([],{targets:[],asOf:null,keywordPlans:[signal]},snapshot);
 const page=libraryPage(library,new URLSearchParams({mode:"active",planWeek:week.start,stage:"pending"}),now);
 assert.deepEqual(page.stageCounts,{all:64,pending:64,made:0,discovered:0});
 assert.equal(page.weeks.find(w=>w.start===week.start).pending,64);
 assert.deepEqual(page.rows.map(r=>r.plannedDate),[...Array(16).fill(day),...Array(9).fill("2027-01-05")]);
 const pending=directoryView(directory,new URLSearchParams({view:"plan",planWeek:week.start,stage:"pending"}));
 assert.equal(pending.rows.filter(row=>row.id.startsWith("order-")).length,6);
 assert.ok(pending.rows.every(row=>row.keyword.trim() && row.productionStage==="pending"));
 assert.deepEqual(directory.schedule.breakdown.fixed,overview.fixed);
 assert.equal(directoryView(directory,new URLSearchParams({view:"plan",planWeek:week.start,stage:"today"})).total,0);
 assert.deepEqual(cells(overview,64),{"固定配额":"64","选词":"64","已登记":"7","未登记":"57",
   "正式可执行排期":"0","当天可领取":"0","制作中":"0","已交付":"0","已验收":"0"});
 assert.equal(cells(overview)["选词"],"待核");
 assert.equal(cells(overview,0)["选词"],"0");
});
test("late receipts update the same original positions exactly once, independently of acceptance",()=>{
 const {week,snapshot}=fixture("2026-12-25",13);
 const count=()=>weeklyAssignments(week,snapshot,null,now).schedule;
 for(const [i,s] of week.slots.slice(0,4).entries()){
   s.order.state="held";
   s.taskId=s.order.taskId="task-"+i;
 }
 assert.equal(count().fixed.delivered,0);
 snapshot.publications=week.slots.slice(0,4).map((s,i)=>({
   siteDomain:"flatkey.ai",pageUrl:s.order.pageUrl,taskId:s.taskId,country:s.country,language:s.language,
   publishedAt:week.end+"T12:00:00+08:00",kind:s.kind==="refresh"?"optimization":"source_blog",
   status:i===0?"published":"verified",contentVersion:"version"}));
 snapshot.publications.push({...snapshot.publications[2]});
 const initial=count();
 assert.deepEqual(initial.fixed,{capacity:80,registered:13,executable:0,today:0,drafting:0,delivered:4,accepted:3});
 const display=cells(initial,80);
 assert.equal(display["未登记"],"67");
 assert.equal(display["已交付"],"4");
 assert.equal(display["当天可领取"],"0");
 assert.deepEqual(initial,count());
 const details=()=>proposedWeek(workDirectory(snapshot,new Map(),week.start,now,null).schedule,
   {channel:"keyword-plan",week:week.start,rows:week.slots.map((s,i)=>({...s,keyword:"word-"+i}))}).rows;
 assert.equal(details().filter(r=>r.stage==="proposed").length,67);
 assert.equal(details().filter(r=>r.stage==="delivered").length,4);
 assert.equal(details().filter(r=>r.stage==="research").length,9);
 assert.equal(details().filter(r=>r.stage==="held").length,0);
 snapshot.publications[0].status="verified";
 assert.deepEqual(count().fixed,{...initial.fixed,accepted:4});
 snapshot.publications[0].country="XX";
 assert.equal(count().fixed.delivered,3);
 assert.equal(details().filter(r=>r.stage==="held").length,1);
});
test("a valid draft in progress is not an unclaimed order or a completed delivery",()=>{
 const {week,snapshot}=fixture("2027-01-01",1);
 const o=week.slots[0].order;
 Object.assign(o,{state:"drafting",queryLanguage:"en",sourceHash:"1".repeat(64),runId:"test-run",evidenceHash:"2".repeat(64),
   intake:{country:o.country,raw:o.keyword,language:"en",target:o.pageUrl,intent:"test",source:"test",
     observed:now.toISOString(),pending:0,redirected:false,cmsMatches:0,inSitemap:false,
     sourceReceipt:"3".repeat(64),duplicateCheckHash:"4".repeat(64)}});
 const count=()=>weeklyAssignments(week,snapshot,null,now).schedule.fixed;
 assert.deepEqual(count(),{capacity:64,registered:1,executable:1,today:0,drafting:1,delivered:0,accepted:0});
 o.state="held";
 assert.equal(count().drafting,0);
 assert.equal(count().executable,0);
});

test("owned TopicMap selections are bound to original planned intent and cannot move between days",()=>{
 const {dailyTopicMap}=require("../src/lib/daily-topicmap.ts");
 const {week}=fixture("2027-01-01",64);
 const slots=week.slots.filter(s=>s.lane==="regular");
 const rows=slots.map((s,i)=>{
   const o=s.order;
   o.topicBinding={keywordId:"word-"+i,topicId:"topic-"+i};
   o.queryLanguage=s.language;
   o.intake={intent:"intent-"+i};
   return {date:s.date,lane:s.lane,index:s.index,country:s.country,origin:i<5?"TopicMap":"competitor",keyword:o.keyword,
     target:o.pageUrl,keywordGroup:{primary:o.keyword,intent:o.intake.intent,language:s.language,country:s.country}};
 });
 const report={week:week.start,channel:"keyword-plan",rows};
 const read=()=>dailyTopicMap(week.start,week.slots,report);
 assert.equal(read().target,8);
 assert.deepEqual(read().days.map(d=>d.selected),[2,1,0,0]);
 assert.equal(read().selected,3);
 assert.equal(dailyTopicMap(week.start,week.slots).known,false);
 assert.equal(dailyTopicMap(week.start,week.slots,{...report,week:"2027-01-08"}).known,false);
 for(const [key,value] of [["origin","competitor"],["target","https://flatkey.ai/blog/other"],["keywordGroup",{...rows[4].keywordGroup,intent:"not the same"}]]){
   const old=rows[4][key];rows[4][key]=value;
   assert.equal(read().selected,2);
   rows[4][key]=old;
 }
 rows.push({...rows[4]});
 assert.equal(read().selected,2);
 assert.equal(week.slots.some(s=>s.order?.state!=="research"&&s.order),false);
});
