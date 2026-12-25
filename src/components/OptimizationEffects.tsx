"use client";

import { observationStamp } from "@/lib/reporting-clock";
import { PageLoading } from "./PageLoading";
import { FeedbackButton } from "./FeedbackButton";
import Link from "@/components/AppLink";
import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { useSearchParams } from "next/navigation";
import { ArrowUpRight, ChevronRight, RefreshCw, Search } from "lucide-react";
import { formatCtr, formatDelta, gscDate, gscPeriodEnd, optimizationRange, optimizationTrendDays, optimizationWeekComparison, type OptimizationEffect, type OptimizedEffectVersion } from "@/lib/seo-page-effects";
import { keywordPageRankTitle } from "@/lib/keyword-page-ranking";
import { displayRankPosition } from "@/lib/rank-display";
import type { OptimizedPageRow, OptimizedPagesResponse, OptimizedRankedPageRow } from "@/lib/optimized-page-list";
import { CLUSTER_SITES } from "@/lib/seo-cluster-sites";
import { propertyToday, shiftDay } from "@/lib/seo-date-range";
import type { SeoCountry } from "@/lib/seo";
import { UiSelect } from "./UiSelect";
import { SeoListDateControl, listDateParamKeys, useSeoListDateRange } from "./SeoDateControl";
import { useSeoCountry } from "./useSeoCountry";
import { analyticsUrl, numberText, useSeoRead } from "./useSeoAnalytics";
import styles from "./SeoWorkWorkspace.module.css";
import effects from "./OptimizationEffects.module.css";
import { SeoAnchor } from "@/components/SeoAnchor";
import { SeoTablePagination } from "./SeoTablePagination";


type GaDay = { date: string; sessions: number | null; registrations: number | null };
type Metric = keyof typeof labels;
const labels = {
  clicks: "Google 点击", impressions: "Google 曝光", ctr: "点击率", position: "平均排名",
  sessions: "自然搜索访问", registrations: "可归属注册",
} as const;
const metrics = Object.keys(labels) as Metric[];
const seriesColors: Record<Metric, string> = {
  clicks: "#2563eb", impressions: "#047857", ctr: "#a14d0c", position: "#7c3aed", sessions: "#036b82", registrations: "#be185d",
};
const axisFor = (metric: Metric) => metric === "ctr" ? "percent" : metric === "position" ? "rank" : "count";
const axisLabels = { count: "次数", percent: "点击率", rank: "排名" };
const sites = [{ value: "flatkey.ai", label: "Flatkey" }, ...CLUSTER_SITES.map(site => ({ value: site.domain, label: site.name }))];
const siteName = (domain: string) => sites.find(site => site.value === domain)?.label ?? domain;
function effectHref(country: SeoCountry, params: Pick<URLSearchParams, "get">, id?: string) {
  const query = new URLSearchParams();
  if (id) query.set("publication", id);
  if (country !== "all") query.set("country", country);
  for (const key of [...listDateParamKeys, "site", "q", "listPage"]) {
    const value = params.get(key);
    if (value) query.set(key, value);
  }
  return "/optimization-effects" + (query.size ? "?" + query : "");
}
function updateOptimizationParams(changes: Record<string, string | null>, replace = false) {
  const query = new URLSearchParams(location.search);
  for (const [key, value] of Object.entries(changes)) {
    if (value) query.set(key, value);
    else query.delete(key);
  }
  const url = location.pathname + (query.size ? "?" + query : "") + location.hash;
  if (replace) history.replaceState(null, "", url);
  else history.pushState(null, "", url);
}
const dateLabel = (date: string) => date.length === 10 ? date : observationStamp(date);
const isGaMetric = (metric: Metric): metric is "sessions" | "registrations" => metric === "sessions" || metric === "registrations";

