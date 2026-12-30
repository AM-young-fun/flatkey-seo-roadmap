const {test}=require("node:test");
const assert=require("node:assert/strict");
require("./register-ui-modules.cjs");
const {buildWeeks,weekTemplate,executionMap,allowedToday}=require("../scripts/lib/flatkey-weekly.cjs");
const {workflowSnapshot}=require("../src/lib/seo-workflow-state.ts");
const {libraryPage}=require("../src/lib/keyword-library-view.ts");
const {buildLibrary}=require("../src/lib/keyword-library.ts");
const {workDirectory}=require("../src/lib/work-directory.ts");
const {directoryView}=require("../src/lib/directory-view.ts");
const {assertGrowthPlan}=require("../src/lib/seo-growth-plan.ts");
const {planningKeyword}=require("../src/lib/seo-keyword-scope.ts");
const {readWeeks}=require("../scripts/seo-loop/week-read.cjs");
const now=new Date("2026-12-20T10:00:00+08:00");
const friday="2026-12-18",next="2026-12-25";
const delivery=(id,date,country="US",patch={})=>{
 const [language,prefix]=({US:["en",""],BR:["pt-BR","/pt"],ES:["es-ES","/es"],JP:["ja","/ja"]})[country];
 return {id,title:id,siteDomain:"flatkey.ai",kind:"blog",pageType:"blog",country,language,dependencies:[],source:"automation",
  keyword:id,status:"ready",business:"API",dueAt:date+"T10:15:00+08:00",channel:"website",pageUrl:"https://flatkey.ai"+prefix+"/blog/"+id,
  weekStart:date<"2026-12-21"?"2026-12-14":date<"2026-12-28"?"2026-12-21":"2026-12-28",...patch};
};
const plan=(start,tasks)=>({id:"plan-"+start,status:"scheduled",weekStart:start===friday?"2026-12-21":"2026-12-28",version:1,
 targets:{cadence:"growth",executionRange:{start,end:weekTemplate(start).end},landing:2},taskIds:tasks.map(t=>t.id)});
