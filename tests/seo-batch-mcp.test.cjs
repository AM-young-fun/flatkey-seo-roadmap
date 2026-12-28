"use strict";
require("./register-ui-modules.cjs");
const test=require("node:test"), assert=require("node:assert/strict");
const {advanceBatch,batchSchema}=require("../src/lib/seo-batch.ts");
const {seoToday,shiftDay}=require("../src/lib/seo-date-range.ts");
const now=new Date(),day=seoToday(now),hash="a".repeat(64);
const report={day,cutoff:shiftDay(day,-2),capturedAt:now.toISOString(),source:"browser-research-v1",status:"partial",releaseAllowed:false,
 snapshot:hash,platformCheck:hash,pages:3,queries:3,owned:1,unconfirmed:1,archived:1,unlisted:0,checks:3,missingPeriods:1,
 missingSiteDays:1,missingReports:1,daily:[{site:"flatkey.ai",source:hash,impressions:0,clicks:0,position:null}],
 focus:[{path:"/blog/test",clicks:1,impressions:900,position:6,owner:"existing"}]};
const save={report,expectedRevision:0};
test("partial daily research cannot grant delivery, quota or finalized status",()=>{
 for(const patch of [{releaseAllowed:true},{delivered:15},{pages:99},{status:"complete"},{cutoff:day},{missingPeriods:4},
  {focus:[{...report.focus[0],path:"//other.ai"}]},{focus:[...report.focus,...report.focus]},
  {daily:[{...report.daily[0],position:1}]},{daily:[{...report.daily[0],site:"third-party.net"}]}]){
  assert.equal(batchSchema.safeParse({...report,...patch}).success,false);
 }
});
test("queries are distinct observations and cannot be reassigned or silently changed",()=>{
 const q={query:"gpu comparison",impressions:700,clicks:0,position:8.5};
 const a=advanceBatch(null,{...save,report:{...report,terms:[q]}},now);
 for (const terms of [[q,q],[{...q,query:"a@b.test"}],[{...q,path:"/blog/test"}],[{...q,impressions:0}]]) {
  assert.equal(batchSchema.safeParse({...report,terms}).success,false);
 }
 for (const patch of [{terms:[]},{checks:7},{queries:6}])
  assert.throws(()=>advanceBatch(a,{expectedRevision:1,report:{...a.report,...patch}},now),/source_conflict/);
});
test("latest readback is idempotent and refuses stale, missing or conflicting evidence",()=>{
 const a=advanceBatch(null,save,now);
 assert.equal(advanceBatch(a,save,now),a);
 const next={...report,queries:4,snapshot:"b".repeat(64)};
 assert.throws(()=>advanceBatch(a,{...save,report:next},now),/revision_conflict/);
 assert.throws(()=>advanceBatch(a,{expectedRevision:1,report:{...report,daily:[]}},now),/source_conflict/);
 assert.throws(()=>advanceBatch(a,save,new Date(+now+86400000)),/invalid_date/);
 assert.equal(advanceBatch(a,{expectedRevision:1,report:next},now).revision,2);
});
test("HTTP MCP checks the collector and ignores notifications; readback uses stored data",async()=>{
 const Module=require("node:module"),orig=Module._load;
 const rows=[];
 const db={seoReportVersion:{findFirst:async()=>rows.at(-1)||null,createMany:async({data})=>rows.push(...data)}};
 const prev={...process.env};
 try{
  Module._load=function(name,...args){
   if(name==="server-only")return {};
   if(name==="../prisma")return {prisma:db};
   if(name==="@/lib/services/import-tokens")return {authenticateImportToken:async r=>r.headers.get("authorization")==="Bearer fixture"};
   if(name==="@/lib/seo-workflow-http")return {readWorkflowBody:r=>r.json(),workflowHeaders:{"cache-control":"private, no-store"},workflowErrorResponse:e=>{throw e}};
   return orig.call(this,name,...args);
  };
  const {POST}=require("../src/app/api/seo/mcp/route.ts");
  const call=(method,params={},headers={},id=1)=>POST(new Request("https://example.test/api/seo/mcp",{method:"POST",
    headers:{"content-type":"application/json",authorization:"Bearer fixture",...headers},body:JSON.stringify({jsonrpc:"2.0",...(id?{id}:{}),method,params})}));
  const args={name:"seo_batch_record",arguments:save};
  assert.equal((await call("initialize",{}, {authorization:"Bearer invalid"})).status,403);
  assert.equal((await call("initialize",{}, {origin:"https://example.com"})).status,403);
  assert.equal((await call("tools/call",args,{},null)).status,202);
  assert.deepEqual((await (await call("tools/list")).json()).result.tools.map(t=>t.name),
    ["seo_model_regression_read","seo_model_regression_record","seo_cold_site_attribution_read","seo_cold_site_attribution_record","seo_cold_site_evaluation_read","seo_cold_site_evaluation_record","seo_cold_site_controls_read","seo_cold_site_controls_record","seo_cold_valuation_read","seo_cold_valuation_record","seo_backlink_evidence_read","seo_backlink_evidence_record","seo_batch_read","seo_batch_record","seo_signals_read","seo_signals_record","seo_retrospective_read","seo_retrospective_record"]);
  process.env.VERCEL_ENV="preview";
  assert((await (await call("tools/call",args)).json()).result.isError);
  assert.equal(rows.length,0);
  process.env.VERCEL_ENV="production"; process.env.DATABASE_URL="fixture";
  const data=async params=>(await (await call("tools/call",params)).json()).result.structuredContent;
  const first=await data(args);
  assert(first?.revision===1);
  assert.deepEqual(await data(args),first);
  const r=await data({name:"seo_batch_read",arguments:{day}});
  assert.equal(r.record.digest,first.digest);assert.equal(rows.length,1);
 }finally{Module._load=orig;process.env=prev}
});
