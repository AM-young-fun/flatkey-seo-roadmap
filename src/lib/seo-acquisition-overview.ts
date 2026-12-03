import { shiftDay, type DateRange } from "./seo-date-range";
import type { SeoAcquisitionDay } from "./seo-earned-acquisition";
import { registrationRate } from "./weekly-traffic";

export const FLATKEY_SEO_SITE = "flatkey.ai";

export type SeoAcquisitionRead = DateRange & {
  sites: { domain: string; name: string; timezone: string; daily: SeoAcquisitionDay[] }[];
};

export function acquisitionReferrals(day: SeoAcquisitionDay) {
  return day.external + day.owned;
}

export function completeAcquisitionTotal(range: DateRange, byDay: ReadonlyMap<string, SeoAcquisitionDay>) {
  let organic = 0, referrals = 0;
  for (let date = range.start; date <= range.end; date = shiftDay(date, 1)) {
    const day = byDay.get(date);
    if (!day) return null;
    organic += day.organic;
    referrals += acquisitionReferrals(day);
  }
  return { organic, referrals, sessions: organic + referrals };
}

export function acquisitionTrend(dates: readonly string[], acquisition: readonly SeoAcquisitionDay[]) {
  const byDay = new Map(acquisition.map(day => [day.date, day]));
  return dates.map(date => {
    const traffic = byDay.get(date);
    const cohort = traffic?.organicRegistration;
    const rate = cohort ? registrationRate(cohort.visitors, cohort.registered) : null;
    return {
      label: date,
      value: traffic?.organic ?? null,
      prior: traffic ? acquisitionReferrals(traffic) : null,
      right: rate === null ? null : rate * 100,
    };
  });
}
