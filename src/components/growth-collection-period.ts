import { serpPeriod, storedSerpPeriod } from "@/lib/serp-periods";
import { allowsDiscovery } from "@/lib/seo-discovery-scope";
import type { GrowthDiscoveryState } from "@/lib/growth-discovery";
import { quoteForLimit } from "@/lib/dataforseo-labs.cjs";

type Params = Record<string, string | string[] | undefined>;

// Only the original biweekly start dates are addressable. Older split-month
// keys and dates before the biweekly calendar cannot select archived approvals.
export function collectionPeriod(params: Params, now = new Date()) {
  if (params.view !== "collection") return null;
  const current = serpPeriod(now).key;
  const key = params.periodKey;
  if (key === undefined) return { key: current, historical: false };
  if (params.supplement !== undefined || typeof key !== "string" ||
      !/^\d{4}-\d{2}-\d{2}$/.test(key) || key > current) return null;
  try {
    if (storedSerpPeriod(key + "T12:00:00+08:00").key !== key) return null;
  } catch { return null; }
  return { key, historical: key < current };
}

export function firstPageIdentity(state: GrowthDiscoveryState | null, key: string, country: string) {
  const id = `period_${key}_${country}`;
  const m = state?.manifest;
  if (!state || !m || state.id !== id || m.id !== id || m.periodKey !== key ||
      m.country !== country || !allowsDiscovery(m) || m.site !== "flatkey.ai" ||
      !Number.isSafeInteger(state.version) || state.version < 1 ||
      typeof m.hash !== "string" || !/^[a-f0-9]{64}$/.test(m.hash) ||
      !Number.isSafeInteger(m.connectionVersion) || m.connectionVersion < 0 ||
      m.limit !== 1000 || m.maxPages !== 1 || !Array.isArray(m.pages) || m.pages.length !== 1 ||
      typeof m.expiresAt !== "string" || typeof m.preparedAt !== "string" ||
      Date.parse(m.expiresAt) - Date.parse(m.preparedAt) !== 86400000) return null;
  const page = m.pages[0];
  if (page?.index !== 0 || page.offset !== 0 || page.runId !== `discovery-${key}-flatkey-ai-${country}` ||
      m.maxCostMicros !== quoteForLimit(m.limit).maxCostMicros || page.maxCostMicros !== m.maxCostMicros ||
      !Array.isArray(state.pages) || state.pages.length > 1 || state.pages.some(p =>
        p?.index !== 0 || p.runId !== page.runId || p.offset !== 0 || !["CLAIMED","SAVED","UNKNOWN"].includes(p.status))) return null;
  const approval = state.approval;
  if (approval !== null && (approval?.actor !== "human" || approval.hash !== m.hash ||
      approval.maxCostMicros !== m.maxCostMicros || typeof approval.approvedAt !== "string" ||
      !(Date.parse(m.preparedAt) <= Date.parse(approval.approvedAt) &&
        Date.parse(approval.approvedAt) < Date.parse(m.expiresAt)))) return null;
  return JSON.stringify([id, m.hash, m.maxCostMicros, m.connectionVersion,
    m.preparedAt, m.expiresAt, m.language, page.runId]);
}

export function pendingFirstPage(state: GrowthDiscoveryState | null, key: string, country: string, now: number) {
  const identity = firstPageIdentity(state, key, country);
  if (!identity || !state || state.approval !== null || state.complete !== false || state.reason !== "REVIEW_PENDING" ||
      state.nextPage !== 0 || state.pages.length !== 0 ||
      !(Date.parse(state.manifest.preparedAt) <= now && now < Date.parse(state.manifest.expiresAt))) return null;
  return JSON.stringify([identity, state.version]);
}
