"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs");
const {gzipSync}=require("node:zlib"),{createHash}=require("node:crypto");
require("./register-ui-modules.cjs");require.extensions[".css"]=m=>{m.exports={};};
const {channelGroups,coldStartWeek,verifiedColdStart}=require("../src/lib/cluster-cold-start.ts");
const {parsePlatformPanel}=require("../src/lib/platform-snapshot.ts");
const {decodePanels}=require("../src/lib/services/platform-store.ts");
const {ClusterColdStart}=require("../src/components/ClusterColdStart.tsx");
const {renderToStaticMarkup}=require("react-dom/server"),{createElement}=require("react");
const day="2025-01-01",checkedAt="2025-01-01T03:01:42.000Z";
const week={today:day,start:"2024-12-27",end:"2025-01-02"};
function sample() {
 const sites=["rackrate.org","modelfit.cc","rougecue.org"].map(siteDomain=>({
  siteDomain,total:12,ready:1,pending:6,excluded:4,completed:1,
  groups:Object.entries(channelGroups).flatMap(([state,labels])=>
   labels.filter(reason=>reason!=="ambiguous" && reason!==(siteDomain==="rougecue.org"?"account":"safety")).map(reason=>({
    state,reason,count:1,lastObserved:state==="completed"?null:day,undated:state==="completed"?1:0,
   }))),
 }));
 return {schema:"cluster-cold-start-v1",mode:"daily",status:"verified",day,checkedAt,sites,releaseAllowed:false,sendAllowed:false,paidRequests:0};
}
const panel=clusterColdStart=>({kind:"knowledge",status:"partial",releaseAllowed:false,sourceDay:day,clusterColdStart});
const render=review=>renderToStaticMarkup(createElement(ClusterColdStart,{review}));
test("three-site aggregate renders dates, exclusions and accessible expandable counts without outbound controls",()=>{
 const data=sample();
 assert.ok(parsePlatformPanel(panel(data),"knowledge"));
 const review=coldStartWeek(data,day,week);
 assert.equal(review.nextDay,"2025-01-02");
 const html=render(review);
 assert.equal(html.match(/<details/g).length,3);
 for(const word of ["RackRate","RougeCue","ModelFit","渠道总数 12","已核免费 1","已有条目 1","每日核查","日期待核","专项审核","2024-12-31 19:01","2025-01-01 19:00","洛杉矶时间"]) assert.ok(html.includes(word),word);
 assert.doesNotMatch(html,/<a |href=|<button|<img|<form|JEV|Mochain/);
 assert.match(render(null),/暂无可核实/);
 assert.match(render(coldStartWeek(data,day,{...week,today:week.end})),/较早/);
 assert.equal(coldStartWeek(data,day,{...week,start:"2025-01-03",end:"2025-01-09",today:"2025-01-03"}),null);
 const early={...data,mode:"preview",checkedAt:"2025-01-01T01:00:00.000Z"};
 assert.equal(coldStartWeek(early,day,week).nextDay,day);
 assert.match(render(coldStartWeek(early,day,week)),/手动核查/);
});
test("rejects publisher data, unsafe flags, count drift, wrong days, incomplete runs or cross-domain rows",()=>{
 for(const edit of [d=>d.sites[0].publisher="private",d=>d.sites[1].groups[0].evidence="raw",
  d=>d.sites[1].siteDomain="rackrate.org",d=>d.sites[0].siteDomain="flatkey.ai",d=>d.sites[0].total++,
  d=>d.sites[0].groups[0].reason="fee",d=>d.sites[0].groups[0].lastObserved="2025-01-02",
  d=>d.sites[0].groups[0].undated=1,d=>d.sites.pop(),d=>d.sendAllowed=true,d=>d.paidRequests=1,
  d=>d.releaseAllowed=true,d=>d.status="partial",d=>d.checkedAt="2025-01-01T00:00:00.000Z"]){
   const data=sample();edit(data);assert.equal(parsePlatformPanel(panel(data),"knowledge"),null);
 }
 assert.equal(verifiedColdStart(sample(),"2024-12-31"),null);
 assert.equal(verifiedColdStart(sample(),day,Date.parse(checkedAt)-1),null);
});
test("a partial multi-module snapshot retains an older daily cold-start receipt without relabeling it",()=>{
 const data=sample(),old=structuredClone(data);
 assert.ok(parsePlatformPanel({...panel(data),sourceDay:'2025-01-02'},'knowledge'));
 assert.deepEqual(data,old);
 assert.equal(parsePlatformPanel({...panel(data),sourceDay:'2025-01-02',status:'complete'},'knowledge'),null);
 assert.equal(parsePlatformPanel({...panel(data),sourceDay:'2024-12-31'},'knowledge'),null);
 assert.equal(parsePlatformPanel({...panel(data),sourceDay:'2025-01-02'},'knowledge',Date.parse(checkedAt)-1),null);
});
test("the signed snapshot decoder permits exact safe daily cold start and coverage projections",()=>{
 const panels={},manifest={version:"platform-v3",day,generatedAt:checkedAt,panels:{},failures:[],releaseAllowed:false};
 for(const [kind,extra] of Object.entries({knowledge:{markets:[],clusterColdStart:sample()},competitors:{sources:[],opportunities:[]},
  retirements:{rows:[{redirectTarget:false}],externalCoverage:{source:"browser-reports",scope:"detected-links-only",day,ahrefsRows:1,ahrefsLinks:1,gscRows:1,gscLinks:1}}})){
  const meta={sourceDay:day,version:"v1",status:"partial",checkedAt};
  panels[kind]={...meta,kind,...extra,releaseAllowed:false,stats:{}};
  manifest.panels[kind]={...meta,hash:createHash("sha256").update(JSON.stringify(panels[kind])).digest("hex")};
 }
 assert.deepEqual(decodePanels(gzipSync(JSON.stringify({panels,manifest}))).panels,panels);
});
test("daily catalog covers all named workflows and the platform uses one global dropdown",()=>{
 const src=fs.readFileSync("src/components/DailySeoWorkItems.tsx","utf8");
 for(const keyword of ["DataForSEO","Prompt 导入预检","Prompt 导入后复查","集群站点免费冷启动","任务排期","60 个完整日","外部入链","清理内链","生产页实际返回 410"]) assert.ok(src.includes(keyword),keyword);
 const filters=fs.readFileSync("src/components/PlatformKnowledgePage.tsx","utf8");
 assert.doesNotMatch(filters,/<select[\s>]/i);
 assert.equal(filters.match(/<UiSelect /g).length,12);
 assert.match(filters, /<UiSelect aria-label="按设备状态筛选"/);
 assert.match(filters, /<UiSelect aria-label="分析结论"/);
 assert.match(filters, /<UiSelect aria-label="优化市场"/);
 for(const page of [src,fs.readFileSync("src/components/WorkDirectory.tsx","utf8")]){
   for(const text of ["1 个工具的 1 种语言页面","其他语种分批完成","全站每周最多新增 2 个独立工具","多语种研究和监测照常进行"]) assert.ok(page.includes(text),text);
 }
});
test("MCP manual channel accepts only complete private-to-aggregate projections and does not replace a later daily review",()=>{
 const {advanceSignal,signalSchema,readSignalArgs}=require("../src/lib/seo-signals.ts");
 const {latestColdStart}=require("../src/lib/cluster-cold-start.ts");
 const review={...sample(),mode:"preview",checkedAt:"2025-01-01T04:00:00.000Z"};
 const report={site:"flatkey.ai",channel:"cold-start",day,observedAt:review.checkedAt,releaseAllowed:false,
  source:"a".repeat(64),collection:"b".repeat(64),review};
 const now=new Date("2025-01-01T10:00:00.000Z");
 assert.ok(readSignalArgs.safeParse({day,channel:report.channel}).success);
 const rec=advanceSignal(null,{report,expectedRevision:0},now);
 assert.equal(advanceSignal(rec,{report,expectedRevision:0},now),rec);
 const daily=coldStartWeek(sample(),day,week);
 assert.equal(latestColdStart(daily,rec,week).mode,"preview");
 assert.equal(latestColdStart(null,rec,week).mode,"preview");
 const recent=coldStartWeek({...sample(),checkedAt:"2025-01-01T05:00:00.000Z"},day,week);
 assert.equal(latestColdStart(recent,rec,week),recent);
 assert.equal(latestColdStart(daily,null,week),daily);
 assert.equal(latestColdStart(null,rec,{...week,start:"2025-01-03",end:"2025-01-09",today:"2025-01-03"}),null);
 const markup=render(latestColdStart(null,rec,week));
 assert.match(markup,/手动核查/);
 assert.match(markup,/已有条目按目录记录统计/);
 assert.doesNotMatch(markup,/已有收录|href=|<form|<button/);
 for(const v of [{mode:"daily"},{status:"partial"},{sendAllowed:true},{paidRequests:1},{releaseAllowed:true},
   {day:"2024-12-31"},{checkedAt:"2025-01-01T04:02:00.000Z"},{sites:review.sites.slice(1)},
   {sites:review.sites.map((x,i)=>i?x:{...x,ready:x.ready+1})},
   {sites:review.sites.map((x,i)=>i?x:{...x,rows:[]})}]){
    assert(!signalSchema.safeParse({...report,review:{...review,...v}}).success);
 }
 const later="2025-01-01T04:01:00.000Z";
 const next={...report,source:"c".repeat(64),collection:"d".repeat(64),observedAt:later,review:{...review,checkedAt:later}};
 assert.equal(advanceSignal(rec,{expectedRevision:1,report:next},now).revision,2);
 for(const patch of [{...next,collection:report.collection},{...report,collection:next.collection,source:next.source}]){
   assert.throws(()=>advanceSignal(rec,{expectedRevision:1,report:patch},now),/source_conflict/);
 }
});