const rows=(plans,tasks)=>[...plans.map(record=>({kind:"plan",record})),...tasks.map(record=>({kind:"task",record}))];
const tool=(id,patch={})=>delivery(id,"2026-12-21","US",{kind:"landing",pageType:"tool",pageUrl:"https://flatkey.ai/tools/"+id,...patch});
test("one new and one refresh for each market, weekends excluded even across a year boundary",()=>{
 const w=weekTemplate(friday);
 assert.deepEqual(w.dates,[friday,"2026-12-21","2026-12-22","2026-12-23","2026-12-24"]);
 assert.equal(w.slots.length,30);assert.equal(w.toolCap,2);
 assert.equal(weekTemplate("2027-01-01").slots.length,64);
 assert.equal(weekTemplate("2027-02-05").toolCap,0);
 const tasks=w.dates.flatMap((date,i)=>["US","BR","ES"].flatMap(country=>[
  delivery("new-"+country.toLowerCase()+i,date,country),delivery("fix-"+country.toLowerCase()+i,date,country,{kind:"optimization",workClass:"content_refresh"})]));
 const [full]=buildWeeks({plans:[plan(friday,tasks)],tasks,now:new Date("2026-12-18T01:00Z")});
 assert.equal(full.summary.new,15);assert.equal(full.summary.refresh,15);assert.equal(full.slots.filter(s=>!s.taskId).length,0);
 assert.equal(new Set(full.slots.map(s=>s.taskId)).size,30);
 assert.equal(full.releaseAllowed,false);
});
test("new weekly admission rejects the old mix, duplicate market/day, a localization and a disguised landing",()=>{
 const date="2026-12-21",a=delivery("a",date),b=delivery("b",date,"US",{capacityClass:"authorized_hotspot_extra"});
 const p=plan(friday,[a,b]);
 p.status="draft";
 Object.assign(p.targets,{apiBlogs:8,gpuBlogs:7,blogLanguages:{en:5,"es-ES":5,"pt-BR":5,ja:0,"zh-CN":0,de:0,fr:0,id:0,vi:0,ru:0},
   clusterLanding:7,optimizedPages:10,maintenanceVersion:"seo-maintenance-v1",contentRefreshPages:15});
 const check=(tasks,patch={})=>assertGrowthPlan({...p,taskIds:tasks.map(t=>t.id),targets:{...p.targets,...patch}},undefined,rows([],tasks),now);
 assert.throws(()=>check([a,b]),{code:"flatkey_locale_capacity"});
 assert.throws(()=>check([a],{gpuBlogs:17}),{code:"growth_plan_capacity"});
 assert.throws(()=>check([delivery("j",date,"JP")]),{code:"flatkey_task_scope"});
 assert.throws(()=>check([tool("page",{pageType:"landing",workflowContract:"growth-v1.5"})]),{code:"flatkey_task_scope"});
 assert.doesNotThrow(()=>check([a,delivery("b",date,"BR"),delivery("c",date,"ES")]));
 assert.equal(planningKeyword(delivery("b",date,"BR")),true);
 assert.equal(planningKeyword(delivery("b",date,"BR",{siteDomain:"modelfit.cc"})),false);
 assert.equal(planningKeyword(delivery("b",date,"BR",{wordLanguage:"en"})),false);
});
test("extra work, previous drafts, completed updates and tools share one stable execution view",()=>{
 const tasks=[delivery("on-friday",friday,"BR",{status:"drafting"}),delivery("held",friday,"JP",{status:"drafting"}),
  delivery("old","2026-12-21","ES",{kind:"optimization",status:"verified",updatedAt:"2026-12-11T04:00:00Z"}),
  delivery("en","2026-12-21"),delivery("hot","2026-12-21","US",{capacityClass:"authorized_hotspot_extra"}),
  delivery("unauthorized","2026-12-21"),delivery("conflict","2026-12-23","ES",{wordLanguage:"en"}),
  tool("a"),tool("b"),tool("c"),tool("translated",{pageUrl:"https://flatkey.ai/pt/tools/a"}),tool("price",{pageType:"pricing"})];
 const p=plan(friday,tasks.filter(t=>t.id!=="unauthorized"));
 const input={tasks,plans:[p],now},before=structuredClone(input);
 const weeks=buildWeeks(input),[w]=weeks,byId=executionMap(weeks);
 assert.deepEqual(input,before);
 assert.deepEqual(buildWeeks({...input,tasks:tasks.toReversed()}),weeks);
 assert.equal(w.summary.new,3);assert.equal(w.summary.started,2);assert.equal(w.summary.refresh,0);assert.equal(w.summary.earlier,1);
 assert.equal(w.summary.tool,2);assert.equal(byId.get("price").reason,"not_tool");
 assert.equal(byId.get("translated").reason,"existing");assert.equal(byId.get("conflict").reason,"market");
 assert.equal(byId.get("held").reason,"market");assert.equal(byId.get("old").date,null);
 assert.equal(byId.get("hot").date,"2026-12-21");assert.equal(byId.get("en").date,"2026-12-22");
 assert.equal(byId.has("unauthorized"),false);assert.equal(allowedToday(tasks[4],weeks,now),false);
 assert.equal(allowedToday(tasks[4],weeks,new Date("2026-12-21T10:15:00+08:00")),true);
 assert.equal(allowedToday(tasks[3],weeks,new Date("2026-12-21T11:15:00+08:00")),false);
 assert.equal(allowedToday(tasks[3],[],new Date("2026-12-22T14:15:00+08:00")),false);
});
test("a carried original keeps one date after it starts, with no backdating or duplicate work",()=>{
 const base=delivery("a","2026-12-24"),later=delivery("b","2026-12-24"),fresh=delivery("c",next);
 const plans=[plan(friday,[base,later]),plan(next,[fresh])];
 const weeks=buildWeeks({plans,tasks:[base,later,fresh],now});
 // Unclaimed overflow no longer reserves a slot in the four-market week.
 assert.equal(executionMap(weeks).get("b").date,null);
 const updated=[{...base,status:"drafting",draftStartedAt:"2026-12-24T10:15:00+08:00"},
   {...later,status:"drafting",draftStartedAt:"2026-12-25T10:15:00+08:00"},fresh];
 const resumed=buildWeeks({plans,tasks:updated,now:new Date("2026-12-25T14:15:00+08:00")});
 assert.equal(executionMap(resumed).get("b").date,next);
 assert.equal(executionMap(resumed).get("b").original,"2026-12-24");
 assert.equal(executionMap(resumed).get("c").date,"2026-12-28");
 assert.equal(resumed.flatMap(w=>w.items).filter(i=>i.date&&i.taskId==="b").length,1);
});
test("the specifically reserved afternoon order is never claimed at the morning run",()=>{
 const task=delivery("seo-20261221-flatkey-us-uncensored-llm-api-pricing-comparison","2026-12-22","US",{
   dueAt:"2026-12-22T14:15:00+08:00",keyword:"uncensored llm api",pageUrl:"https://flatkey.ai/blog/uncensored-llm-api",capacityClass:"authorized_uncensored_extra"});
 const tasks=[delivery("a","2026-12-22"),task],plans=[plan(friday,tasks)];
 const weeks=buildWeeks({plans,tasks,now});
 assert.equal(allowedToday(task,weeks,new Date("2026-12-22T10:15:00+08:00")),false);
 assert.equal(allowedToday(task,weeks,new Date("2026-12-22T14:15:00+08:00")),true);
 assert.equal(allowedToday(tasks[0],weeks,new Date("2026-12-22T14:15:00+08:00")),false);
});
test("server snapshot, weekly read, keyword library, review records, and worker agree",async()=>{
 const tasks=[delivery("a","2026-12-21"),delivery("b","2026-12-21"),delivery("j","2026-12-21","JP"),delivery("next",next,"ES"),
  delivery("verify","2026-12-21","US",{kind:"review",status:"planned",loopWork:{group:"delivery"}})];
 const plans=[plan(friday,tasks.filter(t=>t.id!=="next")),plan(next,[tasks[3]])],all=rows(plans,tasks);
 const at=new Date("2026-12-21T10:16:00+08:00");
 const client={week:async week=>workflowSnapshot(all,{week},"database",at)};
 const current=workflowSnapshot(all,{operational:true},"database",at);
 assert.deepEqual(current.tasks.map(t=>t.id),["a"]);
 const weekly=await readWeeks(client,"2026-12-21");
 assert.equal(weekly.status,"completed");
 assert.deepEqual(weekly.weeks[0].scheduledFlatkeyTasks.map(t=>t.id),["a","b"]);
 const result=workflowSnapshot(all,{allHistory:true},"database",at);
 const dir=workDirectory(result,new Map(),friday,at);
 const d=directoryView(dir,new URLSearchParams());
 assert.equal(d.counts.pending,2);assert.equal(d.counts.check,1);
 assert.ok(d.rows.every(r=>r.executionWeek===friday&&r.plannedTarget===true));
 const future=workDirectory(result,new Map(),next,at);
 assert.equal(future.rows.find(r=>r.id==="next").executionWeek,next);
 assert.deepEqual(d.rows.map(r=>r.id).sort(),["a","b"]);
 const data=buildLibrary([],{targets:[],asOf:null,plans},result);
 const page=libraryPage(data,new URLSearchParams({mode:"active",planWeek:friday}),at);
 assert.equal(page.stageCounts.pending,2);
 assert.equal(page.rows.find(r=>r.text==="b").plannedDate,"2026-12-22");
 assert.equal(weekly.weeks[0].flatkeyTasks.length,4);
});

