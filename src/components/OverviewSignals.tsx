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
    {rows.length?<ul className={m.list}>{rows.slice(0,3).map(row)}</ul>:<p className={m.note}>本期暂无{groups[tab].name}记录。</p>}
    {rows.length>3&&<details key={tab}><summary>其余 {rows.length-3} 条</summary><ul className={m.list}>{rows.slice(3).map(row)}</ul></details>}
    {tab===0&&<p className={m.note}>已核热点同时有官方来源和需求证据。行业线索按公告日列出，搜索需求待核实。</p>}
    {tab===1&&<p className={m.note}>日期为目录巡检日。点击型号可查看原报告。</p>}
    {tab===2&&<p className={m.note}>按原任务展示本周热点选题与模型专题。模型专题不计入已核热点。</p>}
  </section>;
}

function Authority({report:r}:{report:Report["ahrefs"]}){
  const a=r?.metrics;
  return <section className={s.panel}>
    <div className={s.heading}><h2>Ahrefs · Flatkey</h2>
      <Link className={s.more} href="/backlinks">外链建设 <ArrowRight size={14} aria-hidden="true"/></Link></div>
    {r&&a?<><p className={m.note}>Site Explorer · 含子域名 · {r.day} 采集</p>
      <dl className={m.metrics}>{([["域名评分 DR",a.dr],["首页评分 UR",a.ur],["当前外链",a.backlinks],["引荐域名",a.referringDomains]] as const)
        .map(([label,n])=><div key={label}><dt>{label}</dt><dd>{number(n)}</dd></div>)}</dl>
      <p className={m.sub}>自然关键词 <b>{number(a.organicKeywords)}</b> · 排名前三 <b>{number(a.top3OrganicKeywords)}</b> · 预估月自然流量 <b>{number(a.organicTraffic)}</b></p>
    </>:<p className={m.note}>近 7 天暂无可核验的 Ahrefs 记录。</p>}
    <details className={m.geo} id="geo">
      <summary>GEO · AI 搜索可见度 <span className={m.tag}>待建设</span></summary>
      {r&&<><ul>{r.visibility.platforms.map(p=><li key={p.label}>{p.label} · {number(p.prompts)} 个提示词 · {number(p.pages)} 个页面</li>)}</ul>
        <p className={m.note}>同一页面可被多个平台引用。可见度数据来自 Ahrefs，暂缺流量和转化归因。</p></>}
    </details>
    {r&&<p className={m.note}>Ahrefs 记录了 {number(r.visibility.prompts)} 个 AI 提示词，覆盖 {number(r.visibility.pages)} 个页面。</p>}
  </section>;
}

const labels={intent:"搜索意图",titleSnippet:"标题与摘要",structure:"正文结构",internalLinks:"站内链接",technical:"技术检查"};
function TopTen({data}:{data:Report}){
  const r=data.ctr;
  return <section className={s.panel+" "+m.ctr}>
    <div className={s.heading}><h2>排名前十 · 低点击优化</h2>
      {r&&<span className={m.sub}>{r.start} 至 {r.end} · GSC 平均排名</span>}</div>
    {!r?<p className={m.note}>近 7 天暂无关键词与落地页的配对记录。</p>:<>
      <p className={m.note}>按国家和原始搜索词核查落地页。诊断不计入优化交付，发布前需独立审校达到 90 分。</p>
      {r.items.map((t,i)=>{
        const opened=t.results.filter(x=>x.bodyVerified).length;
        const stale=!t.validThrough||t.validThrough<data.asOf;
        return <details className={m.case} key={i}>
          <summary><bdi>{t.query}</bdi> · {t.country} · 排名 {number(t.position)} · {number(t.impressions)} 展示 · {number(t.clicks)} 点击 · CTR {(100*t.clicks/t.impressions).toFixed(2)}%
            <span className={m.tag}>{t.pairVerified?"已核配对":"配对待核"}</span></summary>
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
    </>}
  </section>;
}
export function OverviewSignals({data}:{data:Report}){
  return <div className={m.signals}>
    <div className={s.layout}><Topics data={data}/><Authority report={data.ahrefs}/></div>
    <TopTen data={data}/>
  </div>;
}
