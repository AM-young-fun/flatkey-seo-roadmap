import { WorkDirectory } from "@/components/WorkDirectory";
import {WeeklyBoard} from "@/components/WeeklyBoard";
import { BacklinkWorkspace } from "@/components/BacklinkWorkspace";

export const metadata = { title: "外链库 · Flatkey SEO" };

export default async function BacklinksPage({ searchParams }: { searchParams: Promise<{ taskId?: string;view?:string;planWeek?:string;section?:string }> }) {
  const { taskId,view,planWeek,section } = await searchParams;
  const ledger=["all","scope","free-review","todo","due","visits","live","cost"].includes(view??"");
  if (!taskId && !ledger && !section) return <WorkDirectory view="backlinks" planWeek={planWeek} />;
  if(!taskId&&!ledger)return <WeeklyBoard view="backlinks" initialSection={section==="unplanned"?"unplanned":""} initialWeek={typeof planWeek==="string"?planWeek:undefined}/>;
  return <BacklinkWorkspace key={taskId} taskId={typeof taskId === "string" ? taskId : ""} />;
}
