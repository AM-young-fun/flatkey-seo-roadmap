"use client";

import { ArrowRight, CalendarDays, ChevronRight, Clock3 } from "lucide-react";
import { useState } from "react";
import type { OverviewReport } from "@/lib/library-overview";
import type { nativeOrganicChanges, nativePreviewReadback } from "@/lib/native-preview";
import { actionStages } from "@/lib/directory-view";
import { editorialLabels } from "@/lib/editorial-labels";
import Link from "./AppLink";
import { planHref } from "./EditorialMarker";
import { useOverviewRead } from "./useSeoAnalytics";
import styles from "./OverviewFocus.module.css";

type Changes = ReturnType<typeof nativeOrganicChanges>;
type Readback = ReturnType<typeof nativePreviewReadback> & { changes?: Changes };
type Preview = NonNullable<Readback["preview"]>;
type Site = NonNullable<Preview["sites"]>[number];
const format = (n?: number | null) => n == null ? "—" : n.toLocaleString("zh-CN");
const percentage = (n: number) => n.toLocaleString("zh-CN", { style: "percent", maximumFractionDigits: 2 });

export function OverviewFocus({ data }: { data: OverviewReport }) {
  const week = data.window.start;
  const schedule = data.progress.schedule;
  const stages = [
    { stage: "approval", label: actionStages.approval, count: data.tasks?.approval ?? schedule?.held },
    { stage: "today", label: actionStages.today, count: data.tasks?.today ?? schedule?.today },
    { stage: "research", label: editorialLabels.research, count: data.tasks?.research ?? data.writing?.research },
  ];
  const [first, ...others] = stages.filter(task => task.count != null && task.count > 0);
  const empty = stages.every(task => task.count === 0);
  const types = first?.stage === "research" ? data.tasks?.researchTypes : undefined;
  return <section className={styles.tasks} aria-label="工作任务">
    <div className={styles.tools}>
      <span>Flatkey · 本周</span>
      <Link href={planHref(week)}><CalendarDays size={15} aria-hidden/>查看排期</Link>
      <Link href="/automations"><Clock3 size={15} aria-hidden/>定时任务</Link>
    </div>
    {first ? <>
      <div className={styles.priority}>
        <h2><strong>{format(first.count)}</strong> 条{first.stage === "research" ? "调研待核验" : first.label}</h2>
        <Link className={styles.primary} prefetch={false} href={planHref(week, { stage: first.stage })}
          aria-label={"查看明细 · " + first.label + " " + format(first.count)}>
          查看明细 <ArrowRight size={17} aria-hidden/>
        </Link>
      </div>
      {(!!types?.length || others.length > 0) && <div className={styles.related}>
        {types?.map(({ channel, label, count }) =>
          <Link key={channel} prefetch={false} href={planHref(week, { stage: first.stage, channel })}>
            {label} <b>{format(count)}</b><ChevronRight size={14} aria-hidden/>
          </Link>)}
        {others.map(({ label, count, stage }) =>
          <Link key={stage} prefetch={false} href={planHref(week, { stage })}>
            {label} <b>{format(count)}</b><ChevronRight size={14} aria-hidden/>
          </Link>)}
      </div>}
    </> : <h2 className={styles.empty}>{empty ? "暂无待办" : "工作任务 · 待核"}</h2>}
  </section>;
}

function quality(row?: Site["rows"][number]) {
  if (!row) return "待核";
  return { intraday: "日内数据", empty: "没有数据", observed: "每日数据" }[row.quality];
}

function sessions(row?: Site["rows"][number]) {
  if (row?.quality === "empty") return "没有数据";
  return row?.sessions == null ? "待核" : format(row.sessions);
}

function SiteMetrics({ site, preview, week, change }: {
  site: Site; preview: Preview; week: string; change?: Changes[number];
}) {
  const total = site.rows.find(row => row.metric === "totalSessions");
  const organic = site.rows.find(row => row.metric === "organicSessions");
  const share = total?.sessions && organic?.sessions != null && organic.sessions <= total.sessions
    ? organic.sessions / total.sessions : null;
  const search = site.search;
  return <div aria-live="polite">
    <div className={styles.source}>
      <div>
        <time dateTime={preview.date}>{preview.date} · 洛杉矶时间</time>
        <span>初步数据{preview.date < week && " · 仅历史数据"}</span>
      </div>
      <Link href={"/clusters?" + new URLSearchParams({ site: site.site, tab: "sessions", planWeek: week })}>
        站点详情 <ArrowRight size={14} aria-hidden/>
      </Link>
    </div>
    <dl className={styles.metrics}>
      <div>
        <dt>自然搜索会话数</dt>
        <dd data-empty={organic?.sessions == null}>{sessions(organic)}</dd>
        {change && <small title={change.date + " · " + format(change.sessions)}>
          较前一天 <b data-trend={Math.sign(change.delta)}>{change.delta > 0 && "+"}{format(change.delta)}</b>
        </small>}
        {organic?.quality === "intraday" && <small>GA4 · {quality(organic)}</small>}
      </div>
      <div>
        <dt>全站会话数</dt>
        <dd data-empty={total?.sessions == null}>{sessions(total)}</dd>
        {total?.sessions != null && <small>GA4 · {quality(total)}</small>}
      </div>
      <div>
        <dt>GSC 点击</dt><dd>{format(search?.clicks)}</dd>
        {!search ? <small>GSC 待核</small> : search.status === "partial" && <small>GSC 部分数据</small>}
      </div>
      <div><dt>展示次数</dt><dd>{format(search?.impressions)}</dd></div>
    </dl>
    <details className={styles.more}>
      <summary><ChevronRight size={16} aria-hidden/>自然搜索占比、点击率、平均排名</summary>
      <dl className={styles.extra}>
        <div><dt>自然搜索占比</dt><dd>{share == null ? "—" : percentage(share)}</dd></div>
        <div><dt>点击率</dt><dd>{search?.impressions ? percentage(search.clicks / search.impressions) : "—"}</dd></div>
        <div><dt>平均排名</dt><dd>{format(search?.position)}</dd></div>
      </dl>
      <p>GA4 · Search Console 网页搜索{preview.pendingDate && " · " + preview.pendingDate + " 待核"}</p>
    </details>
  </div>;
}

export function OverviewDaily({ week }: { week: string }) {
  const [active, select] = useState("flatkey.ai");
  const { data, error, retry, pending } = useOverviewRead<Readback>(
    "/api/seo/overview-progress?view=native-preview"
  );
  const preview = data?.preview;
  if (!preview) {
    if (error) return <p role="alert">无法加载初步数据 <button type="button" onClick={retry}>重新加载</button></p>;
    return <p className={styles.loading} role="status">{pending ? "正在读取…" : "暂无数据"}</p>;
  }
  const sites = preview.sites ?? [{
    site: "flatkey.ai" as const, ga4Timezone: preview.timezone, rows: preview.rows ?? [], search: preview.search,
  }];
  const site = sites.find(row => row.site === active) ?? sites[0];
  if (!site) return <p className={styles.loading} role="status">暂无数据</p>;
  return <section className={styles.reading} aria-label="站点表现">
    <div className={styles.sites} role="group" aria-label="选择站点">
      {sites.map(row => <button key={row.site} type="button" aria-pressed={site.site === row.site}
        onClick={() => select(row.site)}>{row.site}</button>)}
    </div>
    <SiteMetrics site={site} preview={preview} week={week} change={data.changes?.find(row => row.site === site.site)}/>
  </section>;
}
