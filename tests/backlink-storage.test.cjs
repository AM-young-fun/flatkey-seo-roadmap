const { test, beforeEach, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const Module = require("node:module");
const ts = require("typescript");

let loggedIn, directory, row, taskFailure, cold, review, locking;
const table = {
  async findUnique({ where }) {
    assert.equal(where.key, "backlink_book:flatkey.ai");
    return structuredClone(row);
  },
  async createMany({ data, skipDuplicates }) {
    assert.ok(skipDuplicates);
    assert.equal(data.kind, "backlink_book");
    if (row) return { count: 0 };
    row = structuredClone(data);
    return { count: 1 };
  },
  async updateMany({ where, data }) {
    assert.equal(where.key, row.key);
    if (where.version !== row.version) return { count: 0 };
    Object.assign(row, structuredClone(data));
    return { count: 1 };
  },
  async findMany({ where }) {
    assert.equal(where.kind, "task");
    assert.equal(where.siteDomain, "flatkey.ai");
    if (taskFailure) throw new Error("unavailable");
    return where.recordId.in.map((recordId, i) => ({
      recordId, status: "planned", payload: { title: "原任务", deletedAt: i ? "2026-12-16" : null, internal: "private" },
    }));
  },
};

const db = {
  seoWorkflowRecord: table, seoAnalyticsDay: { async findMany() { return []; } },
  seoReportVersion: { async findFirst({where}) {
    if (where.kind === "SEO_COLD_LIBRARY_V1") return cold;
    if (where.kind === "SEO_COLD_SITE_REVIEW_V1") return review;
    return null;
  } },
  async $queryRaw() { return []; },
  async $transaction(fn) { return fn(db); },
  async $executeRaw(sql) {
    assert.match(sql[0], /pg_advisory_xact_lock.*seo-cold-library-v1/);
    locking?.();
  },
};
let available=true;
const fresh=()=>({status:200,canonical:true,indexable:true,language:true,checkedAt:new Date().toISOString()});
const originalLoad = Module._load;
Module._load = function (name, ...args) {
  if (name === "server-only") return {};
  if (name.endsWith("/backlink-destination.cjs")) return {...originalLoad.call(this,name,...args),checkDestination:async()=>({ok:available})};
  if (name === "next/headers") return { cookies: async () => ({ get: () => undefined }) };
  if (name === "./auth") return { isAuthEnabled: () => true, isValidAuthToken: async () => loggedIn };
  if (name === "@/lib/prisma" || name === "../prisma") return { prisma: db };
  if (name.startsWith("@/")) return originalLoad.call(this, path.resolve(__dirname, "../src", name.slice(2)) + ".ts", ...args);
  return originalLoad.call(this, name, ...args);
};
require.extensions[".ts"] = (m, file) => m._compile(ts.transpileModule(fs.readFileSync(file, "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
}).outputText, file);
const { GET, POST } = require("../src/app/api/seo/backlinks/route.ts");
const collection = require("../src/app/api/seo/backlinks/collection/route.ts");
const {flowSnapshot,recordFlow}=require("../src/lib/backlink-events.ts");
const {changeBacklinkBook}=require("../src/lib/backlinks.ts");
const {coldCheck, coldQueueHolds}=require("../src/lib/services/backlink-cold.ts");
const {workflowHash}=require("../src/lib/seo-workflow-state.ts");
Module._load = originalLoad;

const keys = ["NODE_ENV", "SEO_PREVIEW_UPSTREAM_TOKEN", "SEO_BACKLINKS_PREVIEW_DIR", "DATABASE_URL", "VERCEL_ENV", "RANKING_IMPORT_SECRET"];
const saved = Object.fromEntries(keys.map(key => [key, process.env[key]]));
beforeEach(async () => {
  available=true;
  cold = review = locking = undefined;
  loggedIn = taskFailure = false;
  row = null;
  directory = await fs.promises.mkdtemp(path.join(os.tmpdir(), "seo-backlinks-"));
  process.env.NODE_ENV = "development";
  process.env.SEO_BACKLINKS_PREVIEW_DIR = directory;
  process.env.SEO_PREVIEW_UPSTREAM_TOKEN = "test-preview";
  delete process.env.DATABASE_URL;
  delete process.env.VERCEL_ENV;
});
afterEach(async () => {
  for (const [key, value] of Object.entries(saved)) {
    if (value === undefined) delete process.env[key]; else process.env[key] = value;
  }
  await fs.promises.rm(directory, { recursive: true, force: true });
});

const local = "http://localhost:3104";
const site = "https://workspace.invalid";

test("audit separates historic publication, refusal, current reply evidence, and pending visits",async t=>{
  const {read,items}=auditLedger(t);
  const free={...items[0],stage:"contacted",channel:"free",nextDate:"2026-12-23",watch:{submittedAt:"2026-12-22",checks:[]}};
  items.push({...free,id:"fresh"},{...free,id:"bounce",history:[{label:"跟进",note:"private",outcome:"bounced"}]},
    {...free,id:"rejected",stage:"closed",watch:{...free.watch,checks:[{result:"rejected",date:"2026-12-23",note:"private"}]}},
    {...free,id:"unconfirmed",history:[{label:"发送结果未知",note:"private"}]});
  items[2].history[0].at="2026-12-28T00:00:00Z";
  const a=await (await read()).json();
  assert.equal(a.rows.filter(r=>r.due).length,1);
  assert.deepEqual(a.rows.filter(r=>r.stop).map(r=>r.reason).sort(),["bounced","closed","contact-hold","rejected"]);
  assert.equal(a.rows.find(r=>r.reply==="human").receipt,false);
  assert.equal(a.rows.find(r=>r.reply==="human").price,"unknown");
  assert.equal(a.rows.find(r=>r.stage==="live").due,false);
});

test("collector records one redacted failure with CAS and cannot approve, spend, reset or send",async t=>{
  const {headers}=auditLedger(t);
  const url=site+"/api/seo/backlinks/collection?view=flow";
  const get=async()=>await(await collection.GET(new Request(url,{headers}))).json();
  const post=body=>collection.POST(new Request(url,{method:"POST",headers,body:JSON.stringify(body)}));
  const before=await get();
  assert.deepEqual(before.counts,{all:3,contact:0,waiting:1,quote:1,returned:0,live:0});
  assert.doesNotMatch(JSON.stringify(before),/private|publisher.org|872199|987651|email|[€$]73/);
  const {key,family,binding}=before.rows.find(r=>r.bucket==="quote");
  const event={key,family,binding,action:"failure",code:"optOut",proof:"e".repeat(64),observedAt:new Date().toISOString()};
  const request={version:before.version,digest:before.digest,event};
  for(const action of ["reviewPrice","approve","decide","pay","send","advance","clear","import"])
    assert.ok((await post({...request,event:{...event,action}})).status>=400);
  assert.equal((await post({...request,digest:"f".repeat(64)})).status,409);
  assert.equal((await post({...request,event:{...event,binding:"f".repeat(64)}})).status,409);
  assert.deepEqual(await get(),before);
  assert.equal((await post(request)).status,200);
  const after=await get();
  assert.equal(after.version,before.version+1);assert.equal(after.counts.returned,1);
  assert.equal(after.rows.find(r=>r.key===key).failure,"optOut");
  assert.equal((await post(request)).status,409);
  assert.equal((await post({...request,version:after.version,digest:after.digest})).status,409);
  assert.deepEqual(await get(),after);
  assert.equal(row.payload.items[2].expenses.length,0);
  assert.equal((await collection.GET(new Request(url+"&view=scope",{headers}))).status,400);
  assert.equal((await collection.GET(new Request(url,{headers:{...headers,origin:site}}))).status,403);
});

function flowFixture(t){
  const now=new Date("2026-12-25T03:05:00Z");
  t.mock.timers.enable({apis:["Date"],now:+now});
  const url="https://flatkey.ai/blog/api",sourceUrl="https://news.publisher.org/editorial";
  const check={...fresh(),inSitemap:true};
  const rankedPage="https://rival.org/api";
  const pages=Array.from({length:10},(_,i)=>({position:i+1,url:i?rankedPage+"/"+i:rankedPage}));
  const serp={period:"2026-12-25",checkedAt:now.toISOString(),pages};
  const scope={period:serp.period,targets:[{market:"US",keyword:"API",url,core:true,language:"en",token:true,landing:check,serp}]};
  let version=42,book={items:[{id:"a",sourceUrl,targetUrl:url,category:"gateway",channel:"editorial",market:"US",keyword:"API",
    contact:"editor@publisher.org",draft:"private",pitch:"private",stage:"approved",expenses:[],history:[]}],landingChecks:{[url]:check}};
  const snapshot=()=>flowSnapshot(book,version,now);
  const get=()=>snapshot().rows[0];
  const at=now.toISOString();
  const record=(event,targets=scope)=>{
    const {key,family,binding}=get();
    book=recordFlow(book,version,{version,digest:snapshot().digest,event:{key,family,binding,observedAt:at,...event}},now,targets);
    version++;
  };
  const z=n=>n.toString(16).padStart(64,"0");
  const quality={sourceUrl,target:url,rankedPage,checkedAt:at,score:86,dimensions:[25,20,16,15,8,2],
    reportProof:z(43),proofs:[z(40),z(41),z(42),z(44)]};
  const reserve={action:"reserve",kind:"contact",replyProof:null,conversation:null,proof:z(1),authorization:z(2),material:z(3),
    qualityProof:z(45),quality};
  const delivered={action:"delivered",proof:z(4),reservation:z(1),conversation:z(5),message:z(6),sentAt:at,authorization:z(2),material:z(3)};
  const approve=()=>{book=changeBacklinkBook(book,{id:"a",action:"reviewPrice",decision:"approve",quote:"USD 30",receivedAt:at},now);version++;};
  const inbound={action:"inbound",conversation:z(5),message:z(7),priceChecked:true,receipt:{
    receivedAt:at,kind:"human",quote:"USD 30",excerpt:"Price USD 30",proof:z(8)},proof:z(8)};
  const placement={action:"placement",proof:z(15),url:sourceUrl,target:url,anchor:"API",rel:"editorial",published:"2026-12-25",
    status:200,indexable:true,visible:true,exactDestination:true,paid:false};
  return {get,record,approve,z,reserve,delivered,inbound,placement,book:()=>book,scope};
}

function siteReview(publisher, fee = null) {
  const pin = "f".repeat(64);
  const sourceRef = {path:".local/test.json", version:"1", sha256:pin, readback:pin};
  const report = {
    schema:"cold-site-review-v1", site:"flatkey.ai", property:"541304395", timezone:"America/Los_Angeles",
    sourceTimezone:"America/Los_Angeles", alignment:"native", day:"2026-12-24", cutoff:"2026-12-22",
    observedAt:"2026-12-24T03:00:00Z", sourceSha256:pin, owner:"test", releaseAllowed:false,
    periods:[], ledger:sourceRef, homepage:null, inventoryComplete:true, history:[],
    rows:[{publisher, source:"https://"+publisher+"/submit", target:"https://flatkey.ai/", lane:"free",
      status:"submitted", channel:"directory", reviewState:"pending", nextCheck:null, sourceRef,
      confirmedCostCents:null, costEvidence:null, observedAt:null, evidence:pin, targetProof:pin, terms:null,
      sample:null, quote:fee && {currency:"USD", cents:fee, source:null, historic:false}, listing:null,
      placementProof:null, submittedAt:"2026-12-20", placementDate:null, market:null}],
  };
  return {id:"SEO_COLD_SITE_REVIEW_V1:flatkey.ai:"+report.cutoff, payload:{report, digest:workflowHash(report)}};
}

test("flow consumes the matching cold family at reservation, accepts no stale dispatch and preserves evidence on failure", async t => {
  const {book, scope, reserve, delivered} = flowFixture(t);
  t.mock.method(require("../src/lib/services/backlink-targets.ts"), "loadBacklinkTargets", async () => scope);
  process.env.NODE_ENV = "production";
  process.env.DATABASE_URL = "test";
  process.env.RANKING_IMPORT_SECRET = "unused-collector-test-token";
  row = {key:"backlink_book:flatkey.ai", version:42, payload:book()};
  const url = site+"/api/seo/backlinks/collection?view=flow";
  const headers = {authorization:"Bearer "+process.env.RANKING_IMPORT_SECRET};
  const read = async () => (await collection.GET(new Request(url,{headers}))).json();
  const send = (snapshot, action) => {
    const {key,family,binding} = snapshot.rows[0];
    const event = {key,family,binding,observedAt:new Date().toISOString(),...action};
    return collection.POST(new Request(url,{headers,method:"POST",body:JSON.stringify({
      version:snapshot.version,digest:snapshot.digest,event,
    })}));
  };
  const original = await read();
  assert.equal(original.rows[0].candidate, "contact");
  locking = () => { review = siteReview("publisher.org"); };
  assert.equal((await send(original,reserve)).status,409);
  const held = await read();
  assert.equal(held.rows[0].shared,true);
  assert.equal(held.rows[0].candidate,null);
  assert.equal(held.rows[0].failure,null);
  assert.equal(held.rows[0].bucket,"contact");
  assert.notEqual(held.digest,original.digest);
  assert.doesNotMatch(JSON.stringify(held),/publisher\.org|submit|private|sourceRef/);
  assert.equal((await send(held,reserve)).status,409);
  assert.equal(row.version,42);
  locking = undefined;
  review.payload.digest = "0".repeat(64);
  assert.equal((await read()).rows[0].candidate,null);
  review = siteReview("independent.org");
  const clear = await read();
  assert.equal(clear.digest,original.digest);
  // Drop the response. A fresh read must find exactly one reservation and no reusable candidate.
  await send(clear,reserve);
  const pending = await read();
  assert.equal(pending.version,43);
  assert.equal(pending.rows[0].reservation,reserve.proof);
  assert.equal(pending.rows[0].candidate,null);
  for(const next of ["closed","candidate","contacted"])assert.throws(()=>
    changeBacklinkBook(row.payload,{action:"advance",id:"a",note:"test",next}),/先核对原记录/);
  assert.equal((await send(clear,reserve)).status,409);
  review = siteReview("publisher.org");
  const late = await read();
  assert.equal((await send(late,delivered)).status,200);
  const checked = await read();
  assert.equal(checked.rows[0].stage,"contacted");
  assert.equal(checked.rows[0].reservation,null);
  assert.equal(checked.rows[0].receipts.length,2);
});

test("a cold upsell blocks approval and expense commitment without losing a quote or converting it into a return",async t=>{
  const {book,reserve,delivered,inbound,record}=flowFixture(t);
  record(reserve);record(delivered);record(inbound);
  process.env.NODE_ENV="production";process.env.DATABASE_URL="test";loggedIn=true;
  const values=create(0,"publisher").change.values;
  const item={...book().items[0],...values};
  row={key:"backlink_book:flatkey.ai",version:5,payload:{items:[item],
    landingChecks:{[values.targetUrl]:fresh()},budget:{referenceCents:5000,ceilingCents:5000}}};
  const quote={editorial:{email:"editor@publisher.example",noSelfSubmission:true,placement:"single_in_body"},
    month:"2026-12",amountCents:3000,extraCents:0,visits:100,rateBps:500,cacCents:400,evidence:"test"};
  const save=change=>post({version:row.version,change:{id:item.id,...change}},site);
  const approve={action:"reviewPrice",quote:"USD 30",receivedAt:inbound.receipt.receivedAt,decision:"approve"};
  review=siteReview("publisher.org",3000);
  assert.equal((await save(approve)).status,409);
  assert.equal((await save({action:"offer",quote})).status,200);
  const decide=next=>save({action:"decide",quoteId:row.payload.items[0].expenses[0].id,next,note:"test"});
  assert.equal((await decide("reserved")).status,409);
  assert.equal(row.payload.items[0].expenses[0].state,"pending");
  const snapshot=flowSnapshot(row.payload,row.version,new Date(),await coldCheck());
  assert.equal(snapshot.counts.returned,0);
  assert.equal(snapshot.rows[0].bucket,"quote");
  assert.equal(snapshot.rows[0].candidate,null);
  assert.equal(snapshot.rows[0].priceProof,inbound.proof);
  assert.equal((await decide("cancelled")).status,200);
  assert.equal((await save({...approve,decision:"decline"})).status,200);
  assert.equal(row.payload.items[0].expenses[0].state,"cancelled");
  assert.equal(flowSnapshot(row.payload,row.version).counts.returned,0);
});

test("directory holds use only Flatkey's public cycle keys and keep peers, uncontacted research and other repositories independent",async t=>{
  const {book,record,reserve}=flowFixture(t);
  record(reserve);
  row={payload:book()};
  const original=row.payload.items[0];
  row.payload.items.push({...original,id:"cost",sourceUrl:"https://github.com/org/repo/page",flow:{},expenses:[{state:"paid"}]},
    {...original,id:"research",sourceUrl:"https://research.org/post",stage:"candidate",flow:{},history:[]});
  const report={cycle:{rows:[
    ["overlap","publisher.org"],["peer","publisher.org","rackrate.org"],["cost","github.com/org/repo"],
    ["different","github.com/org/other"],["candidate","research.org"],["done","publisher.org","flatkey.ai","submitted"],
  ].map(([key,publisher,site="flatkey.ai",status="free-ready"])=>({key,publisher,site,status}))}};
  assert.deepEqual(await coldQueueHolds(report),{overlap:"uncertain",cost:"fee"});
  assert.equal(original.flow.pending.proof,reserve.proof);
  t.mock.method(db.seoWorkflowRecord,"findUnique",async()=>{throw Error("private");});
  assert.deepEqual(await coldQueueHolds(report),{overlap:"unavailable",cost:"unavailable",different:"unavailable",candidate:"unavailable"});
});
test("contact reservations require the exact source, current SERP, independent proofs and six scored dimensions",t=>{
  const {get,record,reserve,book}=flowFixture(t);
  const q=reserve.quality;
  for(const quality of [undefined,{...q,sourceUrl:q.rankedPage},{...q,rankedPage:"https://rival.org/other"},
    {...q,score:85},{...q,dimensions:[25,20,16,15,8,3]},{...q,checkedAt:"2026-12-24T00:00:00Z"},
    {...q,proofs:Array(4).fill(q.proofs[0])}])assert.throws(()=>record({...reserve,quality}));
  assert.throws(()=>record({...reserve,qualityProof:undefined}));
  assert.equal(get().reservation,null);
  record(reserve);
  assert.equal(book().items[0].history[0].quality.score,86);
  assert.equal(get().reservation,reserve.proof);
});
test("verified delivery schedules exactly two workday checks across a holiday",t=>{
  const {nextInboxCheck}=require("../src/lib/backlink-library.ts");
  const {record,reserve,delivered,book,z}=flowFixture(t);
  record(reserve);record(delivered);
  const item=book().items[0];
  assert.equal(item.nextDate,"2027-01-04");
  const check=day=>({label:"收件箱已核对",observedAt:day+"T02:50:00Z",flowProof:z(77),flowDigest:z(71)});
  item.history.unshift(check("2027-01-04"));
  assert.equal(nextInboxCheck(item),"2027-01-11");
  item.history.unshift(check("2027-01-11"));
  assert.equal(nextInboxCheck(item),undefined);
  assert.equal(item.expenses.length,0);
});
test("reconciled historical replies preserve both prices and explicit rejections without a dispatch",t=>{
  const {createHash}=require("node:crypto");
  for(const [excerpt,disposition,expected] of [
    ["USD 100 for English or USD 150 for all local versions.","reply","quote"],
    ["Declined the Spanish DeepSeek link.","rejected","returned"],
    ["Paid placements only.","reply","waiting"]
  ]){
    const {get,record,book,z}=flowFixture(t);
    const t0=book().items[0];
    const sentAt="2026-12-19T12:00:00Z",receivedAt="2026-12-20T12:00:00Z";
    t0.stage="contacted";t0.history=[{label:"已联系",at:sentAt,note:""}];
    const {key,family,binding}=get(),sourceDigest=z(11),message=z(12);
    const proof=createHash("sha256").update(JSON.stringify([key,family,binding,message,sourceDigest,sentAt,disposition,
      receivedAt,excerpt,null,null])).digest("hex");
    const event={action:"historicalReply",sourceDigest,message,sentAt,disposition,proof,sourceUrl:t0.sourceUrl,target:t0.targetUrl,
      receipt:{kind:"human",receivedAt,excerpt,proof}};
    assert.throws(()=>record({...event,target:"https://flatkey.ai/blog/other"}));
    assert.throws(()=>record({...event,sourceDigest:z(20)}));
    record(event);
    assert.equal(get().bucket,expected);
    assert.equal(get().candidate,null);assert.equal(get().conversation,null);
    assert.equal(book().items[0].history[0].receipt.proof,proof);
    assert.equal(book().items[0].expenses.length,0);assert.throws(()=>record(event));
    if(expected==="quote"){
      const {backlinkFlow}=require("../src/lib/backlink-flow.ts");
      const flow=backlinkFlow(book().items[0]);
      assert.equal(flow.price,"USD 100 / USD 150");assert.equal(flow.ambiguous,true);
    }
    t.mock.timers.reset();
  }
});
test("only a verified free direct form can enter the authorized first-contact batch",t=>{
  const {get,book}=flowFixture(t);
  const item=book().items[0];
  assert.equal(get().freeRoute,undefined);
  item.contact="https://publisher.org/submit";
  item.channel="free";
  item.profile={method:"pr",requirements:"Submit one editorial link",screening:{
    availability:"free",access:"direct",destination:"deep"}};
  assert.equal(get().freeRoute,undefined);
  item.profile.method="form";
  assert.equal(get().freeRoute,true);
  item.profile.screening.access="account";
  assert.equal(get().freeRoute,undefined);
  item.profile.screening.access="direct";
  item.contact="https://other.example/submit";
  assert.equal(get().freeRoute,undefined);
});
test("one attempt per original thread, uncertain sends require reconciliation, prices require human review",t=>{
  const {get,record,approve,z,reserve,delivered,inbound,book}=flowFixture(t);
  assert.equal(get().candidate,"contact");
  assert.throws(()=>record(reserve,{targets:[]}));
  record(reserve);
  assert.equal(get().candidate,null);assert.equal(get().bucket,"waiting");
  assert.throws(()=>record({...reserve,proof:z(97)}));
  assert.throws(()=>record({...delivered,reservation:z(96)}));
  assert.throws(()=>record({...delivered,material:z(43)}));
  assert.throws(()=>record({...delivered,authorization:z(44)}));
  record(delivered);assert.equal(get().stage,"contacted");
  for(const bad of [{message:delivered.message},{conversation:z(9)},{priceChecked:false},{receipt:{...inbound.receipt,excerpt:"private@private.org USD 30"}}])
    assert.throws(()=>record({...inbound,...bad}));
  record(inbound);assert.equal(get().bucket,"quote");assert.equal(get().candidate,null);
  const reply={...reserve,quality:undefined,qualityProof:undefined,proof:z(10),kind:"reply",conversation:z(5),replyProof:z(8)};
  assert.throws(()=>record(reply));approve();
  assert.equal(get().bucket,"waiting");assert.equal(get().candidate,"reply");
  for(const e of [{replyProof:z(100)},{conversation:z(11)},{kind:"contact"}])assert.throws(()=>record({...reply,...e}));
  record(reply);
  record({...delivered,message:z(12),proof:z(13),reservation:z(10)});
  assert.equal(book().items[0].expenses.length,0);assert.equal(get().candidate,null);
  assert.throws(()=>record({...reply,proof:z(14)}));
});
test("unstructured pricing, conflicting currencies or price-bearing auto replies cannot generate an inquiry",t=>{
  const {get,record,reserve,delivered,inbound,approve}=flowFixture(t);
  record(reserve);record(delivered);
  const {receivedAt,proof}=inbound.receipt;
  const receipt={kind:"human",receivedAt,excerpt:"The fee is 30 euros per insert",proof};
  assert.throws(()=>record({...inbound,receipt:{...receipt,kind:"auto"}}));
  record({...inbound,receipt});
  assert.equal(get().bucket,"quote");assert.equal(get().candidate,null);assert.throws(approve);
});
test("a placement needs the exact target, proof and publisher and can later be lost",t=>{
  const {get,record,z,reserve,delivered,placement}=flowFixture(t);
  assert.throws(()=>record(placement));record(reserve);record(delivered);
  for(const bad of [{target:"https://flatkey.ai/blog/other"},{status:302},{paid:true},{visible:false},{indexable:false},{url:"https://another.org/article"}])
    assert.throws(()=>record({...placement,...bad}));
  record(placement);assert.equal(get().bucket,"live");
  record({action:"failure",proof:z(100),code:"lost"});
  assert.equal(get().bucket,"waiting");assert.equal(get().held,true);assert.equal(get().failure,"lost");
  assert.throws(()=>record({...placement,proof:z(101)}));
});
test("only a complete same-publisher contact check can establish unreachable status",t=>{
  const {get,record,book,z}=flowFixture(t);
  const checkedAt=new Date().toISOString();
  const contactReview={publisherUrl:book().items[0].sourceUrl,checkedAt,sourceSha256:z(21),allPublicRoutesChecked:true,
    reachable:0,routes:[{method:"email",result:"unreachable",evidenceSha256:z(22)}]};
  const event={action:"failure",code:"unreachable",proof:z(24),contactReview};
  record({action:"failure",code:"bounce",proof:z(20)});
  assert.equal(get().bucket,"contact");assert.equal(get().candidate,null);
  assert.throws(()=>record({...event,contactReview:undefined}));
  for(const patch of [{reachable:1},{routes:[]},{allPublicRoutesChecked:false},{publisherUrl:"https://unrelated.example/contact"},
    {routes:[{method:"email",result:"unknown",evidenceSha256:z(23)}]}])
    assert.throws(()=>record({...event,contactReview:{...contactReview,...patch}}));
  record(event);
  assert.equal(get().bucket,"returned");assert.equal(get().candidate,null);
  assert.deepEqual(book().items[0].history[0].contactReview,contactReview);
  assert.doesNotMatch(JSON.stringify(get()),/publisherUrl|evidenceSha256/);
});
test("an incoming price survives a delivery issue and a broken target without approving or spending",t=>{
  const {get,record,book,z,reserve,delivered,inbound,approve}=flowFixture(t);
  record(reserve);record(delivered);
  record({action:"failure",proof:z(26),code:"bounce"});
  assert.equal(get().bucket,"waiting");
  book().landingChecks[book().items[0].targetUrl].status=301;
  record(inbound);
  assert.equal(get().bucket,"quote");assert.equal(get().held,true);
  assert.equal(get().priceProof,inbound.proof);assert.equal(get().candidate,null);
  assert.throws(approve);
  assert.equal(book().items[0].expenses.length,0);
  assert.equal(book().items[0].history[0].receipt.quote,"USD 30");
  record({action:"failure",proof:z(27),code:"rejected"});
  assert.equal(get().bucket,"returned");assert.equal(get().priceProof,inbound.proof);
});
test("no contact for shared intake, expired checks or unsubscribed publishers, including another market",t=>{
  const {get,record,reserve,book,z}=flowFixture(t);
  const first=book().items[0];
  book().items.push({...first,market:"BR",id:"b",sourceUrl:"https://another.org/post"});
  assert.equal(get().candidate,null);assert.throws(()=>record(reserve));
  book().items.pop();
  book().landingChecks[first.targetUrl].inSitemap=false;
  assert.throws(()=>record(reserve));
  book().landingChecks[first.targetUrl].inSitemap=true;
  record({action:"failure",code:"optOut",proof:z(25)});
  assert.equal(get().candidate,null);assert.throws(()=>record(reserve));
});


function auditLedger(t) {
  t.mock.timers.enable({apis:["Date"],now:Date.parse("2026-12-24T16:01:00Z")});
  process.env.NODE_ENV="production";
  process.env.DATABASE_URL="test";
  process.env.VERCEL_ENV="production";
  process.env.RANKING_IMPORT_SECRET="collector-credential-used-only-in-test";
  const headers={authorization:"Bearer "+process.env.RANKING_IMPORT_SECRET};
  const url=site+"/api/seo/backlinks/collection?view=audit";
  const read=(h=headers,suffix="")=>collection.GET(new Request(url+suffix,{headers:h}));
  const post=()=>collection.POST(new Request(url,{method:"POST",headers,body:"{}"}));
  const base={id:"private-1",sourceUrl:"https://blog.publisher.org/guide",name:"private name",contact:"private@publisher.org",
    taskId:"seo-private",keyword:"private query",pitch:"private",draft:"private",category:"gateway",market:"ES",channel:"editorial",
    targetUrl:"https://flatkey.ai/es/private",stage:"closed",history:[],expenses:[],opportunityWeeks:["2026-12-18"]};
  const items=[base,{...base,id:"private-2",sourceUrl:"https://publisher.org/article",stage:"live",nextDate:"2026-12-28",
    publication:{date:"2026-12-20",url:"https://publisher.org/post",anchor:"private anchor",rel:"editorial"},
    expenses:[{state:"paid",amountCents:872199}],opportunityWeeks:["2026-12-25"]},
    {...base,id:"private-3",sourceUrl:"https://other.org/terms",stage:"replied",contact:"other",opportunityWeeks:["2026-12-25"],
      profile:{method:"form",evidenceUrl:"https://other.org/terms",requirements:"terms",checkedAt:"2026-12-23",
        screening:{language:"both",availability:"reciprocal",destination:"home",type:"community",fit:"private fit",exampleUrl:"https://other.org/example"}},
      history:[{label:"已回复",note:"private",at:"2026-12-21T00:00:00Z",receipt:{kind:"human",receivedAt:"2026-12-20T00:00:00Z",
        proof:"a".repeat(64),excerpt:"private $73",quote:"$73",currencyUnspecified:true}}]}];
  row={key:"backlink_book:flatkey.ai",version:23,payload:{items,budget:{referenceCents:0,ceilingCents:987651}}};
  return {read,post,headers,items};
}

test("full ledger is read-only even for a valid collector, with no preview, browser, or ambiguous view",async t=>{
  const {read,post,headers}=auditLedger(t);
  const before=structuredClone(row);
  assert.equal((await read({})).status,403);
  assert.equal((await read({...headers,origin:site})).status,403);
  assert.equal((await read(headers,"&view=scope")).status,400);
  assert.equal((await read(headers,"&limit=1")).status,400);
  assert.equal((await post()).status,405);
  process.env.VERCEL_ENV="preview";
  assert.equal((await read()).status,403);
  assert.deepEqual(row,before);
});

test("audit reconciles the entire ledger independently of due visits and discloses no free text",async t=>{
  const {read,items}=auditLedger(t);
  const before=structuredClone(row), result=await read();
  assert.equal(result.status,200);
  assert.match(result.headers.get("cache-control"),/no-store/);
  const body=await result.json();
  assert.deepEqual(row,before);
  assert.equal(body.schema,"backlink-audit-v1");
  assert.equal(body.version,23);
  assert.equal(body.week,"2026-12-25");
  assert.equal(body.day,body.week);
  assert.equal(body.used,1);
  assert.equal(body.total,3);
  assert.equal(body.families,2);
  assert.equal(body.rows.length,3);
  assert.equal(body.rows.filter(r=>r.sharedIntake).length,2);
  assert.equal(body.rows.filter(r=>r.due).length,0);
  assert.doesNotMatch(JSON.stringify(body),/private|https?:|publisher\.org|@|872199|987651|\$73|a{64}/);
  const live=body.rows.find(r=>r.stage==="live"),reply=body.rows.find(r=>r.stage==="replied");
  assert.equal(live.language,"unknown");
  assert.equal(live.anchor,true);
  assert.equal(live.rel,"editorial");
  assert.equal(live.paidPlacement,true);
  assert.equal(live.published,"2026-12-20");
  assert.equal(reply.language,"both");
  assert.equal(reply.reply,"human");
  assert.equal(reply.receipt,true);
  assert.equal(reply.price,"unspecified");
  assert.equal(reply.availability,"reciprocal");
  assert.equal(reply.fit,true);
  assert.equal(reply.example,true);
  assert.equal(reply.destination,"home");
  assert.equal(body.rows.find(r=>r.stage==="closed").stop,true);
  assert.match(body.digest,/^[a-f0-9]{64}$/);
  items.reverse();
  assert.deepEqual(await (await read()).json(),body);
});

test("bad source rows and repeated identities fail closed without exposing the bad value",async t=>{
  const {read,items}=auditLedger(t);
  const original=items[2];
  for(const patch of [{id:items[0].id},{market:"private"},{sourceUrl:"javascript:private"},
    {stage:"private"},{profile:{screening:{language:"private"}}},{history:null},{channel:"toString"}]){
    items[2]={...original,...patch};
    const res=await read();
    assert.equal(res.status,503);
    assert.doesNotMatch(await res.text(),/private|toString/);
  }
  row=null;
  assert.equal((await read()).status,503);
  row={key:"backlink_book:flatkey.ai",version:24,payload:{items:[]}};
  assert.equal((await (await read()).json()).total,0);
});

test("collection accepts only proposals and due visits, hides internal data, requires token and CAS", async (t) => {
  // Exercise first admission during an eligible Beijing workday, regardless of CI time.
  t.mock.timers.enable({apis:["Date"],now:Date.parse("2026-12-22T11:45:00+08:00")});
  process.env.NODE_ENV = "production";
  process.env.DATABASE_URL = "test";
  process.env.RANKING_IMPORT_SECRET = "collector-credential-used-only-in-test";
  const headers={authorization:"Bearer "+process.env.RANKING_IMPORT_SECRET};
  const endpoint=site+"/api/seo/backlinks/collection";
  const send=(change, version=0)=>collection.POST(new Request(endpoint,{method:"POST", headers,body:JSON.stringify({version,change})}));
  const read=(h=headers)=>collection.GET(new Request(endpoint,{headers:h}));
  loggedIn=true;
  assert.equal((await read({})).status,403);
  assert.equal((await read({...headers,origin:site})).status,403);
  process.env.VERCEL_ENV="preview";
  assert.equal((await read()).status,403);
  process.env.VERCEL_ENV="production";
  const item={name:"Sample",id:"free-sample",category:"token",channel:"free",market:"US",
    keyword:"gemini api pricing",sourceUrl:"https://example.org/apply",targetUrl:"https://flatkey.ai/blog/gemini-api-pricing",
    contact:"private contact",pitch:"private pitch",draft:"private draft",
    profile:{method:"form",evidenceUrl:"https://example.org/free",checkedAt:"2026-01-01",requirements:"free",turnaround:"unknown",
      screening:{origin:"search",availability:"free",access:"direct",type:"community",industry:"tech",destination:"deep",language:"both",
        draftLanguage:"en",exampleUrl:"https://example.org/post",fit:"Explains token cost"}}};
  const proposal={action:"import",review:true,items:[item]};
  const target={keyword:"precio de prueba",url:"https://flatkey.ai/es/blog/ejemplo",basis:"private evidence",sample:"private message"};
  const core={action:"addSpanishCore",items:[target]};
  assert.equal((await send(core)).status,400);
  assert.equal((await send({action:"compare",period:"2026-12-01",items:[{url:"https://rival.example/unranked",
    checkedAt:"2026-12-10T00:00:00.000Z",sampled:0,exact:0,domains:0,sources:[],note:"no receipt"}]})).status,400);
  assert.equal(row,null);
  for (const bad of [{market:"GLOBAL"},{targetUrl:"https://flatkey.ai/"},{keyword:"gemini pricing"},
    {profile:{...item.profile,screening:undefined}},{profile:{...item.profile,screening:{...item.profile.screening,availability:"paid"}}}])
    assert.equal((await send({...proposal,items:[{...item,...bad}]})).status,400);
  for (const change of [{action:"advance",id:item.id,next:"approved",note:"yes"},
    {action:"offer",id:item.id}, {...proposal,budget:{referenceCents:1,ceilingCents:1}},
    {...proposal,items:[{...item,priceCents:1}]}, {...proposal,review:false}])
    assert.equal((await send(change)).status,400);
  assert.equal((await send(proposal)).status,400); // missing robots receipt
  row={key:"backlink_book:flatkey.ai",version:1,payload:{items:[],landingChecks:{[item.targetUrl]:fresh()}}};
  available=false;
  assert.equal((await send(proposal,1)).status,400); // live page now redirects
  assert.equal(row.payload.items.length,0);
  available=true;
  const created=await send(proposal,1);
  assert.equal(created.status,200);
  const safe=await created.json();
  assert.deepEqual(Object.keys(safe).sort(),["due","publishers","today","version"]);
  assert.deepEqual(safe.publishers,["example.org"]);
  assert.deepEqual(safe.due,[]);
  assert.deepEqual(await (await read()).json(),safe);
  assert.equal(row.payload.items[0].stage,"pending");
  assert.equal((await send(proposal)).status,409);
  assert.equal((await send({action:"visit",id:item.id,result:"waiting",note:"No listing"},2)).status,400);
  assert.equal(row.version,2);
  const saved=await post({version:2,change:core},site);
  assert.equal(saved.status,200);
  const workspace=await saved.json();
  assert.equal(workspace.scope.targets.find(t=>t.keyword===target.keyword).sample,target.sample);
  assert.equal((await post({version:3,change:core},site)).status,400);
  const scopeUrl=endpoint+"?view=scope";
  assert.equal((await collection.GET(new Request(scopeUrl))).status,403);
  const scope=await (await collection.GET(new Request(scopeUrl,{headers}))).json();
  assert.ok(scope.targets.some(t=>t.keyword===target.keyword && t.market==="ES"));
  assert.ok(scope.targets.some(t=>t.market==="BR" && t.language==="pt-BR" && t.paidPriority===null));
  assert.ok(scope.targets.some(t=>t.market==="JP" && t.language==="ja" && t.paidPriority===null &&
    t.url==="https://flatkey.ai/ja/blog/gemini-api-pricing" && t.keyword==="gemini api モデル 一覧 料金"));
  assert.ok(!scope.targets.some(t=>t.keyword==="uncensored llm api"&&t.url.includes("/models/")));
  assert.ok(scope.targets.every(t=>!t.sample && !t.basis && !t.evidenceId));
  assert.doesNotMatch(JSON.stringify(scope),/private|example.org/);
  const approval={action:"advance",id:item.id,next:"approved",note:"test"};
  row.payload.items[0].market="GLOBAL";
  assert.equal((await post({version:3,change:approval},site)).status,400);
  assert.equal(row.version,3);
  row.payload.items[0].market="US";
  assert.equal((await post({version:3,change:approval},site)).status,200);
  assert.equal(row.payload.items[0].stage,"approved");
  assert.match(row.payload.items[0].history[0].note,/gemini api pricing/);
  assert.equal(row.payload.items[0].watch,undefined);
  const impact=()=>collection.GET(new Request(endpoint+"?view=impact",{headers}));
  assert.deepEqual((await (await impact()).json()).live,[]);
  Object.assign(row.payload.items[0],{stage:"live",publication:{url:"https://example.org/post?private=123",date:"2025-01-01"},nextDate:"2025-01-08"});
  const live=(await (await impact()).json()).live;
  assert.equal(live.length,1);
  assert.equal(live[0].sourceUrl,"https://example.org/post");
  assert.doesNotMatch(JSON.stringify(live),/private|draft|history|contact|anchor/);
});
const get = (origin = local, headers = {}) => GET(new Request(origin + "/api/seo/backlinks", { headers }));
const post = (data, origin = local, headers = { origin }) => POST(new Request(origin + "/api/seo/backlinks", {
  method: "POST", headers, body: typeof data === "string" ? data : JSON.stringify(data),
}));
const create = (version, publisher = "example") => ({
  version,
  change: { action: "create", values: {
    name: publisher, market: "US", category: "gateway", channel: "editorial", keyword: "ai gateway",
    sourceUrl: "https://" + publisher + ".org/test", targetUrl: "https://flatkey.ai/gateway", contact: "", pitch: "", draft: "",
  } },
});

test("only human sessions or isolated development previews can access the book", async () => {
  assert.equal((await get(site)).status, 401);
  assert.equal((await get(local, { authorization: "Bearer test" })).status, 403);
  assert.equal((await get(local, { origin: site })).status, 403);
  assert.equal((await post(create(0), local, { origin: site })).status, 403);
  assert.equal((await post(create(0), local, {})).status, 403);
  assert.equal((await post("invalid")).status, 400);
  assert.equal((await post("x".repeat(128 * 1024 + 1))).status, 413);
  assert.equal((await post({ ...create(0), version: -1 })).status, 400);
  assert.equal((await post({ ...create(0), book: { items: [] } })).status, 400);
  process.env.NODE_ENV = "production";
  assert.equal((await get(local)).status, 401);
  loggedIn = true;
  assert.equal((await post(create(0), site)).status, 503);
  process.env.VERCEL_ENV = "preview";
  assert.equal((await post(create(0), site)).status, 403);
  assert.deepEqual(fs.readdirSync(directory), []);
});

test("preview GET writes nothing and GET after competing saves sees one committed revision", async () => {
  const response = await get();
  assert.equal(response.headers.get("cache-control"), "private, no-store");
  const initial = await response.json();
  assert.equal(initial.storage, "local");
  assert.equal(initial.version, 0);
  assert.deepEqual(initial.book.items, []);
  assert.deepEqual(fs.readdirSync(directory), []);
  const saves = await Promise.all([post(create(0, "a-test")), post(create(0, "b-test"))]);
  assert.deepEqual(saves.map(r => r.status).sort(), [200, 409]);
  const next = await (await get()).json();
  assert.equal(next.version, 1);
  assert.equal(next.book.items.length, initial.book.items.length + 1);
  assert.deepEqual(next, await saves.find(r => r.ok).json());
  assert.equal((await post(create(0))).status, 409);
  assert.deepEqual(fs.readdirSync(directory), ["book.json"]);
  assert.equal(fs.statSync(path.join(directory, "book.json")).mode & 0o077, 0);
  assert.equal(row, null);
});

test("corrupt preview data fails closed and cannot be silently replaced", async () => {
  const file = path.join(directory, "book.json");
  fs.writeFileSync(file, "invalid");
  assert.equal((await get()).status, 503);
  assert.equal((await post(create(0))).status, 503);
  assert.equal(fs.readFileSync(file, "utf8"), "invalid");
});

test("database compares a shared version across publishers and keeps only live task headers", async () => {
  loggedIn = true;
  process.env.NODE_ENV = "production";
  process.env.DATABASE_URL = "postgresql://mock.invalid";
  const initial = await (await get(site)).json();
  assert.equal(initial.storage, "database");
  assert.deepEqual(initial.tasks, {});
  assert.equal(row, null);
  for (const version of [0, 1]) {
    const results = await Promise.all(["abc", "xyz"].map(name => post(create(version, name + version), site)));
    assert.deepEqual(results.map(r => r.status).sort(), [200, 409]);
    const saved = await results.find(r => r.ok).json();
    assert.equal(saved.version, version + 1);
    assert.deepEqual(saved.tasks, {});
    assert.deepEqual(saved, await (await get(site)).json());
  }
  assert.equal((await post(create(1, "stale"), site)).status, 409);
  assert.equal(row.version, 2);
  const items = ["one", "two"].map(id => ({
    ...create(0, id).change.values, id, taskId: "seo-" + id,
  }));
  const budget = { referenceCents: 1800, ceilingCents: 2500 };
  const imported = await post({ version: 2, change: { action: "import", items, budget } }, site);
  assert.equal(imported.status, 200);
  const result = await imported.json();
  assert.deepEqual(Object.values(result.tasks), [{ title: "原任务", status: "planned" }]);
  assert.deepEqual(result.book.budget, budget);
  taskFailure = true;
  const saved = await post(create(3, "task-lookup-failed"), site);
  assert.equal(saved.status, 200);
  assert.deepEqual((await saved.json()).tasks, {});
  assert.equal(row.version, 4);
  assert.deepEqual(fs.readdirSync(directory), []);
});

test("two publishers cannot concurrently reserve more than the monthly limit", async () => {
  loggedIn = true;
  process.env.NODE_ENV = "production";
  process.env.DATABASE_URL = "postgresql://mock.invalid";
  const items = ["one", "two"].map(id => ({ ...create(0, id).change.values, id }));
  const budget = { referenceCents: 1800, ceilingCents: 2500 };
  const imported = await post({ version: 0, change: { action: "import", items, budget } }, site);
  assert.equal(imported.status, 200);
  row.payload.landingChecks={[items[0].targetUrl]:fresh()};
  for (const item of row.payload.items) item.stage = "replied";
  const quote = { editorial: { email: "editor@publisher.example", noSelfSubmission: true, placement: "single_in_body" },
    month: "2026-11", amountCents: 1200, extraCents: 51, visits: 100, rateBps: 500, cacCents: 400, evidence: "测试" };
  for (const { id } of items) {
    const offer = await post({ version: row.version, change: { action: "offer", id, quote } }, site);
    assert.equal(offer.status, 200);
  }
  const reserve = (item, version) => post({ version, change: {
    action: "decide", id: item.id, quoteId: item.expenses[0].id, next: "reserved", note: "审核"
  } }, site);
  const results = await Promise.all(row.payload.items.map(item => reserve(item, row.version)));
  assert.deepEqual(results.map(r => r.status).sort(), [200, 409]);
  const other = row.payload.items.find(item => item.expenses[0].state === "pending");
  const over = await reserve(other, row.version);
  assert.equal(over.status, 400);
  assert.match((await over.json()).message, /超过|超出/);
  assert.equal(row.version, 4);
});

test("automated intake previews exact rank and independent citation, commits once and reads back without admission",async t=>{
  t.mock.timers.enable({apis:["Date"],now:Date.parse("2026-12-29T03:15:00Z")});
  process.env.NODE_ENV="production";
  process.env.DATABASE_URL="test";
  process.env.RANKING_IMPORT_SECRET="temporary-audit-test-token";
  const headers={authorization:"Bearer "+process.env.RANKING_IMPORT_SECRET};
  const endpoint=site+"/api/seo/backlinks/collection?view=intake";
  const read=async()=>await (await collection.GET(new Request(endpoint,{headers}))).json();
  const send=async body=>collection.POST(new Request(endpoint,{method:"POST",headers,body:JSON.stringify(body)}));
  const scope=await read();
  const now=new Date(),at=now.toISOString(),url="https://flatkey.ai/gateway",sourceUrl="https://publisher.org/tutorial";
  const rankedPage="https://rival.org/product";
  const {evaluateIntake}=require("../src/lib/backlink-intake.ts");
  const pages=Array.from({length:10},(_,i)=>({url:i===0?url:i===1?rankedPage:"https://result.org/"+i,position:i+1}));
  const target={keyword:"ai gateway",market:"US",language:"en",url,position:1,checkedAt:at,period:scope.period,
    evidenceId:"original",core:true,token:false,landing:{...fresh(),inSitemap:true},
    serp:{period:scope.period,checkedAt:at,evidenceId:"original",pages}};
  const source={market:target.market,keyword:target.keyword,targetUrl:url,sourceUrl,rankedPage,position:2,
    period:scope.period,rankedAt:at,observedAt:at,reviewedAt:new Date(+now+3000).toISOString(),
    anchor:"API",rel:"editorial",sampled:1,readbackSha256:"a".repeat(64),reviewSha256:"b".repeat(64),
    policyUrl:"https://publisher.org/policy",industry:"tech",language:"en",fit:"Independent tutorial about API routing"};
  const request={day:scope.day,version:0,sources:[source]};
  const later=new Date(+now+5000);
  const plan=body=>evaluateIntake({items:[]},{period:scope.period,targets:[target]},0,body,later);
  const preview=plan(request);
  assert.equal(preview.result.status,"preview");
  assert.equal(preview.result.keywords.length,1);
  assert.equal(preview.result.sources.length,1);
  assert.equal(preview.book.items.length,0);
  const next=plan({...request,commit:true,expectedDigest:preview.result.digest});
  assert.equal(next.book.items[0].stage,"candidate");
  assert.equal(next.book.items[0].opportunityWeeks,undefined);
  assert.equal(next.book.trackedRanks.length,1);
  assert.equal(next.book.items[0].discovery.observedAt,at);
  assert.equal(next.book.items[0].discovery.reviewedAt,source.reviewedAt);
  const other={...target,keyword:"gateway alternatives"};
  const second={...source,keyword:other.keyword,reviewedAt:new Date(+now+4000).toISOString()};
  const combined={...request,sources:[second,source]};
  const pair=body=>evaluateIntake({items:[]},{period:scope.period,targets:[target,other]},0,body,later);
  const both=pair(combined);
  const accepted=pair({...combined,commit:true,expectedDigest:both.result.digest});
  assert.equal(accepted.book.items.length,1);
  assert.deepEqual(accepted.book.items[0].discoveryBindings.map(t=>t.keyword),[target.keyword,other.keyword]);
  assert.equal(accepted.book.items[0].discoveryBindings.length,2);
  const repeat=evaluateIntake(accepted.book,{period:scope.period,targets:[target,other]},1,combined,later);
  assert.equal(repeat.result.write,false);
  assert.equal(repeat.book.items.length,1);
  const previous=plan({...request,historyFamilies:[require("node:crypto").createHash("sha256")
    .update(JSON.stringify(["family","publisher.org"])).digest("hex")]});
  assert.equal(previous.result.sources.length,0);
  assert.equal(previous.result.held.length,1);
  assert.equal(Object.values(next.book.comparisons)[0].sources[0].observedAt,source.reviewedAt);
  const again=evaluateIntake(next.book,{period:scope.period,targets:[target]},1,request,later);
  assert.equal(again.result.write,false);
  assert.equal(again.book.items.length,1);
  assert.throws(()=>plan({...request,commit:true,expectedDigest:"0".repeat(64)}));
  assert.equal(plan({...request,sources:[{...source,market:"ES"}]}).result.sources.length,0);
  const br={...target,core:false,market:"BR",language:"pt-BR",keyword:"preço da api",url:"https://flatkey.ai/pt/blog/preco-api"};
  br.serp={...target.serp,pages:[{url:br.url,position:1},...pages.slice(1)]};
  const brSource={...source,market:"BR",language:"pt-BR",keyword:br.keyword,targetUrl:br.url};
  const input={...request,sources:[brSource]};
  const brPlan=body=>evaluateIntake({items:[]},{period:scope.period,targets:[br]},0,body,later);
  const brPreview=brPlan(input);
  const brCommit=brPlan({...input,commit:true,expectedDigest:brPreview.result.digest});
  assert.equal(brCommit.book.constructionBindings[0].keyword,br.keyword);
  assert.equal(brCommit.book.items[0].market,"BR");
  assert.equal(brCommit.book.items[0].stage,"candidate");
  assert.equal(brCommit.book.items[0].opportunityWeeks,undefined);
  assert.equal(plan({...request,sources:[{...source,reviewedAt:new Date(+now-1000).toISOString()}]}).result.sources.length,0);
  assert.equal((await send({...request,commit:true,expectedDigest:preview.result.digest})).status,200);
  assert.equal(row,null);
  assert.equal((await collection.GET(new Request(endpoint))).status,403);
});
test("an audit-only write round trips exact landing fields without retaining ranks, altering history or admitting an unlisted page",async()=>{
  process.env.NODE_ENV="production";
  process.env.DATABASE_URL="test";
  process.env.RANKING_IMPORT_SECRET="temporary-audit-test-token";
  const headers={authorization:"Bearer "+process.env.RANKING_IMPORT_SECRET};
  const endpoint=site+"/api/seo/backlinks/collection";
  const scope=async()=> (await collection.GET(new Request(endpoint+"?view=scope",{headers}))).json();
  const d=await scope();
  const url="https://flatkey.ai/gateway";
  const check={...fresh(),checkedAt:new Date(Date.now()-10000).toISOString(),inSitemap:false};
  const postAudit=(checks,version=row?.version??0,landingOnly=true)=>collection.POST(new Request(endpoint,{
    method:"POST",headers,body:JSON.stringify({version,change:{action:"retain",period:d.period,
      ...(landingOnly?{landingOnly:true}:{}),checks}})}));
  const data={url,...check};
  assert.equal(d.landingSchema,1);
  assert.equal(d.version,0);
  for(const invalid of [[],[data,data],[{url,...fresh()}],[{...data,inSitemap:null}],[{...data,status:503}]]){
    assert.equal((await postAudit(invalid)).status,400);
  }
  assert.equal((await postAudit([data])).status,200);
  assert.deepEqual(row.payload.items,[]);
  assert.equal(row.payload.trackedRanks,undefined);
  const listed=await scope();
  assert.equal(listed.version,1);
  const t=listed.targets.find(t=>t.url===url);
  assert.deepEqual(t.landing,check);
  assert.match(t.landingIssue,/站点地图/);
  assert.equal((await postAudit([data],0)).status,409);
  assert.equal((await postAudit([data])).status,200);
  assert.equal(row.version,1);
  assert.equal((await postAudit([{...data,inSitemap:true}])).status,400);
  assert.equal((await postAudit([{url,...fresh()}],1,false)).status,200);
  assert.equal((await scope()).targets.find(t=>t.url===url).landing.inSitemap,false);
  assert.equal((await postAudit([{url,...fresh(),inSitemap:true,checkedAt:new Date(Date.now()-2000).toISOString()}])).status,200);
  assert.equal((await scope()).targets.find(t=>t.url===url).landingIssue,"");
});

test("only server receipts can be retained and exact landing failures suspend new budget commitments",async()=>{
  loggedIn=true;
  process.env.NODE_ENV="production";
  process.env.DATABASE_URL="test";
  process.env.RANKING_IMPORT_SECRET="temporary-retention-test-token";
  const headers={authorization:"Bearer "+process.env.RANKING_IMPORT_SECRET};
  const endpoint=site+"/api/seo/backlinks/collection";
  const scope=async()=> (await collection.GET(new Request(endpoint+"?view=scope",{headers}))).json();
  const sync=async change=>collection.POST(new Request(endpoint,{method:"POST",headers,body:JSON.stringify({version:row?.version??0,change})}));
  const d=await scope();
  assert.ok(d.targets.find(t=>t.keyword==="h100 rental").preparationOnly);
  assert.equal(d.targets.find(t=>t.keyword==="gemini api pricing").paidPriority,"P0");
  const url="https://flatkey.ai/gateway";
  const check={url,checkedAt:"2026-01-01T00:00:00.000Z",canonical:false,indexable:true,language:true,status:307};
  const save={action:"retain",period:d.period,checks:[check]};
  assert.equal((await sync({...save,trackedRanks:[{position:1}]})).status,400);
  assert.equal((await sync({...save,checks:[{...check,url:"https://flatkey.ai/pt/unrelated"}]})).status,400);
  assert.equal((await sync(save)).status,200);
  assert.equal((await sync(save)).status,200);
  assert.equal(row.version,1);
  assert.match((await scope()).targets.find(t=>t.keyword==="ai gateway").landingIssue,/307/);
  const item={...create(0,"test").change.values,id:"test"};
  const budget={referenceCents:1800,ceilingCents:2500};
  assert.equal((await post({version:1,change:{action:"import",items:[item],budget}},site)).status,200);
  row.payload.items[0].stage="replied";
  const quote={editorial:{email:"editor@publisher.example",noSelfSubmission:true,placement:"single_in_body"},month:"2026-12",amountCents:1200,extraCents:0,visits:100,rateBps:500,cacCents:400,evidence:"record"};
  assert.equal((await post({version:2,change:{action:"offer",id:"test",quote}},site)).status,200);
  const reserve=()=>post({version:row.version,change:{action:"decide",id:"test",quoteId:row.payload.items[0].expenses[0].id,next:"reserved",note:"test"}},site);
  assert.equal((await reserve()).status,400);
  assert.equal((await sync({...save,checks:[{...check,checkedAt:"2026-01-02T00:00:00.000Z",canonical:true,status:200}]})).status,200);
  assert.equal((await sync(save)).status,200);
  assert.equal((await reserve()).status,400); // the previous audit is too old
  assert.equal((await sync({...save,checks:[{url,...fresh()}]})).status,200);
  assert.equal((await reserve()).status,200);
  assert.equal(row.payload.items[0].expenses[0].state,"reserved");
});

test("only the collector can fill a missing ten, compare the exact page and send verified candidates for review", async (t) => {
  // Exercise first admission during an eligible Beijing workday, regardless of CI time.
  t.mock.timers.enable({apis:["Date"],now:Date.parse("2026-12-22T11:45:00+08:00")});
  loggedIn = true;
  process.env.NODE_ENV = "production";
  process.env.DATABASE_URL = "test";
  process.env.RANKING_IMPORT_SECRET = "collector-credential-used-only-in-test";
  const headers = {authorization:"Bearer " + process.env.RANKING_IMPORT_SECRET};
  const endpoint = site + "/api/seo/backlinks/collection";
  const scope = async () => (await collection.GET(new Request(endpoint+"?view=scope",{headers}))).json();
  const send = (change, version = row?.version ?? 0) => collection.POST(new Request(endpoint, {
    method:"POST", headers, body:JSON.stringify({version, change}),
  }));
  const {period, targets} = await scope();
  const original = targets.find(t => t.keyword === "ai gateway" && t.market === "US");
  assert.ok(original && !original.serp);
  const checkedAt = new Date().toISOString();
  const item = {keyword:original.keyword,market:original.market,checkedAt,
    queryUrl:"https://www.google.com/search?q=ai+gateway&gl=us&hl=en&pws=0",
    pages:Array.from({length:10}, (_,i)=>({position:i+1,url:i===2 ? original.url : "https://rival.org/page/"+i}))};
  const change = {action:"supplement",period,items:[item]};
  assert.equal((await post({version:0,change},site)).status,400);
  assert.equal((await send({...change,period:"2020-01-01"})).status,400);
  assert.equal((await send({...change,items:[item,item]})).status,400);
  const badPages = ["http://127.0.0.1/", "https://site.local/abc", "https://test.example/", "http://rival.org/page/0", "https://x:y@rival.org", "file:///tmp/test",
    "https://www.google.com/url?q=abc", "https://www.rival.org/page/0/?utm_source=copy#fragment"];
  for (const patch of [
    {market:"ES"}, {keyword:"test"}, {position:1}, {checkedAt:"2020-01-01T00:00:00Z"},
    {checkedAt:new Date(Date.now()+86400000).toISOString()}, {pages:item.pages.slice(0,9)},
    {pages:item.pages.map(p=>({...p,position:1}))},
    ...["q=other","hl=es","gl=gb","pws=1"].map(param=>({queryUrl:item.queryUrl.replace(new RegExp(param.split("=")[0]+"=[^&]+"),param)})),
    {queryUrl:item.queryUrl.replace("google.com","google.com.example.org")},
    ...badPages.map(url=>({pages:[...item.pages.slice(0,9),{position:10,url}]})),
  ]) assert.equal((await send({...change,items:[{...item,...patch}]})).status,400,JSON.stringify(patch));
  assert.equal(row,null);
  const receipt = await send(change);
  assert.equal(receipt.status,200,await receipt.text());
  assert.equal((await send(change,0)).status,409);
  assert.equal((await send(change)).status,200);
  assert.equal(row.version,1);
  const changed = {...item,pages:[...item.pages.slice(0,9),{position:10,url:"https://another.org/page"}]};
  assert.equal((await send({...change,items:[changed]})).status,400);
  const target = async () => (await scope()).targets.find(t=>t.keyword===item.keyword && t.market===item.market);
  const saved = await target();
  assert.equal(saved.position,undefined);
  assert.equal(saved.paidPriority,original.paidPriority);
  assert.deepEqual(saved.serp,{source:"google-free",period,checkedAt,queryUrl:item.queryUrl,pages:item.pages});
  const rival = item.pages[0].url, source = "https://publisher.org/resources";
  const compare = {action:"compare",period,items:[{url:rival,checkedAt,sampled:1,exact:1,domains:1,
    sources:[{url:source,anchor:"AI Gateway",rel:"nofollow",verified:true}],note:"verified example"}]};
  const candidate = {id:"free-gateway-example",name:"Gateway example",market:"US",keyword:item.keyword,
    targetUrl:original.url,sourceUrl:source,rivalUrl:rival,competitor:{keyword:item.keyword,position:1,url:rival,checkedAt,period},
    category:"gateway",channel:"free",contact:"form",pitch:"AI Gateway",draft:"See "+original.url,
    profile:{method:"form",evidenceUrl:"https://publisher.org/submit",checkedAt:checkedAt.slice(0,10),
      requirements:"free",turnaround:"unknown",screening:{origin:"rival",availability:"free",access:"direct",
        type:"directory",industry:"tech",destination:"deep",language:"en",draftLanguage:"en",exampleUrl:source,fit:"AI API"}}};
  const review = {action:"import",review:true,items:[candidate]};
  assert.equal((await send(review)).status,400);
  assert.equal((await send(compare)).status,200);
  assert.equal((await target()).serp.pages[0].comparedAt,checkedAt);
  row.payload.landingChecks={[original.url]:fresh()};
  const reference=Object.values(row.payload.comparisons)[0].sources[0];
  for (const kind of ["official","ad"]) {
    reference.kind=kind;
    assert.equal((await send(review)).status,400);
    assert.equal(row.payload.items.length,0);
  }
  reference.kind="independent";
  const editor={...candidate,id:"editor",channel:"editorial",profile:undefined,contact:"https://publisher.org/contact"};
  const save=change=>post({version:row.version,change},site);
  assert.equal((await save({action:"import",items:[editor]})).status,200);
  assert.equal((await save({action:"advance",id:editor.id,next:"pending",note:"原文与表单待核"})).status,200);
  Object.values(row.payload.comparisons)[0].sources[0].kind="official";
  assert.equal((await save({action:"advance",id:editor.id,next:"approved",note:"test"})).status,400);
  assert.equal(row.payload.items[0].stage,"pending");

  // Isolate the free proposal in a separate copy of the fixture.
  row.payload.items=[];
  Object.values(row.payload.comparisons)[0].sources[0].kind="independent";
  const result = await send(review);
  assert.equal(result.status,200,await result.text());
  assert.equal(row.payload.items[0].stage,"pending");
  assert.equal((await save({action:"advance",id:candidate.id,next:"approved",note:"approved"})).status,200);
  const snapshot=structuredClone(row.payload.items);
  const update={...compare,items:[{...compare.items[0],sampled:100,exact:97,sources:
    Array.from({length:96},(_,i)=>({...compare.items[0].sources[0],url:source+"/"+i}))}]};
  const beforeVersion=row.version;
  assert.equal((await send(update)).status,200);
  assert.equal(row.version,beforeVersion+1);
  assert.equal((await send(update,beforeVersion)).status,409);
  assert.equal((await send(update)).status,200);
  assert.equal(row.version,beforeVersion+1);
  assert.deepEqual(row.payload.items,snapshot);
  const page=(await target()).serp.pages[0];
  assert.equal(page.storedSources,97);
  assert.equal(page.exactSources,97);
  assert.equal(page.comparedAt,checkedAt);
  assert.equal((await send({...update,oversize:"x".repeat(128*1024)})).status,413);
  const compact=await (await GET(new Request(site+"/api/seo/backlinks?compact=1"))).json();
  assert.equal(compact.performance.publishers[0].id, candidate.id);
  assert.equal(compact.performance.publishers[0].target, candidate.targetUrl);
  assert.equal(compact.performance.publishers[0].forecast, null);
  assert.deepEqual(compact.performance.ranked, []);
  assert.deepEqual(compact.performance.comparisons.map(c=>c.days), [7,14,28]);
  assert.ok(compact.performance.comparisons.every(c=>c.current.sessions===null && c.current.share===null));
  assert.equal(row.version,beforeVersion+1);
  assert.equal(Object.values(compact.book.comparisons)[0].sources.length,97);
  const compactPage=compact.scope.targets.find(t=>t.keyword===item.keyword&&t.market==="US").serp.pages[0];
  assert.equal(compactPage.comparison,undefined);
});

test("a verified Japanese target is available for inspection but cannot reserve a dispatch",t=>{
  const {get,record,reserve,book}=flowFixture(t);
  const item=book().items[0],url="https://flatkey.ai/ja/blog/gemini-api-pricing";
  const landing={...fresh(),inSitemap:true};
  Object.assign(item,{market:"JP",targetUrl:url,keyword:"gemini api モデル 一覧 料金"});
  book().landingChecks[url]=landing;
  assert.equal(get().checked,true);
  assert.equal(get().candidate,null);
  assert.throws(()=>record(reserve,{targets:[{market:"JP",language:"ja",url,keyword:item.keyword,core:true,token:true,landing}]}));
});
