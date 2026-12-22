const assert = require("node:assert/strict");
const { test } = require("node:test");
const { createHash } = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");
const ts = require("typescript");
const root = path.resolve(__dirname, "..");
const resolve = Module._resolveFilename;
Module._resolveFilename = function (name, parent, ...rest) {
  return resolve.call(this, name.startsWith("@/") ? path.join(root, "src", name.slice(2)) : name, parent, ...rest);
};
const compile = text => ts.transpileModule(text, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
}).outputText;
require.extensions[".ts"] = (mod,file) => mod._compile(compile(fs.readFileSync(file,"utf8")),file);
const { buildGrowthCollectionRequest, collectionHash } = require("../src/lib/growth-collection.ts");
const { serpTaskId, normalizeSerpAtExplicitMarket } = require("../src/lib/dataforseo-serp.ts");
const original = require("../src/lib/serp-first-batch.ts");
const filepath = path.join(root,"src/lib/serp-first-batch.ts");
const productionPin = "29236926b939dabc9da56b9e309c1095ba25ad49a0f0401b193cabeb2f9a539d";
const targets = [];
const queries = Array.from({length:1675},(_,i)=>{
  const keyword = "synthetic +% sample " + i;
  const targetIds = [];
  for (const site of i < 5 ? ["flatkey.ai","rackrate.org"] : ["flatkey.ai"]) {
    const id = site+":"+i;
    targets.push({id,site,keywordId:"keyword-"+i,keyword,publishedUrls:["https://"+site+"/test/"+i]});
    targetIds.push(id);
  }
  return {keyword,key:"US:en:"+keyword,country:"US",language:"en",targetIds,maxCostMicros:6000};
});
const body = { periodKey:"2026-12-15",targets,queries,maxCostMicros:10050000 };
const manifest = { ...body, hash:collectionHash(body) };
const runId = "serp-growth-2026-12-15-"+manifest.hash.slice(0,16);
// Use the same implementation with an in-memory pin for synthetic records.
// The unmodified export is independently tested against these exact records.
// No production queries, provider identities or requests are loaded.
const source = fs.readFileSync(filepath,"utf8");
assert.equal(source.split(productionPin).length,2);
const sandbox = new Module(filepath, module);
sandbox.filename=filepath;
sandbox.paths=module.paths;
sandbox._compile(compile(source.replace(productionPin,manifest.hash)),filepath);
const verify = sandbox.exports.assertFirstBatch;

const lookup = new Map(targets.map(t=>[t.id,t]));
const posted = { status_code:20000,tasks_count:100,tasks_error:0,cost:0.66,tasks:[] };
const tasks = queries.map((q,i)=>{
  const id=serpTaskId(runId,q.key);
  const requestJson={...buildGrowthCollectionRequest(q,id)};
  delete requestJson.resolve_poisoned_results;
  const t={id,runId,queryKey:q.key,region:q.country,keyword:q.keyword,requestJson,
    targetsJson:q.targetIds.map(ref=>{
      const r=lookup.get(ref);
      return {siteDomain:r.site,keywordId:r.keywordId,keyword:r.keyword,targetUrls:r.publishedUrls};
    }),state:"PLANNED",providerTaskId:null,submissionRaw:null,rawResponse:null,
    normalizedJson:null,checkedAt:null,costMicros:null,errorCode:null,submittedAt:null,lastPolledAt:null};
  if(i>=100)return t;
  const providerTaskId="test-provider-"+i;
  posted.tasks.push({id:providerTaskId,status_code:20100,cost:0.0066,data:{tag:id}});
  const get={status_code:20000,tasks_count:1,tasks_error:0,tasks:[{id:providerTaskId,status_code:20000,
    cost:0.0066,data:requestJson,result:[{keyword:q.keyword,type:"organic",location_code:2840,
      language_code:"en",se_domain:"google.com",datetime:"2024-01-02T10:01:00Z",items:[]}]}]};
  const normalizedJson=normalizeSerpAtExplicitMarket(get,{providerTaskId,keyword:q.keyword,
    searchDomain:"google.com",config:{device:"desktop",depth:100,languageCode:"en",locationCode:2840}});
  return {...t,state:"COMPLETE",providerTaskId,costMicros:6600,rawResponse:JSON.stringify(get),
    normalizedJson:JSON.parse(JSON.stringify(normalizedJson)),checkedAt:new Date(normalizedJson.checkedAt),submittedAt:new Date("2024-01-02T10:00:00Z"),
    lastPolledAt:new Date("2024-01-02T10:20:00Z")};
});
const post=JSON.stringify(posted);
for(const t of tasks.slice(0,100))t.submissionRaw=post;
function fixture({planned={},paid={},get,submit}={}) {
  const rows=tasks.slice();
  rows[0]={...rows[0],...paid};
  rows[100]={...rows[100],...planned};
  if(get){
    const g=JSON.parse(rows[0].rawResponse);get(g);rows[0].rawResponse=JSON.stringify(g);
  }
  if(submit){
    const r=JSON.parse(post);submit(r);const raw=JSON.stringify(r);
    for(let i=0;i<100;i++)rows[i]={...rows[i],submissionRaw:raw};
  }
  return rows;
}
const reconcile = options => verify(fixture(options),manifest,runId);

