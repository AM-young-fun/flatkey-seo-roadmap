"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {admissionWindow}=require("../scripts/lib/editorial-admission-window.cjs");
test("a holiday can admit a reviewed future workday without opening today's writer",()=>{
 const now=new Date("2027-01-02T05:00:00+08:00");
 const op={start:"2027-01-01",date:"2027-01-04",workDay:"2027-01-02",checkedAt:now.toISOString()};
 assert.equal(admissionWindow(op,now),true);
 for(const bad of [{date:"2027-01-02"},{date:"2027-01-08"},{date:"2027-01-03"},
   {workDay:"2027-01-01"},{checkedAt:"2027-01-02T06:00:00+08:00"},
   {start:"2026-12-25"},{checkedAt:"2027-01-01T23:00:00+08:00"}])
   assert.equal(admissionWindow({...op,...bad},now),false);
});
test("same-day admission retains its opening time",()=>{
 for(const hour of ["10:14:59","10:15:00"]){
   const now=new Date("2027-01-04T"+hour+"+08:00");
   assert.equal(admissionWindow({start:"2027-01-01",date:"2027-01-04",workDay:"2027-01-04",
     checkedAt:now.toISOString()},now),hour==="10:15:00");
 }
});
