const assert = require("node:assert/strict");
const { test } = require("node:test");
const fs = require("node:fs"), path = require("node:path"), Module = require("node:module"), ts = require("typescript");
require("./register-ui-modules.cjs");
const { collectionHash, buildGrowthCollectionRequest } = require("../src/lib/growth-collection.ts");
const { serpTaskId, normalizeSerpAtExplicitMarket } = require("../src/lib/dataforseo-serp.ts");
const { growthTargetId } = require("../src/lib/growth-workspace.ts");
const live = require("../src/lib/growth-reviewed-results.ts");
const pin = "29236926b939dabc9da56b9e309c1095ba25ad49a0f0401b193cabeb2f9a539d";
const periodKey = "2026-12-15";
const input = (page = 0, hash = pin) => new URLSearchParams({
  reviewedResults: "1", periodKey, manifestHash: hash, page: String(page)
});
const request = params => new Request("https://seo.test/api/seo/growth/collection?" + params);

// Isolate test dependencies per module. The production pin stays active in
// live above. Only a second copy of the constants uses a synthetic snapshot.
function load(relative, stubs = {}, transform = x => x) {
  const filename = path.resolve(__dirname, "../src", relative);
  const m = new Module(filename, module);
  m.filename = filename;
  m.paths = module.paths;
  const lookup = m.require.bind(m);
  m.require = name => Object.hasOwn(stubs, name) ? stubs[name] : lookup(name);
  const source = transform(fs.readFileSync(filename, "utf8"));
  m._compile(ts.transpileModule(source, { compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true
  }}).outputText, filename);
  return m.exports;
}

const targets = [], pageEvidence = [];
const queries = Array.from({ length: 1675 }, (_, i) => {
  const keyword = "Data +% query " + String(i).padStart(4,"0");
  const country = "US", language = "en";
  const targetIds = (i < 5 ? ["flatkey.ai","rackrate.org"] : ["flatkey.ai"]).map(site => {
    const id = growthTargetId(site,keyword,country,language), keywordId = "kw-" + i;
    const url = "https://" + site + "/approved/" + i;
    targets.push({ id, site, keyword, keywordId, country, language, topicId: null, publishedUrls: [url] });
    pageEvidence.push({ targetId: id, site, keyword, keywordId, country, language, url,
      primarySource: "assignment", source: "member-inventory:" + site + ":" + keywordId });
    return id;
  });
  return { key: "US:en:" + keyword.toLowerCase(), keyword, country, language, targetIds, maxCostMicros: 6000 };
});
const manifest = { periodKey, periodDueAt:"2026-12-17T08:00:00.000Z", version:"growth-collection-v1",
  scopePolicy:"all-published-target-markets-v3", provider:"dataforseo_serp", device:"desktop", depth:100,
  configRevision:19, connectionVersion:3, maxCostMicros:10050000, primaryMarketOnly:true, pageLiveEvidenceComplete:true,
  preparedAt:"2026-12-22T03:58:50.783Z", expiresAt:"2026-12-23T03:58:50.783Z",
  queries, targets, pageEvidence, reused:[], held:[] };
const hash = manifest.hash = collectionHash(manifest);
const runId = "serp-growth-" + periodKey + "-" + hash.slice(0,16);
const taskIds = queries.map(q => serpTaskId(runId,q.key));
const paidIds = taskIds.slice(0,100);
const costReview = { actor:"human", approvedAt:"2026-12-22T04:28:33.514Z", manifestHash:hash,
  priorConfigRevision:19, configRevision:20, previousVersion:33, priorError:"COST_LIMIT_EXCEEDED",
  receiptHash:"b".repeat(64), remainingIdsHash:collectionHash(taskIds.slice(100).sort()),
  bookedMicros:660000, maxCostMicros:10110000, resolvePoisonedResults:false,
  paidCount:100, remainingCount:1575, paidIds };
