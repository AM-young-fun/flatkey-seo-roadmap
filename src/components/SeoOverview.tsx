"use client";

import { SeoAnchor } from "./SeoAnchor";
import { useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { ArrowDown } from "lucide-react";
import type { NativePreview, NativeSitePreview } from "@/lib/seo-signals";
import type { OverviewKeywordSummary, OverviewTrafficGoal } from "@/lib/overview-summary";
import { PageHeader } from "./PageHeader";
import { useSeoRange } from "./SeoDateControl";
import { ChartPanel } from "./OverviewCharts";
import { OverviewKeywordProgress, OverviewGoalSection } from "./OverviewGrowthCharts";
import { useOverviewRead } from "./useSeoAnalytics";
import { TrafficRegistrationSummary, useTrafficSummaryTrend } from "./TrafficRegistrationSummary";
import { OverviewWeeklyDelivery } from "./OverviewWeeklyDelivery";
import { OverviewExecutionProgress } from "./OverviewExecutionProgress";
import workspace from "./SeoWorkspace.module.css";
import styles from "./SeoOverview.module.css";

const keywordSummaryUrl = "/api/seo/growth?view=overview-summary";
const GrowthTopicNetwork = dynamic(() => import("./GrowthTopicWorkspace").then(module => module.GrowthTopicNetwork), {
  ssr: false,
  loading: () => <ChartPanel title="话题关系图"><p role="status">正在打开关系图…</p></ChartPanel>,
});

function OverviewTopicNetwork() {
  const container = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    if (visible || !container.current || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) setVisible(true);
    }, { rootMargin: "120px" });
    observer.observe(container.current);
    return () => observer.disconnect();
  }, [visible]);
  return <div ref={container} id="topic-network" className={styles.network}>
    {visible ? <GrowthTopicNetwork /> : <ChartPanel title="话题关系图"><button type="button" onClick={() => setVisible(true)}>加载关系图</button></ChartPanel>}
  </div>;
}

type SitePreview = Pick<NativeSitePreview, "site" | "ga4Timezone"> & {
  rows: Pick<NativeSitePreview["rows"][number], "metric" | "sessions" | "quality" | "observedAt">[];
  search?: Pick<NonNullable<NativeSitePreview["search"]>, "status" | "observedAt" | "clicks" | "impressions" | "position">;
};
type Preview = Pick<NativePreview, "site" | "date" | "rows" | "timezone" | "search"> & {sites?:SitePreview[]; pendingDate?:string};

function NativeSessions() {
  const { data, error } = useOverviewRead<{ preview: Preview | null }>("/api/seo/overview-progress?view=native-preview");
  const [selected, setSelected] = useState("flatkey.ai");
  if (error) return <p role="status">无法加载初步数据</p>;
  const preview = data?.preview;
  if (!preview) return null;
  const { sites } = preview;
  const current = sites?.find(s=>s.site===selected) ?? sites?.[0];
  const rows = current?.rows ?? preview.rows ?? [];
  const search = current?.search ?? preview.search;
  const zone = current?.ga4Timezone ?? preview.timezone;
  const time = new Intl.DateTimeFormat("zh-CN", { timeZone: preview.timezone, hour:"2-digit", minute:"2-digit", hourCycle:"h23" });
  const total = rows.find(row => row.metric === "totalSessions");
  const organic = rows.find(row => row.metric === "organicSessions");
  return <section className={styles.native} aria-labelledby="native-sessions">
    {sites && <div className={styles.nativeSites} role="group" aria-label="选择要对比的站点">
      {sites.map(s=><button type="button" key={s.site} aria-pressed={s.site===current?.site}
        onClick={()=>setSelected(s.site)}>{s.site}</button>)}
    </div>}
    <header>
      <h2 id="native-sessions">GA4 初步数据</h2>
      <span>{current?.site ?? preview.site} · {preview.date} · Los Angeles</span>
      {zone==="Asia/Shanghai" && <span>GA4 资源使用北京时间，按小时对齐洛杉矶日期</span>}
      {preview.pendingDate && <span>洛杉矶 {preview.pendingDate} 数据待核</span>}
      <span>{rows.length?"未采样，报告覆盖率 100%":"GA4 指标待核"}</span>
    </header>
    {[{label:"全站会话数", row:total}, {label:"自然搜索会话数", row:organic}].map(({label, row}) =>
      <div key={label}>
        <span>{label}</span>
        {row ? <>
          <strong>{row.quality==="empty"?"没有数据":row.sessions?.toLocaleString("zh-CN")}</strong>
          <time dateTime={row.observedAt}>{time.format(new Date(row.observedAt))} LA{row.quality!=="empty" && (row.quality==="intraday"?" · 日内数据":" · 每日数据")}</time>
        </> : <strong>待核</strong>}
      </div>)}
    {(sites||search) && <div className={styles.search}>
      <header>
        <h2>{search?.status==="partial"?"Search Console 网页搜索部分数据":"Search Console 网页搜索"}</h2>
        {search ? <time dateTime={search.observedAt}>{preview.date} · {time.format(new Date(search.observedAt))} LA</time> : <span>数据未知</span>}
      </header>
      <div><span>点击次数</span><strong>{search?.clicks.toLocaleString("zh-CN") ?? "未知"}</strong></div>
      <div><span>展示次数</span><strong>{search?.impressions.toLocaleString("zh-CN") ?? "未知"}</strong></div>
      <div><span>点击率</span><strong>{search?.impressions?(search.clicks / search.impressions).toLocaleString("zh-CN",{style:"percent",maximumFractionDigits:2}):"未知"}</strong></div>
      <div><span>平均排名</span><strong>{search?.position ?? "未知"}</strong></div>
    </div>}
  </section>;
}

export function SeoOverview() {
  const context = useSeoRange("America/Los_Angeles");
  const goal = useOverviewRead<OverviewTrafficGoal>("/api/seo/growth/strategy?view=overview-goal");
  const growth = useOverviewRead<OverviewKeywordSummary>(keywordSummaryUrl);
  const traffic = useTrafficSummaryTrend(context);
  return <main className={workspace.shell}>
    <PageHeader active="overview" />
    <div className={styles.content}>
      <div className={styles.heading}>
        <h1>流量与 SEO 总览</h1>
        <nav className={styles.shortcuts} aria-label="总览快速定位">
          <SeoAnchor href="#flatkey-traffic-registration">流量趋势<ArrowDown size={14} aria-hidden="true" /></SeoAnchor>
          <SeoAnchor href="#core-keywords">核心词<ArrowDown size={14} aria-hidden="true" /></SeoAnchor>
          <SeoAnchor href="#topic-network">话题关系<ArrowDown size={14} aria-hidden="true" /></SeoAnchor>
        </nav>
      </div>
      <div className={styles.summary}>
        <OverviewGoalSection traffic={goal} />
        <OverviewWeeklyDelivery />
      </div>
      <NativeSessions />
      <TrafficRegistrationSummary dates={context} read={traffic} />
      <OverviewKeywordProgress growth={growth} />
      <OverviewTopicNetwork />
      <OverviewExecutionProgress />
    </div>
  </main>;
}
