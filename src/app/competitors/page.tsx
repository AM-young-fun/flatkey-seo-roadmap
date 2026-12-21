import { PlatformKnowledgePage } from "@/components/PlatformKnowledgePage";

export const metadata = { title: "竞品分析 · Flatkey SEO" };

export default async function Page({ searchParams }: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const field = (key: string) => typeof params[key] === "string" ? params[key] : "";
  const initial = { site: field("site"), country: field("country"), q: field("q"), tab: field("tab") };
  return <PlatformKnowledgePage key={JSON.stringify(initial)} kind="competitors" initial={initial} />;
}
