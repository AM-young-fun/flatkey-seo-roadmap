"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const fs=require("node:fs"),path=require("node:path"),os=require("node:os"),crypto=require("node:crypto");
const {ctrProjection}=require("../scripts/seo-loop/ctr-projection.cjs");
require("./register-ui-modules.cjs");
require.extensions[".css"]=m=>{m.exports={};};
const {parsePlatformPanel}=require("../src/lib/platform-snapshot.ts");
const {Knowledge}=require("../src/components/PlatformKnowledgePage.tsx");
const {DailySeoWorkItems}=require("../src/components/DailySeoWorkItems.tsx");
const {createElement}=require("react"),{renderToStaticMarkup}=require("react-dom/server");
const {shiftDay}=require("../src/lib/seo-date-range.ts");
const hash=b=>crypto.createHash("sha256").update(b).digest("hex");
const day="2026-12-23",end=shiftDay(day,-2),start=shiftDay(end,-27);
const stamp=day+"T08:20:00.000Z";
const url="https://flatkey.ai/pt/blog/example";
const id="ctr-"+hash(JSON.stringify(["flatkey.ai",url])).slice(0,28);
const linked="seo-improve-growth-"+id.slice(4);
const panel=extra=>({kind:"knowledge",checkedAt:stamp,sourceDay:day,status:"partial",releaseAllowed:false,cutoff:end,final:end,...extra});
const parse=data=>parsePlatformPanel(data,"knowledge",Date.parse(day+"T09:01:20Z"));
const render=data=>renderToStaticMarkup(createElement(Knowledge,{data:parse(data),initial:{tab:"rules"}}));
function example(t) {
  const root=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),"ctr-read-")));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const folder=path.join(root,"manual",day);
  fs.mkdirSync(path.join(folder,"runs"),{recursive:true});
  fs.mkdirSync(path.join(root,"snapshots"));
  const row={url,id,language:"pt",country:"BR",state:"review",linkedTasks:{growth:[linked]},
    primary:{landing:url,country:"BR",start,end,rawQuery:"Preços de API",queryLanguage:"unknown",position:6.8,
      clicks:0,impressions:203,observedDays:16,source:"byPage.country.query"}};
  const common={version:"flatkey-ctr-v1",day,final:end,minimum:15,capacity:"flatkey_ctr_extra",
    claimAllowed:false,releaseAllowed:false,sendAllowed:false,issues:[]};
  const source={...common,queries:{"Preços de API":[]},candidates:[row],windows:{
    current:{start,end},prior:{start:shiftDay(start,-28),end:shiftDay(start,-1)}}};
  const snapshot=hash(JSON.stringify(source));
  fs.writeFileSync(path.join(root,"snapshots",snapshot+".json"),JSON.stringify(source));
  const report={...common,paidRequests:0,mode:"manual",snapshot,allQueries:1,allPages:1,verified:0,
    shortfall:15,focus:[id],queue:[{...row,status:"discovered",score:null}],blocked:[]};
  fs.writeFileSync(path.join(root,"state.json"),JSON.stringify({heads:{},deliveries:{},seenVersions:{}}));
  function seal(value){
    const body=JSON.stringify(value);
    fs.writeFileSync(path.join(folder,"latest.json"),body);
    fs.writeFileSync(path.join(folder,"runs",hash(body)+".json"),body);
  }
  seal(report);
  return {read:()=>ctrProjection(root,day,"manual"),folder,report,seal};
}
test("read-only CTR view retains the verbatim word, unknown language, original link, counts and task",t=>{
  const {read}=example(t),ctr=read();
  const data=panel({ctr});assert.ok(parse(data));
  const html=render(data);
  for(const text of ["Preços de API","页面 pt","原词 待核",url,linked,"0 / 203","16 / 28 天","0 / 15","0.00%"])assert.ok(html.includes(text),text);
  assert.doesNotMatch(html,/startDate|snapshotHash|deliveries|data\/2026/);
});
test("immutable CTR inputs prevent a candidate, partial source or retargeted query from becoming a delivery",t=>{
  const {report,read,folder,seal}=example(t);
  for(const patch of [{issues:["missing"]},{focus:[]},{verified:1,shortfall:14},{day:shiftDay(day,-1)},
    {sendAllowed:true},{queue:[{...report.queue[0],status:"passed",score:100}]},
    {queue:[{...report.queue[0],primary:{...report.queue[0].primary,rawQuery:"Another word"}}]}]){
    seal({...report,...patch});assert.throws(read);
  }
  seal(report);
  fs.appendFileSync(path.join(folder,"latest.json")," ");
  assert.throws(read);
});
test("only safe, internally consistent, market-bound CTR rows can enter a displayed snapshot",t=>{
  const ctr=example(t).read(),first=ctr.rows[0],replace=edit=>({...ctr,rows:[{...first,...edit}]});
  for(const patch of [{...ctr,start:end},{...ctr,target:14},{...ctr,eligible:2,pages:2,rows:[first,first]},
    {...ctr,releaseAllowed:true},replace({url:"https://flatkey.ai.evil.com/blog/x"}),replace({tasks:["unknown"]}),
    replace({query:"bad@example.net"}),replace({query:"sk-keyvalue1234"}),replace({query:"bad\nvalue"}),
    replace({state:"passed",score:89}),replace({language:"es"}),replace({queryLanguage:"ja"}),
    replace({days:29}),replace({score:90}),replace({clicks:1000}),replace({notes:"private"})])
    assert.equal(parse(panel({ctr:patch})),null);
});
test("reopened CTR reviews keep one validated task per lane with their exact page identity",t=>{
  const ctr=example(t).read(),first=ctr.rows[0];
  const delivery="seo-improve-delivery-"+id.slice(4)+"-590549f8fc2d8b41";
  const shape=tasks=>panel({ctr:{...ctr,rows:[{...first,tasks}]}});
  assert.ok(parse(shape([linked,delivery])));
  assert.ok(render(shape([linked,delivery])).includes(delivery));
  for(const tasks of [[linked,linked+"-0123456789abcdef"],[delivery.slice(0,-1)],[delivery+"a"],
    [delivery.replace(id.slice(4),"b".repeat(28))],[delivery+"/extra"],[delivery+"-0123456789abcdef"]])
    assert.equal(parse(shape(tasks)),null);
});
test("lab results, CrUX, actions and missing samples are rendered separately on all eight devices",()=>{
 const rows=["flatkey.ai","rackrate.org","modelfit.cc","rougecue.org"].flatMap(site=>["mobile","desktop"].map(device=>({
  site,device,lab:{source:"local",version:"13.6.0",score:87,lcp:2000,fcp:900,cls:.05,tbt:80},
  field:null,delta:null,actions:["scripts"],recurring:[]
 })));
 rows[0].field={scope:"url",lcp:2900,inp:280,cls:.11,fcp:2400,ttfb:1100};
 rows[1].field={scope:"origin",lcp:2500,inp:200,cls:.1,fcp:null,ttfb:null};
 const performance={day,checkedAt:stamp,rows};
 const html=render(panel({performance}));
 for(const phrase of ["2 / 8","当前网址 · 需改善","整个来源站 · 通过","2.9 s","280 ms","减少脚本开销","无可比数据"])assert.ok(html.includes(phrase),phrase);
 assert.equal(html.match(/暂无可核实样本/g).length,6);
 for(const patch of [{checkedAt:day+"T12:30:00Z"},{rows:rows.slice(1)},{rows:[rows[1],...rows.slice(1)]},
   {rows:[{...rows[0],actions:["retry"]},...rows.slice(1)]},{rows:[{...rows[0],recurring:["cls"]},...rows.slice(1)]}]){
   assert.equal(parse(panel({performance:{...performance,...patch}})),null);
 }
});
test("daily work catalog does not treat missing schedule evidence as an active task",()=>{
 const view=props=>renderToStaticMarkup(createElement(DailySeoWorkItems,props));
 const absent=view({});
 assert.match(absent,/含归档语言/);
 assert.doesNotMatch(absent,/归档语言博客和 301 目标页保留/);
 assert.match(absent,/清理内链.*保留文字.*复抓确认清零后执行 410/);
 assert.match(absent,/定时入口状态待核/);assert.doesNotMatch(absent,/已暂停/);
 const html=view({checkedDay:day,jobs:[{status:"verified",label:"检查"},{status:"paused",label:"暂停任务"}]});
 assert.match(html,/已暂停1项，包括暂停任务/);assert.equal(html.match(/<h3/g).length,38);
});
