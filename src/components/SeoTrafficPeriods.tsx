"use client";

import { Fragment, useId, useRef, useState } from "react";
import { acquisitionComparisonPeriod, acquisitionTrend, clusterAcquisitionDays, completeAcquisitionTotal, FLATKEY_SEO_SITE } from "@/lib/seo-acquisition-overview";
import { rangeDays } from "@/lib/seo-analytics";
import { acquisitionComparisonRanges, type DateRange } from "@/lib/seo-date-range";
import { OVERVIEW_PAGE_MODULES } from "@/lib/seo-overview-scope";
import type { TrafficSummaryPeriod } from "@/lib/seo-traffic-summary";
import type { TrafficOverview } from "@/lib/seo-traffic-overview";
import { BarPlot, chartNumber, LinePlot } from "./OverviewCharts";
import { useSeoRead } from "./useSeoAnalytics";
import { useEarnedAcquisition } from "./useEarnedAcquisition";
import styles from "./SeoTrafficPeriods.module.css";

type Period = ReturnType<typeof acquisitionComparisonPeriod>;
const metrics = [
  ["sessions", "SEO 成果会话"],
  ["organic", "自然搜索"],
  ["external", "外部引荐"],
  ["owned", "自有站互引"],
] as const;

function ComparisonRow({ label, previous, current, strong = false, coverage }: {
  label: string; previous: number | null; current: number | null; strong?: boolean; coverage?: [string, string];
}) {
  const delta = current === null || previous === null ? null : current - previous;
  const percent = delta !== null && previous ? delta / previous * 100 : null;
  const signed = (value: number | null) => (value !== null && value > 0 ? "+" : "") + chartNumber(value);
  return <tr className={strong ? styles.comparisonTotal : undefined}>
    <th scope="row">{label}</th>
    <td>{chartNumber(previous)}{previous === null && coverage && <small>{coverage[0]}</small>}</td>
    <td>{chartNumber(current)}{current === null && coverage && <small>{coverage[1]}</small>}</td>
    <td>{signed(delta)}</td><td>{signed(percent)}{percent !== null ? "%" : ""}</td>
  </tr>;
}

function usePeriodRegistrations(range: DateRange) {
  const query = new URLSearchParams({ view: "period", ...range });
  return useSeoRead<{ period: TrafficSummaryPeriod | null }>("/api/seo/traffic-summary?" + query, { showFeedback: false });
}

function ComparisonTable({ title, dates, previous, current }: {
  title: string; dates: ReturnType<typeof acquisitionComparisonRanges>["week"];
  previous: Period; current: Period;
}) {
  const baseline = usePeriodRegistrations(dates.previous);
  const latest = usePeriodRegistrations(dates.current);
  const previousRegistrations = baseline.data?.period?.organicRegistrations?.value ?? null;
  const currentRegistrations = latest.data?.period?.organicRegistrations?.value ?? null;
  const daysLabel = (which: "previous" | "current", days: number) => {
    const { start, end } = dates[which];
    return `${start} — ${end}（${days} 天）`;
  };
  return <section className={styles.comparison}>
    <h3>{title}</h3>
    <p className={styles.period}><span><b>上期</b> {daysLabel("previous", previous.days)}</span>
      <span><b>本期</b> {daysLabel("current", current.days)}</span></p>
    {(!previous.total || !current.total) && <p className={styles.period}>全站点合计需覆盖每站的完整统计日。</p>}
    <div className={styles.scroll} tabIndex={0} role="region" aria-label={`${title}会话明细`}>
      <table className={styles.comparisonTable}>
        <thead><tr><th scope="col">指标</th><th scope="col">上期</th><th scope="col">本期</th>
          <th scope="col">增减</th><th scope="col" title="上期大于 0 且两期数据齐全时计算">环比</th></tr></thead>
        <tbody>
          {metrics.map(([key, label]) => <ComparisonRow key={key} label={label} strong={key === "sessions"}
            previous={previous.total?.[key] ?? null} current={current.total?.[key] ?? null} />)}
          <ComparisonRow label="Flatkey 自然搜索注册（人）"
            previous={previousRegistrations} current={currentRegistrations} />
          {current.days !== previous.days && <ComparisonRow label="日均 SEO 成果"
            previous={previous.total ? previous.total.sessions / previous.days : null}
            current={current.total ? current.total.sessions / current.days : null} />}
        </tbody>
        <tbody>
          <tr className={styles.siteDivider}><th colSpan={5} scope="rowgroup">各站 SEO 成果会话</th></tr>
          {current.coverage.map((site, index) => <ComparisonRow key={site.domain} label={site.name}
            previous={previous.coverage[index].sessions} current={site.sessions}
            coverage={[`${previous.coverage[index].covered}/${previous.days} 天`, `${site.covered}/${current.days} 天`]} />)}
        </tbody>
      </table>
    </div>
    {baseline.error || latest.error ? <div className="loadError" role="alert"><span>{baseline.error ?? latest.error}</span>
      <button type="button" onClick={() => { if (baseline.error) baseline.retry(); if (latest.error) latest.retry(); }}>重试注册数据</button></div>
      : baseline.pending || latest.pending ? <p className={styles.note} role="status">正在读取去重注册数据…</p>
      : (previousRegistrations === null || currentRegistrations === null) && <p className={styles.note}>两期整段注册数据待归档齐全。</p>}
    <p className={styles.note}>会话按各站 GA4 时区统计。注册为 Flatkey 首次自然搜索获客后成功注册的整段去重人数。</p>
  </section>;
}

