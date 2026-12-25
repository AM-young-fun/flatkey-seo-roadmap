"use client";

import { useId, useState } from "react";
import type { TrafficDisplay } from "../lib/traffic-display";
import type { BehaviorDisplay } from "../lib/behavior-display";
import { details, moduleOverview, sections, type Section } from "../lib/module-overview";
import styles from "./ModuleTraffic.module.css";

const currency = new Intl.NumberFormat("en-US",{ style:"currency",currency:"USD" });
const fmt = (n?:number|null) => n==null?"—":n.toLocaleString("zh-CN");
const money = (n?:number|null) => n==null?"—":currency.format(n/1e6);
const pct = (a:number,b:number) => (100*a/b).toFixed(1)+"%";
const delta = (n:number|null,p:number|null) => n==null||p==null||p===0?"":(n>p?"+":"")+pct(n-p,p);
type View = NonNullable<ReturnType<typeof moduleOverview>>;
type Metrics = View["current"]["total"];
const labels = new Map<Section,string>(sections);
function Figures({current,prior}:{current:Metrics;prior?:Metrics}) {
  return <dl className={styles.figures}>
    {([["自然搜索会话","sessions"],["注册成功次数","registrations"],["购买次数","orders"],["购买收入 · USD","revenue"]] as const).map(([title,key])=>{
      const format=key==="revenue"?money:fmt, n=current[key],p=prior?.[key]??null;
      const change=delta(n,p);
      return <div key={key}><dt>{title}</dt><dd>{format(n)}</dd>
        <small>上期 {format(p)} {change&&<span data-up={n!>p!}>{change}</span>}</small></div>;
    })}
  </dl>;
}

