"use client";

import { FeedbackButton } from "@/components/FeedbackButton";
import { PageHeader } from "@/components/PageHeader";
import workspace from "@/components/SeoWorkspace.module.css";
import { usePathname } from "next/navigation";
import { useTransition } from "react";

export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const [pending, startTransition] = useTransition();
  const login = usePathname() === "/login";
  const assetFailure = error.name === "ChunkLoadError" || /loading (?:css )?chunk|failed to load chunk|importing a module script|dynamically imported module/i.test(error.message);
  return <main className={workspace.shell}>
    {!login && <PageHeader active="loading" />}
    <section className="feedback-page-error" role="alert">
      <h1>页面暂时无法打开</h1>
      <p>{assetFailure ? "页面资源没有加载完整，请重新加载当前地址。" : "请重试。已保存的数据会保留。"}</p>
      <div>
        {!assetFailure && <FeedbackButton className="ui-button" pending={pending} pendingLabel="正在重试…" onClick={() => startTransition(reset)}>重试</FeedbackButton>}
        <button type="button" className="ui-button" onClick={() => window.location.reload()}>重新加载页面</button>
        {!login && <button type="button" className="ui-button" onClick={() => window.location.assign("/")}>返回总览</button>}
      </div>
    </section>
  </main>;
}
