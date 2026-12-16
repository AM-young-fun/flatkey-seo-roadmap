"use client";

import { FeedbackButton } from "./FeedbackButton";
import Link from "@/components/AppLink";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { PageHeader } from "./PageHeader";
import { UiSelect } from "./UiSelect";
import { useSeoRead } from "./useSeoAnalytics";
import { useActionFeedback } from "./useActionFeedback";
import { actionFailed, actionSucceeded } from "@/lib/interaction-feedback";
import { isSeoKeywordLanguage, keywordLanguageGroup } from "@/lib/seo-keyword-scope";
import { GROWTH_RESEARCH_COUNTRIES, GROWTH_COUNTRY_LABELS } from "@/lib/seo-growth-markets";
import { keywordGoalTask, keywordGoalTaskHref, matchingKeywordGoal, type KeywordGoalInput } from "@/lib/keyword-goals";
import { WORKFLOW_MARKETS, WORKFLOW_SITES, WORKFLOW_LANGUAGE_LABELS, WORKFLOW_SITE_LANGUAGES, type WorkflowLanguage, type WorkflowSnapshot, type WorkflowTask } from "@/lib/seo-workflow";
import workspace from "./SeoWorkspace.module.css";
import styles from "./SeoWorkWorkspace.module.css";

function languageOptions(site: KeywordGoalInput["siteDomain"]) {
  const supported: readonly WorkflowLanguage[] = WORKFLOW_SITE_LANGUAGES[site];
  return GROWTH_RESEARCH_COUNTRIES.filter(country => isSeoKeywordLanguage(WORKFLOW_MARKETS[country]) && supported.includes(WORKFLOW_MARKETS[country]));
}

