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
      <time dateTime={t.date}>{short(t.date)}</time>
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
    <p className={m.note}>{short(r.start)} – {short(r.day)} · 近 7 天 · 北京时间</p>
    <div className={m.filters} role="group" aria-label="话题分类">{groups.map((g,i)=>
      <button type="button" key={g.name} aria-pressed={tab===i} onClick={()=>setTab(i)}>{g.name} <b>{g.items.length}</b></button>)}</div>
    <div className={m.feed}>{rows.length?<ul className={m.list}>{rows.slice(0,3).map(row)}</ul>:<p className={m.note}>本期暂无{groups[tab].name}记录。</p>}
    {rows.length>3&&<details key={tab}><summary>其余 {rows.length-3} 条</summary><ul className={m.list}>{rows.slice(3).map(row)}</ul></details>}
    </div>
    {tab===0&&<p className={m.note}>热点需同时核实官方来源和搜索需求。</p>}
    {tab===1&&<p className={m.note}>日期为目录巡检日。点击型号可查看原报告。</p>}
    {tab===2&&<p className={m.note}>按原任务展示本周选题。</p>}
  </section>;
}

function Authority({report:r}:{report:Report["ahrefs"]}){
  const a=r?.metrics;
  return <section className={s.panel}>
    <div className={s.heading}><h2>网站指标</h2>
      <Link className={s.more} href="/backlinks">外链建设 <ArrowRight size={14} aria-hidden="true"/></Link></div>
    {r&&a?<><p className={m.note}>Ahrefs · 含子域名 · {short(r.day)} 采集</p>
      <dl className={m.metrics}>{([["域名评分 DR",a.dr],["首页评分 UR",a.ur],["当前外链",a.backlinks],["引荐域名",a.referringDomains]] as const)
        .map(([label,n])=><div key={label}><dt>{label}</dt><dd>{number(n)}</dd></div>)}</dl>
      <dl className={m.secondary}>{([["预估月自然流量",a.organicTraffic]] as const)
        .map(([label,n])=><div key={label}><dt>{label}</dt><dd>{number(n)}</dd></div>)}</dl>
    </>:<p className={m.note}>近 7 天暂无可核验的 Ahrefs 记录。</p>}
  </section>;
}

function Geo({report:r}:{report:Report["ahrefs"]}){
  return <section className={s.panel+" "+m.geo} id="geo">
    <div className={s.heading}><h2>GEO · AI 搜索可见度 <span className={m.tag}>待建设</span></h2>
      {r&&<span className={m.note}>Ahrefs · {short(r.day)} 采集</span>}</div>
    {r?<><details>
      <summary>{number(r.visibility.prompts)} 个 AI 提示词 · 覆盖 {number(r.visibility.pages)} 个页面</summary>
      <ul>{r.visibility.platforms.map(p=><li key={p.label}>{p.label} · {number(p.prompts)} 个提示词 · {number(p.pages)} 个页面</li>)}</ul>
      <p className={m.note}>同一页面可被多个平台引用。可见度数据来自 Ahrefs，暂缺流量和转化归因。</p>
    </details></>:<p className={m.note}>近 7 天暂无可核验的 Ahrefs 记录。</p>}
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
export function OverviewSignals({data}:{data:Report}){
  return <><Topics data={data}/><Authority report={data.ahrefs}/><Geo report={data.ahrefs}/></>;
}
