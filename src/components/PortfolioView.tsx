"use client";
import { useEffect, useState, type FormEvent } from "react";
import Link from "./SeoLink";
import { ArrowLeft, ArrowUpRight, ChartNoAxesColumn, ChevronDown, Globe, Link2, Network, Plus, Search } from "lucide-react";
import type { Portfolio, Project } from "@/lib/services/portfolio";
import type { ProjectQueue } from "@/lib/services/portfolio-intake";
import type { Command } from "@/lib/portfolio";
import type { Job } from "@/lib/portfolio-jobs";
import labels from "@/lib/portfolio-labels.json";
import css from "./PortfolioView.module.css";

const endpoint="/api/seo/portfolio";
// Keep the original job keys tied to their source-contract labels.
const jobLabels:Record<Job,string>={
  day:"总览与转化",write:"制作与重写",launch:"模型与工具机会",prompt:"提示词素材验收",
  links:"外链新机会",reply:"外链状态与回访",check:"审核与链接验收",research:"关键词与缺口选题",
  weekly:"增长复盘",plan:"周计划更新",month:"月度规则复核"
};
const label=(name:string)=>labels[name as keyof typeof labels]??name;
const value=(v:unknown)=>v==null?labels.unknown:String(v);
const number=(v?:number|null)=>v==null?labels.unknown:v.toLocaleString("zh-CN",{maximumFractionDigits:10});
const href=(id:string)=>"/portfolio?site="+encodeURIComponent(id);
type Summary=Portfolio["sites"][number];
// Accept the prior response shape while the production application rolls over.
const languages=(site:Summary)=>site.editorial?.map(entry=>entry.language)??(site.language?[site.language]:[]);
type Preview={status:string;site:string;revision:number;digest:string;homepage:string;application:string;
  project:Summary;commands:Command[]};
