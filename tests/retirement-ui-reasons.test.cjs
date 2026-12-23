"use strict";
const test=require("node:test"), assert=require("node:assert/strict");
require("./register-ui-modules.cjs"); require.extensions[".css"]=m=>{m.exports={};};
const {lifecycleLists}=require("../src/lib/retirement-view.ts");
const {parsePlatformPanel}=require("../src/lib/platform-snapshot.ts");
const {Retirements}=require("../src/components/PlatformKnowledgePage.tsx");
const {renderToStaticMarkup}=require("react-dom/server"); const {createElement}=require("react");
test("410 rows show explicit retention reason, measurements, unknowns and next step",()=>{
 const data={kind:"retirements",window:{start:"2026-10-22",end:"2026-12-20"},
  rows:[
   {path:"/de/tools/amazon/product-search",language:"de",kind:"tool",views:0,age:5,inbound:0,internal:null,first:"2026-12-15",status:"protected",reason:"product"},
   {path:"/de/tools/amazon",language:"de",kind:"tool",views:0,age:5,inbound:0,internal:null,first:"2026-12-15",status:"pending",reason:"age"},
   {path:"/de/blog/glm-4-7-vs-claude-sonnet",language:"de",kind:"blog",views:0,age:90,inbound:0,internal:null,first:"2026-09-21",status:"pending",reason:"archived"},
   {path:"/de/blog/llm-gateway-beginner-guide",language:"de",kind:"blog",views:0,age:139,inbound:0,internal:2,first:"2026-08-03",status:"pending",reason:"archived"},
   {path:"/pt/tools/apollo",language:"pt",kind:"tool",views:1,age:5,inbound:0,internal:null,first:"2026-12-15",status:"protected",reason:"traffic"},
  ],candidates:[],productionChecks:[],batchPlans:[],batchPlan:{batches:[{items:[{path:"/pt/tools/apollo"}]}]},modelPhases:{},mergeObservations:{counts:{}}};
 const html=renderToStaticMarkup(createElement(Retirements,{data,initialTab:"410"}));
 for(const text of ["未满 60 天","再观察 55 天","该语种的历史博客只读","站内来源页 2","已有 1 次浏览","上线 5 天","上线 90 天","上线 139 天","外部入链 0","站内来源页 未知","下一步","2026-10-22 至 2026-12-20"]) assert.ok(html.includes(text),text);
 assert.equal(html.match(/再观察 55 天/g).length,2);
 assert.doesNotMatch(html,/保留原页|产品页|清理内链/);
 data.rows[0].first=null;
 assert.equal(lifecycleLists(data)["410"][0].state,"pending");
});
const windowLA={start:"2026-10-22",end:"2026-12-20"};
const seed={path:"/tools/example",kind:"tool",language:"en",age:60,first:"2026-10-21",views:0,clicks:null,inbound:0,internal:0,status:"eligible",reason:"stage"};
const report={source:"browser-reports",scope:"detected-links-only",day:"2026-12-22",ahrefsRows:139,ahrefsLinks:8891,gscRows:28,gscLinks:1939};
test("distinguishes traffic, verified external, unknown, internal cleanup, holds and staging",()=>{
 const check=(patch={},other={})=>lifecycleLists({kind:"retirements",window:windowLA,rows:[{...seed,...patch}],...other})["410"][0];
 for(const [delta,state,reason] of [
  [{},"eligible","stage"],[{inbound:1,internal:2},"protect","inbound"],[{views:null},"pending","views"],
  [{inbound:"unknown",internal:2},"pending","inbound"],[{internal:2},"cleanup","removeInternal"],
  [{internal:"unknown"},"pending","internalUnknown"],[{locked:true},"hold","inProgress"],
  [{redirectTarget:true},"hold","redirect"],[{age:59},"pending","age"],
  [{clicks:1},"protect","traffic"],[{conversions:2},"protect","traffic"],[{impressions:123},"eligible","stage"]]) {
    const item=check(delta);assert.equal(item.state,state);assert.equal(item.reason,reason);
 }
 assert.equal(check({}, {externalCoverage:report}).state,"eligible");
 assert.equal(check({inboundVerified:true}, {externalCoverage:report}).state,"eligible");
 assert.equal(check({status:"pending",reason:"removeInternal",inboundVerified:true,internal:2}, {externalCoverage:report}).state,"cleanup");
 assert.equal(check({status:"pending",reason:"removeInternal",internal:2}, {externalCoverage:report}).state,"pending");
 assert.equal(check({}, {window:{...windowLA,start:"2026-10-23"}}).reason,"window");
 assert.deepEqual(check({inbound:3}).title,"已发现 3 条外部入链");
 const site={kind:"retirements",sourceDay:report.day,rows:[{...seed,status:"pending",reason:"inbound"}],status:"partial",releaseAllowed:false,externalCoverage:report,window:windowLA};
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
 data.candidates=[{path,locale:"en",ageDays:60,firstPublished:seed.first,gaViews:0,externalLinks:0,internalLinks:2}];
 assert.equal(paths()[0].state,"cleanup");
});
