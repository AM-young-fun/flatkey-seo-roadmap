"use client";

import { observationDay } from "@/lib/reporting-clock";
import { ArrowUpRight, ChevronDown, Search } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { ConfirmedSource, ConfirmedTarget, ConfirmedTargetPage } from "@/lib/confirmed-keyword-targets";
import Link from "./AppLink";
import { isSeoKeywordLanguage } from "@/lib/seo-keyword-scope";
import { GrowthDirectionReview } from "./GrowthGoalSummary";
import { PageLoading } from "./PageLoading";
import { PageHeader } from "./PageHeader";
import { SeoAnchor } from "./SeoAnchor";
import { SeoTablePagination } from "./SeoTablePagination";
import { UiSelect } from "./UiSelect";
import { useSeoRead } from "./useSeoAnalytics";
import workspace from "./SeoWorkspace.module.css";
import styles from "./ConfirmedKeywordTargets.module.css";

type Scope = { site: string; language: string; search: string };
const sourceNames: Record<ConfirmedSource, string> = {
  core: "站内核心", backlinks: "外链核心", scheduled: "已排期", formal: "正式词库",
};
const progress = {
  unknown: "已定目标", planned: "已规划", researching: "调研中", scheduled: "已排期",
  in_progress: "制作中", completed: "已建页",
};

function TargetRow({ row, market }: { row: ConfirmedTarget; market: string }) {
  const { ranking, urls, tasks } = row;
  const rankLabel = ranking?.source === "serp" ? "SERP 第 " + ranking.position + " 名"
    : ranking ? "GSC 均位 " + ranking.position.toFixed(1) : "暂无数据";
  const url = urls[0];
  return <details className={styles.row}>
    <summary className={styles.columns}>
      <span><strong>{row.keyword}</strong><small>{row.sources.map(key => sourceNames[key]).join(" · ")}</small></span>
      <span>{market}<small>{row.site}</small></span>
      <span className={styles.path} title={url}>{url ? url.replace(/^https:\/\/[^/]+/, "") : "待绑定"}{urls.length > 1 ? " 等 " + urls.length + " 页" : ""}</span>
      <span>{rankLabel}{ranking && <small>{observationDay(ranking.checkedAt)}</small>}</span>
      <span>{progress[row.workState]}</span>
      <ChevronDown size={16} aria-hidden="true" />
    </summary>
    <div className={styles.detail}>
      <div><b>目标页{row.topicName && " · " + row.topicName}</b>
        {urls.length ? urls.map(link => <p key={link}>
          {row.publishedUrls.includes(link) ? "已建页" : "目标地址"} · <SeoAnchor href={link} target="_blank" rel="noreferrer">{link}</SeoAnchor>
          {ranking?.binding.url === link && <small>{rankLabel} · {ranking.source === "serp" ? "实查日期" : "近 28 个完整日，截至"} {observationDay(ranking.checkedAt)}</small>}
        </p>) : <p>尚未绑定目标页</p>}
      </div>
      <div><b>关联任务</b>
        {tasks.length ? tasks.map(task => <p key={task.id}>
          <Link href={"/work/" + encodeURIComponent(task.id)}>{task.id}</Link>
          {task.date && <small>交付日期 {task.date}</small>}
          {task.originalKeyword && <small>同页原任务主词 {task.originalKeyword}</small>}
        </p>) : <p>尚无确认关联的任务</p>}
        <Link href="/results?view=work">查看增长任务 <ArrowUpRight size={14} aria-hidden="true" /></Link>
      </div>
    </div>
  </details>;
}

