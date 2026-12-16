"use client";
import { useRef, useState } from "react";
import Link from "@/components/AppLink";
import { PageHeader } from "@/components/PageHeader";
import workspace from "@/components/SeoWorkspace.module.css";
import styles from "./Collector.module.css";
import WorkflowRecordImport from "@/components/WorkflowRecordImport";
import { PageAuditImportPanel } from "@/components/PageAuditImportPanel";
import { FlatkeyMainTopicForm } from "@/components/FlatkeyMainTopicForm";
import { rankingImportSchema, MAX_IMPORT_BYTES, type RankingImportPayload } from "@/lib/ranking-import";
import { weeklyReportDraftSchema, type WeeklyReportDraftPayload } from "@/lib/weekly-report-draft";
import { collectorRunSchema,type CollectorRunPayload } from "@/lib/collector-runs";
import { sourceSyncSchema, type SourceSyncPayload, type SourceSyncResult } from "@/lib/source-sync";
import { dailySeoTrafficSchema, type DailySeoTrafficPayload } from "@/lib/daily-seo-traffic";
import { dailySeoPageGroupsSchema, type DailySeoPageGroupsPayload } from "@/lib/daily-seo-page-groups";
import {
  parsePublishedTargetRegistration,
  publishedTargetRegistrationActions,
  PublishedTargetRegistrationError,
  submitPublishedTargetRegistration,
  type PublishedTargetRegistrationBatch,
  type PublishedTargetRegistrationResult,
} from "@/lib/published-target-registration-client";

type CollectorPayload=RankingImportPayload|WeeklyReportDraftPayload|CollectorRunPayload|SourceSyncPayload|DailySeoTrafficPayload|DailySeoPageGroupsPayload|PublishedTargetRegistrationBatch;
const isDailySeoPageGroups=(payload:CollectorPayload):payload is DailySeoPageGroupsPayload=>"kind" in payload && payload.kind === "daily-seo-page-groups";
const isDailySeo=(payload:CollectorPayload):payload is DailySeoTrafficPayload=>"kind" in payload && payload.kind === "daily-seo-traffic";
const isDraft=(payload:CollectorPayload):payload is WeeklyReportDraftPayload=>"kind" in payload && payload.kind === "weekly-report-draft";
const isReceipt=(payload:CollectorPayload):payload is CollectorRunPayload=>"kind" in payload && ["SHEETS","GA4","AHREFS"].includes(payload.kind);
const isSource=(payload:CollectorPayload):payload is SourceSyncPayload=>"kind" in payload && payload.kind === "source-sync";
const isPublishedTarget=(payload:CollectorPayload):payload is PublishedTargetRegistrationBatch=>"kind" in payload && payload.kind === "published-target-registration";

const pageGroupNames:Record<string,string>={gpu_compute:"GPU Compute",model_list:"模型列表",model_detail:"模型详情",prompts:"Prompt Library"};
function PageGroupImportPreview({payload}:{payload:DailySeoPageGroupsPayload}) {
  return <><p>网站：{payload.siteDomain} · 页面组自然搜索日报 · 仅 Organic Search</p><ul>{payload.groups.map(group=>{
    const points=[...group.points].sort((a,b)=>a.date.localeCompare(b.date));
    const missing=points.filter(point=>point.totalUsers===null || point.pageViews===null || point.funnel===null).length;
    return <li key={group.key}>{pageGroupNames[group.key]}：{points[0]?.date} — {points.at(-1)?.date} · {points.length} 天{missing?` · ${missing} 天有指标待补采`:""} · 已核对同日注册漏斗 {points.filter(point=>point.funnel!==null).length} 天</li>;
  })}</ul><p>批次：{payload.requestId}。逐日保存去重访客、浏览次数及同日先访问页面组后注册的人数。</p></>;
}

