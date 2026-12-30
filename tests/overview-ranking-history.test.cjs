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
    {...evidence, keyword:"ai invoice reconciliation"}, {...evidence, keyword:"future", checkedAt:"2026-12-26T12:00:00Z"}];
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
    {country:"BR",rawDistinctKeywords:null}],excludedOwnBrandItems:[{observations:[{...obs,rawKeyword:"Flatkey"}]}],items:[{observations:[obs,{...obs,rawKeyword:"ai invoice reconciliation"},{...obs,rawKeyword:"different term",sourceSerpUpdatedAt:null}]}]});
  assert.deepEqual(snapshot.ranked.find(r=>r.keyword===hit.keyword),{...hit,rank:5,checkedAt:obs.sourceSerpUpdatedAt});
  assert.deepEqual(snapshot.ranked.map(r=>r.keyword).sort(), ["Flatkey","GPU rental","different term"]);
  assert.equal(snapshot.complete,false);
  assert.deepEqual(snapshot.markets,["US"]);
  assert.equal(indexSnapshot({countries:[]}),null);
  assert.equal(measuredSnapshot(periodKey,[evidence],now).ranked[0].rank,12);
});
test("archived periods preserve native matches, fixed-capture boundaries and gaps",()=>{
  assert.deepEqual(priorPeriods("2026-12-29"),["2026-11-03","2026-11-17",earlier,periodKey]);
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
    assert.ok(sql.values.includes("GROWTH_APPROVED_MOBILE"));
    assert.equal(results.length,5);
    assert.deepEqual(results.map(r=>r.complete),[true,false,false,false,true]);
    assert.deepEqual(results.map(r=>r.captureState).slice(-2),["incomplete","outside100"]);
    assert.deepEqual(measuredSnapshot(periodKey,results,now).ranked,[hit]);
    const phone={...base,scope:"GROWTH_APPROVED_MOBILE",
      requestJson:{...base.requestJson,device:"mobile",depth:150,os:"android",max_crawl_pages:15},
      normalizedJson:{...base.normalizedJson,device:"mobile",organicResults:[{rankGroup:6,url}]}};
    rows.splice(0,rows.length,base,phone,{...phone,requestJson:base.requestJson},{...phone,normalizedJson:base.normalizedJson});
    const split=await overviewSerpEvidence([periodKey]);
    assert.deepEqual(split.map(row=>row.exact),[true,true,false,false]);
    assert.deepEqual(measuredSnapshot(periodKey,split,now,"mobile").ranked,[{...hit,rank:6}]);
    assert.deepEqual(measuredSnapshot(periodKey,split,now).ranked,[hit]);
  } finally {Module._load=load;}
});

