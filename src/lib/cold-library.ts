import { createHash } from "node:crypto";
import { z } from "zod";

const domains = ["flatkey.ai","rackrate.org","modelfit.cc","rougecue.org","jev-llm.com","mochichatbot.com"];
const sha = (v:unknown) => createHash("sha256").update(JSON.stringify(v)).digest("hex");
const pin = z.string().regex(/^[0-9a-f]{64}$/);
const total = z.number().int().nonnegative().nullable();
const rate = z.number().min(0).max(1).nullable();
const off = z.literal(false);
const sources = z.strictObject({ledger:pin,supplement:pin,invoice:pin,history:pin,preview:pin,readback:pin,
  review:pin.optional(),vendor:pin.optional()});
const status = z.enum(["eligibility-unverified","missing-inventory","vendor-report-pending","vendor-reconciliation"]);
const hold = z.enum([...status.options,"ineligible","vendor-overlap","price-approval","verify-free-or-value",
  "historical-free-snapshot","already-recorded","excluded","exchange","product","fee","unavailable"]);
const row = z.strictObject({
  key:pin,host:z.string().max(253).regex(/^(?:[a-z\d][a-z\d-]{0,62}\.)+[a-z]{2,63}$/)
    .refine(x=>!/\.(?:local|internal|localhost|test|invalid)$/.test(x)),
  name:z.string().regex(/^[A-Za-z0-9][A-Za-z0-9 .’'+/-]{0,59}$/).refine(x=>!x.includes("//")),
  tier:total,stage:z.enum(["unsubmitted","review","submitted","paid","existing","live","invalid","inapplicable","excluded","pending","ready","completed"]),
  reason:z.enum(["ledger","independent-listing","fee","submitted","evidence","existing","unavailable","account","live","exchange","product","blocked","verified","expired","safety","ambiguous"]),
  submitted:z.boolean().nullable(),listingUrl:z.string().max(512).nullable(),evidenceHash:pin,observedAt:z.iso.date().nullable(),
  quote:z.strictObject({currency:z.enum(["USD","GBP","EUR"]),amount:z.number().positive().lt(1000000)}).nullable(),
  holds:z.array(hold).max(16)
});
const counts = z.strictObject({directories:total,eligible:total,submitted:total,existing:total,verified:total,
  submittedLive:total,newLive:total,failed:total,ready:total,pending:total,excluded:total});
const site = z.strictObject({site:z.string(),policy:z.enum(["paid-review","free-first-value-review"]),counts,
  verifiedRate:rate,submissionRate:rate,submittedLiveRate:rate,holds:z.array(status).max(2),rows:z.array(row).max(10000)});
const vendor = z.strictObject({plan:z.literal("Pro"),paidUsd:z.literal(249),promised:z.literal(105),
  paidDirectories:z.literal(20),freeDirectories:z.literal(85),verified:total,report:pin.nullable(),deduplicated:z.boolean(),deliveryRate:rate});
const cycleSite = z.enum(["flatkey.ai","rackrate.org","modelfit.cc","rougecue.org"]);
const publicLink = z.url().max(1024).refine(value=>{
  const url=new URL(value);
  return url.protocol==="https:" && url.href===value && !url.search && !url.hash && !url.port &&
    !url.username && !url.password && !url.pathname.includes("//");
});
const code = z.string().max(100).regex(/^[a-z][a-z0-9_-]*$/);
const cycleRow = z.strictObject({
  site:cycleSite, publisher:z.string().max(253).regex(/^[a-z0-9.-]+(?:\/[a-z0-9_.-]+\/[a-z0-9_.-]+)?$/),
  key:pin, target:publicLink, entry:publicLink.nullable(), listing:publicLink.nullable(),
  status:z.enum(["fresh","hold","free-ready","paid-review","status-only","submitted",
    "confirmation-pending","uncertain","existing","live","rejected"]),
  reasons:z.array(code).max(30), next:code, observedAt:z.iso.datetime().nullable(),
  sourceHash:pin, evidenceHash:pin, reservation:pin.nullable(), historyOnly:z.boolean(),
  price:z.strictObject({amount:z.number().nonnegative(),currency:z.string().regex(/^[A-Z]{3}$/),
    duration:z.string().max(120).nullable()}).nullable(),
  confirmedSubmission:z.boolean().optional(),
  publicationDate:z.iso.date().optional(),
});
const shape=z.strictObject({schema:z.literal("cold-library-cycle-v1"),day:z.iso.date(),
  observedAt:z.iso.datetime(),inventory:pin,rows:z.array(cycleRow).max(10000),digest:pin});
export const coldLibraryCycle=shape.refine(value=>{
  const {digest,...body}=value;
  if(digest!==sha(body) || new Set(body.rows.map(r=>r.key)).size!==body.rows.length)return false;
  return body.rows.every(r=>{
    const homepage="https://"+r.site+"/";
    const target=new URL(r.target);
    const listing=["existing","live"].includes(r.status);
    const reservation=["submitted","confirmation-pending","uncertain","rejected","existing","live"].includes(r.status);
    const matches=(link:string|null)=>{
      if(!link)return true;
      const url=new URL(link);
      const host=url.hostname.replace(/^www\./,"");
      return host==="github.com"?host+"/"+url.pathname.split("/").slice(1,3).join("/").toLowerCase()===r.publisher:
        host===r.publisher;
    };
    return r.key===sha(["cold-directory",r.site,r.publisher]) && matches(r.entry) && matches(r.listing) &&
      (!r.observedAt || Date.parse(r.observedAt)<=Date.parse(value.observedAt)) &&
      r.historyOnly===(r.target!==homepage) && (!r.historyOnly || reservation && target.origin===homepage.slice(0,-1)) &&
      reservation===!!r.reservation && listing===!!r.listing && (!listing || new URL(r.listing!).pathname!=="/") &&
      (!r.publicationDate || r.status==="live" && r.confirmedSubmission===true && !!r.observedAt &&
        r.publicationDate<=value.day) &&
      (r.confirmedSubmission===undefined || reservation && (!["submitted","live"].includes(r.status)||r.confirmedSubmission) &&
        (!r.reasons.includes("submission-failed")||!r.confirmedSubmission)) &&
      (r.status!=="fresh" || r.price===null) && (r.status!=="paid-review" || !!r.price?.amount);
  });
},"invalid_cold_cycle");
export type ColdLibraryCycle=z.infer<typeof coldLibraryCycle>;

const report = z.strictObject({schema:z.literal("cold-library-v1"),asOf:z.iso.datetime(),sourceHashes:sources,
  sites:z.array(site).length(domains.length),submitDirs:vendor,submissionAllowed:off,sendAllowed:off,write:off,
  paymentAllowed:off,releaseAllowed:off,linkAllowed:off,badgeAllowed:off,cycle:coldLibraryCycle.optional(),digest:pin});
export type ColdLibraryReport = z.infer<typeof report>;
type Directory = z.infer<typeof row>;
const ratio=(n:number|null,d:number|null)=>d && n!==null?n/d:null;

function identity(r:Directory,domain:string) {
  let publisher=r.host;
  if (r.listingUrl!==null) {
    try {
      const url=new URL(r.listingUrl);
      if(url.protocol!=="https:"||url.href!==r.listingUrl||url.hostname.replace(/^www\./,"")!==r.host||
        url.username||url.password||url.port||url.search||url.hash||!/^\/[a-z0-9_./~-]+$/i.test(url.pathname))return false;
      if (r.host==="github.com") {
        const parts=url.pathname.split("/").slice(1,3);
        if(parts.length!==2||parts.some(k=>!k))return false;
        publisher+="/"+parts.join("/").toLowerCase();
      }
    } catch { return false; }
  }
  return r.key===sha(["cold-directory",domain,publisher]);
}

function validSite(s:z.infer<typeof site>,index:number,body:ColdLibraryReport){
  const {rows,counts:c}=s, flat=index===0, known=rows.length>0;
  const reviewed=c.eligible!==null;
  const terms=rows.filter(r=>!r.holds.includes("ineligible"));
  const submitted=terms.every(r=>r.submitted!==null);
  const count=(f:(r:Directory)=>unknown)=>known?rows.filter(f).length:null;
  const expectedHolds=known?reviewed?[]:["eligibility-unverified"]:["missing-inventory"];
  if(!body.submitDirs.deduplicated)expectedHolds.push("vendor-report-pending");
  else if(body.sites[0].rows.filter(r=>r.holds.includes("vendor-overlap")).length!==105)expectedHolds.push("vendor-reconciliation");
  if(s.site!==domains[index]||s.policy!==(flat?"paid-review":"free-first-value-review")||
    new Set(rows.map(r=>r.key)).size!==rows.length||s.holds.join()!==expectedHolds.join())return false;
  for (const r of rows) {
    const recorded=r.submitted===true||!!r.listingUrl||r.stage==="existing"||r.reason==="existing";
    if(!identity(r,s.site)||r.observedAt&&r.observedAt>body.asOf.slice(0,10)||
      r.holds.includes("already-recorded")!==recorded||
      (!recorded&&(!s.holds.every(h=>r.holds.includes(h))||!r.holds.includes(flat?"price-approval":"verify-free-or-value")))||
      (r.holds.includes("vendor-overlap")&&(!flat||!body.submitDirs.deduplicated))||
      (flat?r.submitted!==["live","review","submitted"].includes(r.stage):r.submitted!==(r.reason==="submitted"?true:null))||
      (!!r.listingUrl!==(r.stage==="live"||r.reason==="independent-listing"||r.reason==="live"))||
      (!reviewed&&r.holds.includes("ineligible"))||
      (reviewed&&!r.holds.includes("ineligible")&&r.holds.some(h=>["exchange","excluded","product","unavailable"].includes(h))))return false;
  }
  if(reviewed&&(!known||!body.sourceHashes.review||terms.length!==c.eligible))return false;
  if(c.newLive!==null&&(!reviewed||c.newLive>terms.filter(r=>r.submitted&&r.listingUrl).length))return false;
  return c.directories===(known?rows.length:null)&&c.submitted===(flat?count(r=>r.submitted):null)&&
    c.submittedLive===(flat?count(r=>r.submitted&&r.listingUrl):null)&&c.verified===count(r=>r.listingUrl)&&
    c.existing===count(r=>r.stage==="existing"||r.reason==="existing")&&c.failed===count(r=>r.stage==="invalid"||r.reason==="unavailable")&&
    c.ready===count(r=>r.stage==="ready")&&c.pending===count(r=>!r.listingUrl&&["unsubmitted","review","submitted","paid","pending"].includes(r.stage))&&
    c.excluded===count(r=>["excluded","invalid","inapplicable"].includes(r.stage))&&
    s.verifiedRate===ratio(terms.filter(r=>r.listingUrl).length,c.eligible)&&
    s.submissionRate===ratio(submitted?terms.filter(r=>r.submitted).length:null,c.eligible)&&
    s.submittedLiveRate===ratio(c.submittedLive,c.submitted);
}

// Parse in source order before hashing, including after PostgreSQL JSONB has reordered object keys.
export const coldLibrarySchema=report.refine(value=>{
  const {digest,...body}=value;
  const v=body.submitDirs;
  return digest===sha(body)&&(!body.cycle||Date.parse(body.cycle.observedAt)<=Date.parse(body.asOf))&&
    v.report===(body.sourceHashes.vendor??null)&&v.deduplicated===!!v.report&&
    (v.report?!!body.sourceHashes.review&&v.verified!==null&&v.verified<=105:v.verified===null)&&
    v.deliveryRate===ratio(v.verified,105)&&body.sites.every((s,i)=>validSite(s,i,value));
},"invalid_cold_library");
export const coldRecord=z.strictObject({revision:z.number().int().positive(),digest:pin,report:coldLibrarySchema})
  .refine(r=>r.digest===r.report.digest);
export const coldInput=z.strictObject({report:coldLibrarySchema,expectedRevision:z.number().int().nonnegative(),expectedDigest:pin});
type RecordType=z.infer<typeof coldRecord>;
export function advanceColdLibrary(previous:RecordType|null,input:z.infer<typeof coldInput>,now=new Date()){
  const {report:r,expectedRevision,expectedDigest}=input;
  if(r.digest!==expectedDigest||Date.parse(r.asOf)>now.getTime())throw Error("invalid_cold_version");
  if(previous?.digest===r.digest)return previous;
  if((previous?.revision??0)!==expectedRevision)throw Error("revision_conflict");
  if(previous){
    const old=previous.report;
    if(old.cycle){
      const rows=new Map(r.cycle?.rows.map(row=>[row.key,row]));
      if(!r.cycle || r.cycle.day<old.cycle.day || old.cycle.rows.some(row=>{
        if(!row.reservation)return false;
        const next=rows.get(row.key);
        return !next || next.reservation!==row.reservation || next.target!==row.target ||
          (row.confirmedSubmission===true && next.confirmedSubmission!==true) ||
          (row.status==="submitted" && next.status!=="submitted" && next.confirmedSubmission!==true) ||
          (row.publicationDate!==undefined && next.publicationDate!==row.publicationDate) ||
          (row.listing!==null && next.listing!==row.listing);
      }))throw Error("source_conflict");
    }
    if(Date.parse(old.asOf)>=Date.parse(r.asOf)||old.sourceHashes.vendor&&old.sourceHashes.vendor!==r.sourceHashes.vendor||
      old.sites.some((s,i)=>s.counts.eligible!==null&&r.sites[i].counts.eligible===null||
        s.rows.some(x=>!r.sites[i].rows.some(y=>x.key===y.key&&(!x.listingUrl||x.listingUrl===y.listingUrl)))))
      throw Error("source_conflict");
  }
  return {revision:expectedRevision+1,digest:r.digest,report:r};
}