async function request(path:string,body?:unknown) {
  const result=await fetch(path,{cache:"no-store",...(body?{method:"POST",body:JSON.stringify(body),
    headers:{"Content-Type":"application/json"}}:{})});
  const data=await result.json();
  if(!result.ok) throw Error(label(data.code??"failed"));
  return data;
}
// Only the relationship view and its detail header use this parent. Keep the
// original role, history and referral records on the authorized response.
function relationshipParent(site:Summary,sites:Summary[]) {
  if(site.role==="monitor" && (site.domain==="jev-llm.com" || site.domain==="mochichatbot.com")) {
    return sites.find(s=>s.role==="main" && s.domain==="flatkey.ai")?.id??null;
  }
  return site.parent;
}
function relationshipRole(site:Summary,parent:string|null) {
  return site.role==="monitor" ? (parent?labels.child:null) : label(site.role);
}
function MapView({data}:{data:Portfolio}) {
  const [query,setQuery]=useState("");
  const [status,setStatus]=useState("");
  const [language,setLanguage]=useState("");
  const [parent,setParent]=useState("");
  const [flow,setFlow]=useState(false);
  const term=query.trim().toLowerCase();
  const matches=(s:Summary)=>(s.domain.toLowerCase().includes(term) || label(s.status).includes(term)) &&
    (!status || s.status===status) && (!language || languages(s).includes(language));
  const byId=new Map(data.sites.map(s=>[s.id,s]));
  const mains=[...byId.values()].filter(s=>s.role==="main");
  const parentOf=(s:Summary)=>relationshipParent(s,data.sites);
  const children=new Map<string,Summary[]>();
  const standalone:Summary[]=[];
  for(const site of byId.values()) {
    if(site.role==="main" || !matches(site)) continue;
    const id=parentOf(site);
    if(id) {
      const siblings=children.get(id)??[];
      siblings.push(site);
      children.set(id,siblings);
    } else if(!parent && site.role==="monitor") {
      // A restricted account may see just a monitor. Never invent a parent link.
      standalone.push(site);
    }
  }
  const visible=mains.filter(main=>(!parent || main.id===parent) && (matches(main) || children.has(main.id)));
  const domain=(id:string)=>byId.get(id)?.domain;
  const options=(items:(string|null)[])=>[...new Set(items)].filter(Boolean).map(v=><option key={v} value={v!}>{label(v!)}</option>);
  const node=(s:Summary)=><Link key={s.id} prefetch={false} href={href(s.id)} className={css.node} data-role={s.role}>
    <span className={css.icon}>{s.role==="main" ? <Network size={20} aria-hidden/> : <Globe size={18} aria-hidden/>}</span>
    <span className={css.identity}>
      <strong>{s.domain}</strong>
      <span>{[relationshipRole(s,parentOf(s)),languages(s).join(" / ")].filter(Boolean).join(" · ")}</span>
    </span>
    <span className={css.state} data-state={s.status}>{label(s.status)}</span>
    <ArrowUpRight className={css.arrow} size={16} aria-hidden/>
  </Link>;
  const flows=data.flow.filter(r=>{
    const source=byId.get(r.from);
    return source && matches(source) && (!parent || source.parent===parent || source.id===parent);
  });
  return <>
    <div className={css.filters}>
      <label className={css.search}><Search size={17} aria-hidden/><input type="search" aria-label={labels.search} placeholder={labels.search} value={query} onChange={e=>setQuery(e.target.value)}/></label>
      <select aria-label={labels.parent} value={parent} onChange={e=>setParent(e.target.value)}>
        <option value="">{labels.parent} · {labels.all}</option>{mains.map(main=><option key={main.id} value={main.id}>{main.domain}</option>)}
      </select>
      <select aria-label={labels.language} value={language} onChange={e=>setLanguage(e.target.value)}>
        <option value="">{labels.language} · {labels.all}</option>{options(data.sites.flatMap(languages))}
      </select>
      <select aria-label={labels.status} value={status} onChange={e=>setStatus(e.target.value)}>
        <option value="">{labels.status} · {labels.all}</option>{options(data.sites.map(s=>s.status))}
      </select>
      <div className={css.switch}>
        <button aria-pressed={!flow} onClick={()=>setFlow(false)}><Network size={16} aria-hidden/>{labels.relation}</button>
        <button aria-pressed={flow} onClick={()=>setFlow(true)}><Link2 size={16} aria-hidden/>{labels.flow}</button>
      </div>
    </div>
    {flow?<section className={css.panel}>{flows.length?flows.map((r,i)=><p key={i}>
      <Link href={href(r.from)}>{domain(r.from)}</Link> → <Link href={href(r.to)}>{domain(r.to)}</Link> · {r.at}</p>):labels.noData}</section>:
      <div className={css.groups}>
        {visible.map(main=><section key={main.id} className={css.group} aria-label={main.domain}>
          <div className={css.parent}>{node(main)}</div>
          {children.has(main.id) && <ul className={css.children}>
            {children.get(main.id)?.map(child=><li key={child.id}>{node(child)}</li>)}
          </ul>}
        </section>)}
        {standalone.map(node)}
        {!standalone.length && !visible.length && <p>{labels.empty}</p>}
      </div>}
  </>;
}
function Fields({data,selected,mode,submit}:{data:Portfolio;selected:Project|null;mode:string;submit:(c:Command)=>void}) {
  const [role,setRole]=useState("main");
  const profile=selected?.profile;
  const send=(event:FormEvent<HTMLFormElement>)=>{
    event.preventDefault();
    const form=new FormData(event.currentTarget);
    const field=(name:string)=>String(form.get(name)??"").trim();
    const fields={market:field("market"),language:field("language")};
    const parent=field("parent");
    if(mode==="transfer" && selected) return submit({type:"transfer",site:selected.id,parent});
    if(mode==="competitor" && selected) return submit({type:"competitor",site:selected.id,url:field("url"),paused:false,...fields});
    const info={...fields,position:field("position"),audience:field("audience")};
    if(selected) return submit({type:"profile",site:selected.id,...info});
    submit({type:"register",homepage:field("homepage"),repository:field("repository"),role:role as "main"|"child",
      parent:parent||null,...(field("app")?{app:field("app")}:{ }),...info});
  };
  const field=(name:string,title:string,initial?:string,type="text",required=true)=>
    <label>{title}<input name={name} defaultValue={initial} type={type} required={required} maxLength={250}/></label>;
  return <form className={css.form} onSubmit={send}>
    {!selected && <>
      <label>{labels.role}<select value={role} onChange={e=>setRole(e.target.value)}>
        <option value="main">{labels.main}</option><option value="child">{labels.child}</option>
      </select></label>
      {field("homepage",labels.site,undefined,"url")}{field("repository",labels.repo,undefined,"url")}
      {field("app",labels.app,undefined,"text",false)}
    </>}
    {(role==="child" || mode==="transfer") && <label>{labels.parent}<select required name="parent" defaultValue="">
      <option value="" disabled>{labels.parent}</option>
      {data.sites.filter(s=>s.role==="main" && s.state==="active" && (s.ready||!s.revision) && s.id!==selected?.parent)
        .map(s=><option value={s.id} key={s.id}>{s.domain}</option>)}</select></label>}
    {mode==="competitor" && field("url",labels.competitor,undefined,"url")}
    {mode!=="transfer" && <>
      {mode!=="competitor" && <>{field("position",labels.position,profile?.position)}{field("audience",labels.audience,profile?.audience)}</>}
      {field("market",labels.market,profile?.market)}{field("language",labels.language,profile?.language)}
    </>}
    <button type="submit">{labels.preview}</button>
  </form>;
}
function NativeConnection({provider,native}:{provider:"ga4"|"gsc";native:NonNullable<Project["native"]>}) {
  const field=(name:string,content:React.ReactNode)=>
    <div className={css.row} key={name}><span>{name}</span><strong>{content??labels.unknown}</strong></div>;
  const sessions=(metric:"totalSessions"|"organicSessions")=>{
    const reading=native.rows.find(item=>item.metric===metric);
    if(!reading) return "待核";
    if(reading.quality==="empty") return "没有数据";
    return <>{number(reading.sessions)} <small>{reading.quality==="intraday"?"日内数据":"每日数据"}</small></>;
  };
  const {search}=native;
  const ctr=search?.impressions ? (search.clicks/search.impressions).toLocaleString("zh-CN",{
    style:"percent",maximumFractionDigits:2
  }) : null;
  return <>
    <p className={css.date}>{native.date} · 洛杉矶时间</p>
    {provider==="ga4" ? <>
      {field("全站会话数",sessions("totalSessions"))}
      {field("自然搜索会话数",sessions("organicSessions"))}
      {native.ga4Timezone==="Asia/Shanghai" && <p>GA4 资源使用北京时间，按小时对齐洛杉矶日期</p>}
    </> : <>
      {field("点击次数",number(search?.clicks))}{field("展示次数",number(search?.impressions))}
      {field("点击率",ctr)}{field("平均排名",search?.position)}
      {field("GSC",search ? (search.status==="partial"?"部分数据":"已观测") : "待核")}
    </>}
    {native.pendingDate && <p>{native.pendingDate} 待核</p>}
  </>;
}

