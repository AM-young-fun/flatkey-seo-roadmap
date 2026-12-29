import { latestClosedLa7DayRange } from "./seo-date-range";
import type { Signal, SignalRecord } from "./seo-signals";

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

// Keep provenance beside the display projection. A missing observation remains
// distinct from an empty report, and no previous day's metric fills a gap.
export function nativePreviewReadback(record: SignalRecord | null, now: Date) {
  const preview = nativePreviewForDisplay(record?.report, now);
  if (!preview || !record || record.report.channel !== "native-preview") {
    return { preview: null, evidence: null };
  }
  const report = record.report;
  const sites = report.sites?.map(site => {
    const session = (metric: "totalSessions" | "organicSessions") => {
      const row = site.rows.find(item => item.metric === metric);
      return row ? { quality: row.quality, source: row.source, observedAt: row.observedAt,
        coverage: row.coverage, sampled: row.sampled } : null;
    };
    const search = site.search;
    return {
      site: site.site, property: site.property, ga4Timezone: site.ga4Timezone,
      totalSessions: session("totalSessions"), organicSessions: session("organicSessions"),
      search: search ? { property: search.property, type: search.type, status: search.status,
        source: search.source, observedAt: search.observedAt,
        ctr: search.impressions ? search.clicks / search.impressions : null } : null,
    };
  });
  return { preview, evidence: { day: report.day, date: report.date, timezone: report.timezone,
    observedAt: report.observedAt, revision: record.revision, digest: record.digest,
    source: report.source, sites: sites ?? null } };
}