function ModuleShares({ range, overview }: { range: DateRange; overview: TrafficOverview }) {
  const shared = overview.start === range.start && overview.end === range.end;
  const read = useSeoRead<TrafficOverview>(shared ? null
    : "/api/seo/analytics?" + new URLSearchParams({ view: "traffic-overview", ...range }),
    { showFeedback: false, ttlMs: 120_000 });
  const archive = shared ? overview : read.data;
  const period = `${range.start}—${range.end}`;
  const modules = archive?.modules;
  const moduleTotal = modules?.complete ? Object.values(modules.sessions).reduce((sum, value) => sum + value, 0) : 0;
  const dailyDetail = (days: { date: string; sessions: number | null }[]) => days.length <= 7 ? <dl>
    {days.map(day => <Fragment key={day.date}><dt>{day.date}</dt><dd>{chartNumber(day.sessions)} 次</dd></Fragment>)}
  </dl> : null;
  const shareRows = archive && modules?.complete ? OVERVIEW_PAGE_MODULES.flatMap(([key, label]) => {
    if (key === "all") return [];
    const value = modules.sessions[key] ?? 0, share = moduleTotal ? `${(value / moduleTotal * 100).toFixed(1)}%` : undefined;
    return [{ label, value, suffix: share, tooltip: <>
      <b>{label} · {period}</b>
      <div>{chartNumber(value)} 次自然搜索入口会话{share ? `，占 ${share}` : ""}</div>
      <div>已归属入口会话共 {chartNumber(moduleTotal)} 次</div>
      {dailyDetail(archive.moduleDays.map(day => ({ date: day.date, sessions: day.sessions[key] ?? 0 })))}
    </> }];
  }) : [];
  return <section className={styles.comparison} aria-busy={read.pending || undefined}>
    <h3>Flatkey 页面模块入口会话占比</h3>
    {read.error ? <div className="loadError" role="alert"><span>{read.error}</span>
      <button type="button" onClick={read.retry}>重试入口会话</button></div>
      : read.pending && !archive ? <p className={styles.note} role="status">正在读取入口会话…</p>
      : <BarPlot rows={shareRows} unit="次会话"
        denominator={modules?.complete ? `已归属入口会话 ${chartNumber(moduleTotal)}` : undefined}
        empty="所选日期的页面入口数据尚未归档齐全，暂不计算期间占比" />}
    <p className={styles.note}>本期 {period}。按自然搜索会话的着陆页归属，每次会话只计一次。</p>
  </section>;
}

