import { createHash } from "node:crypto";
import type { IntakeAmendment } from "./content-intake-evidence";

// Shared metadata contract. It records a production push; it never allocates
// a slot, creates a workflow task, grants a claim or authorizes publication.
export type ContentPush = {
  site: string; originalId: string; originalTaskId: string | null;
  primary: string | null; secondary: string[]; country: string | null; language: string | null;
  url: string | null; originalDate: string | null; dueDate: string | null; carryReason: string | null;
  carriedFrom?: string;
  source: { tag: string; ref: string; eventAt: string | null; label?: string; eventKind?: "business"|"reconciliation" };
  status: string; sourceStatus?: string; claimed: boolean; firstEventAt: string | null; missing: string[];
};
export type ContentIntake = Omit<ContentPush,"source"> & {
  id: string; firstIntakeAt: string; lastIntakeAt: string;
  aliases?: string[]; canonicalId?: string;
  evidenceAmendments?: IntakeAmendment[];
  sources: (ContentPush["source"] & { intakeAt: string })[];
};
const hash = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const date = (value: string | null) => value===null || /^\d{4}-\d\d-\d\d$/.test(value) && Number.isFinite(Date.parse(value));
const check = (value: unknown) => { if(!value) throw Error("content_intake_conflict"); };
const normalize=(term:string)=>term.normalize("NFKC").toLowerCase().trim().replace(/\s+/gu," ");
export function withdrawnCandidateQueries(row:ContentIntake) {
  return new Set(row.evidenceAmendments?.flatMap(a=>a.evidence.withdrawCandidates?.map(item=>normalize(item.query))??[])??[]);
}
export function pendingSecondaryCandidates(row:ContentIntake) {
  const withdrawn=withdrawnCandidateQueries(row),formal=new Set(row.secondary.map(normalize)),found=new Map<string,{amendmentId:string;query:string}>();
  for(const amendment of row.evidenceAmendments??[])for(const item of amendment.evidence.secondary) {
    const key=normalize(item.query);
    if(!item.review && !withdrawn.has(key) && !formal.has(key) && !found.has(key))found.set(key,{amendmentId:amendment.id,query:item.query});
  }
  return [...found.values()];
}
export function currentSecondaryEvidence(row:ContentIntake,contentVersion:string|null) {
  const reviewed=row.evidenceAmendments?.flatMap(a=>a.evidence.secondary.filter(item=>item.review))??[];
  return row.secondary.every(term=>!reviewed.some(item=>normalize(item.query)===normalize(term)) ||
    reviewed.some(item=>normalize(item.query)===normalize(term) && item.coverage.contentVersion===contentVersion));
}
export function intakeId(site: string, originalId: string) {
  check(site && originalId);
  return "content-intake-"+hash([site,originalId]).slice(0,32);
}
export function mergeContentPush(previous: ContentIntake | null, push: ContentPush, now: string): ContentIntake {
  check(Number.isFinite(Date.parse(now)) && date(push.originalDate) && date(push.dueDate));
  check(push.source.tag && push.source.ref && (!push.source.eventAt ||
    Number.isFinite(Date.parse(push.source.eventAt)) && Date.parse(push.source.eventAt)<=Date.parse(now)));
  check(!push.firstEventAt || Number.isFinite(Date.parse(push.firstEventAt)) && Date.parse(push.firstEventAt)<=Date.parse(now));
  check(!push.url || new URL(push.url).protocol==="https:");
  check(new Set(push.secondary).size===push.secondary.length && !push.secondary.includes(push.primary??""));
  const id=intakeId(push.site,push.originalId);
  if(previous)check(!push.secondary.some(term=>withdrawnCandidateQueries(previous).has(normalize(term))));
  if(previous) {
    check(previous.id===id && previous.site===push.site && previous.originalId===push.originalId);
    check(!previous.originalTaskId || !push.originalTaskId || previous.originalTaskId===push.originalTaskId);
    check(!previous.primary || !push.primary || previous.primary===push.primary);
    check(!previous.country || !push.country || previous.country===push.country);
    check(!previous.language || !push.language || previous.language===push.language);
    check(!previous.originalDate || !push.originalDate || previous.originalDate===push.originalDate);
    check(!previous.firstEventAt || !push.firstEventAt || previous.firstEventAt===push.firstEventAt);
    check(previous.dueDate===push.dueDate || !!push.carryReason || push.missing.includes("carry-reason-unverified"));
  }
  const {source,...fields}=push;
  const sources=(previous?.sources??[]).map(s=>({...s}));
  const existing=sources.find(s=>s.tag===source.tag && s.ref===source.ref);
  if(existing) {
    check(existing.eventAt===source.eventAt && (!existing.label || !source.label || existing.label===source.label));
    if(!existing.label && source.label)existing.label=source.label;
    if(!existing.eventKind && source.eventKind)existing.eventKind=source.eventKind;
  }
  else sources.push({...source,intakeAt:now});
  const secondary=[...new Set([...previous?.secondary??[],...push.secondary])];
  let missing=push.missing;
  if(previous?.evidenceAmendments) {
    if(previous.evidenceAmendments.some(a=>a.evidence.language) && (push.language??previous.language))
      missing=missing.filter(gap=>gap!=="query-language-unverified");
    if(!secondary.length && previous.evidenceAmendments.some(a=>a.evidence.secondary.length)) {
      const pending=pendingSecondaryCandidates(previous).length;
      if(!pending && withdrawnCandidateQueries(previous).size)missing=missing.filter(gap=>gap!=="secondary-review-unverified");
      const gap=pending?"secondary-review-unverified":"secondary-unverified";
      if(!missing.includes(gap))missing=[...missing,gap];
    }
  }
  return {...fields,id,originalTaskId:push.originalTaskId??previous?.originalTaskId??null,
    primary:push.primary??previous?.primary??null,country:push.country??previous?.country??null,
    language:push.language??previous?.language??null,originalDate:previous?.originalDate??push.originalDate,
    firstEventAt:previous?.firstEventAt??push.firstEventAt,
    ...((push.carriedFrom??previous?.carriedFrom)?{carriedFrom:push.carriedFrom??previous!.carriedFrom}:{}),
    secondary,sources,missing,
    ...(previous?.evidenceAmendments?{evidenceAmendments:previous.evidenceAmendments}:{}),
    ...(previous?.aliases?{aliases:previous.aliases}:{}),
    firstIntakeAt:previous?.firstIntakeAt??now,lastIntakeAt:existing?previous!.lastIntakeAt:now};
}
// Only an independently verified original order-to-task binding may call this.
// Preserve both historical records; the alias is hidden from active counts.
export function mergeIntakeAlias(target:ContentIntake|null,alias:ContentIntake,taskId:string,now:string) {
  check(!alias.canonicalId && (!target || !target.canonicalId));
  if(target) {
    check(target.site===alias.site && target.originalId===taskId);
    for(const field of ["primary","country","language","url"] as const)
      check(!target[field] || !alias[field] || target[field]===alias[field]);
  }
  const canonical:ContentIntake=target?{...target}:{...alias,id:intakeId(alias.site,taskId),originalId:taskId,originalTaskId:taskId};
  const sources=new Map(canonical.sources.map(s=>[s.tag+"\0"+s.ref,s]));
  for(const source of alias.sources) {
    const old=sources.get(source.tag+"\0"+source.ref);
    check(!old || old.eventAt===source.eventAt);
    if(!old)sources.set(source.tag+"\0"+source.ref,source);
  }
  canonical.sources=[...sources.values()];
  canonical.firstIntakeAt=[canonical.firstIntakeAt,alias.firstIntakeAt].sort()[0];
  canonical.lastIntakeAt=now;
  canonical.aliases=[...new Set([...canonical.aliases??[],alias.originalId])];
  return {canonical,alias:{...alias,canonicalId:canonical.id}};
}
export function beijingDay(at: string) {
  check(Number.isFinite(Date.parse(at)));
  return new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Shanghai",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date(at));
}
export function intakeBuckets(row: ContentIntake, today: string) {
  check(date(today));
  return {
    newToday:!!row.firstEventAt && beijingDay(row.firstEventAt)===today,
    dueToday:row.dueDate===today,
    deferredToday:row.dueDate===today && (!!row.carriedFrom || !!row.carryReason || !!row.originalDate && row.dueDate>row.originalDate),
    overdue:!!row.dueDate && row.dueDate<today && !["published","verified","observing","cancelled"].includes(row.status),
    claimed:row.claimed,
    review:["review_pending","review","held"].includes(row.status),
    missing:row.missing.length>0 || !row.primary || !row.country || !row.language || !row.url,
  };
}
