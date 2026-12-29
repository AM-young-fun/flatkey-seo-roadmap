"use strict";
require("./register-ui-modules.cjs");
const test=require("node:test"), assert=require("node:assert/strict");
const {advanceSignal,signalSchema,matchesBehaviorTraffic}=require("../src/lib/seo-signals.ts");
const {behaviorDisplay}=require("../src/lib/behavior-display.ts");
const {createElement}=require("react");
const {renderToStaticMarkup}=require("react-dom/server");
require.extensions[".css"]=m=>{m.exports={};};
const {BehaviorPanel}=require("../src/components/BehaviorPanel.tsx");
const at="2026-03-09T10:00:00Z";
const now=new Date("2026-03-09T10:45:00Z");
const base={day:"2026-03-09",cutoff:"2026-03-08",observedAt:at,site:"flatkey.ai",releaseAllowed:false,reportingZone:"America/Los_Angeles"};
const parent={...base,source:"a".repeat(64),channel:"module-traffic",windows:[
  {start:"2026-03-02",end:base.cutoff,organic:{events:2,payers:1,micros:10000001}},
  {start:"2026-02-23",end:"2026-03-01",organic:null}]};
function example(){
 const paths={events:4,excluded:1,buckets:{ambiguous:2,publicCandidate:1,otherCandidate:1,unknown:0},
   examples:[{route:"root",candidate:"ambiguous",events:2},{route:"pt",candidate:"publicCandidate",events:1}]};
 return {...base,channel:"behavior",scope:"flatkey-aggregate-behavior-v1",source:"b".repeat(64),gaSource:"c".repeat(64),
    trafficSource:parent.source,claritySource:"d".repeat(64),researchOnly:true,sessionJoin:false,
    attributedRegistrations:null,attributedRevenue:null,
    weeks:parent.windows.map(({start,end,organic})=>({start,end,signup:{users:3,events:5,micros:0,paths:structuredClone(paths)},
      purchase:organic&&{events:organic.events,users:organic.payers,micros:organic.micros,paths:null}})),
    checkout:{signupPosition:{events:5,missing:5},purchasePosition:{events:2,missing:2},
      steps:[{step:"pay_clicked",users:3,events:5,entries:[{entry:"offer_link",events:3,users:2},
         {entry:"signup_prompt",events:2,users:2}]}]},
    clarity:[{key:"site:wallet",at,sessions:8,botsExcluded:2,intent:null,friction:{quick:2,dead:1,rage:null},
      devices:[6,2,0],brazil:3},{key:"pt:sign-up",at,sessions:0,botsExcluded:0,intent:null,friction:null,devices:null,brazil:null}]};
}
const display=(record,traffic=parent)=>behaviorDisplay(record,traffic,"2026-03-02",base.cutoff);
const html=report=>renderToStaticMarkup(createElement(BehaviorPanel,{report}));
test("GA4 retains distinct users, independent action totals and anonymous examples across spring DST",()=>{
 const r=signalSchema.parse(example());
 assert.ok(matchesBehaviorTraffic(r,parent));
 const view=display(r);
 assert.equal(view.weeks[0].purchase.micros,10000001);
 assert.equal(view.checkout.steps[0].users,3);
 assert.equal(view.weeks[1].purchase,null);
 assert.equal(view.clarity[1].sessions,0);
 for(const h of [r.source,r.gaSource,parent.source,r.claritySource]) assert.ok(!JSON.stringify(view).includes(h));
 const page=html(view);
 for(const word of ["注册与付费入口","自然搜索","全渠道","跨域重名","注册后","钱包优惠链接","—","/pt","各入口","按官网入口查看","查看付款流程和各入口表现","核查着陆路径和跨域重名"])assert.ok(page.includes(word),word);
 assert.match(page,/<details[^>]*><summary>Clarity · 全渠道 · 每次查看时的过去 3 天<\/summary>洛杉矶时间/);
 assert.equal(page.match(/<details/g)?.length,1);
 assert.doesNotMatch(page,/根路径的注册成功事件从|钱包优惠链接记录了|未标记操作位置|各入口带来的收入仍待核实/);
 assert.equal(html(null),"");
});
test("wrong day, period or upstream figures cannot replace a matched pair",()=>{
 const v=example();
 assert.equal(behaviorDisplay(v,parent,"2026-03-03",base.cutoff),null);
 assert.equal(behaviorDisplay(v,parent,"2026-03-02","2026-03-09"),null);
 for(const edit of [t=>t.windows[0].organic.micros++,t=>t.windows[0].organic.payers++,t=>t.windows[0].organic.events++,
    t=>t.windows[0].start="2026-03-01",t=>t.source="e".repeat(64),t=>t.observedAt="2026-03-09T10:01:00Z",
    t=>t.day="2026-03-08",t=>t.cutoff="2026-03-07"]){
    const t=structuredClone(parent);edit(t);
    assert.equal(matchesBehaviorTraffic(v,t),false);
    const view=display(v,t);assert.equal(view.weeks.length,0);assert.equal(view.checkout,null);
    assert.ok(!html(view).includes("付款点击"));
 }
 assert.equal(display({...v,claritySource:null,clarity:[]},null),null);
});
test("Clarity only has no GA4 week, raw identity or made-up joins",()=>{
 const r=signalSchema.parse({...example(),gaSource:null,trafficSource:null,weeks:[],checkout:null});
 const view=display(r,null);
 assert.equal(view.weeks.length,0);assert.equal(view.clarity.length,2);
 assert.ok(html(view).includes("Clarity")&&!html(view).includes("自然搜索带来的注册"));
 assert.equal(behaviorDisplay(r,null,"2026-03-03",base.cutoff),null);
});
for (const [label,change] of Object.entries({
  "unknown country metadata":r=>r.clarity[0].city="private",
  "duplicate subset":r=>r.clarity.push(r.clarity[0]),
  "alternate country key":r=>r.clarity[0].key="asia:all",
  "future session":r=>r.clarity[0].at="2026-03-09T10:01:00Z",
  "wrong LA cut":r=>r.clarity[0].at="2026-03-09T06:59:00Z",
  "multiple devices":r=>r.clarity[0].devices[1]++,
  "over-counted region":r=>r.clarity[0].brazil=9,
  "fractional users":r=>r.weeks[0].signup.users=1.5,
  "time boundary":r=>r.weeks[1].end="2026-03-02",
  "click count too small":r=>r.checkout.steps[0].events--,
  "impossible user union":r=>r.checkout.steps[0].users=5,
  "double counted event":r=>r.checkout.steps.push(r.checkout.steps[0]),
  "double counted entry":r=>r.checkout.steps[0].entries[0].entry="signup_prompt",
  "unknown action":r=>r.checkout.steps[0].entries[0].entry="secret",
  "amount assigned to signup":r=>r.weeks[0].signup.micros=1,
  "raw path":r=>r.weeks[0].signup.paths.examples[0].route="/pt?token=private",
  "duplicate route":r=>r.weeks[0].signup.paths.examples[0].route="pt",
  "ambiguous overcount":r=>r.weeks[0].signup.paths.examples[0].events++,
  "unallocated difference":r=>r.weeks[0].signup.paths.excluded++,
  "lost host":r=>r.weeks[0].signup.paths.buckets.unknown++,
  "position conflict":r=>r.checkout.purchasePosition.events++,
  "session join":r=>r.sessionJoin=true,
  "fabricated CTA revenue":r=>r.attributedRevenue=1,
  "registration attribution":r=>r.attributedRegistrations=1,
  "business permission":r=>r.releaseAllowed=true,
  "same source":r=>r.gaSource=r.claritySource,
  "empty source":r=>r.gaSource=null
}))test("reject "+label,()=>{const r=example();change(r);assert.equal(signalSchema.safeParse(r).success,false);});
test("a frozen reading survives idempotent rechecks, stale or reduced evidence is rejected",()=>{
 const r=example(),v=advanceSignal(null,{report:r,expectedRevision:0},now);
 assert.strictEqual(advanceSignal(v,{report:r,expectedRevision:0},now),v);
 for(const edit of [n=>n.clarity.pop(),n=>n.clarity[0].brazil=2,n=>n.checkout.steps.pop(),
    n=>n.weeks[0].signup.paths=null,n=>n.weeks[0].signup.users--,n=>n.checkout=null]){
    const next=example();next.source="f".repeat(64);edit(next);
    assert.throws(()=>advanceSignal(v,{report:next,expectedRevision:1},now),/source_conflict/);
 }
 assert.throws(()=>advanceSignal(null,{report:r,expectedRevision:0},new Date("2026-03-09T09:59:59Z")),/invalid_date/);
 const next=example();
 next.source="f".repeat(64);next.observedAt="2026-03-09T10:01:00Z";next.clarity[0].at=next.observedAt;
 next.claritySource="e".repeat(64);next.clarity[0].brazil=2;
 assert.equal(advanceSignal(v,{report:next,expectedRevision:1},now).revision,2);
});
test("LA rollover retains yesterday only in a dated live module, never a wrong archive or an unrelated newer week",()=>{
 const {selectObservations}=require("../src/lib/behavior-display.ts");
 const row={parent,record:example()};
 const selected=selectObservations([row],"2026-03-03","2026-03-09",true);
 assert.equal(selected.parent.cutoff,base.cutoff);
 assert.equal(selected.behavior.weeks[0].start,parent.windows[0].start);
 for(const v of [selectObservations([row],"2026-03-03","2026-03-09",false),
    selectObservations([row],"2026-03-04","2026-03-10",true)]){
    assert.equal(v.parent,null);assert.equal(v.behavior,null);
 }
 const newest={...parent,cutoff:"2026-03-09",windows:[{start:"2026-03-03"},{}]};
 const updated=selectObservations([row,{parent:newest,record:null}],"2026-03-03","2026-03-09",true);
 assert.equal(updated.parent,newest);assert.equal(updated.behavior,null);
});

