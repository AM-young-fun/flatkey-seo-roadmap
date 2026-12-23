import type { PlatformPanel } from "./platform-snapshot";
import { validRange } from "./seo-date-range";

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

// Current evidence wins over the original batch classification. This function
// explains an audited result only. It cannot grant authority to retire a URL.
function explain(item:Row, panel:PlatformPanel, done:boolean) {
  const window=row(panel.window), start=str(window.start), end=str(window.end);
  const first=str(item.first), dated=validRange({start:first,end});
  const days=dated ? (Date.parse(end)-Date.parse(first))/86400000 : null;
  const age=count(item.age)??days;
  const validAge=dated && days===age;
  const inbound=count(item.inbound), internal=count(item.internal);
  const exactZero=inbound===0 && (item.inboundVerified===true || (item.status==="eligible" && item.reason==="stage"));
  const reported=!exactZero && row(panel.externalCoverage).scope==="detected-links-only";
  const views=count(item.views), clicks=count(item.clicks), conversions=count(item.conversions);
  const blog=item.kind==="blog" || /^\/(?:[a-z]{2}\/)?blog\//.test(str(item.path));
  const archived=blog && !!item.language && !["en","es","pt"].includes(str(item.language));
  const values={views,clicks,conversions,age:validAge?age:null,first:dated?first:null,
    internal,inbound,reported,archived,snapshot:stamp(panel.checkedAt)?panel.checkedAt:null};
  const decision=(state:string,reason:string,title:string,next:string)=>({
    ...values,state,reason,title,next,action:state==="effective" || state==="eligible"?"410":state==="protect"?"protect":"review",
  });
  if (done) return decision("effective","live","生产页已返回 HTTP 410","继续检查站点地图和残留内链");
  if (inbound) return decision("protect","inbound","已发现 "+inbound+" 条外部入链","保留页面和原有内链，继续观察");
  const traffic=[views && views+" 次浏览", clicks && clicks+" 次搜索点击", conversions && conversions+" 次转化"].filter(Boolean);
  if (traffic.length) return decision("protect","traffic","已有 "+traffic.join("、"),"保留页面，继续观察流量");
  if (views===null) return decision("pending","views","浏览量未知","补齐该网址的 GA4 逐日记录");
  if (!validAge || age===null) return decision("pending","age","首发日期或上线天数待核","核对首次上线日期，按完整日重新计算");
  if (age<60) return decision("observing","age","上线仅 "+age+" 个完整日，未满 60 天","再观察 "+(60-age)+" 天后核对完整流量");
  if (!validRange({start,end}) || Date.parse(end)-Date.parse(start)!==59*86400000)
    return decision("pending","window","缺少连续 60 个完整日的数据","补齐洛杉矶日期范围后复查");
  if (item.redirectTarget===true || item.reason==="redirect")
    return decision("hold","redirect","该页是现有 301 的目标页",archived?"历史博客只读，复核跳转来源":"先复核跳转来源，避免断链");
  if (item.locked===true || item.reason==="inProgress")
    return decision("hold","inProgress","该网址有正在处理的任务","待原任务完成后复核");
  if (archived || item.reason==="archived")
    return decision("readonly","archived","该语种的历史博客只读","保留原址监测，不改内链或页面");
  if (inbound===null || reported) return decision("pending","inbound","外部入链尚未核实","核对该网址的完整外链记录");
  if (internal) return decision("cleanup","removeInternal","已发现 "+internal+" 个站内来源页","先准备清理内链，修改后全站复查归零");
  if (internal===null) return decision("pending","internalUnknown","全站内链尚未查清","核查全站引用，确认内链是否归零");
  if (item.status==="eligible" && item.reason==="stage")
    return decision("eligible","stage","连续 60 天零浏览，内外链均为零","提交预发布验收，尚未执行 410");
  return decision("pending","review","页面核验尚未完成","补齐原始核验记录后再判断");
}

export function lifecycleLists(data: PlatformPanel) {
  const all = new Map<string, Row>(), scope = new Set<string>();
  const groups: Record<Tab, Row[]> = { "301": [], "410": [], model: [] };
  const pathOf = (r: Row) => publicPath(r.path || r.url);
  for (const item of records(data.rows)) {
    const path = pathOf(item);
    if (!path) continue;
    all.set(path, { ...item, path });
    if (["pending", "eligible", "410", "retired"].includes(str(item.status)) ||
        item.views===0 || item.recommendation === "410") scope.add(path);
  }
  for (const item of records(data.candidates)) {
    const path = pathOf(item);
    if (!path) continue;
    scope.add(path);
    all.set(path, { ...item, path, language: item.locale, views: item.gaViews, clicks: item.gscClicks,
      age:item.ageDays, first:item.firstPublished,
      impressions: item.gscImpressions, inbound: item.externalLinks, internal: item.internalLinks, ...all.get(path) });
  }
  const review = new Map<string, Row>();
  for (const plan of [...records(data.batchPlans), row(data.batchPlan)]) {
    for (const batch of records(plan.batches)) for (const item of records(batch.items)) {
      const path = pathOf(item);
      if (!path) continue;
      scope.add(path);
      if (!review.has(path) || stamp(item.reviewedAt) > stamp(review.get(path)?.reviewedAt)) review.set(path, item);
      if (!all.has(path)) all.set(path, { ...item, path, language: item.locale });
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
      scope.add(path);
      if (!all.has(path)) all.set(path, {path, language: path.match(/^\/([a-z]{2})\//)?.[1] ?? "en"});
    }
  }
  for (const [path, item] of all) {
    const base = { ...item, path, language: item.language || item.locale, target: publicPath(item.target) };
    if (item.kind === "model") {
      groups.model.push({ ...base, action: "optimize", state: item.phase || "review" });
    } else if (item.status === "redirect" || item.recommendation === "301") {
      groups["301"].push({ ...base, action: "301", state: item.status === "redirect" ? "registered" : "pending" });
    } else if (scope.has(path)) {
      const reviewed = review.get(path);
      const evidence = row(reviewed?.evidence);
      const live = checks.get(path);
      const proof = stamp(evidence.checkedAt) > stamp(live?.checkedAt) ? evidence : live;
      const done = proof === live && live?.http === 410;
      groups["410"].push({ ...base,...explain(base,data,done),evidence:proof,
        evidenceType:proof===live?"production":"sample" });
    }
  }
  groups["410"].sort((a,b) => Number(b.state === "effective") - Number(a.state === "effective"));
  return groups;
}
