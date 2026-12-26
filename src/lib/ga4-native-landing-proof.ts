import { z } from "zod";

const count = z.number().int().nonnegative().safe();
const hash = z.string().regex(/^[a-f0-9]{64}$/);
const host = z.enum(["flatkey.ai", "www.flatkey.ai", "console.flatkey.ai"]);
export const nativeLandingProofSchema = z.strictObject({
  kind: z.literal("ga4-native-landing-host-v1"), manifestHash: hash, workbookHash: hash, rowsHash: hash,
  sourceUrl: z.url(), documentUrl: z.url(), observedAt: z.iso.datetime(),
  timezone: z.literal("America/Los_Angeles"), nativeTotal: count, reportedRows: count.max(999),
  availablePercent: z.literal(100), sampled: z.literal(false), thresholded: z.literal(false), truncated: z.literal(false),
  unassigned: z.array(z.strictObject({ hostname: host, sessions: count.positive() })).max(3),
});
type Record = { kind: string; property: string; source: string; date: string; country?: string; observedAt: string;
  complete: boolean; sessionsComplete?: boolean; hostnameDimension?: string; hostScope?: string; unassignedSessions?: number;
  registrationMissingReason?: string; rows?: Array<{ hostname?: string | null; path: string; sessions: number | null; registrations: number | null }>;
  nativeLandingProof?: unknown };

export function nativeLandingRowsValues(record: Record) {
  const p = nativeLandingProofSchema.parse(record.nativeLandingProof);
  return JSON.stringify([
    [...(record.rows ?? [])].map(r => [r.hostname, r.path, r.sessions]).sort((a,b) => JSON.stringify(a).localeCompare(JSON.stringify(b))),
    [...p.unassigned].map(r => [r.hostname,r.sessions]).sort((a,b) => JSON.stringify(a).localeCompare(JSON.stringify(b))),
  ]);
}

export function nativeLandingProofMatches(record: Record, hashRows?: (value: string) => string): boolean {
  const parsed = nativeLandingProofSchema.safeParse(record.nativeLandingProof);
  if (!parsed.success || record.kind !== "ga4-pages" || record.property !== "541304395" || record.source !== "browser-export"
    || record.complete || record.hostScope !== "production-hosts-v1" || record.hostnameDimension !== "hostName"
    || record.registrationMissingReason !== "landing_host_attribution_unverified" || !record.rows) return false;
  const p = parsed.data, url = new URL(p.sourceUrl), doc = new URL(p.documentUrl);
  if (url.origin !== "https://analytics.google.com" || url.username || url.password || url.port || doc.username || doc.password || doc.port || !url.hash.startsWith("#/a248149353p541304395/reports/explorer?")
    || doc.origin !== "https://docs.google.com" || !/^\/spreadsheets\/d\/[A-Za-z0-9_-]+\/edit$/.test(doc.pathname)
    || Date.parse(p.observedAt) !== Date.parse(record.observedAt)) return false;
  try {
    const outer = new URLSearchParams(url.hash.split("?")[1]), q = new URLSearchParams(outer.get("params") ?? "");
    const allowed = new Set(["_u..nav", "_u.comparisonOption", "_u.date00", "_u.date01", "_r..dataFilters", "_r.explorerCard..seldim"]);
    if (outer.getAll("params").length !== 1 || [...q.keys()].some(k=>!allowed.has(k)||q.getAll(k).length!==1)) return false;
    if (outer.get("r") !== "landing-page" || q.get("_u.date00") !== record.date.replaceAll("-", "")
      || q.get("_u.date01") !== record.date.replaceAll("-", "") || q.get("_u.comparisonOption") !== "disabled"
      || q.get("_r.explorerCard..seldim") !== '["landingPageMinusQueryString","hostname"]') return false;
    const filters = JSON.parse(q.get("_r..dataFilters") ?? "null");
    const countries: { [key: string]: string } = { US: "United States", ES: "Spain", BR: "Brazil", JP: "Japan" };
    const expected: { [key: string]: string } = { eventName: "^session_start$", sessionDefaultChannelGrouping: "^Organic Search$",
      hostname: "^(flatkey[.]ai|www[.]flatkey[.]ai|console[.]flatkey[.]ai)$", ...(record.country ? { country: "^"+countries[record.country]+"$" } : {}) };
    if (!Array.isArray(filters) || filters.length !== Object.keys(expected).length || new Set(filters.map(f=>f.fieldName)).size !== filters.length
      || filters.some(f => !(f.fieldName in expected) || f.type !== 1 || f.evaluationType !== 2 || f.complement !== false
        || f.isCaseSensitive !== true || JSON.stringify(f.expressionList) !== JSON.stringify([expected[f.fieldName]]))) return false;
  } catch { return false; }
  const unknown = p.unassigned.reduce((n,r)=>n+r.sessions,0);
  if (new Set(p.unassigned.map(r=>r.hostname)).size !== p.unassigned.length || (record.unassignedSessions ?? 0) !== unknown
    || record.sessionsComplete !== (unknown === 0) || p.reportedRows !== record.rows.length+p.unassigned.length
    || record.rows.some(r => !host.safeParse(r.hostname).success || !r.path.startsWith("/") || r.path.startsWith("//")
      || r.sessions === null || !Number.isSafeInteger(r.sessions) || r.sessions <= 0 || r.registrations !== null)
    || record.rows.reduce((n,r)=>n+(r.sessions ?? 0),unknown) !== p.nativeTotal) return false;
  return !hashRows || hashRows(nativeLandingRowsValues(record)) === p.rowsHash;
}
