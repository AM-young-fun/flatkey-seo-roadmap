const {test}=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const ts=require("typescript");
require.extensions[".ts"]=(m,f)=>m._compile(ts.transpileModule(fs.readFileSync(f,"utf8"),{
  compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}
}).outputText,f);
const {changeBacklinkBook}=require("../src/lib/backlinks.ts");
const {classifyBacklink,inFocus,isTopTen}=require("../src/lib/backlink-scope.ts");
const url="https://flatkey.ai/es/blog/example";
const keyword="precio de prueba";
const example={keyword,url,basis:"source",sample:"Guía para estimar el coste."};
const add=(items,book={items:[]})=>changeBacklinkBook(book,{action:"addSpanishCore",items});
const audited={status:200,canonical:true,indexable:true,language:true,checkedAt:new Date().toISOString()};
const targets=add([example]).spanishCore.map(t=>({...t,landing:audited}));
const screening={origin:"skill",availability:"free",access:"direct",type:"directory",industry:"ai",
  destination:"deep",language:"both",draftLanguage:"es",exampleUrl:"https://publisher.example/sample",fit:"Test"};
const item={id:"free-example",name:"Sample",keyword:"PRECIO   DE prueba",targetUrl:url+"?utm_source=one",market:"ES",channel:"free",
  category:"token",contact:"form",pitch:"cost per token",draft:"Consulta nuestra guía en "+url+".",
  sourceUrl:"https://publisher.example/",profile:{method:"form",screening,evidenceUrl:"https://publisher.example/help",
    checkedAt:"2025-01-01",requirements:"test",turnaround:"unknown"}};
const check=(overrides={},rules={})=>classifyBacklink({...item,profile:{...item.profile,screening:{...screening,...rules}},...overrides},{targets});

test("private workspace additions cannot smuggle rankings, duplicate words, locales, or actions",()=>{
  assert.equal(targets.length,1);
  assert.equal(targets[0].market,"ES");
  assert.equal(targets[0].position,undefined);
  for (const bad of [{position:3},{stage:"approved"},{url:"https://flatkey.ai/es"},{url:"https://flatkey.ai/pt/test"},
    {url:"https://staging-website.flatkey.ai/es/test"},{url:url+"#test"},{url:url+"?utm_source=one"},{url:url+"/../../en/test"}])
    assert.throws(()=>add([{...example,...bad}]));
  assert.throws(()=>add([example,{...example,keyword:"PRECIO  DE PRUEBA"}]));
  assert.throws(()=>add([example],{items:[],spanishCore:targets}));
  const imported=changeBacklinkBook({items:[],spanishCore:targets},{action:"import",items:[item]});
  assert.deepEqual(imported.spanishCore,targets);
  assert.equal(imported.items.length,1);
});
test("Spanish matching requires the same market, full original word and real deep page",()=>{
  assert.equal(check().eligible,true);
  assert.equal(check({targetUrl:"https://flatkey.ai/"}).label,"品牌曝光");
  for(const bad of [{market:"BR"},{market:"GLOBAL"},{market:"US"},{targetUrl:url+"?model=other"},
    {keyword:keyword+"s"},{targetUrl:url+"-other"},{targetUrl:"https://flatkey.ai/pt/blog/example"},
    {draft:"Consulta https://flatkey.ai/blog/example"},{stage:"closed"},{category:"gpu"},{priceCents:1},{expenses:[{state:"pending"}]}])
    assert.equal(check(bad).eligible,false);
});
test("no unverified, sponsored, reciprocal or untranslated recommendation passes free review",()=>{
  for(const rules of [{origin:"rival"},{availability:"paid"},{availability:"reciprocal"},{availability:"unknown"},
    {industry:"other"},{destination:"home"},{destination:"product"},{language:"en"},{draftLanguage:"en"},{access:"unknown"},
    {type:"unknown"},{rel:"sponsored"},{fit:""},{indexing:"noindex"},{exampleUrl:undefined}])
    assert.equal(check({},rules).eligible,false);
  assert.equal(check({},{rel:"nofollow"}).eligible,true);
});
test("top-ten qualifier is independent from core, requires a receipt and excludes GPU",()=>{
  const ranked={...targets[0],core:false,token:false,position:10,checkedAt:"2026-12-10",period:"2026-12-01",evidenceId:"receipt"};
  assert.equal(inFocus(ranked),true);
  for(const bad of [{position:0},{position:11},{checkedAt:""},{evidenceId:""},{period:undefined}])
    assert.equal(isTopTen({...ranked,...bad}),false);
  assert.equal(inFocus({...ranked,keyword:"precio gpu"}),false);
  assert.equal(inFocus({...targets[0],market:"BR",language:"pt-BR",url:"https://flatkey.ai/pt/blog/example"}),true);
});

