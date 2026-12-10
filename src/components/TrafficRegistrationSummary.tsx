"use client";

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
  const displayDates = cutoff ? { ...dates, range: { start: shiftDay(cutoff, -6), end: cutoff } } : dates;
  return <section className={styles.group} aria-labelledby="flatkey-traffic-registration" aria-busy={read.pending || undefined}>
    <header className={styles.groupHeader}>
      <div><h2 id="flatkey-traffic-registration">SEO 总成果流量趋势</h2><p>Flatkey 与全部集群站点</p></div>
      <SeoDateControl value={displayDates} showComparison={false} completeWeek cutoffOnly pending={read.hasSettled && read.pending || undefined} />
    </header>
    {!data && !read.error ? <p className={styles.note} role="status">正在读取流量与注册归档…</p> : null}
    {archiveLag && <p className={styles.note}>洛杉矶 {data.latestClosedEnd} 截止窗口待归档，当前展示截至 {cutoff} 的六站数据。</p>}
    {data && <SeoTrafficPeriods overview={data} cutoff={displayDates.range.end} />}
    {read.error ? <div className="loadError" role="alert"><span>{read.error}</span><button type="button" onClick={read.retry}>重新加载</button></div> : null}
  </section>;
}
