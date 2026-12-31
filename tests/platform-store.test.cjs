const {test}=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {createHash,randomUUID}=require("node:crypto"),{gzipSync}=require("node:zlib");
require("./register-ui-modules.cjs");
const {changeSnapshot,currentPanels,displayPanels,keywordDisplayPanels,snapshotReceipt,decodePanels}=require("../src/lib/services/platform-store.ts");
const {seoToday,shiftDay}=require("../src/lib/seo-date-range.ts");
const {prepare,reconcile,reconcileObservations}=require("../scripts/seo-loop/platform-import.cjs");
const sha=x=>createHash("sha256").update(JSON.stringify(x)).digest("hex");
const day=seoToday(),now=new Date().toISOString();
function fixture(tag="a",status="partial",date=day) {
 const panels={},manifest={version:"platform-v3",releaseAllowed:false,day:date,generatedAt:now,panels:{},failures:[]};
 for(const kind of ["competitors","knowledge","retirements"]){
  const d={sourceDay:date,version:tag,status,checkedAt:now};
  const p={kind,...d,stats:{},issues:[],releaseAllowed:false,...(kind==="retirements"?{rows:[]}:kind==="knowledge"?{markets:[]}:{sources:[],opportunities:[]})};
  panels[kind]=p;
  manifest.panels[kind]={...d,hash:sha(p)};
 }
 return {manifest,panels};
}
const encode=data=>gzipSync(JSON.stringify(data)).toString("base64");
const cmd=(data,expected=0)=>({action:"import",operationId:randomUUID(),archive:encode(data),expected});
function storage(){
 const rows=new Map();
 const displaySnapshot={
  findUnique:async({where})=>rows.get(where.key)||null,
  upsert:async({create})=>{if(!rows.has(create.key))rows.set(create.key,create);},
  create:async({data})=>{assert.ok(!rows.has(data.key));rows.set(data.key,data);},
  updateMany:async({where,data})=>{
    if(rows.get(where.key)?.revision!==where.revision)return {count:0};
    rows.set(where.key,{key:where.key,...data});return {count:1};
  }
 };
 return {rows,displaySnapshot,$transaction:async f=>f({displaySnapshot})};
}
test("one atomic pointer, duplicate replay, conflict, complete-source protection and exact previous rollback",async()=>{
 const db=storage();
 assert.equal(await currentPanels(db),null);
 const a=await changeSnapshot(db,cmd(fixture()));
 assert.equal(a.revision,1);
 assert.deepEqual(await changeSnapshot(db,cmd(fixture())),a);
 await assert.rejects(changeSnapshot(db,cmd(fixture("b"))),/version_conflict/);
 const b=await changeSnapshot(db,cmd(fixture("b","complete"),1));
 assert.equal(b.previous,a.digest);
 await assert.rejects(changeSnapshot(db,cmd(fixture("c"),2)),/source_regression/);
 await assert.rejects(changeSnapshot(db,{action:"rollback",operationId:randomUUID(),target:"9".repeat(64),expected:2}),/not_previous/);
 const restored=await changeSnapshot(db,{action:"rollback",operationId:randomUUID(),target:a.digest,expected:2});
 assert.equal(restored.previous,b.digest);assert.equal(restored.digest,a.digest);
 assert.equal(restored.revision,3);assert.equal(db.rows.size,3);
 assert.equal((await currentPanels(db)).panels.knowledge.version,"a");
 db.rows.get("seo-panels-v3:"+a.digest).body=Buffer.from("broken");
 await assert.rejects(snapshotReceipt(db),/invalid_archive/);
 await assert.rejects(changeSnapshot(db,{action:"rollback",operationId:randomUUID(),target:b.digest,expected:2}),/version_conflict/);
 const recovered=await changeSnapshot(db,{action:"rollback",operationId:randomUUID(),target:b.digest,expected:3});
 assert.equal(recovered.digest,b.digest);assert.equal(recovered.revision,4);
});
test("partial and complete sources keep distinct dates, invalid archives, secret fields and altered evidence fail closed",async()=>{
 const db=storage();
 for(const edit of [p=>p.panels.competitors.stats.changed=true,p=>p.panels.knowledge.releaseAllowed=true,
    p=>p.manifest.panels.knowledge.checkedAt="bad-date",p=>p.panels.knowledge.extra="unexpected",p=>p.panels.knowledge.workflow={privateNotes:"unexpected",threadId:"a",messageBody:"b"},p=>p.panels.knowledge.rules={apiKey:"example"},
    p=>p.panels.retirements.rows=[{url:"https://example.org/?token=private"}],
    p=>p.panels.knowledge.rules={releaseAllowed:true},p=>delete p.panels.retirements]){
  const p=fixture();edit(p);
  if (p.panels.knowledge.workflow||p.panels.knowledge.rules||p.panels.knowledge.extra)p.manifest.panels.knowledge.hash=sha(p.panels.knowledge);
  await assert.rejects(changeSnapshot(db,cmd(p)));
 }
 await assert.rejects(changeSnapshot(db,cmd(fixture("a","partial",shiftDay(day,-1)))),/stale_import/);
 assert.throws(()=>decodePanels(Buffer.from("bad")),/invalid_archive/);
 assert.equal(db.rows.size,0);
});
test("read back a lost response without a second submission, never overwrite unknown or repeat a pending request",async t=>{
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),"panel-"));
 t.after(()=>fs.rmSync(tmp,{recursive:true,force:true}));
 const save=p=>{for(const [k,v] of Object.entries({manifest:p.manifest,...p.panels}))
   fs.writeFileSync(path.join(tmp,k+".json"),JSON.stringify(v));};
 save(fixture());
 const db=storage();let posts=0;
 const opts={folder:tmp,state:path.join(tmp,"state"),expected:0,action:"import",api:async(_,body)=>{
   if(!body)return snapshotReceipt(db);
   posts++;if(posts===1)await changeSnapshot(db,body);
   throw Error("lost");
 }};
 const a=await reconcile(opts);
 assert.equal(a.status,"verified");assert.equal(a.digest,prepare(tmp).digest);
 assert.equal((await reconcile(opts)).write,false);assert.equal(posts,1);
 save(fixture("b"));opts.expected=1;
 await assert.rejects(reconcile(opts),/write_unconfirmed/);
 await assert.rejects(reconcile(opts),/unreconciled_write/);assert.equal(posts,2);
 assert.equal((await reconcile({...opts,action:"verify"})).status,"different");
 assert.equal(posts,2);
 const fake=await changeSnapshot(db,{...cmd(fixture("b"),1)});
 await assert.rejects(reconcile({...opts,action:"verify",api:async()=>({...fake,action:"rollback"})}),/unreconciled_write/);
 await assert.rejects(reconcile({...opts,action:"verify"}),/unreconciled_write/);
 assert.ok(fs.existsSync(path.join(opts.state,"pending.json")));
});
test("collector can read receipts only, human can read panels only, browser origins cannot import",async t=>{
 const Module=require("node:module"),orig=Module._load,db=storage();
 const original={DATABASE_URL:process.env.DATABASE_URL,SEO_PLATFORM_SNAPSHOT_DIR:process.env.SEO_PLATFORM_SNAPSHOT_DIR};
 process.env.DATABASE_URL="mock";delete process.env.SEO_PLATFORM_SNAPSHOT_DIR;
 t.after(()=>{Module._load=orig;for(const [k,v] of Object.entries(original))if(v===undefined)delete process.env[k];else process.env[k]=v;});
 let bindingReads=0;
 const spanish=[{keyword:"gateway de IA",url:"https://flatkey.ai/es/gateway"}];
 Module._load=function(name,...rest){
  if(name==="@/lib/services/backlinks")return {readSpanishKeywordBindings:async()=>{
   if(++bindingReads>1)throw Error("unavailable");
   return spanish;
  }};
  if(name==="@/lib/prisma"||name==="../prisma")return {prisma:db};
  if(name==="./services/import-tokens")return {authenticateImportToken:async r=>r.headers.get("authorization")==="Bearer test"};
  if(name==="./seo-analytics-access")return {analyticsLocalPreview:()=>false,authorizeAnalyticsRead:async r=>r.headers.get("cookie")==="session=human",privateAnalyticsHeaders:{"Cache-Control":"private, no-store"}};
  return orig.call(this,name,...rest);
 };
 const receipts=require("../src/app/api/seo/platform/snapshots/route.ts");
 const panel=require("../src/app/api/seo/platform/[kind]/route.ts");
 const user={cookie:"session=human"},token={authorization:"Bearer test"},ctx={params:Promise.resolve({kind:"knowledge"})};
 const req=(headers,body)=>new Request("https://example.org/api/seo/platform/snapshots",{headers,...(body?{method:"POST",body:JSON.stringify(body)}:{})});
 assert.equal((await receipts.GET(req({}))).status,401);
 assert.equal((await receipts.GET(req(user))).status,403);
 assert.equal((await receipts.POST(req({...token,origin:"https://example.org"},cmd(fixture())))).status,403);
 assert.equal((await panel.GET(req(token),ctx)).status,403);
 assert.equal((await receipts.POST(req(token,cmd(fixture())))).status,200);
 const receipt=await (await receipts.GET(req(token))).json();
 assert.equal(receipt.revision,1);assert.ok(!("markets" in receipt.panels.knowledge));
 const response=await panel.GET(req(user),ctx);
 assert.equal(response.status,200);assert.match(response.headers.get("Cache-Control"),/no-store/);
 assert.equal(sha(await response.json()),receipt.panels.knowledge.hash);
 const brandReq=headers=>new Request("https://example.org/api/seo/platform/knowledge?view=brand",{headers});
 assert.equal((await panel.GET(brandReq(token),ctx)).status,403);
 assert.equal(bindingReads,0);
 const brand=await (await panel.GET(brandReq(user),ctx)).json();
 assert.deepEqual(brand.spanish,spanish);
 const partial=await (await panel.GET(brandReq(user),ctx)).json();
 assert.equal(partial.spanish,null);
 assert.equal(partial.version,brand.version);
 assert.equal(sha(await (await panel.GET(req(user),ctx)).json()),receipt.panels.knowledge.hash);
 const binding=receipt.revision+"-"+receipt.digest;
 const viewURL="https://example.org/api/seo/platform/snapshots?observations="+binding;
 const update={observations:binding,command:cmd(fixture("observed"))};
 const viewReq=(headers,data,extra="")=>new Request(viewURL+extra,{headers,...(data?{method:"POST",body:JSON.stringify(data)}:{})});
 assert.equal((await receipts.GET(viewReq(user))).status,403);
 assert.equal((await receipts.POST(viewReq({...token,origin:"https://example.org"},update))).status,403);
 assert.equal((await receipts.POST(viewReq(token,update.command))).status,400);
 assert.equal((await receipts.POST(req(token,update))).status,400);
 assert.equal((await receipts.POST(viewReq(token,update,"&observations="+binding))).status,400);
 assert.equal((await receipts.POST(viewReq(token,{...update,observations:"other"}))).status,400);
 const observed=await (await receipts.POST(viewReq(token,update))).json();
 assert.equal(observed.observations,binding);
 assert.equal(observed.revision,1);
 assert.equal(observed.releaseAllowed,false);
 assert.deepEqual(await (await receipts.GET(req(token))).json(),receipt);
 assert.deepEqual(await (await receipts.GET(viewReq(token))).json(),observed);
 assert.equal((await (await panel.GET(req(user),ctx)).json()).version,"observed");
 const recovery=await (await receipts.GET(viewReq(token,null,"&recovery=1"))).json();
 assert.equal(recovery.pointer.digest,observed.digest);
 assert.equal(recovery.verified,false);
 assert.equal(recovery.observations,binding);
 process.env.SEO_PLATFORM_SNAPSHOT_DIR="/other";
 assert.equal((await receipts.GET(req(token))).status,409);
 assert.equal((await receipts.POST(req(token,cmd(fixture("b"),1)))).status,409);
});

