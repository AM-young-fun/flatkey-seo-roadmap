"use client";

import { observationDay } from "@/lib/reporting-clock";
import {useMemo,useState} from "react";
import {isOwnedBrandKeyword} from "@/lib/keyword-market-policy";
import {countryLabel} from "@/lib/keyword-topics";
import {observedBandChanges,bandMovement, combinedSnapshot, rankingDirectory, rankingIdentity, distinctRankingWords, orderRankings, rankingPath, type RankingOrder, type CombinedRow} from "@/lib/combined-rankings";
import type {OverviewPageMetrics} from "@/lib/services/overview-landing-pages";
import type {OverviewConversions} from "@/lib/services/overview-conversions";
import type {RankingTimeline,RankingPeriod} from "@/lib/ranking-history";
import {DirectorySelect} from "./DirectorySelect";
import {SeoAnchor} from "./SeoAnchor";
import {useOverviewRead} from "./useSeoAnalytics";
import s from "./LibraryOverview.module.css";
import m from "./OverviewSignals.module.css";
import {CtrCases} from "./OverviewSignals";
import type {OverviewSignals} from "@/lib/overview-signals";
import {latestClosedLa7DayRange,shiftDay,type DateRange} from "@/lib/seo-date-range";
import {matchingCtr} from "@/lib/ctr-match";