const queues={newToday:"今日新增",deferredToday:"历史顺延",overdue:"逾期"} as const;
const groups={eligible:"可制作",claimed:"已领取",review:"待审核",blocked:"受阻",pending:"待核实"};
const pageSize=10;
const progress:Record<string,string>={
  planned:labels.plan,research:"调研中",researching:"调研中",ready:labels.ready,drafting:"制作中",optimizing:"优化中",
  review_pending:labels.reviewPending,review:labels.reviewPending,held:labels.reviewPending,
  approved:"审核通过",assigned:"已关联原制作单",blocked:"受阻",failed:"失败"
};
const gapLabels:Record<string,string>={
  "primary-query-unverified":"原词","market-unverified":labels.market,"query-language-unverified":"查询语种",
  "target-unverified":"目标页","keyword-membership-unverified":"关键词入库","carry-reason-unverified":"顺延原因",
  "admission-evidence-unverified":"入组证据","original-date-unverified":"原定日期","secondary-unverified":"同意图次词",
  binding:"原任务",lease:"领取状态"
};
const sourceTime=new Intl.DateTimeFormat("zh-CN",{timeZone:"Asia/Shanghai",dateStyle:"short",timeStyle:"short"});
const qualityLabel=(quality:string)=>quality==="empty" ? labels.noData :
  quality==="conflict" ? labels.conflictData : label(quality);
