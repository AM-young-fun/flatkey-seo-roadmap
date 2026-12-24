"use client";
import Link from "@/components/SeoLink";
import { useCallback, useEffect, useMemo, useState } from "react";
import { allowsDiscovery, discoveryMarkets } from "@/lib/seo-discovery-scope";
import type { GrowthDiscoveryState } from "@/lib/growth-discovery";
import type { SerpMonitorStatus } from "@/lib/serp-monitor-types";
import type { GrowthCollectionState } from "@/lib/growth-collection";
import type { FeeReview } from "@/lib/growth-cost-review";
import { serpPeriod } from "@/lib/serp-periods";
import { FeedbackButton } from "./FeedbackButton";
import styles from "./GrowthCollectionReview.module.css";
import { SeoAnchor } from "@/components/SeoAnchor";


type CostReview = Pick<FeeReview, "receiptHash" | "paidCount" | "remainingCount" | "bookedMicros" | "maxCostMicros">;
type View = {
  state: GrowthCollectionState | null;
  run: { id: string; status: string; actualCostMicros: number | null; completedAt: string | null; errorCode: string | null; taskCounts?: Record<string, number> } | null;
  costReview?: CostReview | null;
};
type ScopePreview = Awaited<ReturnType<typeof import("@/lib/services/growth-collection").previewFlatkeyCollection>>;
const reasonLabels:Record<string,string> = {
  primary_market_evidence_required:"待核对原词、主市场和已发布页面的关联",
  original_query_review_required:"待核对原始搜索词",
  existing_capture_link_required:"本期已有同词结果，待关联",
  business_unrelated:"与业务无关",
};
const reviewedManifest = "29236926b939dabc9da56b9e309c1095ba25ad49a0f0401b193cabeb2f9a539d";
const reviewedCap = 10110000;
const dollars = (micros: number) => `$${(micros / 1e6).toFixed(3)}`;
export function GrowthCollectionReview({ supplement = false, device = "desktop" }: { supplement?: boolean; device?: "desktop" | "mobile" } = {}) {
  const deviceName = device === "mobile" ? "Google 移动端" : "Google 桌面端";
  const [periodKey] = useState(() => serpPeriod().key);
  const [view, setView] = useState<View | null>(null), [error, setError] = useState("");
  const [busy, setBusy] = useState(false), [confirmed, setConfirmed] = useState(false), [page, setPage] = useState(0);
  const [controls,setControls]=useState<SerpMonitorStatus|null>(null),[balance,setBalance]=useState<{balanceMicros:number;checkedAt:string}|null>(null);
  const [labs,setLabs]=useState<Record<string,GrowthDiscoveryState|null>>({}),[capConfirmed,setCapConfirmed]=useState(false),[labsConfirmed,setLabsConfirmed]=useState<Record<string,boolean>>({});
  const [confirmedReview, setConfirmedReview] = useState<string | null>(null);
  const [preview,setPreview]=useState<ScopePreview|null>(null);
  const [previewBusy,setPreviewBusy]=useState(false);
  const showPreview=async()=>{
    setPreviewBusy(true);
    try {
      const response=await fetch("/api/seo/growth/collection?preview=next&device="+device,{cache:"no-store"});
      const data=await response.json();
      if(!response.ok||data.device!==device||!data.readOnly)throw new Error(data.message||"下期原词清单暂时无法读取");
      setPreview(data); setError("");
    }catch(e){setError(e instanceof Error?e.message:"下期原词清单暂时无法读取");}
    finally{setPreviewBusy(false);}
  };
  const loadControls=useCallback(async()=>{setConfirmedReview(null);try{const paths=["/api/serp-monitor",...['US','JP','ES','BR'].map(country=>`/api/seo/growth/discovery?id=period_${periodKey}_${country}`)];const results=await Promise.allSettled(paths.map(async url=>{const response=await fetch(url,{cache:"no-store"});const value=await response.json();if(!response.ok)throw new Error(value.message||"原费用控制读取未完成");return value;}));if(results[0].status==="fulfilled")setControls(results[0].value);else setControls(null);setLabs(previous=>({...previous,...Object.fromEntries(['US','JP','ES','BR'].flatMap((country,index)=>{const result=results[index+1];return result.status==="fulfilled"?[[country,result.value.state]]:[];}))}));setCapConfirmed(false);setLabsConfirmed({});const failures=results.flatMap((result,index)=>result.status==="rejected"?[paths[index]+": "+(result.reason instanceof Error?result.reason.message:"未读回")]:[]);if(failures.length)throw new Error(failures.join("；"));}catch(error){setError(error instanceof Error?error.message:"原费用控制读取未完成");}},[periodKey]);
  const load = useCallback(async () => {
    setConfirmed(false);
    setConfirmedReview(null);
    setCapConfirmed(false);
    try { const response = await fetch(`/api/seo/growth/collection?periodKey=${encodeURIComponent(periodKey)}${supplement ? "&supplement=1" : device === "mobile" ? "&device=mobile" : ""}`, { cache: "no-store" }); const data = await response.json(); if (!response.ok) throw new Error(data.message || "清单读取未完成"); if ((data.state?.manifest?.device ?? "desktop") !== device && (data.state || data.run)) throw new Error("采集设备与清单不一致");
      setView(data); setError(""); }
    catch (error) { setError(error instanceof Error ? error.message : "清单读取未完成"); }
  }, [periodKey, supplement, device]);
  useEffect(() => { void load(); }, [load]);
  useEffect(()=>{void loadControls();},[loadControls]);
  const state = view?.state, manifest = state?.manifest;
  const config = controls?.config, run = view?.run, proposal = view?.costReview;
  const originalRun = device === "desktop" && !supplement && periodKey === "2026-12-15" && state?.id === periodKey &&
    Number.isSafeInteger(state.version) && state.version >= 8 && state.runId === `serp-growth-${periodKey}-${reviewedManifest.slice(0, 16)}` &&
    manifest?.periodKey === periodKey && manifest.hash === reviewedManifest && manifest.primaryMarketOnly === true &&
    !manifest.supplemental && manifest.queries.length === 1675 && manifest.configRevision === 19 &&
    manifest.maxCostMicros === 10050000 && state.approval?.actor === "human" &&
    state.approval.manifestHash === manifest.hash && state.approval.maxCostMicros === manifest.maxCostMicros &&
    run?.id === state.runId && config?.paidEnabled === false && config.maxMonthCostMicros === 33594000;
  const pendingReview = originalRun && !state?.costReview && run?.status === "UNKNOWN" &&
    run.errorCode === "COST_LIMIT_EXCEEDED" && run.completedAt === null && run.actualCostMicros === 660000 &&
    run.taskCounts?.COMPLETE === 100 && run.taskCounts.PLANNED === 1575 &&
    Object.entries(run.taskCounts).every(([key, value]) => key === "COMPLETE" || key === "PLANNED" || value === 0) &&
    config?.revision === 19 && config.maxRunCostMicros === 10050000 &&
    proposal?.paidCount === 100 && proposal.remainingCount === 1575 &&
    proposal.bookedMicros === 660000 && proposal.maxCostMicros === reviewedCap &&
    typeof proposal.receiptHash === "string" && /^[a-f0-9]{64}$/.test(proposal.receiptHash) ? proposal : null;
  const reviewKey = pendingReview ? `${state?.version}:${pendingReview.receiptHash}` : null;
  const counts = run?.taskCounts;
  const terminal = counts && Object.entries(counts).every(([key, count]) =>
    Number.isSafeInteger(count) && count >= 0 && (count === 0 || key === "COMPLETE" || key === "INCOMPLETE")) &&
    (counts.COMPLETE ?? 0) + (counts.INCOMPLETE ?? 0) === 1675;
  const finishedReview = originalRun && config?.revision === 20 && config.maxRunCostMicros === reviewedCap &&
    (run?.status === "COMPLETED" || run?.status === "PARTIAL") && terminal &&
    typeof run.completedAt === "string" && Number.isFinite(Date.parse(run.completedAt));
  // A pending free GET must not hold the temporary paid ceiling open.
  // All paid work on the pinned ledger must already have been accepted.
  const fee = state?.costReview;
  const lastReceiptOnly = originalRun && state.version > 33 && config?.revision === 20 &&
    config.maxRunCostMicros === reviewedCap && fee?.actor === "human" &&
    fee.manifestHash === reviewedManifest && fee.previousVersion === 33 &&
    fee.configRevision === 20 && fee.paidCount === 100 && fee.remainingCount === 1575 &&
    fee.bookedMicros === 660000 && fee.maxCostMicros === reviewedCap &&
    fee.resolvePoisonedResults === false && /^[a-f0-9]{64}$/.test(fee.receiptHash) &&
    counts?.COMPLETE === 1674 && Object.keys(counts).length === 2 &&
    run.actualCostMicros !== null && Number.isSafeInteger(run.actualCostMicros) &&
    run.actualCostMicros >= 0 && run.actualCostMicros <= reviewedCap &&
    ((run.status === "RUNNING" && run.completedAt === null && run.errorCode === null &&
      (counts.QUEUED === 1 || counts.RECEIVED === 1)) ||
      (run.status === "PARTIAL" && counts.FAILED === 1 && run.errorCode === "SOME_TASKS_NOT_VERIFIED" &&
        typeof run.completedAt === "string" && Number.isFinite(Date.parse(run.completedAt))));
  const restoringReviewedCap = Boolean(finishedReview || lastReceiptOnly || view?.run?.status === "COMPLETED" &&
    (manifest?.reviewedCsvHash || (manifest?.primaryMarketOnly && manifest.periodKey==="2026-12-15" &&
      manifest.configRevision===19 && controls?.config?.revision===19 && controls.config.maxRunCostMicros===manifest.maxCostMicros)));
  const newRunCap = restoringReviewedCap ? 6000
    : manifest?.primaryMarketOnly && view?.run ? undefined : manifest?.maxCostMicros;
  const heldWords=useMemo(()=>new Map(manifest?.pageEvidence?.map(e=>[e.targetId,e])),[manifest]);
  const markets = useMemo(() => { const rows = new Map<string, { language: string; queries: number; cost: number }>(); for (const query of manifest?.queries ?? []) { const row = rows.get(query.country) ?? { language: query.language, queries: 0, cost: 0 }; row.queries++; row.cost += query.maxCostMicros; rows.set(query.country, row); } return [...rows]; }, [manifest]);
  const mutate = async (action: "prepare" | "approve" | "approveRemaining") => {
    if (busy || action === "approve" && (!manifest || !confirmed)) return;
    if (action === "approveRemaining" && (!pendingReview || !reviewKey || reviewKey !== confirmedReview)) return;
    if (action === "approveRemaining") {
      setConfirmedReview(null);
      setView(current => current ? { ...current, costReview: null } : current);
    }
    setBusy(true);
    try {
      const command = { action, requestId: `review-${crypto.randomUUID()}`, expectedVersion: state?.version ?? 0, periodKey, ...(supplement ? { supplement: true } : device === "mobile" ? {device} : {}),
        ...(action === "approveRemaining" && pendingReview ? { manifestHash: reviewedManifest, receiptHash: pendingReview.receiptHash, maxCostMicros: reviewedCap } : {}),
        ...(action === "approve" && manifest ? { manifestHash: manifest.hash, maxCostMicros: manifest.maxCostMicros, reason: manifest.reviewedCsvHash
          ? `用户在会话中批准该逐词清单及费用，CSV SHA256 ${manifest.reviewedCsvHash}`
          : "用户在清单审核页逐项核对国家、语言、查询及单次费用后确认" } : {}) };
      const response = await fetch("/api/seo/growth/collection", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(command) }); const data = await response.json(); if (!response.ok) throw new Error(data.message || "清单操作未完成");
      setConfirmed(false); setPage(0); await load();
      if (action === "approveRemaining") await loadControls();
    } catch (error) { setError(error instanceof Error ? error.message : "清单操作未完成"); setConfirmed(false); } finally { setBusy(false); }
  };
  const manage=async(action:"balance"|"configure"|"labs",country?:string)=>{
    if(busy)return;if(action==="configure"&&(!manifest||!controls?.config||!capConfirmed||newRunCap===undefined||controls.config.paidEnabled!==false))return;const scope=country?labs[country]:null;if(action==="labs"&&(!country||!scope||!labsConfirmed[country]||country!==scope.manifest.country||!allowsDiscovery(scope.manifest)))return;
    setBusy(true);setError("");try{
      const url=action==="labs"?"/api/seo/growth/discovery":"/api/serp-monitor";
      const command=action==="balance"?{action:"sampleBalance"}:action==="configure"?{action:"configure",paidEnabled:false,expectedRevision:controls!.config.revision,maxRunCostMicros:newRunCap!}:{action:"approve",id:scope!.id,expectedVersion:scope!.version,manifestHash:scope!.manifest.hash,maxCostMicros:scope!.manifest.maxCostMicros};
      const response=await fetch(url,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(command)}),value=await response.json();if(!response.ok)throw new Error(value.message||"原费用控制操作未完成");
      if(action==="balance")setBalance(value);if(action==="configure"){setControls(value);setCapConfirmed(false);setConfirmed(false);}if(action==="labs")setLabsConfirmed(previous=>({...previous,[country!]:false}));await loadControls();
    }catch(error){setError(error instanceof Error?error.message:"操作结果待确认，请刷新原版本");setCapConfirmed(false);setLabsConfirmed({});}finally{setBusy(false);}
  };
  return <section className={styles.panel}><header><div><h1>{supplement ? "本期补采清单审核" : "采集清单审核"}</h1><p>{supplement ? "核对本期新增原词和确切费用。" : "各国全部历史已建页面的原目标词，先复用本期结果，再核对新增查询及确切费用。"}</p></div><div><Link href="/opportunities">返回话题列表 →</Link><p><FeedbackButton pending={busy} pendingLabel="正在读取原版本…" onClick={() => void load()}>刷新已保存清单</FeedbackButton></p></div></header>
    {!supplement && <nav className={styles.devices} aria-label="选择 Google 采集设备">
      <Link aria-current={device==="desktop"?"page":undefined} href="/opportunities?view=collection">Google 桌面端</Link>
      <Link aria-current={device==="mobile"?"page":undefined} href="/opportunities?view=collection&device=mobile">Google 移动端</Link>
    </nav>}
    {!supplement && <div>
      <FeedbackButton pending={previewBusy} pendingLabel="正在核对已建页面…" onClick={()=>void showPreview()}>预览 Flatkey 下期原词</FeedbackButton>
      {preview && <details>
        <summary>{preview.periodKey} 期 · {deviceName} · {preview.candidates.length} 个候选词 · 估算上限 {dollars(preview.maxCostMicros)}</summary>
        <p>仅预览 Flatkey 的已建页原词，不保存清单或提交查询。实际费用以审核时的完整清单为准。</p>
        <div className={styles.scroll}><table><thead><tr><th>原词</th><th>市场</th><th>目标页</th></tr></thead>
          <tbody>{preview.candidates.map(t=><tr key={t.country+":"+t.keyword}><td>{t.keyword}</td><td>{t.country} / {t.language}</td>
            <td>{t.publishedUrls.map(url=><p key={url}><SeoAnchor href={url} target="_blank" rel="noreferrer">{url}</SeoAnchor></p>)}</td></tr>)}</tbody>
        </table></div>
        <details><summary>未纳入的目标（{preview.pending.length}）</summary>
          <ul>{preview.pending.map((r,i)=><li key={i}>{r.keyword} · {r.country||"市场待核"} · {reasonLabels[r.reason!]??r.reason}</li>)}</ul>
        </details>
      </details>}
    </div>}
    {error ? <p role="alert" className={styles.error}>{error}</p> : null}
    {!view && !error ? <p role="status">正在读取本期清单…</p> : null}
    <h2>连接、余额与原预算</h2><div className={styles.actions}><FeedbackButton pending={busy} pendingLabel="正在免费核实余额…" onClick={()=>void manage("balance")}>免费核实供应商余额</FeedbackButton><FeedbackButton pending={busy} pendingLabel="正在读取原预算…" onClick={()=>void loadControls()}>刷新预算与独立 Labs</FeedbackButton></div>
    {balance?<p role="status">供应商余额 {dollars(balance.balanceMicros)}；实际核验于 {balance.checkedAt}。</p>:null}
    {controls?.config?<><p>连接：{controls.connection.configured?"已配置":"未配置"}；环境允许付费请求：{controls.gate.environmentEnabled?"是":"否"}；常设付费开关：{controls.config.paidEnabled?"开启":"关闭"}。</p><p>配置版本 {controls.config.revision}；单轮上限 {dollars(controls.config.maxRunCostMicros)}；月度上限 {dollars(controls.config.maxMonthCostMicros)}；月度已预留 {dollars(controls.budget.monthReservedCostMicros)}。</p>
    {manifest&&newRunCap!==undefined&&controls.config.maxRunCostMicros!==newRunCap?<><label className={styles.confirm}><input type="checkbox" checked={capConfirmed} onChange={event=>setCapConfirmed(event.target.checked)}/>{lastReceiptOnly ? "仅更新单轮上限" : restoringReviewedCap ? "本期完成后恢复原单轮上限" : "按已获批准的同一完整清单更新单轮上限"}，从 {dollars(controls.config.maxRunCostMicros)} 调为 {dollars(newRunCap)}，保持付费计划关闭和原月度上限。</label><FeedbackButton pending={busy} pendingLabel="正在按原版本保存单轮上限…" disabled={!capConfirmed||controls.config.paidEnabled} onClick={()=>void manage("configure")}>仅更新单轮上限</FeedbackButton></>:null}
    {manifest&&!view?.run&&controls.config.revision!==manifest.configRevision?<p role="status">预算配置版本已变化。请重新核对并生成待审版本，确认原词、国家、页面、查询及费用完全相同后再批准新 hash。</p>:null}</>:<p>原预算尚未读回，费用配置按钮保持不可用。</p>}
    <h2>Labs 英语和西班牙语新词发现</h2>
    <p>分别审核原版本、hash、首批条数和费用上限。本页仅保存批准记录，不直接提交采集或增加后续页。其他语言仅保留历史记录。</p>
    {['US','ES','JP','BR'].map(country => {
      const scope = labs[country];
      if (!scope && !discoveryMarkets.some(([code]) => code === country)) return null;
      const active = scope && scope.manifest.country === country && allowsDiscovery(scope.manifest);
      return <details key={country}>
        <summary>{country} Labs · {scope ? dollars(scope.manifest.maxCostMicros) : "尚未读回"}{scope && !active ? " · 历史记录" : ""}{scope?.approval ? " · 已批准" : ""}</summary>
        {scope ? <>
          <p className={styles.identity}>原记录 {scope.id} · 版本 {scope.version} · hash {scope.manifest.hash}</p>
          <p>站点 {scope.manifest.site} · {scope.manifest.includeOwnBrand?"品牌词和非品牌词":"仅非品牌词"} · 国家/语言 {scope.manifest.country}/{scope.manifest.language} · limit {scope.manifest.limit} · maxPages {scope.manifest.maxPages} · offset {scope.manifest.pages.map(page => page.offset).join(", ")} · 有效至 {scope.manifest.expiresAt}</p>
          {scope.approval ? <p>此确切首批清单已批准，上限 {dollars(scope.approval.maxCostMicros)}。</p> : active ? <>
            <label className={styles.confirm}><input type="checkbox" checked={Boolean(labsConfirmed[country])} onChange={event => setLabsConfirmed(previous => ({...previous,[country]:event.target.checked}))}/>我已核对 {country} 原首批清单和 hash，批准上限 {dollars(scope.manifest.maxCostMicros)}。</label>
            <FeedbackButton pending={busy} pendingLabel="正在保存独立 Labs 批准…" disabled={!labsConfirmed[country]} onClick={() => void manage("labs",country)}>批准 {country} Labs 首批费用</FeedbackButton>
          </> : null}
        </> : <p>未读取到原清单，不自动准备或批准。</p>}
      </details>;
    })}
    {view ? <><p><strong>{deviceName}</strong> · {manifest?.periodLabel ?? periodKey}
      {manifest && <> · 请求深度 {manifest.depth} · 最多 {manifest.maxCrawlPages ?? 10} 页 · 核验自然排名前 100</>}</p>
      {!state ? supplement ? <p>本期补采清单尚未保存。</p>
        : <><p>本设备尚无冻结清单。两端独立核对原词、页面和费用。生成待审清单不会发起付费查询。</p><FeedbackButton pending={busy} pendingLabel="正在核对已有结果…" onClick={() => void mutate("prepare")}>生成本期待审清单</FeedbackButton></> : <>
        <div className={styles.metrics}><p><span>纳入本设备的目标</span><strong>{manifest!.targets.length}</strong></p><p><span>本期复用</span><strong>{manifest!.reused.length}</strong></p><p><span>新增查询</span><strong>{manifest!.queries.length}</strong></p><p><span>本期费用上限</span><strong>{dollars(state.costReview?.maxCostMicros ?? manifest!.maxCostMicros)}</strong></p></div>
        <table><thead><tr><th>国家</th><th>语言</th><th>查询数</th><th>费用上限</th></tr></thead><tbody>{markets.map(([country, row]) => <tr key={country}><td>{country}</td><td>{row.language}</td><td>{row.queries}</td><td>{dollars(row.cost)}</td></tr>)}</tbody></table>
        <p className={styles.identity}>原清单版本 {state.version}；hash {manifest!.hash}。{manifest!.reviewedCsvHash ? ` 原逐词 CSV SHA256 ${manifest!.reviewedCsvHash}。` : ""}</p><p>清单生成于 {manifest!.preparedAt}；首次批准有效至 {manifest!.expiresAt}。每条查询绑定其真实页面，同词同市场跨站共享一次查询。</p>
        {manifest!.held.length ? <details><summary>本次未纳入查询的目标（{manifest!.held.length}）</summary><ul>{manifest!.held.map(row => <li key={row.targetId}>{heldWords.get(row.targetId)?.keyword??row.targetId} · {heldWords.get(row.targetId)?.country??"市场待核"} · {reasonLabels[row.reason]??row.reason}</li>)}</ul></details> : null}
        <h2>完整新增查询清单</h2><div className={styles.scroll}><table><thead><tr><th>原关键词</th><th>国家 / 语言</th><th>目标页面</th><th>单次上限</th></tr></thead><tbody>{manifest!.queries.slice(page * 50, page * 50 + 50).map(query => <tr key={query.key}><td>{query.keyword}</td><td>{query.country} / {query.language}</td><td>{query.targetIds.flatMap(id => manifest!.targets.find(row => row.id === id)?.publishedUrls ?? []).filter((url, index, rows) => rows.indexOf(url) === index).map(url => <p key={url}><SeoAnchor href={url} target="_blank" rel="noreferrer">{url}</SeoAnchor></p>)}</td><td>{dollars(query.maxCostMicros)}</td></tr>)}</tbody></table></div>
        {manifest!.queries.length > 50 ? <div className={styles.actions}><button disabled={page === 0} onClick={() => setPage(value => value - 1)}>上一页</button><span>{page + 1} / {Math.ceil(manifest!.queries.length / 50)}</span><button disabled={(page + 1) * 50 >= manifest!.queries.length} onClick={() => setPage(value => value + 1)}>下一页</button></div> : null}
        {state.approval ? <p>该确切清单已批准，上限 {dollars(state.costReview?.maxCostMicros ?? state.approval.maxCostMicros)}。{view.run ? `原采集记录：${view.run.status}；实际费用 ${view.run.actualCostMicros == null ? "尚无费用回执" : dollars(view.run.actualCostMicros)}。` : "到原定时点后按此清单执行。"}</p> : <><label className={styles.confirm}><input type="checkbox" checked={confirmed} onChange={event => setConfirmed(event.target.checked)} />我已核对{deviceName}本期完整查询及国家语言，批准本次最高 {dollars(manifest!.maxCostMicros)}，由原采集流程按该清单执行。</label><div className={styles.actions}><FeedbackButton pending={busy} pendingLabel="正在保存批准…" disabled={!confirmed||Boolean(controls?.config&&controls.config.revision!==manifest!.configRevision)} onClick={() => void mutate("approve")}>批准此清单及费用</FeedbackButton>{!supplement && <FeedbackButton pending={busy} pendingLabel="正在重新核对…" onClick={() => void mutate("prepare")}>重新核对并生成待审版本</FeedbackButton>}</div></>}
        {pendingReview && reviewKey ? <>
          <h2>剩余查询费用</h2>
          <p>已记账 {pendingReview.paidCount} 条，{dollars(pendingReview.bookedMicros)}。剩余 {pendingReview.remainingCount} 条，上限 {dollars(pendingReview.maxCostMicros - pendingReview.bookedMicros)}。</p>
          <p className={styles.identity}>回执 SHA256 {pendingReview.receiptHash}</p>
          <label className={styles.confirm}>
            <input type="checkbox" checked={confirmedReview === reviewKey} disabled={busy}
              onChange={event => setConfirmedReview(event.target.checked ? reviewKey : null)} />
            我已核对原清单和回执，批准本期总上限从 {dollars(manifest!.maxCostMicros)} 调为 {dollars(pendingReview.maxCostMicros)}，包含已记账费用。
          </label>
          <p>仅保存本次批准，保持常设付费开关关闭和原月度上限。本页不发起采集。</p>
          <FeedbackButton pending={busy} pendingLabel="正在保存批准…" disabled={confirmedReview !== reviewKey}
            onClick={() => void mutate("approveRemaining")}>批准剩余查询费用</FeedbackButton>
        </> : null}
      </>}
    </> : null}
  </section>;
}
