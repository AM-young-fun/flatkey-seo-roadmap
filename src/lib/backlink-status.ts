import { followUpOutcomes, stages, visitLabels, type Backlink, type FollowUpOutcome } from "./backlink-types";

export const statusLabels = {
  bounced: followUpOutcomes.bounced, uncertain: followUpOutcomes.uncertain,
  limited: followUpOutcomes.limited, unconfirmed: followUpOutcomes.unconfirmed,
  contacted: stages.contacted, auto: followUpOutcomes.auto, replied: stages.replied,
  submitted: "已投稿", found: "待验收", live: stages.live,
  approved: stages.approved, pending: stages.pending, candidate: stages.candidate,
  materials: "仅备材料", rejected: visitLabels.rejected, closed: stages.closed,
};
export type Status = keyof typeof statusLabels;
export const statusKeys = Object.keys(statusLabels) as Status[];
type Event = Backlink["history"][number];
export type CurrentStatus = { key: Status; reason?: string; evidence?: Event };

export function allowedOutcomes(item: Backlink): FollowUpOutcome[] {
  if (item.category === "gpu" || item.channel === "sponsor") return [];
  if (item.stage === "approved") return ["limited", "unconfirmed", "cleared"];
  const last = item.watch?.checks.at(-1);
  if (item.stage !== "contacted" || last?.result === "found" || last?.result === "rejected") return [];
  return ["bounced", "uncertain", "auto", "cleared"];
}

// The original receipt format optionally prefixes the marker with a timestamp
// and operator. Do not scan free text for quoted markers or mentions of bounces.
function legacyOutcome(note: string): FollowUpOutcome | undefined {
  const body = note.trim().replace(/^\d{4}-\d{2}-\d{2} \d\d:\d\d(?::\d\d)? 北京时间\s*·\s*[^·\n]{1,64}·\s*/, "");
  if (/^投递失败，暂停原地址。.*找不到地址.*未送达/.test(body)) return "bounced";
  const tag = /^mail-\d+\/(bounce|question|auto|hold|confirmed|queue)-\d+(?=$|[\s·])/i.exec(body)?.[1].toLowerCase();
  switch (tag) {
    case "bounce": return "bounced";
    case "question": return "uncertain";
    case "auto": return "auto";
    case "hold": return /too many submissions|提交.{0,6}上限|当日限额/i.test(note) ? "limited" : "unconfirmed";
    case "confirmed":
    case "queue": return "cleared";
  }
}

function outcomeReason(key: FollowUpOutcome, note: string) {
  if (key === "bounced") {
    if (/找不到地址|地址不存在|address not found/i.test(note)) return "收件地址不可用";
    if (/服务器配置错误|server misconfigur/i.test(note)) return "对方邮件服务器配置错误";
    return "邮件未送达";
  }
  if (key === "uncertain" && /转发|循环拦截/.test(note)) return "转发异常，原地址送达不明";
  if (key === "limited" && /too many submissions today|当日.{0,8}上限/i.test(note)) return "当日提交已达上限";
  if (key === "unconfirmed") return "尚未确认受理";
  if (key === "auto") return "待人工回复";
}

/** One mutually exclusive display state per source, independent of approval and billing. */
export function currentStatus(item: Backlink): CurrentStatus {
  const { stage, watch } = item;
  if (stage === "candidate" && item.category === "gpu") return { key: "materials" };
  if (stage !== "approved" && stage !== "contacted" && stage !== "replied") return { key: stage };
  const last = watch?.checks.at(-1);
  if (stage !== "approved" && (last?.result === "found" || last?.result === "rejected"))
    return { key: last.result, reason: last.date };
  if (stage === "replied") return { key: stage, evidence: item.history.find(h => h.label === stages.replied) };

  // The ledger prepends entries. Stop at a new approval/contact cycle, even
  // when multiple events share the same timestamp. Routine notes are neutral.
  const allowed = allowedOutcomes(item);
  for (const event of item.history) {
    if (event.label === stages.contacted || event.label === stages.approved || event.label === stages.candidate) break;
    if (event.label !== "跟进") continue;
    const key = event.outcome ?? legacyOutcome(event.note);
    if (key === "cleared") break;
    if (key && allowed.includes(key)) return { key, reason: outcomeReason(key, event.note), evidence: event };
  }
  if (stage === "contacted" && watch) return { key: "submitted", reason: last ? visitLabels[last.result] : "等待收录" };
  return { key: stage, reason: stage === "contacted" ? "待回复" : undefined };
}
