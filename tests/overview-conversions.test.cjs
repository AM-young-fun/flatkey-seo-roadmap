const { test } = require("node:test");
const assert = require("node:assert/strict");
const Module = require("node:module");
require("./register-ui-modules.cjs");

const load = Module._load;
let saved = [], periods = [];
Module._load = function (name, parent, ...args) {
  if (name === "@/lib/prisma") return { prisma: { seoReportVersion: { findMany: async query => {
    assert.equal(query.where.siteDomain, "flatkey.ai");
    const rows = query.where.kind === "ORGANIC_PERIOD" ? periods : saved;
    if (rows === null) throw Error("archive_unavailable");
    return rows.map(payload => ({ payload }));
  } } } };
  return load.call(this, name, parent, ...args);
};
const { loadOverviewConversions } = require("../src/lib/services/overview-conversions.ts");
test.after(() => { Module._load = load; });
const range = { start:"2026-11-01", end:"2026-11-07" };
const report = {
  ...range, hostScope:"production-hosts-v1", version:1, siteDomain:"flatkey.ai", propertyId:"541304395",
  source:"google-api", timezone:"America/Los_Angeles", country:"all", scope:"session-organic-search",
  observedAt:"2026-11-08T09:00:00Z", distinctOverWholePeriod:true, complete:true, reasons:[],
  registrationMetric:"sign_up_or_legacy_distinct_users",
  rows:[{event:"sign_up",events:12,users:9}, {event:"purchase",events:8,users:5}, {event:"first_payment_completed",events:3,users:3}],
};
const read = (...rows) => {
  saved = rows;
  return loadOverviewConversions(false, range);
};

test("the seven-day business archive keeps organic users separate from payment event counts", async () => {
  const result = await read(report, {...report, scope:"all-channels", rows:[]});
  assert.deepEqual(result, {
    range, observedAt:report.observedAt, scope:report.scope, registrations:9, payers:5, purchases:8, firstPayers:3,
    revenue:null, currency:null, organicPeriod:null, transactions:null, paths:[],
  });
});

test("an absent purchase row is unknown, an observed zero is zero and a first-payment event never substitutes for purchase", async () => {
  const missing = await read({...report,rows:[report.rows[2]]});
  assert.equal(missing.firstPayers, 3);
  assert.equal(missing.payers, null);
  assert.equal(missing.purchases, null);
  assert.equal(missing.registrations, null);
  const zero = await read({...report,rows:[{event:"purchase", events:0, users:0}]});
  assert.equal(zero.payers, 0);
  assert.equal(zero.purchases, 0);
});

test("no daily, wrong scope, host, country, property, partial or unclosed records can supply period conversions", async () => {
  const invalid = [
    {scope:"all-channels"}, {hostScope:undefined}, {country:"US"}, {propertyId:"another"},
    {complete:false, reasons:["thresholding"]}, {distinctOverWholePeriod:false}, {observedAt:"2026-11-08T07:59:59Z"},
    {siteDomain:"another.site"}, {timezone:"UTC"}, {start:"2026-10-31"},
  ];
  for (const patch of invalid) assert.equal(await read({...report,...patch}), null);
  const daily = Array.from({length:7}, (_,i)=>({...report,start:"2026-11-0"+(i+1),end:"2026-11-0"+(i+1)}));
  assert.equal(await read(...daily), null);
  assert.equal(await loadOverviewConversions(false, {start:range.end, end:range.end}), null);
  assert.equal(await read(report, {...report, observedAt:"2026-11-08T10:00:00Z",complete:false}), null);
});

const period = {
  ...range, hostScope:"production-hosts-v1", siteDomain:"flatkey.ai", propertyId:"541304395", timezone:"America/Los_Angeles",
  source:"google-api", country:"all", scope:"session-organic-search", channelDimension:"sessionDefaultChannelGroup",
  registrationEvent:"sign_up_or_legacy_distinct_users", users:60, registrations:6, distinctOverWholePeriod:true,
  observedAt:"2026-11-08T09:00:00Z", complete:true, reasons:[],
};

test("registration rate uses only distinct users and registrations from the same entry-host period", async () => {
  periods = [period];
  const result = await read(report);
  assert.equal(result.registrations, 9);
  assert.deepEqual(result.organicPeriod, {users:60,registrations:6,registrationRate:0.1,
    registrationEvent:period.registrationEvent, observedAt:period.observedAt});
  periods = [{...period,users:0,registrations:0}];
  const zero = await read();
  assert.equal(zero.organicPeriod.users,0);
  assert.equal(zero.organicPeriod.registrationRate,null);
  periods = [{...period,registrations:0}];
  assert.equal((await read()).organicPeriod.registrationRate,0);
});

test("period coverage never drifts to a different week, host scope, market or incomplete report", async () => {
  for (const change of [{start:"2026-10-31"},{end:"2026-11-06"},{country:"US"},{hostScope:undefined},
    {scope:"all-channels"},{complete:false},{registrations:61},{users:null},{distinctOverWholePeriod:false},
    {propertyId:"other"},{timezone:"UTC"},{channelDimension:"firstUserPrimaryChannelGroup"}]) {
    periods=[{...period,...change}];
    assert.equal((await read(report)).organicPeriod,null);
  }
  periods=[period,{...period,observedAt:"2026-11-08T10:00:00Z",complete:false}];
  assert.equal(await read(),null);
});

test("an outage in one archive does not block independent measurements from the other", async () => {
  saved=null;
  periods=[period];
  const result = await loadOverviewConversions(false,range);
  assert.equal(result.organicPeriod.registrationRate,0.1);
  assert.equal(result.registrations,null);
  assert.equal(result.payers,null);
  assert.equal(result.observedAt,null);
  periods=null;
  assert.equal((await read(report)).payers,5);
  periods=[];
});

test("an independent optional read retains only exact-window measurements when a later business refresh lacks the extension", async () => {
  periods=[];
  const organicPeriod = {users:50,registrations:10,registrationRate:0.2,
    observedAt:report.observedAt, registrationEvent:report.registrationMetric};
  const paths = [{path:"/blog/testing",users:10,registrations:1,registrationRate:0.1}];
  const organicPerformance = {...range,observedAt:report.observedAt,pathScope:"landingPage-across-entry-hosts-v1",
    organicPeriod,paths,payment:{payers:5,transactions:7,revenue:112.5,currency:"USD"}};
  const result = await read({...report,organicPerformance},{...report,observedAt:"2026-11-09T09:00:00Z"});
  assert.deepEqual(result.organicPeriod,organicPeriod);
  assert.deepEqual(result.paths,paths);
  assert.deepEqual([result.payers,result.transactions,result.purchases,result.revenue,result.currency],[5,7,8,112.5,"USD"]);
  assert.equal(await read({...report,organicPerformance,scope:"all-channels"}),null);
  assert.equal(await read({...report,organicPerformance,country:"BR"}),null);
  assert.equal(await read({...report,organicPerformance,start:"2026-11-02"}),null);
});
