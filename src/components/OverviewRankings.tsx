"use client";

import {useState} from "react";
import {isOwnedBrandKeyword} from "@/lib/keyword-market-policy";
import {countryLabel} from "@/lib/keyword-topics";
import type {RankingSnapshot} from "@/lib/ranking-overview";
import type {RankingTimeline} from "@/lib/ranking-history";
import {SeoAnchor} from "./SeoAnchor";
import {useOverviewRead} from "./useSeoAnalytics";
import s from "./LibraryOverview.module.css";

const url = "/api/seo/ranked-keyword-coverage?reconciled=1&view=overview";
const bands = [
  ["已获排名",1,100],["前 10 名",1,10],["11–30 名",11,30],["31–50 名",31,50],["51–100 名",51,100],
] as const;
type Source = "serp" | "mobile" | "database";
const sources = {serp:"Google 桌面端", mobile:"Google 移动端", database:"域名反查"} as const;
const format = (n:number) => n.toLocaleString("zh-CN");
const total = (s:RankingSnapshot) => s.ranked.length + (s.unconfirmed ?? 0) + (s.outside ?? 0);
function changed(a:RankingSnapshot, b:RankingSnapshot) {
  return a.basis!==b.basis || a.brandExcludedAtSource!==b.brandExcludedAtSource || a.markets.join()!==b.markets.join() ||
    (a.basis!=="index" && total(a)!==total(b));
}
const perPage = 7;

const short = (value:string)=>value.slice(5).replace("-",".");
const beijing = new Intl.DateTimeFormat("sv-SE",{timeZone:"Asia/Shanghai"});

const scrollLatest = (node:HTMLDivElement|null)=>{if(node)node.scrollLeft=node.scrollWidth;};

function Timeline({data,source,counts,index,select,label}:{data:RankingTimeline;source:Source;counts:(number|null)[];
  index:number;select:(i:number)=>void;label:string}) {
  const {periods}=data;
  const peak=Math.max(1,...counts.map(n=>n??0));
  const scale=10**Math.floor(Math.log10(peak/3));
  const step=Math.max(1,Math.ceil(peak/(3*scale))*scale);
  const x=(i:number)=>(i+.5)*100/periods.length;
  const y=(n:number)=>100-n*100/(3*step);
  const period=periods[index];
  const snapshot=period[source];
  const measured=source!=="database";
  const day=snapshot && beijing.format(new Date(snapshot.collectedAt));
  return <div className={s.history}>
    <div className={s.historyTitle}>
      <b>{label} · 词数趋势</b>
      <span>{measured?"虚线表示实测范围有变化":"虚线表示索引市场有变化"}</span>
    </div>
    {measured && data.historyUnavailable && <p className={s.note}>部分往期实测记录暂时无法读取</p>}
      <div className={s.axis} role="group" aria-label="选择排名期次">
        {[0,1,2,3].map(t=><div key={t} className={s.gridline} style={{top:y(step*t)+"%"}}><span>{step*t}</span></div>)}
        <div className={s.historyScroll} ref={scrollLatest}>
          <div className={s.historyPlot} style={{minWidth:periods.length*46}}>
            <svg preserveAspectRatio="none" viewBox="0 0 100 100" aria-hidden="true">
              {counts.map((n,i)=>{
                const prev=counts[i-1], current=periods[i][source], prior=periods[i-1]?.[source];
                if(n==null||prev==null||!current||!prior)return null;
                return <line key={i} x1={x(i-1)} y1={y(prev)} x2={x(i)} y2={y(n)} vectorEffect="non-scaling-stroke"
                  stroke="var(--accent)" strokeWidth={2}
                  strokeDasharray={changed(current,prior)?"4 4":undefined}/>;
              })}
            </svg>
            {periods.map((p,i)=>{
              const n=counts[i];
              return <button type="button" key={p.periodKey} disabled={n===null} aria-pressed={index===i}
                style={{width:100/periods.length+"%",left:i*100/periods.length+"%"}}
                aria-label={p.periodKey+" · "+(n===null?"暂无数据":n+" 个词")} onClick={()=>select(i)}>
                <span className={s.dot} style={{top:y(n??0)+"%"}}><b>{n??"—"}</b></span>
                <span className={s.period}>{short(p.periodKey)}</span>
              </button>;
            })}
          </div>
        </div>
      </div>
    {snapshot && day && <div className={s.scope}>
      <span>{short(period.periodKey)} 期 · {short(day)} {measured?"实测":"采集"}</span>
      {measured ? <>
        <span>共 {format(total(snapshot))} 词 · 前 100 外 {format(snapshot.outside!)} · 未确认 {format(snapshot.unconfirmed!)}</span>
        {snapshot.fullDepth !== undefined && <span>完整查到第 100 名 {format(snapshot.fullDepth)} 词</span>}
        {Boolean(snapshot.shortMisses) && <SeoAnchor download href={"/api/seo/ranked-keyword-coverage?reconciled=1&view=depth-gaps&periodKey="+period.periodKey+"&device="+(source==="mobile"?"mobile":"desktop")}>
          下载深度不足的未确认词（{format(snapshot.shortMisses!)}）
        </SeoAnchor>}
      </>
        : <span>索引市场 {snapshot.markets.join(" / ")}{!snapshot.complete && " · 覆盖不完整"}
          {snapshot.brandExcludedAtSource && " · 原查询排除了自有品牌词"}</span>}
    </div>}
  </div>;
}

