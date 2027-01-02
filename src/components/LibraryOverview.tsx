"use client";

import { useOverviewRead } from "./useSeoAnalytics";
import { blogDeliveryValue, displayTrafficCard } from "@/lib/library-overview";
import { useState } from "react";
import { GrowthGoals } from "./GrowthGoals";
import { OverviewDaily, OverviewFocus } from "./OverviewFocus";
import { Weeks } from "./OverviewWeeks";
import { BehaviorPanel } from "./BehaviorPanel";
import { ModuleTraffic } from "./ModuleTraffic";
import { BrowserTraffic, ObservationSwitch } from "./OverviewBrowser";
import { ClusterSummary } from "./ClusterDashboard";
import { ArrowRight, CalendarDays, ChartNoAxesCombined, Clock3, Globe2, ListOrdered, MousePointerClick } from "lucide-react";
import { observationDay } from "@/lib/reporting-clock";
import { shiftDay, type DateRange } from "@/lib/seo-date-range";
import type { Metric, OverviewReport } from "@/lib/library-overview";
import { SectionNav } from "./SectionNav";
import { SeoAnchor } from "./SeoAnchor";
import type { OverviewLandingPages } from "@/lib/services/overview-landing-pages";
import type { OverviewConversions } from "@/lib/services/overview-conversions";
import ot from "./OrganicTraffic.module.css";
import { PageHeader } from "./PageHeader";
import Link from "./AppLink";
import s from "./LibraryOverview.module.css";
import m from "./OverviewSignals.module.css";
import {OverviewRankings} from "./OverviewRankings";
import {OverviewSignals} from "./OverviewSignals";
import {EditorialCounts,WeeklyPositions,planHref} from "./EditorialMarker";
import {loopLabels as l} from "@/lib/loop-labels";
import { browserTrafficForDisplay, recentArchive, rollingForDisplay, trafficWeek } from "@/lib/overview-display-scope";

const labels = {
  organicSessions: "自然搜索会话", totalSessions: "全部会话", organicRegistrations: "首次来自自然搜索的注册人数",
  totalRegistrations: "全部注册", clicks: "GSC 点击", impressions: "GSC 展示",
};
const fmt = (n?: number | null) => n == null ? "—" : n.toLocaleString("zh-CN");
const md = (date: string) => date.slice(5).replace("-", ".");
const rangeText = (range: DateRange) => range.start === range.end ? md(range.start) : md(range.start) + " – " + md(range.end);

function Change({ value, base }: { value: number | null; base?: number | null }) {
  const sign = value && value > 0 ? "+" : "";
  return <span className={value == null || !value ? s.flat : value > 0 ? s.up : s.down}>
    {sign}{fmt(value)}{value !== null && !!base && <> · {sign}{(100 * value / base).toFixed(1)}%</>}
  </span>;
}

