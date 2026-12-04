"use client";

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
  const displayDates = data ? { ...dates, range: { start: data.start, end: data.end }, isDefault: data.automatic } : dates;
  return <section className={styles.group} aria-labelledby="flatkey-traffic-registration" aria-busy={read.pending || undefined}>
    <header className={styles.groupHeader}>
      <div><h2 id="flatkey-traffic-registration">SEO 总成果流量趋势</h2><p>Flatkey 与全部集群站点</p></div>
      <SeoDateControl value={displayDates} showComparison={false} completeWeek cutoffOnly pending={read.hasSettled && read.pending || undefined} />
    </header>
    {!data && !read.error ? <p className={styles.note} role="status">正在读取流量与注册归档…</p> : null}
    {data?.automatic && !data.completeWeekEnd ? <p className={styles.note} role="status">近期归档还没有连续 7 天完整数据。已知日期仍可查看。</p> : null}
    {data && <SeoTrafficPeriods overview={data} />}
    {read.error ? <div className="loadError" role="alert"><span>{read.error}</span><button type="button" onClick={read.retry}>重新加载</button></div> : null}
  </section>;
}