function OptimizationTrend({ series, gaDays, launchDay }: { series: OptimizationEffect["series"]; gaDays: GaDay[]; launchDay: string }) {
  const element = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(metrics);
  const [failed, setFailed] = useState(false);
  const days = useMemo(() => optimizationTrendDays(series, gaDays, launchDay), [series, gaDays, launchDay]);
  const hasData = (key: Metric) => days.some(row => row[key] != null);
  const visibleLabels = visible.filter(hasData).map(key => labels[key]);

  useEffect(() => {
    const target = element.current;
    if (!target) return;
    const data = visible.map(key => ({ key, values: days.map(day => day[key]) }))
      .filter(line => line.values.some(value => value !== null));
    if (!data.length) return;
    const axes = (["count", "percent", "rank"] as const).filter(axis => data.some(line => axisFor(line.key) === axis));
    let disposed = false, chart: ReturnType<typeof import("@/lib/charts")["init"]> | undefined, observer: ResizeObserver | undefined;
    void import("@/lib/charts").then(({ init }) => {
      if (disposed) return;
      chart = init(target);
      chart.setOption({
        animation: false,
        tooltip: { trigger: "axis", confine: true, renderMode: "richText" },
        grid: { left: 48, right: axes.length === 3 ? 84 : axes.length === 2 ? 52 : 20, top: 36, bottom: 32 },
        xAxis: { type: "category", data: days.map(day => day.date), axisTick: { show: false },
          axisLabel: { hideOverlap: true, formatter: (date: string) => date.slice(5) }, axisLine: { lineStyle: { color: "#dce4ef" } } },
        yAxis: axes.map((axis, index) => ({
          type: "value", name: axisLabels[axis], position: index ? "right" : "left", offset: index > 1 ? 43 : 0,
          min: axis === "rank" ? 1 : 0, inverse: axis === "rank", minInterval: axis === "percent" ? undefined : 1,
          axisLabel: axis === "percent" ? { formatter: (value: number) => `${+(value * 100).toFixed(2)}%` } : undefined,
          splitLine: { show: index === 0, lineStyle: { color: "#edf1f6" } },
        })),
        series: data.map(({ key, values }, index) => ({
          name: labels[key], type: "line", data: values, yAxisIndex: axes.indexOf(axisFor(key)),
          connectNulls: false, symbolSize: 5, lineStyle: { color: seriesColors[key], width: 2 }, itemStyle: { color: seriesColors[key] },
          tooltip: { valueFormatter: (value: unknown) => typeof value === "number" ? key === "ctr" ? formatCtr(value) : key === "position" ? value.toFixed(2) : numberText(value) : "—" },
          ...(!index && days.some(day => day.date === launchDay) ? { markLine: { silent: true, symbol: "none",
            label: { formatter: "优化", color: "#52647b" }, lineStyle: { color: "#64748b", type: "dashed" }, data: [{ xAxis: launchDay }] } } : {}),
        })),
      });
      setFailed(false);
      observer = new ResizeObserver(() => chart?.resize());
      observer.observe(target);
    }).catch(() => { if (!disposed) setFailed(true); });
    return () => { disposed = true; observer?.disconnect(); chart?.dispose(); };
  }, [days, launchDay, visible]);

  return <section className={effects.panel} aria-labelledby="optimization-trend">
    <h2 id="optimization-trend">每日趋势</h2>
    <p className={effects.note}>优化日 {launchDay}{days.length ? ` · 数据从 ${days[0].date} 开始` : ""}</p>
    <div className={effects.legend} role="group" aria-label="筛选趋势指标">
      {metrics.map(key => <button type="button" key={key} aria-pressed={visible.includes(key)}
        title={hasData(key) ? undefined : "暂无日数据"} style={{ "--line-color": seriesColors[key] } as CSSProperties}
        onClick={() => setVisible(current => current.includes(key) ? current.filter(item => item !== key) : metrics.filter(item => item === key || current.includes(item)))}>
        <span aria-hidden="true" />{labels[key]}
      </button>)}
    </div>
    {visibleLabels.length ? <div className={effects.chart} ref={element} role="img" aria-label={`每日趋势：${visibleLabels.join("、")}`} />
      : <p className={effects.note}>{visible.length ? "所选指标暂无日数据。" : "请选择要查看的指标。"}</p>}
    {failed ? <p className={effects.note} role="status">图表暂时无法加载。</p> : null}
  </section>;
}

