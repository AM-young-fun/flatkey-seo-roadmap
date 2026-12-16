import { BacklinkWorkspace } from "@/components/BacklinkWorkspace";

export const metadata = { title: "外链建设 · Flatkey SEO" };

export default async function BacklinksPage({ searchParams }: { searchParams: Promise<{ taskId?: string }> }) {
  const { taskId } = await searchParams;
  return <BacklinkWorkspace key={taskId} taskId={typeof taskId === "string" ? taskId : ""} />;
}
