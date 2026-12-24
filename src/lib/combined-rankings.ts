import type { RankingPeriod } from "./ranking-history";
import type { RankingRow } from "./ranking-overview";

export type CombinedRow = RankingRow & { source: "serp" | "mobile" | "database" };
export type CombinedSnapshot = {
  ranked: CombinedRow[];
  measured: number;
  indexed: number;
  brandUnavailable: boolean;
};

// Match growthWordKey without pulling the server workspace into the browser.
const normalize = (value: string) => value.normalize("NFKC").trim().replace(/\s+/gu, " ").toLowerCase();

export function combinedSnapshot(period: RankingPeriod | null | undefined): CombinedSnapshot | null {
  if (!period || (!period.serp && !period.mobile && !period.database)) return null;
  const best = new Map<string, CombinedRow>();
  for (const source of ["serp", "mobile", "database"] as const) {
    for (const row of period[source]?.ranked ?? []) {
      if (row.superseded || !row.checkedAt || !Number.isFinite(Date.parse(row.checkedAt)) || !row.country || !row.url ||
        !Number.isInteger(row.rank) || row.rank < 1 || row.rank > 100) continue;
      const key = normalize(row.keyword);
      if (!key) continue;
      const existing = best.get(key);
      // Measured results win over index-only rows, even for a worse position.
      if (existing && source === "database" && existing.source !== "database") continue;
      if (!existing || row.rank < existing.rank || (row.rank === existing.rank &&
        Date.parse(row.checkedAt) > Date.parse(existing.checkedAt!))) best.set(key, { ...row, source });
    }
  }
  const ranked = [...best.values()].sort((a,b) => a.rank - b.rank || a.keyword.localeCompare(b.keyword));
  const indexed = ranked.filter(row => row.source === "database").length;
  const brandUnavailable = !period.serp && !period.mobile && Boolean(period.database?.brandExcludedAtSource);
  return { ranked, measured: ranked.length - indexed, indexed, brandUnavailable };
}
