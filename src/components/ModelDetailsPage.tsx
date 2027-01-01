"use client";

import { useState } from "react";
import type { ModelDetail, ModelDetails } from "@/lib/model-details";
import Link from "./AppLink";
import { SeoAnchor } from "./SeoAnchor";
import { PageHeader } from "./PageHeader";
import { UiSelect } from "./UiSelect";
import { useSeoRead } from "./useSeoAnalytics";
import s from "./PlatformKnowledgePage.module.css";
import styles from "./ModelDetailsPage.module.css";

const copy = {
  native: "GSC 整段周期导出的页面合计",
  daily: "下方明细列出单独每日数据中缺失的日期",
  absent: "整段周期导出中未列出该网址",
  conflict: "整段周期导出与完整每日合计不一致，对比已暂停",
  latest: "最近一次工作台上线前后的补充对比",
  caveat: "GSC 整段周期数据仅为观测到的变化，多次发布时间重叠，无法归因于单一改动",
  "note": "按已核实发布日前后等长的 7、14、28 天窗口，对比该页面的 GSC 点击与展示，不含发布当天，日期以洛杉矶时间为准。",
  "noChange": "无匹配的发布记录",
  "noDate": "无已核实发布日期，无法对比",
  "noSummary": "无版本匹配的变更摘要",
  "missing": "缺少每日 GSC 报告",
  "incomplete": "报告中缺少该 URL 行",
  "pending": "该日期尚未结算",
  "overlap": "对比期内存在其他发布",
  "noWorkflow": "无法读取工作流",
  "noSearch": "无法读取搜索数据",
  "noInventory": "无法读取 URL 清单",
  "gap": "证据来源不可用",
  "workbench": "已恢复完整 Playground，包含提示词编辑、参数、请求预览、输出以及同一模型的六个场景链接。",
  "verified": "桌面端与移动端已核验",
  "evidence": "发布运行记录",
  "review": "最近核验日期"
};
const gaps = {
  production_readback: "缺少生产环境回读", reviewed_detail_revision: "缺少已复核修订版",
  officialVersion: "官方版本", pricing: "定价", capabilities: "能力", limits: "限制", releaseDate: "发布日期",
  dedicatedMedia: "专属图片和视频素材",
};
const progress = {
  review: "部分核验（证据缺失）",
  unknown: "执行情况未核实", pending: "待处理", active: "处理中", blocked: "受阻",
  published: "已上线待核验", verified: "上线已核验",
};
const traffic = { monitor: "有浏览或点击", visibility: "有展示，零点击", verify_coverage: "待核对覆盖" };
const languages: Record<string, string> = {
  en: "英语", es: "西班牙语", pt: "葡萄牙语", zh: "中文", ja: "日语", de: "德语",
  fr: "法语", ru: "俄语", id: "印尼语", vi: "越南语",
};
const pageSize = 20;
const delta = (n: number) => n > 0 ? "+" + n : String(n);
type Effect = ModelDetail["effects"][number];

function rate(clicks: number, impressions: number) {
  return impressions ? (100 * clicks / impressions).toFixed(2) + "%" : "—";
}

function WindowDetails({ effect }: { effect: Effect }) {
  const { before, after, overlap } = effect;
  const missing = [before, after].some(period => !period.totals &&
    (period.gaps.missing.length || period.gaps.incomplete.length || period.conflict));
  return <details className={styles.period}>
    <summary>
      <b>{effect.days} 天</b>
      {before.totals && after.totals ? <span>点击 {delta(after.totals.clicks - before.totals.clicks)} · 展示 {delta(after.totals.impressions - before.totals.impressions)}</span>
        : <span className={styles.gap}>{after.gaps.pending.length ? "观察期未满 · " + after.end : missing || before.absent || after.absent ? "缺少数据" : "—"}</span>}
      {!!overlap.length && <span className={styles.gap}>发布重叠</span>}
    </summary>
    {([["上线前", before], ["上线后", after]] as const).map(([label, period]) =>
      <div key={label} className={styles.range}>
        <strong>{label} {period.start} 至 {period.end}</strong>
        {period.conflict && <span className={styles.gap}>{copy.conflict}</span>}
        {period.absent && <span className={styles.gap}>{copy.absent}</span>}
        {period.native && period.totals && <span>{copy.native}</span>}
        {period.totals && <>
          <span>点击 {period.totals.clicks} · 展示 {period.totals.impressions}</span>
          <span>点击率 {rate(period.totals.clicks, period.totals.impressions)} · 平均排名 {period.position?.toFixed(2) ?? "—"}</span>
        </>}
        {period.native && !!(period.gaps.missing.length || period.gaps.incomplete.length) && <span>{copy.daily}</span>}
        {(["missing", "incomplete", "pending"] as const).map(key => period.gaps[key].length > 0 &&
          <span key={key} className={styles.gap}>{copy[key]} · {period.gaps[key].join("、")}</span>)}
      </div>)}
    {!!overlap.length && <span className={styles.gap}>{copy.overlap} · {overlap.join("、")}</span>}
  </details>;
}

