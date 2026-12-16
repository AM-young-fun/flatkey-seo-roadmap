"use client";

import { FeedbackButton } from "./FeedbackButton";
import { workTaskHref } from "@/lib/seo-workspace-routes";
import Link from "@/components/AppLink";
import { useState } from "react";
import { GROWTH_COUNTRY_LABELS } from "@/lib/seo-growth-markets";
import { type WorkflowSnapshot } from "@/lib/seo-workflow";
import { useSeoRead } from "./useSeoAnalytics";
import { UiSelect } from "./UiSelect";
import styles from "./SeoPageCatalog.module.css";

export function PageOptimizationActions({ pageUrl, site }: { pageUrl: string; site: string }) {
  const first = new URL(pageUrl).pathname.split("/")[1];
  const locale = first === "es" ? "es-ES" : /^(ja|fr|de|pt|ru|zh|id|vi)(-|$)/i.test(first) ? null : "en";
  const [keyword, setKeyword] = useState("");
  const [taskId, setTaskId] = useState("");
  const result = useSeoRead<WorkflowSnapshot>("/api/seo/workflow?" + new URLSearchParams({ pageUrl }));
  const tasks = result.data?.tasks.filter(task => task.pageUrl === pageUrl && task.siteDomain === site && task.kind === "optimization") ?? [];
  const task = tasks.find(row => row.id === taskId);
  return <section className={styles.actionPanel} aria-label="当前页面优化操作">
    <h3>优化这个页面</h3>
    {locale ? <form action="/work" method="get" className={styles.actionForm}>
      <input type="hidden" name="new" value="1" /><input type="hidden" name="kind" value="optimization" />
      <input type="hidden" name="site" value={site} /><input type="hidden" name="targetUrl" value={pageUrl} />
      <input type="hidden" name="language" value={locale} />
      <label className={styles.keywordField}>本语言主关键词<input name="keyword" required maxLength={300} value={keyword} onChange={event => setKeyword(event.target.value)} placeholder={locale === "en" ? "输入英语关键词" : "输入西班牙语关键词"} /></label>
      <button className={styles.actionPrimary} type="submit" disabled={!keyword.trim()}>填写优化任务</button>
    </form> : <p className={styles.note}>仅为英语和西班牙语页面新增关键词任务。此页保留历史记录。</p>}
    {result.error ? <p role="alert">已有任务读取失败：{result.error} <FeedbackButton type="button" onClick={result.retry} pending={result.pending} pendingLabel="正在读取…">重试</FeedbackButton></p> : !result.data ? <p className={styles.note}>正在核对已有优化任务…</p> : tasks.length ? <details className={styles.approvalActions}><summary>已有优化任务 · {tasks.length} 项</summary><div className={styles.approvalAction}>
      <label>已有优化任务<UiSelect aria-label="选择已有优化任务" value={task?.id ?? ""} onChange={setTaskId} options={[{ value: "", label: "选择已登记的优化任务" }, ...tasks.map(row => ({ value: row.id, label: `${row.keyword ?? row.title} · ${row.country ? GROWTH_COUNTRY_LABELS[row.country] : "未指定国家"} · ${row.weekStart}` }))]} /></label>
      {task ? <Link href={workTaskHref(task)}>查看任务</Link> : null}
    </div></details> : null}
  </section>;
}
