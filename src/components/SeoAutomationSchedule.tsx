"use client";

import { cadenceInLA, planDescription } from "@/lib/reporting-clock";
import { SeoAnchor } from "./SeoAnchor";
import { useRef, useState } from "react";
import { RefreshCw } from "lucide-react";
import { automationDate, type AutomationSchedulePage, type AutomationScheduleRow } from "@/lib/seo-automation-schedule";
import { useSeoRead } from "./useSeoAnalytics";
import { PageLoading } from "./PageLoading";
import { FeedbackButton } from "./FeedbackButton";
import { SeoTablePagination } from "./SeoTablePagination";
import styles from "./SeoAutomationSchedule.module.css";

const states = { enabled: "已启用", paused: "已暂停", unknown: "待核实" };
const outcomes = { running: "执行中", completed: "已完成", partial: "部分完成", failed: "失败", blocked: "受阻", unverified: "待核实" };
const groups = [
  { location: "computer", title: "Codex 定时任务" },
  { location: "server", title: "服务器定时任务" },
  { location: "unknown", title: "执行位置待核实" },
] as const;

function Timestamp({ value, after }: { value: string; after?: string }) {
  const label = automationDate(value);
  const sameDay = after && label.slice(0,10) === automationDate(after).slice(0,10) && label.length > 10;
  return <time dateTime={value} aria-label={label} title={label}>{sameDay ? label.slice(11) : label}</time>;
}

function SchedulePlans({ plans, title }: { plans: AutomationScheduleRow[]; title: string }) {
  return <table className={styles.table} aria-label={title}>
    <thead><tr><th scope="col">任务名称</th><th scope="col">频率与洛杉矶时间</th><th scope="col">下次计划</th><th scope="col">启停</th></tr></thead>
    <tbody>{plans.map(plan => {
      const cadence = cadenceInLA(plan.cadence.replace(/^候选唤醒：/, ""),plan.nextConfiguredAt);
      const timeIndex = cadence.search(/\d{1,2}:\d{2}/);
      return <tr key={plan.id}>
        <th scope="row">{plan.name}</th>
        <td>{timeIndex < 0 ? cadence : <>{cadence.slice(0, timeIndex).trim()}<span>{cadence.slice(timeIndex)}</span></>}</td>
        <td data-label="下次计划">{plan.configurationState === "paused" ? "暂停期间不排期" : plan.nextConfiguredAt
          ? <Timestamp value={plan.nextConfiguredAt} /> : "待核实"}</td>
        <td><span className={styles.state} data-state={plan.configurationState}>{states[plan.configurationState]}</span></td>
      </tr>;
    })}</tbody>
  </table>;
}

function ExecutionReceipts({ data }: { data: AutomationSchedulePage }) {
  return <section className={styles.history} id="recent-runs" tabIndex={-1} aria-labelledby="receipt-heading">
    <div className={styles.historyHeading}>
      <h2 id="receipt-heading">最近执行回执</h2>
      <SeoAnchor href="#automation-schedule-title" className={styles.jump}>返回任务安排</SeoAnchor>
    </div>
    {data.evidenceNote ? <p className={styles.error} role="status">{data.evidenceNote}</p>
      : data.executionEvidence === "unavailable" ? <p className={styles.error} role="status">执行记录暂不可读取。</p> : null}
    {data.receipts.length ? <ol className={styles.receipts}>{data.receipts.map((receipt, index) =>
      <li key={receipt.startedAt + receipt.name + index}>
        <div><strong>{receipt.name}</strong>
          <span className={styles.state} data-state={receipt.outcome}>{outcomes[receipt.outcome]}</span>
        </div>
        <p>开始 <Timestamp value={receipt.startedAt} />
          {receipt.completedAt && <> · 结束 <Timestamp value={receipt.completedAt} after={receipt.startedAt} /></>}</p>
      </li>)}</ol> : data.executionEvidence === "available" && <p className={styles.empty}>本次未读到执行回执，运行结果待核实。</p>}
  </section>;
}

/** Read-only. No provider calls or job control actions. */
export function SeoAutomationSchedule() {
  const [page, setPage] = useState(1);
  const heading = useRef<HTMLHeadingElement>(null);
  const { data: current, previousData, error, retry, pending } = useSeoRead<AutomationSchedulePage>(
    `/api/operations?view=schedule&page=${page}`, { showFeedback: false, ttlMs: 15_000, keepPreviousData: true });
  const data = current ?? previousData;
  function changePage(next: number) {
    setPage(next);
    heading.current?.focus({ preventScroll: true });
    heading.current?.scrollIntoView({ block: "start" });
  }
  return <section className={styles.root} aria-labelledby="automation-schedule-title">
    <div className={styles.heading}>
      <div><h2 id="automation-schedule-title" tabIndex={-1} ref={heading}>全部定时任务安排</h2>
        <details className={styles.note}><summary>洛杉矶时间 · 日期与来源说明</summary>
          <p>随夏令时调整。工作日沿用项目日历，部分任务在当地前一天开始。下次计划按已保存的配置推算，执行状态以回执为准。</p>
          <p>按开始时间显示最近读回的工作流和服务器检查。各阶段独立记录，调度检查完成不代表业务任务成功。</p>
          {data && <p className={styles.meta}>
            <span>Codex 配置核对 <Timestamp value={data.configurationVerifiedAt} /></span>
            {data.configurationVerifiedAt!==data.checkedAt && <span>本次读取 <Timestamp value={data.checkedAt} after={data.configurationVerifiedAt} /></span>}
          </p>}
          {data?.rows.some(plan => plan.note) && <dl>
            {data.rows.map(plan => plan.note && <div key={plan.id}>
              <dt>{plan.name}</dt>
              <dd>{planDescription(plan.note, plan.nextConfiguredAt)}</dd>
            </div>)}
          </dl>}
        </details>
      </div>
      <div className={styles.controls}>
        {data && <SeoAnchor href="#recent-runs" className={styles.jump}>执行回执</SeoAnchor>}
        <FeedbackButton onClick={retry} className={styles.refresh} pending={pending} pendingLabel={previousData ? "正在翻页…" : data ? "正在刷新…" : "正在读取…"}>
          <RefreshCw size={14} aria-hidden="true" />刷新安排
        </FeedbackButton>
      </div>
    </div>
    {error ? <div className={styles.error} role="alert"><strong>任务安排暂时无法读取</strong><p>{error}</p>
      {page > 1 ? <FeedbackButton className={styles.refresh} onClick={() => changePage(1)}>回到第一页</FeedbackButton> : null}
    </div>
      : !data ? <div className={styles.loading}><PageLoading label="正在读取任务安排…" /></div>
      : <div className={styles.layout}>
        <div className={styles.plans} aria-busy={pending} inert={Boolean(previousData)}>
          {!data.rows.length && <p className={styles.empty} role="status">暂无定时任务安排。</p>}
          {groups.map(({ location, title }) => {
            const rows = data.rows.filter(row => row.executionLocation === location);
            if (!rows.length) return null;
            return <section key={location} className={styles.group} aria-label={title}>
              <h3>{title}</h3><SchedulePlans plans={rows} title={title} />
            </section>;
          })}
          <SeoTablePagination pagination={data} onPage={changePage} />
        </div>
        <ExecutionReceipts data={data} />
      </div>}
  </section>;
}