function qualityState(item: ModelDetail) {
  if (!item.quality?.check) return "unknown";
  return item.quality.check.issues.length ? "issues" : "passed";
}

const qualityLabels = { unknown: "待检查", issues: "需修复", passed: "页面检查通过" };
function qualityCoverage(pages: ModelDetail[]) {
  const listed=pages.filter(p=>p.quality?.listed);
  const checked=listed.filter(p=>p.quality?.check).length;
  const outside=pages.filter(p=>p.quality?.listed===false);
  const checkedOutside=outside.filter(p=>p.quality?.check).length;
  return "站点地图内已检查 "+checked+"/"+listed.length+" · 地图外已检查 "+checkedOutside+"/"+outside.length;
}
const qualityIssues: Record<string, string> = {
  fallback_page: "返回模型目录", endpoint_unverified: "核对调用接口",
  series_fallback: "原型号页显示同系列替代型号", missing_model: "核对页面模型标识",
  wrong_canonical: "修复规范地址", wrong_locale: "核对语言与替代链接",
  wrong_example_model: "核对示例型号", missing_h1: "补充页面标题",
  internal_test_in_copy: "移除内部测试记录", upstream_version_in_copy: "移除上游版本信息",
  canonical_mismatch: "修复规范地址", hreflang_mismatch: "修复语言链接",
};

function DetailRow({ item }: { item: ModelDetail }) {
  const { path, language, change, workbench, review } = item;
  const quality = item.quality;
  return <tr>
    <td>
      <SeoAnchor href={"https://flatkey.ai" + path} target="_blank" rel="noopener noreferrer">{path}</SeoAnchor>
      <small>{languages[language]} · {language}</small>
      {quality && <small>{quality.listed ? "站点地图已收录" : "当前站点地图未列出"}</small>}
      <small>浏览 {item.views ?? "—"} · 点击 {item.clicks ?? "—"} · 展示 {item.impressions ?? "—"}</small>
    </td>
    <td>
      <span className={s.badge} data-state={item.progress}>{quality?.revision?.withdrawn ? "已撤回，停止重排" : progress[item.progress]}</span>
      {quality && <>
        <small>{qualityLabels[qualityState(item)]} {quality.check?.checkedAt?.slice(0, 10)}</small>
        {quality.check?.issues.map(key => <small key={key} className={styles.gap}>{qualityIssues[key] ?? key}</small>)}
        {quality.revision && <small>详情 MCP 第 {quality.revision.revision} 版 · {quality.revision.documentHash.slice(0, 12)}</small>}
      </>}
      {review && <><small>{copy.review} {review.checkedAt.slice(0, 10)}</small>
        <small className={styles.gap}>{review.gaps.map(key => gaps[key]).join("、")}</small></>}
      {item.taskId && <Link href={"/work/" + encodeURIComponent(item.taskId)}>查看任务</Link>}
      {quality?.originalTaskId && quality.originalTaskId !== item.taskId &&
        <Link href={"/work/" + encodeURIComponent(quality.originalTaskId)}>查看模型原任务</Link>}
    </td>
    <td>{change ? <>
      <strong>{workbench ? copy.workbench : change.summary || copy.noSummary}</strong>
      <small>上线 {change.day} · {item.verified ? "已核验" : "待核验"}</small>
      <small>版本 {change.version}</small>
      {workbench ? <><small>{copy.verified}</small>
        <SeoAnchor href={"https://github.com/solvea-plg/flatkey/actions/runs/" + workbench.release.run}
          target="_blank" rel="noopener noreferrer">{copy.evidence} {change.id}</SeoAnchor></> : <small>发布记录 {change.id}</small>}
    </> : <span className={styles.gap}>{copy.noChange}</span>}</td>
    <td>{!!item.latestEffects.length && <>
        <small>{copy.latest}</small>
        {item.latestEffects.map(effect => <WindowDetails key={effect.days} effect={effect}/>)}
      </>}
      {workbench && workbench.baseline.version !== workbench.release.version &&
      <small>基准为原始素材发布版本 {workbench.baseline.version}</small>}
      {item.effects.length ? item.effects.map(effect => <WindowDetails key={effect.days} effect={effect}/>) :
      <span className={styles.gap}>{copy.noDate}</span>}
      {item.history.map(previous => <details className={styles.history} key={previous.change.id + previous.change.publishedAt}>
        <summary>历史版本 · {previous.change.day} · {previous.change.version}</summary>
        <small>{previous.workbench ? copy.workbench : previous.change.summary || copy.noSummary}</small>
        {previous.latestEffects.length > 0 && <small>{copy.latest}</small>}
        {previous.latestEffects.map(effect => <WindowDetails key={effect.days} effect={effect}/>)}
        {previous.workbench && previous.workbench.baseline.version !== previous.workbench.release.version &&
          <small>基准为原始素材发布版本 {previous.workbench.baseline.version}</small>}
        {previous.effects.map(effect => <WindowDetails key={effect.days} effect={effect}/>)}
      </details>)}
    </td>
  </tr>;
}

