"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";
import { shiftDay, type DateRange } from "@/lib/seo-date-range";
import type { Metric, OverviewPeriod, OverviewReport } from "@/lib/library-overview";
import { editorialLabels as copy } from "@/lib/editorial-labels";
import { DirectorySelect } from "./DirectorySelect";
import { PageHeader } from "./PageHeader";
import Link from "./AppLink";
import s from "./LibraryOverview.module.css";

const labels = {
  organicSessions: "自然搜索会话", totalSessions: "全部会话", organicRegistrations: "自然搜索注册",
  totalRegistrations: "全部注册", clicks: "GSC 点击", impressions: "GSC 展示",
};
const fmt = (n?: number | null) => n == null ? "—" : n.toLocaleString("zh-CN");
const md = (date: string) => date.slice(5).replace("-", ".");
const rangeText = (range: DateRange) => range.start === range.end ? md(range.start) : md(range.start) + " – " + md(range.end);

function Weeks({ period }: { period: OverviewPeriod }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const go = (week: string) => start(() => router.push("/?planWeek=" + week));
  const options = Array.from({ length: 53 }, (_, i) => shiftDay(period.current, -7 * i));
  if (!options.includes(period.start)) options.push(period.start);
  return <div className={s.week} aria-busy={pending}>
    <button type="button" disabled={pending || period.start < "2000-01-08"} onClick={() => go(shiftDay(period.start, -7))} aria-label="上一周">
      <ChevronLeft size={17} aria-hidden="true" />
    </button>
    <DirectorySelect label="选择周次" value={period.start} disabled={pending} onChange={go}
      className={s.weekPicker} icon={<CalendarDays size={16} aria-hidden="true" />}
      options={options.sort().reverse().map(week => ({
        value: week,
        label: (week === period.current ? "当前周 · " : "") + week.slice(0, 4) + "." + rangeText({start: week, end: shiftDay(week, 6)}),
      }))} />
    <button type="button" disabled={pending || period.start >= period.current} onClick={() => go(shiftDay(period.start, 7))} aria-label="下一周">
      <ChevronRight size={17} aria-hidden="true" />
    </button>
    {period.start !== period.current && <button type="button" className={s.back} disabled={pending} onClick={() => go(period.current)}>返回当前周</button>}
  </div>;
}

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
  const selected = metrics[metric];
  const more = "/?view=analysis&planWeek=" + p.start + (range.start <= end ? "&start=" + range.start + "&end=" + end : "");
  return <section className={s.panel}>
    <div className={s.heading}>
      <h2>流量与转化</h2>
      <Link href={more} className={s.more}>查看趋势 <ArrowRight size={14} aria-hidden="true" /></Link>
    </div>
    <p className={s.range}>{data.priorTraffic && <strong>当前周流量待更新，显示上周 </strong>}{rangeText(range)}
      {" · "}对比 {rangeText({ start: shiftDay(range.start, -7), end: shiftDay(range.end, -7) })} · 洛杉矶时间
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
          {metrics[key].current !== null && metrics[key].range && <small>{rangeText(metrics[key].range)}</small>}
        </button>)}
    </div>
    <p className={s.note}>{selected.range && <>本期 {rangeText(selected.range)} · 上期 {rangeText({start:shiftDay(selected.range.start, -7),end:shiftDay(selected.range.end, -7)})} </>}
      缺少完整数据时显示 —。</p>
  </section>;
}

function Queries({ data }: { data: OverviewReport }) {
  const { keywords } = data;
  const [view, setView] = useState<"popular" | "rising" | "falling">("popular");
  const rows = keywords?.[view];
  return <section className={s.panel}>
    <div className={s.heading}>
      <h2>关键词变化</h2>
      <Link href="/library" className={s.more}>总词库 <ArrowRight size={14} aria-hidden="true" /></Link>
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

function Summary({ data }: { data: OverviewReport }) {
  const { window: p, published } = data;
  return <>
    {data.unavailable.length > 0 && <p role="alert">{data.unavailable.join(" · ")} 读取失败，请重试。</p>}
    {p.closed < p.start && <p role="status">该周还没有完整统计日。</p>}
    <div className={s.layout}><Traffic data={data} /><Queries data={data} /></div>
    <section className={s.footer}>
      <div className={s.heading}>
        <h2>实际上线</h2>
        <Link className={s.more} href={"/work?planWeek=" + p.start}>工作任务 <ArrowRight size={14} aria-hidden="true" /></Link>
      </div>
      <dl>{([["新博客",published?.blogs],["落地页",published?.landings],["原页优化",published?.refresh],["语言版本",published?.languages]] as const)
        .map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{fmt(value)}</dd></div>)}</dl>
      <p className={s.note}>按平台发布回执和网址去重。语言版本单列，草稿、重复回写与补链不算新博客。</p>
    </section>
  </>;
}

export function LibraryOverview({ initialWeek }: { initialWeek?: string }) {
  const url = "/api/seo/library-overview" + (initialWeek ? "?planWeek=" + encodeURIComponent(initialWeek) : "");
  const [result, setResult] = useState<{url: string; data?: OverviewReport}>();
  const [version, retry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    fetch(url, {signal:controller.signal, cache:"no-store", credentials:"same-origin"})
      .then(async response => {
        if (!response.ok) throw Error("read_failed");
        const data = await response.json() as OverviewReport;
        if (!controller.signal.aborted) setResult({url, data});
      })
      .catch(() => { if (!controller.signal.aborted) setResult({url}); });
    return () => controller.abort();
  }, [url, version]);
  const data = result?.url === url ? result.data : undefined;
  return <main className={s.root}>
    <PageHeader active="overview" planWeek={data?.window.start || initialWeek} />
    <div className={s.title}><h1>总览</h1>{data && <Weeks period={data.window} />}</div>
    {data ? <Summary key={data.window.start} data={data} /> : result?.url === url ?
      <p role="alert">读取失败，请重试。 <button type="button" onClick={() => { setResult(undefined); retry(n => n + 1); }}>重试</button>
        {initialWeek && <Link className={s.more} href="/">返回当前周</Link>}</p> :
      <p className={s.blank} role="status">正在读取…</p>}
  </main>;
}
