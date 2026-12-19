"use client";
import {useCallback, useEffect, useId, useRef, useState} from "react";
import {ArrowLeft, ArrowUpRight, BookOpen, ChevronDown, ChevronLeft, ChevronRight, CircleHelp, Filter, Search, Sparkles, TrendingUp, X} from "lucide-react";
import type {LibraryPage} from "@/lib/keyword-library-view";
import type {Dimension, Measure, Series} from "@/lib/keyword-library";
import {period, shift} from "@/lib/weekly-board";
import {PageHeader} from "./PageHeader";
import {HeatMark} from "./HeatMark";
import {SeoAnchor} from "./SeoAnchor";
import Link from "./AppLink";
import s from "./KeywordLibrary.module.css";

type Result=LibraryPage;
type Raw=Result["rows"][number];
type Group=Result["groups"][number];
type Detail=NonNullable<Result["detail"]>;
type Change=(delta:Record<string,string>,replace?:boolean)=>void;
const keys:Dimension[]=["country","category","topic","intent"];
const titles={terms:"原词",country:"国家",category:"分类",topic:"话题",intent:"意图"};
const fmt=(n:number|null|undefined)=>n==null?"—":n.toLocaleString("zh-CN");
const pos=(n?:number|null)=>n==null?"—":n.toFixed(2);
const ctr=(m:Measure|null)=>m?(m.clicks/m.impressions*100).toFixed(2)+"%":"—";
const date=(d:string)=>d.slice(5).replace("-",".");
const shortDate=(from:string, to:string)=>date(from)+" – "+date(to);
const percent=(a:number,b:number)=>a?(b>a?"+":"")+Math.round((b-a)*100/a)+"%":"—";
const scopeTitle=(v:string)=>v==="all"?"全部市场":v==="history"?"其他市场与待核":"美国、西班牙、巴西";
const queryKeys=["scope","q","exact","page","lang","filter","sort","group","entry",...keys];
const reset=Object.fromEntries(queryKeys.map(k=>[k,""]));

