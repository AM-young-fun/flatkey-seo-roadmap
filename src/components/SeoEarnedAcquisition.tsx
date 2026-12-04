"use client";

import type { DateRange } from "@/lib/seo-date-range";
import { acquisitionReferrals, type SeoAcquisitionRead } from "@/lib/seo-acquisition-overview";
import { chartNumber } from "./OverviewCharts";
import { useOverviewRead } from "./useSeoAnalytics";
import styles from "./SeoEarnedAcquisition.module.css";

export function useEarnedAcquisition(range: DateRange | null) {
  return useOverviewRead<SeoAcquisitionRead>(range
    ? "/api/seo/earned-acquisition?" + new URLSearchParams({ start: range.start, end: range.end }) : null);
}

export function SeoEarnedAcquisition({ range, read }: { range: DateRange; read: ReturnType<typeof useEarnedAcquisition> }) {
  const { data, pending } = read;
  const days = (Date.parse(range.end) - Date.parse(range.start)) / 86_400_000 + 1;
  const rows = data?.sites.map(site => ({
    ...site,
    organic: site.daily.reduce((total, day) => total + day.organic, 0),
    external: site.daily.reduce((total, day) => total + day.external, 0),
    owned: site.daily.reduce((total, day) => total + day.owned, 0),
    referrals: site.daily.reduce((total, day) => total + acquisitionReferrals(day), 0),
  }));
  const complete = rows?.every(row => row.daily.length === days);
  const total = rows?.reduce((sum, row) => sum + row.organic + row.referrals, 0);
  return <details className={styles.details}>
    <summary>查看主站与集群站点明细</summary>
    {!data && pending ? <p role="status">正在读取来源会话…</p> : null}
    {rows && <div aria-busy={pending || undefined}>
      <p className={styles.summary}>
        {range.start} — {range.end} · {complete ? "全站点会话" : "已核小计"} {rows.some(row => row.daily.length) ? chartNumber(total ?? null) + " 次" : "待采集"}
      </p>
      <div className={styles.scroll} tabIndex={0} role="region" aria-label="按站点查看 SEO 来源会话">
        <table>
          <thead><tr><th scope="col">站点</th><th scope="col">自然搜索</th><th scope="col">外部引荐</th><th scope="col">自有站互引</th><th scope="col">已核统计日</th></tr></thead>
          <tbody>{rows.map(row => <tr key={row.domain}>
            <th scope="row">{row.name}</th>
            <td>{chartNumber(row.daily.length ? row.organic : null)}</td>
            <td>{chartNumber(row.daily.length ? row.external : null)}</td>
            <td>{chartNumber(row.daily.length ? row.owned : null)}</td>
            <td>{row.daily.length}/{days} 天 · {row.timezone === "Asia/Shanghai" ? "北京时间" : "洛杉矶时间"}</td>
          </tr>)}</tbody>
        </table>
      </div>
      <p className={styles.note}>集群站跳转按到达站的引荐会话计入。各站按 GA4 属性时区统计。</p>
    </div>}
  </details>;
}