function EffectComparison({ page, optimizedAt, country }: { page: OptimizedPageRow["page"]; optimizedAt: string; country: SeoCountry }) {
  const stamp = optimizedAt.length === 10 ? optimizedAt + "T20:00:00Z" : optimizedAt;
  const timezone = CLUSTER_SITES.find(site => site.domain === page.site)?.ga4TimeZone ?? "America/Los_Angeles";
  const gaToday = propertyToday(timezone);
  const gaDay = new Intl.DateTimeFormat("en-CA", { timeZone: timezone }).format(new Date(stamp));
  const gscDay = gscDate(new Date(stamp));
  const maxEnd = shiftDay(gscDay, 90), latest = gscPeriodEnd(new Date());
  const range = optimizationRange(stamp, latest < maxEnd ? latest : maxEnd);
  const result = useSeoRead<{ pageDaily: GaDay[]; optimizationEffect: OptimizationEffect }>(
    range.start <= range.end ? analyticsUrl(range, [page.url], country, page.site) + "&pageDaily=1&effectAt=" + encodeURIComponent(stamp) : null,
  );
  if (result.error) return <div className={effects.panel} role="alert"><p>{result.error}</p><FeedbackButton type="button" className={styles.secondary} onClick={result.retry} pending={result.pending} pendingLabel="正在读取…">重试</FeedbackButton></div>;
  if (!result.data) return <p className={effects.panel} role="status">{range.start <= range.end ? "正在读取页面数据…" : "暂无完整日期的数据。"}</p>;
  const { pageDaily, optimizationEffect: { series, launchDay } } = result.data;
  const gaDays = pageDaily.filter(day => day.date < gaToday);
  const value = (key: Metric, number: number | null | undefined) => key === "ctr" ? formatCtr(number)
    : key === "position" ? displayRankPosition(number) : numberText(number);
  return <>
    <section className={effects.panel} aria-labelledby="optimization-comparison">
      <h2 id="optimization-comparison">优化前后对比</h2>
      <p className={effects.note}>在优化前后各 7 天内配对同一星期几的数据，跳过优化当天。注册按日去重后加总。</p>
      <div className={effects.tableScroll}><table className={effects.table}>
        <thead><tr><th scope="col">指标</th><th scope="col">优化前 7 天</th><th scope="col">优化后 7 天</th><th scope="col">变化</th></tr></thead>
        <tbody>{metrics.map(key => {
          const ga = isGaMetric(key);
          const days = ga ? gaDays.map(day => ({ date: day.date, value: day[key] }))
            : series.map(day => ({ date: day.date, value: day[key], weight: key === "ctr" || key === "position" ? day.impressions : undefined }));
          const { beforeValue, afterValue, paired, beforeDays, afterDays } = optimizationWeekComparison(days, ga ? gaDay : launchDay);
          const change = !paired || beforeValue == null || afterValue == null ? null : (afterValue - beforeValue) * (key === "ctr" ? 100 : 1);
          return <tr key={key}><th scope="row">{labels[key]}</th>
            <td>{value(key, beforeValue)}{beforeDays > 0 && beforeDays < 7 ? <small>{beforeDays}/7 天</small> : null}</td>
            <td>{value(key, afterValue)}{afterDays > 0 && afterDays < 7 ? <small>{afterDays}/7 天</small> : null}</td>
            <td>{change == null ? "—" : formatDelta(change) + (key === "ctr" ? " 个百分点" : key === "position" ? " 位" : "")}</td></tr>;
        })}</tbody>
      </table></div>
    </section>
    <OptimizationTrend series={series} gaDays={gaDays} launchDay={launchDay} />
  </>;
}

