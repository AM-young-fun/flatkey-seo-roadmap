"use client";

import { cadenceInLA, observationStamp } from "@/lib/reporting-clock";
import { FeedbackButton } from "./FeedbackButton";
import { workTaskHref } from "@/lib/seo-workspace-routes";
import Link from "@/components/AppLink";
import { useState } from "react";
import type { WorkflowSnapshot } from "@/lib/seo-workflow";
import { useSeoCountry } from "./useSeoCountry";
import { useSeoRead } from "./useSeoAnalytics";
import { WorkflowStatus } from "./SeoWorkWorkspace";
import styles from "./WeeklyActionPlan.module.css";
import { SeoAnchor } from "@/components/SeoAnchor";


export function WeeklyActionPlan({ periodStart }: { periodStart?: string }) {
  const [country] = useSeoCountry();
  const [week, setWeek] = useState("current"), [expanded, setExpanded] = useState(false);
  const selectedWeek = periodStart ?? week;
  const result = useSeoRead<WorkflowSnapshot>(`/api/seo/workflow?week=${encodeURIComponent(selectedWeek)}`);
  const data = result.data;
  const tasks = data?.tasks.filter(task => country === "all" || task.country === country) ?? [];
  const link = "/work?" + new URLSearchParams({ week: selectedWeek, ...(country === "all" ? {} : { country }) });
  return <section className={styles.section} aria-labelledby="weekly-actions-heading">
    <div className={styles.heading}><h2 id="weekly-actions-heading">每周工作计划</h2><Link href={link}>查看任务与交付 →</Link></div>
    {!periodStart ? <p><button type="button" className={styles.textButton} aria-pressed={week === "current"} onClick={() => setWeek("current")}>本周</button> · <button type="button" className={styles.textButton} aria-pressed={week === "next"} onClick={() => setWeek("next")}>下周</button></p> : null}
    {data ? <>
      <p className={styles.workWeek}><strong>工作周 {data.weekStart} — {data.weekEnd}</strong>{data.plan ? <WorkflowStatus status={data.plan.status} /> : <span>尚未排期</span>}</p>
      <p className={styles.meta}>洛杉矶时间 · {cadenceInLA("周四 16:30")} 自动排期下周事项 · {tasks.length} 项已登记</p>
      {tasks.length ? <div className={styles.tableWrap}><table className={styles.table}><thead><tr><th scope="col">关键词 / 任务</th><th scope="col">交付日 / 页面</th><th scope="col">状态与下一步</th></tr></thead><tbody>
        {tasks.slice(0, expanded ? tasks.length : 5).map(task => <tr key={task.id}><td data-label="关键词 / 任务"><Link href={workTaskHref(task, new URLSearchParams(country === "all" ? {} : { country }))}><strong>{task.keyword ?? task.title}</strong></Link><small>{task.country ?? "全站"} · {task.language ?? "不适用"} · {task.business}</small></td><td data-label="交付日 / 页面">{observationStamp(task.dueAt)}{task.pageUrl ? <small><SeoAnchor href={task.pageUrl} target="_blank" rel="noreferrer">{task.pageUrl}</SeoAnchor></small> : <small>目标页待确定</small>}</td><td data-label="状态与下一步"><WorkflowStatus status={task.status} /><p>{task.nextAction || "待补充"}</p></td></tr>)}
      </tbody></table></div> : <p className={styles.empty}>尚无该范围的工作事项。周四自动核对候选证据并安排下周任务。</p>}
      {tasks.length > 5 ? <button type="button" className={styles.textButton} onClick={() => setExpanded(value => !value)}>{expanded ? "收起" : `展开全部 ${tasks.length} 项`}</button> : null}
    </> : result.error ? <div className={styles.empty}><p role="alert">{result.error}</p><FeedbackButton type="button" className={styles.textButton} onClick={result.retry} pending={result.pending} pendingLabel="正在读取…">重新读取</FeedbackButton></div> : <p className={styles.empty}>正在读取工作计划…</p>}
  </section>;
}
