import { PlatformKnowledgePage } from "@/components/PlatformKnowledgePage";

export const metadata = { title: "SEO 研究与运营 · Flatkey SEO" };

export default async function Page({ searchParams }: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const field = (key: string) => typeof params[key] === "string" ? params[key] : "";
  const initial = { site: field("site"), country: field("country"), q: field("q"), tab: field("tab"), planWeek: field("planWeek"), record: field("record") };
  return <PlatformKnowledgePage key={JSON.stringify(initial)} kind="knowledge" initial={initial} />;
}