function Trend({ daily, metric }: { daily: OverviewReport["daily"]; metric: Metric }) {
  const [index, setIndex] = useState<number | null>(null);
  const all = daily.flatMap(d => [d.current[metric], d.previous[metric]]).filter(n => n !== null);
  if (!all.length) return <p className={ot.emptyTrend}>暂无统计记录</p>;
  const interval = Math.max(1, Math.ceil(Math.max(...all) / 4));
  const y = (value: number) => 100 - value / interval * 25;
  const active = index ?? daily.reduce((latest, d, i) => d.current[metric] === null ? latest : i, -1);
  const point = daily[active] ?? daily[daily.length - 1];
  const x = (i: number) => daily.length === 1 ? 50 : i * 100 / (daily.length - 1);
  return <div className={s.chart + " " + ot.trend} onMouseLeave={() => setIndex(null)}>
    <div className={s.legend}>
      <span>本期 {md(point.date)} <b>{fmt(point.current[metric])}</b></span>
      <span>上期 {md(point.previousDate)} <b>{fmt(point.previous[metric])}</b></span>
    </div>
    <div className={s.plot}>
      {[0, 1, 2, 3, 4].map(i => <span key={i} className={s.gridline} style={{top: (4 - i) * 25 + "%"}}><span>{fmt(i * interval)}</span></span>)}
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
        {(["previous", "current"] as const).map(key => <g key={key} className={s[key]}>
          {daily.map((d, i) => {
            const a = d[key][metric], b = daily[i + 1]?.[key][metric];
            return a == null || b == null ? null : <line key={d.date} x1={x(i)} y1={y(a)} x2={x(i + 1)} y2={y(b)} vectorEffect="non-scaling-stroke" />;
          })}
        </g>)}
      </svg>
      {daily.map((d, i) => <button type="button" key={d.date} className={s.day}
        style={{left: x(i) + "%", width: (i === 0 || i === daily.length - 1 ? 50 : 100) / Math.max(1,daily.length-1) + "%"}}
        onClick={() => setIndex(i)} onMouseEnter={() => setIndex(i)}
        onFocus={() => setIndex(i)} onBlur={() => setIndex(null)}
        aria-label={labels[metric] + " " + d.date + " " + fmt(d.current[metric]) + " 对比 " + d.previousDate + " " + fmt(d.previous[metric])}
        data-current={index === i}>
        {(["previous", "current"] as const).map(key => {
          const n = d[key][metric];
          return n === null ? null : <i key={key} className={s[key]} style={{top: y(n) + "%"}} />;
        })}
        <span>{md(d.date)}</span>
      </button>)}
    </div>
  </div>;
}

const pct = (n?: number | null) => n == null ? "—" : (n * 100).toFixed(2) + "%";
const sameRange = (a: DateRange | undefined, b: DateRange) => a?.start === b.start && a.end === b.end;
const amount = (n?: number | null) => n == null ? "—" : n.toLocaleString("zh-CN", {minimumFractionDigits:2,maximumFractionDigits:2});

function Conversions({current,previous,separateRevenue}:{separateRevenue?:boolean; current?: OverviewConversions|null; previous?: OverviewConversions|null}) {
  const period = current?.organicPeriod;
  const prior = previous?.organicPeriod;
  const comparable = prior?.registrationEvent === period?.registrationEvent;
  const orders = current?.transactions != null;
  const metrics = [
    ["自然搜索访客", period?.users, prior?.users, "count"],
    ["注册人数", period?.registrations, comparable ? prior?.registrations : null, "count"],
    ["注册率", period?.registrationRate, comparable ? prior?.registrationRate : null, "rate"],
    ["付费人数", current?.payers, previous?.payers, "count"],
    [orders ? "交易笔数" : "购买事件次数", orders ? current?.transactions : current?.purchases, orders ? previous?.transactions : previous?.purchases, "count"],
    ["购买收入" + (current?.currency ? " · " + current.currency : ""), current?.revenue,
      previous?.currency === current?.currency ? previous?.revenue : null, "money"],
  ] as const;
  return <div className={ot.section}>
    <div className={s.heading}><h3>{separateRevenue?"自然搜索注册":"自然搜索带来的注册和付费"}</h3><span className={s.sub}>GA4 · 按会话来源统计</span></div>
    <dl className={ot.metrics}>
      {(separateRevenue?metrics.slice(0,3):metrics).map(([label,value,last,kind])=><div key={label}>
        <dt>{label}</dt>
        <dd>{kind==="rate" ? pct(value) : kind==="money" ? amount(value) : fmt(value)}</dd>
        {value!=null && last!=null && <dd className={ot.delta}>上期 {kind==="rate" ? pct(last) : kind==="money" ? amount(last) : fmt(last)}</dd>}
      </div>)}
    </dl>
    <p className={ot.note}>注册率按本期注册人数除以自然搜索访客数计算，人数在整个期间去重。缺少数据时显示 —。</p>
    {!period && current?.registrations!=null && <p className={ot.note}>含路由服务在内的业务域名共记录 {fmt(current.registrations)} 名自然搜索注册用户，入口域名的注册率待核实。</p>}
  </div>;
}