const state = { id:periodKey, version:68, runId, manifest, costReview, approval:{
  actor:"human", approvedAt:"2026-12-22T03:59:50.919Z", manifestHash:hash, maxCostMicros:10050000
}};
const run = { id:runId, periodKey, scope:"GROWTH_APPROVED", cohortHash:hash, connectionVersion:3,
  queryCount:1675, targetCount:1680, estimatedCostMicros:10110000, reservedCostMicros:10110000,
  actualCostMicros:9850000, startedAt:new Date("2026-12-22T04:01:04.750Z"), completedAt:null,
  errorCode:null, status:"RUNNING", configJson:{ costReview, growthCollection:{
    recordKey:"growth-collection:"+periodKey, periodKey, manifestHash:hash
  }}};
const constants = load("lib/growth-cost-review.ts",{},source => source.replace(pin, hash));
const synthetic = load("lib/growth-reviewed-results.ts",{"./growth-cost-review":constants});
const byId = new Map(targets.map(t=>[t.id,t]));
function task(i, { depth = 3, hit = 0, site = "flatkey.ai", queued = false, corrected = false } = {}) {
  const q=queries[i], id=taskIds[i], providerTaskId="private-provider-"+i;
  const requestJson=buildGrowthCollectionRequest(q,id);
  if(i<100) delete requestJson.resolve_poisoned_results;
  const targetsJson=q.targetIds.map(ref=>{
    const t=byId.get(ref);
    return {siteDomain:t.site, keywordId:t.keywordId, keyword:t.keyword, targetUrls:t.publishedUrls};
  });
  const base={id,runId,queryKey:q.key,keyword:q.keyword,region:q.country,providerTaskId,requestJson,targetsJson,
    submittedAt:new Date(i<100?"2026-12-22T04:02:00Z":"2026-12-22T04:31:00Z"),
    lastPolledAt:new Date("2026-12-22T05:18:00Z"),costMicros:i<100?6600:6000};
  if(queued) return {...base,state:"QUEUED",checkedAt:null,normalizedJson:null,errorCode:"PROVIDER_NOT_READY"};
  const items = Array.from({length:depth},(_,n)=>({type:"organic",rank_group:n+1,rank_absolute:n+5,
    url:"https://"+(n+1===hit?site:"other.test")+"/entry/"+n}));
  const result = {keyword:q.keyword,type:"organic",location_code:2840,language_code:"en",se_domain:"google.com",
    datetime:"2026-12-22T05:16:00Z",items,...(corrected?{spell:{type:"showing_results_for",keyword:"different"}}:{})};
  const normalizedJson=normalizeSerpAtExplicitMarket({status_code:20000,tasks:[
    {status_code:20000,id:providerTaskId,data:requestJson,result:[result]}]},
    {providerTaskId,keyword:q.keyword,config:{device:"desktop",depth:100,languageCode:"en",locationCode:2840},
      searchDomain:"google.com"});
  return {...base,state:"COMPLETE",normalizedJson:JSON.parse(JSON.stringify(normalizedJson)),
    checkedAt:new Date(normalizedJson.checkedAt),errorCode:null};
}
const pageData = (i,t=task(i)) => {
  const q = queries[i];
  return synthetic.reviewedResultRows([q], q.targetIds.map(id=>byId.get(id)), [t], paidIds)[0];
};
function privateFieldsAbsent(value) {
  const text = JSON.stringify(value);
  assert.doesNotMatch(text,/private-provider-|other\.test|submissionRaw|rawResponse|providerTaskId|configJson|requestJson|paidIds/);
}
test("the private selector accepts only the exact December primary manifest and one canonical zero-based page",()=>{
  assert.equal(live.reviewedResultsPage(input()),0);
  assert.equal(live.reviewedResultsPage(input(16)),16);
  for(const bad of ["","-1","17","1.1","1e1","0 ","01","+0"]) assert.throws(()=>live.reviewedResultsPage(input(bad)));
  for(const [field,value] of [["periodKey","2026-12-01"],["reviewedResults","0"],["manifestHash",hash],
    ["supplement","1"],["scopeGaps","1"],["results","1"],["marketRequestId","other"],["limit","1000"]]) {
    const params=input(); params.set(field,value);
    assert.throws(()=>live.reviewedResultsPage(params));
  }
  for (const key of input().keys()) {
    const params=input(); params.append(key,params.get(key));
    assert.throws(()=>live.reviewedResultsPage(params));
    params.delete(key);
    assert.throws(()=>live.reviewedResultsPage(params));
  }
});
test("the real identity rejects synthetic data, including a forged pin",()=>{
  assert.throws(()=>live.reviewedTargetsPage(state,run,0));
  const originalRun="serp-growth-"+periodKey+"-"+pin.slice(0,16);
  assert.throws(()=>live.reviewedTargetsPage({...state,runId:originalRun,manifest:{...manifest,hash:pin}},
    {...run,id:originalRun,cohortHash:pin},0));
});
test("all 17 pages preserve exact manifest order, shared-site groups and the 75-query tail",()=>{
  const all=[],groups=[];
  for(let n=0;n<17;n++){
    const p=synthetic.reviewedTargetsPage(state,run,n);
    assert.equal(p.queries.length,n===16?75:100);
    all.push(...p.queries.map(q=>q.key));
    groups.push(...p.targets.map(t=>t.id));
  }
  assert.deepEqual(all,queries.map(q=>q.key));
  assert.equal(groups.length,1680);
  assert.equal(new Set(groups).size,1680);
  assert.deepEqual(new Set(groups),new Set(byId.keys()));
});
test("wrong scope, changed active ledger, altered approval or altered page evidence cannot be read as this run",()=>{
  for(const changes of [{scope:"GROWTH_APPROVED_SUPPLEMENT"},{id:"other"},{periodKey:"2026-12-01"},
    {cohortHash:"0".repeat(64)},{targetCount:1679},{queryCount:1674},{reservedCostMicros:10050000},
    {configJson:{...run.configJson,growthCollection:{...run.configJson.growthCollection,recordKey:"else"}}}]) {
    assert.throws(()=>synthetic.reviewedTargetsPage(state,{...run,...changes},0));
  }
  for(const changes of [{version:33},{runId:"wrong"},{approval:{...state.approval,actor:"collector"}},
    {costReview:{...costReview,remainingIdsHash:"1".repeat(64)}},{manifest:{...manifest,pageEvidence:[]}}]) {
    assert.throws(()=>synthetic.reviewedTargetsPage({...state,...changes},run,0));
  }
});
test("a short exact capture can rank one site without proving another site absent",()=>{
  const row=pageData(0,task(0,{hit:2}));
  assert.equal(row.exact,true);
  assert.equal(row.completeDepth,false);
  assert.equal(row.keyword,queries[0].keyword);
  assert.equal(row.targets.length,2);
  const [ours,peer]=row.targets;
  assert.equal(ours.outcome,"ranked");
  assert.deepEqual(ours.pages,[{url:"https://flatkey.ai/entry/1",rank:2}]);
  assert.equal(peer.outcome,"unconfirmed");
  assert.deepEqual(peer.pages,[]);
  privateFieldsAbsent(row);
});
test("a full exact organic depth is required for outside100, and position 100 is a hit",()=>{
  const short=pageData(105,task(105,{depth:99}));
  assert.equal(short.targets[0].outcome,"unconfirmed");
  const full=pageData(105,task(105,{depth:100}));
  assert.equal(full.targets[0].outcome,"outside100");
  assert.equal(full.completeDepth,true);
  assert.equal(pageData(105,task(105,{depth:100,hit:100})).targets[0].pages[0].rank,100);
  const corrected=pageData(105,task(105,{depth:100,hit:2,corrected:true}));
  assert.equal(corrected.exact,false);
  assert.equal(corrected.targets[0].outcome,"unconfirmed");
  assert.deepEqual(corrected.targets[0].pages,[]);
});
test("uncertain or malformed observations do not provide positive or negative evidence",()=>{
  const ok=task(104,{depth:100,hit:1});
  for(const change of [{rankingVerified:false},{captureComplete:false},{queryStatus:"AUTOCORRECTED"},
    {keyword:"other"},{locationCode:2724},{languageCode:"es"},{providerTaskId:"different"},
    {device:"mobile"}]) {
    const row=pageData(104,{...ok,normalizedJson:{...ok.normalizedJson,...change}});
    assert.equal(row.exact,false);
    assert.deepEqual(row.targets[0].pages,[]);
    assert.equal(row.targets[0].outcome,"unconfirmed");
  }
  const empty=task(104,{depth:99});
  empty.normalizedJson.completeDepth=true;
  assert.equal(pageData(104,empty).targets[0].outcome,"unconfirmed");
  assert.equal(pageData(104,task(104,{site:"flatkey.ai.other.test",hit:1})).targets[0].outcome,"unconfirmed");
});
test("queued task reports the saved diagnostic and timestamps without a synthetic rank or provider identifier",()=>{
  const t=task(1674,{queued:true}), row=pageData(1674,t);
  assert.equal(row.state,"QUEUED");
  assert.equal(row.errorCode,"PROVIDER_NOT_READY");
  assert.equal(new Date(row.submittedAt).toISOString(),t.submittedAt.toISOString());
  assert.equal(new Date(row.lastPolledAt).toISOString(),t.lastPolledAt.toISOString());
  assert.equal(row.checkedAt,null);
  assert.equal(row.exact,false);
  assert.equal(row.targets[0].outcome,"unconfirmed");
  assert.deepEqual(row.targets[0].pages,[]);
  privateFieldsAbsent(row);
});
test("diagnostics keep safe status codes and redact unrecognized provider text",()=>{
  const t=task(1674,{queued:true});
  for(const code of ["POLL_HTTP_429","POLL_INVALID_RECEIPT","POLL_RETRY_FREE","PROVIDER_NOT_READY"]) {
    assert.equal(pageData(1674,{...t,errorCode:code}).errorCode,code);
  }
  const redacted=pageData(1674,{...t,errorCode:"private-provider-1674 unexpected: https://other.test"});
  assert.equal(redacted.errorCode,"UNKNOWN_ERROR");
  privateFieldsAbsent(redacted);
});
test("malformed organic URLs, mismatched timestamps and incomplete position sets never prove absence",()=>{
  const base=task(107,{depth:100});
  for(const change of [{url:"bad-url"},{url:"https://flatkey.ai/",domain:"other.test"},
    {url:"https://user@flatkey.ai/",domain:"flatkey.ai"},{rankGroup:0},{rankGroup:101},{rankGroup:1}]) {
    const t=structuredClone(base);
    Object.assign(t.normalizedJson.organicResults.at(-1),change);
    assert.equal(pageData(107,t).targets[0].outcome,"unconfirmed");
  }
  const nonCanonical=structuredClone(base);
  Object.assign(nonCanonical.normalizedJson.organicResults[0],{url:"http://flatkey.ai/page",domain:"flatkey.ai"});
  assert.equal(pageData(107,nonCanonical).targets[0].outcome,"unconfirmed");
  for(const bad of [{state:"QUEUED"},{errorCode:"POLL_HTTP_429"},{checkedAt:new Date(0)},{checkedAt:null},
    {providerTaskId:null},{normalizedJson:null}]) {
    const row=pageData(107,{...base,...bad});
    assert.equal(row.exact,false);
    assert.equal(row.targets[0].outcome,"unconfirmed");
  }
});
test("missing, duplicate, moved or mismatched persisted tasks cannot cross manifest boundaries",()=>{
  const t=task(105), q=queries[105], tg=q.targetIds.map(id=>byId.get(id));
  for(const rows of [[],[t,t],[task(106)]]) assert.throws(()=>synthetic.reviewedResultRows([q],tg,rows,paidIds));
  for(const change of [{id:"wrong"},{runId:"other"},{region:"ES"},{keyword:q.keyword+"!"},
    {requestJson:{...t.requestJson,depth:10}},{targetsJson:[]},
    {requestJson:{...t.requestJson,resolve_poisoned_results:true}}]) {
    assert.throws(()=>pageData(105,{...t,...change}));
  }
  const legacy=task(105);delete legacy.requestJson.resolve_poisoned_results;
  assert.throws(()=>pageData(105,legacy));
});

