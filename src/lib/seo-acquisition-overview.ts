import { previousRange, shiftDay, type DateRange } from "./seo-date-range";
import { seoAcquisitionSites, type SeoAcquisitionDay } from "./seo-earned-acquisition";
import { registrationRate } from "./weekly-traffic";

export const FLATKEY_SEO_SITE = "flatkey.ai";

type Traffic = Pick<SeoAcquisitionDay, "organic" | "external" | "owned">;
type TrafficDay = Traffic & Pick<SeoAcquisitionDay, "date">;
type AcquisitionSite = { domain: string; name: string; timezone: string; daily: SeoAcquisitionDay[] };

export type SeoAcquisitionRead = DateRange & { sites: AcquisitionSite[] };

export function acquisitionReferrals(day: Traffic) {
  return day.external + day.owned;
}

function addTraffic(total: Traffic, day: Traffic) {
  total.organic += day.organic;
  total.external += day.external;
  total.owned += day.owned;
}

const emptyTraffic = (): Traffic => ({ organic: 0, external: 0, owned: 0 });

export function completeAcquisitionTotal(range: DateRange, byDay: ReadonlyMap<string, Traffic>) {
  const total = emptyTraffic();
  for (let date = range.start; date <= range.end; date = shiftDay(date, 1)) {
    const day = byDay.get(date);
    if (!day) return null;
    addTraffic(total, day);
  }
  const referrals = acquisitionReferrals(total);
  return { ...total, referrals, sessions: total.organic + referrals };
}

export function clusterAcquisitionDays(sites: ReadonlyArray<Pick<AcquisitionSite, "domain" | "daily">>) {
  const sources = new Map(sites.map(site => [site.domain, site.daily]));
  const siteDays = seoAcquisitionSites.map(site => new Map((sources.get(site.domain) ?? []).map(day => [day.date, day])));
  const cluster = new Map<string, TrafficDay>();
  for (const date of siteDays[0].keys()) {
    const rows = siteDays.map(days => days.get(date));
    if (!rows.every(day => day !== undefined)) continue;
    const total = emptyTraffic();
    for (const day of rows) addTraffic(total, day);
    cluster.set(date, { date, ...total });
  }
  return cluster;
}

export function acquisitionTrend(dates: readonly string[], trafficByDay: ReadonlyMap<string, Traffic>,
  flatkeyDaily: readonly SeoAcquisitionDay[]) {
  const flatkeyByDay = new Map(flatkeyDaily.map(day => [day.date, day]));
  return dates.map(date => {
    const traffic = trafficByDay.get(date);
    const cohort = flatkeyByDay.get(date)?.organicRegistration;
    const rate = cohort ? registrationRate(cohort.visitors, cohort.registered) : null;
    return {
      label: date,
      value: traffic?.organic ?? null,
      prior: traffic ? acquisitionReferrals(traffic) : null,
      right: rate === null ? null : rate * 100,
    };
  });
}

export function acquisitionComparisonRanges(end: string) {
  const nextDay = shiftDay(end, 1);
  const daysSinceWednesday = (new Date(end + "T00:00:00Z").getUTCDay() + 7 - 3) % 7;
  const weekEnd = shiftDay(end, -daysSinceWednesday);
  const week = { start: shiftDay(weekEnd, -6), end: weekEnd };
  const monthEnd = shiftDay(nextDay.slice(0, 7) + "-01", -1);
  const month = { start: monthEnd.slice(0, 7) + "-01", end: monthEnd };
  const previousMonthEnd = shiftDay(month.start, -1);
  return {
    week: { current: week, previous: previousRange(week) },
    month: { current: month, previous: { start: previousMonthEnd.slice(0, 7) + "-01", end: previousMonthEnd } },
  };
}

export function acquisitionComparisonPeriod(range: DateRange, sites: readonly AcquisitionSite[], cluster: ReadonlyMap<string, Traffic>) {
  const bySite = new Map(sites.map(site => [site.domain, site.daily]));
  const days = (Date.parse(range.end) - Date.parse(range.start)) / 86_400_000 + 1;
  const coverage = seoAcquisitionSites.map(site => {
    const rows = (bySite.get(site.domain) ?? []).filter(day => day.date >= range.start && day.date <= range.end);
    const byDay = new Map(rows.map(day => [day.date, day]));
    return { domain: site.domain, name: site.name, covered: byDay.size, sessions: completeAcquisitionTotal(range, byDay)?.sessions ?? null };
  });
  return { days, coverage, total: completeAcquisitionTotal(range, cluster) };
}
