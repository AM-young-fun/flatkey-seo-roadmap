const assert = require("node:assert/strict");
const { test } = require("node:test");
const Module = require("node:module");
require("./register-ui-modules.cjs");
const load = Module._load;
Module._load = function (name, ...args) {
  return name === "server-only" ? {} : load.call(this, name, ...args);
};
const { fetchOrganicPerformance } = require("../src/lib/services/ga4-organic-performance.ts");
const { organicPerformanceSchema, publicLandingPath } = require("../src/lib/organic-performance.ts");
Module._load = load;
const range = {start:"2026-11-01",end:"2026-11-07"};
const fields = values => values.map(value => ({ value:String(value) }));

function setup(t, change = () => {}) {
  process.env.SEO_GA4_ACCESS_TOKEN = "offline-only";
  process.env.SEO_GA4_PROPERTY_ID = "541304395";
  const requests = new Map();
  t.mock.method(globalThis, "fetch", async (url, options) => {
    assert.equal(url,"https://analyticsdata.googleapis.com/v1beta/properties/541304395:runReport");
    const query = JSON.parse(options.body);
    const dimensions = query.dimensions ?? [];
    const mode = query.metrics.length === 3 ? "payment" :
      (dimensions.length ? "path" : "whole") + (JSON.stringify(query).includes("sign_up") ? "Registrations" : "Users");
    requests.set(mode, query);
    const rows = {
      payment:[[null,3,5,45.25]],wholeUsers:[[null,40]],wholeRegistrations:[[null,10]],
      pathUsers:[["/blog/test",12],["/es/blog/test",6],["/login",55],["/blog/a?email=x",27],["/pricing",5]],
      pathRegistrations:[["/blog/test",3],["/es/blog/test",0],["/models/unmatched",7],["/billing",20]],
    }[mode];
    const report = {
      metadata:{timeZone:"America/Los_Angeles",currencyCode:"EUR"},
      dimensionHeaders:dimensions, metricHeaders:query.metrics, rowCount:rows.length,
      rows:rows.map(([path,...metrics])=>({dimensionValues:fields(path ? [path] : []), metricValues:fields(metrics)})),
    };
    change(mode,report);
    return Response.json(report);
  });
  return requests;
}

test("whole period, landing path and purchase reports retain their own production scope and distinct users", async t => {
  const requests = setup(t);
  const result = await fetchOrganicPerformance(range);
  assert.equal(requests.size,5);
  for (const [name,query] of requests) {
    assert.deepEqual(query.dateRanges,[{startDate:range.start,endDate:range.end}]);
    const filters=JSON.stringify(query.dimensionFilter);
    assert.match(filters,/sessionDefaultChannelGroup.*Organic Search/);
    assert.match(filters,/console.flatkey.ai/);
    assert.equal(filters.includes("router.flatkey.ai"),name==="payment");
    if(name.endsWith("Registrations"))assert.match(filters,/"sign_up","sign_up_success"/);
    if(name.startsWith("path"))assert.deepEqual(query.dimensions,[{name:"landingPage"}]);
  }
  assert.match(JSON.stringify(requests.get("payment").dimensionFilter),/"purchase"/);
  assert.equal(result.organicPeriod.registrationRate,0.25);
  const rounded = structuredClone(result);
  rounded.organicPeriod.registrationRate += Number.EPSILON;
  rounded.paths[0].registrationRate -= Number.EPSILON;
  assert.deepEqual(organicPerformanceSchema.parse(rounded),result);
  assert.equal(result.pathScope,"landingPage-across-entry-hosts-v1");
  assert.deepEqual(result.paths,[
    {path:"/blog/test",users:12,registrations:3,registrationRate:0.25},
    {path:"/es/blog/test",users:6,registrations:0,registrationRate:0},
    {path:"/pricing",users:5,registrations:null,registrationRate:null},
  ]);
  assert.deepEqual(result.payment,{payers:3,transactions:5,revenue:45.25,currency:"EUR"});
  assert.equal(organicPerformanceSchema.safeParse({...result,paths:[...result.paths,result.paths[0]]}).success,false);
  assert.equal(organicPerformanceSchema.safeParse({...result,paths:[{...result.paths[0],registrationRate:1}]}).success,false);
});

test("partial path conversion or suppressed revenue cannot erase other observations", async t => {
  setup(t,(mode,report)=>{
    if(mode==="pathRegistrations") report.metadata.subjectToThresholding=true;
    if(mode==="payment") delete report.metadata.currencyCode;
    if(mode==="wholeUsers") report.metadata.dataLossFromOtherRow=true;
  });
  const result=await fetchOrganicPerformance(range);
  assert.equal(result.organicPeriod,null);
  assert.equal(result.paths.length,3);
  assert.ok(result.paths.every(row=>row.registrations===null && row.registrationRate===null));
  assert.deepEqual(result.payment,{payers:3,transactions:5,revenue:null,currency:null});
});

test("malformed or unavailable reports do not invent zeroes, and ineligible ranges never issue requests", async t => {
  const requests=setup(t,(mode,report)=>{
    if(mode==="pathUsers") report.rowCount+=1;
    if(mode==="payment"){report.rows=[];report.rowCount=0;}
    if(mode==="wholeRegistrations") report.metadata.timeZone="UTC";
  });
  assert.equal(await fetchOrganicPerformance({...range,start:range.end}),null);
  assert.equal(await fetchOrganicPerformance({start:"2099-01-01",end:"2099-01-07"}),null);
  assert.equal(requests.size,0);
  assert.equal(await fetchOrganicPerformance(range),null);
});

test("public content paths preserve locales, rejecting credentials, private routes, encodings and identifiers",()=>{
  for(const path of ["/","/es","/models/abc-1.2","/blog/category/example","/pt/compute/prices/h200","/tools/chat-cost/"])
    assert.equal(publicLandingPath(path),true,path);
  for(const path of ["/billing","/user/me","/blog/login","/blog/redirect?session=x","//example.org","/blog/%40private","/blog/fk-ak-12345678",
    "/blog/abcdef0123456789abcdef","/blog/12345678901234","/tools/aa#token","/blog/session/private","/blog/../account","/blog/a@b.com"])
    assert.equal(publicLandingPath(path),false,path);
});

test("low-volume registered paths survive the capped public path list",async t=>{
  setup(t,(mode,report)=>{
    if(mode==="pathUsers") {
      for(let i=0;i<460;i++) report.rows.push({dimensionValues:fields(["/blog/example-"+i]),metricValues:fields([88])});
      report.rowCount=report.rows.length;
    }
  });
  const result=await fetchOrganicPerformance(range);
  assert.ok(result.paths.length<=400 && JSON.stringify(result.paths).length<=42001);
  assert.equal(result.paths.find(p=>p.path==="/blog/test").registrations,3);
});