function Peers({data}:{data:View}) {
  const {current,prior}=data;
  const same=current.peers.every(r=>prior.peers.some(p=>p.site===r.site&&(p.sessions==null)===(r.sessions==null)));
  return <>
    <div className={styles.callout}>已核实 {current.coverage}/5 站，合计 <b>{fmt(current.peerTotal)}</b> 次自然搜索会话。
      {same&&current.coverage>0&&<> 同范围上期 {fmt(prior.peerTotal)} 次。</>}
      <br/>站群单独统计。注册和营收仅统计 Flatkey，站群访问不计入主站总数。</div>
    <table aria-label="站群自然搜索会话对比"><thead><tr><th>站点</th><th>本期</th><th>上期</th><th>环比</th></tr></thead>
      <tbody>{current.peers.map(p=>{
        const prev=prior.peers.find(x=>x.site===p.site);
        return <tr key={p.site}><th scope="row">{p.site}</th><td>{fmt(p.sessions)}{p.freshness==="intraday"&&" *"}</td>
          <td>{fmt(prev?.sessions)}{prev?.freshness==="intraday"&&" *"}</td><td>{delta(p.sessions,prev?.sessions??null)||"—"}</td></tr>;
      })}</tbody></table>
    <p className={styles.note}>* 含日内数据。— 表示暂无可比数据，空报表不算零。</p>
  </>;
}
export function ModuleDetail({data,section,windows}:{data:View;section:Section;windows:NonNullable<TrafficDisplay>}) {
  const {current,prior}=data;
  if(section==="peers")return <Peers data={data}/>;
  const row=section==="summary"?current.total:current.rows.find(r=>r.key===section);
  const prev=section==="summary"?prior.total:prior.rows.find(r=>r.key===section);
  if(!row)return null;
  const denominator=current.total.sessions;
  return <>
    <Figures current={row} prior={prev}/>
    {section==="summary"?<>
      <div className={styles.inline}>
        <span>注册用户 <b>{fmt(current.signupUsers)}</b> 人</span>
        <span>付费用户 <b>{fmt(current.payers)}</b> 人</span>
        <span>全渠道收入 <b>{money(current.all)}</b></span>
        {current.all!=null&&current.all>0&&row.revenue!=null&&<span>自然搜索占比 <b>{pct(row.revenue,current.all)}</b></span>}
      </div>
      <table aria-label="Flatkey 模块流量、注册和营收"><thead><tr><th>入口模块</th><th>会话</th><th>注册次数</th><th>购买次数</th><th>收入</th></tr></thead>
        <tbody>{current.rows.map(r=><tr key={r.key}><th scope="row">{labels.get(r.key)}</th>
          <td>{fmt(r.sessions)}</td><td>{fmt(r.registrations)}</td><td>{fmt(r.orders)}</td><td>{money(r.revenue)}</td></tr>)}</tbody>
      </table>
      <p className={styles.note}>人数按整段时间去重。注册和购买按事件统计。GA4 会话总计与明细差额 {fmt(current.residual)} 次。
        另有 {fmt(current.peerTotal)} 次站群会话（已核 {current.coverage}/5 站），不计入上表。</p>
    </>:<>
      <table aria-label={labels.get(section)+"会话分布"}><thead><tr><th>着陆页</th><th>本期会话</th><th>上期会话</th><th>占主站</th></tr></thead>
        <tbody>{details[section].map(([title,k])=>{
          const n=windows[0].landing?.buckets[k];
          return <tr key={k}><th scope="row">{title}</th><td>{fmt(n)}</td><td>{fmt(windows[1].landing?.buckets[k])}</td>
            <td>{denominator&&n!=null&&current.residual!=null&&current.residual>=0?pct(n,denominator):"—"}</td></tr>;
        })}</tbody>
      </table>
      {section==="unassigned"&&<>
        <h3>注册与营收未归入公开模块的原因</h3>
        <table aria-label="待核路径明细"><thead><tr><th>原因</th><th>注册次数</th><th>购买次数</th><th>收入</th></tr></thead>
          <tbody>{current.unknowns.map(r=><tr key={r.title}><th scope="row">{r.title}</th><td>{fmt(r.registrations)}</td>
            <td>{fmt(r.orders)}</td><td>{money(r.revenue)}</td></tr>)}
            <tr><th scope="row">注册路径缺失</th><td>{fmt(current.excluded)}</td><td>—</td><td>—</td></tr></tbody>
        </table>
        <p className={styles.note}>会话与事件分别归类。官网和控制台共用的路径无法区分入口域名，相关事件及金额在这里单列。</p>
      </>}
    </>}
    <p className={styles.note}>按 GA4 自然搜索会话的着陆路径分组，GPU、Prompt、API 含各自的博客和工具。路径不能证明具体按钮或页面促成了注册或购买。
      — 表示未见可核实的明细。金额按原始精度汇总后显示到美分。{current.missingDetails&&"本期部分路径明细待核验。"}</p>
  </>;
}

export function ModuleTraffic({windows,behavior}:{windows?:TrafficDisplay;behavior?:BehaviorDisplay}) {
  const [selected,setSelected]=useState<Section>("summary");
  const id=useId();
  const data=moduleOverview(windows,behavior);
  if(!data||!windows)return null;
  const [now,prior]=windows;
  return <section className={styles.panel} aria-labelledby={id+"-title"}>
    <h2 id={id+"-title"}>模块流量、注册与营收</h2>
    <p className={styles.note}>洛杉矶时间 · {now.start} 至 {now.end} · 对比 {prior.start} 至 {prior.end}{data.provisional?" · 含日内数据":""}</p>
    <div role="tablist" aria-label="查看各模块数据" className={styles.tabs}>
      {sections.map(([key,label],i)=><button key={key} type="button" id={id+key} role="tab" aria-selected={selected===key}
        tabIndex={selected===key?0:-1} aria-controls={id+"-panel"} onClick={()=>setSelected(key)}
        onKeyDown={e=>{
          const n=sections.length, next=({ArrowLeft:(i+n-1)%n,ArrowRight:(i+1)%n,Home:0,End:n-1} as Record<string,number>)[e.key];
          if(typeof next!=="number")return;
          e.preventDefault();
          setSelected(sections[next][0]);
          (e.currentTarget.parentElement?.children[next] as HTMLElement)?.focus();
        }}>{label}</button>)}
    </div>
    <div role="tabpanel" id={id+"-panel"} aria-labelledby={id+selected} tabIndex={0}>
      <ModuleDetail data={data} section={selected} windows={windows}/>
    </div>
  </section>;
}