const url = "/api/seo/ranked-keyword-coverage?reconciled=1&view=overview";
const cumulative = [
  ["前 3 名",1,3],["前 10 名",1,10],["前 20 名",1,20],["前 50 名",1,50],["前 100 名",1,100],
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
const brandOptions = Object.entries(brandLabels).map(([value,label])=>({value,label}));
const orderLabels:Record<RankingOrder,string> = {
  performance:"综合表现",rank:"排名优先",sessions:"会话优先",clicks:"点击优先",impressions:"展示优先",registrationRate:"注册率优先",
};
const orderOptions = Object.entries(orderLabels).map(([value,label])=>({value,label}));

const sources = {serp:"Google 桌面端", mobile:"Google 移动端", database:"域名反查",ahrefs:"Ahrefs"} as const;
const format = (n:number) => n.toLocaleString("zh-CN");
const num = (n?:number|null) => n==null?"—":format(n);
const pct = (n?:number|null) => n==null?"—":(100*n).toFixed(2)+"%";
function changed(a:RankingPeriod, b:RankingPeriod) {
  if(shiftDay(b.periodKey,14)!==a.periodKey)return true;
  return (["serp","mobile","database"] as const).some(key=>{
    const x=a[key],y=b[key];
    if (!x || !y) return Boolean(x)!==Boolean(y);
    const total=(v:typeof x)=>v.ranked.length+(v.unconfirmed??0)+(v.outside??0);
    return !x.complete||!y.complete||x.basis!==y.basis || x.brandExcludedAtSource!==y.brandExcludedAtSource ||
      x.markets.join()!==y.markets.join() || (key!=="database" && total(x)!==total(y));
  });
}
const perPage = 10;

const short = (value:string)=>value.slice(5).replace("-",".");

const scrollLatest = (node:HTMLDivElement|null)=>{if(node)node.scrollLeft=node.scrollWidth;};

function Timeline({data,counts,index,select,label}:{data:RankingTimeline;counts:(number|null)[];
  index:number;select:(i:number)=>void;label:string}) {
  const {periods}=data;
  const peak=Math.max(1,...counts.map(n=>n??0));
  const scale=10**Math.floor(Math.log10(peak/3));
  const step=Math.max(1,Math.ceil(peak/(3*scale))*scale);
  const x=(i:number)=>(i+.5)*100/periods.length;
  const y=(n:number)=>100-n*100/(3*step);
  if (!counts.some(n=>n!==null)) return null;
  return <div className={s.history}>
    <div className={s.historyTitle}>
      <b>{label} · 词数趋势</b>
      {periods.some((p,i)=>i>0&&counts[i]!=null&&counts[i-1]!=null&&changed(p,periods[i-1]))&&<span>虚线 · 统计范围已变更，无法对比</span>}
    </div>
    {data.historyUnavailable && <p className={s.note}>部分往期实测记录暂时无法读取</p>}
      <div className={s.axis} role="group" aria-label="选择排名期次">
        {[0,1,2,3].map(t=><div key={t} className={s.gridline} style={{top:y(step*t)+"%"}}><span>{step*t}</span></div>)}
        <div className={s.historyScroll} ref={scrollLatest}>
          <div className={s.historyPlot} style={{minWidth:periods.length*72}}>
            <svg preserveAspectRatio="none" viewBox="0 0 100 100" aria-hidden="true">
              {counts.map((n,i)=>{
                const prev=counts[i-1], current=periods[i], prior=periods[i-1];
                if(n==null||prev==null||!current||!prior||shiftDay(prior.periodKey,14)!==current.periodKey)return null;
                const split=changed(current,prior);
                return <line key={i} x1={x(i-1)} y1={y(prev)} x2={x(i)} y2={y(n)} vectorEffect="non-scaling-stroke"
                  stroke={split?"#8773c6":"var(--accent)"} strokeDasharray={split?"5 4":undefined} strokeWidth={2.5}/>;
              })}
            </svg>
            {periods.map((p,i)=>{
              const n=counts[i];
              return <button type="button" key={p.periodKey} disabled={n===null} aria-pressed={index===i}
                style={{width:100/periods.length+"%",left:i*100/periods.length+"%"}}
                aria-label={p.periodKey+" · "+(n===null?"暂无数据":n+" 个词")} onClick={()=>select(i)}>
                {n!==null&&<span className={s.dot} style={{top:y(n)+"%"}}><b>{n}</b></span>}
                <span className={s.period}>{short(p.periodKey)}{n===null&&" · 无数据"}</span>
              </button>;
            })}
          </div>
        </div>
      </div>
  </div>;
}

type PageData = {metrics:OverviewPageMetrics; paths:OverviewConversions["paths"]};
const la = new Intl.DateTimeFormat("en-CA",{timeZone:"America/Los_Angeles"});
function useRankingPages(period:RankingPeriod,latestEnd?:string|null) {
  const date=[period.serp?.collectedAt,period.mobile?.collectedAt,period.database?.collectedAt].filter(Boolean).sort().at(-1);
  const end=latestEnd===null?null:latestEnd??(date?la.format(new Date(date)):null);
  const {data,error,retry}=useOverviewRead<PageData>(end?"/api/seo/library-overview?rankEnd="+end:null);
  const metrics=data?.metrics?.range.end===end?data.metrics:null;
  const pages=useMemo(()=>new Map(metrics?.items.map(item=>[item.url,item])),[metrics]);
  const paths=useMemo(()=>new Map(metrics?data?.paths?.map(item=>[item.path,item]):[]),[metrics,data?.paths]);
  return {metrics,pages,paths,error,retry,requested:!!end};
}

function PageTotals({selected,performance}:{selected:CombinedRow[];performance:ReturnType<typeof useRankingPages>}) {
  const {metrics,pages,error,retry}=performance;
  if(error) return <p role="alert">页面指标读取失败。<button type="button" onClick={retry}>重试</button></p>;
  if(!metrics) return <p className={s.note}>{performance.requested?"正在读取排名页数据…":"排名页数据待核"}</p>;
  const urls=[...new Set(selected.map(r=>r.url))];
  function sum(key:"sessions"|"clicks"|"impressions"){
    const values=urls.flatMap(url=>pages.get(url)?.[key]??[]);
    return values.length?values.reduce((x,y)=>x+y,0):null;
  }
  const clicks=sum("clicks"),impressions=sum("impressions");
  const gaPages=urls.filter(url=>pages.get(url)?.sessions!=null).length;
  const searchPages=urls.filter(url=>pages.get(url)?.impressions!=null).length;
  return <div className={s.rankPages}>
    <div><b>所选 {format(urls.length)} 个排名页</b><span>{short(metrics.range.start)} – {short(metrics.range.end)} · 洛杉矶时间</span></div>
    <dl>{[["自然搜索会话",num(sum("sessions"))],["点击",num(clicks)],["展示",num(impressions)],
      ["点击率",pct(impressions && clicks!=null?clicks/impressions:null)]].map(([key,value])=>
        <div key={key}><dt>{key}</dt><dd>{value}</dd></div>)}</dl>
    <small>仅汇总有记录的页面，每页计一次。GA4 {metrics.gaDays}/7 天，{gaPages}/{urls.length} 页 · GSC {metrics.gscDays}/7 天，{searchPages}/{urls.length} 页。访客和注册率按各入口域名的相同着陆路径统计。</small>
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

function nonBrandTopTen(rows:CombinedRow[]) {
  return distinctRankingWords(rows.filter(row=>row.rank<=10 && !isOwnedBrandKeyword(row.keyword))).length;
}

function inBand(rows:CombinedRow[],low:number,high:number) {
  return distinctRankingWords(rows.filter(row=>row.rank>=low && row.rank<=high));
}

type RankProps={latestEnd?:string|null;signals?:OverviewSignals|null;week?:DateRange};
function Results({data,latestEnd,signals,week}:{data:RankingTimeline}&RankProps) {
  const [focus,setFocus]=useState<number|null>(null);
  const [onlyNew,setOnlyNew]=useState(false);
  const [key,setKey] = useState("");
  const [byRange,setByRange] = useState(false);
  const [band,setBand] = useState(cumulative.length-1);
  const [page,setPage] = useState(0);
  const [brand,setBrand] = useState<Brand>("all");
  const [order,setOrder] = useState<RankingOrder>("performance");
  const [query,setQuery] = useState("");
  const term = query.toLowerCase().trim();
  const matchesFilter = (row:CombinedRow) =>
    (brand==="all" || isOwnedBrandKeyword(row.keyword)===(brand==="brand")) &&
    (!term || row.keyword.toLowerCase().includes(term) || countryLabel(row.country).includes(term) ||
      row.country.toLowerCase()===term || (term.includes("/") || term.includes(".") ? row.url : new URL(row.url).pathname).toLowerCase().includes(term));
  const {periods}=data;
  const ahrefs=signals?.ahrefs??signals?.referenceAhrefs;
  const isAhrefs=!!ahrefs&&periods.length===1&&periods[0].periodKey===ahrefs.day&&!periods[0].serp&&!periods[0].mobile&&!periods[0].database;
  const combined=useMemo(()=>periods.map(p=>combinedSnapshot(p,isAhrefs?ahrefs:undefined)),[periods,isAhrefs,ahrefs]);
  const complete=(p:RankingPeriod)=>[p.serp,p.mobile,p.database].every(source=>!source||source.complete);
  const candidates=periods.flatMap((p,i)=>combined[i]?[i]:[]);
  const inWeek=candidates.filter(i=>!week||periods[i].periodKey>=week.start);
  const available=inWeek.length?inWeek:candidates;
  const latest=(inWeek.length?available.filter(i=>complete(periods[i])).at(-1):undefined)??available.at(-1)??-1;
  const selectedIndex=periods.findIndex(p=>p.periodKey===key);
  const active=selectedIndex>=0&&combined[selectedIndex]?selectedIndex:latest;
  const snapshot=combined[active], period=periods[active];
  // An Ahrefs capture can arrive before its LA day closes. Keep its timestamp
  // on the ranking, but request page totals only through the selected cutoff.
  let pageEnd = week && latestEnd !== null ? undefined : latestEnd;
  if (isAhrefs && ahrefs && latestEnd !== null) {
    const captured = observationDay(ahrefs.observedAt);
    const cutoff = latestEnd ?? latestClosedLa7DayRange().end;
    pageEnd = captured < cutoff ? captured : cutoff;
  }
  const performance = useRankingPages(period, pageEnd);
  const previous=periods[active-1];
  const comparable=!!previous&&!!combined[active-1]&&complete(period)&&complete(previous)&&!changed(period,previous);
  const topTen=cumulative.findIndex(([, ,limit])=>limit===10);
  const primaryActive=!byRange && band===topTen && brand==="other" && !term;
  const bands=byRange?ranges:cumulative;
  const [label,min,max]=bands[band];
  const supplementary = active===latest && !isAhrefs && ahrefs?.rankings?.length && (!week||ahrefs.day<=week.end) ? ahrefs : undefined;
  const rows=useMemo(()=>rankingDirectory(period, (isAhrefs ? ahrefs : supplementary) ?? undefined),
    [period,isAhrefs,ahrefs,supplementary]);
  const directory=rows.filter(matchesFilter);
  const primary=nonBrandTopTen(rows);
  const series=combined.map((snapshot,i)=>{
    if(!snapshot || (brand==="brand" && snapshot.brandUnavailable))return null;
    return rankingDirectory(periods[i],isAhrefs?ahrefs??undefined:undefined).filter(matchesFilter);
  });
  const results=brand==="brand" && snapshot?.brandUnavailable && !directory.length ? null : directory;
  const mixed=!!supplementary;
  const matches=series.map(rows=>rows?inBand(rows,min,max):null);
  const counts=matches.map(rows=>rows?.length ?? null);
  const priorRanks=signals?.previousRanks;
  const compareAhrefs=(mixed||isAhrefs) && ahrefs?.rankings && priorRanks?.rankings;
  // Only compare two native Ahrefs tables. Never fold the historical
  // DataForSEO directory into a change in the current provider's coverage.
  const empty={periodKey:"",serp:null,mobile:null,database:null};
  const changes=compareAhrefs && ahrefs && priorRanks ? {
    source:"Ahrefs",from:observationDay(priorRanks.observedAt),to:observationDay(ahrefs.observedAt),
    ...observedBandChanges(rankingDirectory(empty,ahrefs).filter(matchesFilter),
      rankingDirectory(empty,priorRanks).filter(matchesFilter),min,max)
  } : null;
  const movements=bands.map(([,low,high])=>{
    const current=series[active], previous=series[active-1];
    return comparable && !mixed && current && previous
      ? bandMovement(distinctRankingWords(current),distinctRankingWords(previous),low,high) : null;
  });
  const movement=movements[band];
  const all=results ? inBand(results,min,max) : [];
  const entrants=Array.from(movement?.entered.keys()??[]);
  const incoming = new Map(entrants.map(row=>[rankingIdentity(row),row]));
  const newOnly=onlyNew && !!movement && entrants.length>0;
  const selected = newOnly ? entrants : directory.filter(row=>row.rank>=min && row.rank<=max);
  const comparisons=comparable && !mixed && !term && !byRange && previous ? (["serp","mobile"] as const).flatMap(id=>{
    const pair=period[id]?.paired?.[brand][max];
    return pair && previous[id] ? [{id,pair}] : [];
  }) : [];
  const choose=(range:boolean,i:number)=>{setByRange(range);setBand(i);setOnlyNew(false);setPage(0);};
  const pages = Math.ceil(selected.length/perPage);
  const index = Math.max(0,Math.min(page,pages-1));
  const ordered = orderRankings(selected,order,performance.pages,performance.paths);
  const shown = ordered.slice(index*perPage,(index+1)*perPage);
  const low=active===latest&&(!week||period.periodKey>=week.start)&&signals?.ctr?.items.length?signals:null;
  const show=low&&focus!==null;
  const capture=ahrefs && observationDay(ahrefs.observedAt);
  const historic=!!week && period.periodKey<week.start;
  const freshAhrefs=!!supplementary && !!week && supplementary.day>=week.start;
  const rankSource = isAhrefs && ahrefs
    ? "Ahrefs · "+capture
    : "DataForSEO · "+period.periodKey+(historic&&mixed?"（历史）":"")+
      (mixed?" · Ahrefs · "+capture+(week&&!freshAhrefs?"（历史）":""):"");
  return <>
    <div className={s.heading}>
      <h2>关键词排名</h2>
      {show&&<button type="button" className={m.low} onClick={()=>setFocus(null)}>返回排名</button>}
      <span className={s.sub}>{show?"GSC · 搜索表现":rankSource}</span>
    </div>
    {show?<CtrCases data={low} focus={focus}/>:<>
    {!term&&brand!=="brand"&&primary!==null&&<button className={s.rankKpi} type="button" disabled={primary===null} aria-pressed={primaryActive}
      onClick={()=>{setBrand("other");setQuery("");choose(false,topTen);}}>
      <span>非品牌词前 10 名</span>
      <strong>{primary===null?"—":format(primary)}</strong>
      {comparable&&!mixed&&<small>较上期 <Change current={primary} previous={nonBrandTopTen(rankingDirectory(previous))}/></small>}
      {primary!==null && <span>{primaryActive?"已选中":"查看明细 →"}</span>}
    </button>}
    <div className={s.filters}>
      <DirectorySelect label="品牌类型" value={brand} options={brandOptions}
        onChange={value=>{setBrand(value as Brand);setOnlyNew(false);setPage(0);}}/>
      <DirectorySelect label="明细排序" value={order} options={orderOptions}
        onChange={value=>{setOrder(value as RankingOrder);setPage(0);}}/>
      <input placeholder="搜索关键词、国家或网址" type="search" aria-label="搜索已获排名的关键词、国家或网址"
        value={query} onChange={e=>{setQuery(e.target.value);setOnlyNew(false);setPage(0);}}/>
    </div>
    {(term||brand!=="all")&&<button type="button" onClick={()=>{setBrand("all");setQuery("");choose(false,cumulative.length-1);}}>清除筛选</button>}
    <div className={s.rankControls}>
      <div className={s.rankSources} role="group" aria-label="排名统计方式">
        <button type="button" aria-pressed={!byRange} onClick={()=>{if(byRange)choose(false,cumulative.length-1);}}>累计排名</button>
        <button type="button" aria-pressed={byRange} onClick={()=>{if(!byRange)choose(true,2);}}>优化区间</button>
      </div>
      {(!isAhrefs||signals?.referenceAhrefs)&&<span>{isAhrefs?"仅历史数据":""}{!isAhrefs&&historic&&!freshAhrefs?"所选周无数据，仅历史数据":""}{!complete(period)?" · 覆盖不完整":""}{comparable && !mixed && " · 对比 "+short(previous.periodKey)+" 期"}</span>}
      {active!==latest && <button type="button" onClick={()=>{setKey("");setPage(0);}}>回到最新一期</button>}
    </div>
    <div className={s.tabs} data-ranges={byRange} role="group" aria-label={byRange?"分区间词数":"累计词数"}>
      {bands.map(([name,low,high],i)=>{
        const count=results ? inBand(results,low,high).length : null;
        const prior=comparable&&!mixed&&series[active-1]?inBand(series[active-1]!,low,high).length:null;
        const cardMove=movements[i];
        return <button type="button" key={name} aria-pressed={band===i} onClick={()=>choose(byRange,i)}>
          <span>{name}</span><strong>{count===null?"待核":format(count)}</strong>
          {prior!==null&&<small><Change current={count} previous={prior}/></small>}
          {cardMove&&<small className={s.cardNew}>新进 {format(cardMove.entered.size)} · 减少 {format(cardMove.absent)}</small>}
        </button>;
      })}
    </div>
    {changes?<div className={s.moveSummary}>
      <div><strong>{label} · {changes.source}</strong> <span>{short(changes.from)} → {short(changes.to)} · {format(changes.previous)} → {format(changes.current)} 词</span></div>
      <div><span className={s.gain}>新增 {format(changes.added.length)}</span>
        <span className={s.loss}>减少 {format(changes.lost.length)}</span>
        <strong>净变化 {changes.net>0?"+":""}{format(changes.net)}</strong></div>
      {!!(changes.added.length+changes.lost.length)&&<details><summary>查看变动词</summary>
        {([["新增",changes.added],["减少",changes.lost]] as const).map(([name,list])=>
          !!list.length&&<p key={name}><b>{name}</b> {list.map(r=>r.keyword).join("、")}</p>)}
        <small>按两次采集到的该区间关键词去重比较，减少包含移出区间和本期未观测到的词。</small>
      </details>}
    </div>: (mixed||isAhrefs) && <p className={s.rankCaution}>Ahrefs 暂缺可对比的两期关键词明细。</p>}
    {byRange && snapshot && series[active] && <div className={s.rankHint}>
      <b>{label}</b> · {ranges[band][3]}
    </div>}
    {movement && <div className={s.changes}>
      <span>新进 <b>{format(entrants.length)}</b> 个{!term&&<> · 本期未在该区间 {format(movement.absent)} 个</>}</span>
      {entrants.length>0&&<button type="button" aria-pressed={newOnly} onClick={()=>{setOnlyNew(!newOnly);setPage(0);}}>
        {newOnly?"显示全部":"只看新进"}</button>}
    </div>}
    {!isAhrefs&&<Timeline data={data} label={(mixed?"DataForSEO 历史 · ":"")+brandLabels[brand]+" · "+label} counts={counts} index={active}
      select={i=>{setKey(periods[i].periodKey);setOnlyNew(false);setPage(0);}}/>}
    {isAhrefs&&ahrefs&&!term&&brand==="all"&&!byRange&&<p className={s.note}>
      {label} · {format(all.length)} / {format(snapshot!.ranked.length)} 词
      {snapshot!.ranked.length>0&&" · "+pct(all.length/snapshot!.ranked.length)}
    </p>}

    {!isAhrefs&&data.indexUnavailable && <p className={s.rankCaution}>域名反查暂时无法读取，当前仅显示实测结果。</p>}
    {comparisons.map(({pair,id})=><div className={s.comparison} key={id}>
      <span>{sources[id]} · 同市场可比 {format(pair.size)} 个词 · {label} <b>{num(pair.previous)}</b> → <b>{num(pair.current)}</b></span>
      <Change current={pair.current} previous={pair.previous}/>
      <small>仅比较两期都能确认是否进入{label}的实测词。上图为含反查补充词的总榜。</small>
    </div>)}
    {selected.some(row=>!supplementary||row.source!=="ahrefs") && <PageTotals selected={selected.filter(row=>!supplementary||row.source!=="ahrefs")} performance={performance}/> }
    {!snapshot ? <p className={s.blank}>本期暂无排名数据</p> :
    !results && !shown.length ? <p className={s.blank}>本期未采集自有品牌词。</p> :
    shown.length ? <table className={s.table}>
      <thead><tr>{["排名","关键词 / 排名页","国家","来源 / 日期"].map(name=><th key={name} scope="col">{name}</th>)}</tr></thead>
      <tbody>{shown.map(row=>{
        const tag=matchingCtr(row,low?.ctr?.items);
        const entrant=incoming.get(rankingIdentity(row));
        const previousRank=entrant?.source===row.source && entrant.rank===row.rank ? movement?.entered.get(entrant) : undefined;
        const page=supplementary&&row.source==="ahrefs"?undefined:performance.pages.get(row.url);
        const path=supplementary&&row.source==="ahrefs"?undefined:rankingPath(row.url,performance.paths);
        return <tr key={JSON.stringify([row.keyword,row.country,row.url])}>
        <td><strong>#{row.rank}</strong></td>
        <th scope="row"><bdi>{row.keyword}</bdi>
          {tag>=0&&<button type="button" className={m.low} onClick={event=>{event.currentTarget.closest("section")?.scrollIntoView({block:"start"});setFocus(tag)}}>{low?.ctr?.items[tag].pairVerified?"前十低点击":"低点击待核"}</button>}
          {previousRank!==undefined&&<span className={s.newRank}>
            新进 · {previousRank!=null?"上期 #"+previousRank:"上期未见"}
          </span>}
          <SeoAnchor href={row.url} title={row.url} target="_blank" rel="noopener noreferrer">
            {new URL(row.url).pathname} ↗
          </SeoAnchor>
          {(page||path)&&<small className={s.rowStats}>
            <span>自然会话 {num(page?.sessions)}</span><span>访客 {num(path?.users)}</span>
            <span>点击 {num(page?.clicks)}</span>
            <span>展示 {num(page?.impressions)}</span><span>注册率 {pct(path?.registrationRate)}</span>
          </small>}
        </th>
        <td>{countryLabel(row.country)}</td>
        <td title={row.updated}><span>{sources[row.source]}</span><small>{row.checkedAt?observationDay(row.checkedAt):"日期未知"}</small></td>
      </tr>;})}</tbody>
    </table> : <p className={s.blank}>{snapshot.ranked.length?"当前筛选条件下无匹配结果":"本期无排名词"}</p>}
    {selected.length>0 && <div className={s.paging} role="status">
      <span>{term&&<>{all.length} 个词 · </>}共 {selected.length} 条</span>
      {pages>1&&<>
      <button type="button" disabled={!index} onClick={()=>setPage(index-1)}>上一页</button>
      <span>{index+1} / {pages}</span>
      <button type="button" disabled={index+1>=pages} onClick={()=>setPage(index+1)}>下一页</button></>}
    </div>}
    </>}
  </>;
}

export function OverviewRankings({latestEnd,signals,week}:RankProps) {
  const {data,error,retry}=useOverviewRead<RankingTimeline>(url,60000);
  const ahrefs=signals?.ahrefs??signals?.referenceAhrefs;
  const hasAhrefs=!!ahrefs?.rankings?.length&&(!week||ahrefs.day<=week.end);
  const periods=data?.periods.filter(p=>!week||p.periodKey<=week.end).map(p=>{
    if(!week)return p;
    const scoped=(source:RankingPeriod["serp"])=>source&&observationDay(source.collectedAt)<=week.end?source:null;
    return {...p,serp:scoped(p.serp),mobile:scoped(p.mobile),database:scoped(p.database)};
  });
  const usable=periods?.some(p=>p.serp||p.mobile||p.database);
  const showAhrefs=hasAhrefs&&!usable&&!!data&&!data.historyUnavailable&&!data.indexUnavailable;
  const selectedData=showAhrefs&&ahrefs?{periods:[{periodKey:ahrefs.day,serp:null,mobile:null,database:null}],historyUnavailable:false,indexUnavailable:false}:
    data&&periods&&usable?{...data,periods}:null;
  return <section className={s.panel} data-rankings>
    {!selectedData&&<div className={s.heading}><h2>关键词排名</h2></div>}
    {selectedData?<Results key={showAhrefs?"ahrefs":"dataforseo"} data={selectedData} week={week} latestEnd={latestEnd} signals={signals}/>:
      error||data?.historyUnavailable||data?.indexUnavailable?<p role="alert">排名读取失败。<button type="button" onClick={retry}>重试</button></p>:
      <p className={s.blank} role="status">{data?"截至所选周无已保存的排名观测记录":"正在读取已存排名…"}</p>}
  </section>;
}