export function ModelDirectory({ data }: { data: ModelDetails }) {
  const [historical, setHistorical] = useState(false);
  const [query, setQuery] = useState("");
  const [language, setLanguage] = useState("");
  const [state, setState] = useState("");
  const [phase, setPhase] = useState("");
  const [quality, setQuality] = useState("");
  const [listing, setListing] = useState("");
  const [page, setPage] = useState(0);
  const term = query.trim().toLowerCase();
  const archivedCount = data.pages.filter(item => item.historical).length;
  const scope = data.pages.filter(item => !!item.historical === historical);
  const matched = scope.filter(item => (!language || item.language === language) &&
    (!phase || item.traffic === phase) && (!quality || qualityState(item) === quality) &&
    (!listing || item.quality?.listed === (listing === "listed")) &&
    [item.path, item.taskId, item.quality?.originalTaskId, item.change?.summary, item.change?.version, item.quality?.revision?.documentHash,
      ...(item.quality?.check?.issues ?? []),
      ...item.history.flatMap(v => [v.change.version, v.change.summary])]
      .some(part => part?.toLowerCase().includes(term)));
  const filtered = matched.filter(item => !state || item.progress === state);
  const total = Math.ceil(filtered.length / pageSize);
  const current = Math.max(0, Math.min(total - 1, page));
  const reset = () => { setQuery(""); setLanguage(""); setState(""); setPhase(""); setQuality(""); setListing(""); setPage(0); };
  const progressFilters = ["", ...Object.keys(progress)].map(id=>({
    id,
    name: id ? progress[id as keyof typeof progress] : "全部",
    count: id ? matched.filter(row=>row.progress===id).length : matched.length,
  }));
  function filterProgress(id:string) {
    setState(id);
    setPage(0);
  }
  return <section className={s.card}>
    {archivedCount > 0 && <div className={s.filters} role="group" aria-label="模型清单">
      <button className={historical ? s.tab : s.tabActive} aria-pressed={!historical}
        onClick={() => { setHistorical(false); reset(); }}>当前清单 <small>{data.pages.length - archivedCount}</small></button>
      <button className={historical ? s.tabActive : s.tab} aria-pressed={historical}
        onClick={() => { setHistorical(true); reset(); }}>历史核验记录 <small>{archivedCount}</small></button>
    </div>}
    {historical && <p className={s.note}>这些网址在存档中有精确匹配的核验记录，当前清单中没有对应网址。</p>}
    <div className={s.filters+" "+styles.progress} role="group" aria-label="优化进度">
      {progressFilters.map(({id,name,count})=><button key={id} aria-pressed={id===state}
        className={id===state?s.tabActive:s.tab} onClick={()=>filterProgress(id)}>
        {name} <b>{count}</b>
      </button>)}
    </div>
    <div className={s.toolbar + " " + styles.filters}>
      <div className={styles.progressSelect}>
        <UiSelect aria-label="优化进度" value={state} onChange={filterProgress}
          options={progressFilters.map(({id,name,count})=>({value:id,label:name+" "+count}))}/>
      </div>
      <input type="search" placeholder="搜索模型、链接、改动或版本" aria-label="搜索模型详情" value={query}
        onChange={e => { setQuery(e.target.value); setPage(0); }}/>
      <UiSelect aria-label="语言" value={language} onChange={value => { setLanguage(value); setPage(0); }}
        options={[{ value: "", label: "全部语言" }, ...Object.entries(languages).map(([value, label]) => ({ value, label }))]}/>
      {data.qualityAt && <UiSelect aria-label="页面质量" value={quality} onChange={value => { setQuality(value); setPage(0); }}
        options={[{ value: "", label: "全部质量状态" }, ...Object.entries(qualityLabels).map(([value, label]) => ({
          value, label: label + " " + scope.filter(item => qualityState(item) === value).length,
        }))]}/>}
      {data.qualityAt && <UiSelect aria-label="站点地图" value={listing} onChange={value => { setListing(value); setPage(0); }}
        options={[{ value: "", label: "全部网址" }, { value: "listed", label: "站点地图内" }, { value: "outside", label: "站点地图外" }]}/>}
      {!historical && <UiSelect aria-label="流量分类" value={phase} onChange={value => { setPhase(value); setPage(0); }}
        options={[{ value: "", label: "全部流量" }, ...Object.entries(traffic).map(([value, label]) => ({
          value, label: label + " " + scope.filter(item => item.traffic === value).length,
        }))]}/>}
      <button onClick={reset}>重置</button>
    </div>
    <div className={s.row}>
      <span className={s.note}>{!historical && data.window ? data.window.start + " 至 " + data.window.end + " · 流量快照 · " : ""}
        — 表示缺少数据，0 表示已核实为零。</span>
      <div className={s.tabs}>
        <span aria-live="polite" className={s.note}>共 {filtered.length} 条{total > 0 && " · 第 " + (current + 1) + " / " + total + " 页"}</span>
        {total > 1 && <>
          <UiSelect aria-label="跳至页码" value={String(current)} onChange={value => setPage(Number(value))}
            options={Array.from({ length: total }, (_, i) => ({ value: String(i), label: "第 " + (i + 1) + " 页" }))}/>
          <button className={s.button} disabled={!current} onClick={() => setPage(current - 1)}>上一页</button>
          <button className={s.button} disabled={current + 1 >= total} onClick={() => setPage(current + 1)}>下一页</button>
        </>}
      </div>
    </div>
    {filtered.length ? <table className={styles.directory} aria-label="各语言模型详情">
      <thead><tr>{["页面与语言", "优化进度", "最近一次实际改动", "上线前后变化"].map(label =>
        <th scope="col" key={label}>{label}</th>)}</tr></thead>
      <tbody>{filtered.slice(current * pageSize, (current + 1) * pageSize).map(item =>
        <DetailRow key={item.path} item={item}/>)}</tbody>
    </table> : <p className={s.empty}>当前条件下没有匹配的页面。</p>}
  </section>;
}

