const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const os=require("node:os");
const path=require("node:path");
const {execFileSync}=require("node:child_process");
require("./register-ui-modules.cjs");
const {hash,siteId,legacy,pool,apply,command,grants}=require("../src/lib/portfolio.ts");
const {jobs,work}=require("../src/lib/portfolio-jobs.ts");
const {record,list,input,receipt}=require("../src/lib/services/portfolio.ts");
const {project}=require("../scripts/seo-loop/portfolio-run.cjs");
const {prepare}=require("../scripts/seo-loop/portfolio-evidence.cjs");
test("project details only show the selected authorized site's Ahrefs snapshot",async()=>{
  const {ahrefsProjects}=require("../src/lib/seo-signals.ts");
  const {db}=store();
  const date="2026-12-31",now=new Date(date+"T07:15:00Z");
  const access={domains:["flatkey.ai","rackrate.org","modelfit.cc"],manage:false,ingest:false,grants:[]};
  db.seoReportVersion={findFirst:async({where})=>{
    if(where.kind==="SEO_OVERVIEW_V1_NATIVE-PREVIEW")return null;
    const site=where.siteDomain;
    if (site==="flatkey.ai") {
      assert.equal(where.kind,"SEO_OVERVIEW_V1_AHREFS");
      return {id:where.kind+":"+date+":0000000001",payload:{day:date,site,channel:"ahrefs",
        observedAt:now.toISOString(),source:"b".repeat(64),releaseAllowed:false,urUrl:"https://flatkey.ai/",
        metrics:{dr:0,ur:0,backlinks:0,referringDomains:0,organicTraffic:0,organicKeywords:0,top3OrganicKeywords:0},
        visibility:{pages:0,prompts:0,platforms:[]}}};
    }
    assert.equal(where.kind,"SEO_OVERVIEW_V1_SITE-AHREFS");
    const payload={day:date,site,projectId:ahrefsProjects[site],channel:"site-ahrefs",
      scope:"subdomains",releaseAllowed:false,observedAt:now.toISOString(),source:"e".repeat(64),
      metrics:{dr:0,ur:0,backlinks:0,referringDomains:0,organicTraffic:0,organicKeywords:0,top3OrganicKeywords:0},
      breakdown:{followLinks:0,nonfollowLinks:0,followDomains:0,nonfollowDomains:0},visibility:{prompts:0,pages:0}};
    return {id:where.kind+":"+site+":"+date+":0000000001",payload};
  }};
  for (const site of ["rackrate.org","modelfit.cc"]) {
    const {selected}=await list(access,siteId(site),now,db);
    assert.equal(selected.ahrefs.site,site);
    assert.equal(selected.ahrefs.projectId,ahrefsProjects[site]);
  }
  assert.equal((await list(access,siteId("flatkey.ai"),now,db)).selected.ahrefs.projectId,"9956940");
  await assert.rejects(list(access,siteId("rougecue.org"),now,db),/scope/);
});

test("detail scopes native metrics to the requested site and preserves empty, zero and missing values",async()=>{
  const {db}=store();
  const access={domains:["flatkey.ai","rackrate.org","modelfit.cc","jev-llm.com"],manage:false,ingest:false,grants:[]};
  const observedAt="2026-12-31T03:00:00.000Z";
  const source="d".repeat(64);
  const date="2026-12-29",day="2026-12-31",timezone="America/Los_Angeles";
  const total={metric:"totalSessions",sessions:7,quality:"intraday",coverage:100,sampled:false,observedAt,source};
  const sites=[
    {site:"flatkey.ai",property:"541304395",ga4Timezone:timezone,rows:[{...total,sessions:999}]},
    {site:"rackrate.org",property:"558899190",ga4Timezone:"Asia/Shanghai",rows:[
      total,{...total,metric:"organicSessions",quality:"empty",sessions:null}
    ],search:{property:"https://rackrate.org/",type:"web",status:"partial",clicks:0,impressions:5,position:27,source,observedAt}},
    {site:"modelfit.cc",property:"558978062",ga4Timezone:"Asia/Shanghai",rows:[]},
    {site:"rougecue.org",property:"565596386",ga4Timezone:timezone,rows:[]}
  ];
  const payload={site:"flatkey.ai",day,date,timezone,source,observedAt,channel:"native-preview",releaseAllowed:false,sites};
  db.seoReportVersion={findFirst:async({where})=>{
    if(where.kind!=="SEO_OVERVIEW_V1_NATIVE-PREVIEW")return null;
    assert.equal(where.siteDomain,"flatkey.ai");
    return {id:where.kind+":"+day+":0000000002",payload};
  }};
  const read=async(domain,at)=> (await list(access,siteId(domain),new Date(at),db)).selected.native;
  const later="2026-12-31T11:00:00Z";
  const rack=await read("rackrate.org",later);
  assert.equal(rack.site,"rackrate.org");
  assert.equal(rack.date,date);
  assert.equal(rack.pendingDate,"2026-12-30");
  assert.equal(rack.revision,2);
  assert.deepEqual(rack.rows.map(r=>[r.sessions,r.quality]),[[7,"intraday"],[null,"empty"]]);
  assert.equal(rack.search.clicks,0);
  assert.equal(rack.search.status,"partial");
  assert.ok(!JSON.stringify(rack).includes("flatkey.ai"));
  assert.equal((await read("modelfit.cc",later)).search,undefined);
  assert.equal(await read("jev-llm.com",later),null);
  assert.equal(await read("rackrate.org","2026-12-31T02:00:00Z"),null);
  await assert.rejects(read("rougecue.org",later),/scope/);
});

