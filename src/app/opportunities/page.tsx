import { notFound, redirect } from "next/navigation";
import { collectionPeriod } from "@/components/growth-collection-period";
import { OriginalLabsReview } from "@/components/OriginalLabsReview";
import {WeeklyBoard} from "@/components/WeeklyBoard";
import { ConfirmedKeywordTargets } from "@/components/ConfirmedKeywordTargets";
import { GrowthCollectionReview } from "@/components/GrowthCollectionReview";
import { KeywordOpportunities } from "@/components/KeywordOpportunities";
import { KeywordDetails } from "@/components/KeywordDetails";
import { PageHeader } from "@/components/PageHeader";
import { PagePriorityWorkspace } from "@/components/PagePriorityWorkspace";
import workspace from "@/components/SeoWorkspace.module.css";
import { KeywordGoals } from "@/components/KeywordGoals";
import { GrowthTopicWorkspace } from "@/components/GrowthTopicWorkspace";
import { parseGrowthKeywordTab } from "@/components/growth-topic-view";

export const metadata = { title: "关键词建设 · Flatkey SEO" };

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  if (params.view === "library" || Object.keys(params).every(k => k === "planWeek")) {
    const initial = new URLSearchParams();
    for (const [key,value] of Object.entries(params)) if (typeof value === "string") initial.set(key,value);
    initial.delete("view");
    redirect("/library" + (initial.size ? "?" + initial.toString() : ""));
  }
  if (params.view === "collection") {
    const period = collectionPeriod(params);
    if (!period || (params.device !== undefined && (params.device !== "mobile" && params.device !== "desktop"
      || params.periodKey !== undefined || params.supplement !== undefined))) notFound();
    return <main className={workspace.shell}><PageHeader active="opportunities" /><div className={workspace.pageSection}>
      {params.periodKey !== undefined
        ? <OriginalLabsReview key={period.key} periodKey={period.key} />
        : <GrowthCollectionReview key={period.key + String(params.supplement === "1") + String(params.device)} device={params.device === "mobile" ? "mobile" : "desktop"} supplement={params.supplement === "1"} />}
    </div></main>;
  }
  if (params.view === "priority") return <main className={workspace.shell}>
    <PageHeader active="opportunities" />
    <div className={workspace.pageSection}><PagePriorityWorkspace /></div>
  </main>;
  if (params.view === "new") return <KeywordGoals />;
  if (params.view === "analysis" || params.details || params.targetUrl) return <KeywordOpportunities />;
  if (params.view === "legacy" || params.keyword || params.status || params.business) return <KeywordDetails initialBusiness={params.business === "FLATKEY_API" || params.business === "CLOUD_GPU" ? params.business : "all"}
    initialSearch={typeof params.keyword === "string" ? params.keyword : ""} initiallyOptimized={params.status === "optimized"} />;
  if (!params.tab && !params.target && !params.pool && !params.topic && !params.publishedView && !params.hotspotTopic) {
    if(!params.view&&!params.site&&!params.language&&!params.q)return <WeeklyBoard view="keywords" initialHot={params.focus === "hot" && !params.section}
      initialWeek={typeof params.planWeek==="string"?params.planWeek:undefined}
      initialSection={params.section==="assets"||params.section==="inventory"||params.section==="issues"||params.section==="archive"?params.section:""}/>;
    const value = (key: string) => typeof params[key] === "string" ? params[key].slice(0, 240) : "";
    const initial = { site: value("site") || "all",
      language: value("language") || "all", search: value("q") };
    return <ConfirmedKeywordTargets key={JSON.stringify(initial)} initial={initial} />;
  }
  const tab = parseGrowthKeywordTab(params.tab);
  const hotspots = tab === "hotspots";
  const hotspotTopic = hotspots && typeof params.hotspotTopic === "string" ? params.hotspotTopic : undefined;
  const hotspotPage = typeof params.hotspotPage === "string" && /^[1-9]\d*$/.test(params.hotspotPage) ? Number(params.hotspotPage) : 1;
  return <GrowthTopicWorkspace initialTab={tab} initialSearch={typeof params.q === "string" ? params.q : ""}
    planWeek={typeof params.planWeek === "string" && /^(?:past|\d{4}-\d\d-\d\d)$/.test(params.planWeek) ? params.planWeek : undefined}
    hotspotTopic={hotspotTopic} hotspotActive={params.hotspotActive === "1"} hotspotPage={Number.isSafeInteger(hotspotPage) ? hotspotPage : 1} />;
}
