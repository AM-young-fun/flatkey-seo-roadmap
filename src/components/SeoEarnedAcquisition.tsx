"use client";

import type { DateRange } from "@/lib/seo-date-range";
import type { SeoAcquisitionDay } from "@/lib/seo-earned-acquisition";
import { ChartPanel, chartNumber } from "./OverviewCharts";
import { useOverviewRead } from "./useSeoAnalytics";
import styles from "./SeoEarnedAcquisition.module.css";

type Acquisition = DateRange & {
  sites: { domain: string; name: string; timezone: string; daily: SeoAcquisitionDay[] }[];
};

export function SeoEarnedAcquisition({ range }: { range: DateRange }) {
  const { data, error, pending, retry } = useOverviewRead<Acquisition>(
    "/api/seo/earned-acquisition?" + new URLSearchParams({ start: range.start, end: range.end }),
  );
  const days = (Date.parse(range.end) - Date.parse(range.start)) / 86_400_000 + 1;
  const rows = data?.sites.map(site => ({
    ...site,
    organic: site.daily.reduce((total, day) => total + day.organic, 0),
    external: site.daily.reduce((total, day) => total + day.external, 0),
    owned: site.daily.reduce((total, day) => total + day.owned, 0),
  }));
  const complete = rows?.every(row => row.daily.length === days);
  const total = rows?.reduce((sum, row) => sum + row.organic + row.external, 0);
  return <ChartPanel title="SEO 成果会话" note="主站与子站 · 自然搜索和非广告外链 · 排除 X 等社媒帖子和付费广告">
    {error ? <div className="loadError" role="alert"><span>{error}</span><button type="button" onClick={retry} disabled={pending}>重新加载</button></div> : null}
    {!data && pending ? <p role="status">正在读取来源会话…</p> : null}
    {rows && <div aria-busy={pending || undefined}>
      <p className={styles.summary}>
        {range.start} — {range.end} · {complete ? "集群会话" : "已核小计"} {rows.some(row => row.daily.length) ? chartNumber(total ?? null) + " 次" : "待采集"}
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
      <p className={styles.note}>自有站互引单列，集群小计避免重复归因。各站按 GA4 属性时区统计。</p>
    </div>}
  </ChartPanel>;
}