function Results({data}:{data:RankingTimeline}) {
  const [key,setKey] = useState("");
  const [band,setBand] = useState(0);
  const [page,setPage] = useState(0);
  const [source,setSource] = useState<Source>("serp");
  const [brand,setBrand] = useState("all");
  const [query,setQuery] = useState("");
  const term = query.toLowerCase().trim();
  const filtered = (results:RankingSnapshot) => results.ranked.filter(row=>
    (brand==="all" || isOwnedBrandKeyword(row.keyword)===(brand==="brand")) &&
    (!term || row.keyword.toLowerCase().includes(term) || countryLabel(row.country).includes(term) ||
      row.country.toLowerCase()===term || (term.includes("/") || term.includes(".") ? row.url : new URL(row.url).pathname).toLowerCase().includes(term)));
  const {periods}=data;
  const indexOfKey=periods.findIndex(p=>p.periodKey===key);
  const active=indexOfKey<0 ? periods.length-1 : indexOfKey;
  const snapshot=periods[active][source];
  const brandUnavailable=(s?:RankingSnapshot|null)=>brand==="brand" && s?.brandExcludedAtSource && !s.ranked.some(r=>isOwnedBrandKeyword(r.keyword));
  const rows=snapshot ? filtered(snapshot) : [];
  const groups=bands.map(([,min,max])=>rows.filter(row=>row.rank>=min && row.rank<=max));
  const selected=groups[band];
  const [,min,max]=bands[band];
  const counts=periods.map(p=>p[source] && !brandUnavailable(p[source]) ? filtered(p[source]).filter(row=>row.rank>=min && row.rank<=max).length : null);
  const pages = Math.ceil(selected.length/perPage);
  const index = Math.max(0,Math.min(page,pages-1));
  const shown = selected.slice(index*perPage,(index+1)*perPage);
  return <>
    <div className={s.heading}>
      <h2>关键词排名</h2>
      <div className={s.rankSources} role="group" aria-label="DataForSEO 排名来源">
        {(["serp","mobile","database"] as const).map(id=><button type="button" key={id} aria-pressed={source===id}
          onClick={()=>{setSource(id);setPage(0);}}>{sources[id]}</button>)}
      </div>
    </div>
    <div className={s.tabs}>
      {bands.map(([name],i)=><button type="button" key={name} aria-pressed={band===i}
        onClick={()=>{setBand(i);setPage(0);}}>
        <span>{name}</span><strong>{snapshot&&!brandUnavailable(snapshot)?format(groups[i].length):"—"}</strong>
      </button>)}
    </div>
    <Timeline data={data} source={source} label={bands[band][0]} counts={counts} index={active}
      select={i=>{setKey(periods[i].periodKey);setPage(0);}}/>
    <div className={s.filters}>
      <select aria-label="品牌类型" value={brand} onChange={e=>{setBrand(e.target.value);setPage(0);}}>
        <option value="all">全部关键词</option><option value="brand">品牌词</option><option value="other">非品牌词</option>
      </select>
      <input placeholder="搜索关键词、国家或网址" type="search" aria-label="搜索已获排名的关键词、国家或网址"
        value={query} onChange={e=>{setQuery(e.target.value);setPage(0);}}/>
    </div>
    {!snapshot ? <p className={s.blank}>{source==="database"&&data.indexUnavailable?"域名索引暂时无法读取":"本期暂无 "+sources[source]+"记录"}</p> :
    brandUnavailable(snapshot) ? <p className={s.blank}>本期域名反查未采集自有品牌词。</p> :
    shown.length ? <table className={s.table}>
      <thead><tr>{["排名","关键词 / 排名页","国家","来源 / 日期"].map(name=><th key={name} scope="col">{name}</th>)}</tr></thead>
      <tbody>{shown.map(row=><tr key={row.keyword}>
        <td><strong>#{row.rank}</strong></td>
        <th scope="row"><bdi>{row.keyword}</bdi>
          <SeoAnchor href={row.url} title={row.url} target="_blank" rel="noopener noreferrer">
            {new URL(row.url).pathname} ↗
          </SeoAnchor>
        </th>
        <td>{countryLabel(row.country)}</td>
        <td>{sources[source]}<small>{row.checkedAt?beijing.format(new Date(row.checkedAt)):"日期未知"}</small></td>
      </tr>)}</tbody>
    </table> : <p className={s.blank}>{snapshot.ranked.length?"没有匹配的排名词":"暂未取得排名记录"}</p>}
    {pages>1 && <div className={s.paging}>
      <span>共 {selected.length} 个词</span>
      <button type="button" disabled={!index} onClick={()=>setPage(index-1)}>上一页</button>
      <span>{index+1} / {pages}</span>
      <button type="button" disabled={index+1>=pages} onClick={()=>setPage(index+1)}>下一页</button>
    </div>}
    <p className={s.note}>DataForSEO · {source!=="database"
      ? "只看本期所选设备的自然排名。搜索结果未查满且未命中的词保留为未确认。"
      : "按域名反查业务相关词，保留索引原始日期，单独统计。"}同词取最佳名次。日期按北京时间显示。</p>
  </>;
}

export function OverviewRankings() {
  const {data,error,retry}=useOverviewRead<RankingTimeline>(url,60000);
  return <section className={s.panel}>
    {!data?.periods?.length && <div className={s.heading}><h2>关键词排名</h2></div>}
    {data?.periods?.length ? <Results data={data}/> : error || data ? <p role="alert">排名读取失败。<button type="button" onClick={retry}>重试</button></p> :
      <p className={s.blank} role="status">正在读取已存排名…</p>}
  </section>;
}
