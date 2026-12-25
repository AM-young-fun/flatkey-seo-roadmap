"use strict";
const {test}=require("node:test"), assert=require("node:assert/strict");
require("./register-ui-modules.cjs");
const {observationStamp, observationDay, billingMonthInLA, slotStamp, cadenceInLA, planDescription}=require("../src/lib/reporting-clock.ts");
const {automationDate}=require("../src/lib/seo-automation-schedule.ts");
test("display a qualified instant on its LA day, preserve source labels and reject ambiguous clocks",()=>{
  for(const fn of [observationStamp,automationDate]){
    assert.equal(fn("2026-12-25T07:59:00Z"),"2026-12-24 23:59");
    assert.equal(fn("2026-12-25T16:00:00+08:00"),"2026-12-25 00:00");
    assert.equal(fn("2026-06-25T15:00:00+08:00"),"2026-06-25 00:00");
    assert.equal(fn("2026-12-25"),"2026-12-25");
  }
  for(const unverified of ["2026-12-25 00:00","2026-12-25T00:00:00","2026-02-29","2026-04-31T00:00:00Z","invalid","",null,undefined]){
    assert.equal(observationStamp(unverified,"unknown"),"unknown");
    assert.equal(observationDay(unverified,"unknown"),"unknown");
  }
  assert.equal(observationDay("2026-12-25T04:15:00.000Z"),"2026-12-24");
  assert.equal(observationDay("2026-12-25"),"2026-12-25");
});
test("DST spring gap and fall overlap use the offset at the exact instant",()=>{
  for(const [time,shown] of [
    ["2026-03-08T09:59:59.999Z","2026-03-08 01:59"],["2026-03-08T10:00:00Z","2026-03-08 03:00"],
    ["2026-11-01T08:50:00Z","2026-11-01 01:50"],["2026-11-01T09:05:00Z","2026-11-01 01:05"]
  ]) assert.equal(observationStamp(time),shown);
  assert.equal(slotStamp("2026-03-08","17:59"),"2026-03-08 01:59");
  assert.equal(slotStamp("2026-03-08","18:00"),"2026-03-08 03:00");
});
test("original business slots can fall on both sides of LA midnight",()=>{
  const winter="2026-12-25", summer="2026-07-01";
  assert.equal(cadenceInLA("每天 11:00",winter),"每天 19:00");
  assert.equal(cadenceInLA("每天 11:00",summer),"每天 20:00");
  assert.equal(cadenceInLA("工作日 10:15、12:15、16:15、20:15",winter),"工作日前一天 18:15、20:15、工作日 00:15、04:15");
  assert.equal(cadenceInLA("周四 16:30、17:30，周五 11:00",winter),"周四 00:30、01:30，周四 19:00");
  assert.equal(cadenceInLA("周四 14:20",summer),"周三 23:20");
  assert.equal(cadenceInLA("周三 15:00",summer),"周三 00:00");
  assert.equal(cadenceInLA("周三 15:00",winter),"周二 23:00");
  assert.equal(cadenceInLA("隔周周四 16:00",winter),"隔周周四 00:00");
  assert.equal(cadenceInLA("每月首个工作日 10:45",winter),"每月首个工作日前一天 18:45");
  assert.equal(cadenceInLA("工作日 10:15–23:55，每 5 分钟检查及续跑",winter),"工作日前一天 18:15–工作日 07:55，每 5 分钟检查及续跑");
  assert.equal(planDescription("周四 16:30 对照原计划与增量，17:30 核定",winter),"周四 00:30 对照原计划与增量，周四 01:30 核定");
  assert.equal(cadenceInLA("周四 14:20","2026-03-07"),"周三 23:20");
  assert.equal(cadenceInLA("周四 14:20","2026-10-31"),"周三 22:20");
});

test("ledger boundaries preserve the project month while displaying both local offsets",()=>{
  assert.equal(billingMonthInLA("2026-03"), "2026-02-28 08:00 — 2026-03-31 09:00");
  assert.equal(billingMonthInLA("2026-11"), "2026-10-31 09:00 — 2026-11-30 08:00");
  assert.equal(billingMonthInLA("2026-12"), "2026-11-30 08:00 — 2026-12-31 08:00");
  assert.equal(billingMonthInLA("2026-13"), "待核实");
});