test("weekly peer comparisons admit the first matched window and reject unknown nested columns",()=>{
 const p=fixture(),c=p.panels.competitors;
 p.panels.knowledge.reform={intake:{gaps:{"batch-overlap":2,"target-query-proof":1,"source-mismatch":3}}};
 const evidence={bodyHash:"b".repeat(64),captureHash:"a".repeat(64),internalSources:["/de/tools/example"],flags:{robotsAllowIndex:true}};
 const plan={batches:[{items:[{evidence}]}]};
 Object.assign(p.panels.retirements,{batchPlan:plan,batchPlans:[plan]});
 p.panels.retirements.mergeObservations={issue:"unavailable"};
 for(const kind of ["knowledge","retirements"])p.manifest.panels[kind].hash=sha(p.panels[kind]);
 const weekly={from:shiftDay(day,-7),to:day,compared:7,added:0,noLongerListed:2,changed:1,digestOnly:3};
 c.research=[{network:{conflicts:{'keyword-targets':1,'same-intent':2},peers:[{weekly}]}}];
 const pack=()=>{p.manifest.panels.competitors.hash=sha(c);return decodePanels(Buffer.from(encode(p),"base64"));};
 assert.deepEqual(pack().panels.competitors.research,c.research);
 evidence.internalSources=["/private/notes"];
 p.manifest.panels.retirements.hash=sha(p.panels.retirements);
 assert.throws(pack,/snapshot_mismatch/);
 evidence.internalSources=["/blog/test"];
 p.manifest.panels.retirements.hash=sha(p.panels.retirements);
 assert.deepEqual(pack().panels.competitors.research,c.research);
 weekly.privateNotes="not a public panel field";
 assert.throws(pack,/snapshot_mismatch/);
});