function bindLanguage(input: KeywordGoalInput, preferred?: string): KeywordGoalInput {
  const options = languageOptions(input.siteDomain);
  const country = options.find(key => keywordLanguageGroup(WORKFLOW_MARKETS[key]) === keywordLanguageGroup(preferred)) ?? options[0];
  return { ...input, language: WORKFLOW_MARKETS[country], country };
}
export function KeywordGoals() {
  const history = useSeoRead<WorkflowSnapshot>("/api/seo/workflow?allHistory=true");
  const [input, setInput] = useState<KeywordGoalInput>({ keyword: "", country: "US", language: "en", siteDomain: "flatkey.ai", business: "GPU", pageUrl: "", owner: "我与 AI", dueDate: "", goal: "" });
  const action = useActionFeedback("正在保存关键词目标…"), busy = action.pending;
  const [message, setMessage] = useState("");
  const [saved, setSaved] = useState<WorkflowTask | null>(null);
  const attempt = useRef<{ identity: string; body: object } | null>(null);
  const change = <K extends keyof KeywordGoalInput>(key: K, value: KeywordGoalInput[K]) => { setInput(previous => bindLanguage({ ...previous, [key]: value }, key === "language" ? value : previous.language)); setSaved(null); setMessage(""); };
  useEffect(() => {
    const params = new URLSearchParams(location.search), site = params.get("site");
    const language = params.get("language");
    const siteDomain = site && WORKFLOW_SITES.includes(site as KeywordGoalInput["siteDomain"]) ? site as KeywordGoalInput["siteDomain"] : "flatkey.ai";
    const invalid = language !== null && !languageOptions(siteDomain).some(country => keywordLanguageGroup(WORKFLOW_MARKETS[country]) === keywordLanguageGroup(language));
    if (invalid) setMessage("原链接的语种不在本站当前规划范围内，请重新选择英语或西班牙语原词。");
    setInput(previous => bindLanguage({ ...previous, siteDomain,
      keyword: invalid ? "" : params.get("keyword") ?? params.get("q") ?? "", pageUrl: invalid ? "" : params.get("targetUrl") ?? "",
      dueDate: new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Shanghai" }).format(new Date()),
    }, language ?? undefined));
  }, []);
  async function save(event: FormEvent) {
    event.preventDefault(); if (!history.data || !action.start()) return;
    setMessage("");
    try {
      const candidate = keywordGoalTask(input, "goal-" + crypto.randomUUID());
      const existing = matchingKeywordGoal(history.data.tasks, candidate);
      if (existing) { setSaved(existing); setMessage("已有相同目标的任务，继续处理原任务即可。"); actionSucceeded("已找到相同目标的原任务。"); return; }
      const identity = JSON.stringify(input);
      if (attempt.current?.identity !== identity) attempt.current = { identity, body: { requestId: crypto.randomUUID(), action: "save_task", expectedVersion: 0, record: candidate } };
      const response = await fetch("/api/seo/workflow", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(attempt.current.body) });
      const body = await response.json();
      if (!response.ok) throw new Error(body.message ?? "目标未保存，请重试。");
      if (!body.stored || !["database", "local_preview"].includes(body.storage)) throw new Error("尚未取得保存回执，请刷新核对。");
      setSaved(body.record); setMessage("已加入工作任务，等待研究与执行。"); history.retry();
      actionSucceeded("关键词目标已保存并加入工作任务。");
    } catch (error) {
      const message = error instanceof Error && error.name === "ZodError" ? "请核对国家对应语言、站点页面地址和必填项。" : error instanceof Error ? error.message : "目标未保存。";
      setMessage(message); actionFailed(message);
    } finally { action.finish(); }
  }
  const language = WORKFLOW_MARKETS[input.country];
  return <main className={workspace.shell}>
    <PageHeader active="opportunities" />
    <div className={workspace.titleRow}><h1 className={workspace.title}>新建关键词目标</h1><Link className={styles.secondary} href="/opportunities">返回关键词列表</Link></div>
    <p className={workspace.description}>仅规划英语与西班牙语关键词。填写目标后加入工作任务。有目标页面则优化现有页面，没有则搭建关键词页面。</p>
    <form className={styles.goalForm} onSubmit={event => void save(event)}>
      <div className={styles.formGrid}>
        <label>站点<UiSelect aria-label="目标站点" value={input.siteDomain} onChange={value => change("siteDomain", value as KeywordGoalInput["siteDomain"])} options={WORKFLOW_SITES.map(value => ({ value, label: value }))} /></label>
        <label>内容语言<UiSelect aria-label="内容语言" value={language} onChange={value => change("language", value as WorkflowLanguage)} options={languageOptions(input.siteDomain).map(key => ({ value: WORKFLOW_MARKETS[key], label: WORKFLOW_LANGUAGE_LABELS[WORKFLOW_MARKETS[key]] }))} /></label>
        <label className={styles.spanAll}>关键词<input required maxLength={300} value={input.keyword} onChange={event => change("keyword", event.target.value)} placeholder={`输入${WORKFLOW_LANGUAGE_LABELS[language]}关键词`} /></label>
        <label className={styles.spanAll}>目标页面（没有则留空）<input type="url" value={input.pageUrl} onChange={event => change("pageUrl", event.target.value)} placeholder="https://flatkey.ai/…" /></label>
        <label>业务<UiSelect aria-label="关键词业务" value={input.siteDomain === "flatkey.ai" ? input.business : "CLUSTER"} onChange={value => change("business", value as KeywordGoalInput["business"])} options={input.siteDomain === "flatkey.ai" ? [{ value: "GPU", label: "GPU" }, { value: "API", label: "API" }] : [{ value: "CLUSTER", label: "集群" }]} /></label>
        <label>希望完成日期<input type="date" required value={input.dueDate} onChange={event => change("dueDate", event.target.value)} /></label>
        <label>负责人<input required maxLength={200} value={input.owner} onChange={event => change("owner", event.target.value)} /></label>
        <label className={styles.spanAll}>目标与要求（可选）<textarea rows={3} maxLength={1000} value={input.goal} onChange={event => change("goal", event.target.value)} /></label>
      </div>
      <p className={styles.muted}>对应市场为{GROWTH_COUNTRY_LABELS[input.country]} · 将创建{input.pageUrl.trim() ? "页面优化" : "关键词页面搭建"}</p>
      <div className={styles.goalActions}><FeedbackButton className={styles.primary} disabled={!history.data} pending={busy} pendingLabel="正在保存目标…" type="submit">保存目标并加入工作任务</FeedbackButton>{saved ? <Link className={styles.secondary} href={keywordGoalTaskHref(saved)}>查看工作任务 →</Link> : null}</div>
      {message ? <p role="status">{message}</p> : null}
      {history.error ? <p role="alert">{history.error} <FeedbackButton className={styles.secondary} type="button" onClick={history.retry} pending={history.pending} pendingLabel="正在读取…">重新读取</FeedbackButton></p> : !history.data ? <p className={styles.muted}>正在核对已有任务…</p> : null}
    </form>
  </main>;
}