function PublishedTargetImportPreview({ batch, result }: {
  batch: PublishedTargetRegistrationBatch;
  result: PublishedTargetRegistrationResult | null;
}) {
  return <>
    <p>已上线关键词登记 · {batch.rows.length} 项 · 批次 {batch.requestId}</p>
    <ul>{(result?.targets ?? batch.rows).map(row => {
      const change = result?.changes.find(item => item.keyword === row.keyword && item.pageUrl === row.pageUrl && item.country === row.country);
      return <li key={JSON.stringify([row.siteDomain, row.keyword, row.country, row.pageUrl])}>
        <strong>{row.keyword}</strong> · {row.country} / {row.language} · {row.pageUrl}
        {change ? <> · {publishedTargetRegistrationActions[change.action]}</> : null}
        {result?.status === "APPLIED" && "keywordId" in row && typeof row.keywordId === "string" ? <> · 原词 ID <code>{row.keywordId}</code></> : null}
      </li>;
    })}</ul>
  </>;
}

// Collector-only file intake. Kept out of the daily dashboard navigation.
export default function CollectorPage() {
  const [payload,setPayload]=useState<CollectorPayload|null>(null),[message,setMessage]=useState(""),[busy,setBusy]=useState(false),[rawText,setRawText]=useState("");
  const [filename, setFilename] = useState("");
  const [sourcePreview,setSourcePreview]=useState<SourceSyncResult|null>(null);
  const [registrationResult, setRegistrationResult] = useState<PublishedTargetRegistrationResult | null>(null);
  const registrationInFlight = useRef(false);
  const dailyPoints=payload&&isDailySeo(payload)?[...payload.points].sort((a,b)=>a.date.localeCompare(b.date)):[];
  const missingDailyPoints=dailyPoints.filter(point=>point.newUsers===null || point.newRegistrations===null).length;
  function preview(source:string) {
    setPayload(null);setMessage("");setSourcePreview(null);setRegistrationResult(null);
    try {
      if(new TextEncoder().encode(source).byteLength>MAX_IMPORT_BYTES)throw new Error("内容超过2MB，请分批导入");
      const raw=JSON.parse(source);
      if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error("请提供包含采集数据的 JSON 对象。");
      if (raw?.kind === "published-target-registration") {
        setPayload(parsePublishedTargetRegistration(raw));
        return;
      }
      const result=raw.kind === "daily-seo-page-groups" ? dailySeoPageGroupsSchema.safeParse(raw) : raw.kind === "daily-seo-traffic" ? dailySeoTrafficSchema.safeParse(raw) : raw.kind === "source-sync" ? sourceSyncSchema.safeParse({...raw,action:"preview",expectedStateHash:undefined}) : raw.kind === "weekly-report-draft" ? weeklyReportDraftSchema.safeParse(raw) : ["SHEETS","GA4","AHREFS"].includes(raw.kind)?collectorRunSchema.safeParse(raw):rankingImportSchema.safeParse(raw);
      if(result.success && isSource(result.data) && (result.data.rows.length < 1 || result.data.rows.length > 30))throw new Error("来源同步每批 1–30 行");
      if(!result.success)throw new Error(result.error.issues.map(issue=>issue.message).slice(0,3).join("；"));setPayload(result.data);
    }catch(error){setMessage(error instanceof SyntaxError ? "无法解析 JSON，请检查内容格式。" : error instanceof Error?error.message:"数据格式无效");}
  }
  async function load(file?: File) {
    if (!file || busy) return;
    setBusy(true);
    setRawText(""); setFilename(file.name);
    setPayload(null); setMessage("正在读取文件…"); setSourcePreview(null); setRegistrationResult(null);
    try {
      if (file.size > MAX_IMPORT_BYTES) throw new Error("文件超过 2 MB，请分批导入");
      preview(await file.text());
    } catch { setMessage("文件读取失败，请重新选择。"); }
    finally { setBusy(false); }
  }
  async function registerPublishedTarget(batch: PublishedTargetRegistrationBatch) {
    if (registrationInFlight.current || registrationResult?.status === "APPLIED") return;
    registrationInFlight.current = true;
    setBusy(true);
    setMessage("");
    try {
      const result = await submitPublishedTargetRegistration(batch, registrationResult);
      setRegistrationResult(result);
      setMessage(result.status === "PREVIEW"
        ? `登记预览完成 · ${result.targets.length} 项 · 请核对原词、市场和原页后确认`
        : `${result.replay ? "原批次已登记并重新读回" : "已登记并读回"} · ${result.targets.length} 项`);
    } catch (error) {
      if (error instanceof PublishedTargetRegistrationError && error.code === "state_changed") setRegistrationResult(null);
      setMessage(error instanceof TypeError
        ? "登记请求连接中断，请保留当前页面及原文件，重试同一批次"
        : error instanceof Error ? error.message : "登记结果未确认，请保留原文件和预览，重试同一批次");
    } finally {
      registrationInFlight.current = false;
      setBusy(false);
    }
  }
  async function apply() {
    if(!payload || busy)return;
    if (isPublishedTarget(payload)) return registerPublishedTarget(payload);
    setBusy(true);setMessage("");
    const sourceAction=sourcePreview?"apply":"preview";
    const body=isSource(payload)?{...payload,action:sourceAction,expectedStateHash:sourcePreview?.stateHash}:payload;
    try {const response=await fetch(isDailySeoPageGroups(payload)?"/api/traffic/daily/groups":isDailySeo(payload)?"/api/traffic/daily":isSource(payload)?"/api/keywords/source-sync":isDraft(payload)?"/api/weekly-report/draft":isReceipt(payload)?"/api/collectors/runs":"/api/seo/import",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});
      const result=await response.json();if(!response.ok)throw new Error(result.message??"导入失败");
      if(isDailySeoPageGroups(payload) && (result.kind!=="daily-seo-page-groups" || result.requestId!==payload.requestId || result.imported!==payload.groups.reduce((count,group)=>count+group.points.length,0) || typeof result.duplicate!=="boolean"))throw new Error("页面组自然搜索日报回执不完整，请保留原文件重试");
      if(isDailySeo(payload) && (result.kind!=="daily-seo-traffic" || result.requestId!==payload.requestId || !Number.isInteger(result.imported) || result.imported<0 || typeof result.duplicate!=="boolean"))throw new Error("自然搜索日报导入回执不完整，请保留原文件重试");
      if(isSource(payload)) {
        if(result.kind!=="source-sync"||result.requestId!==payload.requestId||result.sourceId!==payload.sourceId||result.action!==sourceAction||!/^[a-f0-9]{64}$/.test(result.stateHash))throw new Error("来源同步回执不匹配，请重新预览");
        if(sourceAction==="preview"){setSourcePreview(result);setMessage(`来源预览完成 · 变更 ${result.sourceSummary.changedRows} 行 · 未变 ${result.sourceSummary.unchangedRows} 行`);return;}
      }
      setMessage(isDailySeoPageGroups(payload)?`页面组自然搜索日报${result.duplicate?"已保存，本次未重复写入":"导入完成"} · ${result.imported} 条页面组日记录`:isDailySeo(payload)?`自然搜索日报${result.duplicate?"已保存，本次未重复写入":"导入完成"} · ${result.imported} 天`:isReceipt(payload)?`采集回执已保存 · ${result.status}`:`${result.duplicate?isDraft(payload)?"已有相同或更新的数据，未覆盖":"该批已导入，未重复写入":"导入完成"} · ${result.imported} 条`);setPayload(null);setRawText("");setFilename("");setSourcePreview(null);
    } catch(error){setSourcePreview(null);setMessage(error instanceof Error?error.message:"导入失败");}finally{setBusy(false);}
  }
  return <main className={workspace.shell}>
    <PageHeader active="manage" />
    <div className={workspace.titleRow}><h1 className={workspace.title}>采集数据导入</h1><Link className="ui-button" href="/credentials">返回接入凭证</Link></div>
    <div className={styles.content}>
    <section className="dailyPanel" aria-labelledby="collector-heading">
      <h2 id="collector-heading">采集记录</h2>
      <p>选择已核对的 JSON 文件或粘贴数据，单批最多 2 MB。预览后可使用当前登录会话保存。</p>
      <input type="file" aria-label="选择采集JSON文件" accept="application/json,.json" disabled={busy}
        onChange={event => { const file = event.currentTarget.files?.[0]; event.currentTarget.value = ""; void load(file); }} />
      {filename && <p className={styles.file}>当前文件 · {filename}</p>}
      <details><summary>粘贴采集JSON</summary>
        <textarea aria-label="粘贴采集JSON" value={rawText} disabled={busy} spellCheck={false} onChange={event => {
          setRawText(event.target.value); setFilename(""); setMessage("");
          setPayload(null); setSourcePreview(null); setRegistrationResult(null);
        }} />
        <button type="button" className="ui-button" disabled={busy || !rawText.trim()} onClick={() => preview(rawText)}>预览数据</button>
      </details>
    {payload && isPublishedTarget(payload) ? <div>
      <PublishedTargetImportPreview batch={payload} result={registrationResult} />
      {registrationResult?.status !== "APPLIED" && <button className="ui-button-primary" disabled={busy} onClick={() => void apply()}>
        {busy ? "正在核对登记…" : registrationResult ? "确认登记并读回" : "预览登记变更"}
      </button>}
    </div> : payload?<div>{isDailySeoPageGroups(payload)?<PageGroupImportPreview payload={payload}/>:isDailySeo(payload)?<><p>网站：{payload.siteDomain} · 自然搜索日报 · 仅 Organic Search</p><p>{dailyPoints[0]?.date} — {dailyPoints.at(-1)?.date} · {payload.points.length} 天{missingDailyPoints?` · 其中 ${missingDailyPoints} 天待补采`:""}</p><p>批次：{payload.requestId}。日趋势独立保存，原周报快照和历史记录继续保留。</p></>:isDraft(payload)?<><p>网站：{payload.siteDomain} · 周报草稿 {payload.periodStart} — {payload.periodEnd}</p><p>阶段累计 {payload.stageTotals.newUsers} 位新用户、{payload.stageTotals.newRegistrations} 位注册；等长诊断 {payload.comparisonPeriods.current.start} — {payload.comparisonPeriods.current.end}。仅保存草稿，不写入完整周报。</p></>:isReceipt(payload)?<p>Codex 采集回执 · {payload.kind} · {payload.periodStart} · {payload.status} · 核对 {payload.checkedItems} 项</p>:isSource(payload)?<><p>来源：{payload.sourceId} · {payload.rows.length} 行 · 批次：{payload.requestId}</p>{sourcePreview?<><p>新关键词 {sourcePreview.sourceSummary.newKeywords} · 新关联 {sourcePreview.sourceSummary.newMemberships} · 保留冲突 {sourcePreview.sourceSummary.conflicts}</p><details><summary>逐项变更</summary><pre style={{whiteSpace:"pre-wrap"}}>{JSON.stringify(sourcePreview,null,2)}</pre></details></>:null}</>:<><p>网站：{payload.targetDomain} · 批次：{payload.requestId}</p><p>周报 {payload.traffic.length} 期 · 关键词 {payload.observations.length} 条 · 页面 {payload.pages.length} 条</p></>}<button className="ui-button-primary" disabled={busy} onClick={()=>void apply()}>{busy?"正在导入…":isSource(payload)?sourcePreview?"应用来源变更":"预览来源变更":"保存采集数据"}</button></div>:null}
      {message && <p role="status">{message}</p>}
      <WorkflowRecordImport />
    </section>
    <PageAuditImportPanel />
    <FlatkeyMainTopicForm />
    </div>
  </main>;
}
