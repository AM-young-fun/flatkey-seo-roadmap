require("./register-ui-modules.cjs");
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const Module = require("node:module");
const hash = text => createHash("sha256").update(text).digest("hex");
const now = new Date("2026-12-28T03:30:00Z");
const date = "2026-12-26";
const published = "https://publisher.example/article";
const target = "https://flatkey.ai/blog/pricing";
const proof = hash("offer");
const item = {id:"one",sourceUrl:published,targetUrl:target,keyword:"pricing",market:"US",category:"token",
  contact:"private@example.org",channel:"editorial",stage:"replied",expenses:[],
  history:[{at:"2026-12-20T00:00:00Z",label:"已回复",receipt:{kind:"human",proof,quote:"USD 80",
    excerpt:"USD 80",receivedAt:"2026-12-20T00:00:00Z"}}]};
const book = {items:[item]};
const rows = new Map(), journals = new Map();
const db = {
  seoWorkflowRecord:{findUnique:async()=>({version:42,kind:"backlink_book",siteDomain:"flatkey.ai",payload:book})},
  seoAnalyticsDay:{
    findUnique:async({where:{kind_date:k}})=>rows.get(k.kind+k.date),
    create:async({data})=>{const key=data.kind+data.date;assert(!rows.has(key));rows.set(key,structuredClone(data));},
  },
  seoReportVersion:{
    findFirst:async()=>null,
    findMany:async({where})=>where.id.in.map(id=>journals.get(id)).filter(Boolean),
    findUnique:async({where:{id}})=>journals.get(id),
    create:async({data})=>{assert(!journals.has(data.id));journals.set(data.id,structuredClone(data));},
  },
  $transaction:async fn=>{
    const tx={...db,seoReportVersion:{...db.seoReportVersion,findFirst:async()=>null}};
    return fn(tx);
  },
};
const original=Module._load;
Module._load=function(name,...args){
  if(name==="server-only")return {};
  if(name==="../prisma"||name==="@/lib/prisma")return {prisma:{
    ...db,seoReportVersion:{...db.seoReportVersion,findFirst:async()=>assert.fail("Use the transaction for the cold valuation read")},
  }};
  if(name==="@/lib/services/import-tokens")return {authenticateImportToken:async r=>r.headers.get("authorization")==="Bearer fixture"};
  if(name==="@/lib/seo-workflow-http")return {readWorkflowBody:r=>r.json(),workflowHeaders:{},workflowErrorResponse:e=>{throw e}};
  return original.call(this,name,...args);
};
const {saveBacklinkEvidence,readBacklinkEvidence,verifiedBacklinkRows}=require("../src/lib/services/backlink-evidence.ts");
const {backlinkSessionKind,backlinkSiteKind,backlinkPerformance}=require("../src/lib/backlink-performance.ts");
const {POST}=require("../src/app/api/seo/mcp/route.ts");
Module._load=original;
const native={property:"541304395",timezone:"America/Los_Angeles",date};
const session={kind:backlinkSessionKind,date,ledgerRevision:42,inputSha256:hash("source"),controlSha256:hash("channel"),
  payload:{...native,kind:backlinkSessionKind,source:"browser-export",scope:"all-flatkey-sessions",currency:"USD",
    site:"flatkey.ai",observedAt:"2026-12-28T03:15:00Z",sourceSha256:hash("anonymous-export"),
    complete:true,sameSession:true,totalSessions:1,rows:[{proof:hash("session"),channel:"Unassigned",source:null,
      medium:null,campaign:null,landing:null,target:null,placement:null,registrations:null,purchases:null,revenueMicros:null}]}};
const summary={kind:"flatkey-traffic-summary-v1",date,payload:{...native,kind:"flatkey-traffic-summary-v1",
  site:{organicSessions:null,totalRegistrations:null,organicRegistrations:null,totalSessions:{value:1,observedAt:"2026-12-28T03:15:00Z",sourceSha256:hash("scalar")}},
  modules:Object.fromEntries(["home","blog","models","gpu","prompts"].map(k=>[k,{totalSessions:null,organicSessions:null}]))}};
