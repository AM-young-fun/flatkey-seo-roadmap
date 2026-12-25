const {test}=require("node:test"),assert=require("node:assert/strict");
require("./register-ui-modules.cjs");
require.extensions[".css"] = m => { m.exports={}; };
const {parsePlatformPanel}=require("../src/lib/platform-snapshot.ts");
const {createElement}=require("react");
const {renderToStaticMarkup}=require("react-dom/server");
const {SiteSpeedCoverage,ToolCoverage}=require("../src/components/PlatformKnowledgePage.tsx");
const day="2026-12-25",at="2026-12-25T04:00:00.000Z";
const row={pages:3,mobile:2,desktop:1,paired:1,unresolved:1,failed:1,alerts:1,field:2,origin:1};
const siteSpeed={day,at,source:"a".repeat(64),status:"partial",reconciled:false,roots:4,total:row,
 pending:2,missing:[{path:"/es/blog/topic",locale:"es",mobile:"ok",desktop:"failed"}],
 sections:[{...row,name:"blog"}],locales:[{...row,name:"es"}],groups:1,retests:0,reopened:0,observing:0,verified:0};
const parse=(r,clock=Date.parse(at))=>parsePlatformPanel({kind:"knowledge",status:"partial",releaseAllowed:false,
  sourceDay:day,siteSpeed:r},"knowledge",clock);
test("knowledge accepts balanced counts and rejects hidden inputs, impossible coverage and future observations",()=>{
 assert.ok(parse(siteSpeed));
 assert.equal(parse(siteSpeed,Date.parse(at)-1),null);
 for(const patch of [{url:"private"},{status:"complete"},{source:"invalid"},{day:"2026-12-24"},
  {pending:0},{missing:[...siteSpeed.missing,...siteSpeed.missing]},
  ...["/admin/key","/a#x","/login","/user/profile","//host","/a?user=me","/a/12345678901"].map(path=>({missing:[{...siteSpeed.missing[0],path}]})),
  {total:{...row,paired:2}},{sections:[{...row,name:"secret"}]},{locales:[]},{locales:[...siteSpeed.locales,...siteSpeed.locales]}]){
   assert.equal(parse({...siteSpeed,...patch}),null);
 }
 for(const patch of [{paired:2},{unresolved:2},{field:3},{alerts:4},{failed:2}])
   assert.equal(parse({...siteSpeed,total:{...row,...patch},sections:[{...row,...patch,name:"blog"}],locales:[{...row,...patch,name:"en"}]}),null);
});
test("UI keeps subpage, device, and field coverage separate and identifies stale reports",()=>{
 const view=props=>renderToStaticMarkup(createElement(SiteSpeedCoverage,props));
 assert.match(view({day}),/等待核对/);
 const html=view({day,report:siteSpeed});
 for(const text of ["/es/blog/topic","检测失败","另有 1 条未列出","1 / 3 页","33.3%","手机已测","桌面已测","博客","ES","仅有整站样本","尚未核全"])assert.ok(html.includes(text));
 assert.doesNotMatch(html,/上次记录/);
 assert.match(view({day:"2026-12-26",report:siteSpeed}),/上次记录/);
});

test("strict weekly tool evidence covers exactly ten distinct locales without disclosing owner data",()=>{
 const rows="en zh es fr pt ru ja vi de id".split(" ").map(locale=>({locale,status:"blocked",reason:"original_query_language_missing"}));
 rows[0]={locale:"en",status:"available",reason:null};
 const item={path:"/tools/check",version:1,rows};
 const report={day,week:day,at,source:"b".repeat(64),items:[item]};
 const read=patch=>parsePlatformPanel({kind:"knowledge",status:"partial",releaseAllowed:false,
  sourceDay:day,toolLanguages:{...report,...patch}},"knowledge",Date.parse(at));
 assert.ok(read({}));
 const html=renderToStaticMarkup(createElement(ToolCoverage,{day,report}));
 for(const s of ["/tools/check","已验证 1 / 10","原始关键词语言待核","已验证可用"])assert.ok(html.includes(s));
 for(const patch of [{week:"2026-12-18"},{week:"2026-12-24"},{items:[item,item]},{items:[{...item,path:"/private/key"}]},
  {items:[{...item,rows:rows.slice(1)}]},{items:[{...item,rows:[rows[1],...rows.slice(1)]}]},
  {items:[{...item,rows:[{...rows[0],reason:"version_stale"},...rows.slice(1)]}]}]) assert.equal(read(patch),null);
});
