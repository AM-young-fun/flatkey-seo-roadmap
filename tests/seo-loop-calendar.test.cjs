const assert = require("node:assert/strict");
const {test}=require("node:test");
const {canRun}=require("../scripts/seo-loop/workday.cjs");
const {holidayCarry}=require("../scripts/seo-loop/catchup.cjs");
test("10:15 Shanghai is the first permitted slot, including for supplemental jobs",()=>{
  for (const date of ["2026-12-16T10:14:59","2026-12-19T13:00:00","2027-01-01T10:50:00","2027-01-31T12:00:00","2027-02-14T14:30:00"]){
    assert.equal(canRun(new Date(date+"+08:00")),false);
  }
  assert.equal(canRun(new Date("2026-12-16T10:15:00+08:00")),true);
});
test("carry the holiday checks forward once, preserving the original calendar day",()=>{
  assert.deepEqual(holidayCarry(new Date("2027-01-04T11:00:00+08:00")),[{stage:"monthly-review",missed:"2027-01-01"}]);
  assert.deepEqual(holidayCarry(new Date("2027-01-05T11:00:00+08:00")),[]);
  const stages=holidayCarry(new Date("2027-02-15T11:00:00+08:00")).map(r=>r.stage);
  assert.deepEqual(stages,["backlink-weekly","weekly-research","growth","weekly-review"]);
});