function OrderQueue({site}:{site:Project}) {
  const queue=site.queue;
  const [filter,setFilter]=useState("");
  const [page,setPage]=useState(0);
  const rows=(queue?.rows??[]).filter(row=>!filter || row.group===filter);
  const pages=Math.ceil(rows.length/pageSize);
  const current=Math.max(0,Math.min(page,pages-1));
  return <section className={css.queue} aria-label="内容任务">
    <nav aria-label="内容任务">
      {Object.entries(queues).map(([key,title])=>
        <Link key={key} prefetch={false} aria-current={queue?.bucket===key?"page":undefined}
          href={href(site.id)+"&queue="+key}>{title}</Link>)}
      {queue && <Link href={href(site.id)}>{labels.close}</Link>}
    </nav>
    {queue && <>
      <div className={css.day}>
        <span>{queue.day} · 北京时间</span>
        {!!queue.rows.length && <select aria-label="制作状态" value={filter} onChange={event=>{
          setFilter(event.target.value);
          setPage(0);
        }}>
          <option value="">全部 · {queue.rows.length}</option>
          {Object.entries(groups).map(([key,title])=>{
            const count=queue.rows.filter(row=>row.group===key).length;
            return <option value={key} key={key} disabled={!count}>{title} · {count}</option>;
          })}
        </select>}
      </div>
      {!rows.length && <p role="status">{labels.noWork}</p>}
      {rows.slice(current*pageSize,(current+1)*pageSize).map(row=><details key={row.id}>
        <summary>
          <strong dir="auto">{row.primary||"原词待核"}</strong>
          <span>{[row.country,row.language].filter(Boolean).join(" · ")}</span>
          <span>{row.waitlisted?"候补":row.reserved?"已关联原制作单":groups[row.group]}</span>
          <ChevronDown size={16} aria-hidden/>
        </summary>
        <div>
          {row.gaps.length>0 && <p>待核实 · {row.gaps.map(gap=>gapLabels[gap]??labels.evidence).join("、")}</p>}
          <p>原任务 · {row.taskHref ? <Link prefetch={false} href={row.taskHref}>{row.id}</Link> : row.id} · {progress[row.status]??labels.pending}</p>
          {row.draft && <p>{labels.draft} · {row.draft}</p>}
          {row.review && <p>{labels.review} · {row.review}</p>}
          {row.approved && <p>{labels.approval}{labels.version} · {row.approved}</p>}
          {row.termHref && <Link prefetch={false} href={row.termHref}>原词详情 <ArrowUpRight size={14} aria-hidden/></Link>}
          {!!row.secondary.length && <p>同意图次词 · {row.secondary.join(" · ")}</p>}
          <p>{labels.destination} · {value(row.target)}</p>
          <p>原定日期 {value(row.originalDate)} · 执行日期 {value(row.dueDate)}</p>
          {row.reason && <p>{row.reason}</p>}
          {row.source.map(source=><p key={JSON.stringify([source.tag,source.ref])}>
            {labels.source} · {source.tag} · {source.ref.startsWith("/")?source.ref.split("/").at(-1):source.ref}<br/>
            来源时间 {source.eventAt && source.eventKind!=="reconciliation" ? sourceTime.format(new Date(source.eventAt)) : labels.unknown}
            {" · "}入库时间 {sourceTime.format(new Date(source.intakeAt))}
          </p>)}
        </div>
      </details>)}
      {pages>1 && <div className={css.pager}>
        <button type="button" disabled={!current} onClick={()=>setPage(current-1)}>上一页</button>
        <span aria-live="polite">{current+1} / {pages}</span>
        <button type="button" disabled={current===pages-1} onClick={()=>setPage(current+1)}>下一页</button>
      </div>}
    </>}
  </section>;
}

