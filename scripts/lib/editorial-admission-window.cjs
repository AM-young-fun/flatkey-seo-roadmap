"use strict";
const {isSeoWorkday}=require("./seo-workday.cjs");
const day=now=>new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Shanghai"}).format(now);
// Admission records a reviewed future assignment. Claim time remains owned
// by the writer's existing workday, slot and concurrency checks.
function admissionWindow({start,date,workDay,checkedAt},now=new Date()){
 const today=day(now),checked=Date.parse(checkedAt),due=Date.parse(date+"T12:00:00+08:00");
 const end=Date.parse(start+"T00:00:00Z")+6*86400000;
 if(workDay!==today||!Number.isFinite(checked)||checked>+now||day(new Date(checked))!==today||
   !Number.isFinite(due)||date<start||Date.parse(date+"T00:00:00Z")>end||
   !isSeoWorkday(new Date(due)))return false;
 const friday=new Date(today+"T00:00:00Z");
 friday.setUTCDate(friday.getUTCDate()-(friday.getUTCDay()+2)%7);
 if(start!==friday.toISOString().slice(0,10))return false;
 return date>today||(isSeoWorkday(now)&&checked>=Date.parse(today+"T10:15:00+08:00"));
}
module.exports={admissionWindow};
