"use client";

import { useState } from "react";
import { ArrowUpRight, CirclePause, GitBranch, ListChecks } from "lucide-react";
import Link from "./AppLink";
import registry from "@/lib/data/seo-cycle-registry.json";
import { cycleDetail, cycleSummary, type CycleEntry } from "@/lib/seo-cycles";
import s from "./SeoCycleDirectory.module.css";

const states = { enabled: "已启用", paused: "已暂停", unknown: "待核实" };
const beijing = new Intl.DateTimeFormat("zh-CN", {timeZone:"Asia/Shanghai",month:"numeric",day:"numeric",hour:"2-digit",minute:"2-digit",hourCycle:"h23"});
const label = (id: string) => registry.cycles.find(c => c.code === id)?.name ?? id;

function Triggers({rows, selected}:{rows:CycleEntry[];selected?:string}) {
  return <ul className={s.triggers}>{rows.map(row => <li key={row.code}>
    <span className={s.code}>{row.code}</span>
    <div><strong>{row.name}</strong>
      <small>{row.location}&emsp;{row.cadence}&emsp;{row.owner===selected ? "主责" : row.owner ? label(row.owner)+"负责" : "独立管理"}</small>
    </div>
    <span className={s.state} data-state={row.state}>{states[row.state]}</span>
  </li>)}</ul>;
}

export function SeoCycleDirectory({entries}:{entries:CycleEntry[]}) {
  const [view,setView]=useState<"cycles"|"common"|"handoffs">("cycles");
  const [selected,setSelected]=useState("S05");
  const [rule,setRule]=useState("C01");
  const detail=cycleDetail(selected,entries)!;
  const common=registry.common.find(r=>r.code===rule)!;
  const summary=cycleSummary(entries);
  const selectCycle=(code:string)=>{setSelected(code);setView("cycles")};
  const snapshots=Array.from(new Map(entries.map(e=>[e.location,e.verifiedAt])));
  return <section aria-label="自循环工作台" className={s.directory}>
    <div className={s.top}>
      <div>
        <div className={s.indicator}><CirclePause size={16} aria-hidden="true"/>调度快照</div>
        <h2>已暂停 {summary.paused} / {summary.total} 个 SEO 定时入口</h2>
        <p>已启用 {summary.enabled}&emsp;待核实 {summary.unknown}&emsp;{summary.external.map(e=>e.code+" 素材导入"+states[e.state]).join("、")}</p>
      </div>
      <div className={s.timestamp}><strong>配置核对 · 北京时间</strong>
        {snapshots.map(([source,at])=><span key={source}>{source}&emsp;{Number.isFinite(Date.parse(at)) ? beijing.format(new Date(at)) : "待核实"}</span>)}
      </div>
    </div>
    <nav className={s.tabs} aria-label="查看工作分工">
      <button aria-pressed={view==="cycles"} onClick={()=>setView("cycles")}>子循环 <b>{registry.cycles.length}</b></button>
      <button aria-pressed={view==="common"} onClick={()=>setView("common")}>通用任务 <b>{registry.common.length}</b></button>
      <button aria-pressed={view==="handoffs"} onClick={()=>setView("handoffs")}>交接验收 <b>{registry.handoffs.length}</b></button>
    </nav>
    {view==="cycles" && <div className={s.grid}>
      <select aria-label="选择子循环" className={s.mobileSelect} value={selected} onChange={e=>selectCycle(e.target.value)}>
        {registry.cycles.map(c=><option key={c.code} value={c.code}>{c.code}&emsp;{c.name}</option>)}
      </select>
      <div className={s.selector} role="group" aria-label="选择子循环">
        {registry.cycles.map(c=><button key={c.code} aria-pressed={selected===c.code} onClick={()=>selectCycle(c.code)}><span>{c.code}</span>{c.name}</button>)}
      </div>
      <div className={s.panel} aria-live="polite">
        <div className={s.head}><h3>{detail.name}</h3>
          <Link href={detail.href} prefetch={false}>进入工作区 <ArrowUpRight aria-hidden="true" size={14}/></Link>
        </div>
        <p>{detail.scope}</p>
        <h4>相关入口 · 北京时间</h4>
        <Triggers rows={detail.entries} selected={selected}/>
        <h4>验收条件</h4>
        <p>{detail.accept}</p>
        {!!detail.sources.length && <><h4>关联数据与任务</h4>
          <div className={s.tokens}>{detail.sources.map(v=><span key={v.id}>{v.name}</span>)}</div></>}
        {!!(detail.inputs.length+detail.outputs.length) && <><h4>交接关系</h4>
          {Array.from(new Set([...detail.inputs,...detail.outputs])).map(h=><p key={h.code}>{h.name}&emsp;交给 {h.to}</p>)}</>}
      </div>
    </div>}
    {view==="common" && <div className={s.grid}>
      <select aria-label="选择通用任务" className={s.mobileSelect} value={rule} onChange={e=>setRule(e.target.value)}>
        {registry.common.map(r=><option key={r.code} value={r.code}>{r.code}&emsp;{r.name}</option>)}
      </select>
      <div role="group" className={s.selector} aria-label="选择通用任务">{registry.common.map(r=>
        <button key={r.code} aria-pressed={rule===r.code} onClick={()=>setRule(r.code)}><span>{r.code}</span>{r.name}</button>)}</div>
      <div className={s.panel} aria-live="polite">
        <h3>{common.name}</h3>
        <p>{common.checks}</p>
        <h4>适用范围</h4><p>{common.usage}</p>
        <h4>子循环负责</h4><p>{common.special}</p>
        <h4><ListChecks size={16} aria-hidden="true"/>回归检查</h4><p>{common.example}</p>
        <h4>变更边界</h4><p>{common.boundary}</p>
      </div>
    </div>}
    {view==="handoffs" && <div className={s.handoffs}>
      {registry.handoffs.map(h=><article key={h.code}>
        <div><span className={s.code}>{h.code}</span><h3>{h.name}</h3><p><GitBranch size={14} aria-hidden="true"/> {h.to}</p></div>
        <div><strong>交接内容</strong><p>{h.fields}</p></div>
        <div><strong>验收条件</strong><p>{h.accept}</p></div>
      </article>)}
    </div>}
    <div className={s.foot}>同一入口涉及多个子循环时只计一次。启停状态取自最近核对的配置，实际执行结果见下方回执。</div>
  </section>;
}
