import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { ArrowUpRight } from "lucide-react";
import Link from "@/components/AppLink";
import { SeoAnchor } from "@/components/SeoAnchor";
import { WorkspaceFrame } from "@/components/WorkspaceFrame";
import { AUTH_COOKIE_NAME, isAuthEnabled, isValidAuthToken } from "@/lib/auth";
import { retrospectiveRead, type Retrospective, type RetrospectiveTask } from "@/lib/seo-retrospective";
import { workTaskHref, type WorkspaceSearchParams } from "@/lib/seo-workspace-routes";
import { linkedTasks, readRetrospective, retrospectivePeriods } from "@/lib/services/seo-retrospective";
import styles from "./Retrospectives.module.css";

export const metadata = { title: "复盘报告 · Flatkey SEO" };
export const dynamic = "force-dynamic";
const labels = { weekly: "周报", monthly: "月报" } as const;
type Period = Retrospective["period"];

function reportHref(period: Period, start?: string, revision?: number) {
  const params = new URLSearchParams({ period });
  if (start) params.set("start", start);
  if (revision) params.set("revision", String(revision));
  return "/retrospectives?" + params.toString();
}

function periodLabel(period: Period, start: string, end: string) {
  return period === "monthly" ? start.slice(0, 4) + " 年 " + Number(start.slice(5, 7)) + " 月" : start + " 至 " + end;
}

function Tasks({ tasks, available }: { tasks?: RetrospectiveTask[]; available: Set<string> }) {
  if (!tasks?.length) return null;
  return <ul className={styles.tasks} aria-label="跟进任务">
    {tasks.map(({ id, title, status, reference }, index) => <li key={index}>
      {id && available.has(id)
        ? <Link href={workTaskHref({ id })} prefetch={false}>{title} <ArrowUpRight aria-hidden size={14} /></Link>
        : <span>{title} <small>{id ? "任务详情暂不可用" : "待关联任务"}</small></span>}
      {status && <small>{status}</small>}
      {reference && <small>{reference}</small>}
    </li>)}
  </ul>;
}

function Report({ report, revision, available }: { report: Retrospective; revision: number; available: Set<string> }) {
  return <article className={styles.article}>
    <header>
      <p className={styles.period}>{periodLabel(report.period, report.start, report.end)}
        {report.asOf < report.end && <> · 截至 <time dateTime={report.asOf}>{report.asOf}</time></>}
        {" · 北京时间 · "}
        <Link href={reportHref(report.period, report.start, revision)}>第 {revision} 版</Link>
      </p>
      <h2>{report.title}</h2>
      <p className={styles.summary}>{report.summary}</p>
    </header>
    {report.decisions.length > 0 && <section className={styles.decisions} aria-label="决策与跟进">
      <h3>决策与跟进</h3>
      {report.decisions.map((entry, index) => <div className={styles.entry} key={index}>
        <h4>{entry.title}</h4>
        <p>{entry.reason}</p>
        <p><strong>下一步</strong> {entry.action}</p>
        <Tasks tasks={entry.tasks} available={available} />
      </div>)}
    </section>}
    {report.sections.map((section, index) => <section key={index}>
      <h3>{section.title}</h3>
      {section.items.map((item, position) => <div className={styles.entry} key={position}>
        <h4>{item.date && <time dateTime={item.date}>{item.date.slice(5)}</time>}
          {item.url ? <SeoAnchor href={item.url} target="_blank" rel="noreferrer">
            {item.title} <ArrowUpRight size={14} aria-hidden />
          </SeoAnchor> : item.title}
        </h4>
        <p>{item.detail}</p>
        <Tasks tasks={item.tasks} available={available} />
        {item.reference && <details><summary>记录编号</summary>{item.reference}</details>}
      </div>)}
    </section>)}
  </article>;
}

export default async function Page({ searchParams }: { searchParams: Promise<WorkspaceSearchParams> }) {
  const params = await searchParams;
  const period = params.period === "monthly" ? "monthly" : "weekly";
  if (!isAuthEnabled() || !await isValidAuthToken((await cookies()).get(AUTH_COOKIE_NAME)?.value)) {
    const next = reportHref(period, typeof params.start === "string" ? params.start : undefined);
    redirect("/login?next=" + encodeURIComponent(next));
  }
  let periods: Awaited<ReturnType<typeof retrospectivePeriods>> = [];
  let record: Awaited<ReturnType<typeof readRetrospective>> = null;
  let available = new Set<string>();
  let failed = false;
  let taskReadFailed = false;
  try {
    periods = await retrospectivePeriods(period);
    const start = params.start ?? periods[0]?.start;
    const selected = retrospectiveRead.safeParse({
      period: params.period ?? "weekly", start,
      revision: params.revision === undefined ? undefined :
        typeof params.revision === "string" && /^[1-9]\d*$/.test(params.revision) ? Number(params.revision) : NaN,
    });
    if (selected.success && periods.some(p => p.start === selected.data.start)) {
      record = await readRetrospective(selected.data);
    }
    if (record) {
      try { available = await linkedTasks(record.report); }
      catch { taskReadFailed = true; }
    }
  } catch { failed = true; }
  return <WorkspaceFrame active="retrospectives" title="复盘报告">
    <div className={styles.reader}>
      <div className={styles.head}>
        <h1>复盘报告</h1>
        <nav className={styles.periods} aria-label="报告类型">
          {(["weekly", "monthly"] as const).map(key =>
            <Link key={key} href={reportHref(key)} aria-current={key === period ? "page" : undefined}>{labels[key]}</Link>)}
        </nav>
      </div>
      <div className={styles.layout}>
        {periods.length > 0 && <nav className={styles.archive} aria-label="报告日期">
          {periods.map(({ start, end }) => <Link key={start} href={reportHref(period, start)}
            aria-current={record?.report.start === start ? "page" : undefined}>
            {periodLabel(period, start, end)}
          </Link>)}
        </nav>}
        <div className={styles.body}>
          {failed ? <p role="alert">复盘报告暂时无法读取。<Link href={reportHref(period)}>重新读取</Link></p>
            : record ? <>
              {taskReadFailed && <p role="status">任务关联暂时无法核对，仍可阅读报告。</p>}
              <Report report={record.report} revision={record.revision} available={available} />
            </> : <p role="status">{periods.length ? "未找到所选报告或版本，请选择其他日期。" : "暂无" + labels[period]}</p>}
        </div>
      </div>
    </div>
  </WorkspaceFrame>;
}
