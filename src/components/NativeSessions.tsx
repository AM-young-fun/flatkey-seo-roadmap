"use client";

import { Fragment, useLayoutEffect, useRef, useState } from "react";
import { CLUSTER_SITES } from "@/lib/seo-cluster-sites";
import type { nativePreviewReadback } from "@/lib/native-preview";
import type { NativePreview, NativeSitePreview } from "@/lib/seo-signals";
import { useOverviewRead } from "./useSeoAnalytics";
import Link from "./AppLink";
import styles from "./SeoOverview.module.css";

type SitePreview = Pick<NativeSitePreview, "site" | "ga4Timezone"> & {
  rows: Pick<NativeSitePreview["rows"][number], "metric" | "sessions" | "quality" | "observedAt">[];
  search?: Pick<NonNullable<NativeSitePreview["search"]>, "status" | "observedAt" | "clicks" | "impressions" | "position">;
};
type Preview = Pick<NativePreview, "site" | "date" | "rows" | "timezone" | "search"> & {sites?:SitePreview[]; pendingDate?:string};

const count = (value:number | null | undefined) => value == null ? "待核" : value.toLocaleString("zh-CN");
const quality = { intraday:"日内数据", observed:"每日数据", empty:"没有数据" };
const labels = ["全站会话数","自然搜索会话数","点击次数","展示次数","点击率","平均排名"];
const unknownSites:SitePreview[] = [
  {site:"flatkey.ai",ga4Timezone:"America/Los_Angeles",rows:[]},
  ...CLUSTER_SITES.flatMap(s=>s.domain==="rackrate.org" || s.domain==="modelfit.cc" || s.domain==="rougecue.org" ?
    [{site:s.domain,ga4Timezone:s.ga4TimeZone,rows:[]}] : []),
];

type Evidence=NonNullable<ReturnType<typeof nativePreviewReadback>["evidence"]>;
function SourceHashes({proof,digest}:{proof:NonNullable<Evidence["sites"]>[number];digest:string}) {
  const sources=new Map<string,string[]>();
  [proof.totalSessions,proof.organicSessions,proof.search].forEach((item,i)=>{
    if(!item?.source)return;
    const names=sources.get(item.source)??[];
    names.push(i===2?"Search Console":labels[i]);
    sources.set(item.source,names);
  });
  return <details>
    <summary>来源哈希 · SHA-256</summary>
    <dl><div><dt>版本摘要</dt><dd>{digest}</dd></div>
      {Array.from(sources,([hash,names])=><div key={hash}><dt>{names.join(" / ")}</dt><dd>{hash}</dd></div>)}
    </dl>
  </details>;
}

function SiteRow({site,week,active,choose}:{site:SitePreview;week?:string;active:boolean;choose:(el:HTMLButtonElement)=>void}) {
  const { rows, search } = site;
  const total = rows.find(r=>r.metric==="totalSessions");
  const organic = rows.find(r=>r.metric==="organicSessions");
  const rate = search?.impressions ? (search.clicks / search.impressions).toLocaleString("zh-CN",{style:"percent",maximumFractionDigits:2}) : "未知";
  const values = [total,organic].map(r=>r?.quality==="empty"?"没有数据":count(r?.sessions));
  const web = [search?.clicks.toLocaleString("zh-CN")??"未知",search?.impressions.toLocaleString("zh-CN")??"未知",rate,search?.position??"未知"];
  const status = [
    rows.some(r=>r.quality==="intraday")?"日内数据":null,
    search?.status==="partial"?"GSC 部分数据":null,
  ].filter(Boolean).join(" · ");
  return <tr data-selected={active}>
    <th scope="row"><button type="button" aria-expanded={active} aria-controls={"source-"+site.site} onClick={event=>choose(event.currentTarget)}>
      {site.site} · 来源
    </button>
      {status && <small>{status}</small>}
      {week && <Link href={"/clusters?"+new URLSearchParams({site:site.site,planWeek:week,tab:"sessions"})}>站点详情 ↗</Link>}
      {week && <Link href={"/clusters?"+new URLSearchParams({site:site.site,planWeek:week,tab:"issues"})}>异常问题 ↗</Link>}
    </th>
    {[...values,...web].map((value,i)=><td key={labels[i]} data-label={labels[i]}>{value}</td>)}
  </tr>;
}