const review={kind:backlinkSiteKind,date:"2026-12-27",ledgerRevision:42,inputSha256:hash("review set"),
  payload:[{publisher:"publisher.example",sourceUrl:published,target,quoteProof:proof,
    observedAt:"2026-12-28T03:15:00Z",sourceSha256:hash("assessment"),captureHash:hash("public page"),
    evidenceUrl:published,fitReason:"API pricing guide for developers",authority:null,authorityMetric:null,
    quality:"pass",audience:"match",market:"match",agreement:null}]};
const preview = report=>saveBacklinkEvidence({report,expectedRevision:0},now);
const commit = (report,expectedDigest)=>saveBacklinkEvidence({report,expectedDigest,commit:true,expectedRevision:0},now);
test("session evidence needs the separate scalar and a closed LA date",async()=>{
  await assert.rejects(preview(session));
  rows.set(summary.kind+date,summary);
  await assert.rejects(preview({...session,payload:{...session.payload,observedAt:date+"T12:00:00Z"}}),/invalid_date/);
  await assert.rejects(preview({...session,payload:{...session.payload,sameSession:false}}));
  await assert.rejects(preview({...session,ledgerRevision:41}),/revision_conflict/);
  const result=await preview(session);
  assert.equal(result.status,"preview");
  assert.equal(rows.size,1);
  await assert.rejects(commit(session,hash("wrong")),/source_conflict/);
  const saved=await commit(session,result.digest);
  assert.equal(saved.write,true);
  assert.equal((await commit(session,result.digest)).write,false);
  assert.equal((await readBacklinkEvidence({kind:session.kind,date})).record.digest,result.digest);
  assert.doesNotMatch(JSON.stringify(saved),new RegExp(hash("session")));
  await assert.rejects(preview({...session,inputSha256:hash("different")}),/revision_conflict/);
  const row=rows.get(session.kind+date);
  assert.equal((await verifiedBacklinkRows([row])).length,1);
  row.payload.totalSessions=2;
  assert.deepEqual(await verifiedBacklinkRows([row]),[]);
  await assert.rejects(readBacklinkEvidence({kind:session.kind,date}));
  rows.delete(session.kind+date);
});
test("an original quote without a placement has a fit decision and a cost hurdle, never invented returns",async()=>{
  await assert.rejects(preview({...review,payload:[{...review.payload[0],targetMarket:"ES"}]}),/source_conflict/);
  const changed={...review,payload:[{...review.payload[0],quoteProof:hash("other")}]};
  await assert.rejects(preview(changed),/source_conflict/);
  await assert.rejects(preview({...review,payload:[...review.payload,...review.payload]}),/source_conflict/);
  const a=await preview(review);
  await commit(review,a.digest);
  const panel=backlinkPerformance(book,now,await verifiedBacklinkRows([...rows.values()]));
  assert.equal(panel.publishers[0].auditState,"assessed");
  const q=panel.quotes[0];
  assert.equal(q.checks.audience,"match");
  assert.equal(q.fitReason,review.payload[0].fitReason);
  assert.deepEqual(q.breakEven,{currency:"USD",amountCents:8000,taxIncluded:false});
  assert.equal(q.potential,null);
  assert.equal(q.ratio,null);
  assert.equal(q.decision,"hold");
  const mismatch=backlinkPerformance(book,now,[{...review,complete:true,payload:[{...review.payload[0],audience:"mismatch"}]}]).quotes[0];
  assert.equal(mismatch.decision,"decline");
});
test("the HTTP MCP exposes receipts only to the collector and rejects a foreign origin",async()=>{
  const body=JSON.stringify({jsonrpc:"2.0",id:1,method:"tools/call",params:{name:"seo_backlink_evidence_read",
    arguments:{date:review.date,kind:review.kind}}});
  const get=headers=>POST(new Request("https://workspace.invalid/api/seo/mcp",{method:"POST",headers:{"content-type":"application/json",...headers},body}));
  assert.equal((await get({})).status,403);
  assert.equal((await get({authorization:"Bearer fixture",origin:"https://workspace.invalid"})).status,403);
  const answer=await (await get({authorization:"Bearer fixture"})).json();
  assert.equal(answer.result.structuredContent.record.kind,review.kind);
  assert.doesNotMatch(JSON.stringify(answer),/private@|API pricing guide|publisher.example/);
});
