"use client";

import { useRef, useState } from "react";
import { dashboardStore } from "@/lib/dashboard-client";
import { normalizeKeywordText } from "@/lib/keyword-relevance";
import { PAGE_AUDIT_API_PATH, normalizeAuditPageUrl, pageAuditSchema, type PageAuditPayload, type PageAuditResult } from "@/lib/page-audit";
import { MAX_IMPORT_BYTES } from "@/lib/ranking-import";

function readPublishedLinkBatch(text: string): PageAuditPayload {
  const input = JSON.parse(text);
  const site = Array.isArray(input?.sites) && input.sites.length === 1 ? input.sites[0] : input;
  const recheck = site?.scope === "live-recheck";
  if ((!recheck && site?.targetDomain !== "flatkey.ai") || (Array.isArray(input?.sites) && input.sites.length !== 1)) {
    throw new Error("请选择只含 Flatkey 页面核实结果的文件");
  }
  const parsed = pageAuditSchema.safeParse({
    kind: "page-audit", scope: recheck ? "live-recheck" : "published-link", action: "preview", targetDomain: site.targetDomain,
    requestId: site.requestId ?? input.requestId ?? `published-link-${crypto.randomUUID()}`,
    rows: site.rows,
  });
  if (!parsed.success) throw new Error(parsed.error.issues.slice(0, 3).map(issue => issue.message).join("；"));
  return parsed.data;
}

function verifyPublishedLinkReceipt(result: PageAuditResult, command: PageAuditPayload) {
  if (result?.kind !== command.kind || result.scope !== command.scope || result.targetDomain !== command.targetDomain
    || result.requestId !== command.requestId || result.action !== command.action || !/^[a-f0-9]{64}$/u.test(result.stateHash)
    || !Array.isArray(result.changes) || result.imported !== result.changes.length || result.pageSummary?.verified !== result.imported
    || result.pageSummary.changed !== result.imported || result.pageSummary.unchanged !== command.rows.length - result.imported
    || result.duplicate !== (result.imported === 0)) {
    throw new Error("页面复核回执不完整，请保留原文件重试");
  }
  const expected = new Map(command.rows.map(row => [normalizeKeywordText(row.keyword), normalizeAuditPageUrl(row.pageUrl!)]));
  for (const row of result.changes) {
    if (row.verdict !== "VERIFIED" || row.mappingStatusAfter !== "READY" || !Array.isArray(row.targetUrlsBefore)
      || (command.scope === "live-recheck" ? row.mappingStatusBefore !== "READY" || JSON.stringify(row.targetUrlsBefore) !== JSON.stringify(row.targetUrlsAfter) || row.fields.length !== 0 : row.targetUrlsBefore.length !== 0) || !Array.isArray(row.targetUrlsAfter) || row.targetUrlsAfter.length !== 1
      || expected.get(row.keyword) !== row.targetUrlsAfter[0]) {
      throw new Error("回执中的正式词或目标页面不匹配，请重新核对");
    }
    expected.delete(row.keyword);
  }
}

export function PageAuditImportPanel() {
  const running = useRef(false);
  const [batch, setBatch] = useState<PageAuditPayload | null>(null);
  const [preview, setPreview] = useState<PageAuditResult | null>(null);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [fileName, setFileName] = useState("");

  async function readFile(file?: File) {
    if (!file || running.current) return;
    running.current = true;
    setBusy(true);
    setBatch(null);
    setPreview(null);
    setSaved(false);
    setNotice("");
    setFileName(file.name);
    try {
      if (file.size > MAX_IMPORT_BYTES) throw new Error("文件超过 2 MB，请分批导入");
      setBatch(readPublishedLinkBatch(await file.text()));
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "文件读取失败");
    } finally {
      running.current = false;
      setBusy(false);
    }
  }

  async function submit() {
    if (!batch || saved || running.current) return;
    const command: PageAuditPayload = preview
      ? { ...batch, action: "apply", expectedStateHash: preview.stateHash }
      : batch;
    running.current = true;
    setBusy(true);
    setNotice("");
    try {
      const response = await fetch(PAGE_AUDIT_API_PATH, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(command),
      });
      const result = await response.json();
      if (!response.ok) {
        if (response.status === 409) setPreview(null);
        throw new Error(result?.errors?.[0]?.message ?? result?.message ?? "页面复核失败");
      }
      verifyPublishedLinkReceipt(result, command);
      if (command.action === "preview") {
        setPreview(result);
        setNotice(`已预览 ${result.imported} 项待保存的页面关联，请核对原词与地址`);
      } else {
        setSaved(true);
        setNotice(result.duplicate ? "已核对原批次的页面关联" : `已保存 ${result.imported} 项页面关联`);
        dashboardStore.clear();
        window.dispatchEvent(new Event("seo-rankings-updated"));
      }
    } catch (error) {
      setNotice(error instanceof TypeError ? "连接中断，请保留原批次并重试" : error instanceof Error ? error.message : "页面复核未确认");
    } finally {
      running.current = false;
      setBusy(false);
    }
  }

  return <section className="dailyPanel" aria-labelledby="published-link-heading">
    <h2 id="published-link-heading">正式词页面关联与原页复核</h2>
    <p>为尚未关联页面的 Flatkey 正式词确认规范页；live-recheck 文件只更新三站已有同一页面的实测证据，保留原人工关联。</p>
    <label>页面核实 JSON <input type="file" accept="application/json,.json" disabled={busy} onChange={event => {
      const file = event.currentTarget.files?.[0];
      event.currentTarget.value = "";
      void readFile(file);
    }} /></label>
    {batch ? <div className="pageAuditPreview">
      <strong>{fileName} · {batch.rows.length} 项</strong>
      <ul>{batch.rows.map(row => <li key={row.keyword}><strong>{row.keyword}</strong> · {row.pageUrl}</li>)}</ul>
      {!saved ? <button className="ui-button-primary" disabled={busy} onClick={() => void submit()}>
        {busy ? "正在核对页面…" : preview ? "确认保存页面关联" : "预览页面关联"}
      </button> : null}
    </div> : null}
    {notice ? <p role="status">{notice}</p> : null}
  </section>;
}
