const { test } = require("node:test");
const assert = require("node:assert/strict");
const Module = require("node:module");
require("./register-ui-modules.cjs");
const { measuredSnapshot, indexSnapshot, bestPositions } = require("../src/lib/ranking-overview.ts");
const { priorPeriods, approvedSnapshot, archivedSnapshot } = require("../src/lib/ranking-history.ts");
const url = "https://flatkey.ai/blog/sample", now = new Date("2026-12-24T04:00:00Z");
const periodKey = "2026-12-15", earlier = "2026-12-01", checkedAt = "2026-12-22T04:48:36.000Z";
const hit = { keyword: "GPU rental", country: "US", url, rank: 12, checkedAt };
const evidence = { ...hit, site: "flatkey.ai", source: "serp", exact: true, complete: true, captureState: "ranked",
  period: { periodKey, scope: "GROWTH_APPROVED" } };
const miss = { ...evidence, rank: null, url: null, captureState: "outside100" };

test("the latest SERP count cannot inherit earlier words or unrelated sources, markets and sites", () => {
  const older = { ...evidence, period: {periodKey:earlier}, keyword: "prior result", checkedAt: "2026-12-10T12:00:00Z" };
  const rows = [older, evidence, {...evidence, keyword: "other site", site:"rackrate.org"},
    {...evidence, keyword:"old index", source:"database"}, {...evidence, keyword:"search term", source:"gsc"},
    {...evidence, keyword:"Flat Key setup"}, {...evidence, keyword:"future", checkedAt:"2026-12-26T12:00:00Z"}];
  assert.deepEqual(measuredSnapshot(periodKey, rows, now).ranked, [hit]);
  assert.equal(measuredSnapshot(earlier, rows, now).ranked[0].keyword, older.keyword);
  assert.equal(measuredSnapshot(periodKey, [older], now), null);
  assert.equal(measuredSnapshot("2026-12-29", rows, now), null);
});

test("per-market recheck replaces the previous result, short pages without a hit stay unconfirmed", () => {
  const sample = measuredSnapshot(periodKey, [
    {...evidence, checkedAt:"2026-12-20T10:00:00Z"}, miss,
    {...miss, keyword:"uncertain", complete:false, captureState:"incomplete"},
    {...evidence, keyword:"query changed", exact:false}, {...evidence, keyword:"offsite", url:"https://notflatkey.ai"},
    {...evidence, keyword:"first", rank:1}, {...evidence, keyword:"last", rank:100},
    {...evidence, keyword:" FIRST ", rank:15}, {...evidence, keyword:"not an organic group", rank:3.5},
  ], now);
  assert.deepEqual(sample.ranked.map(r=>r.rank), [1,100]);
  assert.equal(sample.outside,1);
  assert.equal(sample.unconfirmed,4);
  assert.equal(sample.collectedAt,checkedAt);
});

test("supplementary captures count once per term with the winning rank, market, URL and date kept together",()=>{
  const best={...hit,rank:4,country:"ES",keyword:"ＧＰＵ  rental",url:url+"-es"};
  const sample=measuredSnapshot(periodKey,[evidence,{...evidence,...best,period:{periodKey,scope:"GROWTH_APPROVED_SUPPLEMENT"}}],now);
  assert.deepEqual(sample.ranked,[best]);
  assert.equal(sample.unconfirmed,0);
  assert.deepEqual(bestPositions([{...hit,rank:0},{...hit,rank:101},{...hit,url:"https://staging.flatkey.ai/a"}]),[]);
});
test("a Labs snapshot has independent totals and original index dates even for a term also measured in SERP",()=>{
  const obs={rawKeyword:hit.keyword, country:hit.country, url, rank:5, sourceSerpUpdatedAt:"2026-12-03T00:00:00Z",hostScope:"public_website"};
  const snapshot=indexSnapshot({complete:false,countries:[{country:"US",rawDistinctKeywords:2,collectedAt:checkedAt},
    {country:"BR",rawDistinctKeywords:null}],items:[{observations:[obs,{...obs,rawKeyword:"Flatkey"},{...obs,rawKeyword:"different term",sourceSerpUpdatedAt:null}]}]});
  assert.deepEqual(snapshot.ranked.find(r=>r.keyword===hit.keyword),{...hit,rank:5,checkedAt:obs.sourceSerpUpdatedAt});
  assert.equal(snapshot.ranked.length,2);
  assert.equal(snapshot.complete,false);
  assert.deepEqual(snapshot.markets,["US"]);
  assert.equal(indexSnapshot({countries:[]}),null);
  assert.equal(measuredSnapshot(periodKey,[evidence],now).ranked[0].rank,12);
});
test("archived periods preserve native matches, fixed-capture boundaries and gaps",()=>{
  assert.deepEqual(priorPeriods("2026-12-29"),["2026-10-20","2026-11-03","2026-11-17",earlier,periodKey]);
  assert.equal(priorPeriods("2027-12-28").length,11);
  const selected={...hit,site:"flatkey.ai"};
  const snapshot=archivedSnapshot({uniqueWords:3,excludedBrandWords:0,rawRuns:[{country:"US"}],words:[
    {disposition:"ranked",selected,observations:[selected]}, {disposition:"unknown_language",selected:null,observations:[]},
    {disposition:"outside100",selected:null,observations:[]}]});
  assert.deepEqual(snapshot.ranked,[hit]);
  assert.equal(snapshot.outside,1);
  assert.equal(snapshot.unconfirmed,1);
  assert.equal(approvedSnapshot({complete:false}),null);
  assert.deepEqual(approvedSnapshot({complete:true,pages:[hit,{...hit,rank:80}],countries:[{country:"US"}],
    latestCheckedAt:checkedAt,verifiedOutsideTop100:1,unresolvedKeywords:2}).ranked,[hit]);
});