test("the GET route authenticates before lookup and fails closed on ambiguous query parameters",async t=>{
  const effects=[];
  const forbidden=()=>{effects.push("external-or-write");throw new Error("unexpected side effect");};
  t.mock.method(globalThis,"fetch",forbidden);
  let analytics=false,saved=false;
  const pages=[];
  const endpoint=load("app/api/seo/growth/collection/route.ts",{
    "next/headers":{cookies:forbidden},
    "@/lib/auth":{},
    "@/lib/seo-analytics-access":{authorizeAnalyticsRead:async()=>analytics,
      privateAnalyticsHeaders:{"Cache-Control":"private, no-store"}},
    "@/lib/services/ranking-coverage-access":{authorizeSavedRankingCoverage:async()=>saved},
    "@/lib/ranking-import":{readImportJson:forbidden},
    "@/lib/services/serp-monitor":{resumeGrowthCollectionRun:forbidden},
    "@/lib/services/growth-market-completion":{completeGrowthMarkets:forbidden,readGrowthMarketCompletion:forbidden},
    "@/lib/services/growth-collection":{approveRemainingCost:forbidden,saveGrowthCollection:forbidden,
      loadGrowthCollection:forbidden,loadGrowthSupplementResults:forbidden,loadGrowthCollectionScopeGaps:forbidden},
    "@/lib/services/growth-reviewed-results":{loadGrowthReviewedResults:async page=>{
      if(page===12) {
        const { GrowthCollectionError }=require("../src/lib/growth-collection.ts");
        throw new GrowthCollectionError("reviewed_results_mismatch","reviewed_results_mismatch",409);
      }
      pages.push(page);
      return {periodKey,manifestHash:pin,page,rows:[],pageSize:100,pageCount:17,paidRequests:0};
    }}
  });
  assert.equal((await endpoint.GET(request(input()))).status,401);
  assert.deepEqual(pages,[]);
  saved=true;
  for(const params of [input(17),input(0,hash),new URLSearchParams(input()+"&supplement=1"),
    new URLSearchParams(input()+"&marketRequestId=other"),new URLSearchParams(input()+"&page=1")]) {
    assert.equal((await endpoint.GET(request(params))).status,400);
  }
  assert.deepEqual(pages,[]);
  for(const n of [0,16]){
    const res=await endpoint.GET(request(input(n)));
    assert.equal(res.status,200);
    assert.match(res.headers.get("cache-control"),/private.*no-store/);
    const result=await res.json();
    assert.equal(result.page,n);
    assert.equal(result.paidRequests,0);
    analytics=true;saved=false;
  }
  const mismatch=await endpoint.GET(request(input(12)));
  assert.equal(mismatch.status,409);
  assert.equal((await mismatch.json()).code,"reviewed_results_mismatch");
  assert.deepEqual(pages,[0,16]);
  assert.deepEqual(effects,[]);
});
test("service performs a bounded read of the last page, preserves manifest order and excludes provider data",async t=>{
  const operations=[];
  const forbidden=()=>{operations.push("write-or-network");throw new Error("unexpected side effect");};
  t.mock.method(globalThis,"fetch",forbidden);
  const selection=queries.slice(1600);
  const prisma={
    serpMonitorRun:{findUnique:async ({where})=>{
      operations.push("read-run");
      assert.deepEqual(where,{id:runId});
      return run;
    }},
    serpMonitorTask:{findMany:async ({where,select,take})=>{
      operations.push("read-page");
      assert.equal(where.runId,runId);
      assert.equal(take,selection.length);
      assert.deepEqual(where.queryKey.in,selection.map(q=>q.key));
      assert(!select.rawResponse&&!select.submissionRaw);
      return selection.map((_,i)=>task(1600+i,{queued:i===74})).reverse();
    }}
  };
  const service=load("lib/services/growth-reviewed-results.ts",{
    "server-only":{},
    "@/lib/prisma":{prisma},
    "@/lib/growth-cost-review":constants,
    "@/lib/growth-reviewed-results":synthetic,
    "@/lib/services/growth-collection":{readGrowthCollection:async period=>{
      operations.push("read-state");
      assert.equal(period,periodKey);
      return state;
    }}
  });
  const result=await service.loadGrowthReviewedResults(16);
  assert.equal(result.periodKey,periodKey);
  assert.equal(result.manifestHash,hash);
  assert.equal(result.run.id,runId);
  assert.equal(result.pageSize,100);
  assert.equal(result.pageCount,17);
  assert.equal(result.page,16);
  assert.equal(result.paidRequests,0);
  assert.deepEqual(result.rows.map(x=>x.queryKey),selection.map(q=>q.key));
  assert.equal(result.rows.at(-1).errorCode,"PROVIDER_NOT_READY");
  assert.deepEqual(operations.sort(),["read-page","read-run","read-state"]);
  privateFieldsAbsent(result);
});
