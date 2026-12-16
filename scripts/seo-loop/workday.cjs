"use strict";
// The local recurrence rule handles weekdays. Check Shanghai holidays and time
// before opening network connections, using credentials, or creating a work run.
const { isSeoWorkday } = require("../../scripts/lib/seo-workday.cjs");
const shanghai = new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Shanghai"});
const clock = new Intl.DateTimeFormat("en-GB",{timeZone:"Asia/Shanghai",hour:"2-digit",minute:"2-digit",hourCycle:"h23"});
function canRun(now = new Date()) {
  const date = shanghai.format(now);
  const day = new Date(date + "T00:00:00Z").getUTCDay();
  return day !== 0 && day !== 6 && isSeoWorkday(now) && clock.format(now) >= "10:15";
}
module.exports = { canRun };
if (require.main === module) console.log(canRun() ? "RUN" : "SKIP");