function LandingPages({pages,conversions}:{pages:OverviewLandingPages;conversions?:OverviewConversions|null}) {
  const [expanded,setExpanded]=useState(false);
  const paths = new Map(conversions?.paths?.map(item=>[item.path,item]));
  return <div className={ot.section}>
    <div className={s.heading}>
      {pages && <span className={s.sub}>{rangeText(pages.range)} · {pages.partial ? "仅有 "+pages.days+" 天数据" : "按会话数排序"}</span>}
    </div>
    {!pages?.items.length ? <p className={ot.note}>本期暂无可核实的着陆页数据。</p> : <>
      <table className={ot.pages}>
        <thead><tr><th scope="col">页面内容</th><th scope="col">自然会话</th><th scope="col">同路径注册人数</th><th scope="col">同路径注册率</th></tr></thead>
        <tbody>{pages.items.slice(0,expanded ? undefined : 5).map(page=>{
          const path=new URL(page.url).pathname;
          const conversion=paths.get(path);
          return <tr key={page.url}>
            <th scope="row"><SeoAnchor href={page.url} target="_blank" rel="noopener noreferrer" title={page.title ?? page.url}>
              <bdi>{page.title ?? page.topic ?? page.kind}</bdi>
              <small>{page.title || page.topic ? page.kind+" · " : ""}{path} ↗</small>
            </SeoAnchor></th>
            <td>{fmt(page.sessions)}</td><td>{fmt(conversion?.registrations)}</td><td>{pct(conversion?.registrationRate)}</td>
          </tr>;
        })}</tbody>
      </table>
      {pages.items.length>5 && <button className={ot.expand} type="button" aria-expanded={expanded}
        onClick={()=>setExpanded(!expanded)}>{expanded ? "收起" : "查看全部 "+pages.items.length+" 个页面"}</button>}
      <p className={ot.note}>会话按官网着陆页统计。注册人数和注册率按 GA4 各入口域名的相同路径合并统计，不能归因到某个域名、页面按钮或关键词。不同路径的注册人数可能重叠。</p>
    </>}
  </div>;
}

function Traffic({ data }: { data: OverviewReport }) {
  const p = data.window;
  const currentWeek = p.start === p.current;
  const [archived,setArchived]=useState(false);
  const latest=currentWeek?browserTrafficForDisplay(data.browserOverview,trafficWeek(p)):null;
  const rolling=currentWeek?rollingForDisplay(data.rolling,trafficWeek(p)):null;
  const end=rolling?.range.end;
  const switcher=latest&&latest.week&&end&&end<latest.cutoff?
    <ObservationSwitch label="流量数据时间范围" showCurrent={!archived} onChange={value=>setArchived(!value)}
      current={md(latest.cutoff)+" 快报"} prior={md(end)+" 归档趋势"}/>:null;
  if(latest?.week&&(!end||(switcher&&!archived)))return <section className={s.panel+" "+ot.traffic}>
      <div className={s.heading}><h2>Flatkey · 流量与转化</h2>
        <Link className={s.more} href={"/?"+new URLSearchParams({view:"analysis",planWeek:p.start,start:shiftDay(latest.cutoff,-6),end:latest.cutoff})}>
          查看趋势 <ArrowRight size={14} aria-hidden="true"/>
        </Link>
      </div>
      {switcher}<BrowserTraffic report={latest}/>
    </section>;
  return <ArchivedTraffic data={data} rolling={rolling} switcher={switcher}/>;
}

