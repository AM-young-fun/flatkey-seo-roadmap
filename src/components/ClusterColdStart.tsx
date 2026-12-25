import { cadenceInLA, observationStamp, slotStamp } from "@/lib/reporting-clock";
import type { ClusterWeek } from "@/lib/cluster-week";
import s from "./ClusterColdStart.module.css";

const names = {"rackrate.org":"RackRate","modelfit.cc":"ModelFit","rougecue.org":"RougeCue"};
const labels = {total:"渠道总数",ready:"已核免费",pending:"待核实",completed:"已有条目",excluded:"已排除"};
const reasons = {
  verified:"免费入口已核实，符合本站要求",live:"历史记录显示已上线，不重复提交",
  evidence:"需确认免费条件和本站适用范围",account:"需登录或验证身份",expired:"渠道条件需重新核实",
  submitted:"已提交或在审核中，不重复提交",existing:"可能已有条目，先核对原记录",
  safety:"需核实成人内容政策并完成专项审核",blocked:"入口访问异常",ambiguous:"多份记录的结论不一致",
  fee:"需付费或未核实独立免费入口",exchange:"要求链接、徽章、投票或其他交换",
  unavailable:"渠道已暂停、失效或名额已满",product:"产品类型或用途不符合要求",
};
const columns = ["total","ready","pending","completed","excluded"] as const;

export function ClusterColdStart({review}:{review:ClusterWeek["channelReview"]}) {
  return <section className={s.review} aria-labelledby="cold-start-title">
    <div className={s.heading}>
      <h3 id="cold-start-title">集群站点免费冷启动</h3>
      {review && <small>{review.mode==="daily"?"每日核查":"手动核查"} · {observationStamp(review.checkedAt)} · 洛杉矶时间</small>}
    </div>
    <p>{cadenceInLA("每天 11:00",review?.nextDay)}（洛杉矶时间）核对 Flatkey 渠道清单，含周末和节假日。仅筛选免费渠道，不添加链接或徽章，不交换资源，不自动投稿。</p>
    {!review?<p className={s.warning}>本周暂无可核实的冷启动记录。</p>:<>
      {review.status==="partial" && <p className={s.warning}>部分来源缺失，以下仅统计已读取的渠道。</p>}
      {review.stale && <p className={s.warning}>以下为较早的核查结果，待更新。</p>}
      <div className={s.labels} aria-hidden="true"><span>站点</span>{columns.map(k=><span key={k}>{labels[k]}</span>)}</div>
      {review.sites.map(site=><details key={site.siteDomain} className={s.detail}>
        <summary aria-label={names[site.siteDomain]+" 渠道详情，"+columns.map(k=>labels[k]+" "+site[k]).join("，")}>
          <strong>{names[site.siteDomain]}</strong>
          {columns.map(key=><span key={key}><span className={s.mobile}>{labels[key]}</span>{site[key].toLocaleString("zh-CN")}</span>)}
        </summary>
        <table aria-label={names[site.siteDomain]+" 核查依据"}>
          <thead><tr><th scope="col">状态</th><th scope="col">核查依据</th><th scope="col">渠道数</th><th scope="col">最近证据日期</th></tr></thead>
          <tbody>{site.groups.map(g=><tr key={g.reason}>
            <td>{labels[g.state]}</td><td>{reasons[g.reason]}</td><td>{g.count}</td>
            <td>{g.lastObserved??"日期待核"}{g.lastObserved && g.undated>0 && <small>（{g.undated} 条无日期）</small>}</td>
          </tr>)}</tbody>
        </table>
      </details>)}
      <p>展开站点可查看核查依据。已有条目按目录记录统计，搜索引擎是否收录需另行核实。
        {!review.stale && <> 下次例行核查为 {slotStamp(review.nextDay,"11:00")}（洛杉矶时间）。</>}</p>
    </>}
  </section>;
}
