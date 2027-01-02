import {useState} from "react";
import {ChevronDown, Search} from "lucide-react";
import type {DirectoryData} from "@/lib/work-directory";
import {market} from "@/lib/directory-view";
import {editorialLabels} from "@/lib/editorial-labels";
import {loopLabels as l} from "@/lib/loop-labels";
import {observationStamp} from "@/lib/reporting-clock";
import {planHref} from "./EditorialMarker";
import Link from "./AppLink";
import s from "./KeywordSchedule.module.css";

type Plan=NonNullable<DirectoryData["keywordPlan"]>;
type Row=Plan["rows"][number];
const lanes={regular:l.regular,extra:l.planned_hotspot,refresh:l.refresh};
const stages={proposed:"候选",research:editorialLabels.research,preapproved:l.preapproved,
  scheduled:"已排期",drafting:"制作中",review:l.approval,held:l.held,delivered:"已交付",vacant:"空位"};
const weekday=["周日","周一","周二","周三","周四","周五","周六"];
const dayLabel=(date:string)=>date.slice(5).replace("-",".")+" "+weekday[new Date(date).getUTCDay()];
const state=(row:Row)=>row.keyword.trim()?row.stage:"vacant";
const filled=(rows:Row[])=>rows.filter(row=>state(row)!=="vacant").length;
const initial={date:"",country:"",lane:"",stage:"",search:""};

// Filters belong to the proposed positions only. The directory keeps its own URL and task counts.
export function KeywordSchedule({plan}:{plan:Plan}){
  const [filters,setFilters]=useState(initial);
  const [expanded,setExpanded]=useState(true);
  const {week,rows}=plan;
  const dates=[...new Set(rows.map(row=>row.date))].sort();
  const countries=[...new Set(rows.map(row=>row.country))];
  const term=filters.search.trim().toLowerCase();
  const visible=rows.filter(row=>
    (!filters.date||row.date===filters.date)&&(!filters.country||row.country===filters.country)&&
    (!filters.lane||row.lane===filters.lane)&&(!filters.stage||state(row)===filters.stage)&&
    (!term||[row.keyword,row.topic,row.target,row.origin,...(row.keywordGroup?.secondary.map(item=>item.query)??[])].some(value=>value?.toLowerCase().includes(term))));
  const total=filled(rows);
  const change=(key:keyof typeof initial,value:string)=>setFilters(prev=>({...prev,[key]:value}));
  return <>
    <section className={s.panel} aria-labelledby="keyword-schedule-title">
      <div className={s.heading}>
        <h2 id="keyword-schedule-title">关键词{l.plan}</h2>
        <span><strong>{total}</strong> / {rows.length}</span>
        <span>候选 {rows.filter(row=>state(row)==="proposed").length}</span>
        <span>空位 {rows.length-total}</span>
        <small>{l.snapshot} · <time dateTime={plan.asOf}>{observationStamp(plan.asOf)}</time>（洛杉矶时间）</small>
        <button type="button" aria-expanded={expanded} aria-controls="keyword-positions"
          onClick={()=>setExpanded(value=>!value)}>{expanded?"收起":"展开"}<ChevronDown size={15} aria-hidden="true"/></button>
      </div>
      <p className={s.note}>{editorialLabels.releaseScope}</p>
      <div id="keyword-positions" hidden={!expanded}>
        <div className={s.days} role="group" aria-label="工作日">
          {["",...dates].map(date=>{
            const day=date?rows.filter(row=>row.date===date):rows;
            return <button type="button" key={date} aria-pressed={filters.date===date} onClick={()=>change("date",date)}>
              {date?<time dateTime={date}>{dayLabel(date)}</time>:"整周"}
              <b>{filled(day)} / {day.length}</b>
            </button>;
          })}
        </div>
        <div className={s.filters} role="group" aria-label="关键词筛选">
          <label><Search size={15} aria-hidden="true"/><input type="search" placeholder="搜索关键词或目标页"
            aria-label="搜索关键词或目标页" value={filters.search} onChange={e=>change("search",e.target.value)}/></label>
          <select aria-label="市场" value={filters.country} onChange={e=>change("country",e.target.value)}>
            <option value="">全部市场</option>
            {countries.map(code=><option key={code} value={code}>{market(code)}</option>)}
          </select>
          <select aria-label="工作类型" value={filters.lane} onChange={e=>change("lane",e.target.value)}>
            <option value="">全部类型</option>
            {Object.entries(lanes).map(([key,label])=><option key={key} value={key}>{label} · {rows.filter(row=>row.lane===key).length}</option>)}
          </select>
          <select aria-label="排期状态" value={filters.stage} onChange={e=>change("stage",e.target.value)}>
            <option value="">全部状态</option>
            {Object.entries(stages).map(([key,label])=><option key={key} value={key}>{label} · {rows.filter(row=>state(row)===key).length}</option>)}
          </select>
          <button type="button" onClick={()=>setFilters(initial)}>重置筛选</button>
          <span role="status">筛选结果 · {visible.length} 条记录</span>
        </div>
        {visible.length?<div className={s.results} role="region" tabIndex={0} aria-label="关键词周排期">
          <div className={s.columns} aria-hidden="true">
            <span>关键词</span><span>工作日 · 市场</span><span>工作类型</span><span>目标页面 · 来源</span><span>状态</span>
          </div>
          <ul>{visible.map(row=><li key={[row.date,row.country,row.lane,row.index].join("/")}>
            <div className={s.keyword}><bdi>{state(row)==="vacant"?"空位":row.keyword}</bdi>
              {row.topic&&row.topic!==row.keyword&&<small dir="auto">{row.topic}</small>}
              {row.keywordGroup&&<small dir="auto">{row.keywordGroup.secondary.map(item=>item.query).join(" · ")}</small>}</div>
            <div><time dateTime={row.date}>{dayLabel(row.date)}</time> · {market(row.country)}</div>
            <div>{lanes[row.lane]}{row.lane!=="regular"&&" "+(row.lane==="refresh"?row.index-2:row.index)}</div>
            <div className={s.target}><bdi>{row.target||"—"}</bdi>{row.origin&&<small>{l.origin} · {row.origin}</small>}</div>
            <div className={s.state}><span data-stage={state(row)}>{stages[state(row)]}</span>
              {row.note&&<small dir="auto">{row.note}</small>}</div>
          </li>)}</ul>
        </div>:<p className={s.empty}>没有符合筛选条件的记录。</p>}
      </div>
    </section>
    <nav className={s.actual} aria-label={l.progress} id="plan-progress">
      <h2>{l.progress}</h2>
      <Link prefetch={false} href={planHref(week,{writing:"new",when:"week"})}>可写新稿</Link>
      <Link prefetch={false} href={planHref(week,{writing:"refresh",when:"week"})}>可改写稿件</Link>
      <Link prefetch={false} href={planHref(week,{stage:"preapproved"})+"#plan-progress"}>{l.preapproved}</Link>
      <Link prefetch={false} href={planHref(week,{stage:"check"})+"#plan-progress"}>待复核</Link>
    </nav>
  </>;
}
