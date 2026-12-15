import { landingTrafficDays, pageQueryView, type AnalyticsObservation } from "./seo-analytics";
import { previousRange, type DateRange } from "./seo-date-range";
import { TRAFFIC_SUMMARY_PAGE_GROUPS } from "./seo-traffic-summary";
import { trafficPageGroup, type TrafficPageGroup } from "./seo-page-group-scope";
import type { WorkflowPublication } from "./seo-workflow";

type WeekPair = { previous: number; current: number };
const change = (count: WeekPair) => count.current - count.previous;
const sides = ["previous", "current"] as const;
const strongest = <T extends WeekPair>(rows: T[]) => [
  ...rows.filter(row => change(row) > 0).sort((a, b) => change(b) - change(a)).slice(0, 3),
  ...rows.filter(row => change(row) < 0).sort((a, b) => change(a) - change(b)).slice(0, 3),
];

export function pageGroupChanges(current: DateRange, observations: AnalyticsObservation[], publications: WorkflowPublication[]) {
  const previous = previousRange(current);
  const weeks = { previous, current };
  const landing = { previous: landingTrafficDays(previous, observations), current: landingTrafficDays(current, observations) };
  const search = { previous: pageQueryView(previous, observations), current: pageQueryView(current, observations) };
  const coverage = Object.fromEntries(sides.map(side => [side, {
    landingDays: landing[side].filter(day => day.paths?.every(([, count]) => count !== null)).length,
    searchDays: search[side].recordedDays, searchPartial: search[side].partial,
  }])) as Record<typeof sides[number], { landingDays: number; searchDays: number; searchPartial: boolean }>;
  const updates = new Map<string, { title: string; publishedAt: string }>();
  for (const page of publications) {
    if (page.status !== "verified" || !page.liveCheck || !Number.isFinite(Date.parse(page.publishedAt)) || !trafficPageGroup(page.pageUrl)) continue;
    const date = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles" }).format(new Date(page.publishedAt));
    if (date < previous.start || date > current.end) continue;
    const old = updates.get(page.pageUrl);
    if (!old || Date.parse(old.publishedAt) < Date.parse(page.publishedAt)) {
      updates.set(page.pageUrl, { title: page.title, publishedAt: page.publishedAt });
    }
  }
  return { ...weeks, coverage, groups: TRAFFIC_SUMMARY_PAGE_GROUPS.map(([key]) => ({
    key,
    pages: sides.every(side => coverage[side].landingDays === 7) ? landingChanges(key, landing, updates) : [],
    queries: sides.every(side => !coverage[side].searchPartial) ? queryChanges(key, search) : [],
  })) };
}

function landingChanges(key: TrafficPageGroup, landing: Record<typeof sides[number], ReturnType<typeof landingTrafficDays>>,
  updates: Map<string, { title: string; publishedAt: string }>) {
  const counts = new Map<string, WeekPair>();
  for (const side of sides) for (const day of landing[side]) for (const [url, count] of day.paths ?? []) {
    if (trafficPageGroup(url) !== key || count === null) continue;
    const entry = counts.get(url) ?? { previous: 0, current: 0 };
    entry[side] += count;
    counts.set(url, entry);
  }
  return strongest([...counts].map(([url, entry]) => ({ url, ...entry, update: updates.get(url) ?? null })));
}

function queryChanges(key: TrafficPageGroup, search: Record<typeof sides[number], ReturnType<typeof pageQueryView>>) {
  const counts = new Map<string, WeekPair & { url: string; query: string;
    previousData: QueryEvidence | null; currentData: QueryEvidence | null }>();
  for (const side of sides) for (const row of search[side].rows) {
    if (trafficPageGroup(row.url) !== key) continue;
    const id = JSON.stringify([row.url, row.query]);
    const entry = counts.get(id) ?? { url: row.url, query: row.query, previous: 0, current: 0, previousData: null, currentData: null };
    entry[side] = row.clicks;
    entry[side === "previous" ? "previousData" : "currentData"] = row;
    counts.set(id, entry);
  }
  const rows = [...counts.values()];
  const clicks = strongest(rows);
  const visibility = strongest(rows.filter(row => row.previous === row.current).map(row => ({
    previous: row.previousData?.impressions ?? 0, current: row.currentData?.impressions ?? 0, row,
  }))).map(({ row }) => row);
  return (clicks.length ? clicks : visibility).map(row => ({
    ...row, focus: queryFocus(row.previousData, row.currentData, change(row)
      || (row.currentData?.impressions ?? 0) - (row.previousData?.impressions ?? 0)),
  }));
}

type QueryEvidence = { clicks: number; impressions: number; position: number | null };
function queryFocus(previous: QueryEvidence | null, current: QueryEvidence | null, delta: number) {
  if (!previous || !current) return "核查该词在两期的展示覆盖";
  const aligns = (difference: number) => Math.sign(difference) === Math.sign(delta);
  return [
    previous.position !== null && current.position !== null && aligns(previous.position - current.position) ? "排名" : null,
    aligns(current.impressions - previous.impressions) ? "展示" : null,
    previous.impressions && current.impressions && aligns(current.clicks / current.impressions - previous.clicks / previous.impressions) ? "点击率" : null,
  ].filter(Boolean).join("、") || "页面与搜索意图";
}

export type PageGroupChanges = ReturnType<typeof pageGroupChanges>;
