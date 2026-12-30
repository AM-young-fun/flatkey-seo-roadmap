import type { ColdLibraryCycle } from "./cold-library";

export type DirectoryPool = {
  entries: { entry: string; sites: string[] }[];
  automationProhibited: string[];
  adultContentExcluded: string[];
};

type CycleRow = ColdLibraryCycle["rows"][number];
type State = "free-ready" | "paid-review" | "unknown" | "held" | "excluded" | "submitted" |
  "review" | "confirmation-pending" | "uncertain" | "existing" | "live" | "rejected";

export type ProgressRow = {
  publisher: string;
  state: State;
  confirmed: boolean;
  eligible: boolean | null;
};

export function poolForSite(pool: DirectoryPool, site: string) {
  const result = new Map<string, string | null>();
  for (const row of pool.entries) {
    if (!row.sites.includes(site)) continue;
    const publisher = new URL(row.entry).hostname.replace(/^www\./, "");
    const restriction = pool.automationProhibited.includes(publisher) ? "automation-prohibited" :
      site === "rougecue.org" && pool.adultContentExcluded.includes(publisher) ? "adult-content-policy" : null;
    result.set(publisher, restriction);
  }
  return result;
}

export function progressRow(publisher: string, restriction: string | null, cycle?: CycleRow,
  previous?: { status: string; submitted: boolean | null; home: boolean; href: string | null; historical?: boolean }): ProgressRow {
  const confirmed = !!(cycle?.confirmedSubmission || cycle?.status === "submitted" ||
    cycle?.status === "live" && previous?.href ||
    previous?.home && previous.submitted);
  let state: State = "unknown";
  if (previous?.href) state = "live";
  else if (cycle?.reservation) {
    if (cycle.status === "submitted") state = "review";
    else if (cycle.status === "confirmation-pending" || cycle.status === "uncertain" ||
      cycle.status === "existing" || cycle.status === "rejected") state = cycle.status;
  } else if (confirmed) state = "submitted";
  else if (previous?.historical || previous?.status === "已有条目" || cycle?.status === "existing") state = "existing";
  else if (restriction || previous?.status === "已排除") state = "excluded";
  else if (previous?.submitted || previous?.status === "已联系" || cycle?.reasons.includes("history")) state = "held";
  else if (cycle?.status === "free-ready" || cycle?.status === "paid-review") state = cycle.status;
  else if (cycle?.status === "hold" || cycle?.status === "status-only" || previous?.status === "暂停") state = "held";

  const eligible = confirmed || state === "free-ready" ? true :
    state === "excluded" || state === "existing" || state === "rejected" ? false : null;
  return { publisher, state, confirmed, eligible };
}

export const actionable = (row: ProgressRow) => row.state === "free-ready" || row.state === "paid-review";
export const unfinished = (row: ProgressRow) => actionable(row) || row.state === "unknown" || row.state === "held";

export function progressForSite(rows: ProgressRow[]) {
  const count = (matches: (row: ProgressRow) => boolean) => rows.filter(matches).length;
  const unknown = count(row => row.eligible === null);
  const eligible = unknown ? null : count(row => row.eligible === true);
  const submitted = count(row => row.confirmed);
  return {
    total: rows.length, eligible, submitted, unknown,
    review: count(row => row.state === "review"),
    live: count(row => row.state === "live"),
    actionable: count(actionable),
    held: count(row => row.state === "held"),
    complete: rows.length > 0 && eligible !== null && eligible === submitted && !rows.some(unfinished),
  };
}

export function directoryOrder(row: { progress?: ProgressRow; status: string; submitted: boolean | null }) {
  if (row.progress) {
    if (actionable(row.progress)) return 0;
    if (row.progress.state === "unknown") return 1;
    if (row.progress.state === "held") return 2;
  }
  if (row.status === "待核对表单" || row.status === "待审核报价") return 0;
  if (row.status === "暂缓" && !row.submitted) return 2;
  if (!row.submitted && ["候选", "未提交", "曾核实免费", "付费目录"].includes(row.status)) return 3;
  if (row.submitted || row.progress?.state === "existing") return 5;
  return 4;
}
