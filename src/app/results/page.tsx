import { WorkspaceFrame } from "@/components/WorkspaceFrame";
import { LoopWorkspace } from "@/components/LoopWorkspace";
import { views, loopView } from "@/lib/seo-loop-views";

type Props = { searchParams: Promise<{ view?: string | string[] }> };

export async function generateMetadata({ searchParams }: Props) {
  return { title: views[loopView((await searchParams).view)] + " · Flatkey SEO" };
}

export default async function Page({ searchParams }: Props) {
  const title = views[loopView((await searchParams).view)];
  return <WorkspaceFrame active="results" title={title}><LoopWorkspace /></WorkspaceFrame>;
}
