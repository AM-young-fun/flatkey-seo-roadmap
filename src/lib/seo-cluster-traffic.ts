import { aligned, sessionTotals } from "./cluster-reporting";
import type { TrafficObservation } from "./seo-signals";
import { analyticsStorageKind, rangeDays, type AnalyticsObservation } from "./seo-analytics";
import { CLUSTER_SITES } from "./seo-cluster-sites";
import type { DateRange } from "./seo-date-range";

export const clusterTrafficKind = (site: typeof CLUSTER_SITES[number]["domain"]) =>
  analyticsStorageKind("ga4-site", "all", site);

export function clusterTraffic(range: DateRange, previous: DateRange, observations: AnalyticsObservation[], reports: TrafficObservation[] = []) {
  const currentDates = rangeDays(range), previousDates = rangeDays(previous);
  const byPropertyAndDate = new Map(observations.flatMap(row =>
    row.kind === "ga4-site" && (row.country ?? "all") === "all"
      ? [[`${row.property}:${row.date}`, row.sessions] as const] : []));
  const sites = CLUSTER_SITES.map(({ domain, name, ga4, ga4TimeZone }) => {
    const readDays = (dates: string[], window: DateRange) => {
      const matched = dates.map(date => {
        const native = ga4TimeZone==="America/Los_Angeles" ? byPropertyAndDate.get(`${ga4}:${date}`) : null;
        const row = native==null ? aligned(reports,domain,date,date) : null;
        return { date, sessions: native ?? row?.sessions ?? null, provisional:row?.freshness==="intraday" };
      });
      const {total,recordedDays,basis,provisional}=sessionTotals(matched,aligned(reports,domain,window.start,window.end));
      return {daily:matched.map(({date,sessions})=>({date,sessions})),
        summary:{total,recordedDays},basis,provisional:matched.some(r=>r.provisional)||provisional};
    };
    const now = readDays(currentDates,range), before = readDays(previousDates,previous);
    return {
      domain, name, timezone: ga4TimeZone, daily:now.daily,
      current:now.summary, previous:before.summary, comparable:now.basis===before.basis,
      basis:now.basis, provisional:now.provisional || before.provisional,
    };
  });
  return { ...range, previous, sites, reportingZone:"America/Los_Angeles" as const };
}

export type ClusterTraffic = ReturnType<typeof clusterTraffic>;
