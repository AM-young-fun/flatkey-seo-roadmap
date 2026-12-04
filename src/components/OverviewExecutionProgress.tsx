"use client";

import { useEffect, useRef, useState } from "react";
import Link from "@/components/AppLink";
import type { OverviewProgress } from "@/lib/seo-overview-progress";
import { ChartPanel, chartNumber } from "./OverviewCharts";
import { SeoAnchor } from "./SeoAnchor";
import { SeoIndexing404 } from "./SeoIndexing404";
import { useOverviewRead } from "./useSeoAnalytics";
import styles from "./OverviewExecutionProgress.module.css";

const progressUrl = "/api/seo/overview-progress";

function EffectComparison({ before, after }: { before?: number; after?: number }) {
  if (before == null && after == null) return <span className={styles.note}>待归档</span>;
  if (after == null) return <><span>上线前 {chartNumber(before)}</span><small>上线后待归档</small></>;
  if (before == null) return <><span>上线后 {chartNumber(after)}</span><small>上线前缺记录</small></>;
  const delta = after - before;
  return <><span>{chartNumber(before)} → {chartNumber(after)}</span><small data-direction={delta > 0 ? "up" : delta < 0 ? "down" : undefined}>
    {delta ? delta.toLocaleString("zh-CN", { signDisplay: "always" }) : "持平"}</small></>;
}

function RecentEffects({ effects }: { effects: NonNullable<OverviewProgress["effects"]> }) {
  return <>
    <div className={styles.summary}><p>{effects.total} 个已验收页面 · {effects.comparable} 个可对比搜索数据 · {effects.comparableVisits} 个可对比自然搜索会话</p>
      <Link href="/optimization-effects">查看全部优化效果</Link></div>
    {effects.pages.length > 0 && <div className={styles.scroll}>
      <table aria-label="近期优化页面效果">
        <thead><tr><th scope="col">页面与上线日</th><th scope="col">Google 点击</th><th scope="col">Google 展示</th><th scope="col">自然搜索会话</th></tr></thead>
        <tbody>{effects.pages.map(page => <tr key={page.url}>
          <th scope="row"><SeoAnchor href={page.url}>{page.title}</SeoAnchor><small>上线 {page.day}
            {page.before && page.latest ? ` · GSC ${page.before.date} / ${page.latest.date}` : ""}</small></th>
          <td><EffectComparison before={page.before?.clicks} after={page.latest?.clicks} /></td>
          <td><EffectComparison before={page.before?.impressions} after={page.latest?.impressions} /></td>
          <td><EffectComparison before={page.beforeVisits?.visits} after={page.latestVisits?.visits} /></td>
        </tr>)}</tbody>
      </table>
    </div>}
    <p className={styles.note}>上线范围为洛杉矶时间 {effects.start} 至 {effects.end}。优先显示有上线前后数据的最近页面。前后各取最近已归档的可比日。</p>
  </>;
}

export function OverviewExecutionProgress() {
  const section = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    if (location.hash === "#seo-indexing-404" || typeof IntersectionObserver === "undefined") {
      setVisible(true);
      return;
    }
    const target = section.current;
    if (!target) return;
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) { setVisible(true); observer.disconnect(); }
    }, { rootMargin: "420px" });
    observer.observe(target);
    return () => observer.disconnect();
  }, []);
  const { data, error, retry, loading } = useOverviewRead<OverviewProgress>(visible ? progressUrl : null);
  const unavailable = (message: string) => error || data ?
    <div className="loadError" role="alert"><span>{message}</span><button type="button" onClick={retry}>重新加载</button></div> :
    <p className={styles.note} role={loading ? "status" : undefined}>正在读取生产记录…</p>;
  return <div ref={section} className={styles.stack}>
    {visible ? <SeoIndexing404 title="GSC 404 修复进度" /> : <ChartPanel title="GSC 404 修复进度"><p className={styles.note}>正在读取巡检记录…</p></ChartPanel>}
    <ChartPanel title="近期优化效果" className={styles.panel}>
      {data?.effects ? <RecentEffects effects={data.effects} /> : unavailable("优化效果暂时无法读取。")}
    </ChartPanel>
  </div>;
}
