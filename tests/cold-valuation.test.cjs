require("./register-ui-modules.cjs");
const { test }=require("node:test");
const assert=require("node:assert/strict");
const {renderToStaticMarkup}=require("react-dom/server");
const {createElement}=require("react");
const {coldValuationSchema,coldValuationCard}=require("../src/lib/cold-valuation.ts");
const {shiftDay}=require("../src/lib/seo-date-range.ts");
const {backlinkSessionKind}=require("../src/lib/backlink-performance.ts");
const cutoff="2026-12-24", publisher="directory.example", listingUrl="https://directory.example/listing";
const hash="a".repeat(64);
const source={publisher,medium:"referral",landing:"/blog/pricing",sessions:7};
const periods=[7,14,28].flatMap(days=>["current","previous"].map(period=>{
  const end=shiftDay(cutoff,period==="current"?0:-days);
  return {start:shiftDay(end,1-days),end,days,period,total:days,rowSum:days,nativeTotal:days,
    unassigned:null,sources:[source]};
}));
const report={schema:"flatkey-cold-valuation-v1",site:"flatkey.ai",timezone:"America/Los_Angeles",
  day:"2026-12-28",cutoff,sourceSha256:hash,observedAt:"2026-12-28T03:00:00Z",releaseAllowed:false,
  placements:[{publisher,listingUrl,targets:[source.landing],evidence:hash,published:"2026-10-09"}],periods};
