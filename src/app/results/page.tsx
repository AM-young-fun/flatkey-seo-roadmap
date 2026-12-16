import { Suspense } from "react";
import { PageHeader } from "@/components/PageHeader";
import { LoopWorkspace } from "@/components/LoopWorkspace";
import workspace from "@/components/SeoWorkspace.module.css";

export const metadata = { title: "消息与增长跟进 · Flatkey SEO" };
export default function Page() {
  return <main className={workspace.shell}>
    <PageHeader active="results" />
    <Suspense fallback={<p role="status">读取增长结果…</p>}><LoopWorkspace /></Suspense>
  </main>;
}
