import { seoToday, workWeekDateRange } from "@/lib/seo-date-range";
import {LibraryOverview} from "@/components/LibraryOverview";
import { SeoOverview } from "@/components/SeoOverview";

export const metadata = { title: "总览 · Flatkey SEO" };

export default async function Page({searchParams}:{searchParams:Promise<Record<string,string|string[]|undefined>>}) {
  const params=await searchParams;
  if(params.view==="analysis"||params.start||params.end||params.module)return <SeoOverview />;
  return <LibraryOverview initialWeek={typeof params.planWeek==="string"?params.planWeek:workWeekDateRange(seoToday()).start}/>;
}
