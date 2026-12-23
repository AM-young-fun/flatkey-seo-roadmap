const {test}=require("node:test");
const assert=require("node:assert/strict");
require("./register-ui-modules.cjs");
const {blogReadbackSchema,pendingBlogReadbacks}=require("../src/lib/blog-readback.ts");
const {parsePlatformPanel}=require("../src/lib/platform-snapshot.ts");
const {searchRows}=require("../src/lib/weekly-board.ts");
const w={start:"2026-12-18",end:"2026-12-24"};
const v="2026-12-23T18:58:09.100715+08:00";
const row={orderId:"ed-"+"b".repeat(24),sourceHash:"1".repeat(64),contentHash:"2".repeat(64),
  locale:"pt-BR",query:"preço por token",url:"https://flatkey.ai/pt/blog/example",kind:"refresh",planned:"2026-12-21",
  firstPublished:"2026-09-12T03:00:00Z",version:v,score:95,desktop:true,mobile:true,http:200,selfCanonical:true,
  sitemap:true,published:true};
const report={source:"cms-public-readback-v1",checkedAt:"2026-12-23T12:50:00Z",receipt:"a".repeat(64),releaseAllowed:false,rows:[row]};
const slot={kind:"refresh",date:row.planned,language:"pt-BR",country:"BR",
  order:{id:row.orderId,sourceHash:row.sourceHash,keyword:row.query,queryLanguage:"pt",pageUrl:row.url,country:"BR"}};
const snapshot={flatkeyWeeks:[{...w,items:[],slots:[slot]}],publications:[],historicalImports:[],tasks:[],optimizations:[],plans:[],approvals:[],issues:[]};
const withTask={...snapshot,flatkeyWeeks:[{...w,slots:[{...slot,taskId:"task",order:{...slot.order,taskId:"task"}}]}]};
const publication={kind:"optimization",taskId:"task",pageUrl:row.url,country:"BR",language:"pt",contentVersion:"sha256:"+row.contentHash,
  siteDomain:"flatkey.ai",publishedAt:v,status:"verified"};
const check=(data,base=report)=>pendingBlogReadbacks(base,data,w);
const altered=(p)=>({...report,rows:[{...row,...p}]});
test("only the human-facing knowledge panel accepts strict public observations",()=>{
 const panel={kind:"knowledge",status:"partial",sourceDay:w.end,releaseAllowed:false,checkedAt:report.checkedAt,blogReadback:report};
 const parse=x=>parsePlatformPanel(x,x.kind,Date.parse(report.checkedAt));
 assert.ok(parse(panel));
 for(const patch of [{releaseAllowed:true},{checkedAt:"2026-12-22T10:00:00Z"},{kind:"competitors"},
   {blogReadback:{...report,releaseAllowed:true}},{blogReadback:{...report,rows:[row,row]}}])
   assert.equal(parse({...panel,...patch}),null);
 for(const p of [{url:"https://flatkey.ai.evil.com/pt/blog/example"},{url:row.url+"?token=123"},{locale:"en-US"},{locale:"ja-JP"},
  {kind:"tool"},{query:"Bearer topsecret"},{query:"user@example.test"},{query:" "},{orderId:"bad"},{score:89},{score:101},
  {http:301},{sitemap:false},{selfCanonical:false},{published:false},{desktop:false},{mobile:false},{contentHash:row.sourceHash},
  {version:"2026-12-25T00:00:00Z"},{version:"bad"},{firstPublished:v},{rawBody:"private"},{unknown:"other"}]){
   assert.equal(parse({...panel,blogReadback:altered(p)}),null,JSON.stringify(p));
 }
});
test("new post is grouped by Beijing publication day even when the CMS update precedes it by milliseconds",()=>{
 const r=altered({kind:"new",firstPublished:"2026-12-23T18:58:09.108352+08:00"});
 assert.ok(blogReadbackSchema.safeParse(r).success);
 assert.equal(check(snapshot,r).rows[0].date,"2026-12-23");
 assert.equal(pendingBlogReadbacks(r,snapshot,{start:"2026-12-25",end:"2026-12-31"}),undefined);
 const next=altered({version:"2026-12-17T16:00:00.012Z",planned:"2026-12-18"});
 assert.equal(check(snapshot,next).rows[0].date,"2026-12-18");
});
test("an observation cannot change production totals or supply an order binding",()=>{
 const before=JSON.stringify(snapshot);
 const outcome=check(snapshot);
 assert.equal(outcome.rows[0].state,"binding");
 assert.equal(outcome.rows[0].query,row.query);
 assert.equal(JSON.stringify(snapshot),before);
 assert.equal(check(withTask).rows[0].state,"receipt");
 assert.equal(check(withTask,altered({sourceHash:"3".repeat(64)})).rows[0].state,"recheck");
 assert.equal(check(withTask,altered({query:"Preço por token"})).rows[0].state,"recheck");
 assert.equal(check({...withTask,flatkeyWeeks:[...withTask.flatkeyWeeks,...withTask.flatkeyWeeks]}).rows[0].state,"recheck");
 assert.equal(pendingBlogReadbacks(undefined,withTask,w),undefined);
 assert.equal(JSON.stringify(outcome).includes(row.contentHash),false);
 assert.equal(JSON.stringify(outcome).includes(row.sourceHash),false);
 assert.deepEqual(searchRows({...snapshot,blogReadback:report},w).published,{blogs:0,landings:0,refresh:0,languages:0});
});
test("only an exact observed version, original task and same-market receipt close reconciliation",()=>{
 const match=p=>check({...withTask,publications:[{...publication,...p}]});
 assert.equal(match({}),undefined);
 for(const change of [{taskId:"other"},{siteDomain:"example.test"},{language:"es"},{country:"US"},{pageUrl:row.url+"-other"},
   {contentVersion:"old"},{publishedAt:"2026-11-11T01:00:00Z"},{status:"failed"},{kind:"source_blog"}])
   assert.equal(match(change).rows[0].state,"receipt");
 const archive=verificationState=>check({...withTask,historicalImports:[{siteDomain:"flatkey.ai",
   publications:[{...publication,sourceTaskId:"task",verificationState}]}]});
 assert.equal(archive("live_verified"),undefined);
 assert.equal(archive("published_unverified").rows[0].state,"receipt");
});