test("the dashboard shows one deduplicated ranking with measured and dated index rows and precise source labels",()=>{
  let current, pageRequest, query="", stateIndex=0,range=false;
  const load=Module._load;
  Module._load=function(name,parent,...args){
    if(name==="react" && parent?.filename.endsWith("OverviewRankings.tsx")){
      const React=load.call(this,name,parent,...args);
      return {...React,useState:initial=>React.useState(initial===false && range && ++stateIndex===3 ? true : initial===4 && range ? 2 : initial==="" && query && ++stateIndex===(range?4:2)?query:initial)};
    }
    if(name==="./useSeoAnalytics")return {useOverviewRead:url=>({data:url?.includes("rankEnd=")?(pageRequest=url,{
      metrics:{range:{start:"2026-12-16",end:"2026-12-22"},gaDays:7,gscDays:7,
        items:[{url:"https://flatkey.ai/blog/sample",sessions:39,clicks:12,impressions:130}]},
      paths:[{path:"/blog/sample",registrationRate:0.125}],
    }):current})};
    if(name==="./SeoAnchor")return {SeoAnchor:"a"};
    if(name.endsWith(".module.css"))return {};
    return load.call(this,name,parent,...args);
  };
  try {
    const {OverviewRankings}=require("../src/components/OverviewRankings.tsx");
    const {renderToStaticMarkup}=require("react-dom/server");
    const React=require("react");
    const render=()=>renderToStaticMarkup(React.createElement(OverviewRankings,{latestEnd:"2026-12-22"}));
    const serp=measuredSnapshot(periodKey,[evidence,{...miss,keyword:"checked miss"}],now);
    const database={...serp,basis:"index",ranked:[{...hit,keyword:"indexed rental",rank:1}]};
    current={periods:[{periodKey:earlier,serp:null,database:null},{periodKey,serp,database}]};
    const html=render();
    assert.match(html,/Google 桌面端/);
    assert.doesNotMatch(html,/aria-label="DataForSEO 排名来源"/);
    assert.doesNotMatch(html,/全榜|统计口径说明|排名来源/);
    assert.match(html,/所选 1 个排名页/);
    assert.match(html,/自然搜索会话<\/dt><dd>39/);
    assert.match(html,/注册率 12.50%/);
    assert.match(html,/点击 12.*展示 130/);
    assert.match(html,/DataForSEO · 2026-12-15/);
    assert.match(html,/role="combobox"[^>]*aria-label="品牌类型".*全部关键词/);
    assert.match(html,/role="combobox"[^>]*aria-label="明细排序".*综合表现/);
    assert.doesNotMatch(html,/<select\b/);
    assert.match(html,/GPU rental/);
    assert.match(html,/2026-12-15 · 2 个词/);
    assert.match(html,/2026-12-01 · 暂无数据/);
    assert.match(html,/indexed rental/);
    current.periods[1].serp=null;
    assert.match(render(),/indexed rental/);
    current.periods[1].database=null;
    assert.match(render(),/截至所选周无已保存的排名观测记录/);
    assert.doesNotMatch(render(),/indexed rental|<strong>0<\/strong>/);

    const snapshot=(ranks)=>({...serp,placements:[],complete:true,outside:0,unconfirmed:0,ranked:ranks.map(rank=>({...hit,rank,keyword:rank===1?"Flatkey":"GPU rental "+rank}))});
    current.periods[1].serp=snapshot([1,3,4,10,11,20,21,50,51,100]);
    const missing=render();
    assert.match(missing,/前 100 名<\/span><strong>10<\/strong>/);
    assert.doesNotMatch(missing,/%\)<\/span>|两期可比/);
    current.periods[0].serp=snapshot([4,11,21,51]);
    assert.doesNotMatch(render(),/-25\.0%|新进 3/);
    assert.match(render(),/<line [^>]*stroke-dasharray="5 4"/);
    current.periods[0].serp.outside=6;
    const text=render().replace(/<[^>]+>/g,"").replace(/\s+/g," ");
    for(const value of ["非品牌词前 10 名3较上期 +2 (+200.0%)","前 100 名10+6 (+150.0%)",
      "前 3 名2+2新进 2 · 减少 0前 10 名4+3 (+300.0%)新进 3 · 减少 0","前 20 名6+4 (+200.0%)","前 50 名8+5 (+166.7%)"]) {
      assert.ok(text.includes(value),value);
    }
    assert.doesNotMatch(text,/NaN|Infinity|两期可比/);
    assert.match(render(),/GPU rental 3<\/bdi>.*新进 · 上期未见/);
    assert.doesNotMatch(render(),/GPU rental 4<\/bdi><span[^>]*>新进/);
    current.periods[1].serp={...snapshot([]),outside:10};
    assert.match(render(),/前 100 名<\/span><strong>0<\/strong><small><span>-4<span> \(-100\.0%\)/);
    current.periods.splice(1,0,{periodKey:"2026-12-08",serp:null});
    assert.match(render(),/前 100 名<\/span><strong>0<\/strong>/);
    current.periods[2].serp=snapshot([1,3,4]);
    current.periods.push({periodKey:"2026-12-29",serp:null,database:null});
    const week={start:"2026-12-25",end:"2026-12-31"};
    const fallback=renderToStaticMarkup(React.createElement(OverviewRankings,{week}));
    assert.match(fallback,/2026-12-15.*所选周无数据/);
    assert.match(fallback,/前 100 名<\/span><strong>3<\/strong>/);
    assert.match(fallback,/2026-12-29 · 暂无数据[^>]*><span>12.29 · 无数据/);
    assert.doesNotMatch(fallback,/2026-12-29 · 暂无数据[^>]*><span style=/);
    assert.ok(fallback.indexOf("前 3 名")<fallback.indexOf("前 100 名"));
    assert.doesNotMatch(fallback,/<line /);
    const old=renderToStaticMarkup(React.createElement(OverviewRankings,{week:{start:"2026-12-04",end:"2026-12-10"}}));
    assert.doesNotMatch(old,/2026-12-15|2026-12-29/);
    const ahrefs={day:"2026-12-29",observedAt:"2026-12-29T06:19:46Z",
      rankings:[{...hit,keyword:"pricing",rank:2,updated:"12.22"},{...hit,keyword:"pricing",country:"ES",rank:4,updated:"12.23"}],
      metrics:{organicKeywords:1,top3OrganicKeywords:1}};
    const withPending=current;
    current=undefined;
    const loading=renderToStaticMarkup(React.createElement(OverviewRankings,{week,signals:{ahrefs}}));
    assert.match(loading,/正在读取已存排名/);
    assert.doesNotMatch(loading,/非品牌词前 10 名/);
    current=withPending;
    const previousRanks={observedAt:"2026-12-28T06:19:46Z",rankings:[{...hit,keyword:"former",rank:1,updated:"12.21"}]};
    const compared=renderToStaticMarkup(React.createElement(OverviewRankings,{week,signals:{ahrefs,previousRanks}}));
    assert.match(compared,/新增 1.*减少 1.*净变化 0/);
    assert.match(compared,/查看变动词.*pricing.*former/);
    const both=renderToStaticMarkup(React.createElement(OverviewRankings,{week,signals:{ahrefs}}));
    assert.doesNotMatch(both,/Ahrefs · 2026-12-28 · 2 条市场记录/);
    assert.doesNotMatch(both,/排名来源|统计口径说明|全榜/);
    assert.equal(both.match(/<bdi>pricing<\/bdi>/g).length,2);
    assert.match(both,/前 100 名<\/span><strong>4<\/strong>/);
    assert.match(both,/非品牌词前 10 名<\/span><strong>3<\/strong>/);
    assert.match(both,/DataForSEO · 2026-12-15（历史） · Ahrefs · 2026-12-28/);
    assert.doesNotMatch(both,/所选周无数据|较上期/);
    query="pricing";
    const search=renderToStaticMarkup(React.createElement(OverviewRankings,{week,signals:{ahrefs}}));
    assert.match(search,/前 100 名<\/span><strong>1<\/strong>/);
    assert.match(search,/1 个词 · 共 2 条/);
    assert.match(search,/2026-12-15 · 0 个词/);
    assert.doesNotMatch(search,/较上期|新进|2 条市场记录/);
    query="";
    current={periods:[]};
    const term="anthropic api key";
    const ranks={...ahrefs,rankings:[["VN",5],["DE",9],["JP",11]].map(([country,rank])=>({
      ...hit,keyword:term,country,rank,updated:"12.28",url:"https://flatkey.ai/"+country.toLowerCase()+"/blog/anthropic-api-key"}))};
    const byRange=()=>{
      stateIndex=0;
      return renderToStaticMarkup(React.createElement(OverviewRankings,{week,signals:{ahrefs:ranks}}));
    };
    query=term;
    range=true;
    for(const history of [[],[{periodKey,serp:snapshot([1,3,4])}]]){
      current={periods:history};
      const filtered=byRange();
      assert.match(filtered,/11–20 名<\/span><strong>1<\/strong>/);
      assert.match(filtered,/1 个词 · 共 1 条/);
      assert.match(filtered,/#11.*anthropic api key.*\/jp\/blog/);
      assert.doesNotMatch(filtered,/\/vn\/blog|\/de\/blog/);
    }
    current={periods:[]};
    range=false;
    query="";
    const only=renderToStaticMarkup(React.createElement(OverviewRankings,{week,signals:{ahrefs}}));
    assert.match(only,/前 100 名<\/span><strong>1<\/strong>/);
    assert.equal(only.match(/<bdi>pricing<\/bdi>/g).length,2);
    assert.match(only,/Ahrefs · 2026-12-28/);
    assert.doesNotMatch(only,/统计口径说明|全榜/);
    assert.doesNotMatch(only,/2026-12-29 记录/);
    assert.doesNotMatch(only,/DataForSEO|较上期|<line /);
    const readAhrefs = latestEnd => {
      pageRequest = undefined;
      renderToStaticMarkup(React.createElement(OverviewRankings,{week,signals:{ahrefs},latestEnd}));
      return pageRequest;
    };
    const pending=renderToStaticMarkup(React.createElement(OverviewRankings,{week,signals:{ahrefs},latestEnd:null}));
    assert.match(pending,/排名页数据待核/);
    assert.doesNotMatch(pending,/正在读取排名页数据/);
    assert.match(readAhrefs("2026-12-27"),/rankEnd=2026-12-27$/);
    assert.match(readAhrefs("2026-12-30"),/rankEnd=2026-12-28$/);
    assert.equal(readAhrefs(null),undefined);
  } finally {Module._load=load;}
});