const periods = [
  { key: "week", tab: "周环比", title: "周度环比", note: "完整统计周 · 周四至周三" },
  { key: "month", tab: "月环比", title: "月度环比", note: "完整自然月" },
] as const;

type TrafficPeriod = typeof periods[number]["key"];

export function SeoTrafficPeriods({ overview }: { overview: TrafficOverview }) {
  const [selected, setSelected] = useState<TrafficPeriod>("week");
  const tabsId = useId();
  const tabRefs = useRef<Partial<Record<TrafficPeriod, HTMLButtonElement | null>>>({});
  const ranges = acquisitionComparisonRanges(overview.end);
  const read = useEarnedAcquisition({
    start: ranges.month.previous.start,
    end: [ranges.week.current.end, ranges.month.current.end].sort().at(-1)!,
  });
  const sites = read.data?.sites ?? [];
  const cluster = clusterAcquisitionDays(sites);
  const flatkeyDaily = sites.find(site => site.domain === FLATKEY_SEO_SITE)?.daily ?? [];
  const dates = ranges[selected];
  const totals = completeAcquisitionTotal(dates.current, cluster);
  const trend = acquisitionTrend(rangeDays(dates.current), cluster, flatkeyDaily);

  return <>
    <div className={styles.tabs} role="tablist" aria-label="流量环比周期">
      {periods.map(({ key, tab }) => <button key={key} type="button" role="tab"
        id={`${tabsId}-${key}`} aria-controls={`${tabsId}-${key}-panel`} aria-selected={key === selected}
        tabIndex={key === selected ? 0 : -1} ref={element => { tabRefs.current[key] = element; }}
        onClick={() => setSelected(key)} onKeyDown={event => {
          const next = event.key === "Home" ? "week" : event.key === "End" ? "month"
            : event.key === "ArrowLeft" || event.key === "ArrowRight" ? (selected === "week" ? "month" : "week") : null;
          if (!next) return;
          event.preventDefault();
          setSelected(next);
          tabRefs.current[next]?.focus();
        }}>{tab}</button>)}
    </div>
    {periods.map(({ key, title, note }) => <div key={key} id={`${tabsId}-${key}-panel`} role="tabpanel"
      aria-labelledby={`${tabsId}-${key}`} hidden={key !== selected}>
      {key === selected && <>
        <section className={styles.trend} aria-label="全站点 SEO 成果" aria-busy={read.pending || undefined}>
          <div className={styles.trendSummary}>
            <p className={styles.total}>SEO 成果会话 <strong>{chartNumber(totals?.sessions)}</strong>{totals ? " 次" : null}</p>
            <p className={styles.note}>{dates.current.start} — {dates.current.end} · {note}</p>
          </div>
          {read.error ? <div className="loadError" role="alert"><span>{read.error}</span>
            <button type="button" onClick={read.retry}>重试会话数据</button></div>
            : read.pending && !read.data ? <p className={styles.note} role="status">正在读取会话数据…</p>
              : totals === null ? <p className={styles.note}>本期全站点会话数据待归档齐全。</p> : null}
          <LinePlot rows={trend} unit="次会话" detailUnit="次" series={["自然流量", "外链"]}
            rightAxis={{ label: "Flatkey 自然注册率", unit: "%" }} />
          <p className={styles.note}>Flatkey 自然注册率按日计算，为首次获客渠道是自然搜索的去重注册人数除以同渠道当天去重访客数。</p>
          <p className={styles.note}>外链含非广告站外引荐和集群站跳转，排除 X 等社媒帖子及可识别的付费广告。</p>
        </section>
        <div className={styles.periodLayout}>
          {read.data && <ComparisonTable title={title} dates={dates}
            previous={acquisitionComparisonPeriod(dates.previous, sites, cluster)}
            current={acquisitionComparisonPeriod(dates.current, sites, cluster)} />}
          <ModuleShares range={dates.current} overview={overview} />
        </div>
      </>}
    </div>)}
  </>;
}
