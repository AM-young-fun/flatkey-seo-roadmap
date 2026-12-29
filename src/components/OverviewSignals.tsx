import { observationDay, observationStamp } from "@/lib/reporting-clock";
import { ArrowRight } from "lucide-react";
import type { OverviewSignals as Report } from "@/lib/overview-signals";
import { SeoAnchor } from "./SeoAnchor";
import Link from "./AppLink";
import s from "./LibraryOverview.module.css";
import m from "./OverviewSignals.module.css";

const number=(n:number)=>n.toLocaleString("zh-CN");
function Authority({report:r,previous,reference}:{report:Report["ahrefs"];previous?:Report["previousMetrics"];reference:boolean}){
  const a=r?.metrics;
  return <section className={s.panel}>
    <div className={s.heading}><h2>网站指标</h2>
      <Link className={s.more} href="/backlinks">外链建设 <ArrowRight size={14} aria-hidden="true"/></Link></div>
    {r&&a?<><details className={m.note}><summary>Ahrefs · {r.overviewObservedAt?observationDay(r.overviewObservedAt)+" · 洛杉矶时间":r.day+" 记录 · 观测日期未核实"}{reference?" · 仅历史数据":""}</summary>
      含子域名 ·
      {r.overviewObservedAt?<time dateTime={r.overviewObservedAt}>{observationStamp(r.overviewObservedAt).slice(11)}</time>:r.observedAt?"记录于 "+observationStamp(r.observedAt)+" 洛杉矶时间，采集时间待核":"采集时间待核"}</details>
      <dl className={m.metrics}>{([["域名评分 DR","dr"],["首页评分 UR","ur"],["外链","backlinks"],["引荐域名","referringDomains"],["自然流量估算","organicTraffic"],["自然关键词","organicKeywords"],["前 3 名","top3OrganicKeywords"]] as const)
        .map(([label,key])=>{
          const delta=previous?Number((a[key]-previous[key]).toFixed(2)):null;
          return <div key={key}><dt>{label}</dt><dd>{number(a[key])}</dd>
            {delta!==null&&<dd className={m.delta} data-trend={delta>0?"up":delta<0?"down":"flat"}>
              {delta===0?"与上周持平":"较上周 "+(delta>0?"+":"")+number(delta)}
            </dd>}</div>;
        })}
        <div><dt>前 3 名占比</dt><dd>{a.organicKeywords?(a.top3OrganicKeywords*100/a.organicKeywords).toFixed(1)+"%":"待核"}</dd></div>
      </dl>
    </>:<p className={m.note}>无可用的 Ahrefs 观测数据</p>}
  </section>;
}

const labels={intent:"搜索意图",titleSnippet:"标题与摘要",structure:"正文结构",internalLinks:"站内链接",technical:"技术检查"};
export function CtrCases({data,focus}:{data:Report;focus?:number}){
  const r=data.ctr;
  if(!r)return null;
  return <div className={m.cases}>
    <p className={m.note}>{r.start} 至 {r.end} · GSC 平均排名 · 按原词、市场与页面核查</p>
    {r.items.map((t,i)=>{
        const task=data.tasks?.find(a=>a.index===i);
        const state=task?.status==="verified"?"复查完成":task?.status==="researching"?"分析中":task?.status==="blocked"?"受阻":"待处理";
        const opened=t.results.filter(x=>x.bodyVerified).length;
        const stale=!t.validThrough||t.validThrough<data.asOf;
        return <details className={m.case} key={i} open={focus===i||undefined}>
          <summary><bdi>{t.query}</bdi> <span className={m.low}>{t.pairVerified?"前十低点击":"低点击待核"}</span>
            <small>{t.country} · 平均排名 {number(t.position)} · {number(t.impressions)} 展示 · {number(t.clicks)} 点击 · CTR {(100*t.clicks/t.impressions).toFixed(2)}%</small></summary>
          {task?<Link className={m.task} href={"/work/"+encodeURIComponent(task.id)}>优化任务 · {state} →</Link>:<p className={m.note}>任务关联待核</p>}
          <SeoAnchor href={"https://flatkey.ai"+t.path} target="_blank" rel="noopener noreferrer">{t.path} ↗</SeoAnchor>
          <p className={m.note}>查询语言 {t.queryLanguage==="unknown"?"待核":t.queryLanguage} · 访问量 {t.visits===null?"待核":number(t.visits)} · {t.finalityConfirmed?"搜索数据已定稿":"搜索数据待定稿"} · 前十内容核验 {opened}/10{stale?" · 需更新搜索结果":""}</p>
          <dl>{Object.entries(labels).map(([k,label])=><div key={k}>
            <dt>{label}</dt><dd>{t.comparison[k as keyof typeof labels]}</dd>
          </div>)}</dl>
          {t.hypotheses.length>0&&<p><b>待验证的判断 </b>{t.hypotheses.join(" ")}</p>}
          {t.gaps.length>0&&<p><b>还需核查 </b>{t.gaps.join(" ")}</p>}
          {!!t.results.length&&<details><summary>查看前十搜索结果</summary>
            <ol>{t.results.map(i=><li key={i.rank}><SeoAnchor href={i.url} target="_blank" rel="noopener noreferrer">{new URL(i.url).hostname}</SeoAnchor> · {i.angle}{!i.bodyVerified&&"（内容待核）"}</li>)}</ol>
          </details>}
        </details>;
      })}
  </div>;
}
export function OverviewSignals({data}:{data?:Report|null}){
  return <Authority report={data?.ahrefs??data?.referenceAhrefs??null} previous={data?.previousMetrics} reference={!!data?.referenceAhrefs}/>;
}