test("only exact, short, unranked terms for the selected period and device enter the gap export",()=>{
  const gaps=[];
  const phone={...evidence,period:{periodKey,scope:"GROWTH_APPROVED_MOBILE"},rank:4,coveredThroughRank:80};
  const short={...miss,complete:false,captureState:"incomplete",coveredThroughRank:90};
  const desktop=[{...evidence,coveredThroughRank:74}, {...evidence,keyword:"Flat Key setup",rank:22},
    {...evidence,keyword:"OpenRouter API",rank:20}, {...short,keyword:"GPU price"},
    {...short,keyword:"GPU price",checkedAt:"2026-12-21T10:00:00.000Z",coveredThroughRank:22},
    {...short,keyword:"corrected",exact:false}, {...short,keyword:"invalid",coveredThroughRank:3.5},
    {...miss,keyword:"outside",coveredThroughRank:100}, {...short,keyword:"ai invoice reconciliation"},
    {...short,country:"ES"}];
  const rows=[...desktop,phone];
  const snapshot=measuredSnapshot(periodKey,rows,now,"desktop",gaps);
  assert.deepEqual(snapshot.ranked.map(r=>r.keyword),[hit.keyword,"OpenRouter API","Flat Key setup"]);
  assert.equal(snapshot.complete,false);
  assert.equal(snapshot.shortMisses,1);
  assert.equal(snapshot.fullDepth,1);
  assert.equal(snapshot.outside,1);
  assert.equal(snapshot.unconfirmed,3);
  assert.deepEqual(gaps,[{keyword:"GPU price",country:"US",checkedAt,covered:90}]);
  assert.equal(measuredSnapshot(periodKey,desktop,now,"mobile"),null);
  const mobile=measuredSnapshot(periodKey,rows,now,"mobile");
  assert.deepEqual(mobile.ranked,[{...hit,rank:4}]);
  assert.equal(mobile.shortMisses,0);
});
