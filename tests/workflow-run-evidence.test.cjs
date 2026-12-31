const assert = require("node:assert/strict"), {test,beforeEach,afterEach}=require("node:test");
const fs=require("node:fs"),path=require("node:path"),Module=require("node:module"),ts=require("typescript");
const root=path.resolve(__dirname,".."),resolve=Module._resolveFilename,load=Module._load;
let session=false,records,events,lease,queue,recordUpdates,leaseWrites,locks;
Module._resolveFilename=function(name,parent,...rest){return resolve.call(this,name.startsWith("@/")?path.join(root,"src",name.slice(2)):name,parent,...rest);};
Module._load=function(name,...rest){
  if(name==="server-only")return {};
  if(name==="next/headers")return {cookies:async()=>({get:()=>undefined})};
  if(name==="./auth")return {AUTH_COOKIE_NAME:"auth",isAuthEnabled:()=>true,isValidAuthToken:async()=>session};
  if(name==="./import-credential"||name==="@/lib/import-credential")return {getRankingImportSecret:()=>"test-run-evidence-secret"};
  return load.call(this,name,...rest);
};
require.extensions[".ts"]=(module,file)=>module._compile(ts.transpileModule(fs.readFileSync(file,"utf8"),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}}).outputText,file);
const original={id:"WEEKLY_GROWTH_REVIEW:2026-12-31T06:20:00.000Z",weekStart:"2026-12-28",stage:"WEEKLY_GROWTH_REVIEW",
 scheduledFor:"2026-12-31T06:20:00.000Z",startedAt:"2026-12-31T06:20:17.499Z",completedAt:"2026-12-31T10:06:00.000Z",
 status:"completed",owner:"original-owner",taskIds:[],inputVersion:"original-v7",evidence:[{label:"Original",artifact:"/archive/original.json",observedAt:"2026-12-31T09:00:00.000Z"}],
 failureReason:null,nextAction:"Preserve original observations.",checkedItems:70,completedItems:70,costMicros:0,coverage:"full",sourceDates:{GA4:"2026-12-23"},
 weeklyGrowthReview:{siteDomain:"flatkey.ai",currentEnd:"2026-12-23",coverage:[{source:"GA4",days:Array.from({length:14},(_,i)=>`2026-12-${10+i}`),observedAt:"2026-12-25T02:00:00.000Z",artifact:"/archive/ga4.json",sha256:"a".repeat(64)}],pages:[{url:"https://flatkey.ai/blog/example",topicId:"original-topic",country:"ALL",language:"en",source:"GA4",metric:"sessions",previous:1,current:2}]},
 version:7,recordedAt:"2026-12-31T06:20:17.499Z",updatedAt:"2026-12-31T10:06:00.000Z"};
