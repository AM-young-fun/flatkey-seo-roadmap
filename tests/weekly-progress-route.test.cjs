const {test}=require("node:test");
const assert=require("node:assert/strict");
require("./register-ui-modules.cjs");
const start="2026-12-18",end="2026-12-24";
test("weekly progress uses the existing authenticated collector and emits no draft content or workflow mutation",async t=>{
 const original={...process.env};
 t.after(()=>{process.env=original});
 process.env.NODE_ENV="production";
 process.env.VERCEL_ENV="production";
 process.env.DATABASE_URL="postgresql://unused";
 const Module=require("node:module");
 const originalLoad=Module._load;
 t.mock.method(Module,"_load",function(name,...args){
   if(name==="server-only")return {};
   return originalLoad.call(this,name,...args);
 });
 const tokens=require("../src/lib/services/import-tokens.ts");
 const workflow=require("../src/lib/services/seo-workflow.ts");
 const panels=require("../src/lib/services/platform-panels.ts");
 const entry={start,end,agendaVersion:4,planIds:["one"],policy:"flatkey-editorial-v2",releaseAllowed:false,slots:[],items:[]};
 let calls=0;
 t.mock.method(tokens,"authenticateImportToken",async req=>req.headers.get("authorization")==="Bearer test");
 t.mock.method(workflow,"loadWorkflowSnapshot",async(options,preview)=>{
  assert.deepEqual(options,{allHistory:true});assert.equal(preview,false);
  calls++;return {flatkeyWeeks:[entry],tasks:[],publications:[],historicalImports:[]};
 });
 t.mock.method(panels,"loadPanel",async (kind,preview)=>{
  assert.equal(kind,"knowledge");assert.equal(preview,false);return null;
 });
 const {GET}=require("../src/app/api/seo/workflow/editorial/route.ts");
 const auth={authorization:"Bearer test"};
 const request=(q,headers=auth)=>GET(new Request("https://seo.example/api/seo/workflow/editorial?progressWeek="+q,{headers}));
 for (const headers of [{},{authorization:"Bearer wrong"},{...auth,origin:"https://bad.test"}])assert.equal((await request(start,headers)).status,403);
 for (const q of [end,"2026-02-30",start+"&progressWeek="+start,start+"&channel=other"])assert.equal((await request(q)).status,400);
 process.env.VERCEL_ENV="preview";assert.equal((await request(start)).status,403);
 process.env.VERCEL_ENV="production";
 assert.equal(calls,0);
 const res=await request(start);assert.equal(res.status,200);
 const result=await res.json();
 assert.equal(result.start,start);assert.equal(result.end,end);assert.equal(result.agendaVersion,4);
 assert.equal(result.write,false);assert.equal(result.claimAllowed,false);assert.equal(result.releaseAllowed,false);
 assert.deepEqual(result.rows,[]);assert.equal(result.agendas,undefined);
 assert.match(res.headers.get("cache-control"),/no-store/);
 entry.agendaVersion=0;assert.equal((await request(start)).status,409);
});
