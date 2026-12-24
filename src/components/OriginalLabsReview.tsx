"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "@/components/SeoLink";
import { discoveryMarkets } from "@/lib/seo-discovery-scope";
import type { GrowthDiscoveryState } from "@/lib/growth-discovery";
import { firstPageIdentity, pendingFirstPage } from "./growth-collection-period";
import { FeedbackButton } from "./FeedbackButton";
import styles from "./GrowthCollectionReview.module.css";

const dollars = (micros: number) => `$${(micros / 1e6).toFixed(3)}`;
async function readPage(key: string, country: string): Promise<GrowthDiscoveryState | null> {
  const response = await fetch(`/api/seo/growth/discovery?id=period_${key}_${country}`, { cache: "no-store" });
  const value = await response.json();
  if (!response.ok) throw new Error(value.message || "原费用控制读取未完成");
  const s: GrowthDiscoveryState | null = value.state;
  if (s === null) return null;
  if (!firstPageIdentity(s, key, country)) throw new Error("原费用控制读取未完成");
  return s;
}

function OriginalPage({ periodKey, country }: { periodKey: string; country: string }) {
  const [scope, setScope] = useState<GrowthDiscoveryState | null>(null);
  const [confirmation, setConfirmation] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [checkedAt, setCheckedAt] = useState(0);
  const generation = useRef(0);
  const posting = useRef(false);
  const load = useCallback(async () => {
    if (posting.current) return;
    const request = ++generation.current;
    setScope(null);
    setConfirmation(null);
    setError("");
    setBusy(true);
    try {
      const current = await readPage(periodKey, country);
      if (request === generation.current) {
        setCheckedAt(Date.now());
        setScope(current);
      }
    } catch (e) {
      if (request === generation.current) setError(e instanceof Error ? e.message : "原费用控制读取未完成");
    } finally {
      if (request === generation.current) setBusy(false);
    }
  }, [periodKey, country]);
  useEffect(() => {
    void load();
    return () => { ++generation.current; };
  }, [load]);
  const identity = pendingFirstPage(scope, periodKey, country, checkedAt);
  useEffect(() => {
    if (!identity || !scope) return;
    const expiry = setTimeout(() => {
      setConfirmation(null);
      setCheckedAt(Date.now());
    }, Math.max(0, Date.parse(scope.manifest.expiresAt) - Date.now()));
    return () => clearTimeout(expiry);
  }, [identity, scope]);

  const approve = async () => {
    if (busy || posting.current || !identity || identity !== confirmation ||
        identity !== pendingFirstPage(scope, periodKey, country, Date.now())) return;
    const request = ++generation.current;
    posting.current = true;
    setBusy(true);
    setConfirmation(null);
    setScope(null);
    try {
      const current = await readPage(periodKey, country);
      if (request !== generation.current) return;
      if (!current || pendingFirstPage(current, periodKey, country, Date.now()) !== identity) {
        setCheckedAt(Date.now());
        setScope(current);
        return;
      }
      const command = { action: "approve", id: current.id, expectedVersion: current.version,
        manifestHash: current.manifest.hash, maxCostMicros: current.manifest.maxCostMicros };
      const response = await fetch("/api/seo/growth/discovery", { method: "POST",
        headers: { "content-type": "application/json" }, body: JSON.stringify(command) });
      if (!response.ok) throw new Error("操作结果待确认，请刷新原版本");
      const saved = await readPage(periodKey, country);
      if (request !== generation.current) return;
      if (saved?.approval?.actor !== "human" || saved.version <= current.version ||
          firstPageIdentity(saved, periodKey, country) !== firstPageIdentity(current, periodKey, country) ||
          saved.manifest.hash !== command.manifestHash || saved.approval.hash !== command.manifestHash ||
          saved.approval.maxCostMicros !== command.maxCostMicros) throw new Error("操作结果待确认，请刷新原版本");
      setScope(saved);
    } catch (e) {
      if (request === generation.current) setError(e instanceof Error ? e.message : "操作结果待确认，请刷新原版本");
    } finally {
      posting.current = false;
      if (request === generation.current) setBusy(false);
    }
  };
  return <details>
    <summary>{country} Labs · {scope ? dollars(scope.manifest.maxCostMicros) : "尚未读回"}{scope && !identity ? " · 历史记录" : ""}{scope?.approval ? " · 已批准" : ""}</summary>
    {error ? <p role="alert" className={styles.error}>{error}</p> : null}
    <FeedbackButton pending={busy} pendingLabel="正在读取原版本…" onClick={() => void load()}>刷新已保存清单</FeedbackButton>
    {scope ? <>
      <p className={styles.identity}>原记录 {scope.id} · 版本 {scope.version} · hash {scope.manifest.hash}</p>
      <p>站点 {scope.manifest.site} · {scope.manifest.includeOwnBrand?"品牌词和非品牌词":"仅非品牌词"} · 国家/语言 {scope.manifest.country}/{scope.manifest.language} · limit {scope.manifest.limit} · maxPages {scope.manifest.maxPages} · offset {scope.manifest.pages.map(page => page.offset).join(", ")} · 有效至 {scope.manifest.expiresAt}</p>
      {scope.approval ? <p>此确切首批清单已批准，上限 {dollars(scope.approval.maxCostMicros)}。</p> : identity ? <>
        <label className={styles.confirm}><input type="checkbox" disabled={busy} checked={confirmation === identity} onChange={event => setConfirmation(event.target.checked ? identity : null)}/>我已核对 {country} 原首批清单和 hash，批准上限 {dollars(scope.manifest.maxCostMicros)}。</label>
        <FeedbackButton pending={busy} pendingLabel="正在保存独立 Labs 批准…" disabled={busy || confirmation !== identity} onClick={() => void approve()}>批准 {country} Labs 首批费用</FeedbackButton>
      </> : null}
    </> : <p>未读取到原清单，不自动准备或批准。</p>}
  </details>;
}

export function OriginalLabsReview({ periodKey }: { periodKey: string }) {
  return <section className={styles.panel}>
    <header><div><h1>采集清单审核</h1><p>采集期：{periodKey}</p></div><Link href="/opportunities">返回话题列表 →</Link></header>
    <h2>Labs 英语和西班牙语新词发现</h2>
    <p>分别审核原版本、hash、首批条数和费用上限。本页仅保存批准记录，不直接提交采集或增加后续页。其他语言仅保留历史记录。</p>
    {discoveryMarkets.map(([country]) => <OriginalPage key={periodKey + country} periodKey={periodKey} country={country} />)}
  </section>;
}
