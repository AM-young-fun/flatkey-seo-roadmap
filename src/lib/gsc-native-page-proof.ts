import { z } from "zod";

const count = z.number().int().nonnegative().safe();
const hash = z.string().regex(/^[a-f0-9]{64}$/);
const source = z.url().refine(value => {
  const u = new URL(value);
  return u.protocol === "https:" && u.hostname === "docs.google.com" && /^\/spreadsheets\/d\/[A-Za-z0-9_-]+\//.test(u.pathname)
    && !u.username && !u.password && !u.port;
});
export const nativePageProofSchema = z.strictObject({
  kind: z.literal("gsc-native-page-partitions-v1"), manifestHash: hash,
  control: z.strictObject({ sourceUrl: z.url(), observedAt: z.iso.datetime(), clicks: count, impressions: count, aggregation: z.literal("byPage") }),
  partitions: z.array(z.strictObject({
    id: z.string().min(1).max(50), languages: z.array(z.string().regex(/^[a-z]{2}(?:-[a-z]{2})?$/)).max(100),
    complement: z.boolean(), rows: count.positive().max(999), clicks: count, impressions: count,
    workbookHash: hash, rowsHash: hash, sourceUrl: source, observedAt: z.iso.datetime(),
  })).min(2).max(100),
});
export type NativePageProof = z.infer<typeof nativePageProofSchema>;
type Row = { url: string; clicks: number; impressions: number; position: number | null };
type Record = { kind: string; source: string; complete: boolean; date?: string; property?: string; country?: string;
  observedAt?: string; rows?: Row[]; pageControl?: { clicks: number; impressions: number; aggregation: string }; nativePageProof?: unknown };

export function nativePageRowsValues(rows: Row[]) {
  const values = [...rows].sort((a, b) => a.url < b.url ? -1 : a.url > b.url ? 1 : 0)
    .map(r => [r.url, r.clicks, r.impressions, r.position]);
  return JSON.stringify(values);
}

export function nativePageProofMatches(record: Record, hashRows?: (rows: Row[]) => string): boolean {
  const parsed = nativePageProofSchema.safeParse(record.nativePageProof);
  if (!parsed.success || record.kind !== "gsc-pages" || record.source !== "browser-export" || !record.complete
    || !record.rows?.length || !record.observedAt) return false;
  const p = parsed.data, cutoff = Date.parse(record.observedAt);
  const url = new URL(p.control.sourceUrl), q = url.searchParams;
  const countries: { [key: string]: string } = { US: "usa", ES: "esp", BR: "bra", JP: "jpn" };
  const allowed = new Set(["resource_id", "start_date", "end_date", "page", "country", "breakdown", "metrics", "type"]);
  if ([...q.keys()].some(key => !allowed.has(key) || q.getAll(key).length !== 1) || q.has("type") && q.get("type") !== "web") return false;
  if (url.origin !== "https://search.google.com" || url.pathname !== "/search-console/performance/search-analytics"
    || q.get("resource_id") !== record.property || q.get("start_date") !== record.date?.replaceAll("-", "")
    || q.get("end_date") !== record.date?.replaceAll("-", "") || q.get("page") !== "~.*"
    || (q.get("country") ?? null) !== (record.country ? countries[record.country] : null)
    || q.has("query") || q.has("device") || q.has("search_appearance")
    || Date.parse(p.control.observedAt) > cutoff
    || !record.pageControl || record.pageControl.aggregation !== "byPage"
    || record.pageControl.clicks !== p.control.clicks || record.pageControl.impressions !== p.control.impressions) return false;
  const ids = new Set<string>(), union = new Set<string>();
  const positive = p.partitions.filter(r => !r.complement), negative = p.partitions.filter(r => r.complement);
  if (negative.length !== 1 || positive.length < 1) return false;
  for (const part of positive) {
    if (!part.languages.length) return false;
    for (const language of part.languages) { if (union.has(language)) return false; union.add(language); }
  }
  if (new Set(negative[0].languages).size !== union.size || negative[0].languages.some(x => !union.has(x))) return false;
  const seen = new Set<string>(); let clicks = 0, impressions = 0;
  for (const part of p.partitions) {
    if (ids.has(part.id) || Date.parse(part.observedAt) > cutoff || new Set(part.languages).size !== part.languages.length) return false;
    ids.add(part.id);
    const languages = new Set(part.languages), rows = record.rows.filter(row => {
      // Preserve both the reported URL bytes and the source regex's trailing
      // slash: a bare /es belongs to the complement of the /es/ prefix.
      const segment = row.url.match(/^[^:]+:\/\/[^/]+\/([^/?#]+)\//)?.[1] ?? "";
      return languages.has(segment) !== part.complement;
    });
    if (rows.length !== part.rows || hashRows && hashRows(rows) !== part.rowsHash) return false;
    let c = 0, i = 0;
    for (const row of rows) {
      if (seen.has(row.url) || row.impressions <= 0 || row.position === null || row.position <= 0) return false;
      seen.add(row.url); c += row.clicks; i += row.impressions;
    }
    if (c !== part.clicks || i !== part.impressions) return false;
    clicks += c; impressions += i;
  }
  return seen.size === record.rows.length && clicks === p.control.clicks && impressions === p.control.impressions;
}
