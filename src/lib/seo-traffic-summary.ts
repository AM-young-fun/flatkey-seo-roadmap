import { z } from "zod";
import type { DateRange } from "./seo-date-range";

export const TRAFFIC_SUMMARY_KIND = "flatkey-traffic-summary-v1";
export const TRAFFIC_SUMMARY_SITE_METRICS = ["totalSessions", "organicSessions", "totalRegistrations", "organicRegistrations"] as const;
export const TRAFFIC_SUMMARY_PAGE_GROUPS = [
  ["modelDetail", "模型详情"], ["blogArticle", "博客文章"],
] as const;
export const TRAFFIC_SUMMARY_MODULES = [
  ["home", "首页"], ["blog", "博客"], ["models", "模型"], ["gpu", "GPU"], ["prompts", "提示词"], ...TRAFFIC_SUMMARY_PAGE_GROUPS,
] as const;
export const TRAFFIC_SUMMARY_SESSION_METRICS = ["totalSessions", "organicSessions"] as const;

const metric = z.object({
  value: z.number().int().nonnegative().safe(),
  observedAt: z.iso.datetime(),
  sourceSha256: z.string().regex(/^[a-f0-9]{64}$/u),
}).strict().nullable();
const sessions = z.object({ totalSessions: metric, organicSessions: metric }).strict();
const channelEvidence = z.object({
  values: z.record(z.string().min(1).max(100), z.number().int().nonnegative().safe()),
  reportTotal: z.number().int().nonnegative().safe().optional(),
  observedAt: z.iso.datetime(),
  sourceSha256: z.string().regex(/^[a-f0-9]{64}$/u),
}).strict().nullable();
const pageTrafficRow = z.tuple([
  z.string().max(2048).regex(/^\/(?!\/)[^?#]+$/u),
  z.number().int().nonnegative().safe(), z.number().int().nonnegative().safe(),
]).refine(([, total, organic]) => organic <= total);
export type PageTrafficRow = z.infer<typeof pageTrafficRow>;
const pageEvidence = z.object({
  rows: z.array(pageTrafficRow).max(10000),
  reportTotal: z.number().int().nonnegative().safe(),
  observedAt: z.iso.datetime(),
  sourceSha256: z.string().regex(/^[a-f0-9]{64}$/u),
}).strict().nullable();
const pageGroupSessions = sessions.extend({ channels: channelEvidence.optional(), pages: pageEvidence.optional() });
export const trafficSummaryDaySchema = z.object({
  kind: z.literal(TRAFFIC_SUMMARY_KIND),
  date: z.iso.date(),
  property: z.literal("541304395"),
  timezone: z.literal("America/Los_Angeles"),
  site: sessions.extend({ totalRegistrations: metric, organicRegistrations: metric }),
  modules: z.object({
    home: sessions, blog: sessions, models: sessions, gpu: sessions, prompts: sessions,
    modelDetail: pageGroupSessions.optional(), blogArticle: pageGroupSessions.optional(), blogTopic: pageGroupSessions.optional(),
  }).strict(),
}).strict();
export const TRAFFIC_SUMMARY_PERIOD = "flatkey-traffic-summary-period-v1";
export const trafficSummaryPeriodSchema = z.object({
  kind: z.literal(TRAFFIC_SUMMARY_PERIOD), start: z.iso.date(), end: z.iso.date(),
  property: z.literal("541304395"), timezone: z.literal("America/Los_Angeles"),
  ...sessions.shape, totalRegistrations: metric, organicRegistrations: metric,
}).strict().refine(row => row.start <= row.end && Date.parse(row.end) - Date.parse(row.start) <= 365 * 86400000,
  { message: "流量汇总周期无效" });
export type TrafficSummaryPeriod = z.infer<typeof trafficSummaryPeriodSchema>;
export const trafficSummaryPeriodKind = ({ start, end }: DateRange) =>
  `${TRAFFIC_SUMMARY_PERIOD}:${(Date.parse(end) - Date.parse(start)) / 86400000 + 1}`;

export type TrafficSummaryDay = z.infer<typeof trafficSummaryDaySchema>;
export type TrafficSummaryRead = { date: string; latestClosedDay: string; day: TrafficSummaryDay | null; previous: TrafficSummaryDay | null };
type SiteMetric = typeof TRAFFIC_SUMMARY_SITE_METRICS[number];
type Module = typeof TRAFFIC_SUMMARY_MODULES[number][0];
type SessionMetric = typeof TRAFFIC_SUMMARY_SESSION_METRICS[number];
export type TrafficSummaryTrendDay = { date: string; site: Record<SiteMetric, number | null>;
  modules: Record<Module, Record<SessionMetric, number | null>>;
  channels?: Partial<Record<typeof TRAFFIC_SUMMARY_PAGE_GROUPS[number][0], Record<string, number>>>;
  pages?: Partial<Record<typeof TRAFFIC_SUMMARY_PAGE_GROUPS[number][0], PageTrafficRow[]>>;
  pageReportTotals?: Partial<Record<typeof TRAFFIC_SUMMARY_PAGE_GROUPS[number][0], number>>;
  channelReportTotals?: Partial<Record<typeof TRAFFIC_SUMMARY_PAGE_GROUPS[number][0], number>>;
};
export type TrafficSummaryTrend = { start: string; end: string; daily: TrafficSummaryTrendDay[] };

export function trafficSummaryTrendDay(date: string, day: TrafficSummaryDay | null, includePages = false): TrafficSummaryTrendDay {
  return { date,
    site: Object.fromEntries(TRAFFIC_SUMMARY_SITE_METRICS.map(key => [key, day?.site[key]?.value ?? null])) as TrafficSummaryTrendDay["site"],
    modules: Object.fromEntries(TRAFFIC_SUMMARY_MODULES.map(([key]) => [key, {
      totalSessions: day?.modules[key]?.totalSessions?.value ?? null,
      organicSessions: day?.modules[key]?.organicSessions?.value ?? null,
    }])) as TrafficSummaryTrendDay["modules"],
    ...(includePages ? { pages: Object.fromEntries(TRAFFIC_SUMMARY_PAGE_GROUPS.flatMap(([key]) => {
      const report = day?.modules[key]?.pages;
      return report ? [[key, report.rows]] : [];
    })), pageReportTotals: Object.fromEntries(TRAFFIC_SUMMARY_PAGE_GROUPS.flatMap(([key]) => {
      const report = day?.modules[key]?.pages;
      return report ? [[key, report.reportTotal]] : [];
    })) } : {}),
    channels: Object.fromEntries(TRAFFIC_SUMMARY_PAGE_GROUPS.flatMap(([key]) => {
      const report = day?.modules[key]?.channels;
      return report ? [[key, report.values]] : [];
    })),
    channelReportTotals: Object.fromEntries(TRAFFIC_SUMMARY_PAGE_GROUPS.flatMap(([key]) => {
      const total = day?.modules[key]?.channels?.reportTotal;
      return total === undefined ? [] : [[key, total]];
    })),
  };
}
const choose = <T extends { observedAt: string }>(previous: T | null | undefined, next: T | null) =>
  next && (!previous || Date.parse(next.observedAt) > Date.parse(previous.observedAt)) ? next : previous ?? null;

export const trafficSummaryEvidence = (day: TrafficSummaryDay) => [
  ...Object.values(day.site),
  ...Object.values(day.modules).flatMap(module => Object.values(module)),
];
export const closedTrafficSummaryDay = (now = new Date()) => {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles" }).format(now);
  return new Date(Date.parse(today + "T00:00:00Z") - 86400000).toISOString().slice(0, 10);
};

export function mergeTrafficSummaryDay(previous: TrafficSummaryDay | null, next: TrafficSummaryDay): TrafficSummaryDay {
  const site = { ...next.site }, modules = { blogTopic: previous?.modules.blogTopic, ...next.modules };
  if (!modules.blogTopic) delete modules.blogTopic;
  for (const key of TRAFFIC_SUMMARY_SITE_METRICS) site[key] = choose(previous?.site[key], next.site[key]);
  for (const [id] of TRAFFIC_SUMMARY_MODULES) {
    const prior = previous?.modules[id], current = next.modules[id];
    if (!prior && !current) continue;
    modules[id] = {
      totalSessions: choose(prior?.totalSessions, current?.totalSessions ?? null),
      organicSessions: choose(prior?.organicSessions, current?.organicSessions ?? null),
    };
  }
  for (const [key] of TRAFFIC_SUMMARY_PAGE_GROUPS) {
    const module = modules[key];
    const prior = previous?.modules[key]?.channels, current = next.modules[key]?.channels;
    if (module && (prior !== undefined || current !== undefined)) module.channels = choose(prior, current ?? null);
    const priorPages = previous?.modules[key]?.pages, currentPages = next.modules[key]?.pages;
    if (module && (priorPages !== undefined || currentPages !== undefined)) module.pages = choose(priorPages, currentPages ?? null);
  }
  return { ...next, site, modules };
}


export function mergeTrafficSummaryPeriod(previous: TrafficSummaryPeriod | null, next: TrafficSummaryPeriod): TrafficSummaryPeriod {
  const merged = { ...next };
  for (const key of TRAFFIC_SUMMARY_SITE_METRICS) merged[key] = choose(previous?.[key], next[key]);
  return merged;
}

export const trafficSummaryPeriodEvidence = (period: TrafficSummaryPeriod) => TRAFFIC_SUMMARY_SITE_METRICS.map(key => period[key]);
