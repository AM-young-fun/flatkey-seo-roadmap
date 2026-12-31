import { ColdLibrary } from "@/components/ColdLibrary";

export const metadata = { title: "冷启动目录库 · Flatkey SEO" };

export default async function ColdLibraryPage({ searchParams }: {
  searchParams: Promise<{ site?: string; planWeek?: string; submitDirs?: string }>;
}) {
  const { site, planWeek, submitDirs } = await searchParams;
  return <ColdLibrary includeSubmitDirs={submitDirs === "include"} site={typeof site === "string" ? site : undefined}
    planWeek={typeof planWeek === "string" ? planWeek : undefined} />;
}
