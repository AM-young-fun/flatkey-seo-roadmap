"use client";

import { useMemo, useState, type ReactNode } from "react";
import type { TrafficPageGroup } from "@/lib/seo-page-group-scope";
import { TRAFFIC_SUMMARY_SESSION_METRICS, type TrafficSummaryTrendDay } from "@/lib/seo-traffic-summary";
import { weeklyTrafficItems } from "@/lib/seo-weekly-traffic-items";
import { chartNumber } from "./OverviewCharts";
import { SeoAnchor } from "./SeoAnchor";
import { SeoTablePagination } from "./SeoTablePagination";
import { UiSelect } from "./UiSelect";
import styles from "./SeoTrafficPeriods.module.css";

const pageSize = 5;
const sortOptions = [
  { value: "current", label: "本周总会话" },
  { value: "gains", label: "总会话增长最多" },
  { value: "losses", label: "总会话下降最多" },
];
const deltaText = (value: number) => (value > 0 ? "+" : "") + chartNumber(value);

export function OverviewTrafficItemTable({ group, daily, footerAction }: {
  group: TrafficPageGroup; daily: TrafficSummaryTrendDay[]; footerAction: ReactNode;
}) {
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
      <label className={styles.trafficSearch}>搜索{isModel ? "模型" : "文章"}
        <input type="search" value={search} onChange={event => { setSearch(event.target.value); setPage(1); }} />
      </label>
      {comparable && <div className={styles.trafficSort}>
        <span aria-hidden="true">排序</span>
        <UiSelect aria-label="排序" value={order} options={sortOptions} className={styles.trafficSelect}
          onChange={value => { setOrder(value); setPage(1); }} />
      </div>}
    </div>
    <div className={`${styles.scroll} ${styles.trafficTableFrame}`} role="region" tabIndex={0} aria-label={heading + "的周环比表格"}>
      <table className={styles.comparisonTable}>
        <thead><tr><th scope="col">{isModel ? "模型" : "文章"}</th><th scope="col">总会话<small>上周 → 本周</small></th>
          <th scope="col">自然搜索<small>上周 → 本周</small></th></tr></thead>
        <tbody><tr className={styles.comparisonTotal}><th scope="row">合计</th>
          {TRAFFIC_SUMMARY_SESSION_METRICS.map(metric => <ChangeCell key={metric}
            prior={knownTotal(daily.slice(0, 7), metric)} current={knownTotal(daily.slice(7), metric)} />)}
        </tr>{matched.slice((activePage - 1) * pageSize, activePage * pageSize).map(row => {
          const href = new URL(row.path, "https://flatkey.ai").href;
          return <tr key={row.path}><th scope="row">
            <SeoAnchor href={href} target="_blank" rel="noreferrer">{row.label}</SeoAnchor>
            {!isModel && <small className={styles.trafficPath}>{row.path}</small>}</th>
            {(["total", "organic"] as const).map(metric => <ChangeCell key={metric}
              prior={coverage.previous === 7 ? row.previous[metric] : null}
              current={coverage.current === 7 ? row.current[metric] : null} />)}
          </tr>;
        })}</tbody>
      </table>
    </div>
    {!comparable && <p className={styles.note}>明细覆盖上周 {coverage.previous}/7 天、本周 {coverage.current}/7 天。</p>}
    {!matched.length && <p className={styles.note}>{rows.length ? "没有匹配的结果。" : "当前两周暂无可列出的会话明细。"}</p>}
    <div className={styles.trafficFooter}>
      {footerAction}
      <SeoTablePagination pagination={{ page: activePage, pageCount, total: matched.length }} onPage={setPage} />
    </div>
  </div>;
}

function ChangeCell({ prior, current }: { prior: number | null; current: number | null }) {
  const delta = prior === null || current === null ? null : current - prior;
  return <td><span className={styles.trafficValues}>{chartNumber(prior)} → <strong>{chartNumber(current)}</strong></span>
    {delta !== null && <small className={delta > 0 ? styles.trafficGain : delta < 0 ? styles.trafficLoss : undefined}>
      {deltaText(delta)} 次{prior ? "（" + deltaText(delta / prior * 100) + "%）" : ""}
    </small>}
  </td>;
}
