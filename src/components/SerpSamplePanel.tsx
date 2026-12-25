"use client";
import { observationStamp } from "@/lib/reporting-clock";
import { useCallback, useEffect, useState } from "react";
import Link from "@/components/AppLink";
import type { SerpSamplePreview, SerpSampleResult } from "@/lib/serp-sample";
import type { SerpMonitorRunDto } from "@/lib/serp-monitor-types";
import type { SerpResultsResponse, SerpKeywordResult } from "@/lib/serp-results";
import { dashboardStore } from "@/lib/dashboard-client";
import type { loadSerpSampleEvidence } from "@/lib/services/serp-sample";
import { SeoAnchor } from "@/components/SeoAnchor";


const money = (micros: number) => `$${(micros / 1_000_000).toFixed(6).replace(/0+$/, "").replace(/\.$/, "")}`;
const markets = [{ code: "US", label: "美国" }, { code: "JP", label: "日本" }, { code: "ES", label: "西班牙" }, { code: "BR", label: "巴西" }] as const;
const states: Record<string, string> = { PLANNED: "准备提交", RUNNING: "等待结果", COMPLETED: "采集已完成", PARTIAL: "已结束，部分数据异常", FAILED: "失败", UNKNOWN: "提交结果待核对" };
const resultLabel = (item?: SerpKeywordResult) => !item ? "待返回" : item.rank != null ? `#${item.rank}` : ({ PENDING: "待采集", QUEUED: "等待结果", OUTSIDE_TOP100: "前100外", NOT_FOUND_CAPTURE: "本次未命中", QUERY_CHANGED: "Google已纠词", INCOMPLETE: "数据异常", FAILED: "失败", RANKED: "—" }[item.status]);
const coverage = (item: SerpKeywordResult) => item.coveredThroughRank ? `已检查自然排名前${item.coveredThroughRank}名` : `本次返回${item.organicCount ?? 0}条自然结果`;