test("one outreach task may cover several exact same-page terms but only one source and one cost",()=>{
  const second={...targets[0],keyword:"otra consulta"};
  const scope={targets:[...targets,second,{...second,url:url+"-other",keyword:"otro tema"}]};
  const one={...item,relatedKeywords:[second.keyword]};
  const m=classifyBacklink(one,scope);
  assert.equal(m.eligible,true);
  assert.deepEqual(m.targets.map(t=>t.keyword),[keyword,second.keyword]);
  for(const relatedKeywords of [[keyword],["otro tema"],[second.keyword,second.keyword],["unknown"]])
    assert.equal(classifyBacklink({...one,relatedKeywords},scope).eligible,false);
  assert.equal(inFocus({...second,token:false}),true);
});

test("a competitor citation requires a stored exact page, matching market receipt and live source",()=>{
  const {bindComparisons}=require("../src/lib/backlink-scope.ts");
  const period="2026-12-01", checkedAt="2026-12-10T11:20:00.000Z", rival="https://rival.example/price";
  const pages=Array.from({length:10},(_,i)=>({position:i+1,url:i===3?rival:"https://rival.example/"+i}));
  const scope={targets:[{...targets[0],serp:{period,checkedAt,evidenceId:"a",pages}}]};
  const ref={...item,rivalUrl:rival,profile:{...item.profile,screening:{...screening,origin:"rival"}},
    competitor:{period,checkedAt,keyword,position:4,url:rival}};
  const example={url:item.sourceUrl,anchor:"Pricing",verified:true,rel:"nofollow"};
  const data={checkedAt,url:rival,sampled:3,exact:1,domains:1,sources:[example],note:"snapshot"};
  const compare=(patch={},prev={items:[]})=>changeBacklinkBook(prev,{action:"compare",period,items:[{...data,...patch}]},new Date("2026-12-16"));
  const stored=compare();
  assert.throws(()=>compare({checkedAt:"2020-12-01T00:00:00.000Z"}));
  assert.equal(stored.items.length,0);
  assert.equal(classifyBacklink(ref,scope).eligible,false);
  bindComparisons(scope,stored.comparisons);
  assert.equal(classifyBacklink(ref,scope).eligible,true);
  for (const bad of [{position:3},{period:"2026-12-15"},{keyword:"incorrect"},{url:rival+"/different"}])
    assert.equal(classifyBacklink({...ref,competitor:{...ref.competitor,...bad}},scope).eligible,false);
  assert.equal(classifyBacklink({...ref,sourceUrl:item.sourceUrl+"comment"},scope).eligible,false);
  for(const url of ["https://flatkey.ai/es/","https://www.rival.example","https://blog.rival.example/post","https://127.0.0.1"])
    assert.throws(()=>compare({sources:[{...example,url}]}));
  for(const err of [{sampled:0},{domains:0},{exact:0},{exact:2,sources:[example,{...example,url:"https://news.example/"}]}])
    assert.throws(()=>compare(err));
  const removed=compare({checkedAt:"2026-12-12T11:00:00.000Z",sources:[{...example,verified:false}]},stored);
  bindComparisons(scope,removed.comparisons);
  assert.equal(classifyBacklink(ref,scope).eligible,false);
});

