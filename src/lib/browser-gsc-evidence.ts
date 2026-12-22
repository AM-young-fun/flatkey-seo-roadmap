import { isAbsolute } from "node:path";
import { readFile } from "node:fs/promises";
import { analyticsObservationSchema, type AnalyticsObservation } from "./seo-analytics";
import { validRange } from "./seo-date-range";

type BrowserGscSnapshot = {
  schema: "browser-gsc-cluster-v1";
  source: "Google Search Console browser UI export";
  generatedAt: string;
  finalizedThrough: string;
  archives: { domain: string; property: string; archive: string; archiveSha256: string; start: string; end: string; finalizedThrough: string; observedAt: string }[];
  observations: unknown[];
};

/**
 * Read the private, browser-produced GSC snapshot mounted for the dashboard.
 * The snapshot is never collected through an API. Unknown or malformed files
 * fail closed and leave the normal database read unchanged.
 */
export async function readBrowserGscEvidence(file = process.env.SEO_BROWSER_GSC_SNAPSHOT) {
  if (!file || !isAbsolute(file)) return [] as AnalyticsObservation[];
  let raw: unknown;
  try { raw = JSON.parse(await readFile(file, "utf8")); } catch { return []; }
  return browserGscRows(raw);
}

export function browserGscRows(raw: unknown): AnalyticsObservation[] {
  if (!raw || typeof raw !== "object") return [];
  const snapshot = raw as Partial<BrowserGscSnapshot>;
  if (snapshot.schema !== "browser-gsc-cluster-v1" || snapshot.source !== "Google Search Console browser UI export" ||
      !/^\d{4}-\d{2}-\d{2}T/.test(String(snapshot.generatedAt)) || !Number.isFinite(Date.parse(snapshot.generatedAt ?? "")) ||
      !snapshot.finalizedThrough || !validRange({start:snapshot.finalizedThrough,end:snapshot.finalizedThrough}) ||
      !Array.isArray(snapshot.observations)) return [];
  const rows: AnalyticsObservation[] = [];
  for (const value of snapshot.observations) {
    const parsed = analyticsObservationSchema.safeParse(value);
    if (!parsed.success || parsed.data.kind !== "gsc-site" || parsed.data.source !== "browser-export" ||
        parsed.data.country || parsed.data.complete && parsed.data.date > snapshot.finalizedThrough) continue;
    rows.push(parsed.data);
  }
  return rows;
}

export function mergeBrowserGscEvidence(database: AnalyticsObservation[], browser: AnalyticsObservation[]) {
  const merged = new Map(database.map(row => [`${row.kind}:${row.property}:${row.date}:${row.country ?? "all"}`, row]));
  for (const row of browser) {
    const key = [row.kind,row.property,row.date,row.country ?? "all"].join(":");
    const previous = merged.get(key);
    if (previous?.complete && (!row.complete || Date.parse(previous.observedAt) > Date.parse(row.observedAt))) continue;
    merged.set(key, row);
  }
  return [...merged.values()];
}
