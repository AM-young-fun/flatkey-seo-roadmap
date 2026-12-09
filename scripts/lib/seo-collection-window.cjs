"use strict";

const beijingDate = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Shanghai" });
const beijingClock = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Shanghai", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});
const sourceDate = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles" });

function shiftDate(day, days) {
  const date = new Date(day + "T00:00:00Z");
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function seoCollectionWindow(now = new Date()) {
  const businessDate = beijingDate.format(now);
  const dayOfWeek = new Date(businessDate + "T00:00:00Z").getUTCDay();
  const weekend = dayOfWeek === 0 || dayOfWeek === 6;
  const clock = beijingClock.format(now);
  const current = shiftDate(sourceDate.format(now), -1);

  // Daily at 11:00 Beijing, including weekends. Use yesterday in Los Angeles,
  // not yesterday in Beijing: Dec 10 11:00 BJT closes at LA Dec 8.
  const scheduledSourceDates = clock < "11:00" ? [] : [current];
  const retrySourceDate = scheduledSourceDates.length ? shiftDate(current, -1) : null;
  return {
    businessDate, weekend, scheduledSourceDates,
    retrySourceDate,
    dailyReportDates: clock >= "18:00" ? scheduledSourceDates.map(day => shiftDate(day, 1)) : [],
    retryReportDate: clock >= "18:00" && retrySourceDate ? shiftDate(retrySourceDate, 1) : null,
    patrolDate: clock < "11:00" ? null : businessDate,
  };
}

if (require.main === module) {
  process.stdout.write(JSON.stringify(seoCollectionWindow()) + "\n");
}

module.exports = { seoCollectionWindow };
