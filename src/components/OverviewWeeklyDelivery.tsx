"use client";

import type { WeeklyDelivery } from "@/lib/seo-overview-progress";
import { chartNumber } from "./OverviewCharts";
import { useOverviewRead } from "./useSeoAnalytics";
import styles from "./SeoOverview.module.css";

export function OverviewWeeklyDelivery() {
  const read = useOverviewRead<{ weeks: WeeklyDelivery }>("/api/seo/overview-progress?view=weekly-delivery");
  const week = read.data?.weeks[0];
  return <section className={styles.delivery} aria-labelledby="weekly-delivery" aria-busy={read.pending || undefined}>
    <h2 id="weekly-delivery">最近一周博客与落地页交付</h2>
    {read.error ? <div className="loadError" role="alert"><span>{read.error}</span>
      <button type="button" onClick={read.retry}>重试交付记录</button></div>
      : !read.data ? <p className={styles.deliveryNote} role="status">正在读取交付记录…</p>
      : !week ? <p className={styles.deliveryNote}>暂无交付记录。</p>
      : <dl className={styles.deliveryMetrics}>
        <div className={styles.deliveryWeek}>
          <dt>业务周</dt>
          <dd><time dateTime={week.start}>{week.start}</time> — <time dateTime={week.end}>{week.end}</time>
            {week.inProgress && <small>本周进行中</small>}
          </dd>
        </div>
        <div><dt>博客</dt><dd>{chartNumber(week.blog)}</dd></div>
        <div><dt>落地页</dt><dd>{chartNumber(week.landing)}</dd></div>
      </dl>}
    <p className={styles.deliveryNote}>北京时间周五至周四。按正式上线日期统计已验收的新增和更新，同周同一规范地址计一次。</p>
  </section>;
}
