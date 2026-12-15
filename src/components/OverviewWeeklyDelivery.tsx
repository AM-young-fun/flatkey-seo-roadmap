"use client";

import type { WeeklyDelivery } from "@/lib/seo-overview-progress";
import { chartNumber } from "./OverviewCharts";
import { useOverviewRead } from "./useSeoAnalytics";
import styles from "./SeoTrafficPeriods.module.css";

function weekChange(value: number, baseline?: number) {
  if (baseline === undefined) return "—";
  const delta = value - baseline;
  const signed = (number: number) => (number > 0 ? "+" : "") + chartNumber(number);
  return signed(delta) + (baseline ? "（" + signed(delta / baseline * 100) + "%）" : "");
}

export function OverviewWeeklyDelivery() {
  const read = useOverviewRead<{ weeks: WeeklyDelivery }>("/api/seo/overview-progress?view=weekly-delivery");
  return <section className={styles.comparison} aria-labelledby="weekly-delivery" aria-busy={read.pending || undefined}>
    <h3 id="weekly-delivery">每周博客与落地页交付</h3>
    <p className={styles.note}>北京时间周五至周四。按正式上线日期统计已验收的新增和更新，同周同一规范地址计一次。</p>
    {read.error ? <div className="loadError" role="alert"><span>{read.error}</span>
      <button type="button" onClick={read.retry}>重试交付记录</button></div>
      : !read.data ? <p className={styles.note} role="status">正在读取交付记录…</p>
      : <div className={styles.scroll} role="region" aria-label="每周交付明细" tabIndex={0}>
        <table className={styles.comparisonTable}>
          <thead><tr><th scope="col">业务周</th><th scope="col">博客</th><th scope="col">落地页</th>
            <th scope="col">博客环比</th><th scope="col">落地页环比</th></tr></thead>
          <tbody>{read.data.weeks.map((week, index, weeks) => {
            const prior = week.inProgress ? undefined : weeks[index + 1];
            return <tr key={week.start}><th scope="row">{week.start} — {week.end}{week.inProgress && <small>本周进行中</small>}</th>
              <td>{week.blog}</td><td>{week.landing}</td><td>{weekChange(week.blog, prior?.blog)}</td><td>{weekChange(week.landing, prior?.landing)}</td></tr>;
          })}</tbody>
        </table>
      </div>}
  </section>;
}
