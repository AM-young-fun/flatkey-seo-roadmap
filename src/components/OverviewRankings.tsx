"use client";

import {useState} from "react";
import {countryLabel} from "@/lib/keyword-topics";
import type {RankingOverview} from "@/lib/ranking-overview";
import type {RankingTimeline} from "@/lib/ranking-history";
import {SeoAnchor} from "./SeoAnchor";
import {useOverviewRead} from "./useSeoAnalytics";
import s from "./LibraryOverview.module.css";

const url = "/api/seo/ranked-keyword-coverage?reconciled=1&view=overview";
const bands = [
  ["已获排名",1,100],["前 10 名",1,10],["11–30 名",11,30],["31–50 名",31,50],["51–100 名",51,100],
] as const;
const date = new Intl.DateTimeFormat("sv-SE",{timeZone:"America/Los_Angeles"});
const perPage = 7;

const short = (value:string)=>value.slice(5).replace("-",".");
const beijing = new Intl.DateTimeFormat("sv-SE",{timeZone:"Asia/Shanghai"});

const scrollLatest = (node:HTMLDivElement|null)=>{if(node)node.scrollLeft=node.scrollWidth;};

function Timeline({data,counts,index,select,label}:{data:RankingTimeline;counts:(number|null)[];
  index:number;select:(i:number)=>void;label:string}) {
  const {periods}=data;
  const peak=Math.max(1,...counts.map(n=>n??0));
  const scale=10**Math.floor(Math.log10(peak/3));
  const step=Math.max(1,Math.ceil(peak/(3*scale))*scale);
  const x=(i:number)=>(i+.5)*100/periods.length;
  const y=(n:number)=>100-n*100/(3*step);
  const period=periods[index];
  const day=period.collectedAt && beijing.format(new Date(period.collectedAt));
  return <div className={s.history}>
    <div className={s.historyTitle}>
      <b>{label} · 词数趋势</b>
      <span><i/>仅索引</span><span><i/>实测与索引</span>
    </div>
    {data.historyUnavailable ? <p className={s.note}>往期排名暂时无法读取</p> :
      <div className={s.axis} role="group" aria-label="选择排名期次">
        {[0,1,2,3].map(t=><div key={t} className={s.gridline} style={{top:y(step*t)+"%"}}><span>{step*t}</span></div>)}
        <div className={s.historyScroll} ref={scrollLatest}>
          <div className={s.historyPlot} style={{minWidth:periods.length*46}}>
            <svg preserveAspectRatio="none" viewBox="0 0 100 100" aria-hidden="true">
              {counts.map((n,i)=>{
                const prev=counts[i-1], period=periods[i], prior=periods[i-1];
                if(n==null||prev==null||period.combined!==prior.combined)return null;
                return <line key={i} x1={x(i-1)} y1={y(prev)} x2={x(i)} y2={y(n)} vectorEffect="non-scaling-stroke"
                  stroke={period.combined?"var(--accent)":"#8991a8"} strokeWidth={2}
                  strokeDasharray={period.markets.join()!==prior.markets.join()?"4 4":undefined}/>;
              })}
            </svg>
            {periods.map((p,i)=>{
              const n=counts[i];
              return <button type="button" key={p.periodKey} disabled={n===null} aria-pressed={index===i}
                data-combined={p.combined} style={{width:100/periods.length+"%",left:i*100/periods.length+"%"}}
                aria-label={p.periodKey+" · "+(n===null?"暂无数据":n+" 个词")} onClick={()=>select(i)}>
                <span className={s.dot} style={{top:y(n??0)+"%"}}><b>{n??"—"}</b></span>
                <span className={s.period}>{short(p.periodKey)}</span>
              </button>;
            })}
          </div>
        </div>
      </div>}
    <div className={s.scope}>
      <span>{short(period.periodKey)} 期 · {period.combined?"实测与索引":"仅索引"}</span>
      <span>索引覆盖 {period.markets.join(" / ")}{day?" · "+short(day)+" 采集":""}</span>
    </div>
  </div>;
}

