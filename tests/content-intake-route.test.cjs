const test=require("node:test"),assert=require("node:assert/strict"),Module=require("node:module"),path=require("node:path"),fs=require("node:fs"),ts=require("typescript"),crypto=require("node:crypto");
require.extensions[".ts"]=(m,f)=>m._compile(ts.transpileModule(fs.readFileSync(f,"utf8"),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,f);
let origins=new Map(),rows=new Map(),agendas=[],local=false,failAt=0,writes=0,transactions=0;
const task=(id,site="flatkey.ai")=>({id,siteDomain:site,version:2,source:"human",weekStart:"2026-12-28",title:"Original content work",business:"API",pageType:"blog",owner:"original owner",dependencies:[],evidence:[],nextAction:"Review the original evidence",contentVersion:null,artifactUrl:null,acceptanceCriteria:["Verify original output"],research:null,approval:null,sourceRowId:null,fallbackReason:null,failureReason:null,keyword:"exact query "+id,keywordId:"known-"+id,country:"US",wordLanguage:"en",language:"en",pageUrl:"https://"+site+"/blog/"+id,dueAt:"2027-01-02T10:15:00+08:00",updatedAt:"2026-12-31T00:00:00Z",recordedAt:"2026-12-30T00:00:00Z",kind:"blog",status:"researching"});
const tasks=[task("original-a"),task("original-b"),task("other-site","rackrate.org")];
const model={findUnique:async({where})=>rows.get(where.key)||null,
 findMany:async({where})=>where.kind==="task"?tasks.filter(t=>t.siteDomain===where.siteDomain&&where.recordId.in.includes(t.id)).map(t=>({recordId:t.id,version:t.version,payload:t})):where.kind==="flatkey_editorial_v2"?agendas:[...rows.values()].filter(r=>r.siteDomain===where.siteDomain),
 create:async({data})=>{if(++writes===failAt)throw Error("injected partial failure");rows.set(data.key,data);return data;},
 updateMany:async({where,data})=>{if(++writes===failAt)throw Error("injected partial failure");const old=rows.get(where.key);if(!old||old.version!==where.version||old.siteDomain!==where.siteDomain)return {count:0};rows.set(where.key,{...old,...data});return {count:1};}};
const events={findFirst:async({where})=>origins.has(where.recordKey)?{payload:origins.get(where.recordKey)}:null};
const prisma={seoWorkflowRecord:model,$transaction:async fn=>{transactions++;const before=structuredClone(rows);try{return await fn({seoWorkflowRecord:model,seoWorkflowEvent:events});}catch(e){rows=before;throw e;}}};
class WorkflowError extends Error {constructor(code,message,status){super(message);this.code=code;this.status=status;}}
const original=Module._load;
Module._load=function(id,parent,isMain){
 if(id==="@/lib/prisma")return {prisma};
 if(id==="@/lib/seo-workflow-http")return {authorizeWorkflow:async()=>({localPreview:local}),workflowHeaders:{},readWorkflowBody:r=>r.json(),workflowErrorResponse:e=>Response.json({code:e.code||e.message},{status:e.status||500})};
 if(id==="@/lib/seo-workflow-state")return {WorkflowError,workflowHash:v=>crypto.createHash("sha256").update(JSON.stringify(v)).digest("hex")};
 if(id.startsWith("@/"))return original.call(this,path.resolve(__dirname,"../src",id.slice(2)),parent,isMain);
 return original.call(this,id,parent,isMain);
};
const route=require("../src/app/api/seo/content-intake/route.ts");Module._load=original;
const request=(action,extra={})=>new Request("https://platform.example/api/seo/content-intake",{method:"POST",body:JSON.stringify({action,site:"flatkey.ai",taskIds:["original-a","original-b"],...extra})});
test("preview writes nothing; cross-site IDs, stale confirmation and local-preview writes are rejected",async()=>{
 const p=await (await route.POST(request("preview"))).json();assert.equal(p.status,"preview");assert.equal(rows.size,0);
 const cross=await route.POST(request("preview",{taskIds:["other-site"]}));assert.equal(cross.status,400);assert.equal(rows.size,0);
 const stale=await route.POST(request("confirm",{expectedDigest:"a".repeat(64)}));assert.equal(stale.status,409);assert.equal(rows.size,0);
 const count=transactions;local=true;assert.equal((await route.POST(request("confirm",{expectedDigest:p.digest}))).status,403);assert.equal(transactions,count);local=false;
});
test("a failed batch rolls back every metadata row; reconciliation and replay retain original task identities",async()=>{
 const p=await (await route.POST(request("preview"))).json();failAt=writes+2;
 assert.equal((await route.POST(request("confirm",{expectedDigest:p.digest}))).status,500);assert.equal(rows.size,0);
 failAt=0;assert.equal((await route.POST(request("confirm",{expectedDigest:p.digest}))).status,200);assert.equal(rows.size,2);
 assert.equal((await route.POST(request("confirm",{expectedDigest:p.digest}))).status,409);assert.equal(rows.size,2);
 const read=await (await route.GET(new Request("https://platform.example/api/seo/content-intake?site=flatkey.ai&day=2027-01-02"))).json();
 assert.equal(read.rows.length,2);assert(read.rows.every(r=>r.originalTaskId.startsWith("original-")&&r.taskHref==="/work/"+r.originalTaskId));
 assert(read.rows.every(r=>r.originalDate===null&&r.firstEventAt===null&&!r.buckets.newToday&&!r.claimed));
 const other=await (await route.GET(new Request("https://platform.example/api/seo/content-intake?site=rackrate.org"))).json();assert.equal(other.rows.length,0);
});

test("historical editorial reconciliation retains the original order without allocating a task, claim or new intake event",async()=>{
 const order={id:"ed-historical",keyword:"exact original query",country:"US",queryLanguage:"en",pageUrl:"https://flatkey.ai/blog/original",date:"2026-12-31",originalDate:"2026-12-25",carriedFrom:"2026-12-25",reason:"Verified original carry",state:"research",lane:"regular",sourceHash:"known-original"};
 agendas=[{recordId:"2026-12-25",version:3,payload:{version:3,orders:[order]}}];
 const body={taskIds:[],orderIds:[order.id]};
 assert.equal((await route.POST(request("preview",{...body,site:"rackrate.org"}))).status,400);
 assert.equal((await route.POST(request("preview",{...body,orderIds:["unknown"]}))).status,400);
 const p=await(await route.POST(request("preview",body))).json();assert.deepEqual(p.orderIds,[order.id]);
 assert.equal((await route.POST(request("confirm",{...body,expectedDigest:p.digest}))).status,200);
 const read=await(await route.GET(new Request("https://platform.example/api/seo/content-intake?site=flatkey.ai&day=2026-12-31"))).json();
 const row=read.rows.find(r=>r.originalId===order.id);assert(row);assert.equal(row.originalTaskId,null);assert.equal(row.firstEventAt,null);
 assert.equal(row.originalDate,order.originalDate);assert.equal(row.dueDate,order.date);assert(row.buckets.deferredToday);assert(!row.buckets.claimed);assert(!row.buckets.newToday);
 assert(row.sources.every(s=>s.eventAt===null&&s.eventKind==="reconciliation"));
 const again=await(await route.POST(request("preview",body))).json();assert.equal((await route.POST(request("confirm",{...body,expectedDigest:again.digest}))).status,200);
 assert.equal(tasks.length,3);agendas=[];
});

test("stored record metadata is validated separately from the strict original task input",async()=>{
 const preview=await route.POST(request("preview",{taskIds:["original-a"]}));assert.equal(preview.status,200);
 const saved=tasks[0].recordedAt;delete tasks[0].recordedAt;
 assert.notEqual((await route.POST(request("preview",{taskIds:["original-a"]}))).status,200);tasks[0].recordedAt=saved;
});

test("native version-one origin recovery is preview-pinned, site-bound and preserves the current schedule and pause",async()=>{
 const t=tasks[0],first={...t,version:1,dueAt:"2026-12-31T10:15:00+08:00",updatedAt:t.recordedAt};
 origins.set("task:"+t.id,first);
 const p=await(await route.POST(request("preview",{taskIds:[t.id]}))).json();assert.equal(p.origins[0].date,"2026-12-31");
 origins.set("task:"+t.id,{...first,siteDomain:"rackrate.org"});
 assert.equal((await route.POST(request("confirm",{taskIds:[t.id],expectedDigest:p.digest}))).status,409);
 origins.set("task:"+t.id,first);
 assert.equal((await route.POST(request("confirm",{taskIds:[t.id],expectedDigest:p.digest}))).status,200);
 const read=await(await route.GET(new Request("https://platform.example/api/seo/content-intake?site=flatkey.ai&day=2027-01-02"))).json();
 const row=read.rows.find(r=>r.originalId===t.id);assert.equal(row.originalDate,"2026-12-31");assert.equal(row.dueDate,"2027-01-02");assert.equal(row.firstEventAt,t.recordedAt);assert.equal(row.language,"en");assert(!row.claimed);assert(row.missing.includes("carry-reason-unverified"));assert(row.sources.some(s=>s.tag==="workflow-history"));assert.equal(t.version,2);assert.equal(t.dueAt,"2027-01-02T10:15:00+08:00");
 const again=await(await route.POST(request("preview",{taskIds:[t.id]}))).json();assert.equal((await route.POST(request("confirm",{taskIds:[t.id],expectedDigest:again.digest}))).status,200);
 origins.clear();
});
