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
const cumulative = [
  ["前 100 名",1,100],["前 3 名",1,3],["前 10 名",1,10],["前 20 名",1,20],["前 50 名",1,50],
] as const;
const ranges = [
  ["1–3 名",1,3,"保持排名，定期核对页面信息是否过时。"],
  ["4–10 名",4,10,"争取进入前三，对照领先页面补齐关键答案。"],
  ["11–20 名",11,20,"优先优化，检查标题、开头和站内链接，争取进入前 10。"],
  ["21–50 名",21,50,"核对搜索意图，检查排名页是否回答了用户的主要问题。"],
  ["51–100 名",51,100,"观察后续排名，持续靠后的页面再评估是否需要重写。"],
] as const;
const brandLabels = {all:"全部关键词", brand:"品牌词", other:"非品牌词"};
type Brand = keyof typeof brandLabels;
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

function Timeline({data,source,counts,index,select,label,top100}:{data:RankingTimeline;source:Source;counts:(number|null)[];
  index:number;select:(i:number)=>void;label:string;top100:boolean}) {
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
  if (!counts.some(n=>n!==null) && !snapshot) return null;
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
        <span>整批 {format(total(snapshot))} 词 · 前 100 外 {format(snapshot.outside!)} · 未确认 {format(snapshot.unconfirmed!)}</span>
        {snapshot.fullDepth !== undefined && <span>完整查到第 100 名 {format(snapshot.fullDepth)} 词</span>}
        {Boolean(snapshot.shortMisses) && <SeoAnchor download href={"/api/seo/ranked-keyword-coverage?reconciled=1&view=depth-gaps&periodKey="+period.periodKey+"&device="+(source==="mobile"?"mobile":"desktop")}>
          下载深度不足的未确认词（{format(snapshot.shortMisses!)}）
        </SeoAnchor>}
      </>
        : <span>索引市场 {snapshot.markets.join(" / ")}{!snapshot.complete && " · 覆盖不完整"}
          {snapshot.brandExcludedAtSource && " · 原查询排除了自有品牌词"}</span>}
    </div>}
    {snapshot && measured && top100 && Boolean(snapshot.unconfirmed) &&
      <p className={s.rankCaution}>未确认的词可能仍有排名，仅凭已确认词数的变化无法判断有多少词跌出前 100。</p>}
  </div>;
}

function Change({current,previous}:{current:number|null;previous:number|null}) {
  if (current===null || previous===null) return <span className={s.flat}>—</span>;
  const delta=current-previous;
  const sign=delta>0?"+":"";
  return <span className={delta===0?s.flat:delta>0?s.up:s.down}>
    {sign}{format(delta)}{previous>0 && <span> ({sign}{(100*delta/previous).toFixed(1)}%)</span>}
  </span>;
}

function nonBrandTopTen(snapshot?:RankingSnapshot|null) {
  return snapshot?.ranked.filter(row=>row.rank<=10 && !isOwnedBrandKeyword(row.keyword)).length ?? null;
}

