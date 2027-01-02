import Link from "./AppLink";
import type {LibraryPage} from "@/lib/keyword-library-view";
import {loopLabels} from "@/lib/loop-labels";
import s from "./KeywordLibrary.module.css";

type Evidence=NonNullable<LibraryPage["detail"]>["evidence"];
const gaps:Record<string,string>={"primary-query-unverified":"原词待核","market-unverified":"市场待核","query-language-unverified":"语种待核",
  "target-unverified":"目标页待核","keyword-membership-unverified":"关键词入库待核","carry-reason-unverified":"顺延原因待核","admission-evidence-unverified":"入组证据待核"};
const time=new Intl.DateTimeFormat("zh-CN",{timeZone:"Asia/Shanghai",dateStyle:"short",timeStyle:"short"});
const stamp=(at:string|null)=>at && Number.isFinite(Date.parse(at))?time.format(new Date(at)):"—";

export function IntakeDetails({evidence,week}:{evidence:Evidence;week:string}) {
  const scheduled=new Set(evidence.flatMap(e=>e.week && e.intake?[e.intake.originalId]:[]));
  return <>{evidence.map(({selection,date,week})=>selection&&
    <section className={s.binding} key={[week,date,selection.index].join("/")}>
      <b>{loopLabels[selection.channel]}</b> · {date}
      <p>{selection.topic}</p>
      {selection.secondary.length>0&&<p dir="auto">{selection.secondary.join(" · ")}</p>}
      {selection.note&&<p dir="auto">{selection.note}</p>}
      <small>来源 · {selection.origin} · 来源时间 <time dateTime={selection.observedAt}>{stamp(selection.observedAt)}</time></small>
    </section>)}
  {evidence.map(item=>{
    const row=item.intake;
    if(row&&!item.week&&scheduled.has(row.originalId))return null;
    if(!row && !item.originalDate && !item.carryReason)return null;
    const original=row?.originalDate??item.originalDate;
    const reason=row?.carryReason||item.carryReason;
    const task=row?.originalTaskId;
    return <section className={s.binding} key={[row?.originalId??item.taskId,item.date,item.version].join("/")}>
      <b>原任务</b>{" "}
      {task?<Link className={s.originalLink} prefetch={false} href={"/work/"+encodeURIComponent(task)+"?planWeek="+encodeURIComponent(item.week||week)}>
        <span>{task}</span>
      </Link>:<code>{row?.originalId??item.taskId}</code>}
      {row?.claimed&&<small>已领取</small>}
      <p>原定日期 {original||"—"} · 执行日期（北京时间） {item.scheduledDate||(item.week?item.date:row?.dueDate)||"—"}</p>
      {reason&&<p>{reason}</p>}
      {row && row.secondary.length>0&&<p dir="auto">{row.secondary.join(" · ")}</p>}
      {row && row.missing.length>0&&<ul>{row.missing.map(gap=><li key={gap}>{gaps[gap]??"待核实"}</li>)}</ul>}
      {row && row.sources.length>0&&<details>
        <summary>来源 · {[...new Set(row.sources.map(source=>source.tag))].join(" · ")}</summary>
        {row.sources.map((source,index)=><div key={index}>
          <b>{source.label||source.tag}</b>
          <small>{source.ref}</small>
          <small>来源时间 <time>{stamp(source.eventAt)}</time> · 入库时间 <time>{stamp(source.intakeAt)}</time></small>
        </div>)}
      </details>}
    </section>;
  })}</>;
}
