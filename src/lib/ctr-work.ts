import { workflowHash } from "./seo-workflow-state";
import { seoLoopReportSchema } from "./seo-loop";
import type { Signal } from "./seo-signals";
export type Ctr=Extract<Signal,{channel:"ctr"}>;
export const ctrReportId=(day:string)=>"seo-loop-"+day.replaceAll("-","")+"-ctr-top10";
export const ctrActionId=(t:Ctr["items"][number])=>"ctr10-"+workflowHash([t.country,t.path,t.query]).slice(0,32);

export function ctrReport(r:Ctr){
  return seoLoopReportSchema.parse({
    id:ctrReportId(r.day),day:r.day,title:"排名前十的低点击关键词",
    summary:"按落地页跟进 "+r.items.length+" 组搜索词。优先核对搜索意图和结果摘要，证据不足时先补查。",
    window:r.start+" 至 "+r.end+" · GSC",sections:[],
    actions:r.items.map(t=>({
      id:ctrActionId(t),kind:"点击率",title:t.query+" · "+t.country,url:"https://flatkey.ai"+t.path,taskId:null,
      reason:[t.country+" · GSC 平均排名 "+t.position,t.impressions+" 次展示",t.clicks+" 次点击",
        t.pairVerified?"已核对关键词与页面":"词页配对待核",t.finalityConfirmed?"已定稿":"数据待定稿",t.comparison.intent].join("，"),
      next:("优先复核前十结果、标题摘要、正文结构、内链和技术问题。"+t.comparison.titleSnippet+" "+t.comparison.structure).slice(0,490)
    }))
  });
}
