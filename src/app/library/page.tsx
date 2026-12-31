import { KeywordLibrary } from "@/components/KeywordLibrary";
import type { WorkspaceSearchParams } from "@/lib/seo-workspace-routes";

export const metadata = { title: "总词库 · Flatkey SEO" };

export default async function LibraryPage({searchParams}: {searchParams: Promise<WorkspaceSearchParams>}) {
  const initial = new URLSearchParams();
  for (const [key, value] of Object.entries(await searchParams)) {
    if (typeof value === "string") initial.set(key, value);
  }
  if(initial.get("view")==="plan"||initial.get("planWeek")==="past"){
    const {WorkDirectory}=await import("@/components/WorkDirectory");
    return <WorkDirectory view="work" library planWeek={initial.get("planWeek")||undefined}/>;
  }
  return <KeywordLibrary initial={initial.toString()} planWeek={initial.get("planWeek") || undefined} />;
}
