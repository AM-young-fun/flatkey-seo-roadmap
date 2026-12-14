"use client";

import { useId, useRef, useState } from "react";
import { marketKeywordBreakthroughCount, marketKeywordPlan } from "@/lib/overview-market-keyword-plan";
import { keywordPageRankTitle } from "@/lib/keyword-page-ranking";
import { displayRankPosition, NO_RANK } from "@/lib/rank-display";
import type { OverviewKeywordSummary } from "@/lib/overview-summary";
import { closeoutCoreKey } from "@/lib/seo-quarter-targets";
import { chartNumber } from "./OverviewCharts";
import styles from "./OverviewCloseout.module.css";
import { SeoAnchor } from "./SeoAnchor";

type CoreKeywords = NonNullable<OverviewKeywordSummary["core"]>;
type Measurements = NonNullable<OverviewKeywordSummary["marketKeywords"]>;
const identity = (word: { keyword: string; country: string; language: string }) =>
  closeoutCoreKey(word.country, word.language, word.keyword);

export function OverviewMarketKeywordPlan({ core, measurements, rankStatus }: {
  core: CoreKeywords;
  measurements: Measurements;
  rankStatus: "loading" | "failed" | "ready";
}) {
  const [selected, setSelected] = useState(marketKeywordPlan[0].id);
  const id = useId();
  const buttons = useRef<Record<string, HTMLButtonElement | null>>({});
  const coreByWord = new Map(core.map(word => [identity(word), word]));
  const measuredByWord = new Map(measurements.map(word => [identity(word), word]));
  const plannedWords = new Set<string>();

  const markets = marketKeywordPlan.map(({ id, label, country, language, keywords }) => {
    const planRows = keywords.map((item, index) => {
      const key = closeoutCoreKey(country, language, item.keyword);
      plannedWords.add(key);
      const url = item.preview ? item.destination : "https://flatkey.ai" + item.destination;
      const previous = coreByWord.get(key);
      const corePage = previous?.url === url ? previous : undefined;
      const measured = measuredByWord.get(key);
      return {
        key, keyword: item.keyword, url, preview: Boolean(item.preview),
        priority: index < marketKeywordBreakthroughCount ? "breakthrough" : "content",
        volume: item.volume, data: (measured?.url === url ? measured : undefined) ?? corePage,
        alternate: previous && !corePage ? previous.url : undefined, otherPages: corePage?.otherPages,
        market: null,
      };
    });

    return { id, label, rows: [...planRows, ...core
      .filter(word => word.country === country && word.language === language && !plannedWords.has(identity(word)))
      .map(word => coreRow(word, null))] };
  });
  const otherRows = core.filter(word => !plannedWords.has(identity(word))
    && !marketKeywordPlan.some(market => market.country === word.country && market.language === word.language));
  if (otherRows.length) {
    markets.push({ id: "other", label: "其他市场", rows: otherRows.map(word => coreRow(word, word.country + " · " + word.language)) });
  }

  const active = markets.find(market => market.id === selected) ?? markets[0];
  const emptyRank = rankStatus === "loading" ? "读取中" : rankStatus === "failed" ? "读取失败" : NO_RANK;

  return <section className={styles.marketPlan}>
    <p className={styles.context}>预估声量为 Ahrefs 12 月 7 日估算的月均搜索量。排名优先显示同市场实查名次，缺少时使用绑定页近 28 日的 GSC 平均位置。展示、点击和 CTR 使用同一词页和市场的 GSC 数据。</p>
    <div className={styles.marketTabs} role="tablist" aria-label="核心关键词市场">
      {markets.map(({ id: marketId, label, rows }, index) => {
        const current = active.id === marketId;
        return <button key={marketId} type="button" role="tab" id={id + "-" + marketId} aria-controls={id + "-" + marketId + "-panel"}
          aria-selected={current} tabIndex={current ? 0 : -1} ref={button => { buttons.current[marketId] = button; }}
          onClick={() => setSelected(marketId)} onKeyDown={event => {
            const step = event.key === "ArrowLeft" ? -1 : event.key === "ArrowRight" ? 1 : 0;
            const next = event.key === "Home" ? markets[0] : event.key === "End" ? markets.at(-1)
              : step ? markets[(index + step + markets.length) % markets.length] : undefined;
            if (!next) return;
            event.preventDefault();
            setSelected(next.id);
            buttons.current[next.id]?.focus();
          }}>{label} <small>{rows.length}</small></button>;
      })}
    </div>
    {markets.map(market => <div key={market.id} role="tabpanel" id={id + "-" + market.id + "-panel"}
      aria-labelledby={id + "-" + market.id} hidden={market.id !== active.id}>
      {market.id === active.id && <div className={styles.tableWrap} tabIndex={0} role="region" aria-label={market.label + "关键词明细"}>
        <table className={styles.coreTable} aria-label={market.label + "核心关键词"} aria-busy={rankStatus === "loading" || undefined}>
          <thead><tr>{["关键词", "优先级", "预估声量", "排名", "绑定页面", "展示", "点击", "CTR"].map(label =>
            <th key={label} scope="col">{label}</th>)}</tr></thead>
          <tbody>{market.rows.map(row => {
            const data = row.data;
            const metrics = data?.metrics;
            const rank = data?.ranking === undefined ? data?.rank ?? metrics?.position : data.ranking?.position;
            const rankSource = data?.ranking ? keywordPageRankTitle(data.ranking) : data?.rank != null
              ? data.rankObservedAt ?? undefined
              : metrics?.position != null ? `GSC 近 28 日平均位置（截至 ${metrics.end}）` : undefined;
            return <tr key={row.key}>
              <th scope="row">{row.keyword}{row.market && <small>{row.market}</small>}</th>
              <td>{row.priority ? <span className={styles.planPriority} data-priority={row.priority}>
                {row.priority === "breakthrough" ? "重点突破" : "先做内容"}</span> : "—"}</td>
              <td><Metric value={row.volume} /></td>
              <td><span title={rankSource}>{rank == null ? emptyRank : displayRankPosition(rank)}</span></td>
              <td>{row.url ? <SeoAnchor href={row.url}>{new URL(row.url).pathname}</SeoAnchor> : <span className={styles.pending}>未绑定页面</span>}
                {row.preview && <small>仅测试页 · 待发布审批</small>}
                {row.alternate && <small>季度目标页 <SeoAnchor href={row.alternate}>{new URL(row.alternate).pathname}</SeoAnchor></small>}
                {!!row.otherPages?.length && <details className={styles.otherPages}>
                  <summary>其他有展示的页面（{row.otherPages.length}）</summary>
                  <ul>{row.otherPages.map(page => <li key={page.url}><SeoAnchor href={page.url}>{new URL(page.url).pathname}</SeoAnchor></li>)}</ul>
                </details>}
              </td>
              <td><Metric value={metrics?.impressions} />{metrics && <small>截至 {metrics.end}</small>}</td>
              <td><Metric value={metrics?.clicks} /></td>
              <td><Metric value={metrics?.ctr} unit="%" /></td>
            </tr>;
          })}</tbody>
        </table>
      </div>}
    </div>)}
  </section>;
}

function coreRow(word: CoreKeywords[number], market: string | null) {
  return { key: identity(word), keyword: word.keyword, url: word.url, preview: false, priority: null, volume: null,
    data: word, alternate: undefined, otherPages: word.otherPages, market };
}

function Metric({ value, unit = "" }: { value?: number | null; unit?: string }) {
  return value == null ? <span className={styles.pending} title="暂无数据">—</span> : <strong>{chartNumber(value)}{unit}</strong>;
}
