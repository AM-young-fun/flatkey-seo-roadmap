const {test}=require("node:test"),assert=require("node:assert/strict");
require("./register-ui-modules.cjs");
const {createHash}=require("node:crypto");
const hash=x=>createHash("sha256").update(JSON.stringify(x)).digest("hex");
const data=()=>{
 const r={schema:"cold-library-v1",asOf:"2025-02-01T12:00:00.000Z",
  sourceHashes:Object.fromEntries(["ledger","supplement","invoice","history","preview","readback"].map(s=>[s,hash(s)])),
  sites:["flatkey.ai","rackrate.org","modelfit.cc","rougecue.org","jev-llm.com","mochichatbot.com"].map((site,i)=>({
   site,policy:i?"free-first-value-review":"paid-review",
   counts:{directories:null,eligible:null,submitted:null,existing:null,verified:null,submittedLive:null,newLive:null,failed:null,ready:null,pending:null,excluded:null},
   verifiedRate:null,submissionRate:null,submittedLiveRate:null,holds:["missing-inventory","vendor-report-pending"],rows:[]})),
  submitDirs:{plan:"Pro",paidUsd:249,promised:105,paidDirectories:20,freeDirectories:85,verified:null,report:null,deduplicated:false,deliveryRate:null},
  submissionAllowed:false,sendAllowed:false,write:false,paymentAllowed:false,releaseAllowed:false,linkAllowed:false,badgeAllowed:false};
 return {...r,digest:hash(r)};
};
test("collector writes append-only under one lock and browser route is human read-only",async t=>{
 const Module=require("node:module"),load=Module._load,old={...process.env};
 t.after(()=>{process.env=old;});
 delete process.env.VERCEL_ENV;process.env.NODE_ENV="production";
 const calls=[];
 const table={findFirst:async()=>calls.at(-1)??null,create:async({data})=>{calls.push(data);}};
 const db={seoReportVersion:table,$transaction:fn=>fn(db),$executeRaw:async()=>1};
 t.mock.method(Module,"_load",function(id,...rest){
   if(id==="server-only")return {};
   if(id==="../prisma"||id==="@/lib/prisma")return {prisma:db};
   return load.call(this,id,...rest);
 });
 const auth=require("../src/lib/seo-workflow-http.ts");
 t.mock.method(auth,"authorizeWorkflow",async r=>({actor:r.headers.has("authorization")?"collector":"human",localPreview:r.headers.has("preview")}));
 const browser=require("../src/app/api/seo/cold-library/route.ts");
 const collection=require("../src/app/api/seo/cold-library/collection/route.ts");
 const headers={authorization:"Bearer unused"};
 const post=(v,h=headers)=>collection.POST(new Request("https://seo.example.org/",{headers:h,method:"POST",body:JSON.stringify(v)}));
 const get=(route,h={})=>route.GET(new Request("https://seo.example.org/",{headers:h}));
 assert.equal(browser.POST,undefined);
 assert.equal((await (await get(browser)).json()).record,null);
 assert.equal((await get(browser,headers)).status,403);
 const report=data(),input={report,expectedRevision:0,expectedDigest:report.digest};
 for(const h of [{},{...headers,origin:"https://example.org"},{...headers,preview:"1"}])assert.equal((await post(input,h)).status,403);
 assert.equal((await post({...input,expectedRevision:1})).status,409);
 assert.equal((await post({...input,report:{...report,write:true}})).status,400);
 assert.equal(calls.length,0);
 for(let i=0;i<2;i++)assert.equal((await post(input)).status,200);
 assert.equal(calls.length,1);
 assert.deepEqual((await (await get(browser)).json()).record,(await (await get(collection,headers)).json()).record);
 assert.equal((await (await get(browser,{preview:"1"})).json()).record,null);
});