function evidence(){
  return Array.from({length:7},(_,i)=>{
    const date=shiftDay(cutoff,-i);
    return {kind:backlinkSessionKind,date,complete:true,payload:{kind:backlinkSessionKind,date,site:report.site,
      property:"541304395",timezone:report.timezone,currency:"USD",scope:"all-flatkey-sessions",source:"browser-export",
      observedAt:report.observedAt,sourceSha256:(i+12).toString(16).padStart(64,"0"),complete:true,sameSession:true,totalSessions:1,
      rows:[{proof:i.toString(16).padStart(64,"0"),source:publisher,medium:"referral",channel:"Referral",campaign:null,
        landing:source.landing,placement:listingUrl,target:"https://flatkey.ai"+source.landing,registrations:1,purchases:1,revenueMicros:1000000}]}};
  });
}
test("source-only aggregate and a denominator conflict stay explicit in the valuation card",()=>{
  const raw=structuredClone(report);
  raw.periods[4].rowSum+=420;
  raw.periods[0].sources[0].medium="(not set)";
  const parsed=coldValuationSchema.parse(raw);
  const card=coldValuationCard(parsed);
  assert.equal(card.periods[0].sourceSessions,null);
  assert.equal(card.periods[4].difference,420);
  assert.equal(card.periods[4].sessions,null);
  assert.equal(card.periods[4].revenue,null);
  assert.equal(card.periods[4].share,null);
  require.extensions[".css"]=m=>{m.exports={};};
  const {ColdValuationPanel}=require("../src/components/ColdValuation.tsx");
  const markup=renderToStaticMarkup(createElement(ColdValuationPanel,{value:card}));
  assert.match(markup,/总数校验冲突.*420/);
  assert.match(markup,/同会话归因待核/);
  assert.match(markup,/href="https:\/\/directory.example\/listing"/);
  assert.doesNotMatch(markup,/收入（美元）<\/dt><dd>0/);
});
test("the same publisher and listing cannot receive credit in two cohorts",()=>{
  const rows=evidence();
  const q=coldValuationCard(report,rows).periods[0];
  assert.equal(q.sessions,7);
  assert.equal(q.revenue,7);
  assert.equal(q.rows[0].revenue,7);
  assert.equal(q.rows[0].auditState,"observed");
  assert.equal(q.auditState,"observed");
  assert.equal(q.registrationRate,1);
  assert.equal(q.purchaseRate,1);
  assert.equal(coldValuationCard(report,rows,new Set([listingUrl])).periods[0].revenue,null);
  assert.equal(coldValuationCard(report,rows.slice(1)).periods[0].revenue,null);
  for(const patch of [{placement:null},{landing:"/wrong"},{source:"other.example"},{medium:"(not set)"}]){
    const entries=evidence();
    for(const row of entries)Object.assign(row.payload.rows[0],patch);
    assert.equal(coldValuationCard(report,entries).periods[0].revenue,null);
  }
  const duplicate=structuredClone(report);
  duplicate.placements.push({...duplicate.placements[0]});
  assert.equal(coldValuationSchema.safeParse(duplicate).success,false);
});
test("the exact source grain must reconcile, including repeated publishers, explicit zero and missing rows",()=>{
  const data=structuredClone(report);
  const rows=evidence();
  const period=data.periods[0];
  period.sources[0].sessions=1;
  const conflict=coldValuationCard(data,rows).periods[0];
  assert.equal(conflict.sourceConflict,true);
  assert.equal(conflict.revenue,null);
  const extra="/blog/second";
  data.placements[0].targets.push(extra);
  period.sources[0].sessions=5;
  period.sources.push({...source,landing:extra,sessions:1},{...source,medium:"(not set)",sessions:1});
  Object.assign(rows[0].payload.rows[0],{landing:extra,target:"https://flatkey.ai"+extra});
  rows[1].payload.rows[0].medium="(not set)";
  const split=coldValuationCard(coldValuationSchema.parse(data),rows).periods[0];
  assert.deepEqual(split.rows.map(r=>r.sessions),[5,1,null]);
  assert.equal(split.revenue,6);
  assert.equal(split.auditState,"partial");
  const {ColdValuationPanel}=require("../src/components/ColdValuation.tsx");
  const markup=renderToStaticMarkup(createElement(ColdValuationPanel,{value:coldValuationCard(data,rows)}));
  assert.match(markup,/发布位会话 5/);
  assert.match(markup,/收入（美元）5/);
  period.sources.push({...period.sources[0]});
  assert.equal(coldValuationSchema.safeParse(data).success,false);
  period.sources=[{...source,sessions:0}];
  for(const row of rows)Object.assign(row.payload.rows[0],{source:"(direct)",channel:"Direct",medium:"(none)",target:null,placement:null});
  assert.equal(coldValuationCard(data,rows).periods[0].revenue,0);
  period.sources=[];
  assert.equal(coldValuationCard(data,rows).periods[0].revenue,null);
  assert.equal(coldValuationCard(data,rows).periods[0].missingPublishers[0].publisher,publisher);
  period.sources=[{...source,sessions:0}];
  rows[0].payload.rows[0].channel="Unassigned";
  assert.equal(coldValuationCard(data,rows).periods[0].revenue,null);
  period.unassigned=0;
  assert.equal(coldValuationCard(data,rows).periods[0].channelConflict,true);
});
test("a prior-window duplicate blocks both windows and unrelated targets stay independent",()=>{
  const days=evidence();
  const prior=structuredClone(days);
  for(const row of prior){
    row.date=row.payload.date=shiftDay(row.date,-7);
    row.payload.sourceSha256="b"+row.payload.sourceSha256.slice(1);
  }
  const card=coldValuationCard(report,[...days,...prior]);
  assert.deepEqual(card.periods.slice(0,2).map(p=>p.revenue),[null,null]);
  assert.equal(card.periods[0].duplicateDays.length,7);
  const {placementKey}=require("../src/lib/backlink-performance.ts");
  const other=new Set([placementKey(listingUrl,"https://flatkey.ai/another")]);
  assert.equal(coldValuationCard(report,days,other).periods[0].revenue,7);
});
test("the authenticated panel reads only a pinned valuation and never accepts a second write",async()=>{
  const Module=require("node:module"), original=Module._load;
  let stored=null;
  const db={seoReportVersion:{
    findFirst:async({where})=>stored && stored.kind===where.kind && (!where.id || where.id===stored.id) ? stored : null,
    createMany:async({data})=>{
      assert.equal(stored,null);
      stored=structuredClone(data[0]);
      return {count:1};
    }},
    seoWorkflowRecord:{findUnique:async()=>null},seoAnalyticsDay:{findMany:async()=>[]}};
  Module._load=function(name,...args){
    if(name==="server-only")return {};
    if(name==="@/lib/prisma"||name==="../prisma")return {prisma:db};
    if(name==="@/lib/services/cold-library")return {readColdLibrary:async()=>null};
    if(name==="@/lib/services/import-tokens")return {authenticateImportToken:async r=>r.headers.get("authorization")==="Bearer fixture"};
    if(name==="@/lib/seo-workflow-http")return {readWorkflowBody:r=>r.json(),workflowHeaders:{},
      authorizeWorkflow:async()=>({actor:"human",localPreview:false}),workflowErrorResponse:e=>{throw e}};
    return original.call(this,name,...args);
  };
  const env={...process.env};
  try{
    const {POST}=require("../src/app/api/seo/mcp/route.ts");
    const {GET}=require("../src/app/api/seo/cold-library/route.ts");
    process.env.DATABASE_URL="fixture";
    process.env.VERCEL_ENV="production";
    delete process.env.SEO_PLATFORM_SNAPSHOT_DIR;
    const call=async(name,args)=> {
      const url="https://example.test/api/seo/mcp"+(name.endsWith("record")?"?input=backlink-evidence":"");
      const body={jsonrpc:"2.0",id:1,method:"tools/call",params:{name:"seo_cold_valuation_"+name,arguments:args}};
      const response=await POST(new Request(url,{method:"POST",headers:{"content-type":"application/json",authorization:"Bearer fixture"},body:JSON.stringify(body)}));
      return (await response.json()).result;
    };
    const input={report,expectedRevision:0};
    const preview=(await call("record",input)).structuredContent;
    assert.equal(preview.status,"preview");
    assert.equal(stored,null);
    const save={...input,commit:true,expectedDigest:preview.digest};
    assert.equal((await call("record",{...save,expectedDigest:hash})).isError,true);
    assert.equal((await call("record",save)).structuredContent.write,true);
    assert.equal((await call("record",save)).structuredContent.write,false);
    assert.equal((await call("read",{cutoff})).structuredContent.record.digest,preview.digest);
    assert.equal((await call("record",{...input,report:{...report,sourceSha256:"b".repeat(64)}})).content[0].text,"revision_conflict");
    const url="https://example.test/api/seo/cold-library";
    const response=await GET(new Request(url));
    const data=await response.json();
    assert.equal(data.valuation.sourceSha256,hash);
    assert.equal(data.valuation.periods[0].revenue,null);
    assert.equal((await GET(new Request(url,{headers:{authorization:"Bearer fixture"}}))).status,403);
  }finally{
    Module._load=original;
    process.env=env;
  }
});
