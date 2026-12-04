"use client";

import { useState } from "react";
import { acquisitionComparisonPeriod, acquisitionComparisonRanges, clusterAcquisitionDays } from "@/lib/seo-acquisition-overview";
import { chartNumber } from "./OverviewCharts";
import { useEarnedAcquisition } from "./SeoEarnedAcquisition";
import styles from "./SeoEarnedAcquisition.module.css";

type Period = ReturnType<typeof acquisitionComparisonPeriod>;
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

function ComparisonTable({ title, dates, previous, current }: {
  title: string; dates: ReturnType<typeof acquisitionComparisonRanges>["week"];
  previous: Period; current: Period;
}) {
  const daysLabel = (which: "previous" | "current", days: number) => {
    const { start, end } = dates[which];
    return `${start} — ${end}（${days} 天）`;
  };
  return <section className={styles.comparison}>
    <h4>{title}</h4>
    <p className={styles.period}><span><b>上期</b> {daysLabel("previous", previous.days)}</span>
      <span><b>本期</b> {daysLabel("current", current.days)}</span></p>
    {(!previous.total || !current.total) && <p className={styles.period}>全站点合计需覆盖每站的完整统计日。</p>}
    <div className={styles.scroll} tabIndex={0} role="region" aria-label={`${title}会话明细`}>
      <table className={styles.comparisonTable}>
        <thead><tr><th scope="col">指标</th><th scope="col">上期</th><th scope="col">本期</th>
          <th scope="col">增减</th><th scope="col">环比</th></tr></thead>
        <tbody>
          {metrics.map(([key, label]) => <ComparisonRow key={key} label={label} strong={key === "sessions"}
            previous={previous.total?.[key] ?? null} current={current.total?.[key] ?? null} />)}
          {current.days !== previous.days && <ComparisonRow label="日均 SEO 成果"
            previous={previous.total ? previous.total.sessions / previous.days : null}
            current={current.total ? current.total.sessions / current.days : null} />}
        </tbody>
        <tbody>
          <tr className={styles.siteDivider}><th colSpan={5} scope="rowgroup">各站 SEO 成果会话</th></tr>
          {current.coverage.map((site, index) => <ComparisonRow key={site.domain} label={site.name}
            previous={previous.coverage[index].sessions} current={site.sessions}
            coverage={[`${previous.coverage[index].covered}/${previous.days} 天`, `${site.covered}/${current.days} 天`]} />)}
        </tbody>
      </table>
    </div>
  </section>;
}

export function SeoAcquisitionComparisons({ end }: { end: string }) {
  const [open, setOpen] = useState(true);
  const ranges = acquisitionComparisonRanges(end);
  const read = useEarnedAcquisition(open ? {
    start: ranges.month.previous.start,
    end: [ranges.week.current.end, ranges.month.current.end].sort().at(-1)!,
  } : null);
  const sites = read.data?.sites;
  const cluster = sites ? clusterAcquisitionDays(sites) : null;
  const tables = sites && cluster ? ([
    ["周度环比", ranges.week],
    ["月度环比", ranges.month],
  ] as const).map(([title, dates]) => <ComparisonTable key={title} title={title} dates={dates}
    previous={acquisitionComparisonPeriod(dates.previous, sites, cluster)}
    current={acquisitionComparisonPeriod(dates.current, sites, cluster)} />) : null;

  return <details className={styles.details} open={open} onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>查看周度与月度环比</summary>
    {open && <div aria-busy={read.pending || undefined}>
      {read.pending && !read.data && <p className={styles.note} role="status">正在读取环比数据…</p>}
      {read.error && <div className="loadError" role="alert"><span>{read.error}</span>
        <button type="button" onClick={read.retry}>重试环比数据</button></div>}
      {tables && <>
        <p className={styles.note}>截至所选结束日，比较最近两个完整统计周和自然月。周为周四至周三，各站按 GA4 属性时区归集同名日期。</p>
        <div className={styles.comparisons}>{tables}</div>
        <p className={styles.note}>上期为 0 时仅显示增减量。站点缺失的统计日保留为空。</p>
      </>}
    </div>}
  </details>;
}