test("early delivery is visible on its actual date and the original due date is still available",()=>{
 const task=delivery("earlier","2026-12-21","US",{kind:"optimization",status:"verified",updatedAt:"2026-12-11T14:00:00Z"});
 const result=workflowSnapshot(rows([plan(friday,[task])],[task]),{allHistory:true},"database",now);
 const directory=d=>workDirectory(result,new Map(),d,now).rows;
 assert.equal(directory(friday).length,0);
 assert.equal(directory("2026-12-11")[0].original,"2026-12-21");
 assert.equal(directory("2026-12-11")[0].date,"2026-12-11");
 assert.equal(directory("2026-12-11")[0].done,true);
 assert.equal(directory("all").length,1);
});
test("new quarterly execution accepts three real markets plus actual daily gaps, with no extra slot",()=>{
 const {quarterContentDailyMix}=require("../src/lib/seo-quarter-content-capacity.ts");
 const {workflowPlanSchema}=require("../src/lib/seo-workflow.ts");
 const {GROWTH_LANGUAGES}=require("../src/lib/seo-growth-markets.ts");
 const days=weekTemplate(friday).dates,first=days[0];
 const mix=quarterContentDailyMix("2026-11-27",days,true);
 const gap=(date,category,siteDomain,count)=>({date,category,siteDomain,count,reason:"Eligible original is pending verification."});
 const tasks=["US","ES","BR"].map((m,i)=>delivery("kw-"+i,first,m,{business:i<mix.get(first).api?"API":"GPU"}));
 const p={...plan(friday,tasks),owner:"SEO",title:"Weekly plan",preparedAt:"2026-12-16T07:00:00Z",reviewedAt:null,reviewedBy:null,
  evidence:[{label:"Weekly receipt",artifact:"/tmp/source.json",observedAt:"2026-12-16T07:00:00Z"}],notes:"",
  quarterlyContent:{quarterStart:"2026-11-27",quarterEnd:"2027-02-05",quarterPlanHash:"a".repeat(64),
    satelliteQuarterHash:"b".repeat(64),historicalBefore:"2026-11-27T07:00:00Z"},
  gaps:days.flatMap(d=>[...(d!==first?[gap(d,"apiBlogs","flatkey.ai",mix.get(d).api),gap(d,"gpuBlogs","flatkey.ai",mix.get(d).gpu)]:[]),
   gap(d,"contentRefreshPages","flatkey.ai",3),gap(d,"modelFitBlogs","modelfit.cc",5)])
   .concat([gap(first,"landing","flatkey.ai",2),gap(first,"clusterLanding","rackrate.org",7)])};
 const api=[...mix.values()].reduce((n,m)=>n+m.api,0);
 Object.assign(p.targets,{apiBlogs:api,gpuBlogs:15-api,clusterLanding:7,optimizedPages:0,
   maintenanceVersion:"seo-maintenance-v2",contentRefreshPages:15,
   blogLanguages:Object.fromEntries(GROWTH_LANGUAGES.map(l=>[l,["en","es-ES","pt-BR"].includes(l)?5:0]))});
 const {version,...input}=p;
 assert.equal(version,1);
 const checked=workflowPlanSchema.parse(input);
 const validate=()=>assertGrowthPlan(checked,undefined,rows([],tasks),new Date("2026-12-17T02:00Z"));
 assert.doesNotThrow(validate);
 checked.gaps[0].count+=1;
 assert.throws(validate,{code:"quarter_content_daily_gaps"});
});

