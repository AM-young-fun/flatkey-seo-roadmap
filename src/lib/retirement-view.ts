import type { PlatformPanel } from "./platform-snapshot";
import { validRange, collectionDateRange, shiftDay } from "./seo-date-range";

type Row = Record<string, unknown>;
type Tab = "301" | "410" | "model";
const row = (v: unknown): Row => v && typeof v === "object" && !Array.isArray(v) ? v as Row : {};
const records = (v: unknown): Row[] => Array.isArray(v) ? v.map(row) : [];
const str = (v: unknown) => typeof v === "string" ? v.trim() : "";
const stamp = (v: unknown) => /^\d{4}-\d\d-\d\dT/.test(str(v)) && Number.isFinite(Date.parse(str(v))) ? Date.parse(str(v)) : 0;
const site = "https://flatkey.ai";

export function publicPath(input: unknown) {
  const v = str(input);
  if (!v || /[\s\\?#]/.test(v) || v.startsWith("//")) return "";
  const url = v.startsWith("/") ? site + v : v;
  try {
    const u = new URL(url);
    if (u.origin !== site || url !== site + u.pathname || u.pathname === "/") return "";
    return u.pathname;
  } catch { return ""; }
}

const count = (v:unknown): number|null => typeof v==="number" && Number.isSafeInteger(v) && v>=0 ? v : null;

// The inventory is a superset. Only the current URL observation can admit a
// page. A retired URL may already be absent from the latest sitemap.
function explain(item:Row, panel:PlatformPanel, done:boolean) {
  const window=row(panel.window), start=str(window.start), end=str(window.end);
  const first=str(item.first), dated=validRange({start:first,end});
  const days=dated ? (Date.parse(end)-Date.parse(first))/86400000 : null;
  const age=count(item.age);
  const inbound=count(item.inbound), internal=count(item.internal);
  const exactZero=inbound===0 && item.inboundVerified===true;
  const reported=!exactZero && row(panel.externalCoverage).scope==="detected-links-only";
  const views=count(item.views), clicks=count(item.clicks), conversions=count(item.conversions);
  const values={views,clicks,conversions,age:days===age?age:null,first:dated?first:null,
    internal,inbound,reported,snapshot:stamp(panel.checkedAt)?panel.checkedAt:null};
  const decision=(state:string,reason:string,title:string,next:string)=>({
    ...values,state,reason,title,next,action:state==="effective" || state==="eligible"?"410":"review",
  });
  if (done) return decision("effective","live","生产页已返回 HTTP 410","继续检查站点地图和残留内链");

  const route=/^\/(?:(es|pt|de|fr|ja|id|ru|vi|zh)\/)?(blog|tools)\/[a-z0-9][a-z0-9_-]*(\/[a-z0-9][a-z0-9_-]*)?$/.exec(str(item.path));
  if (!route || (route[1] || "en")!==item.language || item.kind !== (route[2]==="tools"?"tool":"blog") ||
      (route[2]==="blog" && (!["en","es","pt"].includes(str(item.language)) || route[3])) ||
      !["pending","eligible"].includes(str(item.status)) || item.locked!==false || item.redirectTarget!==false ||
      ["archived","redirect","inProgress","traffic","age"].includes(str(item.reason))) return null;
  // Both boundaries are Los Angeles dates supplied by the finalized scan.
  // The publication day is partial and must precede the entire rolling window.
  if (!validRange({start,end}) || Date.parse(end)-Date.parse(start)!==59*86400000 ||
      age===null || age<60 || days!==age || first>=start || views!==0 || clicks || conversions || inbound) return null;
  if (panel.sourceDay) {
    if (!validRange({start:end,end:panel.sourceDay})) return null;
    const cutoff=collectionDateRange(60,new Date(panel.sourceDay+"T11:00:00+08:00")).end;
    if (end>cutoff || end<shiftDay(cutoff,-3)) return null;
  }
  if (!exactZero) return decision("pending","inbound","外部入链尚未核实","核对该网址的完整外链记录");
  if (clicks===0 && conversions===0) {
    if (internal && item.reason==="removeInternal") return decision("cleanup","removeInternal","已发现 "+internal+" 个站内来源页","先准备清理内链，修改后全站复查归零");
    if (internal===null) return decision("pending","internalUnknown","全站内链尚未查清","核查全站引用，确认内链是否归零");
    if (internal===0 && item.status==="eligible" && item.reason==="stage")
      return decision("eligible","stage","连续 60 天零浏览，内外链均为零","提交预发布验收，尚未执行 410");
  }
  return decision("pending","review","页面核验尚未完成","补齐原始核验记录后再判断");
}

export function lifecycleLists(data: PlatformPanel) {
  const all = new Map<string, Row>();
  const groups: Record<Tab, Row[]> = { "301": [], "410": [], model: [] };
  const pathOf = (r: Row) => publicPath(r.path || r.url);
  for (const item of records(data.rows)) {
    const path = pathOf(item);
    if (!path) continue;
    all.set(path, { ...item, path });
  }
  // Frozen assignments and old candidate lists are audit evidence only.
  const review = new Map<string, Row>();
  for (const plan of [...records(data.batchPlans), row(data.batchPlan)]) {
    for (const batch of records(plan.batches)) for (const item of records(batch.items)) {
      const path = pathOf(item);
      if (!path) continue;
      if (!review.has(path) || stamp(item.reviewedAt) > stamp(review.get(path)?.reviewedAt)) review.set(path, item);
    }
  }
  const checks = new Map<string, Row>();
  for (const check of records(data.productionChecks)) {
    const path = pathOf(check);
    if (!path || !/^\/(?:[a-z]{2}\/)?(?:blog|tools)\/.+/.test(path) ||
        !stamp(check.checkedAt) || typeof check.http !== "number" ||
        stamp(check.checkedAt) < stamp(checks.get(path)?.checkedAt)) continue;
    if (stamp(check.checkedAt)>Date.now() ||
        (stamp(check.checkedAt) === stamp(checks.get(path)?.checkedAt) && check.http!==checks.get(path)?.http)) {
      checks.set(path,{checkedAt:check.checkedAt,conflict:true});
      continue;
    }
    checks.set(path, check);
    if (check.http === 410) {
      if (!all.has(path)) all.set(path, {path, language: path.match(/^\/([a-z]{2})\//)?.[1] ?? "en"});
    }
  }
  for (const [path, item] of all) {
    const base = { ...item, path, language: item.language || item.locale, target: publicPath(item.target) };
    if (item.kind === "model") {
      groups.model.push({ ...base, action: "optimize", state: item.phase || "review" });
    } else if (item.status === "redirect" || item.recommendation === "301") {
      groups["301"].push({ ...base, action: "301", state: item.status === "redirect" ? "registered" : "pending" });
    } else {
      const reviewed = review.get(path);
      const evidence = row(reviewed?.evidence);
      const live = checks.get(path);
      const proof = stamp(evidence.checkedAt) > stamp(live?.checkedAt) ? evidence : live;
      const done = proof === live && live?.http === 410;
      const decision = explain(base,data,done);
      if (!decision) continue;
      groups["410"].push({ ...base,...decision,evidence:proof,
        evidenceType:proof===live?"production":"sample" });
    }
  }
  groups["410"].sort((a,b) => Number(b.state === "effective") - Number(a.state === "effective"));
  return groups;
}
