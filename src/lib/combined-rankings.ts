import type { RankingPeriod } from "./ranking-history";
import type { RankingRow } from "./ranking-overview";

export type CombinedRow = RankingRow & { source: "serp" | "mobile" | "database" | "ahrefs"; updated?:string };
export type CombinedSnapshot = {
  ranked: CombinedRow[];
  measured: number;
  indexed: number;
  brandUnavailable: boolean;
};

// Match growthWordKey without pulling the server workspace into the browser.
const normalize = (value: string) => value.normalize("NFKC").trim().replace(/\s+/gu, " ").toLowerCase();

// Rows are sorted by rank before projection. A market filter can select
// several placements for the same term, but that term only counts once.
export function distinctRankingWords(rows: CombinedRow[]) {
  const words = new Map<string,CombinedRow>();
  for (const row of rows) {
    const key = normalize(row.keyword);
    if (!words.has(key)) words.set(key,row);
  }
  return [...words.values()];
}

export type AhrefsRows={observedAt:string;rankings?:Array<Omit<RankingRow,"checkedAt">&{updated:string}>};
// The chart is a series of distinct terms. The directory retains every
// independently observed market and page, with one winner per exact identity.
export function rankingIdentity(row: RankingRow) {
  return JSON.stringify([normalize(row.keyword),row.country.toUpperCase(),row.url]);
}

export function rankingDirectory(period: RankingPeriod, extra?:AhrefsRows) {
  const rows = new Map<string, CombinedRow>();
  const rejected = new Set((period.database?.ranked??[]).filter(row=>row.superseded).map(rankingIdentity));
  const append = (row: CombinedRow) => {
    const key=rankingIdentity(row);
    if(!normalize(row.keyword)||!row.country||!row.url||!row.checkedAt||!Number.isFinite(Date.parse(row.checkedAt))||
      !Number.isInteger(row.rank)||row.rank<1||row.rank>100||row.superseded||rejected.has(key))return;
    const old = rows.get(key);
    const measured = row.source==="serp"||row.source==="mobile";
    const oldMeasured = old?.source==="serp"||old?.source==="mobile";
    if(old&&measured!==oldMeasured&&!measured)return;
    if(old&&measured===oldMeasured&&
      (old.checkedAt!>row.checkedAt || old.checkedAt===row.checkedAt&&old.rank<=row.rank))return;
    rows.set(key,row);
  };
  for (const source of ["serp","mobile","database"] as const) {
    const snapshot=period[source];
    for (const row of [...snapshot?.ranked??[], ...snapshot?.placements??[]]) append({...row,source});
  }
  for (const row of extra?.rankings??[]) append({...row,source:"ahrefs",checkedAt:extra!.observedAt});
  return [...rows.values()].sort((a,b)=>a.rank-b.rank||a.keyword.localeCompare(b.keyword)||a.country.localeCompare(b.country)||a.url.localeCompare(b.url));
}

export function combinedSnapshot(period: RankingPeriod | null | undefined, extra?:AhrefsRows): CombinedSnapshot | null {
  if (!period || (!period.serp && !period.mobile && !period.database && !extra?.rankings?.length)) return null;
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
  const excluded=new Set(period.database?.ranked.filter(r=>r.superseded).map(r=>normalize(r.keyword)));
  for(const row of extra?.rankings??[]){
    const key=normalize(row.keyword), old=best.get(key);
    if(!key||excluded.has(key)||row.rank<1||row.rank>100||!Number.isInteger(row.rank))continue;
    if(old&&(old.source==="serp"||old.source==="mobile"||old.rank<=row.rank))continue;
    best.set(key,{...row,source:"ahrefs",checkedAt:extra!.observedAt});
  }
  const ranked = [...best.values()].sort((a,b) => a.rank - b.rank || a.keyword.localeCompare(b.keyword));
  const indexed = ranked.filter(row => row.source === "database" || row.source==="ahrefs").length;
  const brandUnavailable = !period.serp && !period.mobile && Boolean(period.database?.brandExcludedAtSource);
  return { ranked, measured: ranked.length - indexed, indexed, brandUnavailable };
}

