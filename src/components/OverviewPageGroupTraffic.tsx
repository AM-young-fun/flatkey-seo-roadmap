"use client";

import { useId, useRef, useState } from "react";
import { ChevronDown } from "lucide-react";
import { weeklyAcquisitionRanges } from "@/lib/seo-acquisition-period";
import { previousRange } from "@/lib/seo-date-range";
import type { PageGroupChanges } from "@/lib/seo-page-group-changes";
import { TRAFFIC_SUMMARY_PAGE_GROUPS, type TrafficSummaryTrend } from "@/lib/seo-traffic-summary";
import { OverviewTrafficItemTable } from "./OverviewTrafficItemTable";
import { SeoAnchor } from "./SeoAnchor";
import { chartNumber } from "./OverviewCharts";
import { useSeoRead } from "./useSeoAnalytics";
import styles from "./SeoTrafficPeriods.module.css";

const sign = (value: number | null) => (value !== null && value > 0 ? "+" : "") + chartNumber(value);
const metricChange = (previous: number, current: number) =>
  chartNumber(previous) + " → " + chartNumber(current) + "（" + sign(current - previous) + "）";

function Evidence({ coverage, group }: {
  coverage: PageGroupChanges["coverage"]; group: PageGroupChanges["groups"][number];
}) {
  return <div className={styles.changeEvidence}>
    <h4>自然搜索入口涨跌页</h4>
    {group.pages.length ? <ul>{group.pages.map(page => <li key={page.url}>
      <SeoAnchor href={page.url} target="_blank" rel="noreferrer">{new URL(page.url).pathname}</SeoAnchor> · {metricChange(page.previous, page.current)} 次会话
      {page.update && <small>同期上线记录 · {page.update.title} · {new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles" }).format(new Date(page.update.publishedAt))}</small>}
    </li>)}</ul> : <p className={styles.note}>{coverage.previous.landingDays === 7 && coverage.current.landingDays === 7
      ? "暂无可列出的入口页涨跌。" : "GA4 入口页归档覆盖上周 " + coverage.previous.landingDays + "/7 天、本周 " + coverage.current.landingDays + "/7 天。"}</p>}
    <h4>搜索词涨跌与复核重点</h4>
    {group.queries.length ? <ul>{group.queries.map(row => <li key={JSON.stringify([row.url, row.query])}>
      <strong>{row.query}</strong> · {metricChange(row.previous, row.current)} 次可见查询点击
      <small><SeoAnchor href={row.url} target="_blank" rel="noreferrer">{new URL(row.url).pathname}</SeoAnchor></small>
      {row.previousData && row.currentData && <small>展示 {chartNumber(row.previousData.impressions)} → {chartNumber(row.currentData.impressions)}
        {" · "}平均排名 {chartNumber(row.previousData.position)} → {chartNumber(row.currentData.position)}
        {" · "}点击率 {ctr(row.previousData)} → {ctr(row.currentData)}</small>}
      <small>重点复核 · {row.focus}</small>
    </li>)}</ul> : <p className={styles.note}>{!coverage.previous.searchPartial && !coverage.current.searchPartial
      ? "可见查询中暂无点击涨跌。" : "GSC 搜索词同窗证据待齐，上周 " + coverage.previous.searchDays + "/7 天、本周 " + coverage.current.searchDays + "/7 天有归档。"}</p>}
  </div>;
}

const ctr = ({ clicks, impressions }: { clicks: number; impressions: number }) =>
  impressions ? chartNumber(clicks / impressions * 100) + "%" : "—";

function ChannelChanges({ reports }: { reports: (Record<string, number> | undefined)[] }) {
  const labels: Record<string, string> = {
    Direct: "直接访问", Referral: "引荐访问", "Organic Search": "自然搜索", "Paid Search": "付费搜索",
    "Organic Social": "自然社媒", "Organic Video": "自然视频", Unassigned: "未归类",
  };
  if (reports.length !== 14 || reports.some(row => !row)) {
    return <p className={styles.note}>分渠道证据覆盖 {reports.filter(Boolean).length}/14 天。</p>;
  }
  const byChannel = new Map<string, { prior: number; current: number }>();
  reports.forEach((report, index) => {
    for (const [channel, count] of Object.entries(report ?? {})) {
      const totals = byChannel.get(channel) ?? { prior: 0, current: 0 };
      if (index < 7) totals.prior += count;
      else totals.current += count;
      byChannel.set(channel, totals);
    }
  });
  const changed = [...byChannel].filter(([, row]) => row.prior !== row.current)
    .sort(([, a], [, b]) => Math.abs(b.current - b.prior) - Math.abs(a.current - a.prior));
  return changed.length ? <ul>{changed.slice(0, 5).map(([key, row]) => <li key={key}>
    {labels[key] ?? key} · {metricChange(row.prior, row.current)} 次会话
  </li>)}</ul> : <p className={styles.note}>各渠道会话与上周持平。</p>;
}

type PageGroup = typeof TRAFFIC_SUMMARY_PAGE_GROUPS[number][0];

export function OverviewPageGroupTraffic({ cutoff }: { cutoff: string }) {
  const [selected, select] = useState<PageGroup>("modelDetail");
  const [showEvidence, setShowEvidence] = useState(false);
  const id = useId();
  const tabRefs = useRef<Partial<Record<PageGroup, HTMLButtonElement | null>>>({});
  const range = weeklyAcquisitionRanges(cutoff).at(-1)!;
  const previous = previousRange(range);
  const read = useSeoRead<TrafficSummaryTrend>("/api/seo/traffic-summary?" + new URLSearchParams({
    view: "page-group-detail", start: previous.start, end: range.end,
  }), { showFeedback: false, ttlMs: 120_000 });
  const evidence = useSeoRead<PageGroupChanges>(showEvidence ? "/api/seo/analytics?" + new URLSearchParams({
    view: "page-group-changes", end: cutoff,
  }) : null, { showFeedback: false, ttlMs: 120_000 });
  const daily = read.data?.daily;
  const group = evidence.data?.groups.find(candidate => candidate.key === selected);

  return <section className={styles.comparison} aria-labelledby={id + "-heading"} aria-busy={read.pending || undefined}>
    <h3 id={id + "-heading"}>页面流量周环比</h3>
    <p className={styles.period}>洛杉矶时间 · 上周 {previous.start} — {previous.end} · 本周 {range.start} — {range.end}</p>
    <div className={`${styles.tabs} ${styles.trafficTabs}`} role="tablist" aria-label="页面流量">
      {TRAFFIC_SUMMARY_PAGE_GROUPS.map(([key, label]) => <button key={key} type="button" role="tab"
        id={id + "-" + key} aria-controls={id + "-" + key + "-panel"} aria-selected={selected === key}
        tabIndex={selected === key ? 0 : -1} ref={element => { tabRefs.current[key] = element; }}
        onClick={() => select(key)} onKeyDown={event => {
          const next = event.key === "Home" ? "modelDetail" : event.key === "End" ? "blogArticle"
            : ["ArrowLeft", "ArrowRight"].includes(event.key) ? (selected === "modelDetail" ? "blogArticle" : "modelDetail") : null;
          if (!next) return;
          event.preventDefault();
          select(next);
          tabRefs.current[next]?.focus();
        }}>{label}</button>)}
    </div>
    {TRAFFIC_SUMMARY_PAGE_GROUPS.map(([key]) => <div key={key} id={id + "-" + key + "-panel"} role="tabpanel"
      aria-labelledby={id + "-" + key} hidden={selected !== key}>
      {selected === key && (daily ? <OverviewTrafficItemTable group={key} daily={daily} footerAction={
        <button type="button" className={styles.trafficDiagnosticToggle} aria-expanded={showEvidence}
          aria-controls={id + "-diagnostics"} onClick={() => setShowEvidence(open => !open)}>
          查看涨跌原因 <ChevronDown size={14} aria-hidden="true" />
        </button>
      } />
        : read.error ? <div className="loadError" role="alert"><span>{read.error}</span>
          <button type="button" onClick={read.retry}>重试页面流量</button></div>
          : <p className={styles.note} role="status">正在读取页面流量…</p>)}
    </div>)}
    {daily && <div id={id + "-diagnostics"} className={styles.trafficDiagnostics} hidden={!showEvidence}>
      {showEvidence && <>
        <div className={styles.changeEvidence}>
          <h4>总流量涨跌来源</h4>
          <ChannelChanges reports={daily.map(day => {
            const sessions = day.modules[selected]?.totalSessions, channels = day.channels?.[selected];
            if (sessions === 0) return {};
            if (!channels) return undefined;
            const reportTotal = day.channelReportTotals?.[selected] ?? Object.values(channels).reduce((sum, count) => sum + count, 0);
            return reportTotal === sessions ? channels : undefined;
          })} />
        </div>
        {group && evidence.data ? <Evidence group={group} coverage={evidence.data.coverage} />
          : evidence.error ? <div className="loadError" role="alert"><span>{evidence.error}</span>
            <button type="button" onClick={evidence.retry}>重试分析证据</button></div>
          : <p className={styles.note} role="status">正在读取页面和搜索词涨跌证据…</p>}
        <p className={styles.note}>GA4 会话已排除已知机器人和爬虫，明细之和可能与独立估算的合计略有差异。搜索词点击、展示和排名来自 GSC。</p>
      </>}
    </div>}
  </section>;
}
