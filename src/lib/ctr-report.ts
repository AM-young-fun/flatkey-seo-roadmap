import { z } from "zod";
import { shiftDay } from "./seo-date-range";

const count=z.number().int().nonnegative().safe();
// A reopened review retains its page identity and adds one 16-hex run suffix.
const reviewId=/^seo-improve-(growth|delivery)-([a-f0-9]{28})(?:-[a-f0-9]{16})?$/;
const row=z.strictObject({
  id:z.string().regex(/^ctr-[a-f0-9]{28}$/),
  url:z.string().max(512).regex(/^https:\/\/flatkey\.ai\/(?:[a-z0-9_-]+\/)*[a-z0-9_-]*$/),
  country:z.enum(["US","ES","BR"]),language:z.enum(["en","es","pt"]),
  queryLanguage:z.enum(["en","en-US","es","es-ES","pt","pt-BR","unknown"]),
  query:z.string().min(1).max(300).refine(v=>v.trim().length>0 &&
    !/https?:\/\/|@|\b(?:sk|pk|fk-ak)-[\w-]{8,}|bearer\s+\w+|\p{Cc}/iu.test(v)),
  impressions:count.positive(),clicks:count,position:z.number().positive(),days:count.positive().max(28),
  state:z.enum(["discovered","optimize_original","revise","passed","ready_for_original_release"]),
  score:count.max(100).nullable(),otherPages:count,tasks:z.array(z.string().regex(reviewId)).max(2),
}).refine(r=>{
  const language=({US:"en",ES:"es",BR:"pt"} as const)[r.country];
  const first=r.url.split("/")[3];
  const target=first==="pt"?"pt":first==="es"?"es":"en";
  const reviewed=r.state==="passed"||r.state==="ready_for_original_release";
  return r.clicks<=r.impressions && r.language===language && target===language &&
    !["ja","fr","ru","de","id","zh","vi"].includes(first) &&
    (r.queryLanguage==="unknown" || r.queryLanguage.split("-")[0]===language) &&
    new Set(r.tasks.map(s=>reviewId.exec(s)?.[1])).size===r.tasks.length &&
    r.tasks.every(s=>reviewId.exec(s)?.[2]===r.id.slice(4)) &&
    (reviewed ? r.score!==null && r.score>=90 : r.state==="revise" ? r.score!==null : r.score===null);
});
export const ctrSchema=z.strictObject({
  day:z.iso.date(),mode:z.enum(["manual","daily"]),start:z.iso.date(),end:z.iso.date(),
  pages:count,queries:count,eligible:count,delivered:count,target:z.literal(15),
  rows:z.array(row).max(15),releaseAllowed:z.literal(false),
}).refine(r=>r.start===shiftDay(r.end,-27) && r.end<r.day && r.pages>=r.eligible &&
  r.rows.length===Math.min(r.eligible,Math.max(0,r.target-r.delivered)) &&
  new Set(r.rows.map(x=>x.id)).size===r.rows.length && new Set(r.rows.map(x=>x.url)).size===r.rows.length);
export type CtrReport=z.infer<typeof ctrSchema>;
