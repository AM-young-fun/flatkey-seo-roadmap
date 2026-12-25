"use strict";
require("./register-ui-modules.cjs");
require.extensions[".css"]=m=>{m.exports={};};
const test=require("node:test"),assert=require("node:assert/strict");
const {createElement}=require("react");
const {renderToStaticMarkup}=require("react-dom/server");
const {moduleOverview,sections}=require("../src/lib/module-overview.ts");
const {ModuleTraffic,ModuleDetail}=require("../src/components/ModuleTraffic.tsx");
const {publicPathGroup}=require("../src/lib/module-traffic.ts");
const render=(C,props)=>renderToStaticMarkup(createElement(C,props));
const group=(group,events,micros=0)=>({group,events,micros});
const windows=["2026-12-17","2026-12-10"].map((start,i)=>({
 start,end:i?"2026-12-16":"2026-12-23",
 landing:{sessions:100,residual:1,buckets:{home:15,other:22,gpu:10,gpuContent:2,prompt:5,promptContent:3,api:12,apiContent:1,blog:15,tool:2,nonPublic:8,unassigned:2,unclassified:2}},
 organic:{events:3,payers:2,micros:20000001},all:{micros:25000000},
 peers:[{site:"example.org",sessions:0},{site:"other.org",sessions:null}]}));
const behavior={aligned:true,cutoff:windows[0].end,weeks:windows.map(({start,end})=>({start,end,
 signup:{events:7,users:6,paths:{modules:[group("api",3),group("ambiguous",2),group("home",1)],excluded:1}},
 purchase:{events:3,users:2,micros:20000001,paths:{modules:[group("api",1,1000001),group("otherCandidate",2,19000000)]}}}))};
test("all tabs share one exact LA period and partition events without joining sessions",()=>{
 const data=moduleOverview(windows,behavior);
 assert.equal(data.current.rows.find(r=>r.key==="api").revenue,1000001);
 assert.equal(data.current.rows.find(r=>r.key==="prompt").registrations,null);
 assert.equal(data.current.rows.find(r=>r.key==="api").sessions,13);
 assert.equal(data.current.rows.find(r=>r.key==="unassigned").registrations,3);
 assert.equal(data.current.signupUsers,6);
 for(const key of ["orders","revenue","registrations","sessions"])
   assert.equal(data.current.rows.reduce((n,r)=>n+(r[key]??0),key==="sessions"?1:0),data.current.total[key]);
 assert.equal(data.current.coverage,1);assert.equal(data.current.peerTotal,0);
});
test("unpaired weeks, changed purchase controls and legacy reports cannot lend registration to a module",()=>{
 for(const change of [b=>{b.aligned=false;},b=>{b.weeks[1].start="2025-01-01";},
    b=>{b.cutoff="2026-12-22";},b=>{b.weeks[0].purchase.micros++;}]){
  const other=structuredClone(behavior);change(other);
  const r=moduleOverview(windows,other).current;
  assert.equal(r.total.registrations,null);assert.equal(r.total.revenue,20000001);
  assert.ok(r.rows.every(row=>row.registrations===null&&row.revenue===null));
 }
 const old=structuredClone(behavior);delete old.weeks[0].signup.paths.modules;
 assert.equal(moduleOverview(windows,old).current.rows[0].registrations,null);
 assert.equal(moduleOverview(windows,old).current.total.registrations,7);
 const incomplete=structuredClone(windows);incomplete[0].landing=null;
 assert.equal(moduleOverview(incomplete,behavior).current.rows[1].sessions,null);
});
test("summary is the default and every detail is an accessible bounded panel",()=>{
 const html=render(ModuleTraffic,{windows,behavior});
 assert.equal((html.match(/role="tab"/g)||[]).length,sections.length);
 assert.equal((html.match(/aria-selected="true"/g)||[]).length,1);
 assert.match(html,/数据汇总/);assert.match(html,/自然搜索会话/);assert.match(html,/\$20.00/);
 for(const [section,label] of sections){
   assert.ok(html.includes(label));
   const detail=render(ModuleDetail,{windows,data:moduleOverview(windows,behavior),section});
   if(section==="peers"){assert.match(detail,/example.org/);assert.doesNotMatch(detail,/\$/);}
   else if(section==="unassigned")assert.match(detail,/跨域重名/);
   else assert.match(detail,/注册成功次数/);
 }
 assert.equal(render(ModuleTraffic,{windows:null}),"");
});
test("the event grouping reuses landing classification, failing closed on unsafe values",()=>{
 for(const [p,key] of [["/","home"],["/es/compute","gpu"],["/blog/b200-vs-a100","gpu"],["/tools/ai-api","api"],
  ["/pt/prompts","prompt"],["/pt/blog/prompts","prompt"],["/models/abc~2Fdef","api"],["/settings","unclassified"],["//a","unclassified"],["/pt?token","unclassified"]])
  assert.equal(publicPathGroup(p),key);
});
