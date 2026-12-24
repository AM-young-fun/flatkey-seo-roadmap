"use client";

import {useState} from "react";
import {countryLabel} from "@/lib/keyword-topics";
import type {RankingOverview} from "@/lib/ranking-overview";
import {SeoAnchor} from "./SeoAnchor";
import {useOverviewRead} from "./useSeoAnalytics";
import s from "./LibraryOverview.module.css";

const url = "/api/seo/ranked-keyword-coverage?reconciled=1&view=overview";
const bands = [
  ["已获排名",1,100],["前 10 名",1,10],["11–30 名",11,30],["31–50 名",31,50],["51–100 名",51,100],
] as const;
const date = new Intl.DateTimeFormat("sv-SE",{timeZone:"America/Los_Angeles"});
const perPage = 7;

function Results({data}:{data:RankingOverview}) {
  const [band,setBand] = useState(0);
  const [page,setPage] = useState(0);
  const [source,setSource] = useState("all");
  const [query,setQuery] = useState("");
  const term = query.toLowerCase().trim();
  const rows = data.ranked.filter(row=>(source==="all" || source===row.source) &&
    (!term || row.keyword.toLowerCase().includes(term) || countryLabel(row.country).includes(term) ||
      row.country.toLowerCase()===term || (term.includes("/") || term.includes(".") ? row.url : new URL(row.url).pathname).toLowerCase().includes(term)));
  const groups = bands.map(([,min,max])=>rows.filter(row=>row.rank>=min && row.rank<=max));
  const selected = groups[band];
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
    <div className={s.filters}>
      <input placeholder="搜索关键词、国家或网址" type="search" aria-label="搜索已获排名的关键词、国家或网址"
        value={query} onChange={e=>{setQuery(e.target.value);setPage(0);}}/>
      <select aria-label="排名来源" value={source} onChange={e=>{setSource(e.target.value);setPage(0);}}>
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
    </table> : <p className={s.blank}>{data.ranked.length?"没有匹配的排名词":"暂未取得排名记录"}</p>}
    {pages>1 && <div className={s.paging}>
      <span>共 {selected.length} 个词</span>
      <button type="button" disabled={!index} onClick={()=>setPage(index-1)}>上一页</button>
      <span>{index+1} / {pages}</span>
      <button type="button" disabled={index+1>=pages} onClick={()=>setPage(index+1)}>下一页</button>
    </div>}
    <p className={s.note}>仅统计前 100 名的非品牌词。同一词跨国家和页面取最佳名次。日期为实测日或索引日（洛杉矶时间）。{!data.complete && "数据库覆盖不完整。"}</p>
  </>;
}

export function OverviewRankings() {
  const {data,error,retry}=useOverviewRead<RankingOverview>(url,60000);
  return <section className={s.panel}>
    <div className={s.heading}><h2>关键词排名</h2><span className={s.sub}>DataForSEO · 最新已存结果</span></div>
    {data ? <Results data={data}/> : error ? <p role="alert">排名读取失败。<button type="button" onClick={retry}>重试</button></p> :
      <p className={s.blank} role="status">正在读取已存排名…</p>}
  </section>;
}
