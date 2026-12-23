"use client";

import { useOverviewRead } from "./useSeoAnalytics";
import { useState } from "react";
import { Weeks } from "./OverviewWeeks";
import { ClusterSummary } from "./ClusterDashboard";
import { ArrowRight } from "lucide-react";
import { shiftDay, workWeekDateRange, type DateRange } from "@/lib/seo-date-range";
import type { Metric, OverviewReport } from "@/lib/library-overview";
import { editorialLabels as copy } from "@/lib/editorial-labels";
import { PageHeader } from "./PageHeader";
import Link from "./AppLink";
import { SeoAnchor } from "./SeoAnchor";
import s from "./LibraryOverview.module.css";
import {loopLabels as l} from "@/lib/loop-labels";
import {EditorialMarker,channels,planHref} from "./EditorialMarker";

const labels = {
  organicSessions: "自然搜索会话", totalSessions: "全部会话", organicRegistrations: "自然搜索注册",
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
  if (!all.length) return <p className={s.blank}>暂无统计记录</p>;
  const interval = Math.max(1, Math.ceil(Math.max(...all) / 4));
  const y = (value: number) => 100 - value / interval * 25;
  const active = index ?? daily.reduce((latest, d, i) => d.current[metric] === null ? latest : i, -1);
  const point = daily[active < 0 ? daily.length - 1 : active];
  return <div className={s.chart} onMouseLeave={() => setIndex(null)}>
    <div className={s.legend}>
      <span>本期 {md(point.date)} <b>{fmt(point.current[metric])}</b></span>
      <span>上期 {md(point.previousDate)} <b>{fmt(point.previous[metric])}</b></span>
    </div>
    <div className={s.plot}>
      {[0, 1, 2, 3, 4].map(i => <span key={i} className={s.gridline} style={{top: (4 - i) * 25 + "%"}}><span>{fmt(i * interval)}</span></span>)}
      <svg viewBox="0 0 600 100" preserveAspectRatio="none" aria-hidden="true">
        {(["previous", "current"] as const).map(key => <g key={key} className={s[key]}>
          {daily.map((d, i) => {
            const a = d[key][metric], b = daily[i + 1]?.[key][metric];
            return a == null || b == null ? null : <line key={d.date} x1={100 * i} y1={y(a)} x2={100 * (i + 1)} y2={y(b)} vectorEffect="non-scaling-stroke" />;
          })}
        </g>)}
      </svg>
      {daily.map((d, i) => <button type="button" key={d.date} className={s.day} style={{left: i / 6 * 100 + "%"}}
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

function Traffic({ data }: { data: OverviewReport }) {
  const p = data.window;
  const { metrics, daily } = data.priorTraffic ?? data;
  const range = data.priorTraffic?.range ?? p;
  const cards: Metric[] = ["organicSessions", "totalSessions", "clicks", "impressions"];
  const [metric, setMetric] = useState<Metric>(() => cards.find(key => daily.some(day => day.current[key] !== null)) ?? "organicSessions");
  const end = p.closed < range.end ? p.closed : range.end;
  if (end < range.start) return null;
  const matched = {start:range.start,end};
  const selected = metrics[metric];
  const more = "/?view=analysis&planWeek=" + p.start + (range.start <= end ? "&start=" + range.start + "&end=" + end : "");
  return <section className={s.panel}>
    <div className={s.heading}>
      <h2>流量与转化</h2>
      <Link href={more} className={s.more}>查看趋势 <ArrowRight size={14} aria-hidden="true" /></Link>
    </div>
    <p className={s.range}>{data.priorTraffic && <strong>当前周流量待更新，显示上周 </strong>}{rangeText(matched)}
      {" · "}对比上周同期 {rangeText({ start: shiftDay(matched.start, -7), end: shiftDay(matched.end, -7) })} · 洛杉矶时间
    </p>
    <p className={s.range}>{copy.freshness} · {([
      ["GA4",metrics.organicSessions],["GSC",metrics.clicks],
    ] as const).map(([label,v])=><span key={label}>{label} {v.current===null||!v.range?copy.partial:v.range.end}
      {v.range&&v.current!==null&&(v.range.end<end||v.range.start>range.start)?" · "+copy.partial:""}{" · "}</span>)}
      GSC Web · 关键词 {data.keywords?.range.end||copy.pending}
    </p>
    <div className={s.cards}>
      {cards.map(key => {
        const { current, previous, range } = metrics[key];
        return <button key={key} type="button" aria-pressed={key === metric} onClick={() => setMetric(key)}>
          <span>{labels[key]}</span>
          <strong>{fmt(current)}</strong>
          <small>{current !== null && previous !== null
            ? <Change value={current - previous} base={previous} /> : "缺少完整对比"}</small>
          <small>{range ? rangeText(range) : "暂无数据"}</small>
        </button>;
      })}
    </div>
    <div className={s.heading}>
      <h3>{labels[metric]}</h3>
      <span className={s.sub}>{selected.range ? rangeText(selected.range) : "暂无统计记录"}</span>
    </div>
    <Trend daily={daily} metric={metric} />
    <div className={s.totals}>
      {(["organicRegistrations","totalRegistrations"] as const).map(key =>
        <button key={key} type="button" aria-pressed={key === metric} onClick={() => setMetric(key)}>
          <span>{labels[key]}</span> <b>{fmt(metrics[key].current)}</b>
          <small>{metrics[key].current!==null && metrics[key].previous!==null
            ? <Change value={metrics[key].current-metrics[key].previous} base={metrics[key].previous}/> : "缺少完整对比"}</small>
          {metrics[key].current !== null && metrics[key].range && <small>{rangeText(metrics[key].range)}</small>}
        </button>)}
    </div>
    <p className={s.note}>{selected.range && <>本期 {rangeText(selected.range)} · 上期 {rangeText({start:shiftDay(selected.range.start, -7),end:shiftDay(selected.range.end, -7)})} </>}
      注册人数按所示区间去重，不能逐日相加。缺少完整数据时显示 —。</p>
  </section>;
}

function Queries({ data }: { data: OverviewReport }) {
  const { keywords } = data;
  const [view, setView] = useState<"popular" | "rising" | "falling">("popular");
  const rows = keywords?.[view];
  return <section className={s.panel}>
    <div className={s.heading}>
      <h2>关键词变化</h2>
      <Link href={"/library?collection=observed&sort=clicks&planWeek="+data.window.start} className={s.more}>总词库 <ArrowRight size={14} aria-hidden="true" /></Link>
    </div>
    {!keywords ? <p className={s.blank}>GSC Web · 本期暂无定稿数据</p> : <>
      <p className={s.range}>{rangeText(keywords.range)}{" · "}对比 {rangeText(keywords.previous)} · GSC Web</p>
      <div className={s.tabs}>
        {([["popular","有展示的原词",keywords.count],["rising","点击上升",keywords.risingCount],
          ["falling","点击下降",keywords.fallingCount]] as const).map(([key, label, count]) =>
          <button type="button" key={key} aria-pressed={view === key} onClick={() => setView(key)}>
            <span>{label}</span><strong className={key === "rising" ? s.up : key === "falling" ? s.down : ""}>{fmt(count)}</strong>
          </button>)}
      </div>

      {!rows?.length ? <p className={s.blank}>{keywords.previousCount == null ? "暂无可比原词" : "暂无匹配记录"}</p> :
        <table className={s.table}>
          <thead><tr>{["搜索原词", "点击", "变化", "展示", "平均位置"].map(k => <th key={k} scope="col">{k}</th>)}</tr></thead>
          <tbody>{rows.map(row => {
            const params = new URLSearchParams({mode:"research", scope:"all", q:row.query, exact:"1", country:row.country});
            return <tr key={JSON.stringify([row.country, row.query])}>
              <th scope="row">
                <Link href={"/library?" + params.toString()} prefetch={false} title={row.query}><bdi>{row.query}</bdi></Link>
                <small>{row.market}</small>
              </th>
              <td>{fmt(row.clicks)}</td>
              <td title={"上期 " + fmt(row.previousClicks)}><Change value={row.change} /></td>
              <td>{fmt(row.impressions)}</td>
              <td title={"上期 " + (row.previousPosition?.toFixed(1) ?? "—")}>{row.position.toFixed(1)}</td>
            </tr>;
          })}</tbody>
        </table>}
      <p className={s.note}>按原词和国家统计。涨跌仅比较两期都有记录的原词，每栏显示前 7 条。</p>
    </>}
  </section>;
}

const reconciliationLabels = { binding: "缺少任务编号", receipt: "待回写发布记录", recheck: "待核对排期版本" };

function BlogReadbacks({report}:{report:NonNullable<OverviewReport["blogReadback"]>}) {
  const count=report.rows.length;
  const fresh=report.rows.filter(r=>r.kind==="new").length;
  const checked=new Intl.DateTimeFormat("zh-CN",{timeZone:"Asia/Shanghai",month:"long",day:"numeric",
    hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).format(new Date(report.checkedAt));
  return <details className={s.readbacks}>
    <summary>官网已核实，平台待核对 <strong>{count} 篇</strong>
      <span>新博客 {fresh} · 原页优化 {count-fresh}</span></summary>
    <p className={s.note}>北京时间 {checked} 核对了 CMS 版本、电脑和手机页面、规范网址及站点地图。
      下列版本单独列出，不计入上方统计。请沿原单核对，避免重复发布。</p>
    <ul>{report.rows.map(r=><li key={r.orderId}>
      <div><span>{r.locale} · {r.kind==="new"?"首发":"更新"} {md(r.date)}</span>
        <small>原定 {md(r.planned)} · 独审 {r.score} 分</small></div>
      <div><b dir="auto">{r.query}</b>
        <SeoAnchor dir="ltr" target="_blank" rel="noopener noreferrer" href={r.url}>{r.url} ↗</SeoAnchor></div>
      <div><span>{reconciliationLabels[r.state]}</span>
        <Link prefetch={false} href={planHref(workWeekDateRange(r.planned).start,{stage:"all",record:r.orderId})}>
          {r.orderId} ↗</Link></div>
    </li>)}</ul>
  </details>;
}

function Summary({ data }: { data: OverviewReport }) {
  const { window: p, published } = data;
  return <>
    {data.unavailable.length > 0 && <p role="alert">{data.unavailable.join(" · ")} 读取失败，请重试。</p>}
    {p.closed < p.start && <p role="status">该周还没有完整统计日。</p>}
    <section className={s.channels}>
    {data.editorial?<>
      <div className={s.heading}><h2>{l.plan}</h2><Link className={s.more} href={planHref(p.start)}>总词库 <ArrowRight size={14} aria-hidden="true"/></Link></div>
      <div className={s.lanes}>{channels.map(key=><Link key={key} prefetch={false} href={planHref(p.start,{channel:key,stage:"all"})}>
        <EditorialMarker item={{channel:key,orderId:"",sourceHash:"",proofMissing:false,expired:false,burst:false}}/>
        <strong>{fmt(data.editorial?.byChannel[key]??0)}</strong></Link>)}</div>
      <p className={s.note}>{l.research} {data.editorial.research} · {l.inProgress} {data.editorial.ready} · {l.held} {data.editorial.held} · {l.event} {data.editorial.rapidEvents} / 3 · {l.burst} +{data.editorial.burst}</p>
    </>:<div className={s.heading}><h2>{l.plan}</h2><Link href={planHref(p.start)}>查看排期</Link></div>}
    {p.start<=p.today&&<div className={s.footer}>
      <div className={s.heading}>
        <h2>{data.blogReadback?"平台发布记录":"实际上线"}</h2>
        <Link className={s.more} href={"/work?planWeek=" + p.start}>{l.other} <ArrowRight size={14} aria-hidden="true" /></Link>
      </div>
      <dl>{([["新博客",published?.blogs],["落地页",published?.landings],["原页优化",published?.refresh],["语言版本",published?.languages]] as const)
        .map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{fmt(value)}</dd></div>)}</dl>
      <p className={s.note}>按平台发布回执和网址去重，排期数量单独统计。语言版本单列，草稿、重复回写与补链不算新博客。</p>
      {data.blogReadback&&<BlogReadbacks report={data.blogReadback}/>}
    </div>}
    </section>
    <ClusterSummary week={p.start} primary={data}/>
    {(p.closed>=p.start||data.priorTraffic)&&<div className={s.layout}><Traffic data={data} /><Queries data={data} /></div>}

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