const command=(patch={})=>({requestId:"evidence-request",runId:original.id,expectedVersion:7,supplement:{id:"instrumentation-audit",inputVersion:"native-readback",inputSha256:"b".repeat(64),observedAt:"2026-12-31T12:30:00.000Z",summary:"Five applicable checks remain unverified.",checks:[{id:"first-api",status:"not_verified",reason:"Exact target reception and first-occurrence semantics are not established."}],evidence:[{label:"Native audit",artifact:"/archive/current.json",observedAt:"2026-12-31T12:20:00.000Z"}]},...patch});
const clone=x=>structuredClone(x);
const tx={$executeRaw:async()=>{locks++;},$queryRaw:async()=>[{now:new Date("2026-12-31T13:00:00.000Z")}],seoWorkflowRecord:{findUnique:async({where})=>records.get(where.key),update:async({where,data})=>{recordUpdates++;const r={...records.get(where.key),...data};records.set(where.key,r);return r;}},seoWorkflowEvent:{findUnique:async({where})=>events.get(where.requestId),create:async({data})=>{events.set(data.requestId,clone(data));return data;}},seoWorkflowLease:{findUnique:async()=>lease,update:async()=>{leaseWrites++;throw Error("Evidence must never update a lease");},upsert:async()=>{leaseWrites++;throw Error("Evidence must never acquire a lease");}}};
const prismaFile=path.join(root,"src/lib/prisma.ts");require.cache[prismaFile]={id:prismaFile,filename:prismaFile,loaded:true,exports:{prisma:{$transaction:fn=>{const p=queue.then(()=>fn(tx));queue=p.catch(()=>{});return p;}}}};
const {prepareRunEvidenceAppend}=require("../src/lib/workflow-run-evidence.ts");
const {prepareWorkflowMutation}=require("../src/lib/seo-workflow-state.ts");
const {appendWorkflowRunEvidence,saveWorkflowMutation}=require("../src/lib/services/seo-workflow.ts");
const {POST}=require("../src/app/api/seo/workflow/run-evidence/route.ts");
const at=new Date("2026-12-31T13:00:00.000Z");
const env=Object.fromEntries(["NODE_ENV","DATABASE_URL","SEO_PREVIEW_UPSTREAM_TOKEN","SEO_WORKFLOW_PREVIEW_DIR"].map(k=>[k,process.env[k]]));
beforeEach(()=>{session=false;records=new Map([[`run:${original.id}`,{kind:"run",recordId:original.id,status:"completed",version:7,payload:clone(original)}]]);events=new Map();lease={runId:original.id,stage:original.stage,owner:original.owner,scheduledFor:new Date(original.scheduledFor),status:"completed",fencingToken:7,leaseUntil:new Date(original.completedAt)};queue=Promise.resolve();recordUpdates=leaseWrites=locks=0;process.env.NODE_ENV="production";process.env.DATABASE_URL="postgresql://test.invalid/not-used";delete process.env.SEO_PREVIEW_UPSTREAM_TOKEN;delete process.env.SEO_WORKFLOW_PREVIEW_DIR;});
afterEach(()=>{for(const[k,v]of Object.entries(env))if(v===undefined)delete process.env[k];else process.env[k]=v;});
test("supplements preserve every execution field and derive unverified status on the server",()=>{
 const before=clone(original),r=prepareRunEvidenceAppend(command(),before,at).record;
 for(const[k,v]of Object.entries(original))if(!["version","updatedAt","evidence"].includes(k))assert.deepEqual(r[k],v,k);
 assert.deepEqual(before,original);assert.equal(r.version,8);assert.equal(r.updatedAt,at.toISOString());assert.deepEqual(r.evidence.slice(0,1),original.evidence);
 assert.equal(r.evidenceSupplements[0].status,"not_verified");assert.equal(r.evidenceSupplements[0].recordedAt,at.toISOString());assert.equal(r.evidenceSupplements[0].baseVersion,7);
});
test("input cannot forge execution fields, server stamps, acceptance or not-applicable status",()=>{
 for(const mutate of [c=>c.status="running",c=>c.claim={runId:original.id},c=>c.supplement.recordedAt=at.toISOString(),c=>c.supplement.status="verified",c=>c.supplement.checks[0].status="not_applicable",c=>c.supplement.checks.push(clone(c.supplement.checks[0]))]){
  const c=command();mutate(c);assert.throws(()=>prepareRunEvidenceAppend(c,original,at));
 }
});
test("missing, running, stale, duplicate and future evidence cannot append",()=>{
 assert.throws(()=>prepareRunEvidenceAppend(command(),undefined,at),{code:"run_not_found"});
 assert.throws(()=>prepareRunEvidenceAppend(command(),{...original,stage:"OTHER"},at),{code:"run_evidence_scope"});
 assert.throws(()=>prepareRunEvidenceAppend(command(),{...original,status:"running"},at),{code:"run_not_completed"});
 assert.throws(()=>prepareRunEvidenceAppend(command({expectedVersion:6}),original,at),{code:"version_conflict"});
 const saved=prepareRunEvidenceAppend(command(),original,at).record;
 assert.throws(()=>prepareRunEvidenceAppend(command({expectedVersion:8}),saved,at),{code:"run_evidence_exists"});
 const future=command();future.supplement.evidence[0].observedAt="2027-01-01T00:00:00.000Z";
 assert.throws(()=>prepareRunEvidenceAppend(future,original,at),{code:"future_evidence"});
});
test("ordinary record_run remains fenced and cannot forge or remove supplements",async()=>{
 const {version,recordedAt,updatedAt,...record}=original;void recordedAt;void updatedAt;
 assert.throws(()=>prepareWorkflowMutation({action:"record_run",requestId:"old-write",expectedVersion:version,record},[{kind:"run",record:original}],"collector",at),{code:"run_completed"});
 const supplemented=prepareRunEvidenceAppend(command(),original,at).record;
 assert.throws(()=>prepareWorkflowMutation({action:"record_run",requestId:"forged-write",expectedVersion:7,record:{...record,evidenceSupplements:supplemented.evidenceSupplements}},[{kind:"run",record:original}],"collector",at),{code:"run_evidence_managed"});
 await assert.rejects(saveWorkflowMutation({action:"record_run",requestId:"without-lease",expectedVersion:7,record},"collector"),{code:"lease_lost"});
 assert.equal(recordUpdates,0);assert.equal(leaseWrites,0);
});
test("service records one immutable event, replays exactly and never alters the lease",async()=>{
 const priorLease=clone(lease);const values=await Promise.all(Array.from({length:3},()=>appendWorkflowRunEvidence(command(),"collector")));
 assert.equal(values.filter(v=>!v.replay).length,1);assert.equal(recordUpdates,1);assert.equal(events.size,1);assert.equal(leaseWrites,0);assert.deepEqual(lease,priorLease);
 assert.equal(locks,4,"one first write takes both locks; retries only read their immutable event");
 assert.equal(values[0].record.version,8);assert.equal(records.get(`run:${original.id}`).status,"completed");
 const conflict=command();conflict.supplement.summary="Different evidence";
 await assert.rejects(appendWorkflowRunEvidence(conflict,"collector"),{code:"idempotency_conflict"});
 await assert.rejects(appendWorkflowRunEvidence(command({requestId:"stale-other"}),"collector"),{code:"version_conflict"});
});
test("another active owner or mismatched settled lease prevents any supplement write",async()=>{
 for(const patch of [{status:"running"},{owner:"other"},{stage:"OTHER"},{scheduledFor:new Date("2026-12-30T06:20:00Z")}]){
  const old=lease;lease={...old,...patch};await assert.rejects(appendWorkflowRunEvidence(command(),"collector"),{code:"run_evidence_lease"});lease=old;
 }
 assert.equal(recordUpdates,0);assert.equal(events.size,0);assert.equal(leaseWrites,0);
});
test("route keeps existing authentication, origin and production-only restrictions",async()=>{
 const url="https://seo.example/api/seo/workflow/run-evidence";
 const post=headers=>POST(new Request(url,{method:"POST",headers,body:JSON.stringify(command())}));
 assert.equal((await post({})).status,401);
 assert.equal((await post({authorization:"Bearer test-run-evidence-secret",origin:"https://evil.example"})).status,403);
 session=true;assert.equal((await post({origin:"https://evil.example"})).status,403);
 const ok=await post({origin:"https://seo.example"});assert.equal(ok.status,200);assert.equal(ok.headers.get("cache-control"),"private, no-store");assert.equal((await ok.json()).record.evidenceSupplements[0].recordedBy,"human");
 await assert.rejects(appendWorkflowRunEvidence(command(),"collector",true),{code:"production_only"});
});
