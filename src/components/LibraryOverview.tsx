"use client";

import { useOverviewRead } from "./useSeoAnalytics";
import { blogDeliveryValue } from "@/lib/library-overview";
import { useState } from "react";
import { Weeks } from "./OverviewWeeks";
import { NativeSessions } from "./NativeSessions";
import { BehaviorPanel } from "./BehaviorPanel";
import { ModuleTraffic } from "./ModuleTraffic";
import { BrowserTraffic, ObservationSwitch } from "./OverviewBrowser";
import { ClusterSummary } from "./ClusterDashboard";
import { ArrowRight } from "lucide-react";
import { shiftDay, type DateRange } from "@/lib/seo-date-range";
import type { Metric, OverviewReport } from "@/lib/library-overview";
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
import {planHref} from "./EditorialMarker";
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
      {daily.map((d, i) => <button type="button" key={d.date} className={s.day} style={{left: x(i) + "%"}}
        onClick={() => setIndex(i)} onMouseEnter={() => setIndex(i)} onFocus={() => setIndex(i)} onBlur={() => setIndex(null)}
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
      <h3>自然搜索热门着陆页</h3>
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

function Ga4PeriodPair({pair}:{pair:NonNullable<OverviewReport["ga4PeriodPair"]>}) {
  const metrics = ["totalSessions","organicSessions","totalRegistrations","organicRegistrations"] as const;
  return <details className={s.archive}>
    <summary>GA4 · 洛杉矶时间 · {rangeText(pair.current)} · {labels.organicSessions} {fmt(pair.current.organicSessions?.value)}</summary>
    <table className={s.periodTable}>
      <thead><tr><th scope="col">GA4</th><th scope="col">本期</th><th scope="col">{rangeText(pair.previous)}</th></tr></thead>
      <tbody>{metrics.map(key=><tr key={key}>
        <th scope="row">{labels[key]}</th><td>{fmt(pair.current[key]?.value)}</td><td>{fmt(pair.previous[key]?.value)}</td>
      </tr>)}</tbody>
    </table>
    <details><summary>日期与来源说明</summary>
      {[pair.current,pair.previous].map(period=><div key={period.start}>
        <b>{period.start} 至 {period.end} · 洛杉矶时间</b>
        {metrics.map(key=>period[key]&&<p key={key}>{labels[key]} · {period[key].observedAt} · {period[key].sourceSha256}</p>)}
      </div>)}
    </details>
  </details>;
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
      <div className={s.heading}><h2>流量与转化</h2>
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
  const cards: Metric[] = ["organicSessions", "totalSessions", "clicks", "impressions"];
  const [metric,setMetric] = useState<Metric>("organicSessions");
  const range = rolling?.range ?? trafficWeek(p);
  const closed = data.latestClosed ?? p.closed;
  if (range.start > closed || rolling && range.end > closed) {
    return <section className={s.panel}><h2>流量与转化</h2>
      <p className={ot.note}>{currentWeek ? "本周统计从 "+range.start+" 开始。洛杉矶当天结束后，按实际收到的数据更新。" : "该周还没有完整统计日。"}</p>
    </section>;
  }
  const matched = {start:range.start,end:range.end < closed ? range.end : closed};
  const previous = {start:shiftDay(matched.start,-7),end:shiftDay(matched.end,-7)};
  const daily = report.daily.filter(day=>day.date>=matched.start && day.date<=matched.end);
  const {metrics} = report;
  const basis = currentWeek && (metric === "organicSessions" || metric === "totalSessions")
    ? rolling?.sessionBasisByMetric?.[metric] : null;
  const current = sameRange(data.conversions?.range,matched) ? data.conversions : null;
  const prior = sameRange(data.priorConversions?.range,previous) ? data.priorConversions : null;
  const pages = sameRange(data.landingPages?.range,matched) ? data.landingPages : null;
  const coverage = (name: Metric) => {
    const recorded = daily.filter(day=>day.current[name]!==null);
    if (!recorded.length && metrics[name].current!=null) return "仅有区间汇总";
    return recorded.length + "/" + daily.length + " 天" +
      (recorded.length && recorded.length<daily.length ? "，截至 "+md(recorded.at(-1)!.date) : "");
  };
  const more = "/?view=analysis&planWeek="+p.start+"&start="+matched.start+"&end="+matched.end;
  return <section className={s.panel+" "+ot.traffic}>
    <div className={s.heading}>
      <h2>流量与转化</h2>
      <Link href={more} className={s.more}>查看趋势 <ArrowRight size={14} aria-hidden="true" /></Link>
    </div>
    {switcher}
    <p className={s.range}>{currentWeek && <strong>{rolling?"最近 7 天 ":"本周已结束日期 "}</strong>}{rangeText(matched)}
      {" · "}对比 {rangeText(previous)} · 洛杉矶时间
    </p>
    <p className={s.range}>逐日数据覆盖 · GA4 {coverage("organicSessions")} · GSC {coverage("clicks")}</p>
    <div className={s.cards}>
      {cards.map(key => {
        const { current, previous, range } = metrics[key];
        return <button key={key} type="button" aria-pressed={key === metric} onClick={() => setMetric(key)}>
          <span>{labels[key]}</span>
          <strong>{fmt(current)}</strong>
          <small>{current !== null && previous !== null
            ? <Change value={current - previous} base={previous} /> : current===null ? "数据不完整" : "上期数据不完整"}</small>
          {!currentWeek && range && <small>{rangeText(range)}</small>}
        </button>;
      })}
    </div>
    <div className={s.heading}>
      <h3>{labels[metric]}</h3>
    </div>
    <Trend daily={daily} metric={metric} />
    {basis && <details className={ot.note}><summary>统计口径说明</summary>{basis === "period"
      ? "会话总数取自 GA4 整周报告。折线展示每日记录，相加后可能与整周总数不同。"
      : "暂缺 GA4 整周报告，会话总数按 7 天的每日记录相加。"}环比仅比较统计方式相同的两周。</details>}
    {!currentWeek && <div className={s.totals}>
      {(["organicRegistrations","totalRegistrations"] as const).map(key =>
        <button key={key} type="button" aria-pressed={key === metric} onClick={() => setMetric(key)}>
          <span>{labels[key]}</span> <b>{fmt(metrics[key].current)}</b>
          <small>{metrics[key].current!==null && metrics[key].previous!==null
            ? <Change value={metrics[key].current-metrics[key].previous} base={metrics[key].previous}/> : "缺少完整对比"}</small>
          {metrics[key].current !== null && metrics[key].range && <small>{rangeText(metrics[key].range)}</small>}
        </button>)}
    </div>}
    {currentWeek && data.metrics.totalRegistrations.range && data.metrics.totalRegistrations.current!==null &&
      data.metrics.organicRegistrations.current!==null && sameRange(data.metrics.organicRegistrations.range ?? undefined,data.metrics.totalRegistrations.range) &&
      <p className={ot.note}>Flatkey · {rangeText(data.metrics.totalRegistrations.range)} · {labels.totalRegistrations} {fmt(data.metrics.totalRegistrations.current)}
        {" · "}{labels.organicRegistrations} {fmt(data.metrics.organicRegistrations.current)}</p>}
    {(rolling || current) && <Conversions current={current} previous={prior} separateRevenue={!!data.moduleTraffic?.[0]?.organic && sameRange(data.moduleTraffic[0],matched)}/>}
    {(currentWeek || pages) && <LandingPages pages={pages ?? null} conversions={current}/>}
  </section>;
}

function Schedule({data}:{data:OverviewReport}) {
  const {window:p,progress:q} = data;
  const plan = (channel:string)=>planHref(p.start,{channel,stage:"all"});
  const work = (channel:string)=>"/work?"+new URLSearchParams({planWeek:p.start,stage:"all",channel});
  const items = [
    ["常规博客",q.regular,"已上线 / 排期",plan("regular"),true],
    ["热点博客",q.trending,"已上线 / 排期 · 含模型选题",plan("trending"),true],
    ["模型详情",q.models,"已验收 / 任务","/model-details"],
    ["紧急热点",q.rapid,"已上线 / 排期",plan("rapid_hotspot"),true],
    ["文章优化",q.refresh,"原页更新 / 排期",plan("refresh"),true],
    ["外链建设",q.links,"首次纳入 / 周上限","/backlinks?planWeek="+p.start],
    ["废弃页面回收",q.retirement,"410 生效 / 清单"+(q.retirementDay?" · "+md(q.retirementDay):""),"/retirements?tab=410"],
    ["新增工具",q.tools,"已上线 / 周上限",work("tool")],
  ] as const;
  const checks = [["多语交付",q.delivery],["增长复查",q.growth],["热点验收",q.hotfix]] as const;
  return <section className={s.channels}>
    <div className={s.heading}>
      <h2>周进度</h2>
      <Link className={s.more} href={planHref(p.start)}>查看排期 <ArrowRight size={14} aria-hidden="true"/></Link>
    </div>
    {data.writing && <div className={s.writing}>
      <Link href={planHref(p.start,{writing:"new"})}>合格新稿 <strong>{fmt(data.writing.readyNew)}</strong> / {fmt(data.writing.newTarget)}</Link>
      <Link href={planHref(p.start,{writing:"refresh"})}>合格改写稿 <strong>{fmt(data.writing.readyRefresh)}</strong> / {fmt(data.writing.refreshTarget)}</Link>
      <Link href={planHref(p.start,{stage:"research"})}>待核验调研 <strong>{fmt(data.writing.research)}</strong></Link>
      <span>合格任务 / 产能{!!data.writing.burst && " · "+l.burst+" +"+data.writing.burst}</span>
    </div>}
    <div className={s.lanes}>{items.map(([label,item,detail,href,blog])=>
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

function Summary({ data }: { data: OverviewReport }) {
  const { window: p } = data;
  const prior = recentArchive(p,data.rolling?.range) ?? recentArchive(p,data.moduleTraffic?.[0]);
  return <>
    {data.unavailable.length > 0 && <p role="alert">{data.unavailable.join(" · ")} 读取失败，请重试。</p>}
    {p.closed < trafficWeek(p).start && <p role="status" className={s.note}>
      本周还没有完整的洛杉矶统计日。渠道与入口分析单独标注统计区间。
      {prior && <Link className={s.more} href={"/?planWeek="+prior.planWeek}>
        查看上一完整统计周 {rangeText(prior.range)} <ArrowRight size={14} aria-hidden="true"/>
      </Link>}
    </p>}
    <Schedule data={data}/>
    {p.start===p.current && <NativeSessions week={p.start}/>}
    <ClusterSummary week={p.start} primary={data}/>
    {data.ga4PeriodPair && <Ga4PeriodPair pair={data.ga4PeriodPair}/>}
    <div className={m.signals}>
      <OverviewSignals key={p.start} data={data.signals}/>
    </div>
    {data.latestClosed&&p.start===p.current&&data.moduleTraffic?.[0]&&data.moduleTraffic[0].end<data.latestClosed&&
      <p role="status">截至 {data.latestClosed} 的数据尚在核对。下方渠道与入口分析保留上次已核实的时段。</p>}
    <ModuleTraffic windows={data.moduleTraffic} behavior={data.behavior}/>
    <BehaviorPanel report={data.behavior} preliminary={data.browserOverview ?? null}/>
    {!data.moduleTraffic && data.moduleArchive?.windows && <details className={s.archive}>
      <summary>归档趋势 · {data.moduleArchive.start} 至 {data.moduleArchive.end} · 洛杉矶时间</summary>
      <ModuleTraffic windows={data.moduleArchive.windows} behavior={data.moduleArchive.behavior ?? undefined}/>
      {data.moduleArchive.behavior && <BehaviorPanel report={data.moduleArchive.behavior}/>}
      <details><summary>日期与来源说明</summary>
        <time dateTime={data.moduleArchive.observedAt}>{data.moduleArchive.observedAt}</time>
      </details>
    </details>}
    <div className={s.layout}><Traffic data={data} /><OverviewRankings signals={data.signals}/></div>

  </>;
}

export function LibraryOverview({ initialWeek }: { initialWeek?: string }) {
  const url = "/api/seo/library-overview" + (initialWeek ? "?planWeek=" + encodeURIComponent(initialWeek) : "");
  const {data,error,retry}=useOverviewRead<OverviewReport>(url);
  // Begin the independent cluster request while the workflow is loading.
  useOverviewRead("/api/seo/cluster-week"+(initialWeek?"?planWeek="+encodeURIComponent(initialWeek):""));
  return <main className={s.root}>
    <PageHeader active="overview" planWeek={data?.window.start || initialWeek} />
    <div className={s.title}><h1>总览</h1>{data && <Weeks period={data.window} />}</div>
    {data ? <Summary key={data.window.start} data={data} /> : error ?
      <p role="alert">读取失败，请重试。 <button type="button" onClick={retry}>重试</button>
        {initialWeek && <Link className={s.more} href="/">返回当前周</Link>}</p> :
      <p className={s.blank} role="status">正在读取…</p>}
  </main>;
}