test("the overview loads completed primary and supplemental ledgers, verifying query, task and target identity",async()=>{
  let sql;
  const base = {keyword:hit.keyword,region:"US",state:"COMPLETE",checkedAt:new Date(checkedAt),periodKey,
    queryKey:"US:en:gpu rental",providerTaskId:"task-1",targetsJson:[{siteDomain:"flatkey.ai",keyword:hit.keyword}],
    requestJson:{depth:100,device:"desktop",location_code:2840,language_code:"en"},
    normalizedJson:{checkedAt,keyword:hit.keyword,providerTaskId:"task-1",queryStatus:"EXACT",captureComplete:true,
      locationCode:2840,languageCode:"en",device:"desktop",rankingVerified:true,completeDepth:false,
      organicResults:[{rankGroup:12,url}]}};
  const rows=[base,{...base,targetsJson:[{siteDomain:"rackrate.org",keyword:hit.keyword}]},
    {...base,queryKey:"US:en:wrong term"}, {...base,providerTaskId:"other-id"},
    {...base,normalizedJson:{...base.normalizedJson,completeDepth:true,organicResults:[],organicCount:90}},
    {...base,normalizedJson:{...base.normalizedJson,completeDepth:true,organicResults:[],organicCount:100,coveredThroughRank:100}}];
  const load=Module._load;
  Module._load=function(name,parent,...args){
    if(name==="server-only") return {};
    if(name==="@/lib/prisma")return {prisma:{$queryRaw:async query=>{sql=query;return rows;}}};
    if(name==="./seo-workflow" && parent.filename.endsWith("/services/growth-workspace.ts"))return {};
    return load.call(this,name,parent,...args);
  };
  try {
    const {overviewSerpEvidence}=require("../src/lib/services/growth-workspace.ts");
    const results=await overviewSerpEvidence([earlier,periodKey]);
    assert(sql.values.includes("GROWTH_APPROVED") && sql.values.includes("GROWTH_APPROVED_SUPPLEMENT"));
    assert.match(sql.text,/r.status = 'COMPLETED'/);
    assert.equal(results.length,5);
    assert.deepEqual(results.map(r=>r.complete),[true,false,false,false,true]);
    assert.deepEqual(results.map(r=>r.captureState).slice(-2),["incomplete","outside100"]);
    assert.deepEqual(measuredSnapshot(periodKey,results,now).ranked,[hit]);
  } finally {Module._load=load;}
});

test("the initial dashboard uses measured rows only, including a blank when only the index exists",()=>{
  let current;
  const load=Module._load;
  Module._load=function(name,parent,...args){
    if(name==="./useSeoAnalytics")return {useOverviewRead:()=>({data:current})};
    if(name==="./SeoAnchor")return {SeoAnchor:"a"};
    if(name.endsWith(".module.css"))return {};
    return load.call(this,name,parent,...args);
  };
  try {
    const {OverviewRankings}=require("../src/components/OverviewRankings.tsx");
    const {renderToStaticMarkup}=require("react-dom/server");
    const React=require("react");
    const render=()=>renderToStaticMarkup(React.createElement(OverviewRankings));
    const serp=measuredSnapshot(periodKey,[evidence,{...miss,keyword:"checked miss"}],now);
    const database={...serp,basis:"index",ranked:[{...hit,keyword:"only indexed",rank:1}]};
    current={periods:[{periodKey:earlier,serp:null,database},{periodKey,serp,database}]};
    const html=render();
    assert.match(html,/aria-pressed="true">SERP 实测/);
    assert.match(html,/GPU rental/);
    assert.match(html,/2026-12-15 · 1 个词/);
    assert.match(html,/2026-12-01 · 暂无数据/);
    assert.doesNotMatch(html,/only indexed|全部来源|实测与索引|GSC/);
    current.periods[1].serp=null;
    assert.match(render(),/本期暂无SERP 实测记录/);
    assert.doesNotMatch(render(),/only indexed|<strong>0<\/strong>/);
  } finally {Module._load=load;}
});