function PageEffectDetail({ page, version, country }: { page: OptimizedPageRow["page"]; version: OptimizedEffectVersion; country: SeoCountry }) {
  return version.date ? <EffectComparison key={`${version.id}:${country}`} page={page} optimizedAt={version.date} country={country} />
    : <p className={effects.panel}>这条记录缺少优化日期，暂时无法计算前后变化。</p>;
}

const localeNames: Record<string, string> = {
  en: "英语", es: "西班牙语", fr: "法语", de: "德语", ja: "日语", zh: "中文",
  pt: "葡萄牙语", vi: "越南语", id: "印尼语", ru: "俄语",
};

function pageLocale(page: OptimizedPageRow["page"]) {
  const segment = new URL(page.url).pathname.split("/")[1]?.toLowerCase().split("-")[0];
  if (Object.hasOwn(localeNames, segment)) return localeNames[segment];
  return page.site === "flatkey.ai" ? "英语" : null;
}

function EffectList({ rows, country, params }: {
  rows: OptimizedRankedPageRow[]; country: SeoCountry; params: Pick<URLSearchParams, "get">;
}) {
  return <table className={effects.pages} aria-label="已优化页面">
    <colgroup><col /><col className={effects.siteCol} /><col className={effects.wordCol} />
      <col className={effects.rankCol} /><col className={effects.timeCol} /><col className={effects.actionCol} /></colgroup>
    <thead><tr>{["页面", "站点 / 语言", "目标关键词", "排名", "优化时间", "操作"].map(label =>
      <th scope="col" key={label}>{label}</th>)}</tr></thead>
    <tbody>{rows.map(({ page, version, binding, ranking }) => {
      const language = pageLocale(page);
      const [date, time] = version.date ? dateLabel(version.date).split(" ") : [];
      const word = ranking?.binding ?? binding;
      const href = effectHref(country, params, version.id);
      return <tr key={page.url}>
        <td className={effects.rowPage}>
          <Link className={effects.name} title={page.title} href={href} prefetch={false}>{page.title}</Link>
          <SeoAnchor className={effects.address} href={page.url} title={page.url} target="_blank" rel="noreferrer">
            <span>{page.url.replace(/^https?:\/\/[^/]+/, "") || "/"}</span><ArrowUpRight size={13} aria-hidden />
          </SeoAnchor>
        </td>
        <td className={effects.site}>{siteName(page.site)}{language && <small>{language}</small>}</td>
        <td className={effects.word} data-label="目标关键词">
          {word ? <div><span title={word.keyword}>{word.keyword}</span><small>{word.country}</small></div> : <span className={effects.dim}>未绑定</span>}
        </td>
        <td className={effects.position} data-label="排名" title={keywordPageRankTitle(ranking)}>
          {ranking ? <div><strong>{ranking.source === "serp" ? "第 " + displayRankPosition(ranking.position) + " 名" : "均位 " + displayRankPosition(ranking.position)}</strong>
            <small>{ranking.source === "serp" ? "SERP" : "GSC"}</small></div>
            : <span className={effects.dim}>{word ? "暂无数据" : "—"}</span>}
        </td>
        <td className={effects.date} data-label="优化时间">{date ? <time dateTime={version.date!} title={time?"洛杉矶时间":"来源日期"}>{date}{time && <small>{time}</small>}</time> : "待核实"}</td>
        <td className={effects.action}><Link className={effects.open} href={href} prefetch={false} aria-label={"查看详情 · " + page.title}>查看详情<ChevronRight size={15} aria-hidden /></Link></td>
      </tr>;
    })}</tbody>
  </table>;
}