test("the real pin rejects synthetic rows even when the declared hash is forged",()=>{
  assert.throws(()=>original.assertFirstBatch(tasks,{...manifest,hash:productionPin},
    "serp-growth-2026-12-15-"+productionPin.slice(0,16)),/MANIFEST/);
});
test("exact 100+1575 partition, two-site groups, order independence and raw receipt hash",()=>{
  const originalOrder=tasks.map(t=>t.id), reversed=tasks.slice().reverse();
  const summary=verify(reversed,manifest,runId);
  assert.deepEqual(summary.paidIds,originalOrder.slice(0,100));
  assert.deepEqual(summary.plannedIds,originalOrder.slice(100));
  assert.equal(summary.receiptHash,createHash("sha256").update(post).digest("hex"));
  assert.equal(reversed[0].id,originalOrder.at(-1));
});
test("only a recorded GET reduction including full refund is accepted",()=>{
  for(const costMicros of [0,4200]){
    const r=reconcile({paid:{costMicros},get:g=>g.tasks[0].cost=costMicros/1e6});
    assert.equal(r.receiptHash,createHash("sha256").update(post).digest("hex"));
  }
  assert.throws(()=>reconcile({paid:{costMicros:6601},get:g=>g.tasks[0].cost=0.006601}),/SETTLEMENT/);
  assert.throws(()=>reconcile({get:g=>g.tasks[0].cost=0.006}),/SETTLEMENT/);
});
test("a new explicit false is the only permitted change on untouched requests",()=>{
  const patched={...tasks[100].requestJson,resolve_poisoned_results:false};
  assert.equal(reconcile({planned:{requestJson:patched}}).plannedIds.length,1575);
  for(const r of [{...patched,resolve_poisoned_results:true},{...patched,extra:1},
    {...patched,keyword:"different"},{...patched,depth:10},{...patched,priority:2},
    {...patched,se_domain:"google.es"},{...patched,tag:tasks[0].id}]){
    assert.throws(()=>reconcile({planned:{requestJson:r}}),/REQUEST/);
  }
  const missing={...patched};delete missing.calculate_rectangles;
  assert.throws(()=>reconcile({planned:{requestJson:missing}}),/REQUEST/);
  assert.throws(()=>reconcile({paid:{requestJson:{...tasks[0].requestJson,resolve_poisoned_results:false}}}),/REQUEST/);
});
test("rejects mixed, unknown, failed and contaminated planned rows including zero valued cost",()=>{
  for(const key of ["providerTaskId","submissionRaw","rawResponse","normalizedJson","checkedAt","costMicros","errorCode","submittedAt","lastPolledAt"]){
    assert.throws(()=>reconcile({planned:{[key]:key==="costMicros"?0:"stale"}}),/DIRTY_PLANNED/);
  }
  for(const state of ["FAILED","INCOMPLETE","UNKNOWN","RECEIVED","QUEUED","SUBMITTING"])assert.throws(()=>reconcile({paid:{state}}));
  assert.throws(()=>reconcile({paid:{errorCode:"rejected"}}));
  assert.throws(()=>verify(tasks.slice(1),manifest,runId));
  assert.throws(()=>verify([...tasks.slice(1),tasks[1]],manifest,runId));
  assert.throws(()=>verify(tasks,manifest,runId+"x"));
  assert.throws(()=>verify(tasks,{...manifest,queries:queries.slice().reverse()},runId));
});
test("every tag, provider ID, success code, amount, count and receipt is bound",()=>{
  for(const submit of [
    r=>r.tasks[1].id=r.tasks[0].id, r=>r.tasks[1].data.tag=r.tasks[0].data.tag,
    r=>r.tasks[0].id="another-provider", r=>r.tasks[0].data.tag="different-task",
    r=>r.tasks[0].status_code=40000, r=>r.status_code=40000,
    r=>r.tasks_error=1, r=>r.tasks_count=101, r=>r.tasks.pop(),
    r=>r.cost=0.659999, r=>r.tasks[0].cost=0.006599, r=>r.tasks[0].cost=0.0066001,
    r=>r.tasks[0].cost=null, r=>{r.tasks[0].cost=0.006599;r.tasks[1].cost=0.006601;},
  ])assert.throws(()=>reconcile({submit}));
  assert.throws(()=>reconcile({paid:{submissionRaw:post+" "}}),/SPLIT_BATCH/);
  assert.throws(()=>reconcile({paid:{submissionRaw:"{"}}),/JSON/);
});
test("GET evidence, normalized data, dates and target mapping must be exact",()=>{
  for(const get of [r=>r.tasks[0].id="another-id",r=>r.tasks[0].data.tag="another-tag",
    r=>r.tasks[0].status_code=40601,r=>r.tasks[0].result[0].location_code=2724,
    r=>r.tasks[0].result[0].keyword="changed",r=>r.tasks[0].data.keyword="changed"])assert.throws(()=>reconcile({get}));
  for(const paid of [{normalizedJson:null},{checkedAt:null},{lastPolledAt:null},{submittedAt:null},
    {submittedAt:new Date("2024-01-02T09:59:59Z")},{providerTaskId:tasks[1].providerTaskId},
    {targetsJson:tasks[0].targetsJson.slice(0,1)},{id:tasks[1].id},{region:"ES"},{runId:"wrong"},
    {keyword:tasks[0].keyword.toUpperCase()}])assert.throws(()=>reconcile({paid}));
});