function Results({data}:{data:RankingTimeline}) {
  const [key,setKey] = useState("");
  const [byRange,setByRange] = useState(false);
  const [band,setBand] = useState(0);
  const [page,setPage] = useState(0);
  const [source,setSource] = useState<Source>("serp");
  const [brand,setBrand] = useState<Brand>("all");
  const [query,setQuery] = useState("");
  const term = query.toLowerCase().trim();
  const filtered = (results:RankingSnapshot|null) => !results ||
    (brand==="brand" && results.brandExcludedAtSource && !results.ranked.some(r=>isOwnedBrandKeyword(r.keyword)))
    ? null : results.ranked.filter(row=>
    (brand==="all" || isOwnedBrandKeyword(row.keyword)===(brand==="brand")) &&
    (!term || row.keyword.toLowerCase().includes(term) || countryLabel(row.country).includes(term) ||
      row.country.toLowerCase()===term || (term.includes("/") || term.includes(".") ? row.url : new URL(row.url).pathname).toLowerCase().includes(term)));
  const {periods}=data;
  const indexOfKey=periods.findIndex(p=>p.periodKey===key);
  const active=indexOfKey<0 ? periods.length-1 : indexOfKey;
  const snapshot=periods[active][source];
  const previous=periods[active-1];
  const primary=nonBrandTopTen(snapshot);
  const topTen=cumulative.findIndex(([, ,limit])=>limit===10);
  const primaryActive=!byRange && band===topTen && brand==="other" && !term;
  const bands=byRange?ranges:cumulative;
  const [label,min,max]=bands[band];
  const series=periods.map(p=>filtered(p[source]));
  const inBand=(rows:RankingSnapshot["ranked"]|null|undefined,low:number,high:number)=>
    rows?.filter(row=>row.rank>=low && row.rank<=high) ?? null;
  const matches=series.map(rows=>inBand(rows,min,max));
  const counts=matches.map(rows=>rows?.length ?? null);
  const selected=matches[active] ?? [];
  const pair=!term && !byRange && previous?.[source] ? snapshot?.paired?.[brand][max] : undefined;
  const choose=(range:boolean,i:number)=>{setByRange(range);setBand(i);setPage(0);};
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
    <button className={s.rankKpi} type="button" disabled={primary===null} aria-pressed={primaryActive}
      onClick={()=>{setBrand("other");setQuery("");choose(false,topTen);}}>
      <span>非品牌词前 10 名</span>
      <strong>{primary===null?"—":format(primary)}</strong>
      <small>较上期 <Change current={primary} previous={nonBrandTopTen(previous?.[source])}/></small>
      {primary!==null && <span>{primaryActive?"已选中":"查看趋势和明细 →"}</span>}
    </button>
    <div className={s.filters}>
      <select aria-label="品牌类型" value={brand} onChange={e=>{setBrand(e.target.value as Brand);setPage(0);}}>
        {Object.entries(brandLabels).map(([id,label])=><option key={id} value={id}>{label}</option>)}
      </select>
      <input placeholder="搜索关键词、国家或网址" type="search" aria-label="搜索已获排名的关键词、国家或网址"
        value={query} onChange={e=>{setQuery(e.target.value);setPage(0);}}/>
    </div>
    <div className={s.rankControls}>
      <div className={s.rankSources} role="group" aria-label="排名统计方式">
        <button type="button" aria-pressed={!byRange} onClick={()=>{if(byRange)choose(false,0);}}>累计排名</button>
        <button type="button" aria-pressed={byRange} onClick={()=>{if(!byRange)choose(true,2);}}>优化区间</button>
      </div>
      <span>{short(periods[active].periodKey)} 期{previous && " · 对比 "+short(previous.periodKey)+" 期"}</span>
      {active!==periods.length-1 && <button type="button" onClick={()=>{setKey("");setPage(0);}}>回到最新一期</button>}
    </div>
    <div className={s.tabs} data-ranges={byRange} role="group" aria-label={byRange?"分区间词数":"累计词数"}>
      {bands.map(([name,low,high],i)=>{
        const count=inBand(series[active],low,high)?.length ?? null;
        const prior=inBand(series[active-1],low,high)?.length ?? null;
        return <button type="button" key={name} aria-pressed={band===i} onClick={()=>choose(byRange,i)}>
          <span>{name}</span><strong>{count===null?"—":format(count)}</strong>
          <small><Change current={count} previous={prior}/></small>
        </button>;
      })}
    </div>
    {snapshot && series[active] && <div className={s.rankHint}>
      {byRange ? <><b>{label}</b> · {ranges[band][3]}</> : "前 100 名已包含前 3、10、20 和 50 名，各项不相加。"}
    </div>}
    <Timeline data={data} source={source} label={brandLabels[brand]+" · "+label} top100={min===1 && max===100} counts={counts} index={active}
      select={i=>{setKey(periods[i].periodKey);setPage(0);}}/>
    {pair && <div className={s.comparison}>
      <span>两期可比的 {format(pair.size)} 个词中，{label} <b>{format(pair.previous)}</b> → <b>{format(pair.current)}</b></span>
      <Change current={pair.current} previous={pair.previous}/>
      <small>仅比较同一市场、同一设备、两期都能确认是否进入{label}的词。上图按各期全部匹配词统计。</small>
    </div>}
    {!snapshot ? <p className={s.blank}>{source==="database"&&data.indexUnavailable?"域名索引暂时无法读取":"本期暂无 "+sources[source]+"记录"}</p> :
    !series[active] ? <p className={s.blank}>本期未采集自有品牌词。</p> :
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
        <td><span>{sources[source]}</span><small>{row.checkedAt?beijing.format(new Date(row.checkedAt)):"日期未知"}</small></td>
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
  return <section className={s.panel} data-rankings>
    {!data?.periods?.length && <div className={s.heading}><h2>关键词排名</h2></div>}
    {data?.periods?.length ? <Results data={data}/> : error || data ? <p role="alert">排名读取失败。<button type="button" onClick={retry}>重试</button></p> :
      <p className={s.blank} role="status">正在读取已存排名…</p>}
  </section>;
}
