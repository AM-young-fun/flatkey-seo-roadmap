require("./register-ui-modules.cjs");
const {test} = require("node:test");
const assert = require("node:assert/strict");
const {createHash} = require("node:crypto");
const {backlinkPerformance, backlinkSessionKind, backlinkRanges} = require("../src/lib/backlink-performance.ts");
const {shiftDay} = require("../src/lib/seo-date-range.ts");
const {TRAFFIC_SUMMARY_KIND} = require("../src/lib/seo-traffic-summary.ts");
const hash = value => createHash("sha256").update(value).digest("hex");
const now = new Date("2026-12-28T04:00:00Z");
const end = backlinkRanges(now)[0].current.end;
const target = "https://flatkey.ai/blog/prices";
const source = "https://publisher.example/post";
const live = {id:"test",market:"US",keyword:"api pricing",category:"other",channel:"editorial",stage:"live",
  targetUrl:target,sourceUrl:source,expenses:[],publication:{date:"2026-10-01",url:source,rel:"nofollow",anchor:"pricing"},
  history:[{label:"人工验收上线",at:"2026-10-02T03:00:00Z",note:"Verified"}]};
function evidence(n=28) {
  return Array.from({length:n},(_,i)=>{
    const date = shiftDay(end,i+1-n);
    const common = {date,property:"541304395",timezone:"America/Los_Angeles"};
    const observedAt = shiftDay(date,1)+"T12:00:00Z";
    const row = {proof:hash(date),channel:"Referral",source:"publisher.example",medium:"referral",campaign:null,
      landing:"/blog/prices",placement:source,target,registrations:i<7?1:0,purchases:0,revenueMicros:1000000};
    const sessions = {totalSessions:null,organicSessions:null};
    return [
      {kind:backlinkSessionKind,date,complete:true,payload:{...common,kind:backlinkSessionKind,site:"flatkey.ai",
        currency:"USD",scope:"all-flatkey-sessions",source:"browser-export",sourceSha256:hash("session"+date),
        sameSession:true,complete:true,observedAt,totalSessions:1,rows:[row]}},
      {kind:TRAFFIC_SUMMARY_KIND,date,complete:true,payload:{...common,kind:TRAFFIC_SUMMARY_KIND,
        site:{...sessions,totalRegistrations:null,organicRegistrations:null,totalSessions:{value:1,observedAt,sourceSha256:hash("total"+date)}},
        modules:{home:sessions,blog:sessions,models:sessions,gpu:sessions,prompts:sessions}}}
    ];
  }).flat();
}
const measure = (rows, item=live) => backlinkPerformance({items:[item]},now,rows);
const window = rows => measure(rows).comparisons[0].current;
test("placement-specific values and estimates require complete independent periods",()=>{
  const result = measure(evidence());
  assert.deepEqual(result.comparisons.map(c=>c.current.sessions),[7,14,28]);
  assert.equal(result.comparisons[2].prior.sessions,null);
  assert.equal(result.comparisons[2].delta.sessions,null);
  assert.equal(result.publishers[0].observation[2].share,1);
  assert.deepEqual(result.publishers[0].forecast.registrations,[0,28]);
  assert.deepEqual(result.publishers[0].forecast.purchases,[0,0]);
  assert.deepEqual(result.ranked,["test"]);
  assert.equal(result.publishers[0].auditState,"observed");
  const missing = measure(evidence().slice(2));
  assert.equal(missing.publishers[0].forecast,null);
  assert.deepEqual(missing.ranked,[]);
  assert.equal(missing.comparisons[0].current.sessions,7);
});
test("unknown source, medium, wrong landing and unassigned never become publisher conversions",()=>{
  for(const change of [{source:"other.example"},{medium:"(not set)"},{landing:null},{channel:"Unassigned"},{placement:null},{source:"rackrate.org"}]){
    const rows = evidence(7);
    Object.assign(rows[0].payload.rows[0],change);
    const result = window(rows);
    assert.equal(result.sessions,6);
    assert.equal(result.revenueMicros,6000000);
    assert.equal(result.unknown+result.unassigned,1);
    assert.equal(result.rows.find(r=>!r.attributed).publisher,null);
  }
});
test("duplicate, stale, incomplete and conflicting totals suppress claims",()=>{
  for(const mutate of [
    rows=>rows.push(rows[0]), rows=>rows.push(rows[1]),
    rows=>rows[0].payload.rows[0].proof=rows[2].payload.rows[0].proof,
    rows=>rows[0].payload.sourceSha256=rows[2].payload.sourceSha256,
    rows=>rows[1].payload.site.totalSessions.value=2,
    rows=>rows[0].payload.observedAt=rows[0].date+"T10:00:00Z",
    rows=>rows[0].payload.sourceSha256=rows[1].payload.site.totalSessions.sourceSha256,
    rows=>rows[0].complete=false,rows=>rows[0].payload.sameSession=false]){
    const rows=evidence(7);
    mutate(rows);
    const result=window(rows);
    assert.equal(result.sessions,null);
    assert.equal(result.share,null);
    assert.deepEqual(result.rows,[]);
  }
});
test("a candidate without a verified placement has no revenue or ranking",()=>{
  const result=measure(evidence(),{...live,stage:"candidate",history:[],publication:undefined});
  assert.equal(result.comparisons[0].current.sessions,null);
  assert.equal(result.publishers[0].forecast,null);
  assert.equal(result.publishers[0].auditState,"unknown");
  assert.deepEqual(result.ranked,[]);
});
test("missing conversion values stay unknown rather than zero",()=>{
  const rows=evidence();
  rows[0].payload.rows[0].revenueMicros=null;
  const result=measure(rows);
  assert.equal(result.publishers[0].forecast.revenueMicros,null);
  assert.equal(result.publishers[0].auditState,"partial");
  assert.deepEqual(result.ranked,[]);
});