export function NativeSessions({week,selector}:{week?:string;selector?:React.ReactNode}) {
  const { data,error,retry,pending } = useOverviewRead<{preview:Preview|null;evidence?:Evidence|null}>("/api/seo/overview-progress?view=native-preview");
  const [selected,setSelected] = useState<string|null>(null);
  const source = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement|null>(null);
  useLayoutEffect(()=>{
    if (!selected || !source.current) return;
    source.current.focus({preventScroll:true});
    source.current.scrollIntoView({block:"nearest"});
  },[selected]);
  const preview = data?.preview;
  const currentWeek=week&&selector&&preview?.date&&preview.date<week;
  const label=currentWeek?" · 仅历史数据":"";
  if (!preview && pending) return <section className={styles.native}><header><h2>站点表现</h2>{selector}</header><p role="status">正在读取…</p></section>;
  const sites:SitePreview[] = preview?.sites ?? (preview ? [{site:"flatkey.ai",ga4Timezone:preview.timezone,rows:preview.rows??[],search:preview.search}] : unknownSites);
  const time = new Intl.DateTimeFormat("zh-CN",{ timeZone:"America/Los_Angeles", year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",second:"2-digit",hourCycle:"h23" });
  const stamp = (value:string) => <time dateTime={value}>{time.format(new Date(value))}</time>;
  return <section className={styles.native} aria-labelledby="native-sessions" aria-busy={pending}>
    <header>
      <h2 id="native-sessions">{selector?"站点表现":sites.length===4?"四站初步指标":"GA4 初步数据"}</h2>
      {selector}
      <span>{preview?.date??"待核"} · 洛杉矶时间{label}</span>
      {preview?.pendingDate && <span>{preview.pendingDate} 待核</span>}
      <span>GA4 · Search Console 网页搜索</span>
    </header>
    {error ? <p role="alert">无法加载初步数据 <button type="button" onClick={retry}>重新加载</button></p>
      : !preview && <p role="status">暂无已核实的站点观测数据</p>}
    <table aria-label="GA4 与 Search Console" onKeyDown={event=>{
      if (event.key==="Escape" && selected) {
        setSelected(null);
        trigger.current?.focus({preventScroll:true});
      }
    }}>
      <thead><tr><th scope="col">站点</th>{labels.map(label=><th key={label} scope="col">{label}</th>)}</tr></thead>
      <tbody>{sites.map(current=>{
        const proof = data?.evidence?.sites?.find(s=>s.site===current.site);
        return <Fragment key={current.site}>
        <SiteRow site={current} week={week} active={current.site===selected} choose={button=>{
          trigger.current=button;
          setSelected(current.site===selected?null:current.site);
        }}/>
        <tr className={styles.sourceRow} hidden={current.site!==selected}>
          <td colSpan={7}><div ref={current.site===selected?source:undefined} tabIndex={-1} id={"source-"+current.site}
            role="region" aria-label={"来源、覆盖与观测时间 · "+current.site}>
            <strong>来源、覆盖与观测时间 · {current.site}</strong>
            {current.ga4Timezone==="Asia/Shanghai" && <p>GA4 资源使用北京时间，按小时对齐洛杉矶日期</p>}
            <p>GA4 · {current.rows.length}/2 · Search Console · {current.search?1:0}/1</p>
            {current.rows.length===2 && current.rows.every(r=>r.quality!=="empty") && <p>GA4 原生报告已核实，无抽样，覆盖率 100%</p>}
            {[...new Set([...current.rows.map(r=>r.observedAt),...(current.search?[current.search.observedAt]:[])])].map(at=>
              <p key={at}>{stamp(at)} · {[...current.rows.filter(r=>r.observedAt===at).map(row=>
                (row.metric==="totalSessions"?labels[0]:labels[1])+" · "+quality[row.quality]+
                (row.quality!=="empty" && (current.rows.length<2||current.rows.some(r=>r.quality==="empty"))?" · 未采样，报告覆盖率 100%":"")),
                ...(current.search?.observedAt===at?["Search Console 网页搜索 · "+(current.search.status==="partial"?"部分数据":"已观测")]:[])].join(" / ")}
              </p>)}
            {!current.search && <p>Search Console · 数据未知</p>}
            {data?.evidence && <p>第 {data.evidence.revision} 版</p>}
            {proof && data?.evidence && <SourceHashes proof={proof} digest={data.evidence.digest}/>}
            <button type="button" onClick={()=>{setSelected(null);trigger.current?.focus({preventScroll:true});}}>关闭</button>
          </div></td>
        </tr>
      </Fragment>;
      })}</tbody>
    </table>
    {selector&&week&&<div className={styles.monitor}>监测历史
      {CLUSTER_SITES.filter(site=>site.domain==="jev-llm.com"||site.domain==="mochichatbot.com").map(site=>
        <Link key={site.domain} href={"/clusters?"+new URLSearchParams({site:site.domain,planWeek:week,tab:"sessions"})}>{site.name} ↗</Link>)}
    </div>}
  </section>;
}