test("observations are valid only for the precise active revision, also after rollback",async()=>{
 const db=storage(),base=await changeSnapshot(db,cmd(fixture()));
 const binding=base.revision+"-"+base.digest;
 const saved=await changeSnapshot(db,cmd(fixture("new-observation")),binding);
 const pointer=db.rows.get("seo-panels-v3:active");
 const prefix="seo-observations-v1:"+binding+":";
 const observed=db.rows.get(prefix+"active");
 db.$queryRaw=async()=>[{...pointer,packet:db.rows.get("seo-panels-v3:"+base.digest).body,
   observedRevision:observed.revision,observedBody:observed.body,observedPacket:db.rows.get(prefix+saved.digest).body}];
 assert.deepEqual(await keywordDisplayPanels(db),await displayPanels(db));
 const query=db.$queryRaw;
 db.$queryRaw=async()=>[{...(await query())[0],observedPacket:Buffer.from("invalid")}];
 assert.deepEqual(await keywordDisplayPanels(db),await displayPanels(db));
 assert.equal((await displayPanels(db)).digest,saved.digest);
 assert.deepEqual(await snapshotReceipt(db),base);
 await assert.rejects(changeSnapshot(db,cmd(fixture("wrong-read")),binding),/version_conflict/);
 const next=await changeSnapshot(db,cmd(fixture("later-workflow"),base.revision));
 assert.equal(next.previous,base.digest);
 assert.equal((await displayPanels(db)).digest,next.digest);
 await assert.rejects(changeSnapshot(db,cmd(fixture("invalid"),1),binding),/observation_base_changed/);
 const restored=await changeSnapshot(db,{action:"rollback",operationId:randomUUID(),target:base.digest,expected:next.revision});
 assert.equal(restored.digest,base.digest);
 assert.equal((await displayPanels(db)).digest,base.digest);
 assert.equal((await snapshotReceipt(db,binding)).digest,saved.digest);
});
test("display recovery cannot target the parent or alter the original receipt",async()=>{
 const db=storage(),base=await changeSnapshot(db,cmd(fixture()));
 const binding=base.revision+"-"+base.digest;
 const a=await changeSnapshot(db,cmd(fixture("first")),binding);
 const b=await changeSnapshot(db,cmd(fixture("second"),1),binding);
 const restore={action:"rollback",operationId:randomUUID(),target:base.digest,expected:2};
 await assert.rejects(changeSnapshot(db,restore,binding),/not_previous/);
 const view=await changeSnapshot(db,{...restore,target:a.digest},binding);
 assert.equal(view.previous,b.digest);
 assert.equal((await displayPanels(db)).digest,a.digest);
 assert.deepEqual(await snapshotReceipt(db),base);
});
test("a dashboard refresh cannot regress browser controls or drop production checks",async()=>{
 const db=storage();
 const make=(tag,alter=()=>{})=>{
  const p=fixture(tag);
  Object.assign(p.panels.knowledge,{cutoff:shiftDay(day,-2),final:shiftDay(day,-2)});
  p.panels.retirements.productionChecks=[{path:"/blog/test",http:410,checkedAt:now}];
  alter(p.panels);
  for(const kind of ["knowledge","retirements"])p.manifest.panels[kind].hash=sha(p.panels[kind]);
  return p;
 };
 const base=await changeSnapshot(db,cmd(make("parent")));
 const binding=base.revision+"-"+base.digest;
 for(const change of [p=>delete p.knowledge.final,p=>p.knowledge.cutoff=shiftDay(day,-3),
    p=>p.retirements.productionChecks=[],p=>p.retirements.productionChecks[0].http=200,
    p=>p.retirements.productionChecks.push({...p.retirements.productionChecks[0]}),
    p=>p.retirements.productionChecks[0].checkedAt="2999-12-24T09:00:00Z"]){
   await assert.rejects(changeSnapshot(db,cmd(make("bad",change)),binding),/observation_source_regression/);
 }
 assert.deepEqual(await snapshotReceipt(db),base);
 assert.equal(db.rows.size,2);
});
test("same-day CTR refresh keeps reviewed segments, manual attribution and delivered count",async()=>{
 const db=storage(),base=await changeSnapshot(db,cmd(fixture("parent"))),key=base.revision+"-"+base.digest;
 const end=shiftDay(day,-2),url="https://flatkey.ai/blog/guide";
 const research={id:"ctr-"+sha(["flatkey.ai",url]).slice(0,28),url,country:"US",language:"en",queryLanguage:"en",
   query:"a local question",leadingQuery:"primary term",impressions:17,clicks:0,position:9.2,days:5,
   mode:"manual",decision:"preserve",relatedId:null,checkedAt:now,searchedAt:now,device:"desktop",
   finding:"A verified assessment",next:"Preserve the original page",domains:Array(10).fill("example.com")};
 const ctr={day,mode:"daily",start:shiftDay(end,-27),end,pages:2,queries:2,eligible:0,delivered:1,target:15,
   rows:[],reviews:[research],releaseAllowed:false};
 const packet=r=>{
   const b=fixture("current");
   Object.assign(b.panels.knowledge,{cutoff:end,final:end});
   if(r)b.panels.knowledge.ctr=r;
   b.manifest.panels.knowledge.hash=sha(b.panels.knowledge);
   return b;
 };
 const current=await changeSnapshot(db,cmd(packet(ctr)),key);
 const changed=edit=>({...ctr,reviews:[{...research,...edit}]});
 for(const edit of [undefined,{...ctr,reviews:undefined},{...ctr,delivered:0},changed({mode:"daily"}),
   changed({impressions:99}),changed({query:"swapped query"}),changed({finding:undefined,next:undefined})])
   await assert.rejects(changeSnapshot(db,cmd(packet(edit),1),key),/observation_source_regression/);
 assert.deepEqual(await snapshotReceipt(db,key),current);
 const summary=changed({finding:"Clarified assessment"});
 await changeSnapshot(db,cmd(packet(summary),1),key);
 assert.deepEqual((await displayPanels(db)).panels.knowledge.ctr,summary);
 assert.deepEqual(await snapshotReceipt(db),base);
});
test("a current public blog observation cannot be dropped or rebound by a stale display refresh",async()=>{
 const db=storage(),base=await changeSnapshot(db,cmd(fixture("parent")));
 const key=base.revision+"-"+base.digest;
 const record={orderId:"ed-"+"a".repeat(24),sourceHash:"1".repeat(64),contentHash:"2".repeat(64),locale:"en-US",
   query:"token price",url:"https://flatkey.ai/blog/price",kind:"refresh",score:97,
   planned:day,version:now,firstPublished:shiftDay(day,-5)+"T00:00:00Z",desktop:true,mobile:true,http:200,
   selfCanonical:true,sitemap:true,published:true};
 const report={source:"cms-public-readback-v1",checkedAt:now,receipt:"a".repeat(64),releaseAllowed:false,rows:[record]};
 const packet=r=>{
   const b=fixture("current");
   if(r)b.panels.knowledge.blogReadback=r;
   b.manifest.panels.knowledge.hash=sha(b.panels.knowledge);
   return b;
 };
 const current=await changeSnapshot(db,cmd(packet(report)),key);
 assert.deepEqual((await displayPanels(db)).panels.knowledge.blogReadback,report);
 for(const edit of [undefined,{...report,rows:[{...record,url:"https://flatkey.ai/blog/other"}]},
   {...report,rows:[{...record,score:99}]},{...report,rows:[{...record,contentHash:"b".repeat(64)}]}]){
   await assert.rejects(changeSnapshot(db,cmd(packet(edit),1),key),/observation_source_regression/);
 }
 assert.deepEqual(await snapshotReceipt(db,key),current);
 assert.deepEqual(await snapshotReceipt(db),base);
});
test("a changed parent between the first check and the write blocks the observation",async()=>{
 const db=storage(),base=await changeSnapshot(db,cmd(fixture()));
 const binding=base.revision+"-"+base.digest;
 const tx=db.$transaction;
 db.$transaction=async fn=>{
   db.$transaction=tx;
   await changeSnapshot(db,cmd(fixture("moved"),1));
   return tx(fn);
 };
 await assert.rejects(changeSnapshot(db,cmd(fixture("stale")),binding),/observation_base_changed/);
 assert.equal((await snapshotReceipt(db,binding)).revision,0);
 assert.equal((await displayPanels(db)).panels.knowledge.version,"moved");
});
test("lost observation response is reconciled once, with a separate operation journal",async t=>{
 const folder=fs.mkdtempSync(path.join(os.tmpdir(),"read-only-view-"));
 t.after(()=>fs.rmSync(folder,{force:true,recursive:true}));
 const data=fixture("view");
 for(const [key,value] of Object.entries({manifest:data.manifest,...data.panels}))
  fs.writeFileSync(path.join(folder,key+".json"),JSON.stringify(value));
 const db=storage(),base=await changeSnapshot(db,cmd(fixture()));
 const binding=base.revision+"-"+base.digest, endpoint="/api/seo/platform/snapshots";
 let writes=0;
 const options={folder,base,state:path.join(folder,"journal"),expected:0,action:"import",api:async(route,body)=>{
  if(route===endpoint){assert.equal(body,undefined);return snapshotReceipt(db);}
  assert.equal(route,endpoint+"?observations="+binding);
  if(!body)return {...await snapshotReceipt(db,binding),observations:binding};
  assert.equal(body.observations,binding);writes++;
  await changeSnapshot(db,body.command,binding);
  throw Error("lost reply");
 }};
 await assert.rejects(reconcileObservations({...options,api:async()=>base}),/observation_binding_required/);
 assert.equal(writes,0);
 const first=await reconcileObservations(options);
 const second=await reconcileObservations(options);
 assert.equal(first.status,"verified");assert.equal(first.write,true);assert.equal(second.write,false);
 assert.equal(first.digest,second.digest);assert.equal(writes,1);
 assert.deepEqual(fs.readdirSync(options.state),["observations"]);
 assert.deepEqual(await snapshotReceipt(db),base);
});

test("a corrupt optional view only marks the dashboard stale, its own receipt fails closed",async()=>{
 const db=storage(),base=await changeSnapshot(db,cmd(fixture("base","complete")));
 const binding=base.revision+"-"+base.digest;
 const observed=await changeSnapshot(db,cmd(fixture("observed","complete")),binding);
 db.rows.get("seo-observations-v1:"+binding+":"+observed.digest).body=Buffer.from("broken");
 const fallback=await displayPanels(db);
 assert.equal(fallback.digest,base.digest);
 assert.equal(fallback.observationUnavailable,true);
 assert.deepEqual(await snapshotReceipt(db),base);
 await assert.rejects(snapshotReceipt(db,binding),/invalid_archive/);
 db.rows.get("seo-panels-v3:"+base.digest).body=Buffer.from("broken");
 await assert.rejects(displayPanels(db),/invalid_archive/);
});
