import type { PageTrafficRow, TrafficSummaryTrendDay } from "./seo-traffic-summary";
import type { TrafficPageGroup } from "./seo-page-group-scope";

type Counts = { total: number; organic: number };
type TrafficItem = { label: string; path: string; previous: Counts; current: Counts };
const newCounts = () => ({ total: 0, organic: 0 });

export function weeklyTrafficItems(group: TrafficPageGroup, daily: TrafficSummaryTrendDay[]) {
  const items = new Map<string, TrafficItem>();
  const coverage = { previous: 0, current: 0 };
  daily.forEach((day, index) => {
    const side = index < 7 ? "previous" : "current";
    const rows = reconciledRows(day, group);
    if (!rows) return;
    coverage[side]++;
    for (const [path, total, organic] of rows) {
      const canonicalPath = path.replace(/\/$/u, "");
      const label = canonicalPath.split("/").at(-1) ?? canonicalPath;
      const key = group === "modelDetail" ? label : canonicalPath;
      const row = items.get(key) ?? { label, path: canonicalPath, previous: newCounts(), current: newCounts() };
      if (group === "modelDetail" && canonicalPath.startsWith("/models/")) row.path = canonicalPath;
      row[side].total += total;
      row[side].organic += organic;
      items.set(key, row);
    }
  });
  return {
    coverage,
    rows: [...items.values()].sort((a, b) => b.current.total - a.current.total || b.previous.total - a.previous.total || a.path.localeCompare(b.path)),
  };
}

function reconciledRows(day: TrafficSummaryTrendDay, group: TrafficPageGroup): PageTrafficRow[] | undefined {
  const total = day.modules[group]?.totalSessions, organic = day.modules[group]?.organicSessions;
  if (total === 0 && organic === 0) return [];
  const rows = day.pages?.[group];
  if (!rows || total == null || organic == null) return undefined;
  return day.pageReportTotals?.[group] === total ? rows : undefined;
}