test("independent tutorials linking a vendor homepage stay eligible, official authors and ad slots do not",()=>{
  const period="2026-12-01", checkedAt="2026-12-10T11:20:00.000Z", rival="https://vendor.example/";
  const sourceUrl="https://other-vendor.example/blog/tutorial";
  const ref={...item,sourceUrl,rivalUrl:rival,profile:{...item.profile,screening:{...screening,origin:"rival"}},
    competitor:{period,checkedAt,keyword,position:1,url:rival}};
  const editor={...ref,channel:"editorial",profile:undefined,contact:"https://other-vendor.example/contact"};
  const sample={url:sourceUrl,anchor:"Pricing",verified:true,rel:"nofollow"};
  const scopeFor=(patch={})=>({targets:[{...targets[0],serp:{period,checkedAt,evidenceId:"a",pages:[
    {position:1,url:rival,comparison:{sources:[{...sample,...patch}]}},
    {position:2,url:sourceUrl}, // A second ranking page can also be a genuine citation.
  ]}}]});
  for(const data of [{},{kind:"independent"}]){
    assert.equal(classifyBacklink(ref,scopeFor(data)).eligible,true);
    assert.equal(sourcePriority(editor,scopeFor(data)),"P0");
  }
  for(const data of [{kind:"ad"},{kind:"official"},{verified:false}]){
    assert.equal(classifyBacklink(ref,scopeFor(data)).eligible,false);
    assert.equal(sourcePriority(editor,scopeFor(data)),null);
  }
  for(const bad of ["https://docs.vendor.example/article","https://flatkey.ai/test","https://www.flatkey.ai./test","https://other-vendor.example/advertise"]){
    assert.equal(classifyBacklink({...ref,sourceUrl:bad},scopeFor({url:bad})).eligible,false);
    assert.equal(sourcePriority({...editor,sourceUrl:bad},scopeFor({url:bad})),null);
  }
  assert.equal(classifyBacklink(ref,scopeFor({rel:"nofollow sponsored"})).eligible,false);
  assert.equal(sourcePriority(editor,scopeFor({rel:"sponsored"})),"P0"); // A sponsored link does not establish an ad slot.
  assert.equal(sourcePriority({...editor,contact:"https://ads.vendor.example/buy"},scopeFor()),null);
  assert.equal(classifyBacklink({...item,sourceUrl},scopeFor({kind:"ad"})).eligible,false);
  assert.equal(classifyBacklink(item,scopeFor({kind:"ad"})).eligible,true); // Separate daily discovery.
  assert.equal(sourcePriority({...editor,competitor:{...ref.competitor,position:2}},scopeFor()),null);
});

test("old collectors preserve known exclusions on refresh without changing earlier samples",()=>{
  const period="2026-12-01", rival="https://vendor.example/guide";
  const source={url:item.sourceUrl,anchor:"test",rel:"nofollow",verified:true};
  const compare=(prev,day,s)=>changeBacklinkBook(prev,{action:"compare",period,items:[
    {url:rival,checkedAt:"2026-12-"+day+"T11:00:00.000Z",sampled:1,exact:1,domains:1,sources:[s],note:"test"},
  ]},new Date("2026-12-16"));
  const old=compare({items:[]},10,{...source,kind:"official"});
  const before=structuredClone(old);
  const latest=compare(old,11,source);
  assert.deepEqual(old,before);
  assert.equal(Object.values(latest.comparisons)[0].sources[0].kind,"official");
  assert.throws(()=>compare(old,12,{...source,kind:"unrecognized"}));
});

const {inCoverage,paidPriority,sourcePriority,captureRanks,retainRanks,landingIssue}=require("../src/lib/backlink-scope.ts");
test("free coverage includes both markets and GPU research, paid priority is the union of token core and real top ten",()=>{
  const core=targets[0],other={...core,token:false};
  const top={...other,core:false,position:10,period:"2026-12-01",checkedAt:"2026-12-10T10:00:00Z",evidenceId:"stored"};
  assert.equal(paidPriority(core),"P0");
  assert.equal(paidPriority(other),"P1");
  assert.equal(paidPriority(top),"P0");
  assert.equal(paidPriority({...top,position:11}),null);
  assert.equal(inFocus({...top,position:11}),true);
  assert.equal(inFocus({...top,position:20}),true);
  assert.equal(inFocus({...top,position:21}),false);
  assert.equal(paidPriority({...top,market:"US"}),null);
  const gpu={...top,keyword:"h100 rental"};
  assert.equal(inCoverage(gpu),true);
  assert.equal(inFocus(gpu),false);
  assert.equal(paidPriority(gpu),null);
  assert.equal(paidPriority({...other,url:"https://flatkey.ai/es/compute/gpus/h100"}),null);
  assert.equal(sourcePriority({...item,keyword:gpu.keyword},{targets:[gpu]}),null);
  assert.equal(sourcePriority({...item,channel:"sponsor"},{targets}),null);
  assert.equal(sourcePriority({...item,channel:"editorial"},{targets}),"P0");
  assert.equal(sourcePriority({...item,market:"GLOBAL"},{targets}),null);
  assert.equal(sourcePriority({...item,targetUrl:url+"/misc"},{targets}),null);
});
test("rollover preserves bindings, never promotes a past rank to a current receipt",()=>{
  const period="2026-12-01";
  const t={...targets[0],core:false,position:5,period,checkedAt:"2026-12-10T10:00:00Z",evidenceId:"receipt"};
  const saved=captureRanks({targets:[t,t,{...t,url:url+"-second"},{...t,period:"2026-11-17"}],period});
  assert.equal(saved.length,2);
  const later=retainRanks({targets:[],period:"2026-12-15"},saved);
  const history=later.targets[0];
  assert.equal(history.position,undefined);
  assert.equal(history.previousRank.position,5);
  assert.ok(inCoverage(history) && !isTopTen(history) && !inFocus(history));
  assert.equal(paidPriority(history),null);
  assert.equal(retainRanks({targets:[t]},saved).targets.length,2);
});
test("a misdirected canonical preserves priority but pauses new free and paid decisions",()=>{
  for(const bad of [{status:307},{canonical:false},{indexable:false},{language:false}]){
    const t={...targets[0],landing:{status:200,canonical:true,indexable:true,language:true,...bad}};
    assert.ok(landingIssue(t));
    assert.equal(paidPriority(t),"P0");
    assert.equal(sourcePriority(item,{targets:[t]}),null);
    assert.equal(classifyBacklink(item,{targets:[t]}).eligible,false);
  }
});