export function OptimizationEffects() {
  const params = useSearchParams();
  const time = useSeoListDateRange();
  const [country] = useSeoCountry();
  const savedSearch = (params.get("q") ?? "").slice(0, 200);
  const [searchDraft, setSearchDraft] = useState({ from: savedSearch, value: savedSearch });
  const query = searchDraft.from === savedSearch ? searchDraft.value : savedSearch;
  const site = sites.some(option => option.value === params.get("site")) ? params.get("site")! : "all";
  const selected = params.get("publication");
  const selectedPage = params.get("page");
  const detail = selected || selectedPage;
  const listPage = params.get("listPage") ?? "";
  const request = new URLSearchParams();
  if (selected) request.set("publication", selected);
  else if (selectedPage) request.set("pageUrl", selectedPage);
  else {
    if (country !== "all") request.set("country", country);
    if (/^[1-9]\d{0,8}$/.test(listPage)) request.set("page", listPage);
    if (savedSearch.trim()) request.set("q", savedSearch.trim());
    if (site !== "all") request.set("site", site);
    if (time.range) {
      request.set("start", time.range.start);
      request.set("end", time.range.end);
    }
  }
  const result = useSeoRead<OptimizedPagesResponse>(`/api/seo/optimized-pages${request.size ? "?" + request : ""}`, { keepPreviousData: !detail, showFeedback: false });
  const visible = result.data ?? (detail ? null : result.previousData);
  const list = visible?.view === "list" ? visible : null;
  const changing = Boolean(query !== savedSearch || result.previousData);
  const item = result.data?.view === "detail" ? result.data.item : null;
  useEffect(() => {
    if (detail || query === savedSearch) return;
    const timer = setTimeout(() => updateOptimizationParams({ q: query, listPage: null }, true), 300);
    return () => clearTimeout(timer);
  }, [detail, query, savedSearch]);
  const listDate = { ...time, apply: (...args: Parameters<typeof time.apply>) => {
    time.apply(...args);
    updateOptimizationParams({ listPage: null }, true);
  } };
  return <div className={effects.workspace}>
    <div className={effects.header}><h1>优化效果</h1><div className={styles.toolbarActions}>
      {detail ? <Link className={styles.secondary} href={effectHref(country, params)}>返回优化页面列表</Link> : <Link className={styles.secondary} href="/pages">页面优化</Link>}
      <FeedbackButton type="button" className={styles.secondary} onClick={result.retry} pending={result.pending} pendingLabel="正在刷新…"><RefreshCw size={14} aria-hidden="true" />刷新</FeedbackButton>
    </div></div>
    {result.data?.partial ? <p className={effects.panel} role="status">部分优化记录暂时无法读取。</p> : null}
    {detail ? result.error ? <p className={effects.panel} role="alert">{result.error}</p>
      : !result.data ? <PageLoading label="正在读取优化详情…" />
      : item ? <PageEffectDetail page={item.page} version={item.version} country={country} />
      : <p className={effects.panel}>找不到这条优化记录。</p>
      : <section className={effects.panel} aria-labelledby="optimized-pages-title">
            <div className={effects.listHeading}><h2 id="optimized-pages-title">已优化页面</h2>{list ? <span>{list.total} 个页面</span> : null}</div>
            <div className={effects.filters}>
              <label className={effects.search}><Search size={17} aria-hidden="true" /><input aria-label="搜索已优化页面" placeholder="搜索页面标题或链接" maxLength={200} value={query} onChange={event => setSearchDraft({ from: savedSearch, value: event.target.value })} /></label>
              <UiSelect aria-label="优化站点" value={site} onChange={value => updateOptimizationParams({ site: value === "all" ? null : value, listPage: null })} options={[{ value: "all", label: "全部站点" }, ...sites]} />
              <SeoListDateControl value={listDate} />
            </div>
            {result.error ? <p role="alert">{result.error}</p>
              : !list ? <PageLoading label="正在读取已优化页面…" />
              : list.rows.length ? <div inert={changing} aria-busy={result.pending || changing || undefined}>
                <EffectList rows={list.rows} country={country} params={params} />
              </div> : <p className={effects.note}>{savedSearch.trim() || site !== "all" || time.range ? "没有匹配的页面。" : "暂无已优化页面。"}</p>}
            {list && !changing ? <SeoTablePagination pagination={list} onPage={page => updateOptimizationParams({ listPage: page === 1 ? null : String(page) })} /> : null}
          </section>}
  </div>;
}
