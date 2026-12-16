"use strict";
const {isSeoWorkday} = require("../../scripts/lib/seo-workday.cjs");
const {canRun} = require("./workday.cjs");
const day = new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Shanghai"});
const step = date => new Date(date.valueOf()-86400000);
function holidayCarry(now=new Date()){
  if(!canRun(now))return [];
  const entries = new Map();
  const today = new Date(day.format(now)+"T04:00:00Z");
  for(let date=step(today);!isSeoWorkday(date);date=step(date)){
    const weekday=date.getUTCDay();
    if(!weekday||weekday===6)continue;
    const previousDay=day.format(date);
    const add=(stage)=>{if(!entries.has(stage))entries.set(stage,{stage,missed:previousDay})};
    if(date.getUTCDate()===1 || (weekday===1 && date.getUTCDate()<=3))add("monthly-review");
    // Backlinks are paused. Do not enqueue missed outreach on weekdays either.
    if(weekday===3)add("weekly-research");
    if(weekday===4){add("growth");add("weekly-review")}
  }
  return [...entries.values()].sort((a,b)=>a.missed.localeCompare(b.missed));
}
module.exports={holidayCarry};
if(require.main===module)console.log(JSON.stringify(holidayCarry()));
