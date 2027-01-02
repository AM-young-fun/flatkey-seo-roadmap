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
 const table={findFirst:async({where})=>calls.findLast(r=>r.kind===where.kind)??null,create:async({data})=>{calls.push(data);}};
 const db={seoReportVersion:table,$transaction:fn=>fn(db),$executeRaw:async()=>1,
   seoWorkflowRecord:{findUnique:async()=>({payload:{items:[{
     sourceUrl:"https://news.example.org/story",stage:"approved",contact:"https://directory.org/submit",
     history:[],expenses:[],flow:{pending:{proof:hash("private")}},
   }]}})}};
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

 const {coldCheck}=require("../src/lib/services/backlink-cold.ts");
 const pin=body=>({...body,digest:hash(body)});
 const row=(publisher,status,site="flatkey.ai")=>({
   site,publisher,key:hash(["cold-directory",site,publisher]),target:"https://"+site+"/",
   entry:"https://"+publisher+"/submit",listing:null,status,reasons:[],next:"verify-form",
   observedAt:"2025-02-02T03:00:00.000Z",sourceHash:hash("site"),evidenceHash:hash(publisher),
   reservation:status==="uncertain"?hash("attempt"):null,historyOnly:false,
   price:{amount:status==="paid-review"?40:0,currency:"USD",duration:null},
 });
 const rows=[row("directory.org","free-ready"),row("directory.org","free-ready","rackrate.org"),
   row("pending.org","uncertain"),row("commercial.org","paid-review"),row("peer.org","uncertain","rackrate.org")];
 const cycle=pin({schema:"cold-library-cycle-v1",day:"2025-02-02",observedAt:rows[0].observedAt,inventory:hash("inventory"),rows});
 const body={...report,asOf:"2025-02-02T12:00:00.000Z",cycle};
 delete body.digest;
 const next=pin(body);
 // Ignore the write response and reconcile by GET only. A browser hold never changes signed evidence.
 await post({report:next,expectedRevision:1,expectedDigest:next.digest});
 const saved=await (await get(collection,headers)).json();
 assert.equal(saved.record.revision,2);
 assert.equal(saved.record.digest,next.digest);
 assert.equal(saved.record.report.cycle.digest,cycle.digest);
 assert.equal(saved.holds,undefined);
 const view=await (await get(browser)).json();
 assert.deepEqual(view.record,saved.record);
 assert.deepEqual(view.holds,{[rows[0].key]:"uncertain"});
 assert.doesNotMatch(JSON.stringify(view),/news\.example\.org|private|flowProof/);
 const check=await coldCheck(db);
 assert.equal(check({sourceUrl:"https://www.pending.org/a"}),"uncertain");
 assert.equal(check({sourceUrl:"https://other.org/a",contact:"http://www.pending.org/submit/?utm_source=test"}),"uncertain");
 assert.equal(check({sourceUrl:"https://commercial.org/a"}),"fee");
 assert.equal(check({sourceUrl:"https://peer.org/a"}),undefined);
 assert.equal(check({sourceUrl:"https://directory.org/a"}),undefined);
 assert.equal(calls.length,2);
});

test("cold-library cycle is pinned to the original report and rejects altered, duplicate and unbound rows",()=>{
 const {coldLibraryCycle,coldLibrarySchema,advanceColdLibrary}=require("../src/lib/cold-library.ts");
 const site="flatkey.ai",publisher="directory.org";
 const row={site,publisher,key:hash(["cold-directory",site,publisher]),target:"https://flatkey.ai/",
   entry:null,listing:null,status:"hold",reasons:["account-required"],next:"resolve-evidence",
   observedAt:"2025-02-01T11:00:00.000Z",sourceHash:hash("source"),evidenceHash:hash("evidence"),
   reservation:null,historyOnly:false,price:null};
 const pin=body=>({...body,digest:hash(body)});
 const cycle=rows=>pin({schema:"cold-library-cycle-v1",day:"2025-02-01",observedAt:row.observedAt,
   inventory:hash("inventory"),rows});
 const {digest:_digest,...body}=data();
 const report=pin({...body,cycle:cycle([row])});
 assert.deepEqual(coldLibrarySchema.parse(report),report);
 assert.equal(coldLibrarySchema.safeParse({...report,cycle:cycle([])}).success,false);
 assert.equal(coldLibraryCycle.safeParse(cycle([row,row])).success,false);
 for(const change of [{target:"https://flatkey.ai/gateway"},{status:"live"},
   {status:"submitted"},{listing:"https://directory.org/item"},{observedAt:body.asOf}])
   assert.equal(coldLibraryCycle.safeParse(cycle([{...row,...change}])).success,false);
 const rejected={...row,status:"rejected",reservation:hash("reservation"),confirmedSubmission:true};
 assert.equal(coldLibraryCycle.safeParse(cycle([rejected])).success,true);
 assert.equal(coldLibraryCycle.safeParse(cycle([{...rejected,reasons:["submission-failed"]}])).success,false);
 assert.equal(coldLibraryCycle.safeParse(cycle([{...row,confirmedSubmission:true}])).success,false);
 const live={...row,status:"live",reservation:hash("reservation"),listing:"https://directory.org/item"};
 const original=pin({...body,cycle:cycle([live])});
 const previous=advanceColdLibrary(null,{report:original,expectedRevision:0,expectedDigest:original.digest});
 const next=pin({...body,asOf:"2025-02-02T12:00:00.000Z",cycle:cycle([row])});
 assert.throws(()=>advanceColdLibrary(previous,{report:next,expectedRevision:1,expectedDigest:next.digest}),/source_conflict/);
 const receipt={...row,status:"submitted",reservation:hash("sent")};
 const submitted=pin({...body,cycle:cycle([receipt])});
 const retained=advanceColdLibrary(null,{report:submitted,expectedRevision:0,expectedDigest:submitted.digest});
 for(const change of [{status:"uncertain"},{status:"confirmation-pending",reservation:hash("different")}]){
   const altered=pin({...body,asOf:"2025-02-02T12:00:00.000Z",cycle:cycle([{...receipt,...change}])});
   assert.throws(()=>advanceColdLibrary(retained,{report:altered,expectedRevision:1,expectedDigest:altered.digest}),/source_conflict/);
 }
});