export function ConfirmedKeywordTargets({ initial }: { initial: Scope }) {
  const menuRef = useRef<HTMLDetailsElement>(null);
  const listStart = useRef<HTMLDivElement>(null);
  useEffect(() => {
    function closeOutside(event: Event) {
      const menu = menuRef.current;
      if (menu?.open && event.target instanceof Node && !menu.contains(event.target)) menu.open = false;
    }
    function closeOnEscape(event: KeyboardEvent) {
      const menu = menuRef.current;
      if (menu?.open && event.key === "Escape") {
        menu.open = false;
        menu.querySelector("summary")?.focus();
      }
    }
    document.addEventListener("pointerdown", closeOutside);
    document.addEventListener("focusin", closeOutside);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOutside);
      document.removeEventListener("focusin", closeOutside);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, []);
  const [search, setSearch] = useState(initial.search);
  const [query, setQuery] = useState({ ...initial, language: isSeoKeywordLanguage(initial.language) ? initial.language : "all", source: "all", page: 1 });
  useEffect(() => {
    if (query.search === search) return;
    const timer = setTimeout(() => setQuery(current => ({ ...current, search, page: 1 })), 350);
    return () => clearTimeout(timer);
  }, [search, query.search]);
  const params = new URLSearchParams({ view: "confirmed-targets", page: String(query.page) });
  for (const key of ["site", "language", "source"] as const) if (query[key] !== "all") params.set(key, query[key]);
  if (query.search.trim()) params.set("q", query.search.trim());
  const read = useSeoRead<ConfirmedTargetPage>("/api/seo/growth?" + params, { showFeedback: false, keepPreviousData: true });
  const data = read.data ?? read.previousData;
  const updating = Boolean(read.previousData);
  const change = (patch: Partial<typeof query>) => setQuery(current => ({ ...current, ...patch, page: 1 }));
  return <main className={workspace.shell}>
    <PageHeader active="opportunities" />
    <div className={styles.content}>
      <div className={styles.heading}>
        <h1 className={workspace.title}>关键词目标</h1>
        <Link href="/results?view=rankings">排名维护 <ArrowUpRight size={15} aria-hidden="true" /></Link>
        <details className={styles.secondary} ref={menuRef}>
          <summary>调研与其他视图 <ChevronDown size={15} aria-hidden="true" /></summary>
          <nav aria-label="其他关键词视图">
            <Link href="/results?view=weekly">每周计划</Link>
            <Link href="/opportunities?tab=quarter">季度排期与每周调研</Link>
            <Link href="/opportunities?tab=hotspots">近期热点</Link>
            <Link href="/opportunities?tab=keywords">原词与候选</Link>
            <Link href="/opportunities?tab=published">已建页历史原词</Link>
          </nav>
        </details>
      </div>
      <GrowthDirectionReview />
      <div className={styles.filters} ref={listStart} tabIndex={-1}>
        <label><Search size={16} aria-hidden="true" />
          <input type="search" aria-label="搜索关键词、话题或目标页" placeholder="搜索关键词、话题或目标页" value={search} maxLength={240}
            onChange={event => setSearch(event.target.value)} />
        </label>
        <UiSelect aria-label="目标站点" value={query.site} onChange={site => change({ site })}
          options={[{ value: "all", label: "全部站点" }, ...(data?.sites.map(site => ({ value: site.domain, label: site.name })) ?? [])]} />
        <UiSelect aria-label="关键词语言" value={query.language} onChange={language => change({ language })}
          options={[{ value: "all", label: "全部选词语言" }, ...[...new Set(data?.markets.map(market => market.language).filter(isSeoKeywordLanguage))].map(value => ({
            value, label: data?.markets.find(market => market.language === value)?.label.split(" · ").slice(1).join(" · ") || value,
          }))]} />
        <UiSelect aria-label="目标来源" value={query.source} onChange={source => change({ source })}
          options={[{ value: "all", label: "全部来源" }, ...Object.entries(sourceNames).map(([value, label]) => ({ value, label }))]} />
      </div>
      {read.error ? <p role="alert">读取失败，{read.error} <button className="ui-button" type="button" disabled={read.pending} onClick={read.retry}>{read.pending ? "正在重试…" : "重试"}</button></p>
        : !data ? <PageLoading label="正在读取目标词…" /> : <>
          {updating && <p role="status" className={styles.count}>正在更新目标词…</p>}
          <div aria-busy={updating} inert={updating} className={updating ? styles.updating : undefined}>
          <p className={styles.count} role="status">已确认 {data.pagination.total.toLocaleString("zh-CN")} 个目标，按站点、市场和语言区分
            {data.incomplete.length ? " · " + data.incomplete.join("、") + "暂未读齐" : ""}{data.rankPartial && " · 部分排名来源待核"}</p>
          {data.rows.length ? <section className={styles.list} aria-label="已确认的关键词目标">
            <div className={styles.columns} aria-hidden="true"><span>目标词</span><span>市场与站点</span><span>目标页</span><span>目标页排名</span><span>进度</span></div>
            {data.rows.map(row => <TargetRow key={row.id} row={row}
              market={data.markets.find(item => item.country === row.country && item.language === row.language)?.label
                ?? ([row.country, row.language].filter(Boolean).join(" · ") || "市场待核")} />)}
          </section> : <p>当前筛选没有符合条件的目标词。</p>}
          <SeoTablePagination pagination={data.pagination} onPage={page => {
            setQuery(current => ({ ...current, page }));
            listStart.current?.focus({ preventScroll: true });
            listStart.current?.scrollIntoView({ block: "start" });
          }} />
          </div>
        </>}
    </div>
  </main>;
}
