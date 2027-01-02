import {dailyTopicMap} from "../../../../lib/daily-topicmap";
import {weekTemplate} from "../../../../../scripts/lib/flatkey-weekly.cjs";
import { authorizeWorkflow, workflowErrorResponse, workflowHeaders } from "@/lib/seo-workflow-http";
import { WorkflowError } from "@/lib/seo-workflow-state";
import { countOpportunities,opportunityWeek } from "@/lib/backlink-receipts";
import { directoryQuotes, weeklyBacklinks } from "@/lib/services/backlinks";
import { loadPanel } from "@/lib/services/platform-panels";
import { loadWorkflowSnapshot } from "@/lib/services/seo-workflow";
import { loadSavedHotspotTopics } from "@/lib/services/growth-hotspots";
import { backlinkDirectory, validDirectoryWeek, workDirectory, proposedWeek, matchSelectedContent } from "@/lib/work-directory";
import {outreachStats} from "@/lib/outreach-stats";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: Request) {
  try {
    if (request.headers.has("authorization")) throw new WorkflowError("human_required", "请使用网页登录。", 403);
    const { actor, localPreview } = await authorizeWorkflow(request);
    if (actor !== "human" || (process.env.NODE_ENV === "development" && !localPreview))
      throw new WorkflowError("human_required", "请使用网页登录。", 403);

    const params = new URL(request.url).searchParams;
    const view = params.get("view") ?? "work";
    const planWeek = params.get("planWeek") ?? "all";
    const now = new Date();
    if ((view !== "work" && view !== "backlinks") || params.getAll("view").length > 1)
      throw new WorkflowError("invalid_view", "操作参数无效", 400);
    if (params.getAll("planWeek").length > 1 || !validDirectoryWeek(planWeek, now))
      throw new WorkflowError("invalid_week", "请选择有效的周五日期。", 400);

    if (view === "backlinks") {
      const book=await weeklyBacklinks(localPreview);
      const quotes=await directoryQuotes(book,now,localPreview);
      const directory=backlinkDirectory(book.items,planWeek,now,book.landingChecks,quotes);
      let outreach=null;
      try { outreach=outreachStats(book,now,undefined,undefined,new Set(directory.rows.map(t=>t.id))); }
      catch { directory.warnings.push("送达与回复凭据暂时无法核实。"); }
      return Response.json({...directory,
        outreach,
        ledgerVersion:book.ledgerVersion,
        opportunities:{week:opportunityWeek(now),used:countOpportunities(book,now),limit:2}}, {headers:workflowHeaders});
    }

    const [snapshot,knowledge] = await Promise.all([
      loadWorkflowSnapshot({ allHistory: true }, localPreview),
      planWeek==="all"||planWeek==="past"?null:loadPanel("knowledge",localPreview).catch(()=>null),
    ]);
    const topics = new Map<string, string>();
    const warnings: string[] = [];
    const ids = new Set<string>();
    for (const t of snapshot.tasks) {
      if (t.siteDomain === "flatkey.ai" && !t.deletedAt && t.topicId) ids.add(t.topicId);
    }
    if (ids.size && !localPreview) {
      try {
        const records = await loadSavedHotspotTopics([...ids], localPreview);
        for (const t of records) {
          if (t.sites.some(site => site.siteDomain === "flatkey.ai")) topics.set(t.id, t.text);
        }
      } catch {
        // Task status still comes from the original ledger. Only topic hints degrade.
        warnings.push("话题关系图读取失败");
      }
    }
    const data = workDirectory(snapshot, topics, planWeek, now, knowledge);
    if (!localPreview && planWeek!=="all" && planWeek!=="past") {
      try {
        const {readSignal}=await import("@/lib/services/seo-signals");
        const schedule=data.schedule?.start===planWeek?data.schedule:weekTemplate(planWeek);
        const record=await readSignal(schedule.end,"keyword-plan",13,undefined,schedule.start);
        data.keywordPlan=proposedWeek(schedule,record?.report);
        matchSelectedContent(data.keywordPlan,snapshot,now);
        const {slots,start}=schedule;
        const breakdown=data.schedule?.breakdown;
        if(breakdown?.dailyTopicMap)breakdown.dailyTopicMap=dailyTopicMap(start,slots,record?.report);
      } catch {
        warnings.push("关键词排期暂时无法读取");
      }
    }
    return Response.json({ ...data, warnings }, { headers: workflowHeaders });
  } catch (error) {
    return workflowErrorResponse(error);
  }
}
