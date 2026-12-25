import type { TrafficDisplay } from "./traffic-display";
import type { BehaviorDisplay } from "./behavior-display";

type Week = NonNullable<TrafficDisplay>[number];
type Events = NonNullable<BehaviorDisplay>["weeks"][number];
type PathStats = NonNullable<NonNullable<Events["signup"]>["paths"]>;
type PathKey = NonNullable<PathStats["modules"]>[number]["group"];
type TrafficKey = keyof NonNullable<Week["landing"]>["buckets"];

export const sections = [
  ["summary", "数据汇总"], ["site", "首页与其他功能页"], ["gpu", "GPU"], ["prompt", "Prompt"],
  ["api", "API"], ["content", "其他博客与工具"], ["peers", "其他站群"], ["unassigned", "归属待核"],
] as const;
export type Section = typeof sections[number][0];

const sessionGroups: Record<Exclude<Section,"summary" | "peers">, TrafficKey[]> = {
  site:["home","other"], gpu:["gpu","gpuContent"], prompt:["prompt","promptContent"],
  api:["api","apiContent"], content:["blog","tool"], unassigned:["nonPublic","unassigned","unclassified"],
};
const eventGroups: Record<keyof typeof sessionGroups,PathKey[]> = {
  site:["home","other"], gpu:["gpu"], prompt:["prompt"], api:["api"], content:["blog","tool"],
  unassigned:["ambiguous","otherCandidate","unknown","unclassified"],
};
export const details = {
  site:[["首页","home"],["其他功能页","other"]], gpu:[["GPU 功能页","gpu"],["GPU 博客与工具","gpuContent"]],
  prompt:[["Prompt 功能页","prompt"],["Prompt 博客与工具","promptContent"]],
  api:[["API 功能页","api"],["API 博客与工具","apiContent"]],
  content:[["其他博客","blog"],["其他工具","tool"]],
  unassigned:[["非公开入口","nonPublic"],["未分配","unassigned"],["未分类","unclassified"]],
} as const;

function matched(w:Week, report?:BehaviorDisplay) {
  if (!report?.aligned || report.cutoff!==report.weeks[0]?.end) return;
  const week=report.weeks.find(p=>p.start===w.start && p.end===w.end);
  if(!week || !!week.purchase!==!!w.organic || (week.purchase && (week.purchase.events!==w.organic?.events ||
      week.purchase.micros!==w.organic.micros || week.purchase.users!==w.organic.payers)))return;
  return week;
}
function events(rows:PathStats | null | undefined, keys:readonly PathKey[], field:"events" | "micros") {
  const matched=rows?.modules?.filter(r=>keys.includes(r.group));
  if(!matched?.length)return null;
  return matched.reduce((n,r)=>n+r[field],0);
}
export function moduleWeek(w:Week,report?:BehaviorDisplay) {
  const week=matched(w,report);
  const signup=week?.signup, purchase=week?.purchase;
  const total={sessions:w.landing?.sessions??null,registrations:signup?.events??null,
    revenue:w.organic?.micros??null,orders:w.organic?.events??null};
  const rows=Object.keys(sessionGroups).map(id=>{
    const key=id as keyof typeof sessionGroups;
    const sessions=w.landing?sessionGroups[key].reduce((n,k)=>n+(w.landing?.buckets[k]??0),0):null;
    const unassigned=key==="unassigned";
    const registered=events(signup?.paths,eventGroups[key],"events");
    const excluded=unassigned?signup?.paths?.excluded??0:0;
    return {key,sessions,registrations:excluded?(registered??0)+excluded:registered,
      revenue:events(purchase?.paths,eventGroups[key],"micros"),orders:events(purchase?.paths,eventGroups[key],"events")};
  });
  const peerRows=w.peers.filter(p=>p.sessions!=null);
  const peerTotal=peerRows.length?peerRows.reduce((n,r)=>n+(r.sessions??0),0):null;
  return {total, rows, signupUsers:signup?.users??null, payers:w.organic?.payers??null,
    coverage:peerRows.length,peerTotal,peers:w.peers, all:w.all?.micros??null,
    residual:w.landing?.residual??null,excluded:signup?.paths?.excluded??null,
    missingDetails:!signup?.paths?.modules||!purchase?.paths?.modules,
    unknowns:([["跨域重名","ambiguous"],["其他主机","otherCandidate"],["路径不明","unknown"],["路径未分类","unclassified"]] as const)
      .map(([title,key])=>({title,registrations:events(signup?.paths,[key],"events"),
        orders:events(purchase?.paths,[key],"events"),revenue:events(purchase?.paths,[key],"micros")}))};
}
export function moduleOverview(windows?:TrafficDisplay,report?:BehaviorDisplay) {
  if(!windows?.[1])return null;
  const [a,b]=windows;
  const aligned=report?.aligned && report.cutoff===a.end && report.weeks.length===2 &&
    report.weeks.every((w,i)=>w.start===windows[i]?.start&&w.end===windows[i]?.end) ? report:null;
  return {current:moduleWeek(a,aligned),prior:moduleWeek(b,aligned),
    provisional:windows.some(w=>[w.organic,w.all,w.landing,...w.peers].some(v=>v?.freshness==="intraday"))};
}