export type RankingOrder = "performance" | "rank" | "sessions" | "clicks" | "impressions" | "registrationRate";
type Page = { sessions: number | null; clicks: number | null; impressions: number | null };
type Path = { users: number; registrations: number | null; registrationRate: number | null };

export function rankingPath(url: string, paths: ReadonlyMap<string, Path>) {
  return /[?#]/u.test(url) ? undefined : paths.get(new URL(url).pathname);
}

// Only order the selected rows. The displayed rank, coverage and chart are
// independent of landing-page traffic. Never add GA4 sessions to GSC clicks.
export function orderRankings(rows: CombinedRow[], order: RankingOrder,
  pages: ReadonlyMap<string, Page>, paths: ReadonlyMap<string, Path>) {
  if (order === "rank" || !pages.size && !paths.size) return rows;
  const seen = new Set<string>();
  // combinedSnapshot provides ascending ranks, preserved by keyword filters.
  const entries = rows.map(row => {
    const page = pages.get(row.url), path = rankingPath(row.url, paths);
    const signals = {
      sessions: page?.sessions, clicks: page?.clicks, impressions: page?.impressions,
      users: path?.users, registrations: path?.registrations, registrationRate: path?.registrationRate,
    };
    const active = [signals.sessions, signals.clicks, signals.users, signals.registrations].some(n => n != null && n > 0);
    // Lead with one best keyword per active URL, then its remaining matches.
    const group = !active ? 2 : seen.has(row.url) ? 1 : 0;
    seen.add(row.url);
    return { row, signals, group };
  });
  // Missing measurements have no numeric value. In an explicit metric sort,
  // even a reported zero belongs ahead of an unknown value.
  function descending(a?: number | null, b?: number | null) {
    if (a == null) return b == null ? 0 : 1;
    return b == null ? -1 : b - a;
  }
  return entries.sort((a, b) => {
    const x = a.signals, y = b.signals;
    if (order !== "performance") return descending(x[order], y[order]) || a.row.rank - b.row.rank;
    return a.group - b.group ||
      Math.max(y.sessions ?? 0, y.clicks ?? 0) - Math.max(x.sessions ?? 0, x.clicks ?? 0) ||
      descending(x.registrations, y.registrations) || descending(x.sessions, y.sessions) ||
      descending(x.clicks, y.clicks) || descending(x.users, y.users) ||
      descending(x.registrationRate, y.registrationRate) || descending(x.impressions, y.impressions) ||
      a.row.rank - b.row.rank;
  }).map(entry => entry.row);
}

// Use the same identity as the combined chart across devices, URLs and markets.
// A missing observation is different from a verified rank outside the band.
export function bandMovement(current:CombinedRow[]|null, previous:CombinedRow[]|null|undefined, min:number, max:number) {
  if(!current || !previous)return null;
  const inside=(row:CombinedRow)=>row.rank>=min && row.rank<=max;
  const prior=new Map(previous.map(row=>[normalize(row.keyword),row]));
  const present=new Set<string>();
  const entered=new Map<CombinedRow,number|null>();
  for(const row of current){
    if(!inside(row))continue;
    const key=normalize(row.keyword);
    present.add(key);
    const old=prior.get(key);
    if(!old || !inside(old))entered.set(row,old?.rank??null);
  }
  const absent=previous.filter(row=>inside(row) && !present.has(normalize(row.keyword))).length;
  return {entered,absent,net:entered.size-absent};
}

// The displayed directory may contain older data from several providers.
// Compare only two independent captures of a single feed. A missing term
// means it left the observed set, not that it dropped out of Google.
export function observedBandChanges(current:CombinedRow[],prior:CombinedRow[],low:number,high:number){
  const extract=(rows:CombinedRow[])=>distinctRankingWords(rows.filter(r=>r.rank>=low && r.rank<=high));
  const now=extract(current), before=extract(prior);
  const changes=bandMovement(now,before,low,high)!;
  const keys=new Set(now.map(row=>normalize(row.keyword)));
  return {current:now.length,previous:before.length,net:changes.net,added:[...changes.entered.keys()],
    lost:before.filter(row=>!keys.has(normalize(row.keyword)))};
}