test("Spanish gateway bindings stay separate from Token pricing priority", () => {
  const { targetCategory } = require("../src/lib/backlink-scope.ts");
  const first = {...example, keyword:"gateway de IA", url:"https://flatkey.ai/es/gateway"};
  const second = {...example, keyword:"integración de api de ia", url:"https://flatkey.ai/es/blog/ai-api-gateway"};
  const rows = add([first, second, example]).spanishCore;
  assert.deepEqual(rows.map(targetCategory), ["gateway", "gateway", "token"]);
  assert.deepEqual(rows.map(paidPriority), ["P1", "P1", "P0"]);
  for (const invalid of [{...first,url:second.url}, {...example,url:first.url}, {...example,keyword:"ai gateway"}]) {
    assert.throws(() => add([invalid]));
  }
});

test("Google research is scoped to the verified market and period and never replaces a commercial receipt", () => {
  const { bindGoogleSnapshots } = require("../src/lib/backlink-scope.ts");
  const { supplementBook } = require("../src/lib/backlinks.ts");
  const period = "2026-12-01", now = new Date("2026-12-16T01:12:34Z");
  const target = add([{...example, keyword:"gateway de IA", url:"https://flatkey.ai/es/gateway"}]).spanishCore[0];
  const scope = {targets:[target],period};
  const item = {keyword:target.keyword,market:"ES",checkedAt:now.toISOString(),
    queryUrl:"https://www.google.es/search?q=gateway+de+IA&gl=es&hl=es&pws=0",
    pages:Array.from({length:10}, (_,i)=>({position:i+1, url:i ? "https://competitor.org/page/"+i : target.url}))};
  const change = {action:"supplement", period, items:[item]};
  const save = scope => supplementBook({items:[]},scope,change,now);
  const {googleSnapshots} = save(scope);
  const receipt = {checkedAt:now.toISOString(),period,evidenceId:"commercial",pages:item.pages};
  for (const other of [
    {...scope,targets:[{...target,serp:receipt}]}, {...scope,period:"2026-12-15"},
    {...scope,targets:[{...target,market:"US"}]}, {...scope,targets:[{...target,previousRank:{position:1}}]},
    {...scope,rankingReadFailed:true},
  ]) {
    assert.throws(()=>save(other));
    const copy = structuredClone(other);
    bindGoogleSnapshots(other,googleSnapshots);
    assert.deepEqual(other,copy);
  }
  bindGoogleSnapshots(scope,googleSnapshots);
  assert.equal(target.serp?.source,"google-free");
  assert.equal(target.serp?.queryUrl,item.queryUrl);
  assert.equal(isTopTen(target),false);
  assert.equal(paidPriority(target),"P1");
  assert.deepEqual(captureRanks(scope),[]);
});