function ArchivedTraffic({data,rolling,switcher}:{data:OverviewReport;rolling?:OverviewReport["rolling"]|null;switcher:React.ReactNode}) {
  const p = data.window;
  const currentWeek = p.start === p.current;
  const report = rolling ?? data;
  const cards = ["organicSessions", "totalSessions", "clicks", "impressions"] as const;
  const [chosen,setMetric] = useState<Metric | null>(null);
  const range = rolling?.range ?? trafficWeek(p);
  const closed = data.latestClosed ?? p.closed;
  if (range.start > closed || rolling && range.end > closed) {
    return <section className={s.panel}><div className={s.heading}><h2>Flatkey · 流量与转化</h2></div>
      <p className={ot.note}>{currentWeek ? "本周统计从 "+range.start+" 开始。洛杉矶当天结束后，按实际收到的数据更新。" : "该周还没有完整统计日。"}</p>
    </section>;
  }
  const matched = {start:range.start,end:range.end < closed ? range.end : closed};
  const previous = {start:shiftDay(matched.start,-7),end:shiftDay(matched.end,-7)};
  const daily = report.daily.filter(day=>day.date>=matched.start && day.date<=matched.end);
  const {metrics} = report;
  const current = sameRange(data.conversions?.range,matched) ? data.conversions : null;
  const prior = sameRange(data.priorConversions?.range,previous) ? data.priorConversions : null;
  const registrations=data.registrationWindow;
  const pages = sameRange(data.landingPages?.range,matched) ? data.landingPages : null;
  const elapsed = 1 + (Date.parse(matched.end) - Date.parse(matched.start)) / 86400000;
  const observations = cards.map(key => ({
    key, ...displayTrafficCard(daily,key,metrics[key]),
    last: daily.filter(day => day.current[key] != null).at(-1)?.date,
  }));
  const hasValues = observations.some(card => card.current != null);
  const metric = chosen ?? observations.find(card => card.days > 0)?.key
    ?? observations.find(card => card.current != null)?.key ?? "organicSessions";
  const more = "/?view=analysis&planWeek="+p.start+"&start="+matched.start+"&end="+matched.end;
  return <section className={s.panel+" "+ot.traffic}>
    <div className={s.heading}>
      <h2>Flatkey · 流量与转化</h2>
      <Link href={more} className={s.more}>查看趋势 <ArrowRight size={14} aria-hidden="true" /></Link>
    </div>
    {switcher}
    {hasValues ?
      <p className={s.range}>{currentWeek && <strong>{rolling?"最近 7 天 ":"本周已结束日期 "}</strong>}
        <span>{rangeText(matched)}</span>{" · "}<span>对比 {rangeText(previous)}</span>{" · "}<span>洛杉矶时间</span>
      </p> : <p role="status" className={ot.note}>{rangeText(matched)} · 洛杉矶时间 · 暂无统计记录</p>}
    {hasValues && <div className={s.cards}>
      {observations.map(({key,current,previous,range,days,partial,last}) => {
        return <button key={key} type="button" aria-pressed={key === metric} onClick={() => setMetric(key)}>
          <span>{(key === "organicSessions" || key === "totalSessions") && "GA4 · "}{labels[key]}</span>
          <strong>{fmt(current)}</strong>
          {partial && last && <small className={s.partial}>{days}/{elapsed} 天小计 · 截至 {md(last)}
            {previous!==null && " · 对比上周同日"}</small>}
          {!partial && <small>{!days ? "仅有区间汇总" : "逐日数据覆盖 "+days+"/"+elapsed+" 天"}
            {range && (!sameRange(range,matched) || !days) && " · "+rangeText(range)}
            {days>0 && days<elapsed && last && " · 截至 "+md(last)}</small>}
          <small>{current !== null && previous !== null
            ? <Change value={current - previous} base={previous} /> : current===null ? "数据不完整 · "+days+"/"+elapsed+" 天" : "上期数据不完整"}</small>
        </button>;
      })}
    </div>}
    {hasValues && daily.length > 1 && <>
      <div className={s.heading}><h3>{labels[metric]}</h3></div>
      <Trend daily={daily} metric={metric} />
    </>}
    {!currentWeek && <div className={s.totals}>
      {(["organicRegistrations","totalRegistrations"] as const).map(key =>
        <button key={key} type="button" aria-pressed={key === metric} onClick={() => setMetric(key)}>
          <span>{labels[key]}</span> <b>{fmt(metrics[key].current)}</b>
          <small>{metrics[key].current!==null && metrics[key].previous!==null
            ? <Change value={metrics[key].current-metrics[key].previous} base={metrics[key].previous}/> : "缺少完整对比"}</small>
          {metrics[key].current !== null && metrics[key].range && <small>{rangeText(metrics[key].range)}</small>}
        </button>)}
    </div>}
    {currentWeek && registrations && registrations.start>=matched.start && registrations.end<=matched.end ?
      <div className={s.registration}>
        <b>GA4 · {rangeText(registrations)}</b>
        <span>{labels.totalRegistrations} <strong>{fmt(registrations.all)}</strong></span>
        <span>{labels.organicRegistrations} <strong>{fmt(registrations.organic)}</strong></span>
      </div> : currentWeek && data.metrics.totalRegistrations.range && data.metrics.totalRegistrations.current!==null &&
      data.metrics.organicRegistrations.current!==null && sameRange(data.metrics.organicRegistrations.range ?? undefined,data.metrics.totalRegistrations.range) &&
      <p className={ot.note}>Flatkey · {rangeText(data.metrics.totalRegistrations.range)} · {labels.totalRegistrations} {fmt(data.metrics.totalRegistrations.current)}
        {" · "}{labels.organicRegistrations} {fmt(data.metrics.organicRegistrations.current)}</p>}
    {(rolling || current) && <Conversions current={current} previous={prior} separateRevenue={!!data.moduleTraffic?.[0]?.organic && sameRange(data.moduleTraffic[0],matched)}/>}
    {((currentWeek && hasValues) || pages) && <details className={s.morePages}>
      <summary>自然搜索热门着陆页</summary>
      <LandingPages pages={pages ?? null} conversions={current}/>
    </details>}
  </section>;
}

