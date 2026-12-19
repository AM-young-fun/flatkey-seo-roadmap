import {WeeklyBoard} from "@/components/WeeklyBoard";
import { BacklinkWorkspace } from "@/components/BacklinkWorkspace";

export const metadata = { title: "外链建设 · Flatkey SEO" };

export default async function BacklinksPage({ searchParams }: { searchParams: Promise<{ taskId?: string;view?:string;planWeek?:string;section?:string }> }) {
  const { taskId,view,planWeek,section } = await searchParams;
  if(!taskId&&view!=="all")return <WeeklyBoard view="backlinks" initialSection={section==="unplanned"?"unplanned":""} initialWeek={typeof planWeek==="string"?planWeek:undefined}/>;
  return <BacklinkWorkspace key={taskId} taskId={typeof taskId === "string" ? taskId : ""} />;
}