function Detail({s,data,submit,edit}:{s:Project;data:Portfolio;submit:(c:Command)=>void;edit:(mode:string)=>void}) {
  const overviewAt=s.ahrefs?.channel==="ahrefs" ? s.ahrefs.overviewObservedAt : undefined;
  const parent=(id:string|null)=>data.sites.find(p=>p.id===id)?.domain;
  const mapParent=relationshipParent(s,data.sites);
  const role=relationshipRole(s,mapParent);
  const row=(key:string,v:unknown)=><div className={css.row} key={key}><span>{label(key)}</span><strong>{value(v)}</strong></div>;
  const action=(type:"pause"|"resume"|"rollback")=><button onClick={()=>submit({type,site:s.id})}>{label(type)}</button>;
  const panel=(title:string,content:React.ReactNode,count?:number)=>
    <details className={css.section} open={title===labels.tasks && !!s.jobs?.length}>
      <summary>{title}{count!=null && <span>{count}</span>}<ChevronDown size={16} aria-hidden/></summary>
      <div>{content}</div>
    </details>;
  return <>
    <div className={css.bar}>
      {role && <span>{role}</span>}<span className={css.state} data-state={s.status}>{label(s.status)}</span>
      {mapParent && <Link href={href(mapParent)}>{parent(mapParent)}</Link>}
      {!s.revision && <Link href={"/clusters?site="+s.domain}>{labels.existing} · {labels.details}</Link>}
      {data.manage && s.revision>0 && <>
        {s.state==="active"?action("pause"):(s.state!=="pending" || s.canActivate) && action("resume")}
        {s.state!=="rolledBack" && action("rollback")}
        {s.state==="paused" && s.role==="child" && <button onClick={()=>edit("transfer")}>{labels.transfer}</button>}
        {s.ready && <button onClick={()=>edit("profile")}>{labels.edit} · {labels.profile}</button>}
        {s.ready && s.permissions.includes("research") && <button onClick={()=>edit("competitor")}>{labels.add} · {labels.competitor}</button>}
      </>}
    </div>
    {s.canReadQueue && <OrderQueue site={s}/>}
    <div className={css.connections}>
      {Object.entries(s.connections).map(([key,o])=><section key={key} className={css.panel}>
        <h2>
          {key==="ga4" ? <ChartNoAxesColumn size={18} aria-hidden/> :
            key==="gsc" ? <Search size={18} aria-hidden/> : <Link2 size={18} aria-hidden/>}
          {key==="ahrefs"?"Ahrefs":key.toUpperCase()}
          <span>{key==="ahrefs" && s.ahrefs?s.ahrefs.day:
            key!=="ahrefs" && s.native?labels.preview:o?qualityLabel(o.quality):labels.missing}</span>
        </h2>
        {key==="ahrefs" && s.ahrefs && <>
          <p className={css.date}>{labels.observationsDate} · {new Date(overviewAt??s.ahrefs.observedAt).toLocaleString("zh-CN",{timeZone:"Asia/Shanghai"})} UTC+8</p>
          {row("DR",s.ahrefs.metrics.dr)}{row("UR",s.ahrefs.metrics.ur)}
          {row("反向链接",number(s.ahrefs.metrics.backlinks))}{row("referringDomains",number(s.ahrefs.metrics.referringDomains))}
          {row("月估算自然搜索流量",number(s.ahrefs.metrics.organicTraffic))}
        </>}
        {s.native && (key==="ga4" || key==="gsc") && <NativeConnection provider={key} native={s.native}/>}
        {s.revision>0 && o && "observedAt" in o && <>
          <p className={css.date}>{o.start} – {o.end}</p>
          {key==="gsc" && <>{row("clicks",o.clicks)}{row("impressions",o.impressions)}</>}
          {key==="ga4" && <>{row("sessions",o.sessions)}{row("conversions",o.conversions)}</>}
          {key==="ahrefs" && <>{row("rank",o.rank)}{row("referringDomains",o.referringDomains)}</>}
        </>}
        <details className={css.source}>
          <summary>{labels.resources} · {labels.source}</summary>
          {row("resources",key==="ahrefs" && s.ahrefs?s.ahrefs.projectId:o?.property)}
          {key==="ahrefs" && s.ahrefs && <>
            {row("自然搜索关键词",number(s.ahrefs.metrics.organicKeywords))}
            {row("前三名",number(s.ahrefs.metrics.top3OrganicKeywords))}
            {overviewAt && row("自然搜索关键词 · "+labels.observationsDate,
              new Date(s.ahrefs.observedAt).toLocaleString("zh-CN",{timeZone:"Asia/Shanghai"})+" UTC+8")}
            {row("source",s.ahrefs.source)}
          </>}
          {key!=="ahrefs" && s.native && row("version",s.native.revision)}
        {o && "observedAt" in o && <>
          {row("observationsDate",o.observedAt)}{row("period",o.start+" – "+o.end)}{row("timeZone",o.timeZone)}
          {row("market",o.market)}{row("filter",o.filter)}{row("coverage",o.coverage)}
          {key==="gsc" && <>
            {o.pages?.map(p=><p key={p}>{p}</p>)}{o.queries?.map(p=><p key={p}>{p}</p>)}</>}
          {key==="ga4" && <>{row("stream",o.stream)}{row("firstEvent",o.firstEvent)}{row("firstDay",o.firstCompleteDay)}</>}
          {key==="ahrefs" && row("quota",o.allowance)}
          {row("source",o.source)}
        </>}
        </details>
      </section>)}
    </div>
    <div className={css.grid}>
      <div>
      {panel(labels.profile,<>
        {row("site",s.homepage)}{row("repo",s.repository)}{row("app",s.app)}{row("owner",s.owner)}
        {row("position",s.position)}{row("audience",s.profile?.audience)}{row("market",s.editorial?.map(entry=>entry.market).join(" / ")||s.market)}
        {row("language",languages(s).join(" / ")||null)}
        {row("quota",s.quota==null?null:(s.cadence==="weekly"?"每周":labels.daily)+" · "+s.quota)}{row("permissions",s.permissions.join(" · ")||null)}
      </>)}
      {panel(labels.technical,<>
        {row("version",s.technical?.commit)}{row("sitemap",s.technical?.sitemap)}
        {row("preview",s.technical?.preview)}{row("destination",s.destination)}
        {row("publication",s.technical?.deployment)}{row("source",s.technical?.repositoryProof)}
        {s.technical?.routes.map(r=><p key={r}>{r}</p>)}
        {!s.technical && s.revision>0 && <p>{labels.noProof}</p>}
        {s.checks.map(c=><p key={c.source}>{c.page} · HTTP {c.http} · {c.issues.join(" · ")} · {c.source}</p>)}
      </>)}
      </div>
      <div>
      {panel(labels.tasks,<>
        {s.jobs?.map(j=>row(jobLabels[j.job],j.enabled?labels.enabled:labels.inactive))}
        <Link className={css.schedule} href="/automations">{labels.existing} · {labels.tasks}<ArrowUpRight size={15} aria-hidden="true"/></Link>
      </>,s.jobs?.length)}
      {panel(labels.competitor,<>
        {s.competitors.map(c=><div key={c.id}>{c.url} · {c.market} · {c.language}
          {data.manage && s.ready && <button onClick={()=>submit({type:"competitor",site:s.id,url:c.url,
            market:c.market,language:c.language,paused:!c.paused})}>{c.paused?labels.resume:labels.pause}</button>}</div>)}
        {s.changes.map(c=><p key={c.source}>{c.page} → {c.target} · {c.suggestion} · {c.topicId} · {c.source}</p>)}
        {!s.competitors.length && labels.noData}
      </>,s.competitors.length)}
      {panel(labels.opportunities,<>{s.candidates.map(c=><p key={c.source}>
        {c.keyword} · {c.topicId} · {label(c.kind)} · {c.page} · {c.reason} · {c.source}</p>)}
        {!s.candidates.length && labels.noData}</>,s.candidates.length)}
      {panel(labels.orders,<>
        {s.orders.map(o=><div key={o.id}><strong>{label(o.kind)} · {o.keyword}</strong>
          <p>{o.id} · {o.day} / {o.slot} · {o.market} · {o.language}</p><p>{o.page}</p>
          {row("stage",label(o.stages.at(-1)?.step??"plan"))}{row("version",o.stages.at(-1)?.version??o.baseline)}
          {row("source",o.source)}</div>)}
        {!s.revision?<Link href={"/work?site="+s.domain}>{labels.existing} · {labels.orders}</Link>:!s.orders.length && labels.noWork}
      </>)}
      {panel(labels.directories,<>
        {row("version",s.directoryVersion)}{row("assets",s.assets?.version)}{row("rights",s.assets?.rights)}
        <details><summary>{labels.candidates} · {s.directories.length}</summary>
          {s.directories.map(d=><p key={d.publisher}>{d.publisher} {d.restricted && labels.ineligible}</p>)}</details>
        {s.placements.filter(p=>p.channel==="directory").map(p=><p key={p.source}>
          {p.publisher} · {label(p.state)} · {p.target} · {p.price? p.price.minor+" "+p.price.currency:labels.unknown} · {p.source}</p>)}
      </>)}
      {panel(labels.links,s.placements.filter(p=>p.channel==="link").map(p=><div key={p.source}>
        <p>{p.publisher} → {p.target} · {label(p.state)}</p>
        {row("traffic",p.traffic)}{row("DR",p.dr)}{row("review",p.score)}{row("linkAttribute",p.attributes)}
        {row("sessions",p.sessions)}{row("source",p.source)}
      </div>))}
      {panel(labels.history,<>
        {s.relations.map((r,i)=><p key={i}>{parent(r.parent)??label(s.role)} · {r.since??labels.existing}</p>)}
        {s.referrals.map(r=><p key={r.session}>{r.from} → {r.to} · {r.observedAt}</p>)}
        {s.impacts.map(r=><p key={r.source}>{r.order} · {r.days}d · {labels.delta} {r.delta} · {labels.residual} {r.residual} · {labels.noEstimate} · {r.reason}</p>)}
      </>)}
      </div>
    </div>
  </>;
}
export function PortfolioView({site,queue}:{site?:string;queue?:ProjectQueue}) {
  const [data,setData]=useState<Portfolio|null>(null);
  const [error,setError]=useState("");
  const [mode,setMode]=useState("");
  const [animate,setAnimate]=useState(false);
  const [preview,setPreview]=useState<Preview|null>(null);
  const [busy,setBusy]=useState(false);
  useEffect(()=>{
    let alive=true;
    setData(null);setMode("");setError("");setPreview(null);
    const params=site?new URLSearchParams({site,...(queue?{queue}:{})}):null;
    request(endpoint+(params?"?"+params:"")).then(result=>{
      if((result.selected?.id??null)!==(site??null)) throw Error(labels.readback);
      if(queue && (result.selected?.queue?.site!==site || result.selected?.queue?.bucket!==queue)) throw Error(labels.readback);
      if(alive)setData(result);
    })
      .catch(e=>{if(alive)setError(e.message);});
    return ()=>{alive=false;};
  },[site,queue]);
  async function submit(c:Command) {
    setBusy(true);setError("");
    try {
      const result=await request(endpoint,{commands:[c]});
      if(result.status==="existing") window.location.assign(href(result.site));
      else setPreview({...result,commands:[c]});
    } catch(e) {setError((e as Error).message);}
    finally {setBusy(false);}
  }
  async function confirm(p:Preview) {
    setBusy(true);setError("");
    try {
      const result=await request(endpoint,{commands:p.commands,expectedRevision:p.revision,expectedDigest:p.digest});
      if(result.status!=="verified" || result.site!==p.site || result.digest!==p.digest) throw Error(labels.readback);
      window.location.assign(href(p.site));
    } catch(e) {
      const query=new URLSearchParams({site:p.site,digest:p.digest});
      const receipt=await request(endpoint+"?"+query).catch(()=>null);
      if(receipt?.status==="verified" && receipt.site===p.site && receipt.digest===p.digest) {
        window.location.assign(href(p.site));
      } else {
        setError((e as Error).message+" "+labels.readback);
        setPreview(null);
        setMode("");
      }
    }
    finally {setBusy(false);}
  }
  const selected=data?.selected;
  return <div className={css.root} aria-busy={busy || (!data && !error)}>
    <div className={css.bar}>
      {site && <Link className={css.back} href="/portfolio"><ArrowLeft size={16} aria-hidden/>{labels.map}</Link>}
      <h1>{selected?.domain??labels.map}</h1>
      {data?.manage && !site && <button id="add-project" className={css.add} data-motion={animate} aria-expanded={mode==="add"} disabled={busy} onClick={event=>{
        setAnimate(event.detail > 0);
        setMode(mode==="add"?"":"add");
        setPreview(null);
      }}><Plus size={16} aria-hidden="true"/>{labels.add}</button>}
    </div>
    {error && <p role="alert">{error}</p>}
    {!data && !error && <p className={css.empty} role="status">正在读取…</p>}
    {data && <>
      {mode && !preview && <section className={css.panel} data-motion={mode==="add" && animate}>
        <div className={css.bar}><h2>{label(mode)}</h2><button onClick={()=>{
          setMode("");
          document.getElementById("add-project")?.focus();
        }}>{labels.close}</button></div>
        <Fields selected={selected??null} data={data} mode={mode} submit={submit}/>
      </section>}
      {preview && <section className={css.panel} role="status">
        <h2>{labels.preview} · {label(preview.commands[0].type)}</h2>
        <p>{preview.homepage} · {preview.application} · {label(preview.project.role)} · {preview.project.owner}</p>
        {preview.project.status==="pending" && <p>{labels.noProof}</p>}
        {preview.project.parent && <p>{labels.parent} · {data.sites.find(s=>s.id===preview.project.parent)?.domain}</p>}
        <p>{labels.version} {preview.revision} · {preview.digest}</p>
        <div className={css.bar}><button className={css.confirm} disabled={busy} onClick={()=>confirm(preview)}>{labels.confirm}</button>
          <button disabled={busy} onClick={()=>setPreview(null)}>{labels.close}</button></div>
      </section>}
      {selected?<Detail s={selected} data={data} submit={submit} edit={setMode}/>:<MapView data={data}/>}
    </>}
  </div>;
}