function Schedule({data}:{data:OverviewReport}) {
  const {window:p,progress:q,keywordPlan:k} = data;
  const plan = (channel:string)=>planHref(p.start,{channel,stage:"all"});
  const work = (channel:string)=>"/work?"+new URLSearchParams({planWeek:p.start,stage:"all",channel});
  const items = [
    [l.regular,q.regular,"已上线 / 排期",plan("regular"),true],
    [l.planned_hotspot,q.trending,"已上线 / 排期 · 含模型选题",plan("trending"),true],
    ["模型详情",q.models,"已验收 / 任务","/model-details"],
    [l.rapid_hotspot,q.rapid,"已上线 / 排期",plan("rapid_hotspot"),true],
    [l.refresh,q.refresh,"原页更新 / 排期",plan("refresh"),true],
    ["外链建设",q.links,"首次纳入 / 周上限","/backlinks?planWeek="+p.start],
    ["废弃页面回收",q.retirement,"410 生效 / 清单"+(q.retirementDay?" · "+md(q.retirementDay):""),"/retirements?tab=410"],
    ["新增工具",q.tools,"已上线 / 周上限",work("tool")],
  ] as const;
  const checks = [["多语交付",q.delivery],["增长复查",q.growth],["热点验收",q.hotfix]] as const;
  return <section id="progress" className={s.channels} aria-label="周进度">
    <div className={s.heading}>
      <h2>周进度</h2>
      <Link className={s.more} href={planHref(p.start)}>查看排期 <ArrowRight size={14} aria-hidden="true"/></Link>
    </div>
    {q.schedule && <WeeklyPositions counts={q.schedule} selected={k?.filled} summary/>}
    {p.start === p.current && !q.schedule?.fixed && <OverviewFocus data={data}/>}
    {!!k?.total && <div className={s.planned} aria-label="关键词周排期">
      {([["选词",k.filled,k.total],[l.regular,k.regular,q.schedule?.regularTarget],
        [l.planned_hotspot,k.extra,q.schedule?.plannedTarget],[l.refresh,k.refresh,q.schedule?.refreshTarget]] as const)
        .map(([name,n,total])=><Link key={name} prefetch={false} href={planHref(p.start)}>
          <span>{name}</span><strong>{fmt(n)}{total!=null&&<small> / {fmt(total)}</small>}</strong>
          {total!=null && total>0 && <progress aria-label={name} max={total} value={n}/>}
        </Link>)}
    </div>}
    {data.writing && <div className={s.writing}>
      {q.schedule?<EditorialCounts start={p.start} counts={q.schedule} separatePlan={!!k}/>:<>
      <Link href={planHref(p.start,{writing:"new",when:"week"})}>合格新稿 <strong>{fmt(data.writing.readyNew)}</strong> / {fmt(data.writing.newTarget)}</Link>
      <Link href={planHref(p.start,{writing:"refresh",when:"week"})}>合格改写稿 <strong>{fmt(data.writing.readyRefresh)}</strong> / {fmt(data.writing.refreshTarget)}</Link>
      </>}
      {p.start === p.current && q.schedule?.fixed && <Link className={s.pendingLink}
        href={"/library?"+new URLSearchParams({planWeek:p.start,stage:"pending"})}>待处理 <ArrowRight size={14} aria-hidden/></Link>}
      {!q.schedule && !!data.writing.burst && <span>{l.burst} +{data.writing.burst}</span>}
    </div>}
    <div className={s.lanes}>{items.filter(item=>!k||!item[4]).map(([label,item,detail,href,blog])=>
      <Link key={label} prefetch={false} href={href} title={detail}>
        <span>{label}</span><strong>{blog?blogDeliveryValue(item,q.checkedAt)??"待核":fmt(item.done)}<span> / {fmt(item.total)}</span></strong>
        <small>{detail}</small>
      </Link>)}</div>
    <div className={s.checks}>
      {checks.map(([name,item])=>item.total>0 && <span key={name}>{name} {item.done}/{item.total}</span>)}
      {q.ctr && <span>点击率优化（{md(q.ctr.day)}）{q.ctr.done}/{q.ctr.total}</span>}
      {q.checkedAt && <details><summary>日期与来源</summary>
        <span>博客核验 {new Intl.DateTimeFormat("zh-CN",{timeZone:"Asia/Shanghai",year:"numeric",month:"2-digit",day:"2-digit",
          hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).format(new Date(q.checkedAt))} 北京时间</span>
      </details>}
      {!q.checkedAt && data.writing && p.start<=p.today && <span>博客交付待核验</span>}
      {!!q.deferredBlogs?.total && <span>GPU 暂缓 {fmt(q.deferredBlogs.total)} · 已核实上线 {blogDeliveryValue(q.deferredBlogs,q.checkedAt)??"待核"}</span>}
    </div>
  </section>;
}

type Signals = NonNullable<OverviewReport["signals"]>;
type Rank = NonNullable<NonNullable<Signals["ahrefs"]>["rankings"]>[number];
const directions = ["新增", "退出", "上升", "下降", "持平"] as const;
type Direction = typeof directions[number];

// previousRanks is the independently verified Ahrefs predecessor. The merged
// directory and historical fallback are never a baseline for this comparison.
function marketChanges(signals: OverviewReport["signals"], week: DateRange) {
  const now = signals?.ahrefs, prior = signals?.previousRanks;
  if (!now?.rankings?.length || !prior?.rankings?.length || !now.day || !prior.day || now.day < week.start || now.day > week.end ||
      prior.day >= now.day || now.channel !== "ahrefs" || now.site !== "flatkey.ai") return null;
  const from = observationDay(prior.observedAt, ""), to = observationDay(now.observedAt, "");
  if (!from || !to || from >= to) return null;
  const index = (rows: Rank[]) => new Map(rows.map(row => [row.country + "|" + row.keyword, row]));
  const before = index(prior.rankings), after = index(now.rankings);
  const markets = (rows: Rank[]) => [...new Set(rows.map(row => row.country))].sort().join();
  if (before.size !== prior.rankings.length || after.size !== now.rankings.length ||
      markets(prior.rankings) !== markets(now.rankings)) return null;

  const groups: Record<Direction, { before?: Rank; after?: Rank }[]> = {
    新增: [], 退出: [], 上升: [], 下降: [], 持平: [],
  };
  for (const key of new Set([...after.keys(), ...before.keys()])) {
    const a = before.get(key), b = after.get(key);
    const direction = !a ? "新增" : !b ? "退出" : a.rank > b.rank ? "上升" : a.rank < b.rank ? "下降" : "持平";
    groups[direction].push({before:a,after:b});
  }
  return {from,to,groups};
}

function MarketRanks({ changes }: { changes: NonNullable<ReturnType<typeof marketChanges>> }) {
  const [open, setOpen] = useState<Direction | null>(null);
  const {from,to,groups} = changes;
  const rank = (row?: Rank) => row
    ? <SeoAnchor href={row.url} title={row.url} target="_blank" rel="noopener noreferrer">#{row.rank} ↗</SeoAnchor>
    : "—";
  return <div className={s.marketRanks}>
    <div className={s.heading}>
      <h3>Ahrefs · 前 100 名 · 国家 × 关键词</h3>
      <span className={s.sub}>{from} → {to} · 洛杉矶时间</span>
    </div>
    <p className={s.sub}>全部关键词 · 新增（上期未见） · 退出（本期未观测到的词）</p>
    <div className={s.directions}>
      {directions.map(name => <button key={name} type="button" disabled={!groups[name].length}
        data-direction={name} aria-expanded={name === open} aria-controls={name === open ? "rank-pairs" : undefined}
        onClick={() => setOpen(name === open ? null : name)}>
        <span>{name}</span><strong>{fmt(groups[name].length)}</strong>
      </button>)}
    </div>
    {open && <table id="rank-pairs" className={s.rankPairs} aria-label={"Ahrefs · "+open}>
      <thead><tr><th>国家</th><th>关键词</th><th>上期</th><th>本期</th><th>变化</th></tr></thead>
      <tbody>{groups[open].map(({before,after}) => {
        const row = (after ?? before)!;
        const delta = before && after ? before.rank - after.rank : null;
        return <tr key={row.country+"|"+row.keyword}>
          <td>{row.country}</td><th scope="row"><bdi>{row.keyword}</bdi></th>
          <td>{rank(before)}</td><td>{rank(after)}</td>
          <td>{!delta ? open : <strong className={delta > 0 ? s.gain : s.loss}>
            {delta > 0 ? "↑" : "↓"} {Math.abs(delta)}
          </strong>}</td>
        </tr>;
      })}</tbody>
    </table>}
  </div>;
}

const sections = [
  ["progress","周进度",CalendarDays], ["signals","网站指标",ChartNoAxesCombined],
  ["traffic","流量与转化",MousePointerClick], ["sites","站点表现",Globe2], ["rankings","关键词排名",ListOrdered],
] as const;
const shortcuts = sections.map(([id, label, Icon]) => ({ id, label, icon: <Icon size={16} aria-hidden/> }));

function Summary({ data, retry, pending }: { data: OverviewReport; retry: () => void; pending: boolean }) {
  const { window: p, signals } = data;
  const current = p.start === p.current;
  const prior = recentArchive(p,data.rolling?.range) ?? recentArchive(p,data.moduleTraffic?.[0]);
  const changes = marketChanges(signals,p);
  const ranks = !changes && signals?.previousRanks ? {...signals,previousRanks:null} : signals;
  const authority = signals?.ahrefs ?? signals?.referenceAhrefs;
  return <>
    <SectionNav className={s.sections} items={shortcuts} label="总览"/>
    {data.unavailable.length > 0 && <p role="alert">{data.unavailable.join(" · ")} 读取失败，请重试。
      <button type="button" onClick={retry} disabled={pending}>{pending ? "正在读取…" : "重试"}</button>
    </p>}
    <div className={s.layout}>
      <Schedule data={data}/>
      <section id="signals" aria-label="网站指标" className={s.metrics}>
        <div className={m.signals}>
          <OverviewSignals key={p.start} data={signals}/>
          {authority && <p className={s.sub}>Ahrefs · {authority.overviewObservedAt
            ? observationDay(authority.overviewObservedAt)+" · 洛杉矶时间" : authority.day}</p>}
        </div>
        {current && data.goals && <GrowthGoals report={data.goals}/>}
      </section>
      <section id="traffic" aria-label="流量与转化" className={s.traffic}>
        <Traffic data={data} />
        {p.closed < trafficWeek(p).start && <p role="status" className={s.note}>
          本周还没有完整的洛杉矶统计日。渠道与入口分析单独标注统计区间。
          {prior && <Link className={s.more} href={"/?planWeek="+prior.planWeek}>
            查看上一完整统计周 {rangeText(prior.range)} <ArrowRight size={14} aria-hidden="true"/>
          </Link>}
        </p>}
        {data.latestClosed && current && data.moduleTraffic?.[0] && data.moduleTraffic[0].end < data.latestClosed &&
          <p role="status">截至 {data.latestClosed} 的数据尚在核对。下方渠道与入口分析保留上次已核实的时段。</p>}
        <ModuleTraffic windows={data.moduleTraffic} behavior={data.behavior}/>
        <BehaviorPanel report={data.behavior} preliminary={data.browserOverview ?? null}/>
      </section>
      <section id="sites" aria-label="站点表现" className={s.sites}>
        <ClusterSummary unified week={p.start} primary={data}/>
        {current && <div className={s.daily}><h3>每日数据</h3><OverviewDaily week={p.start}/></div>}
      </section>
      <section id="rankings" aria-label="关键词排名" className={s.rankings}>
        <OverviewRankings key={p.start} signals={ranks} week={p} latestEnd={p.closed}/>
        {changes && <MarketRanks key={changes.from+changes.to} changes={changes}/>}
      </section>
    </div>
  </>;
}

export function LibraryOverview({ initialWeek }: { initialWeek?: string }) {
  const url = "/api/seo/library-overview" + (initialWeek ? "?planWeek=" + encodeURIComponent(initialWeek) : "");
  const {data,error,retry,pending}=useOverviewRead<OverviewReport>(url);
  // Begin the independent cluster request while the workflow is loading.
  useOverviewRead("/api/seo/cluster-week"+(initialWeek?"?planWeek="+encodeURIComponent(initialWeek):""));
  return <main className={s.root}>
    <PageHeader active="overview" planWeek={data?.window.start || initialWeek} />
    <div className={s.home}>
      <div className={s.title}>
        <h1>总览</h1>
        <Link className={s.automations} href="/automations" prefetch={false}>
          <Clock3 size={16} aria-hidden/>自循环与定时任务<ArrowRight size={15} aria-hidden/>
        </Link>
        {data && <Weeks period={data.window} />}
      </div>
      {data ? <Summary key={data.window.start} data={data} retry={retry} pending={pending}/> : error ?
        <p role="alert">读取失败，请重试。 <button type="button" onClick={retry} disabled={pending}>{pending ? "正在读取…" : "重试"}</button>
          {initialWeek && <Link className={s.more} href="/">返回当前周</Link>}</p> :
        <p className={s.blank} role="status">正在读取…</p>}
    </div>
  </main>;
}
