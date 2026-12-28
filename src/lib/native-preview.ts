import { latestClosedLa7DayRange } from "./seo-date-range";
import type { Signal } from "./seo-signals";

export function nativePreviewForDisplay(report: Signal | undefined, now: Date) {
  const { end } = latestClosedLa7DayRange(now);
  if (report?.channel !== "native-preview" || report.date > end || Date.parse(report.observedAt) > +now) {
    return null;
  }
  // The 11:00 Beijing collection precedes LA midnight. Retain the original
  // source day when the next day closes before the collector runs again.
  const { date, timezone } = report;
  const pendingDate = date < end ? end : undefined;
  if (!report.sites) {
    return { date, timezone, pendingDate, site: report.site, rows: report.rows, search: report.search };
  }
  const sites = report.sites.map(({ site, ga4Timezone, rows, search }) => ({
    site, ga4Timezone,
    rows: rows.map(({ metric, sessions, observedAt, quality }) => ({ metric, sessions, observedAt, quality })),
    search: search && {
      clicks: search.clicks, impressions: search.impressions, position: search.position,
      status: search.status, observedAt: search.observedAt,
    },
  }));
  return { date, timezone, pendingDate, sites };
}
