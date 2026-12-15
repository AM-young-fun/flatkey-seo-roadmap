"use client";

import { Fragment, useId, useRef, useState } from "react";
import { seoAcquisitionSites } from "@/lib/seo-earned-acquisition";
import { rangeDays } from "@/lib/seo-analytics";
import { rollingAcquisitionRanges as acquisitionComparisonRanges, latestClosedLa7DayRange, type DateRange } from "@/lib/seo-date-range";
import { OVERVIEW_PAGE_MODULES } from "@/lib/seo-overview-scope";
import { OverviewPageGroupTraffic } from "./OverviewPageGroupTraffic";
import type { TrafficOverview } from "@/lib/seo-traffic-overview";
import { BarPlot, chartNumber, LinePlot } from "./OverviewCharts";
import { useSeoRead } from "./useSeoAnalytics";
import styles from "./SeoTrafficPeriods.module.css";

type ExactPeriodRead = { sites: import("@/lib/seo-acquisition-period").AcquisitionPeriod[]; total: ReturnType<typeof import("@/lib/seo-acquisition-period").acquisitionPeriodTotal>; missingSites: string[] };
function useExactPeriod(range: DateRange) {
  return useSeoRead<ExactPeriodRead>("/api/seo/acquisition-period?" + new URLSearchParams(range), { showFeedback: false });
}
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