test("legacy path diagnostics may gain an anonymous breakdown once without changing totals",()=>{
 const old=example();
 const prior=advanceSignal(null,{expectedRevision:0,report:old},now);
 const extended=structuredClone(old);
 extended.source="e".repeat(64);
 for(const week of extended.weeks)week.signup.paths.modules=[
   {group:"ambiguous",events:2,micros:0},{group:"api",events:1,micros:0},{group:"otherCandidate",events:1,micros:0}];
 const upgrade=advanceSignal(prior,{expectedRevision:1,report:extended},now);
 assert.equal(upgrade.revision,2);
 assert.throws(()=>advanceSignal(upgrade,{expectedRevision:2,report:old},now),/source_conflict/);
 for(const fn of [
   w=>{w.signup.users=4;}, w=>{w.signup.paths.modules[0].group="home";},w=>{w.signup.paths.modules[2].micros=1;},
   w=>{w.signup.paths.modules[1].path="/";}, w=>{w.signup.paths.modules[1].events++;},
   w=>{w.signup.paths.modules[1].group="ambiguous";},w=>{delete w.signup.paths.modules;}
 ]){
   const bad=structuredClone(extended);fn(bad.weeks[0]);
   assert.throws(()=>advanceSignal(prior,{expectedRevision:1,report:bad},now));
 }
 const overwrite=structuredClone(extended);overwrite.source="f".repeat(64);overwrite.weeks[0].signup.paths.modules[1].group="blog";
 assert.throws(()=>advanceSignal(upgrade,{expectedRevision:2,report:overwrite},now),/source_conflict/);
});
