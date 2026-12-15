"use client";

import { useMemo, useState } from "react";
import type { TrafficPageGroup } from "@/lib/seo-page-group-scope";
import { TRAFFIC_SUMMARY_SESSION_METRICS, type TrafficSummaryTrendDay } from "@/lib/seo-traffic-summary";
import { weeklyTrafficItems } from "@/lib/seo-weekly-traffic-items";
import { chartNumber } from "./OverviewCharts";
import { SeoAnchor } from "./SeoAnchor";
import styles from "./SeoTrafficPeriods.module.css";

const pageSize = 12;
const deltaText = (value: number) => (value > 0 ? "+" : "") + chartNumber(value);

export function OverviewTrafficItemTable({ group, daily }: { group: TrafficPageGroup; daily: TrafficSummaryTrendDay[] }) {
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [order, setOrder] = useState("current");
  const { coverage, rows } = useMemo(() => weeklyTrafficItems(group, daily), [daily, group]);
  const comparable = coverage.previous === 7 && coverage.current === 7;
  const needle = search.trim().toLowerCase();
  const matched = rows.filter(row => row.path.toLowerCase().includes(needle) || row.label.toLowerCase().includes(needle));
  if (comparable && order !== "current") {
    const difference = (row: typeof rows[number]) => row.current.total - row.previous.total;
    matched.sort((a, b) => order === "gains" ? difference(b) - difference(a) : difference(a) - difference(b));
  }
  const pageCount = Math.max(1, Math.ceil(matched.length / pageSize));
  const activePage = Math.min(page, pageCount);
  const isModel = group === "modelDetail";
  const heading = isModel ? "模型详情" : "博客文章";
  const knownTotal = (week: TrafficSummaryTrendDay[], metric: typeof TRAFFIC_SUMMARY_SESSION_METRICS[number]) => {
    const known = week.flatMap(day => day.modules[group]?.[metric] == null ? [] : [day.modules[group][metric]]);
    return known.length === 7 ? known.reduce((sum, value) => sum + value, 0) : null;
  };
  return <div className={styles.trafficItemTable}>
    <div className={styles.trafficItemFilters}>
      <label>搜索{isModel ? "模型" : "文章"}<input type="search" value={search} onChange={event => { setSearch(event.target.value); setPage(1); }} /></label>
      {comparable && <label>排序<select value={order} onChange={event => { setOrder(event.target.value); setPage(1); }}>
        <option value="current">本周总会话</option><option value="gains">总会话增长最多</option><option value="losses">总会话下降最多</option>
      </select></label>}
    </div>
    <div className={styles.scroll} role="region" tabIndex={0} aria-label={heading + "的周环比表格"}>
      <table className={styles.comparisonTable}>
        <thead><tr><th scope="col">{isModel ? "模型" : "文章"}</th><th scope="col">总会话 上周 → 本周</th>
          <th scope="col">自然搜索 上周 → 本周</th></tr></thead>
        <tbody><tr className={styles.comparisonTotal}><th scope="row">合计</th>
          {TRAFFIC_SUMMARY_SESSION_METRICS.map(metric => <ChangeCell key={metric}
            prior={knownTotal(daily.slice(0, 7), metric)} current={knownTotal(daily.slice(7), metric)} />)}
        </tr>{matched.slice((activePage - 1) * pageSize, activePage * pageSize).map(row => {
          const href = new URL(row.path, "https://flatkey.ai").href;
          return <tr key={row.path}><th scope="row">
            <SeoAnchor href={href} target="_blank" rel="noreferrer">{row.label}</SeoAnchor>
            {!isModel && <small>{row.path}</small>}</th>
            {(["total", "organic"] as const).map(metric => <ChangeCell key={metric}
              prior={coverage.previous === 7 ? row.previous[metric] : null}
              current={coverage.current === 7 ? row.current[metric] : null} />)}
          </tr>;
        })}</tbody>
      </table>
    </div>
    {!comparable && <p className={styles.note}>明细覆盖上周 {coverage.previous}/7 天、本周 {coverage.current}/7 天。</p>}
    {!matched.length && <p className={styles.note}>{rows.length ? "没有匹配的结果。" : "当前两周暂无可列出的会话明细。"}</p>}
    {pageCount > 1 && <div className={styles.trafficItemFilters} aria-label={heading + "分页"}>
      <button type="button" onClick={() => setPage(activePage - 1)} disabled={activePage === 1}>上一页</button>
      <span>{activePage} / {pageCount} 页 · {matched.length} 项</span>
      <button type="button" onClick={() => setPage(activePage + 1)} disabled={activePage === pageCount}>下一页</button>
    </div>}
  </div>;
}

function ChangeCell({ prior, current }: { prior: number | null; current: number | null }) {
  const delta = prior === null || current === null ? null : current - prior;
  return <td>{chartNumber(prior)} → {chartNumber(current)}
    {delta !== null && <small>{deltaText(delta)} 次{prior ? "（" + deltaText(delta / prior * 100) + "%）" : ""}</small>}
  </td>;
}