function ComparisonTable({ title, dates }: {
  title: string; dates: ReturnType<typeof acquisitionComparisonRanges>["week"];
}) {
  const prior = useExactPeriod(dates.previous);
  const present = useExactPeriod(dates.current);


  const previousRegistrations = prior.data?.sites.find(row => row.site === "flatkey.ai")?.organicRegistrations ?? null;
  const currentRegistrations = present.data?.sites.find(row => row.site === "flatkey.ai")?.organicRegistrations ?? null;
  const daysLabel = (which: "previous" | "current", days: number) => {
    const { start, end } = dates[which];
    return `${start} — ${end}（${days} 天）`;
  };
  return <section className={styles.comparison}>
    <h3>{title}</h3>
    <p className={styles.period}><span><b>上期</b> {daysLabel("previous", rangeDays(dates.previous).length)}</span>
      <span><b>本期</b> {daysLabel("current", rangeDays(dates.current).length)}</span></p>
    {(!prior.data?.total || !present.data?.total) && <p className={styles.period}>全站点合计需覆盖每站的完整统计日。</p>}
    <div className={styles.scroll} tabIndex={0} role="region" aria-label={`${title}会话明细`}>
      <table className={styles.comparisonTable}>
        <thead><tr><th scope="col">指标</th><th scope="col">上期</th><th scope="col">本期</th>
          <th scope="col">增减</th><th scope="col" title="上期大于 0 且两期数据齐全时计算">环比</th></tr></thead>
        <tbody>
          {metrics.map(([key, label]) => <ComparisonRow key={key} label={label} strong={key === "sessions"}
            previous={prior.data?.total?.[key] ?? null} current={present.data?.total?.[key] ?? null} />)}
          <ComparisonRow label="Flatkey 自然搜索注册（人）"
            previous={previousRegistrations} current={currentRegistrations} />

        </tbody>
        <tbody>
          <tr className={styles.siteDivider}><th colSpan={5} scope="rowgroup">各站 SEO 成果会话</th></tr>
          {seoAcquisitionSites.map(site => <ComparisonRow key={site.domain} label={site.name}
            previous={(() => { const row = prior.data?.sites.find(row => row.site === site.domain); return row ? row.organic + row.external + row.owned : null; })()} current={(() => { const row = present.data?.sites.find(row => row.site === site.domain); return row ? row.organic + row.external + row.owned : null; })()}
            coverage={["同窗整段来源待齐", "同窗整段来源待齐"]} />)}
        </tbody>
      </table>
    </div>
    {prior.error || present.error ? <div className="loadError" role="alert"><span>{prior.error ?? present.error}</span>
      <button type="button" onClick={() => { if (prior.error) prior.retry(); if (present.error) present.retry(); }}>重试同窗数据</button></div>
      : prior.pending || present.pending ? <p className={styles.note} role="status">正在读取去重注册数据…</p>
      : (previousRegistrations === null || currentRegistrations === null) && <p className={styles.note}>两期整段注册数据待归档齐全。</p>}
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

function WeeklyTrafficTrend({ end }: { end: string }) {
  const read = useSeoRead<{ weeks: Array<DateRange & { sessions: number | null }> }>(
    "/api/seo/acquisition-period?" + new URLSearchParams({ view: "weekly-trend", end }),
    { showFeedback: false, ttlMs: 120_000 },
  );
  return <section className={styles.weeklyTrend} aria-label="六站周流量趋势" aria-busy={read.pending || undefined}>
    <h3>六站周流量趋势</h3>
    <p className={styles.note}>最近 8 个完整周，按洛杉矶时间周日至周六统计。合计六站自然搜索和非广告引荐，缺站周留空。</p>
    {read.error ? <div className="loadError" role="alert"><span>{read.error}</span>
      <button type="button" onClick={read.retry}>重试周流量</button></div>
      : read.pending && !read.data ? <p className={styles.note} role="status">正在读取周流量…</p>
        : <LinePlot rows={read.data?.weeks.map(week => ({
          label: week.end.slice(5), detailLabel: `${week.start} — ${week.end}`, value: week.sessions,
        })) ?? []} unit="次会话" detailUnit="次" series={["SEO 成果会话"]} interval="周" />}
  </section>;
}

const periods = [
  { key: "week", tab: "近 7 天", title: "滚动 7 天环比", note: "洛杉矶完整日 · 六站 SEO 成果" },
  { key: "month", tab: "近 30 天", title: "滚动 30 天环比", note: "洛杉矶完整日 · 六站 SEO 成果" },
] as const;

type TrafficPeriod = typeof periods[number]["key"];

export function SeoTrafficPeriods({ overview, cutoff }: { overview: TrafficOverview; cutoff?: string }) {
  const [selected, setSelected] = useState<TrafficPeriod>("week");
  const tabsId = useId();
  const tabRefs = useRef<Partial<Record<TrafficPeriod, HTMLButtonElement | null>>>({});
  const [asOf] = useState(() => latestClosedLa7DayRange().end);
  const end = cutoff ?? asOf;
  const ranges = acquisitionComparisonRanges(end);
  const dates = ranges[selected];
  const exact = useExactPeriod(dates.current);
  const totals = exact.data?.total ?? null;
  const trend = rangeDays(dates.current).map(label => {
    const rows = exact.data?.sites.map(site => site.daily?.find(day => day.date === label));
    const complete = rows?.length === 6 && rows.every(Boolean);
    return { label, value: complete ? rows.reduce((n, row) => n + row!.organic, 0) : null, prior: complete ? rows.reduce((n, row) => n + row!.external + row!.owned, 0) : null };
  });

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
      {key === selected && <div className={styles.periodLayout}>
        <ComparisonTable title={title} dates={dates} />
        <div className={styles.periodCharts}>
          <ModuleShares range={dates.current} overview={overview} />
          <section className={styles.trend} aria-label="全站点 SEO 成果" aria-busy={exact.pending || undefined}>
            <div className={styles.trendSummary}>
              <p className={styles.total}>SEO 成果会话 <strong>{chartNumber(totals?.sessions)}</strong>{totals ? " 次" : null}</p>
              <p className={styles.note}>{dates.current.start} — {dates.current.end} · {note}</p>
            </div>
            {exact.error ? <div className="loadError" role="alert"><span>{exact.error}</span>
              <button type="button" onClick={exact.retry}>重试会话数据</button></div>
              : exact.pending && !exact.data ? <p className={styles.note} role="status">正在读取会话数据…</p>
                : totals === null ? <p className={styles.note}>本期六站同窗来源待齐：{exact.data?.missingSites.join("、") ?? "正在读取"}。</p> : null}
            <LinePlot rows={trend} unit="次会话" detailUnit="次" series={["自然流量", "外链"]} />
            <p className={styles.note}>逐日曲线仅合计同一洛杉矶日期的六站实测来源；缺站日留空。跨日会话使逐日和可能不同于整段 GA4，会话卡片与环比使用整段实测值。注册按整段去重。</p>
            <p className={styles.note}>外链含非广告站外引荐和集群站跳转，排除 X 等社媒帖子及可识别的付费广告。</p>
          </section>
        </div>
      </div>}
    </div>)}
    <OverviewPageGroupTraffic cutoff={end} />
    <WeeklyTrafficTrend end={end} />
  </>;
}
