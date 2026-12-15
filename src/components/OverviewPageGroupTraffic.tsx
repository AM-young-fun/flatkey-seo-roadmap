"use client";

import { weeklyAcquisitionRanges } from "@/lib/seo-acquisition-period";
import { previousRange } from "@/lib/seo-date-range";
import type { PageGroupChanges } from "@/lib/seo-page-group-changes";
import { TRAFFIC_SUMMARY_PAGE_GROUPS, type TrafficSummaryTrend } from "@/lib/seo-traffic-summary";
import { OverviewTrafficItemTable } from "./OverviewTrafficItemTable";
import { SeoAnchor } from "./SeoAnchor";
import { chartNumber, LinePlot } from "./OverviewCharts";
import { useSeoRead } from "./useSeoAnalytics";
import styles from "./SeoTrafficPeriods.module.css";

const series = ["总会话", "自然搜索会话"] as const;
const sign = (value: number | null) => (value !== null && value > 0 ? "+" : "") + chartNumber(value);
const metricChange = (previous: number, current: number) =>
  chartNumber(previous) + " → " + chartNumber(current) + "（" + sign(current - previous) + "）";

function Evidence({ coverage, group }: {
  coverage: PageGroupChanges["coverage"]; group: PageGroupChanges["groups"][number];
}) {
  return <div className={styles.changeEvidence}>
    <h5>自然搜索入口涨跌页</h5>
    {group.pages.length ? <ul>{group.pages.map(page => <li key={page.url}>
      <SeoAnchor href={page.url} target="_blank" rel="noreferrer">{new URL(page.url).pathname}</SeoAnchor> · {metricChange(page.previous, page.current)} 次会话
      {page.update && <small>同期上线记录 · {page.update.title} · {new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles" }).format(new Date(page.update.publishedAt))}</small>}
    </li>)}</ul> : <p className={styles.note}>{coverage.previous.landingDays === 7 && coverage.current.landingDays === 7
      ? "暂无可列出的入口页涨跌。" : "GA4 入口页归档覆盖上周 " + coverage.previous.landingDays + "/7 天、本周 " + coverage.current.landingDays + "/7 天。"}</p>}
    <h5>搜索词涨跌与复核重点</h5>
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

function weekTotal(values: (number | null | undefined)[]) {
  const known = values.filter((value): value is number => value != null);
  return { value: known.length === 7 ? known.reduce((sum, value) => sum + value, 0) : null, days: known.length };
}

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

export function OverviewPageGroupTraffic({ cutoff }: { cutoff: string }) {
  const range = weeklyAcquisitionRanges(cutoff).at(-1)!;
  const previous = previousRange(range);
  const read = useSeoRead<TrafficSummaryTrend>("/api/seo/traffic-summary?" + new URLSearchParams({
    view: "page-group-detail", start: previous.start, end: range.end,
  }), { showFeedback: false, ttlMs: 120_000 });
  const evidence = useSeoRead<PageGroupChanges>("/api/seo/analytics?" + new URLSearchParams({
    view: "page-group-changes", end: cutoff,
  }), { showFeedback: false, ttlMs: 120_000 });
  const daily = read.data?.daily;
  return <section className={styles.comparison} aria-label="Flatkey 模型详情与博客文章周环比" aria-busy={read.pending || evidence.pending || undefined}>
    <h3>Flatkey 模型详情与博客文章周环比</h3>
    <p className={styles.period}>上周 {previous.start} — {previous.end} · 本周 {range.start} — {range.end} · 洛杉矶完整周（周日至周六）</p>
    <p className={styles.note}>按会话着陆页统计，区间会话按日累计。GA4 已排除已知机器人和爬虫。模型按型号合并各语言页面，博客按单篇文章网址统计。</p>
    {read.error && <div className="loadError" role="alert"><span>{read.error}</span>
      <button type="button" onClick={read.retry}>重试页面流量</button></div>}
    {!daily && !read.error && <p className={styles.note} role="status">正在读取页面流量…</p>}
    <div className={styles.pageGroupCharts}>
      {TRAFFIC_SUMMARY_PAGE_GROUPS.map(([key, label]) => {
        const points = daily?.map(day => day.modules[key]) ?? [];
        const group = evidence.data?.groups.find(candidate => candidate.key === key);
        return <section key={key} className={styles.trend} aria-label={label}>
          <h4>{label}</h4>
          {daily && <>
            <div className={styles.scroll} role="region" aria-label={label + "周环比"} tabIndex={0}>
              <table className={styles.comparisonTable}>
                <thead><tr><th scope="col">会话</th><th scope="col">上周</th><th scope="col">本周</th>
                  <th scope="col">增减</th><th scope="col">环比</th></tr></thead>
                <tbody>{[...series, "其他渠道会话"].map((metric, index) => {
                  const values = points.map(row => {
                    if (index === 0) return row?.totalSessions;
                    if (index === 1) return row?.organicSessions;
                    return row?.totalSessions == null || row.organicSessions == null || row.totalSessions < row.organicSessions
                      ? null : row.totalSessions - row.organicSessions;
                  });
                  const prior = weekTotal(values.slice(0, 7)), current = weekTotal(values.slice(7));
                  const delta = prior.value === null || current.value === null ? null : current.value - prior.value;
                  return <tr key={metric}><th scope="row">{metric}</th>
                    {[prior, current].map(({ value, days }, period) => <td key={period}>{chartNumber(value)}
                      {value === null && <small>{days}/7 天</small>}</td>)}
                    <td>{sign(delta)}</td><td>{delta !== null && prior.value ? sign(delta / prior.value * 100) + "%" : "—"}</td>
                  </tr>;
                })}</tbody>
              </table>
            </div>
            <div className={styles.changeEvidence}>
              <h5>总流量涨跌来源</h5>
              <ChannelChanges reports={daily.map(day => {
                const sessions = day.modules[key]?.totalSessions, channels = day.channels?.[key];
                if (sessions === 0) return {};
                if (!channels) return undefined;
                const reportTotal = day.channelReportTotals?.[key] ?? Object.values(channels).reduce((sum, count) => sum + count, 0);
                return reportTotal === sessions ? channels : undefined;
              })} />
            </div>
            <LinePlot rows={daily.map(({ date }, index) => ({
              label: date.slice(5), detailLabel: date,
              value: points[index]?.totalSessions ?? null, prior: points[index]?.organicSessions ?? null,
            }))} unit="次会话" detailUnit="次" series={series} />
          </>}
          {group && evidence.data && <Evidence group={group} coverage={evidence.data.coverage} />}
        </section>;
      })}
    </div>
    {daily && TRAFFIC_SUMMARY_PAGE_GROUPS.map(([key]) => <OverviewTrafficItemTable key={key} group={key} daily={daily} />)}
    {evidence.error ? <div className="loadError" role="alert"><span>{evidence.error}</span>
      <button type="button" onClick={evidence.retry}>重试分析证据</button></div> : evidence.pending
      ? <p className={styles.note} role="status">正在读取页面与搜索词涨跌证据…</p> : null}
    <p className={styles.note}>会话来自 GA4，搜索词点击来自 GSC。GA4 分别估算汇总和明细，明细之和可能与汇总略有差异。同期内容改动和搜索指标变化用作复核线索。</p>
  </section>;
}