export function ModelDetailsPage() {
  const { data, error, retry } = useSeoRead<ModelDetails>("/api/seo/model-details", { showFeedback: false });
  return <main className={s.root}>
    <PageHeader active="model-details"/>
    <div className={s.canvas}>
      <header className={s.header}>
        <div><h1>模型详情</h1><p>{copy.note}</p>
          {data?.pages.some(page => page.latestEffects.length > 0) && <p>{copy.caveat}</p>}</div>
        <div className={styles.timestamps}>
          {data?.snapshot && <span>流量快照 {data.snapshot}</span>}
          {data?.inventoryAt && <span>网址清单 {data.inventoryAt.slice(0, 10)}</span>}
          {data?.qualityAt && <span>页面检查 {new Date(data.qualityAt).toLocaleString("zh-CN", { timeZone: "Asia/Shanghai" })} · {qualityCoverage(data.pages)}</span>}
          <Link href="/work?channel=models&stage=all">查看模型任务</Link>
        </div>
      </header>
      {data?.unavailable.map(key => <p key={key} className={s.warning}>{copy[key]}</p>)}
      {data ? <ModelDirectory data={data}/> : error ?
        <p className={s.warning}>无法读取模型详情 <button className={s.button} onClick={retry}>重新加载</button></p>
        : <p className={s.empty}>正在读取模型详情…</p>}
    </div>
  </main>;
}
