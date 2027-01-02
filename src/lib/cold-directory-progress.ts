import type { ColdLibraryCycle } from "./cold-library";

export type DirectoryPool = {
  entries: { entry: string; sites: string[] }[];
  automationProhibited: string[];
  adultContentExcluded: string[];
};

type CycleRow = ColdLibraryCycle["rows"][number];
export type QueueHold = "contact" | "fee" | "uncertain" | "unavailable";
const beijingDay = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Shanghai" });
type State = "free-ready" | "paid-review" | "unknown" | "held" | "excluded" | "submitted" |
  "review" | "confirmation-pending" | "uncertain" | "existing" | "live" | "rejected" | "manual" | "expired";

export type ProgressRow = {
  publisher: string;
  state: State;
  confirmed: boolean;
  eligible: boolean | null;
  hold?: QueueHold;
};

export function poolForSite(pool: DirectoryPool, site: string) {
  const result = new Map<string, string | null>();
  for (const row of pool.entries) {
    if (!row.sites.includes(site)) continue;
    const publisher = directoryPublisher(row.entry);
    const restricted = (list: string[]) => list.includes(publisher) || list.includes(publisher.split("/")[0]);
    const restriction = restricted(pool.automationProhibited) ? "automation-prohibited" :
      site === "rougecue.org" && restricted(pool.adultContentExcluded) ? "adult-content-policy" : null;
    result.set(publisher, restriction);
  }
  return result;
}

export function directoryPublisher(entry: string) {
  const url = new URL(entry);
  const host = url.hostname.replace(/^www\./, "");
  return host === "github.com" ? host + "/" + url.pathname.split("/").slice(1, 3).join("/").toLowerCase() : host;
}

export function progressRow(publisher: string, restriction: string | null, cycle?: CycleRow,
  previous?: { status: string; submitted: boolean | null; home: boolean; href: string | null; historical?: boolean },
  cycleDay?: string, hold?: QueueHold): ProgressRow {
  const confirmed = !!(cycle?.confirmedSubmission || cycle?.status === "submitted" ||
    previous?.home && previous.submitted);
  let state: State = "unknown";
  if (cycle?.reservation && cycle.status !== "live") {
    if (cycle.status === "submitted") state = "review";
    else if (cycle.status === "confirmation-pending" || cycle.status === "uncertain" ||
      cycle.status === "existing" || cycle.status === "rejected") state = cycle.status;
  } else if (previous?.href) {
    const current = cycle?.status === "live" && cycle.observedAt &&
      beijingDay.format(new Date(cycle.observedAt)) === cycleDay;
    state = current ? "live" : "expired";
  } else if (confirmed) state = "submitted";
  else if (previous?.historical || previous?.status === "已有条目" || cycle?.status === "existing") state = "existing";
  else if (restriction || previous?.status === "已排除") state = "excluded";
  else if (previous?.submitted || previous?.status === "已联系" || cycle?.reasons.includes("history")) state = "held";
  else if (cycle?.reasons.some(r => /account|human-verification|email-required|verification-required|confirmation-email/.test(r))) state = "manual";
  else if (cycle?.status === "free-ready" || cycle?.status === "paid-review") {
    const priceMatches = cycle.status === "free-ready" ? cycle.price?.amount === 0 : !!cycle.price?.amount;
    const current = cycle.observedAt && beijingDay.format(new Date(cycle.observedAt)) === cycleDay;
    state = priceMatches && !cycle.reasons.length && current ? cycle.status : "held";
  }
  else if (cycle?.status === "hold" || cycle?.status === "status-only" || previous?.status === "暂停") state = "held";

  const eligible = confirmed || ["free-ready", "paid-review", "live", "expired", "uncertain", "confirmation-pending"].includes(state) ? true :
    state === "excluded" || state === "rejected" ? false : null;
  // A contact collision changes the queue, never the site's independent eligibility or receipts.
  if (hold && (state === "free-ready" || state === "paid-review"))
    return { publisher, state: "held", confirmed, eligible, hold };
  return { publisher, state, confirmed, eligible };
}

export const actionable = (row: ProgressRow) => row.state === "free-ready" || row.state === "paid-review";
export const unfinished = (row: ProgressRow) => actionable(row) ||
  ["unknown", "held", "manual", "uncertain", "expired", "confirmation-pending"].includes(row.state);

export function progressForSite(rows: ProgressRow[]) {
  const count = (matches: (row: ProgressRow) => boolean) => rows.filter(matches).length;
  const unknown = count(row => row.eligible === null);
  const knownEligible = count(row => row.eligible === true);
  const eligible = unknown ? null : knownEligible;
  const submitted = count(row => row.confirmed);
  const covered = count(row => row.eligible === true && row.state !== "rejected" && row.confirmed);
  const live = count(row => row.state === "live");
  const ratio = (n: number, d: number) => d ? n / d : null;
  return {
    total: rows.length, eligible, submitted, unknown, knownEligible, covered,
    excluded: count(row => row.eligible === false),
    scopeRate: ratio(rows.length - unknown, rows.length),
    submissionCoverage: ratio(covered, knownEligible), liveRate: ratio(live, knownEligible),
    manual: count(row => row.state === "manual"), paidReview: count(row => row.state === "paid-review"),
    freeReady: count(row => row.state === "free-ready"),
    rejected: count(row => row.state === "rejected"), uncertain: count(row => row.state === "uncertain"),
    review: count(row => row.state === "review"),
    live,
    actionable: count(actionable),
    held: count(row => row.state === "held" || row.state === "manual"),
    complete: !unknown && knownEligible > 0 && covered === knownEligible && live === knownEligible && !rows.some(unfinished),
  };
}

export function directoryOrder(row: { progress?: ProgressRow; status: string; submitted: boolean | null }) {
  if (row.submitted || row.progress?.confirmed || row.progress?.state === "existing" || row.progress?.state === "expired") return 7;
  if (row.progress) {
    if (row.progress.state === "free-ready") return 0;
    if (row.progress.state === "unknown") return 1;
    if (row.progress.state === "held") return 2;
    if (row.progress.state === "paid-review") return 3;
    if (row.progress.state === "manual") return 4;
    if (unfinished(row.progress)) return 5;
  }
  if (row.status === "待核对表单" || row.status === "待审核报价") return 0;
  if (row.status === "暂缓") return 2;
  if (["候选", "未提交", "曾核实免费", "付费目录"].includes(row.status)) return 3;
  return 6;
}
