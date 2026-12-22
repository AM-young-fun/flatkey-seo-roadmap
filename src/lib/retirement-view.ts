import type { PlatformPanel } from "./platform-snapshot";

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

export function lifecycleLists(data: PlatformPanel) {
  const all = new Map<string, Row>(), scope = new Set<string>();
  const groups: Record<Tab, Row[]> = { "301": [], "410": [], model: [] };
  const pathOf = (r: Row) => publicPath(r.path || r.url);
  for (const item of records(data.rows)) {
    const path = pathOf(item);
    if (!path) continue;
    all.set(path, { ...item, path });
    if (["pending", "eligible", "410", "retired"].includes(str(item.status)) || item.recommendation === "410") scope.add(path);
  }
  for (const item of records(data.candidates)) {
    const path = pathOf(item);
    if (!path) continue;
    scope.add(path);
    all.set(path, { ...item, path, language: item.locale, views: item.gaViews, clicks: item.gscClicks,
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
        stamp(check.checkedAt) <= stamp(checks.get(path)?.checkedAt)) continue;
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
      const protect = item.status === "protected" || (reviewed?.evidenceCurrent === true && reviewed.decision === "protect");
      const state = done ? "effective" : protect ? "protect" : item.status === "eligible" ? "eligible" :
        (reviewed?.reviewedAt || item.decision === "hold" || item.recommendation === "hold") ? "hold" : "pending";
      groups["410"].push({ ...base, action: done || state === "eligible" ? "410" : protect ? "protect" : "review",
        state, reason: done ? "" : item.reason || reviewed?.reason, evidence: proof });
    }
  }
  groups["410"].sort((a,b) => Number(b.state === "effective") - Number(a.state === "effective"));
  return groups;
}
