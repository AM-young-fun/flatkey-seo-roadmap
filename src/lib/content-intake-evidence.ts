import { createHash } from "node:crypto";
import { z } from "zod";
import type { ContentIntake } from "./content-work-intake";
import { currentSecondaryEvidence, pendingSecondaryCandidates, withdrawnCandidateQueries } from "./content-work-intake";
import type { WorkflowTask } from "./seo-workflow";
import { WorkflowError } from "./seo-workflow-state";

const text=z.string().trim().min(1).max(500);
const hash=z.string().regex(/^[a-f0-9]{64}$/);
const stamp=z.iso.datetime({offset:true});
const country=z.string().regex(/^[A-Z]{2}$/);
const languages={English:"en",Spanish:"es",Portuguese:"pt",Japanese:"ja"} as const;
const source=z.strictObject({provider:z.literal("ahrefs"),url:z.url().refine(value=>{
  const url=new URL(value);
  return url.protocol==="https:" && url.hostname==="app.ahrefs.com" && !url.username && !url.password && !url.port;
}),sha256:hash,record:z.number().int().positive(),observedAt:stamp});
const language=z.strictObject({query:text,country,nativeLanguage:z.enum(["English","Spanish","Portuguese","Japanese"]),source});
const secondary=z.strictObject({query:text,country,source,assessment:z.string().trim().min(12).max(1500),
  coverage:z.strictObject({contentVersion:text,artifactSha256:hash,excerpt:z.string().trim().min(12).max(1500)}),
  review:z.strictObject({verdict:z.literal("pass"),independent:z.literal(true),reviewer:text,reviewedAt:stamp,
    artifactRef:text,artifactSha256:hash,bindingDigest:hash}).optional()});
const withdrawal=z.strictObject({amendmentId:z.string().regex(/^intake-evidence-[a-f0-9]{64}$/),query:text,reason:text,
  decision:z.strictObject({ref:text,sha256:hash,observedAt:stamp})});
export const intakeEvidenceSchema=z.strictObject({author:text,language:language.optional(),secondary:z.array(secondary).max(8).default([]),
  // Optional rather than defaulted: existing append identities must not change.
  withdrawCandidates:z.array(withdrawal).min(1).max(8).optional()})
  .refine(value=>!!value.language || value.secondary.length>0 || !!value.withdrawCandidates?.length);
export type IntakeEvidence=z.infer<typeof intakeEvidenceSchema>;
export type IntakeAmendment={id:string;digest:string;recordedAt:string;actor:"collector"|"human";taskVersion:number;evidence:IntakeEvidence};
export const intakeEvidenceCommand=z.strictObject({action:z.enum(["preview","confirm"]),
  site:z.enum(["flatkey.ai","rackrate.org","modelfit.cc","rougecue.org"]),originalId:text,
  expectedTaskVersion:z.number().int().positive(),expectedIntakeVersion:z.number().int().positive(),
  evidence:intakeEvidenceSchema,expectedDigest:hash.optional()});
export type IntakeEvidenceCommand=z.infer<typeof intakeEvidenceCommand>;

const ordered=(value:unknown):unknown=>Array.isArray(value)?value.map(ordered):value && typeof value==="object"
  ? Object.fromEntries(Object.entries(value).sort(([a],[b])=>a.localeCompare(b)).map(([key,item])=>[key,ordered(item)])):value;
export const intakeEvidenceHash=(value:unknown)=>createHash("sha256").update(JSON.stringify(ordered(value))).digest("hex");
const normalized=(value:string)=>value.normalize("NFKC").toLowerCase().trim().replace(/\s+/gu," ");
const conflict:()=>never=()=>{throw new WorkflowError("version_conflict","请刷新后重试。",409);};
const validTime=(value:string,now:Date)=>Number.isFinite(Date.parse(value)) && Date.parse(value)<=+now;

// The independent review signs this exact same-site term, source and draft.
// A generic publication approval or a primary-query review cannot substitute.
export function secondaryEvidenceBinding(row:Pick<ContentIntake,"site"|"originalId"|"primary"|"country"|"url">,
  item:IntakeEvidence["secondary"][number]) {
  const {review,...evidence}=item;void review;
  return intakeEvidenceHash({site:row.site,originalId:row.originalId,primary:row.primary,country:row.country,url:row.url,evidence});
}

