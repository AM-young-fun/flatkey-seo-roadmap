"use client";

import { Fragment } from "react";
import { acquisitionTrend, clusterAcquisitionDays, completeAcquisitionTotal, FLATKEY_SEO_SITE } from "@/lib/seo-acquisition-overview";
import type { TrafficOverview } from "@/lib/seo-traffic-overview";
import { OVERVIEW_PAGE_MODULES } from "@/lib/seo-overview-scope";
import { BarPlot, chartNumber, LinePlot } from "./OverviewCharts";
import { SeoDateControl, type useSeoRange } from "./SeoDateControl";
import { useSeoRead } from "./useSeoAnalytics";
import { SeoEarnedAcquisition, useEarnedAcquisition } from "./SeoEarnedAcquisition";
import { SeoAcquisitionComparisons } from "./SeoAcquisitionComparisons";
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
  const period = data ? `${data.start}—${data.end}` : "";
  const modules = data?.modules;
  const outcomes = useEarnedAcquisition(data);
  const sites = outcomes.data?.sites ?? [];
  const flatkeyDaily = sites.find(site => site.domain === FLATKEY_SEO_SITE)?.daily ?? [];
  const cluster = clusterAcquisitionDays(sites);
  const totals = data ? completeAcquisitionTotal(data, cluster) : null;
  const trend = acquisitionTrend(data?.daily.map(day => day.date) ?? [], cluster, flatkeyDaily);
  const moduleTotal = modules?.complete ? Object.values(modules.sessions).reduce((sum, value) => sum + value, 0) : 0;
  const dailyDetail = (days: { date: string; sessions: number | null }[]) => days.length <= 7 ? <dl>
    {days.map(day => <Fragment key={day.date}><dt>{day.date}</dt><dd>{chartNumber(day.sessions)} 次</dd></Fragment>)}
  </dl> : null;
  const shareRows = data && modules?.complete ? OVERVIEW_PAGE_MODULES.flatMap(([key, label]) => {
    if (key === "all") return [];
    const value = modules.sessions[key] ?? 0, share = moduleTotal ? `${(value / moduleTotal * 100).toFixed(1)}%` : undefined;
    return [{ label, value, suffix: share, tooltip: <>
      <b>{label} · {period}</b>
      <div>{chartNumber(value)} 次自然搜索入口会话{share ? `，占 ${share}` : ""}</div>
      <div>已归属入口会话共 {chartNumber(moduleTotal)} 次</div>
      {dailyDetail(data.moduleDays.map(day => ({ date: day.date, sessions: day.sessions[key] ?? 0 })))}
    </> }];
  }) : [];
  const displayDates = data ? { ...dates, range: { start: data.start, end: data.end }, isDefault: data.automatic } : dates;
  return <section className={styles.group} aria-labelledby="flatkey-traffic-registration" aria-busy={read.pending || outcomes.pending || undefined} data-initial-loading={!data && !read.error || undefined}>
    <header className={styles.groupHeader}>
      <div><h2 id="flatkey-traffic-registration">SEO 总成果流量趋势</h2><p>Flatkey 与全部集群站点</p></div>
      <SeoDateControl value={displayDates} showComparison={false} completeWeek pending={read.hasSettled && read.pending || undefined} />
    </header>
    {!data && !read.error ? <p className={styles.note} role="status">正在读取流量与注册归档…</p> : null}
    {data?.automatic && !data.completeWeekEnd ? <p className={styles.note} role="status">近期归档还没有连续 7 天完整数据。已知日期仍可查看。</p> : null}
    <section className={styles.panel} aria-label="全站点 SEO 成果">
      {data ? <>
        <p className={styles.total}>SEO 成果会话 <strong>{chartNumber(totals?.sessions)}</strong>{totals ? " 次" : null}</p>
        {totals === null && <p className={styles.note}>所选区间的全站点会话数据待归档齐全。</p>}
        <LinePlot rows={trend} unit="次会话" detailUnit="次" series={["自然流量", "外链"]}
          rightAxis={{ label: "Flatkey 自然注册率", unit: "%" }} />
        <p className={styles.note}>Flatkey 自然注册率按日计算，为首次获客渠道是自然搜索的去重注册人数除以同渠道当天去重访客数。</p>
        <p className={styles.note}>外链含非广告站外引荐和集群站跳转，排除 X 等社媒帖子及可识别的付费广告。</p>
        {outcomes.error && <div className="loadError" role="alert"><span>{outcomes.error}</span><button type="button" onClick={outcomes.retry}>重试会话数据</button></div>}
        <SeoEarnedAcquisition range={data} read={outcomes} />
        <SeoAcquisitionComparisons end={data.end} />
      </> : null}
    </section>
    <section className={styles.shares} aria-labelledby="flatkey-module-shares">
      <h3 id="flatkey-module-shares">Flatkey 页面模块入口会话占比</h3>
      {data ? <><BarPlot rows={shareRows} unit="次会话"
        denominator={modules?.complete ? `已归属入口会话 ${chartNumber(moduleTotal)}` : undefined}
        empty="所选日期的页面入口数据尚未归档齐全，暂不计算期间占比" />
        <p className={styles.note}>本期 {period}。按自然搜索会话的着陆页归属，每次会话只计一次。</p></>
        : null}
    </section>
    {read.error ? <div className="loadError" role="alert"><span>{read.error}</span><button type="button" onClick={read.retry}>重新加载</button></div> : null}
  </section>;
}
