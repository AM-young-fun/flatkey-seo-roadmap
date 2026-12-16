import { OptimizationEffects } from "@/components/OptimizationEffects";
import { WorkspaceFrame } from "@/components/WorkspaceFrame";
import workspace from "@/components/SeoWorkspace.module.css";

export const metadata = { title: "优化效果 · Flatkey SEO" };

export default function Page() {
  return <WorkspaceFrame active="optimization-effects" title="优化效果">
    <div className={workspace.pageSection}><OptimizationEffects /></div>
  </WorkspaceFrame>;
}