export function planIntakeEvidence(row:ContentIntake,intakeVersion:number,task:WorkflowTask,
  input:IntakeEvidenceCommand,actor:"collector"|"human",now:Date) {
  if(row.canonicalId || row.site!==input.site || row.originalId!==input.originalId || row.originalTaskId!==task.id ||
    task.id!==input.originalId || task.siteDomain!==input.site || task.deletedAt || task.loopWork?.withdrawn ||
    task.keyword!==row.primary || task.country!==row.country || task.pageUrl!==row.url || !row.primary || !row.country || !row.url)conflict();
  const proof=intakeEvidenceSchema.parse(input.evidence);
  const id="intake-evidence-"+intakeEvidenceHash([row.site,row.originalId,proof]);
  const existing=row.evidenceAmendments?.find(value=>value.id===id);
  // An uncertain confirmation is reconciled by reading its original proof,
  // even if the caller retained the pre-write metadata version and digest.
  if(existing) return {id,digest:existing.digest,reused:true,row};
  if(input.expectedTaskVersion!==task.version || input.expectedIntakeVersion!==intakeVersion ||
    (row.evidenceAmendments?.length??0)>=100)conflict();
  const checkSource=(item:{query:string;country:string;source:z.infer<typeof source>})=>{
    if(item.country!==row.country || !validTime(item.source.observedAt,now))conflict();
  };
  let queryLanguage=row.language;
  if(proof.language) {
    checkSource(proof.language);
    const value=languages[proof.language.nativeLanguage];
    if(proof.language.query!==row.primary || queryLanguage && queryLanguage.split(/[-_]/)[0]!==value ||
      task.wordLanguage && task.wordLanguage.split(/[-_]/)[0]!==value)conflict();
    queryLanguage??=value;
  }
  const seen=new Set([normalized(row.primary)]),accepted:string[]=[];
  const withdrawn=withdrawnCandidateQueries(row);
  for(const item of proof.secondary) {
    checkSource(item);
    if(seen.has(normalized(item.query)) || withdrawn.has(normalized(item.query)) || item.coverage.contentVersion!==task.contentVersion)conflict();
    seen.add(normalized(item.query));
    const contentHash=task.contentVersion?.replace(/^sha256:/,"");
    if(contentHash && /^[a-f0-9]{64}$/.test(contentHash) && item.coverage.artifactSha256!==contentHash)conflict();
    if(item.review) {
      if(normalized(item.review.reviewer)===normalized(proof.author) || !validTime(item.review.reviewedAt,now) ||
        Date.parse(item.review.reviewedAt)<Date.parse(item.source.observedAt) ||
        item.review.bindingDigest!==secondaryEvidenceBinding(row,item))conflict();
      accepted.push(item.query);
    }
  }
  if(proof.withdrawCandidates?.length && (proof.language || proof.secondary.length))conflict();
  for(const item of proof.withdrawCandidates??[]) {
    const previous=row.evidenceAmendments?.find(a=>a.id===item.amendmentId);
    if(seen.has(normalized(item.query)) || withdrawn.has(normalized(item.query)) ||
      !previous?.evidence.secondary.some(s=>s.query===item.query && !s.review) ||
      row.secondary.some(s=>normalized(s)===normalized(item.query)) || !validTime(item.decision.observedAt,now))conflict();
    seen.add(normalized(item.query));
  }
  const terms=[...row.secondary];
  for(const query of accepted)if(!terms.some(term=>normalized(term)===normalized(query)))terms.push(query);
  const missing=row.missing.filter(gap=>!(queryLanguage && gap==="query-language-unverified") &&
    !(accepted.length && ["secondary-unverified","secondary-review-unverified"].includes(gap)));
  if(proof.secondary.length && !terms.length && !missing.includes("secondary-review-unverified"))missing.push("secondary-review-unverified");
  const sources=row.sources.map(value=>({...value}));
  const additions=[...(proof.language?[{item:proof.language,tag:"query-language-evidence"}]:[]),
    ...proof.secondary.map(item=>({item,tag:item.review?"secondary-query-evidence":"secondary-query-candidate"}))];
  for(const {item,tag} of additions) {
    const ref=item.source.url+"#source="+item.source.sha256+"&record="+item.source.record;
    const previous=sources.find(value=>value.tag===tag && value.ref===ref);
    if(previous && previous.eventAt!==item.source.observedAt)conflict();
    if(!previous)sources.push({tag,ref,eventAt:item.source.observedAt,intakeAt:now.toISOString(),eventKind:"reconciliation"});
  }
  for(const item of proof.withdrawCandidates??[])sources.push({tag:"secondary-query-withdrawal",
    ref:item.decision.ref+"#"+item.decision.sha256+"#"+item.query,eventAt:item.decision.observedAt,
    intakeAt:now.toISOString(),eventKind:"reconciliation"});
  const digest=intakeEvidenceHash({row,intakeVersion,task,proof});
  const amendment:IntakeAmendment={id,digest,recordedAt:now.toISOString(),actor,taskVersion:task.version,evidence:proof};
  const saved:ContentIntake={...row,language:queryLanguage,secondary:terms,missing,sources,lastIntakeAt:now.toISOString(),
    evidenceAmendments:[...row.evidenceAmendments??[],amendment]};
  if(proof.withdrawCandidates?.length) {
    saved.missing=saved.missing.filter(gap=>gap!=="secondary-review-unverified");
    if(!terms.length) {
      const gap=pendingSecondaryCandidates(saved).length?"secondary-review-unverified":"secondary-unverified";
      if(!saved.missing.includes(gap))saved.missing.push(gap);
    }
  }
  saved.missing=saved.missing.filter(gap=>gap!=="secondary-review-version-unverified");
  if(!currentSecondaryEvidence(saved,task.contentVersion))saved.missing.push("secondary-review-version-unverified");
  // Pin every authoritative field, not only the version numbers. A concurrent
  // owner edit invalidates the preview; no task or schedule is ever written.
  return {id,digest,reused:false,row:saved};
}
