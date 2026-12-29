"use client";

import { OverviewRetry } from "./OverviewCharts";

import { shiftDay } from "@/lib/seo-date-range";
import type { TrafficOverview } from "@/lib/seo-traffic-overview";
import { SeoDateControl, type useSeoRange } from "./SeoDateControl";
import { useSeoRead } from "./useSeoAnalytics";
import { SeoTrafficPeriods } from "./SeoTrafficPeriods";
import styles from "./TrafficRegistrationSummary.module.css";

export function useTrafficSummaryTrend({ range, ready, isDefault }: ReturnType<typeof useSeoRange>) {
  const params = new URLSearchParams({ view: "traffic-overview", ...(isDefault ? {} : range) });
  return useSeoRead<TrafficOverview>(ready ? "/api/seo/analytics?" + params : null,
    { showFeedback: false, keepPreviousData: true, ttlMs: 120_000 });
}

export function TrafficRegistrationSummary({ dates, read }: {
  dates: ReturnType<typeof useSeoRange>; read: ReturnType<typeof useTrafficSummaryTrend>;
}) {
  const data = read.data ?? read.previousData;
  const cutoff = dates.isDefault && data?.automatic ? data.acquisitionCutoff : undefined;
  const archiveLag = cutoff && data?.latestClosedEnd && cutoff < data.latestClosedEnd;
  const requested = data?.requestedAcquisition;
  const displayDates = cutoff ? { ...dates, range: { start: shiftDay(cutoff, -6), end: cutoff } } : dates;
  return <section className={styles.group} aria-labelledby="flatkey-traffic-registration" aria-busy={read.pending || undefined}>
    <header className={styles.groupHeader}>
      <div><h2 id="flatkey-traffic-registration">SEO 总成果流量趋势</h2><p>Flatkey 与全部集群站点</p></div>
      <SeoDateControl value={displayDates} showComparison={false} completeWeek cutoffOnly pending={read.hasSettled && read.pending || undefined} />
    </header>
    {!data && !read.error ? <p className={styles.note} role="status">正在读取流量与注册归档…</p> : null}
    {archiveLag && <p className={styles.note}>洛杉矶 {data.latestClosedEnd} 截止窗口待归档，当前展示截至 {cutoff} 的六站数据。</p>}
    {requested && <details className={styles.note}>
      <summary>来源覆盖与状态说明{requested.week.end!==displayDates.range.end && " · "+requested.week.end}</summary>
      {(["week","month"] as const).map(key=>{
        const coverage=requested.coverage[key];
        return <details key={key}>
          <summary>{requested[key].start} 至 {requested[key].end} · {coverage.sites.filter(s=>s.observedAt).length}/{coverage.sites.length} · {
            {verified:"已核实",partial:"数据不完整",unknown:"待核",missing:"待补采"}[coverage.status]}</summary>
          {coverage.sites.map(site=><p key={site.site}>{site.site} · {site.observedAt ? <>
            自然搜索 {site.organic} · 外部来源 {site.external} · 集群站 {site.owned} · <time dateTime={site.observedAt}>{site.observedAt}</time>
          </> : "待核"}</p>)}
        </details>;
      })}
    </details>}
    {data && <SeoTrafficPeriods overview={data} cutoff={displayDates.range.end} />}
    {read.error ? <OverviewRetry read={read} /> : null}
  </section>;
}
