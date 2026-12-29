import { observationStamp } from "@/lib/reporting-clock";
import { useState } from "react";
import { ArrowRight, ArrowUpRight } from "lucide-react";
import type { OverviewSignals as Report } from "@/lib/overview-signals";
import { SeoAnchor } from "./SeoAnchor";
import Link from "./AppLink";
import s from "./LibraryOverview.module.css";
import m from "./OverviewSignals.module.css";

const number=(n:number)=>n.toLocaleString("zh-CN");
const short=(day:string)=>day.slice(5).replace("-",".");
const types={hot:"已核热点",lead:"行业线索",model:"模型动态",planned:"热点选题",series:"模型专题"};
const states={verified:"已核验",pending:"待核实",done:"已上线",scheduled:"已建单",research:"调研中",
  assigned:"已分配",drafting:"撰写中",review:"审校中",held:"暂缓",blocked:"受阻"};

function Topics({data:r}:{data:Report}){
  const groups=[
    {name:"热点与线索",items:r.topics.filter(t=>t.kind==="hot"||t.kind==="lead")},
    {name:"模型动态",items:r.topics.filter(t=>t.kind==="model")},
    {name:"内容排期",items:r.topics.filter(t=>t.kind==="planned"||t.kind==="series")}
  ];
  const [tab,setTab]=useState(Math.max(0,groups.findIndex(g=>g.items.length)));
  const rows=groups[tab].items;
  const row=(t:Report["topics"][number],i:number)=>{
    const external=t.kind==="lead";
    const name=<><bdi>{t.title}</bdi>{external&&<ArrowUpRight size={14} aria-hidden="true"/>}</>;
    return <li key={i}>
      <time dateTime={t.displayDate ?? t.date}>{short(t.displayDate ?? t.date)}</time>
      <div>{external?<SeoAnchor href={t.href} target="_blank" rel="noopener noreferrer">{name}</SeoAnchor>:
        <Link href={t.href} prefetch={false}>{name}</Link>}
        <small>{types[t.kind]}{external?" · "+new URL(t.href).hostname:""}{t.country?" · "+t.country:""}</small>
      </div>
      <span className={m.tag} data-live={t.kind==="hot"||t.status==="done"}>{external?"需求待核":states[t.status]}</span>
    </li>;
  };
  return <section className={s.panel}>
    <div className={s.heading}><h2>近期热门话题</h2>
      <Link className={s.more} href="/opportunities?tab=hotspots">热点库 <ArrowRight size={14} aria-hidden="true"/></Link>
    </div>
    <div className={m.filters} role="group" aria-label="话题分类">{groups.map((g,i)=>
      <button type="button" key={g.name} aria-pressed={tab===i} onClick={()=>setTab(i)}>{g.name} <b>{g.items.length}</b></button>)}</div>
    <div className={m.feed}>{rows.length?<ul className={m.list}>{rows.slice(0,3).map(row)}</ul>:<p className={m.note}>本期暂无{groups[tab].name}记录。</p>}
    {rows.length>3&&<details key={tab}><summary>其余 {rows.length-3} 条</summary><ul className={m.list}>{rows.slice(3).map(row)}</ul></details>}
    </div>
    <details className={m.note}><summary>日期与来源说明</summary>
    <p>{short(r.start)} – {short(r.day)} · 所选周排期 · 事件按洛杉矶时间，公告保留原日期</p>
    {tab===0&&<p className={m.note}>热点需同时核实官方来源和搜索需求。</p>}
    {tab===1&&<p className={m.note}>日期为原目录巡检日。点击型号可查看原报告。</p>}
    {tab===2&&<p className={m.note}>按原任务展示所选周选题。</p>}
    </details>
  </section>;
}

function Authority({report:r,previous}:{report:Report["ahrefs"];previous?:Report["previousMetrics"]}){
  const a=r?.metrics;
  return <section className={s.panel}>
    <div className={s.heading}><h2>网站指标</h2>
      <Link className={s.more} href="/backlinks">外链建设 <ArrowRight size={14} aria-hidden="true"/></Link></div>
    {r&&a?<><details className={m.note}><summary>Ahrefs · 含子域名</summary>
      {r.overviewObservedAt?observationStamp(r.overviewObservedAt)+" 洛杉矶时间采集":r.observedAt?"记录于 "+observationStamp(r.observedAt)+" 洛杉矶时间，采集时间待核":"采集时间待核"}</details>
      <dl className={m.metrics}>{([["域名评分 DR","dr"],["首页评分 UR","ur"],["当前外链","backlinks"],["引荐域名","referringDomains"]] as const)
        .map(([label,key])=>{
          const delta=previous?Number((a[key]-previous[key]).toFixed(2)):null;
          return <div key={key}><dt>{label}</dt><dd>{number(a[key])}</dd>
            <dd className={m.delta} data-trend={delta==null?"unknown":delta>0?"up":delta<0?"down":"flat"}>
              {delta==null?"上周同期待核":delta===0?"与上周持平":"较上周 "+(delta>0?"+":"")+number(delta)}
            </dd></div>;
        })}</dl>
    </>:<p className={m.note}>所选周暂无可核验的 Ahrefs 记录。</p>}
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
  if(!data)return <><section className={s.panel}><h2>近期热门话题</h2>
    <p className={m.note}>所选周暂无可核验的话题记录。</p></section><Authority report={null}/></>;
  return <><Topics data={data}/><Authority report={data.ahrefs} previous={data.previousMetrics}/></>;
}
