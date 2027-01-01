"use client";

import { ArrowRight, ChevronRight, ClipboardCheck, NotebookPen, Search } from "lucide-react";
import { useState } from "react";
import type { OverviewReport } from "@/lib/library-overview";
import type { nativeOrganicChanges, nativePreviewReadback } from "@/lib/native-preview";
import { loopLabels } from "@/lib/loop-labels";
import Link from "./AppLink";
import { planHref } from "./EditorialMarker";
import { useOverviewRead } from "./useSeoAnalytics";
import styles from "./OverviewFocus.module.css";

type Changes = ReturnType<typeof nativeOrganicChanges>;
type Readback = ReturnType<typeof nativePreviewReadback> & {changes?: Changes};
type Preview = NonNullable<ReturnType<typeof nativePreviewReadback>["preview"]>;
type Site = NonNullable<Preview["sites"]>[number];
const format = (n?: number | null) => n == null ? "—" : n.toLocaleString("zh-CN");
const percentage = (n: number) => n.toLocaleString("zh-CN", { style: "percent", maximumFractionDigits: 2 });

function SiteMetrics({ site, date, change }: { site: Site; date: string; change?: Changes[number] }) {
  const total = site.rows.find(row => row.metric === "totalSessions");
  const organic = site.rows.find(row => row.metric === "organicSessions");
  const sessions = (row: typeof total) => row?.quality === "empty" ? "没有数据" : format(row?.sessions);
  const share = total?.sessions && organic?.sessions != null && organic.sessions <= total.sessions
    ? organic.sessions / total.sessions : null;
  const search = site.search;
  const quality = (row: typeof total) => {
    if (!row) return "待核";
    return { intraday: "日内数据", empty: "没有数据", observed: "每日数据" }[row.quality];
  };
  return <div aria-live="polite">
    <div className={styles.lead}>
      <div>
        <span>自然搜索会话数 · <time dateTime={date}>{date}</time></span>
        <div className={styles.value}>
          <strong data-empty={organic?.sessions == null}>{organic ? sessions(organic) : "待核"}</strong>
          {change && <span title={change.date+" · "+format(change.sessions)}>
            较前一天 <b data-trend={Math.sign(change.delta)}>{change.delta > 0 && "+"}{format(change.delta)}</b>
          </span>}
        </div>
        <span>全站会话数 <b>{total ? sessions(total) : "待核"}</b> · GA4 {quality(total)}</span>
        {organic?.quality === "intraday" && total?.quality !== "intraday" &&
          <span> · 自然搜索 {quality(organic)}</span>}
      </div>
      {share !== null && <div className={styles.ratio} title="自然搜索会话数 / 全站会话数">
        <svg viewBox="0 0 100 100" aria-hidden="true">
          <circle cx="50" cy="50" r="45"/>
          <circle cx="50" cy="50" r="45" pathLength="100" strokeDasharray={share*100+" 100"}/>
        </svg>
        <span>{percentage(share)}<small>自然搜索占比</small></span>
      </div>}
    </div>
    <dl className={styles.metrics}>
      <div><dt>GSC 点击</dt><dd>{format(search?.clicks)}</dd></div>
      <div><dt>展示次数</dt><dd>{format(search?.impressions)}</dd></div>
      <div><dt>点击率</dt><dd>{search?.impressions ? percentage(search.clicks / search.impressions) : "—"}</dd></div>
      <div><dt>平均排名</dt><dd>{format(search?.position)}</dd></div>
    </dl>
  </div>;
}

function Latest({ preview, week, changes }: { preview: Preview; week: string; changes?: Changes }) {
  const [active, select] = useState("flatkey.ai");
  const sites = preview.sites ?? [{
    site: "flatkey.ai" as const, ga4Timezone: preview.timezone, rows: preview.rows ?? [], search: preview.search,
  }];
  const site = sites.find(row => row.site === active) ?? sites[0];
  if (!site) return null;
  return <section className={styles.reading} aria-label="站点表现">
    <div className={styles.sites} role="group" aria-label="选择站点">
      {sites.map(row => <button key={row.site} type="button" aria-pressed={site.site === row.site}
        onClick={() => select(row.site)}>{row.site}</button>)}
    </div>
    <SiteMetrics site={site} date={preview.date} change={changes?.find(row => row.site === site.site)}/>
    <div className={styles.foot}>
      <details>
        <summary>初步数据{preview.date < week && " · 仅历史数据"}
          {!site.search ? " · GSC 待核" : site.search.status === "partial" && " · GSC 部分数据"}
        </summary>
        <p>{preview.date} · 洛杉矶时间 · GA4 · Search Console 网页搜索</p>
        {preview.pendingDate && <p>{preview.pendingDate} 待核</p>}
      </details>
      <Link href={"/clusters?"+new URLSearchParams({ site: site.site, tab: "sessions", planWeek: week })}>站点详情 <ArrowRight size={14} aria-hidden/></Link>
    </div>
  </section>;
}

export function OverviewFocus({ data }: { data: OverviewReport }) {
  const week = data.window.start;
  const { data: native, error, retry, pending } = useOverviewRead<Readback>(
    "/api/seo/overview-progress?view=native-preview"
  );
  const schedule = data.progress.schedule;
  const tasks = [
    { label: loopLabels.approval, count: schedule?.held, stage: "approval", icon: ClipboardCheck },
    { label: "当天可领取", count: schedule?.today, stage: "today", icon: NotebookPen },
    { label: "待核验调研", count: data.writing?.research, stage: "research", icon: Search },
  ].filter(task => task.count != null);
  const active = tasks.filter(task => task.count);
  const idle = tasks.filter(task => task.count === 0);
  if (!native?.preview && !pending && !error && !tasks.length) return null;
  return <div className={styles.focus}>
    {native?.preview ? <Latest preview={native.preview} week={week} changes={native.changes}/> : error ?
      <p role="alert">无法加载初步数据 <button type="button" onClick={retry}>重新加载</button></p> :
      pending && <section className={styles.loading} role="status">正在读取…</section>}
    {tasks.length > 0 && <section className={styles.tasks}>
      <h2>工作任务 <small>Flatkey · 本周</small></h2>
      {active.map(({ label, count, stage, icon: Icon }) =>
        <Link key={stage} href={planHref(week, { stage })} prefetch={false}>
          <Icon size={18} aria-hidden/>{label}<strong>{format(count)}</strong><ChevronRight size={17} aria-hidden/>
        </Link>)}
      {!!idle.length && <dl className={styles.idle}>
        {idle.map(({ label, stage }) => <div key={stage}><dt>{label}</dt><dd>0</dd></div>)}
      </dl>}
      <div className={styles.foot}>
        <Link href={planHref(week)}>查看排期 <ArrowRight size={14} aria-hidden/></Link>
        <Link href="/automations">定时任务 <ArrowRight size={14} aria-hidden/></Link>
      </div>
    </section>}
  </div>;
}
