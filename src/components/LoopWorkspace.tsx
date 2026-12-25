"use client";

import { observationDay } from "@/lib/reporting-clock";
import { PageLoading } from "./PageLoading";

import { SeoAnchor } from "./SeoAnchor";
import Link from "@/components/AppLink";
import { useSearchParams } from "next/navigation";
import { ArrowUpRight, Languages, Bell, BookmarkCheck, CircleCheck, Clock3, ChevronDown, ChevronLeft, ChevronRight, ExternalLink, ListChecks, RefreshCw, Search, TrendingUp, X } from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import type { SeoLoopAction, SeoLoopDecision, SeoLoopEntry, SeoLoopRanking, SeoLoopResponse } from "@/lib/seo-loop";
import s from "./LoopWorkspace.module.css";

import { views, loopView, type View } from "@/lib/seo-loop-views";

const states = { pending:"待处理", follow:"跟进中", observe:"观察中", done:"已完成" };
const markets: Record<string,string> = { US:"美国",ES:"西班牙",BR:"巴西",JP:"日本",FR:"法国",VN:"越南",ID:"印尼",DE:"德国",RU:"俄罗斯",SG:"新加坡",CN:"中国" };
const number = (v: number | null) => v == null ? "—" : v.toLocaleString("zh-CN");
const path = (url: string) => url.replace("https://flatkey.ai", "");
type Change = (data: Record<string,unknown>) => Promise<boolean>;
function OpenPage({url, title}:{url: string; title?: string}) {
  return <SeoAnchor className={s.link} href={url} target="_blank" rel="noopener noreferrer">{title || path(url)} <ExternalLink size={13} aria-hidden /></SeoAnchor>;
}
function focusStart(node: HTMLElement | null) {
  if(!node) return;
  node.focus({preventScroll:true});
  requestAnimationFrame(()=>{if(document.activeElement===node)node.scrollIntoView({block:"start"})});
}

function Pager({index,count,size,change}:{index:number;count:number;size:number;change:(n:number)=>void}) {
  const pages = Math.ceil(count/size);
  return pages <= 1 ? null : <nav className={s.pager} aria-label="列表分页"><span>{number(count)} 项</span>
    <button className={s.icon} aria-label="上一页" disabled={index<=0} onClick={()=>change(index-1)}><ChevronLeft size={16}/></button>
    <span>{index+1} / {pages}</span><button className={s.icon} aria-label="下一页" disabled={index>=pages-1} onClick={()=>change(index+1)}><ChevronRight size={16}/></button>
  </nav>;
}

const rankId = (r: SeoLoopRanking) => JSON.stringify([r.keyword,r.market,r.url]);