test("a draft started two weeks later stays attached to its own day and a time-limited boost expires",()=>{
 const date="2026-12-24",start="2027-01-01",day="2027-01-04";
 const late=delivery("late",date,"US",{status:"drafting",draftStartedAt:day+"T10:16:00+08:00"});
 const boost=delivery("hot",date,"US",{capacityClass:"authorized_hotspot_extra"});
 const fresh=delivery("fresh",day,"US",{weekStart:day});
 const plans=[plan(friday,[late,boost]),plan(next,[]),{...plan(start,[fresh]),weekStart:day}];
 const at=new Date(day+"T14:15:00+08:00");
 const weeks=buildWeeks({plans,tasks:[late,fresh,boost],now:at});
 assert.equal(weeks[0].summary.reserve,0);
 assert.equal(executionMap(weeks).get("hot").reason,"expired");
 assert.equal(allowedToday(late,weeks,at),true);
 assert.equal(executionMap(weeks).get("late").original,date);
 assert.equal(weeks.flatMap(w=>w.items).filter(i=>i.date&&i.taskId==="late").length,1);
 assert.equal(executionMap(weeks).get("fresh").date,"2027-01-05");
});

test("work schedule links only admitted tools and keeps parked draft URLs non-clickable",()=>{
 const tasks=[tool("budget"),tool("other"),tool("reserve"),delivery("refresh","2026-12-21","US",{kind:"optimization"})];
 const snap=workflowSnapshot(rows([plan(friday,tasks)],tasks),{allHistory:true},"database",now);
 const list=workDirectory(snap,new Map(),friday,now);
 assert.deepEqual(list.schedule.tools,["budget","other"].map(id=>({id,keyword:id,date:"2026-12-21"})));
 assert.equal(list.schedule.summary.tool,list.schedule.tools.length);
 assert.equal(list.rows.find(row=>row.id==="budget").plannedTarget,true);
 assert.ok(!list.rows.find(row=>row.id==="refresh").plannedTarget);
 const archive=workDirectory(snap,new Map(),"all",now);
 assert.equal(archive.rows.find(row=>row.id==="reserve").plannedTarget,true);
 for (const tool of list.schedule.tools) {
   const view=directoryView(list,new URLSearchParams({stage:"all",record:tool.id}));
   assert.ok(view.rows.some(row=>row.id===tool.id));
 }
});