function Results({data}:{data:RankingTimeline}) {
  const [key,setKey] = useState("");
  const [band,setBand] = useState(0);
  const [page,setPage] = useState(0);
  const [source,setSource] = useState("all");
  const [query,setQuery] = useState("");
  const term = query.toLowerCase().trim();
  const filtered = (results:RankingOverview) => results.ranked.filter(row=>(source==="all" || source===row.source) &&
    (!term || row.keyword.toLowerCase().includes(term) || countryLabel(row.country).includes(term) ||
      row.country.toLowerCase()===term || (term.includes("/") || term.includes(".") ? row.url : new URL(row.url).pathname).toLowerCase().includes(term)));
  const {periods}=data;
  const indexOfKey=periods.findIndex(p=>p.periodKey===key && p.results);
  const active=indexOfKey<0 ? periods.length-1 : indexOfKey;
  const snapshot=periods[active].results!;
  const rows=filtered(snapshot);
  const groups=bands.map(([,min,max])=>rows.filter(row=>row.rank>=min && row.rank<=max));
  const selected=groups[band];
  const [,min,max]=bands[band];
  const counts=periods.map(p=>!p.results || (source==="serp"&&!p.combined) ? null :
    filtered(p.results).filter(row=>row.rank>=min && row.rank<=max).length);
  const pages = Math.ceil(selected.length/perPage);
  const index = Math.max(0,Math.min(page,pages-1));
  const shown = selected.slice(index*perPage,(index+1)*perPage);
  return <>
    <div className={s.tabs}>
      {bands.map(([name],i)=><button type="button" key={name} aria-pressed={band===i}
        onClick={()=>{setBand(i);setPage(0);}}>
        <span>{name}</span><strong>{groups[i].length.toLocaleString("zh-CN")}</strong>
      </button>)}
    </div>
    <Timeline data={data} label={bands[band][0]} counts={counts} index={active}
      select={i=>{setKey(periods[i].periodKey);setPage(0);}}/>
    <div className={s.filters}>
      <input placeholder="搜索关键词、国家或网址" type="search" aria-label="搜索已获排名的关键词、国家或网址"
        value={query} onChange={e=>{setQuery(e.target.value);setPage(0);}}/>
      <select aria-label="排名来源" value={source} onChange={e=>{setSource(e.target.value);setPage(0);if(e.target.value==="serp"&&!periods[active].combined)setKey("");}}>
        <option value="all">全部来源</option><option value="serp">SERP 实测</option><option value="database">数据库索引</option>
      </select>
    </div>
    {shown.length ? <table className={s.table}>
      <thead><tr>{["排名","关键词 / 排名页","国家","来源 / 日期"].map(name=><th key={name} scope="col">{name}</th>)}</tr></thead>
      <tbody>{shown.map(row=><tr key={row.keyword}>
        <td><strong>#{row.rank}</strong></td>
        <th scope="row"><bdi>{row.keyword}</bdi>
          <SeoAnchor href={row.url} title={row.url} target="_blank" rel="noopener noreferrer">
            {new URL(row.url).pathname} ↗
          </SeoAnchor>
        </th>
        <td>{countryLabel(row.country)}</td>
        <td>{row.source==="serp"?"SERP 实测":"数据库索引"}<small>{date.format(new Date(row.checkedAt))}</small></td>
      </tr>)}</tbody>
    </table> : <p className={s.blank}>{snapshot.ranked.length?"没有匹配的排名词":"暂未取得排名记录"}</p>}
    {pages>1 && <div className={s.paging}>
      <span>共 {selected.length} 个词</span>
      <button type="button" disabled={!index} onClick={()=>setPage(index-1)}>上一页</button>
      <span>{index+1} / {pages}</span>
      <button type="button" disabled={index+1>=pages} onClick={()=>setPage(index+1)}>下一页</button>
    </div>}
    <p className={s.note}>仅统计前 100 名的非品牌词。同一词跨国家和页面取最佳名次。虚线表示索引覆盖市场有变化。明细日期为实测日或索引日（洛杉矶时间）。{!snapshot.complete && "本期索引覆盖不完整。"}</p>
  </>;
}

export function OverviewRankings() {
  const {data,error,retry}=useOverviewRead<RankingTimeline>(url,60000);
  return <section className={s.panel}>
    <div className={s.heading}><h2>关键词排名</h2><span className={s.sub}>DataForSEO · 按采集期查看</span></div>
    {data?.periods?.length ? <Results data={data}/> : error || data ? <p role="alert">排名读取失败。<button type="button" onClick={retry}>重试</button></p> :
      <p className={s.blank} role="status">正在读取已存排名…</p>}
  </section>;
}