export function SerpSamplePanel({ latestRun, onChanged }: { latestRun: SerpMonitorRunDto | null; onChanged: () => Promise<void> }) {
  const [preview, setPreview] = useState<SerpSamplePreview | null>(null);
  const [run, setRun] = useState<SerpMonitorRunDto | null>(latestRun);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [attempted, setAttempted] = useState(false);
  const [balance, setBalance] = useState<{balanceMicros: number; checkedAt: string} | null>(null);
  const [evidence, setEvidence] = useState<Awaited<ReturnType<typeof loadSerpSampleEvidence>> | null>(null);
  const [results, setResults] = useState<Record<string, SerpResultsResponse>>({});
  useEffect(() => { if (latestRun) setRun(latestRun); }, [latestRun]);
  const readResults = useCallback(async () => {
    const loaded = await Promise.all(markets.map(async market => {
      const response = await fetch(`/api/serp-monitor/results?site=all&region=${market.code}`, { cache: "no-store" });
      if (!response.ok) throw new Error("实测结果读取失败，请刷新结果");
      return [market.code, await response.json() as SerpResultsResponse] as const;
    }));
    setResults(Object.fromEntries(loaded));
  }, []);
  useEffect(() => { if (run) void readResults().catch(() => {}); }, [run, readResults]);
  async function post(body: unknown) {
    const response = await fetch("/api/serp-monitor", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const result = await response.json().catch(() => ({}));
    if (response.status === 401) window.location.assign("/login");
    if (!response.ok) throw new Error(result.message ?? "状态未确认，请查看原记录，不要重复提交");
    return result;
  }
  async function prepare() {
    setBusy("preview"); setError("");
    try { const value = await post({ action: "previewSample" }) as SerpSamplePreview; setPreview(value); if (value.existingRun) setRun(value.existingRun); }
    catch (error) { setError(error instanceof Error ? error.message : "无法确认余额"); }
    finally { setBusy(""); }
  }
  async function readBalance() {
    setBusy("balance"); setError("");
    try { setBalance(await post({ action: "sampleBalance" })); }
    catch (error) { setError(error instanceof Error ? error.message : "余额核实失败"); }
    finally { setBusy(""); }
  }
  async function readEvidence() {
    setBusy("evidence"); setError("");
    try {
      const response = await fetch("/api/serp-monitor?sampleEvidence=1", { cache: "no-store" });
      if (!response.ok) throw new Error("核验说明暂时无法读取");
      setEvidence(await response.json());
    } catch (error) { setError(error instanceof Error ? error.message : "读取失败"); }
    finally { setBusy(""); }
  }
  async function start() {
    if (!preview || run || attempted) return;
    setAttempted(true); setBusy("start"); setError("");
    try {
      const value = await post({ action: "startSample", idempotencyKey: `sample-${crypto.randomUUID()}`, expectedSubsetHash: preview.subsetHash, authorizationToken: preview.authorizationToken, maxBudgetMicros: preview.maxBudgetMicros }) as SerpSampleResult;
      setRun(value.run);
      dashboardStore.clear(); window.dispatchEvent(new Event("seo-rankings-updated")); await onChanged();
    } catch (error) { setError(error instanceof Error ? error.message : "提交结果未确认，请刷新原记录"); await onChanged().catch(() => {}); }
    finally { setBusy(""); }
  }
  const collect = useCallback(async () => {
    if (!run) return;
    setBusy("collect"); setError("");
    try {
      const value = await post({ action: "resume", runId: run.id }) as { run: SerpMonitorRunDto };
      setRun(value.run); await readResults();
      dashboardStore.clear(); window.dispatchEvent(new Event("seo-rankings-updated")); await onChanged();
    } catch (error) { setError(error instanceof Error ? error.message : "读取结果失败"); }
    finally { setBusy(""); }
  }, [run, readResults, onChanged]);
  useEffect(() => {
    if (!run || !["PLANNED", "RUNNING"].includes(run.status) || busy || error) return;
    const timer = window.setTimeout(() => void collect(), 45000);
    return () => window.clearTimeout(timer);
  }, [run, busy, error, collect]);
  async function recheckSaved() {
    if (!run) return;
    setBusy("recheck"); setError("");
    try {
      const value = await post({ action: "replay", runId: run.id }) as {run: SerpMonitorRunDto};
      setRun(value.run); await readResults();
      dashboardStore.clear(); window.dispatchEvent(new Event("seo-rankings-updated")); await onChanged();
    } catch (error) { setError(error instanceof Error ? error.message : "回执复核失败"); }
    finally { setBusy(""); }
  }
  const rows = new Map<string, { keyword: string; byMarket: Record<string, SerpKeywordResult> }>();
  for (const market of markets) for (const item of results[market.code]?.items ?? []) {
    if (item.runId !== run?.id) continue;
    const key = `${item.siteDomain}:${item.keywordId}`, row = rows.get(key) ?? { keyword: item.keyword, byMarket: {} };
    row.byMarket[market.code] = item; rows.set(key, row);
  }
  function exportCsv() {
    const cell = (value: string) => `"${value.replaceAll('"', '""')}"`;
    const lines = [["关键词", "国家", "核实结论", "最佳自然名次", "实际排名页面及各自名次", "实测时间", "返回自然结果数", "连续检查至自然第几名", "Google纠词为", "Google查询链接"], ...[...rows.values()].flatMap(row => markets.map(market => {
      const item = row.byMarket[market.code]; return [row.keyword, market.label, resultLabel(item), item?.rank?.toString() ?? "", item?.pages.map(page => `#${page.rankGroup} ${page.url}`).join(" ; ") ?? "", item?.checkedAt ?? "", item?.organicCount?.toString() ?? "", item?.coveredThroughRank?.toString() ?? "", item?.correctedKeyword ?? "", item?.googleUrl ?? ""];
    }))];
    const url = URL.createObjectURL(new Blob(["\uFEFF", lines.map(line => line.map(cell).join(",")).join("\r\n")], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a"); link.href = url; link.download = "flatkey-four-market-sample-verified.csv"; link.click(); URL.revokeObjectURL(url);
  }
  return <section className="serpSamplePanel" aria-label="非自有品牌词小批验证">
    <h3>本次小批验证</h3><p className="chartNote">排除自有品牌词，按每个词已审核的目标国家查询 · 仅执行这一批，全量定时保持关闭。历史多国结果保留；未查询不算掉榜。</p>
    {error ? <p role="alert" className="loadError">{error}</p> : null}
    {!run ? <button className="okrRefresh" disabled={Boolean(busy) || attempted} onClick={() => void prepare()}>{busy === "preview" ? "正在核实余额…" : "核实余额与测试名单"}</button> : null}
    {preview ? <div className="dataforseoPreview"><p>{run ? "提交前余额" : "账户实时余额"} <strong>{money(preview.liveBalanceMicros)}</strong> · 本次 {preview.targets.length} 词 / {preview.quote.queryCount} 次查询 · 最高 <strong>{money(preview.maxBudgetMicros)}</strong></p><p className="chartNote">提交前再次核对余额，并预留 {money(preview.safetyMarginMicros)}。只在已保存的这一批任务中取回结果，不重复付费。</p><details><summary>查看测试词</summary><p>{preview.targets.map(target => target.keyword).join("、")}</p></details>{!run ? <button className="managePrimary" disabled={Boolean(busy) || attempted || Date.parse(preview.expiresAt) <= Date.now()} onClick={() => void start()}>{busy === "start" ? "正在提交这一批…" : attempted ? "已提交，请核对原记录" : `抓取这一批（最高 ${money(preview.maxBudgetMicros)}）`}</button> : null}</div> : null}
    {run ? <><p><strong>{states[run.status] ?? run.status}</strong> · {run.targetCount} 词 / {run.queryCount} 次查询 · {run.status === "RUNNING" || run.status === "PLANNED" ? "结算中" : "回执费用"} {run.actualCostMicros == null ? "待确认" : money(run.actualCostMicros)}</p><p className="chartNote">已返回 {(run.taskCounts.COMPLETE ?? 0) + (run.taskCounts.INCOMPLETE ?? 0)} / {run.queryCount} · 等待 {run.taskCounts.QUEUED ?? 0} · 失败 {run.taskCounts.FAILED ?? 0}</p><div className="dataforseoActions"><button className="okrRefresh" disabled={Boolean(busy)} onClick={() => void collect()}>{busy === "collect" ? "正在获取结果…" : "获取已提交结果（不再次计费）"}</button><button className="okrRefresh" disabled={Boolean(busy)} onClick={() => void recheckSaved()}>{busy === "recheck" ? "正在复核已有回执…" : "复核已保存结果（不抓取、不计费）"}</button><button className="okrRefresh" disabled={Boolean(busy)} onClick={() => void readBalance()}>{busy === "balance" ? "正在核实余额…" : "刷新账户余额"}</button><Link className="textLink" href="/keywords?sample=1">查看本次关键词与页面 →</Link>{rows.size ? <button className="okrRefresh" onClick={exportCsv}>下载四国测试结果</button> : null}</div>{balance ? <p className="chartNote">账户余额 {money(balance.balanceMicros)} · {observationStamp(balance.checkedAt)} 核实；供应商结算退差额后可能增加。</p> : null}{rows.size ? <details className="simpleExplanation" open><summary>四国实测对比（{rows.size} 词）</summary><div className="serpPeriodTable"><table><thead><tr><th>关键词</th>{markets.map(market => <th key={market.code}>{market.label}</th>)}</tr></thead><tbody>{[...rows.entries()].map(([key, row]) => <tr key={key}><td>{row.keyword}</td>{markets.map(market => { const item = row.byMarket[market.code]; return <td key={market.code}>{item?.url ? <SeoAnchor href={item.url} target="_blank" rel="noreferrer">{resultLabel(item)} ↗</SeoAnchor> : resultLabel(item)}{item?.status === "NOT_FOUND_CAPTURE" ? <small>{coverage(item)}</small> : item?.status === "QUERY_CHANGED" ? <small>改搜：{item.correctedKeyword ?? "供应商未提供纠词"}</small> : null}</td>; })}</tr>)}</tbody></table></div><p className="chartNote">每个已返回的词均有本次结论。“本次未命中”表示在所列检查范围内没有找到本站页面；只有完整检查100个自然名次后仍未命中，才列为“前100外”。</p></details> : null}</> : null}
    {run ? <details className="simpleExplanation"><summary>逐词核实依据</summary><button className="okrRefresh" disabled={Boolean(busy)} onClick={() => void readEvidence()}>{busy === "evidence" ? "正在读取说明…" : "读取已保存的核验说明"}</button>{evidence ? <div className="serpPeriodTable" aria-label="本批返回数据核验"><table><thead><tr><th>关键词</th><th>国家</th><th>返回自然结果</th><th>Google纠词</th><th>缓存命中页面</th></tr></thead><tbody>{evidence.tasks.map(item => <tr key={`${item.region}:${item.keyword}`}><td>{item.keyword}</td><td>{markets.find(market => market.code === item.region)?.label ?? item.region}</td><td>{item.organicCount} 条 · 至第 {item.maxOrganicRank} 名</td><td>{item.spell.type ? `${item.spell.type === "showing_results_for" ? "改搜" : item.spell.type === "no_results_found_for" ? "原词未返回，改搜" : "拼写提示"} ${item.spell.spell ?? ""}` : "无"}</td><td>{item.flatkeyPages.map(page => <span key={`${page.rankGroup}:${page.url}`}>#{page.rankGroup} <SeoAnchor href={page.url} target="_blank" rel="noreferrer">{page.url}</SeoAnchor><br /></span>)}</td></tr>)}</tbody></table></div> : null}</details> : null}
  </section>;
}