function Modal({label,close,children,wide=false}:{label:string;close:()=>void;children:React.ReactNode;wide?:boolean}) {
  const ref=useRef<HTMLDialogElement>(null);
  useEffect(()=>{
    const el=ref.current;
    if(!el)return;
    el.showModal();
    return ()=>el.close();
  },[]);
  return <dialog ref={ref} className={s.drawer} aria-label={label} data-wide={wide}
    onCancel={e=>{e.preventDefault();close()}} onClick={e=>{if(e.target===ref.current)close()}}>
    <div><header><b>{label}</b><button className={s.icon} onClick={close} aria-label="关闭"><X size={20}/></button></header>{children}</div>
  </dialog>;
}
function MiniTrend({weeks,metric}:{weeks:Series;metric:"impressions"|"clicks"}){
  const id=useId(),numbers=weeks.map(w=>w?.[metric]);
  const max=Math.max(1,...numbers.map(n=>n??0));
  const points=numbers.map((n,i)=>n==null?null:{x:4+i*37,y:38-(n/max)*32});
  return <svg className={s.spark} viewBox="0 0 119 44" role="img" aria-label={"四周"+(metric==="clicks"?"点击":"展示")+" "+numbers.map(fmt).join("、")}>
    <defs><linearGradient id={id} x1="0" x2="0" y1="0" y2="1"><stop stopColor="currentColor" stopOpacity=".24"/><stop offset="1" stopColor="currentColor" stopOpacity="0"/></linearGradient></defs>
    {points.map((p,i)=>{
      const a=points[i-1];
      if(!p||!a)return null;
      const path="M"+a.x+" "+a.y+" L"+p.x+" "+p.y;
      return <g key={i}><path d={path+" V43 H"+a.x+" Z"} fill={"url(#"+id+")"}/><path d={path} fill="none" stroke="currentColor" strokeWidth="2.25" strokeLinecap="round"/></g>;
    })}
    {points.map((p,i)=>p&&<circle key={i} cx={p.x} cy={p.y} r={i===3?4:2.6} stroke="#fff" strokeWidth="1.5" fill="currentColor"/>)}
  </svg>;
}
function HotStrip({data,change,only}:{data:Result;change:Change;only:boolean}){
  if(!data.hot.length)return null;
  return <section className={s.heat} data-single={data.hot.length===1} aria-label="热门原词">
    <button className={s.heatTitle} aria-pressed={only} onClick={()=>change({filter:only?"":"heat",group:""})}>
      <span><HeatMark size={24}/></span><span><b>热门原词</b><small>近两周对比</small>
      <em>{only?"查看全部":"只看热门 "+data.hotCount}<ChevronRight size={13}/></em></span>
    </button>
    {data.hot.map(r=>{
      const steady=r.signals.steady&&!r.signals.growth&&!r.signals.hot;
      const m=r.signals.growth||steady?"clicks":"impressions";
      const a=r.weeks[2]![m],b=r.weeks[3]![m];
      return <button className={s.hotCard} data-kind={steady?"steady":m} key={r.id} onClick={()=>change({entry:r.id})}>
        <span className={s.hotName}><b dir="auto">{r.text}</b><small>{r.name} · {r.language||"语种待核"} · {r.intent}</small></span>
        <MiniTrend weeks={r.weeks} metric={m}/>
        <span className={s.rate}><span>{steady?"持续贡献":m==="clicks"?"点击":"展示"} <b>{steady?fmt(r.stats?.clicks):percent(a,b)}</b></span>
          <small>{steady?"28 天点击 · 周周有贡献":fmt(a)+" → "+fmt(b)+(m==="impressions"?" · 点击 "+fmt(r.weeks[3]?.clicks):"")}</small></span>
        <ChevronRight size={15}/>
      </button>;
    })}
  </section>;
}
function Directory({data,p,change,done}:{data:Result;p:URLSearchParams;change:Change;done?:()=>void}) {
  function clear(level:number){
    return Object.fromEntries(keys.slice(level).map(k=>[k,""]));
  }
  function choose(depth:number,value:string,hot=false){
    const field=keys[depth], active=p.get(field)===value;
    const collapse=active&&!hot&&!keys.slice(depth+1).some(k=>p.get(k));
    const country=depth===1&&!p.get("country")?{country:"US"}:{country:p.get("country")||""};
    change({...country,...clear(depth),[field]:collapse?"":value,filter:hot?"heat":"",group:""});
    if(hot||depth===3)done?.();
  }
  function list(i:number):React.ReactNode{
    const group=data.tree[i];
    if(!group)return null;
    return <ul>{group.rows.map(g=>{
      const selected=p.get(group.field)===g.key;
      const expanded=selected||i===0&&g.key==="US"&&!p.has("country");
      return <li key={g.key}>
        <div className={s.branch} data-active={selected} style={{paddingLeft:i*10+5}}>
          <button onClick={()=>choose(i,g.key)} aria-pressed={selected} title={g.label}>
            {i<3?(expanded?<ChevronDown size={14}/>:<ChevronRight size={14}/>):<i/>}<span>{g.label}</span>
          </button>
          {!!g.hot&&<button className={s.treeHeat} onClick={()=>choose(i,g.key,true)} title={g.hot+" 个热门原词"} aria-label={g.label+"的热门原词 "+g.hot}>
            <HeatMark size={14}/>{g.hot}</button>}
          <small>{fmt(g.total)}</small>
        </div>
        {expanded&&list(i+1)}
      </li>;
    })}</ul>;
  }
  return <div className={s.tree}>
    <div className={s.treeHead}><b>国家和话题</b><button onClick={()=>{change(reset);done?.()}}>重置</button></div>
    <select aria-label="市场范围" value={p.get("scope")||"priority"} onChange={e=>change({...clear(0),scope:e.target.value,filter:"",lang:"",q:"",exact:""})}>
      <option value="priority">美国、西班牙、巴西</option><option value="all">全部市场</option><option value="history">其他市场与待核</option>
    </select>
    <button className={s.rootButton} aria-pressed={!keys.some(k=>p.has(k))} onClick={()=>change({...clear(0),filter:"",group:""})}>
      <span>全部原词</span><small>{fmt(data.tree[0]?.rows.reduce((n,r)=>n+r.total,0))}</small></button>
    <div className={s.dirList}>{list(0)}</div>
    {done&&<button className={s.apply} onClick={done}>查看 {fmt(data.matched)} 条原词</button>}
  </div>;
}
function Badge({r}:{r:Raw}){
  if(r.signals.growth)return <span className={s.green}><TrendingUp size={13}/>点击增长</span>;
  if(r.signals.hot)return <span className={s.orange}><HeatMark size={14}/>展示升温</span>;
  if(r.signals.steady)return <span className={s.gold}><Sparkles size={13}/>持续贡献</span>;
  if(r.signals.opportunity)return <span className={s.violet}>零点击机会</span>;
  return null;
}
function Movement({row}:{row:Raw}){
  const a=row.weeks[2],b=row.weeks[3];
  if(!a||!b)return <>—</>;
  const diff=a.position-b.position;
  return <><span className={Math.abs(diff)<0.005?undefined:diff>0?s.up:s.down}>
    {Math.abs(diff)<0.005?"持平":(diff>0?"↑ ":"↓ ")+pos(Math.abs(diff))}</span><small>{pos(a.position)} → {pos(b.position)}</small></>;
}
function RawTable({rows,open}:{rows:Raw[];open:(id:string)=>void}){
  return <table className={s.list}>
    <thead><tr>{["原词","话题与表现","展示","点击","CTR","平均位置","位置周变化","页面关联"].map(v=><th scope="col" key={v}>{v}</th>)}</tr></thead>
    <tbody>{rows.map(r=>{
      const active=r.signals.growth||r.signals.hot||r.signals.steady;
      return <tr key={r.id} onClick={()=>open(r.id)} data-active={active}>
        <td><button dir="auto" onClick={e=>{e.stopPropagation();open(r.id)}}>{r.text}</button>
          <small>{r.language||(r.conflict?"语种冲突":"语种待核")} · {r.name} · {r.intent}</small></td>
        <td><span className={s.topicName} title={r.topic}>{r.topic}</span><Badge r={r}/></td>
        <td data-name="展示">{fmt(r.stats?.impressions)}</td><td data-name="点击">{fmt(r.stats?.clicks)}</td>
        <td data-name="CTR">{ctr(r.stats)}</td><td data-name="平均位置">{pos(r.stats?.position)}</td>
        <td data-name="位置周变化"><Movement row={r}/></td>
        <td><span>{r.shown?"命中 "+r.shown+" 页":"未见落点"}</span><small className={r.mismatch?s.down:undefined}>{r.mismatch?"核对目标页":r.bound?"关联 "+r.bound+" 页":"未绑定"} <ChevronRight size={12}/></small></td>
      </tr>;
    })}</tbody>
  </table>;
}
function GroupTable({rows,view,open}:{rows:Group[];view:Result["view"];open:(g:Group)=>void}){
  return <table className={[s.list,s.groups].join(" ")}>
    <thead><tr>{[titles[view],"原词 / 热门","展示","点击","CTR","平均位置","可比原词","展示周变化"].map(v=><th scope="col" key={v}>{v}</th>)}</tr></thead>
    <tbody>{rows.map(g=><tr key={g.key} onClick={()=>open(g)} data-active={g.signals.hot||g.signals.growth}>
      <td><button onClick={e=>{e.stopPropagation();open(g)}}>{g.label}</button><small>语种待核 {fmt(g.unknown)} · 有数据 {fmt(g.measured)}</small></td>
      <td><span>{fmt(g.total)} 条</span>{g.hot>0&&<span className={s.orange}><HeatMark size={14}/>{fmt(g.hot)} 词</span>}</td>
      <td data-name="展示">{fmt(g.stats?.impressions)}</td><td data-name="点击">{fmt(g.stats?.clicks)}</td>
      <td data-name="CTR">{ctr(g.stats)}</td><td data-name="平均位置">{pos(g.stats?.position)}</td>
      <td data-name="可比原词">{fmt(g.compared)} / {fmt(g.total)}<small>{Math.round(100*g.compared/g.total)}%</small></td>
      <td>{g.comparable&&g.before&&g.after?<><span>{percent(g.before.impressions,g.after.impressions)}</span>
        <small>{fmt(g.before.impressions)} → {fmt(g.after.impressions)}</small></>:<span>样本不足</span>}
        {g.signals.hot&&<span className={s.orange}><HeatMark size={12}/>展示升温</span>}
        {g.signals.growth&&<span className={s.green}>点击增长</span>}</td>
    </tr>)}</tbody>
  </table>;
}
function Metrics({stats}:{stats:Measure|null}){
  return <>{stats?<small>展示 {fmt(stats.impressions)} · 点击 {fmt(stats.clicks)} · CTR {ctr(stats)} · 平均位置 {pos(stats.position)}</small>:<small>没有可见统计行</small>}</>;
}
function PageLink({item}:{item:{url:string;hidden?:boolean}}){
  return <><SeoAnchor target="_blank" rel="noreferrer" href={item.url}>{item.url} <ArrowUpRight size={13}/></SeoAnchor>{item.hidden&&<small>参数或段落内容已隐藏</small>}</>;
}
function More({r,data,week,change}:{r:Detail;data:Result;week:string;change:Change}){
  const archive=!["US","ES","BR"].includes(r.country);
  const linked=new Set(r.bindings.map(b=>b.taskId));
  return <div className={s.more}>
    <h2 dir="auto">{r.text}</h2>
    <div className={s.byline}>{r.name} · {r.country} · {r.language||"语种待核"} <Badge r={r}/></div>
    <div className={s.info}>{r.category} › {r.topic} › {r.intent}</div>
    <p>{r.savedCategory?"原单分类":"分类建议"} · {r.savedTopic?"已有 TopicMap 话题":"话题待核"} · 意图建议</p>
    {r.topics.length>1&&<p>关联话题 {r.topics.map(t=>t.name).join("、")}</p>}
    {r.languages.length>0&&<p>原词语种 {r.languages.join("、")} · 依据为{r.languagesFrom.join("、")}。</p>}
    {r.conflict&&<p className={s.warning}>语种记录有冲突，核实原词后再排期。</p>}
    {!!r.configured.length&&<p>目标页语言记录 {r.configured.join("、")}</p>}
    {archive&&<p className={s.warning}>仅供历史观察，暂不安排该市场的博客制作。</p>}
    <button className={s.textLink} onClick={()=>change({...reset,scope:"all",q:r.text,exact:"1"})}>跨市场搜索同一原词 <ChevronRight size={13}/></button>
    <h3>GSC 站点表现</h3>
    {data.start&&data.end&&<p>{data.start} 至 {data.end} · 洛杉矶时间</p>}
    <Metrics stats={r.stats}/>
    {data.start&&<table className={s.weeks}><thead><tr>{["周区间","展示","点击","CTR","平均位置"].map(k=><th key={k}>{k}</th>)}</tr></thead>
      <tbody>{r.weeks.map((w,i)=><tr key={i}><td>{shortDate(shift(data.start!,7*i),shift(data.start!,7*i+6))}</td>
        <td>{fmt(w?.impressions)}</td><td>{fmt(w?.clicks)}</td><td>{ctr(w)}</td><td>{pos(w?.position)}</td></tr>)}</tbody>
    </table>}
    <p>{r.stats?"28 天中有 "+r.stats.days+" 天返回该原词。":""}缺行显示为 —，无法据此判断展示为零。</p>
    <h3>计划与交付</h3>
    {!r.boundPages.length&&<p>尚未绑定目标页。</p>}
    {r.boundPages.map((u,i)=><div key={i}><small>目标页</small><PageLink item={u}/></div>)}
    {!!r.related.length&&<details className={s.binding}><summary>词库中另有 {r.related.length} 个相关网址</summary>
      {r.related.map((u,i)=><div key={i}><PageLink item={u}/></div>)}</details>}
    {r.bindings.map((b,i)=><section key={i} className={s.binding}>
      <b>{b.previous?"历史版本 · ":""}{b.state}</b> · {b.language||"页面语种待核"} {b.date&&" · "+b.date.slice(0,10)}
      {b.need&&<p dir="auto">{b.need}</p>}
      {b.taskId&&(!b.taskLink?<p>{b.taskId}</p>:
        <Link href={"/work/"+encodeURIComponent(b.taskId)+"?planWeek="+week}>{b.taskId} <ArrowUpRight size={13}/></Link>)}
      {b.url&&<div><PageLink item={{url:b.url}}/></div>}
      {b.version&&<small>版本 {b.version}</small>}
    </section>)}
    {r.taskIds.filter(id=>!linked.has(id)).map(id=><p key={id}>{id}</p>)}
    <h3>Google 实际命中 · {r.pages.length} 页</h3>
    {r.mismatch&&<p className={s.warning}>命中页与目标页没有重合，先核对搜索意图。</p>}
    {!r.pages.length&&<p>本期未返回该原词的页面记录。</p>}
    {r.pages.map((u,i)=><section key={i} className={s.binding}>
      {u.target&&<small>已关联</small>}<PageLink item={u}/>
      {u.stats?<Metrics stats={u.stats}/>:<small>只返回了段落链接</small>}
      {!!u.fragments.length&&<details><summary>{u.fragments.length} 条段落链接 · 归为一页</summary>
        {u.fragments.map((f,j)=><div key={j}><PageLink item={f}/><Metrics stats={f.stats}/></div>)}</details>}
    </section>)}
    <p>页面数据只用于核对落点，不能与站点数据相加。锚点保留在明细里。</p>
    <h3>独立自然排名</h3>
    {!r.ranks.length&&<p>尚无同词同市场的可核排名记录。</p>}
    {r.ranks.map((v,i)=><div key={i}><b>第 {fmt(v.rank)} 位</b> · {v.checkedAt.slice(0,10)} {v.url&&<PageLink item={v}/>}</div>)}
    <p>这里保留独立采集时的名次，GSC 平均位置单列。</p>
  </div>;
}
function Rules({data}:{data:Result}){
  return <div className={s.more}>
    <h2>怎样判断热门</h2>
    <p>火焰旁的数字是组内符合任一热门条件的原词数。同一词在同一市场只计一次。</p>
    <h3>展示升温</h3><p>上周至少 20 次展示，本周至少 50 次。净增至少 30 次，且增幅至少 50%。</p>
    <h3>点击增长</h3><p>上周至少 5 次点击，本周多出至少 5 次且增长至少 30%。平均位置下滑不超过 1 位。</p>
    <h3>持续贡献</h3><p>近 28 天至少 20 次点击，每周都至少 2 次。</p>
    <h3>零点击机会</h3><p>28 天内至少 10 次展示，平均位置在第 5 到 30 位，点击为 0。先核对实际页面和用户需要，不凭这一个信号删除页面。</p>
    <h3>国家、分类、话题和意图</h3><p>分组的周变化只比较两周都有可见记录的原词。可比原词占比达到 80% 才标记组别增长。词库按国家和原词精确匹配。业务分类、话题优先读原记录，缺项显示分类建议。目标页优先取同词同国的任务和交付记录，缺失时参考词库关联网址。意图按原词初筛，需结合搜索结果核对。</p>
    <h3>数据范围</h3><p>GSC 网页搜索按洛杉矶定稿日统计，每天在北京时间 11 点的巡检中补齐缺日。站点数据按展示加权计算平均位置。页面记录只用于核对落点。</p>
    <p>报告只含 Google 返回的可见行，隐私过滤和缺行会影响覆盖。目标国家和页面语言不能证明原词语种。不同语言的历史记录会保留。</p>
    <p>外部上新事件另看「热点与选题」。信号只供选题和复盘，不触发发布或付费查询。</p>
    <div className={s.binding}>可见原词与市场组合 {fmt(data.universe)}
      <small>目标词库读取时间 {data.catalogAt||"待核"}</small>
      <small>最近一次明细读取 {data.observed||"待核"}</small>
      {!!data.missing.length&&<small>缺失日期 {data.missing.join("、")}</small>}
    </div>
  </div>;
}
function Body({initial,week}:{initial:string;week:string}){
  const [params,setParams]=useState(initial),[text,setText]=useState(()=>new URLSearchParams(initial).get("q")||"");
  const [result,setResult]=useState<{key:string;data:Result}|null>(null);
  const [failed,setFailed]=useState(""),[reload,refresh]=useState(0);
  const [dialog,setDialog]=useState<"directory"|"rules"|null>(null);
  const p=new URLSearchParams(params), key="/api/seo/keyword-library?"+params;
  const change=useCallback<Change>((delta,replace=false)=>{
    const url=new URL(location.href);
    const next=new URLSearchParams(url.search);
    if(!("page" in delta)&&!("entry" in delta))next.delete("page");
    if(!("entry" in delta))next.delete("entry");
    for(const [name,value] of Object.entries(delta)){
      if(!value||value==="all"&&name==="filter"||value==="1"&&name==="page")next.delete(name);
      else next.set(name,value);
    }
    next.set("view","library");next.set("planWeek",week);
    if("q" in delta)setText(delta.q);
    url.search=next.toString();
    if(location.href!==url.href)history[replace?"replaceState":"pushState"](null,"",url);
    setParams(queryString(next));
  },[week]);
  useEffect(()=>{
    const back=()=>{
      const next=new URLSearchParams(location.search);
      if(next.get("view")!=="library")return;
      setDialog(null);setParams(queryString(next));setText(next.get("q")||"");
    };
    addEventListener("popstate",back);return ()=>removeEventListener("popstate",back);
  },[]);
  const q=p.get("q")||"";
  useEffect(()=>{
    if(text===q)return;
    const timer=setTimeout(()=>change({q:text,exact:""},true),260);
    return ()=>clearTimeout(timer);
  },[text,q,change]);
  useEffect(()=>{
    const controller=new AbortController();
    fetch(key,{cache:"no-store",credentials:"same-origin",signal:controller.signal}).then(async res=>{
      if(!res.ok)throw Error();
      const data=await res.json() as Result;
      if(!controller.signal.aborted){setResult({key,data});setFailed("");}
    }).catch(()=>{if(!controller.signal.aborted)setFailed(key);});
    return ()=>controller.abort();
  },[key,reload]);
  const data=result?.data;
  const waiting=result?.key!==key;
  const filter=p.get("filter")||"all";
  const labels={heat:"热门原词",hot:"展示升温",growth:"点击增长",steady:"持续贡献",opportunity:"零点击机会",multi:"命中多页",mismatch:"核对目标页",
    missing:"未见统计行",pending:"语种待核",open:"意图待核",linked:"已绑定页面",recorded:"已入库",discovered:"搜索新发现"};
  const plan=period(week);
  const close=()=>setDialog(null);
  const open=(entry:string)=>change({entry});
  const path=keys.filter(k=>p.has(k));
  const drill=(g:Group)=>change({[data!.view]:g.key,group:""});
  const toggle=(v:string)=>change({filter:filter===v?"":v,group:""});
  function rowLabel(field:Dimension){
    const val=p.get(field);
    return data?.tree.find(t=>t.field===field)?.rows.find(v=>v.key===val)?.label||val;
  }
  return <main className={s.shell}>
    <PageHeader active="opportunities" planWeek={week}/>
    <div className={s.canvas}>
      <header className={s.heading}>
        <div><h1>总词库 {data?.local&&<small>本地快照</small>}</h1>
          <div className={s.sub}>{data?.end&&data.start?"GSC 网页搜索 · "+data.start+" 至 "+data.end+" · 洛杉矶定稿":"GSC 网页搜索 · 最近 28 个定稿日"}</div>
        </div>
        <div className={s.actions}><Link href={"/opportunities?planWeek="+week}><ArrowLeft size={15}/>周计划 {week==="past"?"过往周":shortDate(week,plan.end)}</Link>
          <Link href={"/opportunities?tab=hotspots&planWeek="+week}><BookOpen size={15}/>热点与选题</Link>
          <button onClick={()=>setDialog("rules")} disabled={!data}><CircleHelp size={15}/>数据口径</button></div>
      </header>
      {failed===key?<div className={s.warning} role="alert">词库读取失败，请检查登录状态。<button onClick={()=>{setFailed("");refresh(v=>v+1)}}>重试</button></div>:
        !data?<div className={s.loader} role="status">正在读取原词和最近四周的表现…</div>:<>
          {(data.warnings.length>0||data.missing.length>0)&&<p className={s.warning} role="status">
            {data.warnings.join(" · ")}{data.missing.length>0?" 近 28 天缺 "+data.missing.length+" 天，暂不汇总全期。":""}</p>}
          <HotStrip data={data} change={change} only={filter==="heat"}/>
          <div className={s.layout}>
            <aside className={s.side} aria-label="词库目录"><Directory data={data} p={p} change={change}/></aside>
            <section className={s.panel} aria-busy={waiting}>
              <div className={s.toolbar}>
                <div className={s.crumbs}><button className={s.mobile} onClick={()=>setDialog("directory")}><Filter size={15}/>目录</button>
                  {!path.length?<b>{scopeTitle(p.get("scope")||"")}</b>:path.map((k)=><button key={k} onClick={()=>change({[k]:""})}>{rowLabel(k)}<X size={12}/></button>)}
                </div>
                <div className={s.tabs} aria-label="按维度查看">{(["terms",...keys] as const).map(k=>
                  <button key={k} aria-pressed={data.view===k} onClick={()=>change({group:k==="terms"?"":k})}>{titles[k]}</button>)}
                </div>
              </div>
              <dl className={s.metrics}>
                {[["市场原词",fmt(data.matched)],["28 天展示",fmt(data.totals?.impressions)],["28 天点击",fmt(data.totals?.clicks)],["平均位置",pos(data.totals?.position)]].map(([a,b])=>
                  <div key={a}><dt>{a}</dt><dd>{b}</dd></div>)}
              </dl>
              <div className={s.filters}>
                <label><Search size={16}/><input aria-label="搜索词库" value={text} onChange={e=>setText(e.target.value)} type="search" maxLength={500} placeholder="搜索原词、话题、网址或任务"/></label>
                <select value={filter} aria-label="原词状态" onChange={e=>change({filter:e.target.value})}>
                  <option value="all">全部状态</option>{Object.entries(labels).map(([k,v])=>
                    <option key={k} value={k}>{v} {fmt(data.counts[k as keyof typeof labels])}</option>)}
                </select>
                <select value={p.get("lang")||""} aria-label="原词语种" onChange={e=>change({lang:e.target.value})}>
                  <option value="">全部语种</option>{data.languages.map(([v,count])=><option key={v} value={v}>{v==="?"?"语种待核":v} {fmt(count)}</option>)}
                  {p.get("lang")&&!data.languages.some(([v])=>v===p.get("lang"))&&<option value={p.get("lang")!}>{p.get("lang")} 0</option>}
                </select>
                <select value={p.get("sort")||"impressions"} aria-label="排序" onChange={e=>change({sort:e.target.value})}>
                  <option value="impressions">按展示量</option><option value="clicks">按点击量</option><option value="position">按平均位置</option>
                  <option value="growth">按展示增量</option><option value="heat">热门优先</option><option value="ctr">按 CTR</option>
                </select>
              </div>
              <div className={s.quick}>
                {q&&<button aria-pressed={p.get("exact")==="1"} onClick={()=>change({exact:p.get("exact")==="1"?"":"1"})}>原词精确匹配</button>}
                {(["recorded","discovered","opportunity","mismatch"] as const).map(k=>
                  <button key={k} aria-pressed={filter===k} onClick={()=>toggle(k)}>{labels[k]} {fmt(data.counts[k])}</button>)}
                {!!params&&<button className={s.textLink} onClick={()=>change(reset)}>清空筛选</button>}
              </div>
              <div className={s.coverage} aria-live="polite">
                {data.end&&<span>{shortDate(shift(data.end,-6),data.end)} 对比 {shortDate(shift(data.end,-13),shift(data.end,-7))}</span>}
                <span>有统计行 {fmt(data.measured)} · 两周可比 {fmt(data.comparable)} / {fmt(data.matched)}</span>
                {waiting&&<span>更新中…</span>}
              </div>
              {data.total===0?<div className={s.loader}>没有符合条件的原词。<button className={s.textLink} onClick={()=>change(reset)}>重置筛选</button></div>:
                data.view==="terms"?<RawTable rows={data.rows} open={open}/>:<GroupTable rows={data.groups} view={data.view} open={drill}/>}
              <div className={s.footer}>
                <span>{fmt(data.total)} {data.view==="terms"?"条原词":"组"} · 点击行查看{data.view==="terms"?"详情":"原词"}</span>
                {data.maxPage>1&&<div className={s.pager}>
                  <button disabled={data.page===1} aria-label="上一页" onClick={()=>change({page:String(data.page-1)})}><ChevronLeft size={16}/></button>
                  {data.page} / {data.maxPage}
                  <button disabled={data.page===data.maxPage} aria-label="下一页" onClick={()=>change({page:String(data.page+1)})}><ChevronRight size={16}/></button>
                </div>}
              </div>
            </section>
          </div>
          {dialog&&<Modal label={dialog==="directory"?"词库目录":"数据口径"} close={close}>
            {dialog==="directory"?<Directory data={data} p={p} change={change} done={close}/>:<Rules data={data}/>}
          </Modal>}
          {p.has("entry")&&!waiting&&<Modal label="原词详情" wide close={()=>change({entry:""},true)}>
            {data.detail?<More r={data.detail} data={data} week={week} change={change}/>:<p className={s.loader}>当前筛选范围内没有这条原词。</p>}
          </Modal>}
        </>}
    </div>
  </main>;
}
function queryString(value:URLSearchParams){
  const out=new URLSearchParams();
  for(const k of queryKeys)if(value.get(k))out.set(k,value.get(k)!);
  return out.toString();
}
export function KeywordLibrary({initial,planWeek}:{initial:string;planWeek?:string}){
  return <Body initial={queryString(new URLSearchParams(initial))} week={period(planWeek).start}/>;
}
