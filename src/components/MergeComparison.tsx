import type { MergeWindow, TaskMerge } from "@/lib/merge-observations";
import { ResearchTaskLink } from "./ResearchTaskLink";
import styles from "./MergeComparison.module.css";

const notes = {
  page_not_disclosed: "部分页面数据未披露",
  clicks_declined: "两页合计点击减少",
  target_index_review: "主文收录待核",
  old_url_indexed: "旧址仍被收录",
  term_not_disclosed: "部分原词数据未披露",
  version_changed: "原内容版本已变更",
  redirect_changed: "跳转状态待核",
};
const indexLabels = { indexed:"已收录", "canonical-review":"规范地址不同", review:"收录待核" };
type Metric = MergeWindow["metrics"][number];
function Metrics({item}:{item:Metric}) {
  const values = [item.oldBefore,item.oldAfter,item.targetBefore,item.targetAfter];
  return <div className={styles.metrics}>
    <span>指标</span><span>旧址 · 前</span><span>旧址 · 后</span><span>主文 · 前</span><span>主文 · 后</span>
    {["点击","展示","平均排名"].map((label,index)=>
      <div className={styles.line} key={label}>
        <b>{label}</b>
        {values.map((entry,i)=><span key={i}>{entry ? entry[index].toLocaleString("zh-CN",{maximumFractionDigits:2}) : "—"}</span>)}
      </div>)}
  </div>;
}
export function MergeComparison({item,task}:{item:MergeWindow;task?:TaskMerge}) {
  const delta = item.clickDelta;
  const flags = item.routeIssue ? [...item.flags,item.routeIssue] : item.flags;
  const day = (t:string) => new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Shanghai"}).format(new Date(t));
  return <section className={styles.comparison} aria-label={"301 合并后 "+item.days+" 天"}>
    <div className={styles.heading}>
      <strong>301 合并后 {item.days} 天</strong>
      <b>两页合计点击变化 {delta===null ? "—" : (delta>0?"+":"")+delta.toLocaleString("zh-CN")}</b>
    </div>
    {task && <p>{task.historical?"历史信号":"原任务"} · 第 {task.version} 版{task.signalId && " · "+task.signalId}</p>}
    <p>旧址 {item.old}<br/>主文 {item.target}</p>
    <p>合并前 {item.beforeStart} 至 {item.beforeEnd} · 合并后 {item.start} 至 {item.end}（洛杉矶时间）</p>
    <Metrics item={item.metrics[0]}/>
    <p>— 表示未披露，0 表示已核实为零。</p>
    <p>收录检查（北京时间）<br/>旧址 {indexLabels[item.oldIndex]} · {day(item.sourceInspectedAt)}<br/>主文 {indexLabels[item.targetIndex]} · {day(item.targetInspectedAt)}</p>
    {!!flags.length && <p className={styles.warning}>待复核 · {flags.map(k=>notes[k]).join("、")}</p>}
    {item.metrics.slice(1).map(v=><details key={v.country+"|"+v.query}>
      <summary>{v.country} · {v.query}</summary><Metrics item={v}/>
    </details>)}
    {!task && item.links.map(link=><p key={link.id}>
      {link.signalId?"增长信号":"原任务"} · 第 {link.version} 版 <ResearchTaskLink id={link.id}/>
    </p>)}
  </section>;
}
