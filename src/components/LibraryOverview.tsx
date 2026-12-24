"use client";

import { useOverviewRead } from "./useSeoAnalytics";
import { useState } from "react";
import { Weeks } from "./OverviewWeeks";
import { ClusterSummary } from "./ClusterDashboard";
import { ArrowRight } from "lucide-react";
import { shiftDay, type DateRange } from "@/lib/seo-date-range";
import type { Metric, OverviewReport } from "@/lib/library-overview";
import { editorialLabels as copy } from "@/lib/editorial-labels";
import { PageHeader } from "./PageHeader";
import Link from "./AppLink";
import s from "./LibraryOverview.module.css";
import {loopLabels as l} from "@/lib/loop-labels";
import {OverviewRankings} from "./OverviewRankings";
import {planHref} from "./EditorialMarker";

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
    ] as const).map(([label,v])=><span key={label}>{label==="GSC"?" · ":""}{label} {v.current===null||!v.range?copy.partial:v.range.end}
      {v.range&&v.current!==null&&(v.range.end<end||v.range.start>range.start)?" · "+copy.partial:""}</span>)}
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

function Schedule({data}:{data:OverviewReport}) {
  const {window:p,progress:q} = data;
  const plan = (channel:string)=>planHref(p.start,{channel,stage:"all"});
  const work = (action:string)=>"/work?"+new URLSearchParams({planWeek:p.start,stage:"all",search:action});
  const items = [
    ["常规博客",q.regular,"已上线 / 排期",plan("regular")],
    ["热点博客",q.trending,"含模型专题",plan("trending")],
    ["模型优化",q.models,"已验收 / 任务",work("模型验收")],
    ["紧急热点",q.rapid,"已上线 / 排期",plan("rapid_hotspot")],
    ["文章优化",q.refresh,"原页更新 / 排期",plan("refresh")],
    ["外链建设",q.links,"首次纳入 / 周上限","/backlinks?planWeek="+p.start],
    ["废弃页面回收",q.retirement,"410 生效 / 清单"+(q.retirementDay?" · "+md(q.retirementDay):""),"/retirements?tab=410"],
    ["新增工具",q.tools,"已上线 / 周上限",work("新工具")],
  ] as const;
  const checks = [["多语交付",q.delivery],["增长复查",q.growth],["热点验收",q.hotfix]] as const;
  return <section className={s.channels}>
    <div className={s.heading}>
      <h2>{l.plan} <small>已完成 / 总数</small></h2>
      <Link className={s.more} href={planHref(p.start)}>查看排期 <ArrowRight size={14} aria-hidden="true"/></Link>
    </div>
    <div className={s.lanes}>{items.map(([label,item,detail,href])=>
      <Link key={label} prefetch={false} href={href}>
        <span>{label}</span><strong>{fmt(item.done)}<span> / {fmt(item.total)}</span></strong>
        <small>{detail}</small>
      </Link>)}</div>
    <div className={s.checks}>
      {checks.map(([name,item])=>item.total>0 && <span key={name}>{name} {item.done}/{item.total}</span>)}
      {q.ctr && <span>点击率优化（{md(q.ctr.day)}）{q.ctr.done}/{q.ctr.total}</span>}
      {q.checkedAt && <span>博客核验 {new Intl.DateTimeFormat("zh-CN",{timeZone:"Asia/Shanghai",month:"2-digit",day:"2-digit",
        hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).format(new Date(q.checkedAt))} 北京时间</span>}
    </div>
  </section>;
}

function Summary({ data }: { data: OverviewReport }) {
  const { window: p } = data;
  return <>
    {data.unavailable.length > 0 && <p role="alert">{data.unavailable.join(" · ")} 读取失败，请重试。</p>}
    {p.closed < p.start && <p role="status">该周还没有完整统计日。</p>}
    <Schedule data={data}/>
    <ClusterSummary week={p.start} primary={data}/>
    <div className={s.layout}><Traffic data={data} /><OverviewRankings/></div>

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
