import { WorkspaceFrame } from "@/components/WorkspaceFrame";
import { LoopWorkspace } from "@/components/LoopWorkspace";

export const metadata = { title: "消息与增长跟进 · Flatkey SEO" };

export default function Page() {
  return <WorkspaceFrame active="results" title="消息中心"><LoopWorkspace /></WorkspaceFrame>;
}