function RankingView({report,initial,pageUrl}:{report?:SeoLoopEntry;initial:string;pageUrl:string}) {
  const [search, setSearch] = useState(initial);
  const defaultBand = pageUrl ? "all" : "ranked";
  const [band, setBand] = useState(initial?"all":defaultBand);
  const [index, setIndex] = useState(0);
  const [selectedId, setSelected] = useState("");
  const trigger = useRef<HTMLButtonElement>(null);
  const detail = useRef<HTMLElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const detailId = useId();
  useEffect(()=>{
    if(selectedId) focusStart(detail.current);
  },[selectedId]);
  const rows = useMemo(()=>{
    const snapshot=report?.rankings ?? [];
    return pageUrl ? snapshot.filter(row=>row.url===pageUrl) : snapshot;
  },[report,pageUrl]);
  const data = useMemo(()=>{
    const q = search.toLowerCase().trim();
    return rows.filter(r=>{
      if (q && !(r.keyword+" "+r.url).toLowerCase().includes(q)) return false;
      if (band === "all") return true;
      if (band === "gsc") return r.source === "GSC";
      if (band === "history") return r.source === "历史待核";
      if (!r.rank) return false;
      if (band === "ranked") return true;
      if (band === "loss") return !!r.prior && r.rank > r.prior;
      const [start,end] = band.split("-").map(Number);
      return r.rank >= start && r.rank <= end;
    });
  },[rows,band,search]);
  if (!report?.rankings) return <div className={s.empty}>尚未收到排名快照。采集完成后将显示实查名次和页面搜索词。</div>;
  const size=15;
  const pg=Math.max(0,Math.min(index,Math.ceil(data.length/size)-1));
  const visible=data.slice(pg*size,pg*size+size);
  const selected=selectedId ? visible.find(r=>rankId(r)===selectedId) : undefined;
  const reset=()=>{setIndex(0);setSelected("")};
  function closeDetail() {
    setSelected("");
    const row=trigger.current;
    row?.focus({preventScroll:true});
    requestAnimationFrame(()=>{if(row && document.activeElement===row)row.scrollIntoView({block:"nearest"})});
  }
  const siblings=selected ? rows.filter(r=>r.url===selected.url && r.rank) : [];
  const ranked=rows.filter(r=>r.rank);
  return <>
    <div className={s.meta}>{report.window} · {number(ranked.length)} 个实查词 · {number(new Set(ranked.map(r=>r.url)).size)} 个排名页</div>
    <div className={s.filters}>
      <label className={s.field}><Search size={16} aria-hidden /><input type="search" aria-label="搜索原词或网址" placeholder="搜索原词或网址" value={search} onChange={e=>{setSearch(e.target.value);reset()}}/></label>
      <select aria-label="排名范围" value={band} onChange={e=>{setBand(e.target.value);reset()}}>
        <option value="ranked">全部实查排名</option><option value="1-3">第 1–3 名</option><option value="4-10">第 4–10 名</option><option value="11-20">第 11–20 名</option>
        <option value="21-50">第 21–50 名</option><option value="51-100">第 51–100 名</option><option value="loss">较上期下降</option><option value="gsc">仅 GSC 观察</option><option value="history">历史排名待核</option><option value="all">全部记录</option>
      </select>
      {(search||band!==defaultBand)&&<button className={s.btn} onClick={()=>{setSearch("");setBand(defaultBand);reset()}}>清除筛选</button>}
      <span className={s.count} role="status">{number(data.length)} 组</span>
    </div>
    {selected && <section className={s.detail} aria-label="同页关键词" id={detailId} ref={detail} tabIndex={-1}
      onKeyDown={event=>{if(event.key==="Escape"){event.preventDefault();closeDetail()}}}>
      <div className={s.top}><strong>{selected.keyword} · {markets[selected.market]??selected.market}</strong><button className={s.icon} aria-label="关闭同页关键词" onClick={closeDetail}><X size={16}/></button></div>
      <OpenPage url={selected.url}/><p>{selected.rank ? "实查第 "+selected.rank+" 名 · "+(observationDay(selected.checkedAt,"时间待核")) : selected.source==="历史待核" ? "本期暂无回执 · 上次实查 "+(observationDay(selected.checkedAt,"时间待核")) : "GSC 发现词 · 暂无同市场同原词同页的实查名次"}{selected.prior ? " · 上期第 "+selected.prior+" 名":""}</p>
      {siblings.length>0 && <div className={s.siblings}>{siblings.slice(0,24).map(r=><span key={JSON.stringify([r.market,r.keyword])}>{markets[r.market]??r.market} · #{r.rank} {r.keyword}</span>)}{siblings.length>24 && <span>共 {siblings.length} 个实查词</span>}</div>}
      <div className={s.row}>{pageUrl===selected.url?<button className={s.link} onClick={()=>{setSearch("");setBand("all");reset();focusStart(panel.current)}}>查看同页全部查询</button>
        :<Link className={s.link} href={"/results?view=rankings&pageUrl="+encodeURIComponent(selected.url)}>查看同页全部查询</Link>}
      <Link className={s.link} href={"/results?view=work&pageUrl="+encodeURIComponent(selected.url)}>关联跟进 <ArrowUpRight size={14}/></Link></div>
    </section>}
    <div className={s.panel} tabIndex={-1} ref={panel} role="region" aria-label="排名记录">
      <div className={s.rankHead}><span>原词与实际页面</span><span>市场</span><span>实查名次</span><span>展示</span><span>点击</span><span>GSC 均位</span></div>
      {!data.length && <div className={s.empty}>当前条件下没有记录。</div>}
      {visible.map(r=><button type="button" className={s.rankRow} key={rankId(r)}
        onClick={event=>{
          if (r===selected) return closeDetail();
          trigger.current=event.currentTarget;
          setSelected(rankId(r));
        }} aria-expanded={r===selected} aria-controls={r===selected?detailId:undefined}>
        <span className={s.cell}><strong>{r.keyword}</strong><small>{path(r.url)}</small></span>
        <span>{markets[r.market]??r.market}</span><span data-caption="名次">{r.rank ? "#"+r.rank : "—"}</span><span data-caption="展示">{number(r.impressions)}</span><span data-caption="点击">{number(r.clicks)}</span><span data-caption="均位">{number(r.position)}</span>
      </button>)}
      <Pager index={pg} count={data.length} size={size} change={n=>{setIndex(n);setSelected("");focusStart(panel.current)}} />
    </div>
    <p className={s.meta}>实查名次来自已保存的 DataForSEO 自然结果。GSC 指标只合并同市场、同词、同网址记录，均位按展示加权。横线表示缺少证据。点击一行查看同页其他词。</p>
  </>;
}

function ActionCard({entry,item,change,busy,taskLink}:{taskLink?:string;entry:SeoLoopEntry;item:SeoLoopAction;change:Change;busy:boolean}) {
  const current=entry.decisions[item.id] ?? {decision:"pending" as const,note:""};
  const [decision,setDecision]=useState<SeoLoopDecision>(current.decision);
  const [note,setNote]=useState(current.note);
  const [open,setOpen]=useState(false);
  const changed=decision!==current.decision || note.trim()!==current.note;
  const detailsId=useId();
  const requiresNote=decision!=="pending"&&!note.trim();
  const stage=item.kind.includes("工具验收") && item.url?.startsWith("https://flatkey.ai/tools/");
  return <article className={s.article}>
    <button className={s.head} type="button" onClick={()=>setOpen(!open)} aria-expanded={open} aria-controls={open?detailsId:undefined}>
      <span className={s.cell}><span className={s.eyebrow}>{item.kind} <span>· {entry.day}</span></span><strong>{item.title}</strong><small>{item.reason}</small></span>
      <span className={s.status} data-status={current.decision}>{states[current.decision]}</span>
      <ChevronDown className={open ? s.turn:undefined} size={17} aria-hidden/>
    </button>
    {open && <div className={s.expand} id={detailsId}>
      <p><b>下一步</b> {item.next}</p>
      <div className={s.row}>{item.url && (stage ? <OpenPage url={item.url.replace("https://flatkey.ai","https://staging-website.flatkey.ai")} title="验收测试页"/> : <OpenPage url={item.url}/>)}
      {stage && item.url && <OpenPage url={item.url.replace("https://flatkey.ai/","https://staging-website.flatkey.ai/es/")} title="西语测试页"/>}
      {taskLink && taskLink!==item.taskId && <Link className={s.link} href={"/work/"+encodeURIComponent(taskLink)}>进入工作任务 <ArrowUpRight size={14}/></Link>}
      {item.taskId && <Link className={s.link} href={"/work/"+encodeURIComponent(item.taskId)}>查看原任务 <ArrowUpRight size={14}/></Link>}
      {item.url && !stage && <Link className={s.link} href={"/results?view=rankings&pageUrl="+encodeURIComponent(item.url)}>同页排名 <ArrowUpRight size={14}/></Link>}</div>
      <form className={s.edit} onSubmit={async e=>{e.preventDefault();await change({action:"decision",id:entry.id,version:entry.version,actionId:item.id,decision,note:note.trim()})}}>
        <select disabled={busy} aria-label="跟进状态" value={decision} onChange={e=>setDecision(e.target.value as SeoLoopDecision)}>{Object.entries(states).map(([k,label])=><option key={k} value={k}>{label}</option>)}</select>
        <textarea disabled={busy} required={decision!=="pending"} aria-label="处理记录" rows={2} maxLength={500} placeholder={decision==="done"?"请记录已核实的结果和证据":"写下负责人、动作及下次复查日期"} value={note} onChange={e=>setNote(e.target.value)}/>
        <button className={s.primary} disabled={busy||!changed||requiresNote}>保存跟进</button>
      </form>
      <small role="status">{requiresNote?"请填写处理记录后保存。":"跟进记录与原任务共享链接。原任务的审批和发布状态单独核验。"}</small>
    </div>}
  </article>;
}
function reportGroup(id:string) {
  if(/^seo-loop-\d{8}(?:-movements(?:-\d+)?)?$/.test(id))return "排名与流量";
  if(id.includes("-locales"))return "多语言交付";
  if(id.includes("-hotspot"))return "热点任务";
  if(id.includes("-models"))return "模型与官网";
  if(id.includes("-weekly"))return "周计划";
  return "其他复查";
}
function FollowUps({data,view,change,busy,initial,pageUrl}:{data:SeoLoopResponse;view:View;change:Change;busy:boolean;initial:string;pageUrl:string}) {
  const panel=useRef<HTMLDivElement>(null);
  const [q,setQ]=useState(initial);
  const [kind,setKind]=useState("");
  const [state,setState]=useState("");
  const [index,setIndex]=useState(0);
  const list=useMemo(()=>{
    const seen=new Set<string>();
    const items=[];
    for(const entry of data.reports) {
      if(view==="locales" && !entry.id.includes("-locales"))continue;
      if(view==="weekly" && !entry.id.includes("-weekly"))continue;
      for(const item of entry.actions) {
        if(view==="hot"&&!item.kind.includes("热点")&&!entry.id.includes("-hotspot"))continue;
        if(pageUrl && item.url!==pageUrl)continue;
        if(seen.has(item.id))continue;
        seen.add(item.id);
        items.push({entry,item});
      }
    }
    return items;
  },[data,view,pageUrl]);
  const query=q.toLowerCase().trim();
  const groups = new Map<string, number>();
  if (view === "work") for (const { entry } of list) {
    const group = reportGroup(entry.id);
    groups.set(group, (groups.get(group) ?? 0) + 1);
  }
  const items=list.filter(({entry,item})=>(!state||(entry.decisions[item.id]?.decision??"pending")===state)&&(!kind||"kind:"+item.kind===kind||"group:"+reportGroup(entry.id)===kind)&&[item.title,item.reason,item.url,item.taskId,item.next].some(v=>v?.toLowerCase().includes(query)));
  const size=12, pg=Math.min(index,Math.max(0,Math.ceil(items.length/size)-1));
  const locales=data.reports.find(e=>e.id.includes("-locales"));
  const weekly=data.reports.find(e=>e.id.includes("-weekly"));
  return <>
    {view==="locales"&&locales&&<details className={s.detail} open><summary>{locales.summary}</summary>
      <dl>{locales.sections.map(({title,body},i)=><div key={i}><dt>{title}</dt><dd>{body}</dd></div>)}</dl>
    </details>}
    {view==="weekly"&&weekly&&<details className={s.detail}><summary>{weekly.window} {weekly.summary}</summary>
      <dl>{weekly.sections.map(({title,body},i)=><div key={i}><dt>{title}</dt><dd>{body}</dd></div>)}</dl>
    </details>}
    <div className={s.filters}>
      <label className={s.field}><Search size={16} aria-hidden/><input type="search" aria-label="跟进搜索" value={q} onChange={e=>{setQ(e.target.value);setIndex(0)}} placeholder="搜索关键词、网址或工作任务"/></label>
      <select aria-label="事项类型" value={kind} onChange={e=>{setKind(e.target.value);setIndex(0)}}><option value="">全部类型</option>
        {groups.size>1&&<optgroup label="按来源">{Array.from(groups,([name,count])=><option key={name} value={"group:"+name}>{name} · {count} 项</option>)}</optgroup>}
        <optgroup label="按事项">{[...new Set(list.map(i=>i.item.kind))].map(k=><option key={k} value={"kind:"+k}>{k}</option>)}</optgroup>
      </select>
      <select aria-label="筛选跟进状态" value={state} onChange={e=>{setState(e.target.value);setIndex(0)}}><option value="">全部状态</option>{Object.entries(states).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select>
      {(q||kind||state)&&<button className={s.btn} onClick={()=>{setQ("");setKind("");setState("");setIndex(0)}}>清除筛选</button>}
      <span className={s.count} role="status">{items.length} 项</span>
    </div>
    <div className={s.panel} tabIndex={-1} ref={panel} role="region" aria-label="跟进事项">
      {items.slice(pg*size,pg*size+size).map(({item,entry})=><ActionCard key={JSON.stringify([entry.id,item.id,entry.decisions[item.id]])} item={item} entry={entry} taskLink={data.taskLinks?.[entry.id]?.[item.id]} change={change} busy={busy}/>)}
      {!items.length&&<div className={s.empty}>当前条件下没有跟进事项。</div>}
      <Pager count={items.length} size={size} index={pg} change={n=>{setIndex(n);focusStart(panel.current)}}/>
    </div>
  </>;
}

function Inbox({data,change,busy}:{data:SeoLoopResponse;change:Change;busy:boolean}) {
  const [unread,setUnread]=useState(false);
  const [open,setOpen]=useState("");
  const reports=data.reports.filter(e=>!unread||!e.read);
  const panel=useRef<HTMLDivElement>(null);
  const [index,setIndex]=useState(0);
  const size=12, pg=Math.min(index,Math.max(0,Math.ceil(reports.length/size)-1));
  function filter(next:boolean) {
    if(unread===next) return;
    setUnread(next);setIndex(0);setOpen("");
  }
  return <>
    <div className={s.filters}><button className={s.btn} aria-pressed={!unread} onClick={()=>filter(false)}>全部结果</button>
      <button className={s.btn} aria-pressed={unread} onClick={()=>filter(true)}>未读 {data.unread}</button>
      <span className={s.count}>近 120 天 · 团队共享阅读状态</span>
    </div>
    <div className={s.panel} tabIndex={-1} ref={panel} role="region" aria-label="结果列表">
      {reports.slice(pg*size,pg*size+size).map(r=><article key={r.id} className={s.article}>
        <div className={s.inboxRow}>
          <button className={s.head} type="button" onClick={()=>setOpen(open===r.id?"":r.id)} aria-expanded={open===r.id} aria-controls={open===r.id?r.id:undefined}>
            <span className={s.cell}><span className={s.eyebrow}>{!r.read&&<b className={s.unread}>未读</b>} {r.day}</span><strong>{r.title}</strong><small>{r.summary}</small></span>
            <ChevronDown className={open===r.id?s.turn:undefined} size={17} aria-hidden/>
          </button>
          <button type="button" className={s.mark} disabled={busy} aria-label={(r.read?"标为未读 ":"标为已读 ")+r.title} onClick={()=>change({action:"read",id:r.id,version:r.version,read:!r.read})}>{r.read?"标为未读":"标为已读"}</button>
        </div>
        {open===r.id&&<div className={s.expand} id={r.id}>
          <small>{r.window} · 版本 {r.version}</small>
          <dl>{r.sections.map(({title,body},i)=><div key={i}><dt>{title}</dt><dd>{body}</dd></div>)}</dl>
          <div className={s.row}>{r.actions.length>0&&<Link className={s.link} href={"/results?view="+(r.id.includes("-locales")?"locales":r.id.includes("-hotspot")?"hot":r.id.includes("-weekly")?"weekly":"work")+"&report="+encodeURIComponent(r.id)}>查看本期 {r.actions.length} 项跟进 <ArrowUpRight size={14}/></Link>}
          {/^seo-loop-\d{8}$/.test(r.id) && <Link className={s.link} href="/results?view=rankings">最新排名明细 <ArrowUpRight size={14}/></Link>}</div>
        </div>}
      </article>)}
      <Pager count={reports.length} size={size} index={pg} change={n=>{setIndex(n);setOpen("");focusStart(panel.current)}}/>
      {!reports.length&&<div className={s.empty}><CircleCheck size={20}/>{unread?"已读完所有新结果":"暂无已保存的运行结果"}</div>}
    </div>
  </>;
}

const rules=[
  ["选词和排期","关键词研究与源页选题只做英语和西语。发布后覆盖各站全部支持的语言。周末和节假日跳过。季度定方向，每周三研究需求，周四复盘后按周五至周四安排。先看现有页面、在途意图与剩余名额，已承诺任务沿原 ID 续办。"],
  ["热点和产品上新","核实一手来源、事件时间和目标市场，按意图区分更新原页、工具、博客及示例。热点不设日周数量上限，仍核重复、研究、授权及真实可用性。"],
  ["多语言交付","沿原任务与源页版本逐项核对译稿、补译、数字与示例、内链、CTA、canonical、hreflang、索引和正式回执。Flatkey 覆盖英、西、中、日、葡、德、法、俄、印尼和越南语。每种译文不另占独立选词名额。"],
  ["官网与模型","原页沿用现有结构，新页复用官网导航、面包屑、Geist、按钮、动效与按用途出现的底部 CTA。图片和视频模型各核 1 个主示例及 6 个独立场景，核实型号、输入、参数、成本、成片和复用。列表隐藏与实际是否可调用分别判断。"],
  ["工具与博客","从真实问题确认输入和可验输出，核主市场前十、实读前五。工具测试正确值、边界、错误、复制及导出。博客核封面、官方来源、可复算价格和同语言双向内链。只链接已正式可用的工具。"],
  ["交付与验收","核对同类正式页和本次确切版本，桌面、手机及 320px 窄屏检查长译文、菜单、媒体、表单、键盘与 CTA。非博客走官网 staging 与原审批，博客按原 CMS 权限。验收后回读 URL、规范页、任务、版本和发布时刻。"],
  ["排名与转化","GSC 查询用于发现，实际排名取同市场原词的自然结果。已排名词持续追踪，缺行保留，7、14、28 天回到原任务比较收录、排名、点击、注册、首次调用和付费或有效询价。"],
  ["外链与费用","首批仅英语和西语核心词及前十词。先分析同市场前十页面的真实引用，按位置去重。Token 核心词与前十优先，GPU 只做建联准备。月参考 1,000 美元，上限 1,500 美元。对外联系、付费和额外查询按授权执行。"],
  ["经验复盘","每月保留问题、适用范围、变更版本、责任任务和前后结果。规则修改需保留原版本，涉及预算、正式页面和权限时走审批。"]
];
function Rules(){
  return <div className={s.panel}>{rules.map(([name,text],i)=><details key={name} className={s.rule} open={i===0}><summary>{name}</summary><p>{text}</p></details>)}</div>;
}
export function LoopWorkspace(){
  const params=useSearchParams(),view=loopView(params.get("view"));
  const initial=params.get("q")||"";
  const report=["inbox","rankings","rules"].includes(view) ? undefined : params.get("report") || undefined;
  const archive="/api/seo/loop?archive=1"+(report ? "&reportId="+encodeURIComponent(report) : "");
  const full=view==="rankings";
  const rulesOnly=view==="rules";
  const pageUrl=full||view==="work" ? params.get("pageUrl")||"" : "";
  const filterKey=JSON.stringify([view,initial,report,pageUrl]);
  const [payload,setPayload]=useState<{full:boolean;report?:string;data:SeoLoopResponse}|null>(null);
  const [error,setError]=useState("");
  const [loading,setLoading]=useState(false);
  const [saving,setSaving]=useState(false);
  const [success,setSuccess]=useState("");
  const seq=useRef(0);
  const [revision,setRevision]=useState(0);
  const data=payload?.full===full && payload.report===report ? payload.data : null;
  useEffect(()=>{
    const refresh=()=>{ if(!saving&&!loading)setRevision(value=>value+1) };
    window.addEventListener("seo-loop-refresh",refresh);
    return ()=>window.removeEventListener("seo-loop-refresh",refresh);
  },[saving,loading]);
  useEffect(()=>{
    if (rulesOnly) return;
    const id=++seq.current;
    const c=new AbortController();
    const timer=window.setTimeout(()=>{
      c.abort();
      if(id===seq.current){setError("读取超时，请重试。");setLoading(false)}
    },60_000);
    async function fetchData(){
      setLoading(true);setError("");setSuccess("");
      try{
        const r=await fetch(full?"/api/seo/loop?rankings=1":archive,{cache:"no-store",signal:c.signal});
        if(!r.ok)throw Error("读取失败，请确认登录和服务状态。");
        const v=await r.json().catch(()=>null);
        if(!Array.isArray(v?.reports))throw Error("回执格式不完整，请重试。");
        if(seq.current===id&&!c.signal.aborted){setPayload({full,report,data:v});window.dispatchEvent(new CustomEvent("seo-loop-unread",{detail:v.unread}))}
      }catch(e){if(!c.signal.aborted)setError(e instanceof TypeError?"连接失败，请检查网络后重试。":(e as Error).message)}
      finally{window.clearTimeout(timer);if(id===seq.current)setLoading(false)}
    }
    void fetchData();
    return ()=>{window.clearTimeout(timer);c.abort()};
  },[revision,full,rulesOnly,report,archive]);
  const change:Change=async body=>{
    if(saving||loading)return false;
    if(report && body.id!==report){setError("原报告已切换，请刷新后核对。");return false}
    const id=++seq.current;
    setSaving(true);setError("");setSuccess("");
    try{
      const r=await fetch(archive,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});
      const v=await r.json().catch(()=>null);
      if(!r.ok)throw Error(r.status===409?"这条结果已更新，请刷新后核对。":v?.message||"未能保存该操作。");
      if(!Array.isArray(v?.reports))throw Error("未收到完整回执，请刷新核对后再操作。");
      if(seq.current===id){
        const updated=(v.reports as SeoLoopEntry[]).find(entry=>entry.id===body.id);
        const receipt=updated?.decisions[String(body.actionId)];
        if(body.action==="decision" && (!receipt || receipt.decision!==body.decision || receipt.note!==body.note))
          throw Error("未收到对应的跟进记录，请刷新核对。");
        setPayload({full:false,report,data:v});setSuccess(body.action==="read"?"阅读状态已更新":"跟进已保存");
        window.dispatchEvent(new CustomEvent("seo-loop-unread",{detail:v.unread}));
      }
      return true;
    }catch(e){
      if(seq.current===id)setError(e instanceof TypeError?"未确认保存结果，请刷新核对后再操作。":(e as Error).message);
      return false;
    }
    finally{setSaving(false)}
  };
  const icons={inbox:Bell,work:ListChecks,hot:TrendingUp,locales:Languages,rankings:BookmarkCheck,weekly:Clock3,rules:CircleCheck};
  return <div className={s.wrap} id="growth-top">
    <div className={s.top}><h1>{views[view]}</h1><div className={s.row}><Link href="/work" className={s.link}>工作任务 <ArrowUpRight size={15}/></Link>
      {!rulesOnly&&<button className={s.icon} type="button" disabled={loading||saving} aria-label="刷新结果" title="刷新结果" aria-busy={loading} onClick={()=>setRevision(v=>v+1)}><RefreshCw size={16} className={loading?"feedback-spinner":undefined}/></button>}</div></div>
    <nav className={s.tabs} aria-label="结果与跟进">{Object.entries(views).map(([id,title])=>{
      const Icon=icons[id as View]; return <Link key={id} prefetch={false} href={"/results?view="+id} aria-current={id===view?"page":undefined}><Icon size={15} aria-hidden/>{title}</Link>;
    })}</nav>
    {!rulesOnly&&error&&<div role="alert" className={s.warn}>{error} <button className={s.link} disabled={loading||saving} onClick={()=>setRevision(v=>v+1)}>重新读取</button></div>}
    {!rulesOnly&&success&&<p className={s.success} role="status">{success}</p>}
    {pageUrl&&<div className={s.scope}><span>仅此页面 · {path(pageUrl)}</span><Link className={s.link} href={"/results?view="+view}>查看全部</Link></div>}
    {view==="rules"?<Rules/>:data?(view==="rankings"?<RankingView key={filterKey} initial={initial} pageUrl={pageUrl} report={data.reports.find(r=>r.rankings)}/>:view==="inbox"?<Inbox data={data} busy={loading||saving} change={change}/>:<>
      {report&&<div className={s.scope}><span>{data.reports.find(r=>r.id===report)?.title||"未找到这份原报告"}</span><Link className={s.link} href={"/results?view="+view}>查看全部</Link></div>}
      <FollowUps key={filterKey} pageUrl={pageUrl} data={report?{...data,reports:data.reports.filter(r=>r.id===report)}:data} view={view} busy={loading||saving} change={change} initial={initial}/>
    </>):!error?<PageLoading label="正在读取已核实的结果…" />:null}
  </div>;
}
