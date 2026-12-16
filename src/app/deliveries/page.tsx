import { WorkspaceFrame } from "@/components/WorkspaceFrame";
import { SeoWorkWorkspace } from "@/components/SeoWorkWorkspace";

export const metadata = { title: "发布记录 · Flatkey SEO" };

export default function Page() {
  return <WorkspaceFrame active="deliveries" title="发布记录"><SeoWorkWorkspace view="deliveries" framed /></WorkspaceFrame>;
}
