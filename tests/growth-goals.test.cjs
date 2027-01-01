"use strict";
const {test}=require("node:test");
const assert=require("node:assert/strict");
require("./register-ui-modules.cjs");
const React=require("react");
const {renderToStaticMarkup}=require("react-dom/server");
const {goalProgress}=require("../src/lib/growth-goals.ts");
const {signalSchema,advanceSignal,readSignalArgs}=require("../src/lib/seo-signals.ts");
const {shiftDay}=require("../src/lib/seo-date-range.ts");
require.extensions[".css"]=m=>{m.exports={}};
const {GrowthGoals}=require("../src/components/GrowthGoals.tsx");
const html=report=>renderToStaticMarkup(React.createElement(GrowthGoals,{report}));
const plan={
  day:"2028-03-01",observedAt:"2028-03-01T11:00:00Z",source:"a".repeat(64),site:"flatkey.ai",releaseAllowed:false,
  channel:"growth-goals",timezone:"America/Los_Angeles",property:"541304395",start:"2028-01-01",
  scope:"entry-session-start-organic+property-all-new-users-v1",
  months:[{end:"2028-01-31",organicSessions:200,newUsers:3100},{end:"2028-02-29",organicSessions:800,newUsers:6000}],
  readings:[],
};
const week=(end,value,quality="observed")=>({metric:"organicSessions",start:shiftDay(end,-6),end,value,quality,source:"b".repeat(64),at:"2028-03-01T10:00:00Z"});
const users=(end,value)=>({...week(end,value),metric:"newUsers",start:plan.start,source:"d".repeat(64)});
const view=(readings,end,periods=[])=>goalProgress(signalSchema.parse({...plan,readings}),{periods},end);
test("a private plan uses consecutive calendar months and only complete LA dates",()=>{
  assert.equal(readSignalArgs.safeParse({channel:plan.channel,day:plan.day}).success,true);
  const invalid=[
    {months:[plan.months[1]]},{months:[plan.months[0],plan.months[0]]},{months:[{...plan.months[0],end:"2028-01-30"}]},
    {property:"1"},{site:"rackrate.org"},{releaseAllowed:true},{scope:"total-users"},
    {readings:[{...week("2028-01-07",2),start:"2028-01-02"}]},
    {readings:[{...users("2028-01-09",2),start:"2028-01-08"}]},
    {readings:[users("2028-03-01",2)]},{readings:[users("2028-01-09",2),users("2028-01-09",3)]},
    {readings:[{...users("2028-02-29",2),at:"2028-03-01T07:59:00Z"}]},
  ];
  for(const bad of invalid)assert.equal(signalSchema.safeParse({...plan,...bad}).success,false);
});
test("no closed day is not zero, and pre-period traffic stays a reference",()=>{
  const r=view([week("2027-12-31",100),week("2027-12-24",150)],"2027-12-31");
  assert.equal(r.days,60);assert.equal(r.remaining,60);assert.equal(r.needed,null);assert.equal(r.acquired,null);
  assert.match(html(r),/2027\.12\.25 – 12\.31/);assert.match(html(r),/期初参考/);assert.match(html(r),/待首日结算/);
  assert.match(html(r),/12.5%/);assert.match(html(r),/-50 次/);
  assert.equal((html(r).match(/role="progressbar"/g)||[]).length,1);
});
test("whole-period users, no daily addition, planned pace starts at zero then follows milestones",()=>{
  const r=view([users("2028-01-31",2800),users("2028-02-01",3000)],"2028-02-01");
  assert.equal(r.planned,3200);assert.equal(r.acquired.value,3000);assert.equal(r.needed,108);
  assert.equal(r.remaining,28);assert.match(html(r),/落后 200 人/);
  const zero=view([users("2028-01-01",0),week("2028-01-01",0)],"2028-01-01");
  assert.equal(zero.planned,100);assert.equal(zero.needed,102);assert.match(html(zero),/>0%/);
});
test("exact weekly intervals take precedence over intraday, skip incomplete windows and do not compare nonadjacent weeks",()=>{
  const period=(start,end,value)=>({start,end,organicSessions:{value}});
  const r=view([week("2028-01-20",100,"intraday"),week("2028-01-12",99)],"2028-01-21",
    [period("2028-01-14","2028-01-20",125),period("2028-01-16","2028-01-21",365),period("2028-01-16","2028-01-22",880)]);
  assert.equal(r.traffic.value,125);assert.equal(r.priorTraffic,null);assert.match(html(r),/待更新/);
  assert.equal(view([],"2028-01-21").traffic,null);
});
test("a missing closing report cannot earn a final status or project stale pace",()=>{
  const r=view([week("2028-02-28",900),users("2028-02-28",5999)],"2028-03-03");
  assert.equal(r.remaining,0);assert.equal(r.needed,null);assert.equal(r.planned,null);
  assert.doesNotMatch(html(r),/已达成目标|全期已核验|落后计划/);
  assert.doesNotMatch(html(view([week("2028-02-29",820,"intraday")],"2028-03-02")),/已达成目标/);
});
test("cap progress bar but show excess, preserve final dates and reference values after close",()=>{
  const r=view([week("2028-02-29",900),users("2028-02-29",6000)],"2028-03-03");
  assert.equal(r.cutoff,"2028-02-29");assert.equal(r.milestones[1].sessionsAtEnd.value,900);
  assert.match(html(r),/112.5%/);assert.match(html(r),/aria-valuenow="800"/);
  assert.match(html(r),/已达成目标/);assert.match(html(r),/已截止/);
});
test("duplicates are idempotent, confirmed data cannot be removed or silently retargeted",()=>{
  const report={...plan,readings:[users("2028-02-20",41)]};
  const now=new Date("2028-03-01T11:01:00Z");
  const row=advanceSignal(null,{report,expectedRevision:0},now);
  assert.equal(advanceSignal(row,{report,expectedRevision:0},now),row);
  const submit=change=>advanceSignal(row,{report:{...report,...change,source:"f".repeat(64)},expectedRevision:1},now);
  assert.throws(()=>submit({readings:[]}),/source_conflict/);
  assert.throws(()=>submit({months:plan.months.slice(0,1),readings:[]}));
  assert.equal(submit({readings:[...report.readings,week("2028-02-22",18)]}).revision,2);
});
