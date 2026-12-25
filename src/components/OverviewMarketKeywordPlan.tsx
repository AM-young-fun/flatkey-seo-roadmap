"use client";

import { observationDay } from "@/lib/reporting-clock";
import { isSeoKeywordLanguage } from "@/lib/seo-keyword-scope";
import { marketKeywordBreakthroughCount, marketKeywordPlan } from "@/lib/overview-market-keyword-plan";
import { keywordPageRankTitle } from "@/lib/keyword-page-ranking";
import { displayRankPosition } from "@/lib/rank-display";
import type { OverviewKeywordSummary } from "@/lib/overview-summary";
import { closeoutCoreKey, closeoutMarketShares } from "@/lib/seo-quarter-targets";
import { chartNumber } from "./OverviewCharts";
import styles from "./OverviewCloseout.module.css";
import { SeoAnchor } from "./SeoAnchor";

type CoreKeywords = NonNullable<OverviewKeywordSummary["core"]>;
type Measurements = NonNullable<OverviewKeywordSummary["marketKeywords"]>;
type Binding = Pick<Measurements[number], "country" | "language" | "keyword" | "url">;
type Row = Binding & { preview?: boolean; priority?: "breakthrough" | "content"; volume?: number };
const identity = (word: Binding) => JSON.stringify([closeoutCoreKey(word.country, word.language, word.keyword), word.url]);
const planned: Row[] = marketKeywordPlan.filter(market => isSeoKeywordLanguage(market.language)).flatMap(({ country, language, keywords }) =>
  keywords.map((item, index): Row => ({
    country, language, keyword: item.keyword, preview: item.preview, volume: item.volume,
    url: item.preview ? item.destination : "https://flatkey.ai" + item.destination,
    priority: index < marketKeywordBreakthroughCount ? "breakthrough" : "content",
  })));

function marketLabel({ country, language }: Binding) {
  return closeoutMarketShares.find(market => market.country === country && market.language === language)?.label
    ?? country + " · " + language;
}

export function OverviewMarketKeywordPlan({ core, measurements, rankStatus }: {
  core: CoreKeywords;
  measurements: Measurements;
  rankStatus: "loading" | "failed" | "ready";
}) {
  const coreByPage = new Map(core.map(word => [identity(word), word]));
  const measuredByPage = new Map(measurements.map(word => [identity(word), word]));
  const rows = new Map(planned.map(word => [identity(word), word]));
  for (const word of [...core, ...measurements]) {
    if (!isSeoKeywordLanguage(word.language)) continue;
    const key = identity(word);
    if (!rows.has(key)) rows.set(key, word);
  }
  const emptyRank = rankStatus === "loading" ? "读取中" : rankStatus === "failed" ? "读取失败" : "未取得排名";

  return <section className={styles.marketPlan}>
    <p className={styles.context}>英语和西语共 {rows.size} 条，按国家、语言、原词和页面分别统计。SERP 显示实查自然名次，GSC 显示近 28 个完整日的平均位置、展示、点击和 CTR。预估声量取自 Ahrefs 12 月 7 日的月均搜索量估算。</p>
    <div className={styles.tableWrap} tabIndex={0} role="region" aria-label="英语与西语关键词明细">
      <table className={styles.coreTable} aria-label="英语与西语核心关键词" aria-busy={rankStatus === "loading" || undefined}>
        <thead><tr>{["关键词", "国家与语言", "优先级", "预估声量", "SERP 自然名次", "GSC 平均位置", "绑定页面", "展示", "点击", "CTR"].map(label =>
          <th key={label} scope="col">{label}</th>)}</tr></thead>
        <tbody>{Array.from(rows, ([key, row]) => {
          const target = coreByPage.get(key);
          const data = measuredByPage.get(key) ?? target;
          const metrics = data?.metrics;
          const ranking = data?.ranking;
          const serp = ranking === undefined ? data?.rank : ranking?.source === "serp" ? ranking.position : null;
          const observedAt = ranking?.source === "serp" ? ranking.checkedAt : data?.rankObservedAt;
          const average = ranking?.source === "gsc" ? ranking.position : metrics && metrics.impressions > 0 ? metrics.position : null;
          return <tr key={key}>
            <th scope="row">{row.keyword}</th>
            <td><span className={styles.marketLabel}>{marketLabel(row)}</span></td>
            <td>{row.priority ? <span className={styles.planPriority} data-priority={row.priority}>
              {row.priority === "breakthrough" ? "重点突破" : "先做内容"}</span> : target ? "季度目标" : "核心词"}</td>
            <td><Metric value={row.volume} /></td>
            <td><span title={ranking?.source === "serp" ? keywordPageRankTitle(ranking) : undefined}>
              {serp != null && Number.isFinite(serp) && serp >= 1 ? displayRankPosition(serp) : emptyRank}</span>
              {serp != null && observedAt && <small>{observationDay(observedAt)}</small>}</td>
            <td><span title={ranking?.source === "gsc" ? keywordPageRankTitle(ranking) : undefined}>
              {average != null && Number.isFinite(average) && average >= 1 ? displayRankPosition(average) : "—"}</span>
              {metrics && <small>截至 {metrics.end}</small>}</td>
            <td>{row.url ? <SeoAnchor href={row.url}>{new URL(row.url).pathname}</SeoAnchor> : <span className={styles.pending}>未绑定页面</span>}
              {row.preview && <small>仅测试页 · 待发布审批</small>}
              {!!target?.otherPages?.length && <details className={styles.otherPages}>
                <summary>其他有展示的页面（{target.otherPages.length}）</summary>
                <ul>{target.otherPages.map(page => <li key={page.url}><SeoAnchor href={page.url}>{new URL(page.url).pathname}</SeoAnchor></li>)}</ul>
              </details>}
            </td>
            <td><Metric value={metrics?.impressions} /></td>
            <td><Metric value={metrics?.clicks} /></td>
            <td><Metric value={metrics?.ctr} unit="%" /></td>
          </tr>;
        })}</tbody>
      </table>
    </div>
  </section>;
}

function Metric({ value, unit = "" }: { value?: number | null; unit?: string }) {
  return value == null ? <span className={styles.pending} title="暂无数据">—</span> : <strong>{chartNumber(value)}{unit}</strong>;
}
