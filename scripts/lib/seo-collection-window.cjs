"use strict";

const { isSeoWorkday } = require("./seo-workday.cjs");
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
  const scheduledSourceDates = [];
  if (clock >= "11:00" && isSeoWorkday(now)) {
    const current = shiftDate(sourceDate.format(now), -1);
    let first = current;
    // Reconstruct the LA cutoff at each skipped 11:00 Shanghai run. A late
    // restart after LA midnight can add one more closed day to this batch.
    for (let day = shiftDate(businessDate, -1); ; day = shiftDate(day, -1)) {
      const skipped = new Date(day + "T11:00:00+08:00");
      if (isSeoWorkday(skipped)) break;
      first = shiftDate(sourceDate.format(skipped), -1);
    }
    // These are eligible dates. The collector still reuses successful receipts.
    for (let date = first; date <= current; date = shiftDate(date, 1)) {
      scheduledSourceDates.push(date);
    }
  }
  const retrySourceDate = scheduledSourceDates.length ? shiftDate(scheduledSourceDates[0], -1) : null;
  return {
    businessDate, weekend, scheduledSourceDates,
    retrySourceDate,
    dailyReportDates: clock >= "18:00" ? scheduledSourceDates.map(day => shiftDate(day, 1)) : [],
    retryReportDate: clock >= "18:00" && retrySourceDate ? shiftDate(retrySourceDate, 1) : null,
    patrolDate: scheduledSourceDates.length ? businessDate : null,
  };
}

if (require.main === module) {
  process.stdout.write(JSON.stringify(seoCollectionWindow()) + "\n");
}

module.exports = { seoCollectionWindow };
