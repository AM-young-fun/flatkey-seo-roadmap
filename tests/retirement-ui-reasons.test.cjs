"use strict";
const test=require("node:test"), assert=require("node:assert/strict");
require("./register-ui-modules.cjs"); require.extensions[".css"]=m=>{m.exports={};};
const {lifecycleLists}=require("../src/lib/retirement-view.ts");
const {parsePlatformPanel}=require("../src/lib/platform-snapshot.ts");
const {Retirements}=require("../src/components/PlatformKnowledgePage.tsx");
const {renderToStaticMarkup}=require("react-dom/server"); const {createElement}=require("react");
test("410 rejects young tools, archived blogs and historical batches before rendering and counting",()=>{
 const data={kind:"retirements",window:{start:"2026-10-22",end:"2026-12-20"},
  rows:[
   {path:"/de/tools/amazon/product-search",language:"de",kind:"tool",views:0,age:5,inbound:0,internal:null,first:"2026-12-15",status:"protected",reason:"product"},
   {path:"/de/tools/amazon",language:"de",kind:"tool",views:0,age:5,inbound:0,internal:null,first:"2026-12-15",status:"pending",reason:"age"},
   {path:"/de/blog/glm-4-7-vs-claude-sonnet",language:"de",kind:"blog",views:0,age:90,inbound:0,internal:null,first:"2026-09-21",status:"pending",reason:"archived"},
   {path:"/de/blog/llm-gateway-beginner-guide",language:"de",kind:"blog",views:0,age:139,inbound:0,internal:2,first:"2026-08-03",status:"pending",reason:"archived"},
   {path:"/pt/tools/apollo",language:"pt",kind:"tool",views:1,age:5,inbound:0,internal:null,first:"2026-12-15",status:"protected",reason:"traffic"},
  ],candidates:[],productionChecks:[],batchPlans:[],batchPlan:{batches:[{items:[{path:"/pt/tools/apollo"}]}]},modelPhases:{},mergeObservations:{counts:{}}};
 const html=renderToStaticMarkup(createElement(Retirements,{data,initialTab:"410"}));
 assert.deepEqual(lifecycleLists(data)["410"],[]);
 assert.doesNotMatch(html,/amazon|apollo|glm-4-7|llm-gateway|未满 60 天|再观察/);
 assert.match(html,/共 0 条/);
 assert.equal(data.rows.length,5);
 assert.equal(data.batchPlan.batches[0].items.length,1);
});
const windowLA={start:"2026-10-22",end:"2026-12-20"};
const seed={path:"/tools/example",kind:"tool",language:"en",age:60,first:"2026-10-21",locked:false,redirectTarget:false,views:0,clicks:0,conversions:0,inbound:0,inboundVerified:true,internal:0,status:"eligible",reason:"stage"};
const report={source:"browser-reports",scope:"detected-links-only",day:"2026-12-22",ahrefsRows:139,ahrefsLinks:8891,gscRows:28,gscLinks:1939};
test("only admits mature zero-view URLs and keeps incomplete evidence separate from cleanup and staging",()=>{
 const check=(patch={},other={})=>lifecycleLists({kind:"retirements",window:windowLA,rows:[{...seed,...patch}],...other})["410"][0];
 for(const [delta,state,reason] of [
  [{},"eligible","stage"],[{impressions:123},"eligible","stage"],
  [{inbound:"unknown",internal:2},"pending","inbound"],[{internal:2,reason:"removeInternal",status:"pending"},"cleanup","removeInternal"],
  [{internal:"unknown"},"pending","internalUnknown"],[{conversions:null,internal:2},"pending","review"],
  [{clicks:null},"pending","review"]]) {
    const item=check(delta);assert.equal(item.state,state);assert.equal(item.reason,reason);
 }
 for(const delta of [{inbound:1},{views:null},{views:1},{clicks:1},{conversions:2},{locked:true},
  {redirectTarget:true},{age:59},{age:61},{first:null},{age:null},{first:"2026-10-22",age:59},
  {first:"2026-10-22",age:60},{reason:"redirect"},{reason:"inProgress"},{reason:"archived"},
  {path:"/de/blog/legacy",language:"de",kind:"blog"},{path:"/de/blog/legacy",language:"en",kind:"blog"},
  {status:"protected"},{status:"retired"}])assert.equal(check(delta),undefined,JSON.stringify(delta));
 assert.equal(check({}, {sourceDay:"2026-12-22",externalCoverage:report}).state,"eligible");
 assert.equal(check({}, {sourceDay:"2026-12-21"}),undefined);
 assert.equal(check({}, {sourceDay:"2026-12-26"}),undefined);
 assert.equal(check({inboundVerified:false}, {externalCoverage:report}).state,"pending");
 assert.equal(check({status:"pending",reason:"removeInternal",inboundVerified:true,internal:2}, {externalCoverage:report}).state,"cleanup");
 assert.equal(check({status:"pending",reason:"removeInternal",inboundVerified:false,internal:2}, {externalCoverage:report}).state,"pending");
 assert.equal(check({}, {window:{...windowLA,start:"2026-10-23"}}),undefined);

 const site={kind:"retirements",sourceDay:report.day,rows:[{...seed,status:"pending",reason:"inbound",inbound:0}],status:"partial",releaseAllowed:false,externalCoverage:report,window:windowLA};
 delete site.rows[0].inboundVerified;
 assert.ok(parsePlatformPanel(site,"retirements"));
 assert.equal(parsePlatformPanel({...site,rows:[{...seed,inbound:2,inboundVerified:true}]},"retirements"),null);
 assert.equal(parsePlatformPanel({...site,rows:[{...seed,inboundVerified:"true"}]},"retirements"),null);
 for(const fields of [{raw:"unsafe"},{day:"2020-01-01"},{scope:"assumed-full"},{gscLinks:null}])
   assert.equal(parsePlatformPanel({...site,externalCoverage:{...report,...fields}},"retirements"),null);
 const html=renderToStaticMarkup(createElement(Retirements,{data:site,initialTab:"410"}));
 assert.match(html,/外部入链 报表未检出/);assert.doesNotMatch(html,/外部入链 0/);
});
test("counts the union by path once and only treats current production 410 as processed",()=>{
 const path=seed.path,check={path,checkedAt:"2026-12-20T05:00:00Z",http:410};
 const data={kind:"retirements",rows:[seed,{...seed,path:"/blog/read",views:100,status:"protected",reason:"traffic"}],
  candidates:[seed],batchPlan:{batches:[{items:[seed]}]},window:windowLA,productionChecks:[check]};
 const paths=()=>lifecycleLists(data)["410"];
 assert.equal(paths().length,1);assert.equal(paths()[0].state,"effective");
 data.productionChecks.push({...check,http:200});
 assert.notEqual(paths()[0].state,"effective");
 data.productionChecks=[{...check,checkedAt:"2999-12-25T12:00:00Z"}];
 assert.notEqual(paths()[0].state,"effective");
 data.productionChecks=[];
 data.batchPlan.batches[0].items=[{...seed,evidence:check}];
 assert.notEqual(paths()[0].state,"effective");
 data.rows=[];
 data.candidates=[{path,locale:"en",ageDays:60,firstPublished:seed.first,gaViews:0,externalLinks:0,internalLinks:2,status:"pending"}];
 assert.deepEqual(paths(),[]);
});
test("a stale candidate or batch cannot fill current gaps or revive excluded rows; day 60 enters once",()=>{
 const data={kind:"retirements",window:windowLA,rows:[],candidates:[{path:seed.path,ageDays:60,firstPublished:seed.first,
  gaViews:0,gscClicks:0,conversions:0,externalLinks:0,internalLinks:0,status:"eligible",locale:"en"}],
  batchPlans:[{batches:[{items:[{...seed,decision:"410"}]}]}]};
 for(const patch of [{first:"2026-10-22",age:59},{views:1},{status:"protected"},{first:undefined},{age:undefined}]) {
  data.rows=[{...seed,...patch}];
  assert.deepEqual(lifecycleLists(data)["410"],[]);
 }
 data.rows=[{...seed,first:"2026-10-22",age:60}];
 data.window={start:"2026-10-23",end:"2026-12-21"};
 assert.equal(lifecycleLists(data)["410"].length,1);
 data.rows[0].conversions=undefined;
 assert.equal(lifecycleLists(data)["410"][0].state,"pending");
});