const now=new Date("2026-12-31T06:00:00Z"), day="2026-12-31";
const domains=["second.example","child.example"];
const base={owner:"test-owner",market:"US",language:"en"};
function fixture(domain,role) {
  const homepage="https://"+domain+"/",repository="https://github.com/test/portfolio";
  const parent=role==="child"?siteId(domains[0]):null;
  const access={domain,owner:base.owner,role,parent,homepage,repository,app:"apps/"+role,
    ownership:hash(domain),repositoryProof:hash(role),commit:"a".repeat(40),
    observedAt:"2026-11-01T00:00:00Z",expiresAt:"2027-01-15T00:00:00Z",markets:["US"],languages:["en"],
    daily:2,permissions:["observe","plan","research","draft","review","delivery","links","cold","prompt","launch"],
    routes:["app/page.tsx"],sitemap:homepage+"sitemap.xml",preview:null,deployment:null,
    ga4:{stream:"s",account:"a",timeZone:"America/Los_Angeles",crossDomain:false},
    resources:{gsc:"sc-domain:"+domain,ga4:role==="main"?"11":"22",ahrefs:"test-"+role},
    assets:{homepage,logo:hash("logo"+domain),cover:hash("cover"+domain),copy:hash("copy"+domain),
      rights:hash("rights"+domain),version:"v1"},destination:"cms-"+role,approvedOrders:[],approvedVersions:[]};
  return {access,register:{type:"register",role,parent,homepage,repository,market:"US",language:"en",
    position:"test product",audience:"test audience"}};
}
function setup() {
  const main=fixture(domains[0],"main"),child=fixture(domains[1],"child");
  const access=grants.parse([main.access,child.access]);
  const sites=legacy();
  for(const c of [main.register,child.register]) sites.push(apply(sites,command.parse(c),access,new Date("2026-12-30T06:00:00Z")));
  const change=c=>{
    const i=sites.findIndex(s=>s.id===c.site);
    sites[i]=apply(sites,command.parse(c),access,now);
    return sites[i];
  };
  return {sites,main,child,access,change};
}
const observation=(site,type,stamp)=>({type,site:site.id,source:hash([site.id,type,stamp]),observedAt:"2026-12-31T0"+stamp+":00:00Z"});
function entry(site,kind,slot) {
  return {...observation(site,"order",1),...base,id:kind+"-1",kind,page:site.homepage+kind,
    intent:kind,keyword:kind,keywordId:kind,topicId:kind,day,slot,calendar:hash("calendar"),
    destination:"cms-"+site.role,review:hash("review"),reviewer:"editor",score:95,inventory:hash("inventory"),
    localResults:hash("serp"),...(kind==="refresh"?{baseline:hash("previous"),cmsId:"cms-record"}:{})};
}
function produce(ctx,site,kind,slot) {
  const order=entry(site,kind,slot);
  const grant=ctx.access.find(g=>g.domain===site.domain);
  grant.approvedOrders.push(hash(order));
  ctx.change(order);
  const version=hash([site.id,kind]);
  const stage={order:order.id,page:order.page,language:"en",destination:order.destination,version};
  ctx.change({...observation(site,"stage",2),...stage,step:"draft"});
  ctx.change({...observation(site,"stage",3),...stage,step:"review",reviewer:"editor",score:96,readback:hash("reviewed")});
  const verified={...observation(site,"stage",4),...stage,step:"verified",liveVersion:version,canonical:order.page,
    http:200,cmsId:order.cmsId??"new-record",readback:hash("readback")};
  assert.throws(()=>ctx.change(verified),/hold/);
  grant.approvedVersions.push(hash([order.id,order.page,version,order.destination]));
  assert.throws(()=>ctx.change({...verified,canonical:site.homepage}),/hold/);
  assert.throws(()=>ctx.change({...verified,liveVersion:hash("stale")}),/hold/);
  return ctx.change(verified);
}
test("legacy scope stays fixed, registration is idempotent, shared repo needs separate applications",()=>{
  const {sites,main,child,access}=setup();
  assert.deepEqual(legacy().map(s=>pool(s).length),[46,72,72,70,0,0]);
  assert.deepEqual(sites.slice(-2).map(s=>pool(s).length),[46,72]);
  assert.equal(apply(sites,{...main.register,homepage:"https://www.second.example/"},access,now),sites.at(-2));
  assert.throws(()=>apply(legacy(),child.register,access,now),/scope/);
  assert.throws(()=>apply(legacy(),main.register,[],now),/noProof/);
  assert.throws(()=>apply(legacy(),main.register,[{...access[0],expiresAt:"2026-12-25T00:00:00Z"}],now),/noProof/);
  assert.throws(()=>apply(sites.slice(0,-1),child.register,[access[0],{...access[1],app:access[0].app}],now),/conflict/);
  assert.throws(()=>apply(legacy(),{...main.register,homepage:"https://flatkey.ai/"},access,now),/scope/);
});
test("pause and rollback retain history and stop new work without affecting the other site",()=>{
  const {sites,access,change}=setup();
  const [main,child]=sites.slice(-2);
  assert.throws(()=>change({type:"pause",site:main.id}),/conflict/);
  change({type:"pause",site:child.id});
  assert.throws(()=>change(entry(child,"refresh",1)),/hold/);
  change({type:"rollback",site:main.id});
  assert.throws(()=>change({type:"resume",site:child.id}),/scope/);
  change({type:"resume",site:main.id});
  assert.equal(change({type:"resume",site:child.id}).relations.length,1);
  assert.equal(work(sites.at(-1),access,now,"day",day,"11:00",hash(1)).status,"ready");
});
test("analytics resources, native empty, zero and cross-site account conflicts",()=>{
  const {sites,change,access}=setup();
  const [main,child]=sites.slice(-2);
  const common={...observation(main,"connection",1),account:"a",scope:main.homepage,market:"US",
    start:"2026-12-27",end:"2026-12-28",filter:"Web",timeZone:"America/Los_Angeles"};
  const gsc={...common,provider:"gsc",property:access[0].resources.gsc,quality:"empty",coverage:0,pages:[],queries:[]};
  assert.throws(()=>change({...gsc,clicks:0}));
  change(gsc);
  const ga={...common,provider:"ga4",property:"11",stream:"s",crossDomain:false,firstCompleteDay:"2026-12-28",
    quality:"complete",sessions:0,coverage:2};
  change(ga);
  assert.throws(()=>change({...ga,site:child.id,scope:child.homepage}),/scope/);
  assert.throws(()=>change({...ga,property:"541304395"}),/scope/);
  change({...common,provider:"ahrefs",property:"test-main",quality:"partial",coverage:0,allowance:null,cost:{currency:"USD",minor:0}});
  assert.equal(sites.at(-2).observations.length,3);
  assert.equal(sites.at(-1).observations.length,0);
});
test("cross-zone GA4 protects 23/25 hour days and partial provider gaps",()=>{
  const {sites,access,change}=setup();
  const site=sites.at(-2);
  access[0].ga4.timeZone="Asia/Shanghai";
  const base={...observation(site,"connection",1),provider:"ga4",account:"a",scope:site.homepage,market:"US",
    filter:"dateHour",timeZone:"Asia/Shanghai",property:"11",stream:"s",crossDomain:false,
    quality:"complete",sessions:1,firstCompleteDay:"2026-03-01"};
  for(const [day,coverage] of [["2026-03-08",23],["2026-11-01",25]]){
    const data={...base,start:day,end:day,source:hash(day),coverage};
    assert.throws(()=>change({...data,coverage:24}),/hold/);
    change(data);
  }
  delete access[0].ga4;
  assert.equal(work(sites.at(-2),access,now,"day",day,"11:00",hash(1)).status,"partial");
});
test("independent original and refresh gates work for both roles, including same IDs and slots",()=>{
  const ctx=setup();
  for(const site of ctx.sites.slice(-2)) {
    produce(ctx,site,"original",1);
    const final=produce(ctx,site,"refresh",2);
    assert.equal(final.orders.length,2);
    assert.equal(final.orders.filter(o=>o.stages.at(-1)?.step==="verified").length,2);
    assert.throws(()=>ctx.change(entry(site,"refresh",2)),/conflict/);
    assert.throws(()=>ctx.change({...entry(site,"original",1),page:"https://flatkey.ai/"}));
  }
});
test("directory receipts, asset version and parent referral are bound to the original site",()=>{
  const {sites,access,change}=setup();
  const [main,child]=sites.slice(-2);
  const placement={...observation(child,"placement",1),channel:"directory",publisher:pool(child)[0].entry,
    state:"submitted",price:{currency:"USD",minor:0},target:child.homepage,assets:hash(access[1].assets)};
  assert.throws(()=>change({...placement,assets:hash(access[0].assets)}));
  assert.throws(()=>change({...placement,price:{currency:"USD",minor:1}}),/hold/);
  change(placement);
  assert.throws(()=>change({...placement,observedAt:"2026-12-31T02:00:00Z"}),/conflict/);
  const referral={...observation(child,"referral",2),from:child.homepage,to:main.homepage,parent:main.id,
    arrival:hash("arrival"),session:hash("session"),conversions:null};
  assert.throws(()=>change({...referral,parent:siteId("flatkey.ai")}),/conflict/);
  change(referral);
  assert.throws(()=>change(referral),/conflict/);
});
test("technical findings and research candidates do not consume original positions",()=>{
  const {sites,change}=setup(),site=sites.at(-1);
  const page=site.homepage+"guide";
  change({...observation(site,"technical",1),page,canonical:null,http:404,indexed:null,sitemap:false,issues:["404"]});
  change({...observation(site,"candidate",2),page,keyword:"test",intent:"guide",kind:"refresh",reason:"review",
    topicId:"topic-test",keywordId:"kw-test",market:"US",language:"en"});
  assert.equal(sites.at(-1).orders.length,0);
  assert.equal(sites.at(-1).checks.length,1);
  assert.equal(sites.at(-1).candidates.length,1);
  assert.equal(sites.at(-2).checks.length,0);
});
test("matched windows exclude the change day and preserve unattributed losses",()=>{
  const ctx=setup(),site=ctx.sites.at(-2);
  const order=produce(ctx,site,"original",1).orders[0];
  const observe=(start,end,sessions,stamp)=>ctx.change({...observation(site,"connection",1),source:hash(stamp),observedAt:stamp,
    provider:"ga4",account:"a",scope:site.homepage,market:"US",property:"11",timeZone:"America/Los_Angeles",
    stream:"s",crossDomain:false,firstCompleteDay:"2026-11-15",quality:"complete",sessions,coverage:7,
    start,end,filter:order.page});
  const dayAt=(offset)=>new Date(Date.parse("2026-12-30")+offset*86400000).toISOString().slice(0,10);
  const clock=new Date("2027-01-31T10:00:00Z");
  ctx.access[0].expiresAt="2027-02-05T00:00:00Z";
  ctx.change=c=>{
    const i=ctx.sites.findIndex(s=>s.id===c.site);
    ctx.sites[i]=apply(ctx.sites,command.parse(c),ctx.access,clock);
    return ctx.sites[i];
  };
  for(const days of [7,14,28]){
    const minute=String(days).padStart(2,"0");
    const from="2027-01-29T10:"+minute+":00Z";
    const to="2027-01-30T10:"+minute+":00Z";
    observe(dayAt(-days),dayAt(-1),30,from);
    observe(dayAt(1),dayAt(days),20,to);
    const action={type:"impact",site:site.id,order:order.id,days,source:hash(days),observedAt:clock.toISOString(),
      before:hash(from),after:hash(to),decision:"investigate",reason:"residual"};
    assert.throws(()=>ctx.change({...action,decision:"scale"}),/hold/);
    const result=ctx.change(action).impacts.at(-1);
    assert.deepEqual([result.delta,result.residual,result.estimate],[-10,-10,null]);
  }
});
test("all eleven original run entry points project work without new jobs, claims or spending",async()=>{
  const {sites,access}=setup();
  const opening=hash("original-opening");
  assert.equal(Object.keys(jobs).length,11);
  for(const job of Object.keys(jobs)) {
    const slot={day:"11:00",write:"10:15",launch:"10:15",links:"10:35",reply:"10:50",check:"19:30",
      research:"15:00",weekly:"14:20",plan:"16:30",prompt:"10:30",month:"10:45"}[job];
    const runDay=job==="research"?"2027-01-06":job==="month"?"2027-02-01":day;
    const at=new Date(runDay+"T20:00:00+08:00");
    for(const grant of access)grant.expiresAt="2027-02-15T00:00:00Z";
    const context={job,day:runDay,slot,opening};
    const projected=sites.slice(-2).map(s=>work(s,access,at,job,runDay,slot,opening));
    const fetcher=async()=>Response.json({...context,sites:projected});
    const result=await project(context,"https://test.example/api/seo/portfolio","x".repeat(32),fetcher);
    assert.equal(result.sites.length,2);
    assert.ok(result.sites.every(s=>!s.releaseAllowed && !s.claimAllowed && !s.paidAllowed && !s.sendAllowed));
  }
  assert.throws(()=>work(sites.at(-1),access,now,"write",day,"11:00",opening),/hold/);
  assert.throws(()=>work(sites.at(-1),access,now,"research",day,"15:00",opening),/hold/);
  await assert.rejects(project({job:"day",day,slot:"11:00",opening},"https://test.example/api/seo/portfolio",
    "x".repeat(32),async()=>Response.json({job:"day",day,slot:"11:00",opening:hash("different"),sites:[]})),/opening_mismatch/);
});
// The repository adapter uses the real workflow service with an isolated store.
// Simulate JSONB key ordering and the unique event constraint independently.
function store() {
  const records=new Map(),events=new Map();
  const db={
    $executeRaw:async()=>1,seoSite:{findFirst:async()=>null},
    seoWorkflowRecord:{
      findMany:async()=>Array.from(records.values()),
      findUnique:async({where})=>records.get(where.key),
      create:async({data})=>{assert.ok(!records.has(data.key));records.set(data.key,structuredClone(data));},
      updateMany:async({where,data})=>{
        const old=records.get(where.key);
        if(old.version!==where.version)return {count:0};
        records.set(where.key,{...old,...data});return {count:1};
      }
    },
    seoWorkflowEvent:{
      findUnique:async({where})=>events.get(where.requestId),
      create:async({data})=>{assert.ok(!events.has(data.requestId));events.set(data.requestId,data);}
    }
  };
  db.$transaction=async callback=>callback(db);
  return {db,records,events};
}
test("preview, confirmation, replay, stale digest and scoped readback use the existing workflow tables",async()=>{
  const {db,records,events}=store(),{main,child,access:grants}=setup();
  const access={manage:true,ingest:false,domains,grants};
  const request=input.parse({commands:[main.register]});
  const preview=await record(access,request,db,now);
  assert.equal(records.size,0);
  const confirm={...request,expectedRevision:preview.revision,expectedDigest:preview.digest};
  const saved=await record(access,confirm,db,now);
  assert.equal(saved.status,"verified");
  assert.equal((await record(access,confirm,db,now)).existing,true);
  assert.equal((await record(access,request,db,now)).status,"existing");
  assert.equal(records.size,1);
  assert.equal(events.size,1);
  assert.equal((await receipt(access,saved.site,saved.digest,now,db)).revision,1);
  await assert.rejects(receipt(access,saved.site,hash("missing"),now,db),/readback/);
  await assert.rejects(record({...access,manage:false},confirm,db,now),/scope/);
  await assert.rejects(record(access,{...confirm,commands:[child.register]},db,now),/conflict/);
  assert.equal((await list(access,saved.site,now,db)).selected.domain,domains[0]);
  await assert.rejects(list({...access,domains:[domains[1]]},saved.site,now,db),/scope/);
  const pause={commands:[{type:"pause",site:saved.site}]};
  const p=await record(access,pause,db,now);
  await assert.rejects(record(access,{...pause,expectedRevision:p.revision,expectedDigest:hash("stale")},db,now),/conflict/);
  await record(access,{...pause,expectedRevision:p.revision,expectedDigest:p.digest},db,now);
  assert.equal((await list(access,saved.site,now,db)).selected.state,"paused");
});
test("existing sites delegate schedules to the original dashboard instead of claiming disabled jobs",async()=>{
  const {db}=store();
  const access={manage:true,ingest:false,pendingOnly:true,domains:legacy().map(s=>s.domain),grants:[]};
  const {selected,sites}=await list(access,siteId("rackrate.org"),now,db);
  assert.deepEqual(sites.find(s=>s.domain==="flatkey.ai").editorial,[
    {market:"US",language:"en"},{market:"ES",language:"es-ES"},
    {market:"BR",language:"pt-BR"},{market:"JP",language:"ja"}
  ]);
  for(const site of sites.filter(s=>s.role==="child")) {
    assert.deepEqual(site.editorial,[{market:"US",language:"en"}]);
    assert.equal(site.ready,false);
  }
  assert.ok(sites.filter(s=>s.role==="monitor").every(s=>!s.editorial.length));
  assert.equal(selected.jobs,null);
  assert.equal(selected.repository,"https://github.com/solvea-plg/rackrate");
  assert.equal(selected.quota,3);
  assert.equal(selected.directories.length,72);
  assert.equal((await list(access,siteId("rougecue.org"),now,db)).selected.cadence,"weekly");
});
test("default signed-in workspace can save pending intake without granting any access to execution",async()=>{
  const {db}=store(),{main,child,access:grants}=setup();
  const access={manage:true,ingest:false,pendingOnly:true,domains:legacy().map(s=>s.domain),grants:[]};
  const save=async(command,principal=access)=>{
    const data=input.parse({commands:[command]});
    const preview=await record(principal,data,db,now);
    return record(principal,{...data,expectedRevision:preview.revision,expectedDigest:preview.digest},db,now);
  };
  const saved=await save(main.register);
  const pending=(await list(access,saved.site,now,db)).selected;
  assert.equal(pending.status,"pending");
  assert.equal(pending.directories.length,46);
  assert.equal(pending.owner,null);
  assert.equal(pending.jobs.some(j=>j.enabled),false);
  await assert.rejects(save(child.register),/scope/);
  await assert.rejects(save({type:"resume",site:saved.site}),/noProof/);
  const approved={manage:true,ingest:false,domains,grants};
  await save({type:"resume",site:saved.site},approved);
  assert.equal((await list(approved,saved.site,now,db)).selected.state,"active");
  await assert.rejects(list(access,saved.site,now,db),/scope/);
  assert.equal((await save(child.register,approved)).status,"verified");
});
test("normal API enforces the scoped collector and operator boundary on every request",async t=>{
  const {db}=store(),{access:grants,main}=setup();
  const {prisma}=require("../src/lib/prisma.ts");
  const {createHash}=require("node:crypto");
  const token="test-only-token".repeat(3);
  const env=process.env.SEO_PORTFOLIO_ACCESS;
  const previous=process.env.LOGIN_PWD;
  const methods={};
  for(const key of ["seoSite","seoWorkflowRecord","seoWorkflowEvent","$transaction"]){
    methods[key]=prisma[key];
    Object.defineProperty(prisma,key,{value:db[key],configurable:true});
  }
  const Module=require("node:module");
  const load=Module._load;
  Module._load=function(name,...args){
    if(name==="server-only")return {};
    if(name==="next/headers")return {cookies:async()=>({get:()=>undefined})};
    if(name==="@/lib/seo-analytics-access"||name==="./seo-analytics-access")
      return {authorizeAnalyticsRead:async()=>true,privateAnalyticsHeaders:{"Cache-Control":"private, no-store"}};
    return load.call(this,name,...args);
  };
  t.after(()=>{
    Module._load=load;
    for(const key of Object.keys(methods))Object.defineProperty(prisma,key,{value:methods[key],configurable:true});
    if(env===undefined)delete process.env.SEO_PORTFOLIO_ACCESS;else process.env.SEO_PORTFOLIO_ACCESS=env;
    if(previous===undefined)delete process.env.LOGIN_PWD;else process.env.LOGIN_PWD=previous;
  });
  process.env.LOGIN_PWD="fixture";
  process.env.SEO_PORTFOLIO_ACCESS=JSON.stringify({grants,browser:{domains,manage:true},collectors:[
    {digest:createHash("sha256").update(token).digest("hex"),domains:[domains[0]]}]});
  const api=require("../src/app/api/seo/portfolio/route.ts");
  const endpoint="https://test.example/api/seo/portfolio";
  const collector={authorization:"Bearer "+token};
  const post=(body,headers={origin:"https://test.example"})=>api.POST(new Request(endpoint,{method:"POST",headers,body:JSON.stringify(body)}));
  const register={commands:[main.register]};
  const configured=process.env.SEO_PORTFOLIO_ACCESS;
  delete process.env.SEO_PORTFOLIO_ACCESS;
  assert.equal((await (await api.GET(new Request(endpoint))).json()).sites.length,6);
  assert.equal((await (await post(register)).json()).project.status,"pending");
  process.env.SEO_PORTFOLIO_ACCESS=configured;
  assert.equal((await post(register,collector)).status,403);
  assert.equal((await post(register,{origin:"https://foreign.example"})).status,403);
  const preview=await (await post(register)).json();
  assert.equal(preview.status,"preview");
  const confirmed=await (await post({...register,expectedRevision:preview.revision,expectedDigest:preview.digest})).json();
  assert.equal(confirmed.status,"verified");
  const response=await api.GET(new Request(endpoint+"?site="+confirmed.site,{headers:collector}));
  assert.equal(response.status,200);
  assert.equal((await response.json()).selected.domain,domains[0]);
  assert.equal((await api.GET(new Request(endpoint+"?site="+siteId(domains[1]),{headers:collector}))).status,403);
  assert.equal((await api.GET(new Request(endpoint,{headers:{...collector,origin:"https://test.example"}}))).status,403);
});
test("local Git inspection binds approved ownership and exact app, rejecting a different host",t=>{
  const root=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),"portfolio-evidence-")));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const git=(...args)=>execFileSync("git",args,{cwd:root,encoding:"utf8",stdio:["ignore","pipe","pipe"]}).trim();
  git("init","-q");
  git("remote","add","origin","https://github.com/test/portfolio.git");
  fs.mkdirSync(path.join(root,"apps/main"),{recursive:true});
  fs.writeFileSync(path.join(root,"apps/main/package.json"),"{}");
  fs.writeFileSync(path.join(root,"apps/main/CNAME"),domains[0]);
  git("add","apps");
  git("-c","user.name=Test","-c","user.email=test@example.invalid","-c","commit.gpgsign=false","commit","-qm","fixture");
  const {access}=fixture(domains[0],"main");
  const write=value=>{
    const ref=hash(value);
    const data=JSON.stringify(value,(_k,v)=>v&&typeof v==="object"&&!Array.isArray(v)?
      Object.fromEntries(Object.entries(v).sort(([a],[b])=>a<b?-1:a>b?1:0)):v);
    fs.writeFileSync(path.join(root,ref+".json"),data);
    return ref;
  };
  const {owner,domain,homepage,observedAt,expiresAt}=access;
  const settings=write({owner,domain,homepage,repository:access.repository,commit:git("rev-parse","HEAD")});
  const source=write({schema:"seo-site-ownership-v1",method:"browser-ui",verified:true,status:200,
    domain,owner,checkedAt:observedAt,canonical:homepage,redirects:[]});
  const approval=write({schema:"seo-portfolio-authorization-v1",domain,owner,observedAt,expiresAt,
    source,settings,scopes:["observe"]});
  assert.equal(prepare(root,root,approval,now).app,"apps/main");
  assert.throws(()=>prepare(root,root,write({schema:"seo-portfolio-authorization-v1",domain,owner,observedAt,
    expiresAt,source,settings:write({domain,owner,homepage:"https://wrong.example/"}),scopes:["observe"]}),now),/ownership_required/);
});