test("comparison detail batches retain legacy evidence, merge exact URLs and permit same-time resume",()=>{
  const period="2026-12-01",url="https://rival.example/article",first="2026-12-03T12:00:00Z",second="2026-12-04T12:00:00Z";
  const sources=Array.from({length:97},(_,i)=>({url:"https://publisher.example/post/"+i,verified:true,anchor:"A",rel:"nofollow"}));
  const write=(book,rows,checkedAt=first,extra={})=>changeBacklinkBook(book,{action:"compare",period,items:[
    {url,checkedAt,sampled:102,exact:97,domains:1,sources:rows,note:"test",...extra},
  ]},new Date("2026-12-16"));
  const current=book=>Object.values(book.comparisons)[0].sources;
  const legacy=write({items:[]},sources.slice(0,5));
  current(legacy).forEach(s=>delete s.observedAt);
  const before=structuredClone(legacy);
  const partial=write(legacy,sources.slice(4,55));
  assert.equal(current(partial).length,55);
  assert.deepEqual(legacy,before);
  assert.equal(write(partial,sources.slice(4,55)),partial);
  const full=write(partial,sources.slice(55));
  assert.equal(current(full).length,97);
  assert.equal(write(full,sources),full);
  assert.throws(()=>write(full,[{...sources[0],verified:false}]));
  assert.throws(()=>write(full,[sources[0]],second,{exact:96}));
  assert.throws(()=>write(full,[sources[0]],second,{domains:2}));
  assert.throws(()=>write(full,[{...sources[0],url:"https://extra.example/"}]));
  const updated=write(full,[{...sources[0],verified:false}],second);
  assert.equal(current(updated)[0].verified,false);
  assert.equal(current(updated)[1].observedAt,first);
  const again=write(updated,[{...sources[1],anchor:"B"}],second);
  assert.equal(current(again)[1].anchor,"B");
  assert.equal(current(again)[1].observedAt,second);
  assert.equal(current(again).length,97);
  assert.throws(()=>write(again,sources,first));
});

test("no stale, absent, malformed or future landing check can authorize a new placement",()=>{
  for(const landing of [undefined,{}, {...audited,checkedAt:new Date(Date.now()-86401000).toISOString()},
    {...audited,checkedAt:new Date(Date.now()+100000).toISOString()},{...audited,canonical:"false"}]){
    const target={...targets[0],landing};
    assert.ok(landingIssue(target));
    assert.equal(classifyBacklink(item,{targets:[target]}).eligible,false);
    assert.equal(sourcePriority(item,{targets:[target]}),null);
  }
});
test("an old model-page placement stays historical for the planned blog keyword only",()=>{
  const url="https://flatkey.ai/models/deepseek-v4.1-1214-uncensored",market="US",keyword="uncensored llm api";
  const target={...targets[0],language:"en",market,url,keyword};
  assert.equal(inFocus(target),false);
  assert.equal(inFocus({...target,keyword:"deepseek v4.1 flash uncensored api"}),true);
  assert.equal(classifyBacklink({...item,market,targetUrl:url,keyword},{targets:[target]}).eligible,false);
  assert.equal(inFocus({...target,url:"https://flatkey.ai/blog/uncensored-llm-api"}),true);
});

test("Japanese target research binds the exact article and does not inherit quote or bilingual scope",()=>{
  const {backlinkPage,paidPriority,captureRanks}=require("../src/lib/backlink-scope.ts");
  const {canQuoteArticle}=require("../src/lib/backlink-types.ts");
  const {competitorHref}=require("../src/lib/backlink-library.ts");
  const jp={...targets[0],market:"JP",language:"ja",keyword:"gemini api モデル 一覧 料金",
    url:"https://flatkey.ai/ja/blog/gemini-api-pricing",period:"2026-12-15",position:4,checkedAt:"2026-12-20",evidenceId:"test"};
  const row={...item,market:"JP",keyword:jp.keyword,targetUrl:jp.url,draft:jp.url};
  const scope={period:jp.period,targets:[jp]};
  assert.equal(backlinkPage(jp.url).lang,"ja");assert.equal(inFocus(jp),true);
  assert.equal(paidPriority(jp),null);assert.equal(captureRanks(scope)[0].market,"JP");
  assert.equal(canQuoteArticle({...row,channel:"editorial",stage:"replied",sourceUrl:"https://publisher.example/story"}),false);
  assert.equal(new URL(competitorHref(row),"https://app.example").searchParams.get("country"),"JP");
  const check=(language,draftLanguage)=>classifyBacklink({...row,profile:{...row.profile,
    screening:{...screening,language,draftLanguage}}},scope);
  assert.equal(check("ja","ja").eligible,true);
  assert.equal(check("both","ja").eligible,false);
  assert.equal(check("ja","en").eligible,false);
  for(const patch of [{market:"BR"},{language:"pt-BR"},{url:"https://flatkey.ai/ja/"},{url:"https://flatkey.ai/pt/blog/x"}])
    assert.equal(inFocus({...jp,...patch}),false);
});
