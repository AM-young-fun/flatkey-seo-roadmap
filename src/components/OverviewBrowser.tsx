"use client";
import { useState } from "react";
import { shiftDay } from "@/lib/seo-date-range";
import type { BrowserOverviewView } from "@/lib/seo-signals";
import { SeoAnchor } from "./SeoAnchor";
import s from "./LibraryOverview.module.css";
import ot from "./OrganicTraffic.module.css";
import style from "./OverviewBrowser.module.css";

const fmt = (v?: number | null) => v == null ? "—" : v.toLocaleString("zh-CN");
const md = (v: string) => v.slice(5).replace("-", ".");

export function ObservationSwitch({ label, current, prior, showCurrent, onChange }: {
  label:string; current:string; prior:string; showCurrent:boolean; onChange:(picked:boolean)=>void;
}) {
  return <div className={style.switcher} role="group" aria-label={label}>
    <button type="button" aria-pressed={showCurrent} onClick={()=>onChange(true)}>{current}</button>
    <button type="button" aria-pressed={!showCurrent} onClick={()=>onChange(false)}>{prior}</button>
  </div>;
}

export function BrowserTraffic({report}: {report:BrowserOverviewView}) {
  const [expanded,setExpanded]=useState(false);
  const end=report.cutoff, start=shiftDay(end,-6);
  const values=report.ga4.filter(r=>r.site==="flatkey.ai"&&r.end===end);
  const value=(kind:(typeof values)[number]["kind"],from=start)=>values.find(r=>r.kind===kind&&r.start===from)?.value;
  const week=report.week;
  const last=report.gsc.find(r=>r.site==="flatkey.ai");
  const summary=[
    ["自然搜索会话",value("organicSessions"),value("organicSessions",end)],
    ["全部会话",value("totalSessions"),value("totalSessions",end)],
    ["GSC 点击",week?.reduce((sum,p)=>sum+p.clicks,0),last?.clicks],
    ["GSC 展示",week?.reduce((sum,p)=>sum+p.impressions,0),last?.impressions],
  ] as const;
  const first=values.find(r=>r.kind==="registrations");
  const organic=first&&value("organicRegistrations",first.start);
  const users=value("users"),signups=value("registeredUsers"),money=value("purchaseAmount");
  const conversions=[
    ["自然搜索访客",fmt(users)],["注册人数",fmt(signups)],
    ["注册率",users&&signups!=null?(100*signups/users).toFixed(2)+"%":"—"],
    ["付费人数",fmt(value("payers"))],["购买事件次数",fmt(value("purchaseEvents"))],
    ["购买事件收入",money==null?"—":"$"+money.toLocaleString("en-US",{minimumFractionDigits:2,maximumFractionDigits:2})]
  ];
  const pages=report.landing;
  const [metric,setMetric]=useState<"clicks"|"impressions">("clicks");
  const peak=Math.max(1,...(week??[]).map(day=>day[metric]));
  return <>
    <p className={s.range}><strong>最近 7 天 </strong>{md(start)} – {md(end)} · 洛杉矶时间 · 初步数据</p>
    <dl className={style.totals}>{summary.map(([label,number,daily])=>
      <div key={label}><dt>{label}</dt><dd>{fmt(number)}</dd><dd>当日 {fmt(daily)}</dd></div>)}</dl>
    {week && week.length>0 && <div className={style.search}>
      <div className={s.heading}>
        <h3>逐日搜索表现</h3>
        <ObservationSwitch label="逐日搜索表现" current="GSC 点击" prior="GSC 展示"
          showCurrent={metric==="clicks"} onChange={current=>setMetric(current?"clicks":"impressions")}/>
      </div>
      <dl className={style.bars}>
        {week.map(day=><div key={day.date}>
          <dt><time dateTime={day.date}>{md(day.date)}</time></dt>
          <dd><span>{fmt(day[metric])}</span><i aria-hidden style={{height:(day[metric]/peak*100)+"%"}}/></dd>
        </div>)}
      </dl>
    </div>}
    <details className={ot.note}><summary>统计口径说明</summary>GA4 会话取自整段报表总计。数据仍在更新，暂不计算环比。</details>
    {first?.value!=null&&organic!=null&&<p className={ot.note}>
      Flatkey · {md(first.start)} – {md(end)} · 全部注册 {fmt(first.value)} · 首次来自自然搜索的注册人数 {fmt(organic)}
    </p>}
    {report.sessionPeriods&&<div className={ot.section}>
      <div className={s.heading}><h3>自然搜索访客注册率</h3><span className={s.sub}>GA4 · 按会话来源统计</span></div>
      <table className={ot.pages} aria-label="自然搜索访客注册率" style={{overflowWrap:"anywhere",fontVariantNumeric:"tabular-nums"}}>
        <thead><tr><th scope="col" style={{width:"36%"}}>洛杉矶时间</th><th scope="col">去重访客</th><th scope="col">注册人数</th><th scope="col">注册率</th></tr></thead>
        <tbody>{report.sessionPeriods.map(p=><tr key={p.end}>
          <th scope="row"><time dateTime={p.start}>{md(p.start)}</time>{p.start!==p.end&&<> – <time dateTime={p.end}>{md(p.end)}</time></>}</th>
          <td>{fmt(p.users)}</td><td>{fmt(p.registrations)}</td><td>{p.rate===null?"—":(100*p.rate).toFixed(2)+"%"}</td>
        </tr>)}</tbody>
      </table>
      <p className={ot.note}>每段日期内的访客和注册人数均已去重。注册率为注册人数除以访客人数。数据不足时显示「—」。</p>
    </div>}
    {users!=null&&<div className={ot.section}>
      <div className={s.heading}><h3>自然搜索带来的注册和付费</h3><span className={s.sub}>GA4 · 按会话来源统计</span></div>
      <dl className={ot.metrics}>{conversions.map(([label,v])=><div key={label}><dt>{label}</dt><dd>{v}</dd></div>)}</dl>
      <p className={ot.note}>访客与注册人数按同一七天区间去重。付费统计包含路由服务，购买事件按触发次数计。</p>
    </div>}
    {pages&&<div className={ot.section}>
      <div className={s.heading}><h3>自然搜索热门着陆页</h3><span className={s.sub}>官网</span></div>
      <table className={ot.pages}><thead><tr><th scope="col">页面路径</th><th scope="col">自然会话</th></tr></thead>
        <tbody>{pages.items.slice(0,expanded?undefined:5).map(p=><tr key={p.path}>
          <th scope="row"><SeoAnchor href={"https://flatkey.ai"+p.path} target="_blank" rel="noopener noreferrer"><bdi>{p.path} ↗</bdi></SeoAnchor></th>
          <td>{fmt(p.sessions)}</td>
        </tr>)}</tbody>
      </table>
      {pages.items.length>5&&<button type="button" className={ot.expand} aria-expanded={expanded} onClick={()=>setExpanded(!expanded)}>
        {expanded?"收起":"查看前 "+pages.items.length+" 个页面"}</button>}
      {pages.visibleSum!==pages.sessions&&<p className={ot.note}>GA4 的 {fmt(pages.rows)} 行明细合计 {fmt(pages.visibleSum)} 次会话，报表总计 {fmt(pages.sessions)} 次。差额未分配到页面。</p>}
    </div>}
    {week&&<details className={style.history}><summary>逐日搜索表现</summary>
      <table className={ot.pages}><thead><tr><th scope="col">日期</th><th scope="col">点击</th><th scope="col">展示</th></tr></thead>
        <tbody>{week.map(d=><tr key={d.date}><th scope="row">{md(d.date)}</th><td>{fmt(d.clicks)}</td><td>{fmt(d.impressions)}</td></tr>)}</tbody>
      </table>
    </details>}
  </>;
}
