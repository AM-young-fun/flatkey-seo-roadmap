import { z } from "zod";

const metric=z.number().nonnegative();
const action=z.enum(["retry","lcp","fcp","inp","cls","tbt","images","blocking","scripts","cache","response","review"]);
const lab=z.strictObject({
  source:z.enum(["psi","local"]),version:z.string().regex(/^\d+\.\d+\.\d+$/),
  score:metric.int().max(100),lcp:metric,fcp:metric,cls:metric,tbt:metric,
});
const field=z.strictObject({
  scope:z.enum(["url","origin"]),lcp:metric.nullable(),inp:metric.nullable(),cls:metric.nullable(),
  fcp:metric.nullable(),ttfb:metric.nullable(),
}).refine(r=>[r.lcp,r.inp,r.cls,r.fcp,r.ttfb].some(x=>x!==null));
const device=z.strictObject({
  site:z.enum(["flatkey.ai","rackrate.org","modelfit.cc","rougecue.org"]),device:z.enum(["mobile","desktop"]),
  lab:lab.nullable(),field:field.nullable(),delta:z.number().int().min(-100).max(100).nullable(),
  actions:z.array(action).max(12),recurring:z.array(action).max(12),
}).refine(r=>new Set(r.actions).size===r.actions.length && new Set(r.recurring).size===r.recurring.length &&
  r.recurring.every(x=>r.actions.includes(x)) && (r.lab ? !r.actions.includes("retry") :
    !r.field && r.delta===null && !r.recurring.length && r.actions.length===1 && r.actions[0]==="retry"));
export const performanceSchema=z.strictObject({
  day:z.iso.date(),checkedAt:z.iso.datetime(),rows:z.array(device).length(8),
}).refine(r=>new Set(r.rows.map(x=>x.site+x.device)).size===8 &&
  new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Shanghai"}).format(new Date(r.checkedAt))===r.day);
export type PerformanceReport=z.infer<typeof performanceSchema>;
