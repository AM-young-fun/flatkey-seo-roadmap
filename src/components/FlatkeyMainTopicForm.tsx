"use client";

import { useRef, useState, type FormEvent } from "react";
import { SeoAnchor } from "@/components/SeoAnchor";

type TopicReceipt = { id: string; text: string; created: boolean };

export function FlatkeyMainTopicForm() {
  const submitting = useRef(false);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [receipt, setReceipt] = useState<TopicReceipt | null>(null);
  const [notice, setNotice] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = text.trim();
    if (!name || submitting.current) return;
    submitting.current = true;
    setBusy(true);
    setReceipt(null);
    setNotice("");
    try {
      const response = await fetch("/api/topics", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ createOnly: true, siteDomain: "flatkey.ai", type: "MAIN", text: name }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result?.message ?? "主话题登记未完成");
      const topic = result?.topic;
      if (result?.siteDomain !== "flatkey.ai" || result.readbackVerified !== true || typeof result.created !== "boolean"
        || topic?.text !== name || topic.type !== "MAIN" || topic.active !== true || topic.parentId !== null
        || typeof topic.id !== "string" || !topic.id.trim()) {
        throw new Error("暂未核实登记回执，请用相同名称重试");
      }
      setReceipt({ id: topic.id, text: topic.text, created: result.created });
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "主话题登记未确认");
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

  return <section className="dailyPanel" aria-labelledby="flatkey-topic-heading">
    <h2 id="flatkey-topic-heading">登记 Flatkey 主话题</h2>
    <form onSubmit={submit} className="pageAuditActions">
      <label>主话题名称 <input type="text" required maxLength={220} value={text} disabled={busy} onChange={event => {
        setText(event.currentTarget.value);
        setReceipt(null);
        setNotice("");
      }} /></label>
      <button className="pageAuditSave" type="submit" disabled={busy || !text.trim()}>{busy ? "正在核对…" : "核对并登记"}</button>
    </form>
    {receipt ? <div>
      <p role="status">{receipt.created ? "已登记并读回" : "已读回现有主话题"} · {receipt.text} · ID <code>{receipt.id}</code></p>
      <SeoAnchor href="/keyword-topic-association">前往原词话题关联</SeoAnchor>
    </div> : null}
    {notice ? <p role="status">{notice}</p> : null}
  </section>;
}
