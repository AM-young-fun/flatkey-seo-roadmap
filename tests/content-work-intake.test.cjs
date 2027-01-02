const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),ts=require("typescript");
require.extensions[".ts"]=(m,f)=>m._compile(ts.transpileModule(fs.readFileSync(f,"utf8"),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,f);
const {mergeContentPush,intakeBuckets,intakeId,beijingDay,mergeIntakeAlias}=require("../src/lib/content-work-intake.ts");
const {retainContentPush,retainOrderIntake,retainTaskIntake,taskIntakeStatus}=require("../src/lib/services/content-work-intake.ts");
const now="2027-01-01T16:01:00.000Z";
const push={site:"flatkey.ai",originalId:"original-1",originalTaskId:"original-1",primary:"deepseek api key",secondary:[],country:"US",language:"en",url:"https://flatkey.ai/blog/deepseek-api-access",originalDate:"2027-01-02",dueDate:"2027-01-02",carryReason:null,source:{tag:"manual",ref:"original-1:v1",eventAt:"2027-01-01T15:00:00Z"},status:"researching",claimed:false,firstEventAt:"2027-01-01T16:00:00Z",missing:[]};
test("all origins merge on the same original identity and retain each exact source",()=>{
 let row=null;
 for(const tag of ["manual","planning","topicmap","competitor","hotspot","rapid","model","gsc","ctr","growth","inspection","optimization","multi-site"])
  row=mergeContentPush(row,{...push,source:{...push.source,tag}},now);
 assert.equal(row.sources.length,13);assert.equal(row.originalTaskId,"original-1");assert.equal(row.secondary.length,0);
 assert.equal(row.id,intakeId(push.site,push.originalId));assert.equal(row.firstIntakeAt,now);
 assert.deepEqual(mergeContentPush(row,{...push},now),row);
 assert.notEqual(intakeId("rackrate.org",push.originalId),row.id);
 assert.throws(()=>mergeContentPush(row,{...push,site:"rackrate.org"},now),/conflict/);
});
test("identity, source times and original date cannot silently change",()=>{
 const row=mergeContentPush(null,push,now);
 for(const change of [{primary:"another intent"},{country:"BR"},{language:"pt-BR"},{originalDate:"2026-12-31"},
  {source:{...push.source,eventAt:"2027-01-01T14:00:00Z"}}, {source:{...push.source,eventAt:"2027-01-03T14:00:00Z"}}])
  assert.throws(()=>mergeContentPush(row,{...push,...change},now),/conflict/);
 const unknown=mergeContentPush(null,{...push,language:null,originalDate:null,source:{...push.source,eventAt:null}},now);
 assert.equal(unknown.language,null);assert.equal(unknown.originalDate,null);assert.equal(unknown.sources[0].eventAt,null);
});
test("Beijing intake day, original due date, defer reason, claim and evidence are independent",()=>{
 assert.equal(beijingDay(now),"2027-01-02");
 const row=mergeContentPush(null,push,now),b=intakeBuckets(row,"2027-01-02");
 assert(b.newToday&&b.dueToday);assert(!b.claimed);assert(!b.overdue);assert(!b.deferredToday);assert(!intakeBuckets({...row,firstEventAt:null},"2027-01-02").newToday);
 assert(intakeBuckets(row,"2027-01-03").overdue);
 assert.throws(()=>mergeContentPush(row,{...push,dueDate:"2027-01-04"},now),/conflict/);
 const carried=mergeContentPush(row,{...push,dueDate:"2027-01-04",carryReason:"Original owner deferred the same order"},now);
 assert.equal(carried.originalDate,"2027-01-02");assert(intakeBuckets(carried,"2027-01-04").deferredToday);
 assert(intakeBuckets({...carried,missing:["intent-review"]},"2027-01-04").missing);
 assert(!intakeBuckets({...row,status:"observing"},"2027-01-03").overdue);
});
test("metadata retention is idempotent, fences conflicts and keeps the original caller transaction",async()=>{
 const rows=new Map();let writes=0,fail=false;
 const tx={seoWorkflowRecord:{findUnique:async({where})=>rows.get(where.key)||null,
  create:async({data})=>{if(fail)throw Error("injected write failure");writes++;rows.set(data.key,data);return data;},
  updateMany:async({where,data})=>{if(fail)throw Error("injected write failure");const old=rows.get(where.key);if(!old||old.version!==where.version)return {count:0};writes++;rows.set(where.key,{...old,...data});return {count:1};}}};
 const row=await retainContentPush(tx,push,new Date(now));await retainContentPush(tx,push,new Date(now));assert.equal(writes,1);
 fail=true;await assert.rejects(retainContentPush(tx,{...push,source:{...push.source,tag:"growth"}},new Date(now)),/injected/);
 assert.equal(rows.values().next().value.payload.sources.length,1);
 fail=false;await retainContentPush(tx,{...push,source:{...push.source,tag:"growth"}},new Date(now));assert.equal(rows.size,1);assert.equal(rows.values().next().value.payload.sources.length,2);
 await retainContentPush(tx,{...push,site:"rackrate.org",url:"https://rackrate.org/blog/example"},new Date(now));assert.equal(rows.size,2);
 assert.equal(row.originalTaskId,push.originalTaskId);
 const workflow=fs.readFileSync(require.resolve("../src/lib/services/seo-workflow.ts"),"utf8");
 const loop=fs.readFileSync(require.resolve("../src/lib/services/seo-loop.ts"),"utf8");
 assert(workflow.includes("await retainTaskIntake(tx,prepared.record"));assert(loop.includes("await retainTaskIntake(tx,record"));
});

test("verified order-to-task aliases preserve both source histories and exclude cross-site or different intents",()=>{
 const original=mergeContentPush(null,push,now);
 const order=mergeContentPush(null,{...push,originalId:"ed-original",originalTaskId:null,source:{tag:"planning",ref:"ed-original:v1",eventAt:null}},"2027-01-01T16:02:00Z");
 const joined=mergeIntakeAlias(original,order,push.originalId,"2027-01-01T16:03:00Z");
 assert.equal(joined.canonical.sources.length,2);assert.equal(joined.canonical.sources[1].intakeAt,order.sources[0].intakeAt);
 assert.equal(joined.alias.canonicalId,original.id);assert.deepEqual(joined.canonical.aliases,["ed-original"]);
 assert.throws(()=>mergeIntakeAlias(original,{...order,site:"rackrate.org"},push.originalId,now),/conflict/);
 assert.throws(()=>mergeIntakeAlias(original,{...order,primary:"another intent"},push.originalId,now),/conflict/);
 const b=intakeBuckets({...order,originalDate:null,carriedFrom:"2026-12-25"},"2027-01-02");assert(b.deferredToday);
});

test("older pending signals do not reopen an observed release; newer or same-day unresolved findings remain visible",()=>{
 const task={status:"researching",loopWork:{group:"growth",signals:[{day:"2026-12-22",decision:"pending"},{day:"2026-12-24",decision:"observe"}]}};
 assert.equal(taskIntakeStatus(task),"observing");
 assert.equal(taskIntakeStatus({...task,loopWork:{...task.loopWork,signals:[...task.loopWork.signals,{day:"2026-12-25",decision:"pending"}]}}),"researching");
 assert.equal(taskIntakeStatus({...task,loopWork:{...task.loopWork,signals:[...task.loopWork.signals,{day:"2026-12-24",decision:"follow"}]}}),"researching");
});

test("a bound editorial order retains the actual production stage instead of reopening a released or blocked task",async()=>{
 const original=mergeContentPush(null,{...push,status:"verified",sourceStatus:"verified"},now);
 const rows=new Map([["content_work_intake_v1:"+original.id,{key:"content_work_intake_v1:"+original.id,siteDomain:push.site,kind:"content_work_intake_v1",weekStart:"2026-12-28",version:1,payload:original}]]);
 const tx={seoWorkflowRecord:{findUnique:async({where})=>rows.get(where.key)||null,create:async({data})=>rows.set(data.key,data),updateMany:async({where,data})=>{const row=rows.get(where.key);if(!row||row.version!==where.version)return{count:0};rows.set(where.key,{...row,...data});return{count:1};}}};
 const order={id:"ed-bound",taskId:push.originalId,keyword:push.primary,country:push.country,queryLanguage:push.language,pageUrl:push.url,originalDate:push.originalDate,date:push.dueDate,state:"assigned",lane:"regular",sourceHash:"original-hash"};
 await retainOrderIntake(tx,order,3,new Date(now),false,undefined,[],true);
 await retainOrderIntake(tx,order,3,new Date("2027-01-01T16:02:00Z"),false,undefined,[],true);
 const saved=rows.get("content_work_intake_v1:"+original.id).payload;assert.equal(saved.status,"verified");assert.equal(saved.sourceStatus,"verified");assert(!intakeBuckets(saved,"2027-01-03").overdue);
 assert(saved.sources.some(s=>s.ref.startsWith("ed-bound:agenda-v3")&&s.eventAt===null&&s.eventKind==="reconciliation"));
});

test("reviewed retained-order deferral survives later writes only for the same effective date",async()=>{
 const rows=new Map();
 const tx={seoWorkflowRecord:{findUnique:async({where})=>rows.get(where.key)||null,
  create:async({data})=>{rows.set(data.key,data);return data;},
  updateMany:async({where,data})=>{const row=rows.get(where.key);if(!row||row.version!==where.version)return{count:0};rows.set(where.key,{...row,...data});return{count:1};}}};
 const order={id:"ed-retained",keyword:"original query",country:"ES",queryLanguage:"es",pageUrl:"https://flatkey.ai/es/blog/original",
  originalDate:"2026-12-31",date:"2027-01-04",carriedFrom:"2026-12-25",carryHash:"a".repeat(64),state:"research",lane:"refresh",sourceHash:"b".repeat(64),intake:{}};
 await retainOrderIntake(tx,order,3,new Date(now),false,undefined,[],false,"Retained original needs fresh evidence");
 await retainOrderIntake(tx,order,4,new Date("2027-01-01T16:02:00Z"),false);
 const row=[...rows.values()][0].payload;
 assert.equal(row.originalDate,"2026-12-31");assert.equal(row.dueDate,"2027-01-04");
 assert.equal(row.carryReason,"Retained original needs fresh evidence");assert(!row.missing.includes("carry-reason-unverified"));
 await retainOrderIntake(tx,{...order,date:"2027-01-05"},5,new Date("2027-01-01T16:03:00Z"),false);
 const moved=[...rows.values()][0].payload;
 assert.equal(moved.dueDate,"2027-01-05");assert.equal(moved.carryReason,null);
 assert(moved.missing.includes("carry-reason-unverified"));assert.equal(moved.originalDate,"2026-12-31");
});

test("the existing explicit user cancellation stays outside overdue and claimed work while preserving raw original status",async()=>{
 let saved;const tx={seoWorkflowRecord:{findUnique:async()=>null,create:async({data})=>{saved=data.payload;return data;}}};
 await retainTaskIntake(tx,{id:"cancelled-original",siteDomain:"flatkey.ai",title:"【用户已取消】Original tool",kind:"blog",source:"human",version:2,status:"blocked",keyword:"original query",keywordId:"verified-keyword",country:"US",wordLanguage:"en",pageUrl:"https://flatkey.ai/blog/original",dueAt:"2026-12-25T12:00:00+08:00",updatedAt:"2026-12-30T00:00:00Z",evidence:[]},new Date(now),true);
 assert.equal(saved.status,"cancelled");assert.equal(saved.sourceStatus,"blocked");assert(!saved.claimed);assert(!intakeBuckets(saved,"2027-01-02").overdue);
});
