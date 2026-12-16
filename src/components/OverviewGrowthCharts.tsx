"use client";
import type { OverviewKeywordSummary, OverviewTrafficGoal } from "@/lib/overview-summary";
import type { SeoReadState } from "./useSeoAnalytics";
import { ChartPanel, chartNumber } from "./OverviewCharts";
import closeout from "./OverviewCloseout.module.css";
import { CLOSEOUT_TRAFFIC_TARGET, closeoutCoreGoals, closeoutCoreKeywords } from "@/lib/seo-quarter-targets";
import { OverviewMarketKeywordPlan } from "./OverviewMarketKeywordPlan";
import { RankingTrend } from "./RankingTrend";

const shortDay = (day: string) => `${Number(day.slice(5, 7))}月${Number(day.slice(8, 10))}日`;

type CoreKeywords = NonNullable<OverviewKeywordSummary["core"]>;

const defaultCoreKeywords: CoreKeywords = closeoutCoreKeywords.map(word => ({
  keyword: word.keyword, country: word.country, language: word.language, url: "https://flatkey.ai" + word.path,
  rank: null, ranking: null, rankObservedAt: null, rankTarget: word.rankTarget, goal: closeoutCoreGoals(word), metrics: null, otherPages: [], queryCheckedThrough: null,
  baseline: "baseline" in word ? word.baseline : null,
}));

export function OverviewGoalCharts({ traffic, trafficStatus }: {
  traffic: OverviewTrafficGoal | null;
  trafficStatus?: React.ReactNode;
}) {
  const rollingPending = traffic?.mode === "rolling" && traffic.sessions === null;
  const latestClosedEnd = traffic?.latestClosedEnd;
  const archivedEnd = traffic?.period.end;
  const archiveLag = traffic?.mode === "rolling" && Boolean(latestClosedEnd && archivedEnd && archivedEnd < latestClosedEnd);
  const fallback = rollingPending ? traffic.fallback : null;
  const window = fallback ?? traffic?.period;
  const sessions = traffic?.sessions ?? fallback?.sessions ?? null;
  const sources = fallback?.sources ?? traffic?.sources;
  const monthly = traffic?.monthly;
  const monthlyDaily = monthly?.dailySessions ?? null;
  const trafficDay = sessions !== null ? window?.end : null;
  const progress = monthlyDaily === null ? null : monthlyDaily / CLOSEOUT_TRAFFIC_TARGET * 100;
  const note = [traffic ? `剩余 ${traffic.daysRemaining} 天` : null, trafficDay ? `流量截至 ${shortDay(trafficDay)}` : null].filter(Boolean).join(" · ");

  return <ChartPanel title="2026 收官季目标进度" note={note} className={closeout.panel}>
    <section className={closeout.traffic} aria-labelledby="closeout-traffic">
      <h3 id="closeout-traffic">六站 SEO 成果会话</h3>
      <dl className={closeout.trafficStats}>
        <div><dt>{traffic?.mode === "final" ? "季末实绩" : fallback ? "上次归档 7 日合计" : archiveLag ? "最近归档 7 日合计" : "最近 7 日合计"}</dt>
          <dd className={closeout.primaryValue}>{sessions === null ? <small>待采集</small> : <>{chartNumber(sessions)} <small>次</small></>}</dd></div>
        <div><dt>近 30 日日均</dt>
          <dd className={closeout.primaryValue}>{monthlyDaily === null ? <small>待采集</small> : <>{chartNumber(monthlyDaily)} <small>次/天</small></>}</dd>
          {monthly && <p>{shortRange(monthly.start, monthly.end)}</p>}</div>
        <div><dt>季度日均目标</dt><dd>{chartNumber(CLOSEOUT_TRAFFIC_TARGET)} <small>次/天</small></dd></div>
      </dl>
      {progress !== null && monthlyDaily !== null && <div className={closeout.progress}>
        <div><span>季度目标达成率 <b>{chartNumber(progress)}%</b>（按近 30 日日均）</span>
          <span>{monthlyDaily >= CLOSEOUT_TRAFFIC_TARGET ? "已达季度目标" : `距目标 ${chartNumber(CLOSEOUT_TRAFFIC_TARGET - monthlyDaily)} 次/天`}</span></div>
        <progress aria-label="季度流量目标达成率" max={CLOSEOUT_TRAFFIC_TARGET} value={Math.min(monthlyDaily, CLOSEOUT_TRAFFIC_TARGET)} />
      </div>}
      {rollingPending ? <p className={closeout.context}>洛杉矶 {shortDay(traffic.period.end)} 截止窗口待采{fallback && `，当前显示 ${shortRange(fallback.start, fallback.end)} 合计`}。</p>
        : trafficDay && window && <p className={closeout.context}>洛杉矶 {shortRange(window.start, window.end)} · 7 个完整自然日</p>}
      {archiveLag && latestClosedEnd && archivedEnd && <p className={closeout.context}>洛杉矶 {shortDay(latestClosedEnd)} 截止窗口待归档，当前展示截至 {shortDay(archivedEnd)} 的数据。</p>}
      {sources && <p className={closeout.context}>自然搜索 {chartNumber(sources.organic)} 次 · 非广告外链 {chartNumber(sources.referrals)} 次</p>}
      <p className={closeout.context}>六站按洛杉矶完整日统计。非广告外链含集群站跳转。任一站同窗数据不全时显示待采集。</p>
      {trafficStatus}
    </section>
  </ChartPanel>;
}

const shortRange = (start: string, end: string) => `${shortDay(start)}–${shortDay(end)}`;

export function OverviewReadFailure({ title, error, retry }: { title: string; error: string; retry: () => void }) {
  return <ChartPanel title={title} note="">
    <div className="loadError" role="alert"><span>{error}</span><button type="button" onClick={retry}>重新加载</button></div>
  </ChartPanel>;
}

export function OverviewGoalSection({ traffic }: { traffic: SeoReadState<OverviewTrafficGoal> }) {
  return <OverviewGoalCharts traffic={traffic.data}
    trafficStatus={traffic.error ? <div className="loadError" role="alert"><span>{traffic.error}</span><button type="button" onClick={traffic.retry}>重新加载</button></div>
      : traffic.loading ? <p role="status">正在读取季度流量目标…</p> : undefined} />;
}

function KeywordReadError({ error, retry }: { error: string; retry: () => void }) {
  return <div className="loadError" role="alert"><span>{error}</span><button type="button" onClick={retry}>重新加载</button></div>;
}

export function OverviewKeywordProgress({ growth }: { growth: SeoReadState<OverviewKeywordSummary> }) {
  return <>
    <RankingTrend chartsOnly overview />
    <ChartPanel id="core-keywords" title="核心关键词明细" className={closeout.panel}>
      {growth.error && <KeywordReadError error={growth.error} retry={growth.retry} />}
      {growth.data?.marketKeywordNote && <p role="status" className={closeout.context}>{growth.data.marketKeywordNote}</p>}
      <OverviewMarketKeywordPlan core={growth.data?.core ?? defaultCoreKeywords} measurements={growth.data?.marketKeywords ?? []}
        rankStatus={growth.loading ? "loading" : growth.error ? "failed" : "ready"} />
    </ChartPanel>
  </>;
}
