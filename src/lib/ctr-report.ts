import { z } from "zod";
import { seoToday, shiftDay } from "./seo-date-range";

const count=z.number().int().nonnegative().safe();
// A reopened review retains its page identity and adds one 16-hex run suffix.
const reviewId=/^seo-improve-(growth|delivery)-([a-f0-9]{28})(?:-[a-f0-9]{16})?$/;
const ctrLanguages={US:"en",ES:"es",BR:"pt",JP:"ja"} as const;
const ctrQueryLanguages=["en","en-US","es","es-ES","pt","pt-BR","ja","ja-JP","unknown"] as const;
function matchesMarket(r:{country:keyof typeof ctrLanguages,language:string,url:string,queryLanguage:string}) {
  const language=ctrLanguages[r.country];
  if(r.language!==language)return false;
  if(r.country==="JP")return /^https:\/\/flatkey\.ai\/ja\/blog\/[a-z0-9][a-z0-9_-]*$/.test(r.url)&&
    (r.queryLanguage==="ja"||r.queryLanguage==="ja-JP");
  const path=r.url.slice("https://flatkey.ai/".length);
  const route=language==="en"?!/^(?:pt|es|ja|fr|ru|de|id|zh|vi)(?:\/|$)/.test(path):path.startsWith(language+"/");
  return route&&(r.queryLanguage==="unknown"||r.queryLanguage.split("-")[0]===language);
}
const row=z.strictObject({
  id:z.string().regex(/^ctr-[a-f0-9]{28}$/),
  url:z.string().max(512).regex(/^https:\/\/flatkey\.ai\/(?:[a-z0-9_-]+\/)*[a-z0-9_-]*$/),
  country:z.enum(["US","ES","BR","JP"]),language:z.enum(["en","es","pt","ja"]),
  queryLanguage:z.enum(ctrQueryLanguages),
  query:z.string().min(1).max(300).refine(v=>v.trim().length>0 &&
    !/https?:\/\/|@|\b(?:sk|pk|fk-ak)-[\w-]{8,}|bearer\s+\w+|\p{Cc}/iu.test(v)),
  impressions:count.positive(),clicks:count,position:z.number().positive(),days:count.positive().max(28),
  state:z.enum(["discovered","optimize_original","revise","passed","ready_for_original_release"]),
  score:count.max(100).nullable(),otherPages:count,tasks:z.array(z.string().regex(reviewId)).max(2),
}).refine(r=>{
  const reviewed=r.state==="passed"||r.state==="ready_for_original_release";
  return r.clicks<=r.impressions && matchesMarket(r) &&
    new Set(r.tasks.map(s=>reviewId.exec(s)?.[1])).size===r.tasks.length &&
    r.tasks.every(s=>reviewId.exec(s)?.[2]===r.id.slice(4)) &&
    (reviewed ? r.score!==null && r.score>=90 : r.state==="revise" ? r.score!==null : r.score===null);
});
const summaryText=z.string().min(4).max(320).refine(v=>v===v.trim()&&
  !/https?:|@|(?:\/Users\/|\/home\/|\.local\/)|\b(?:sk|pk|fk-ak)-[\w-]{8,}|bearer\s+\w+|[<>]|\p{Cc}/iu.test(v));
const domain=z.string().max(253).regex(/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/)
  .refine(v=>!/\.(local|internal|invalid|localhost)$/.test(v));
const review=z.strictObject({
  id:row.shape.id,url:row.shape.url,country:row.shape.country,language:row.shape.language,
  queryLanguage:row.shape.queryLanguage,query:row.shape.query,leadingQuery:row.shape.query,
  impressions:row.shape.impressions,clicks:count,position:row.shape.position,days:row.shape.days,
  decision:z.enum(["optimize_original","preserve","linked_different_intent","new_intent_task"]),
  relatedId:z.string().max(180).nullable(),mode:z.enum(["manual","daily"]),
  checkedAt:z.iso.datetime(),searchedAt:z.iso.datetime(),device:z.enum(["desktop","mobile"]),
  domains:z.array(domain).length(10),finding:summaryText.optional(),next:summaryText.optional(),
}).refine(v=>{
  const old=/^seo-\d{8}-flatkey-(us|es|br|jp)-[a-z0-9_-]+$/.exec(v.relatedId||"");
  const related=v.decision==="linked_different_intent"?old?.[1]===v.country.toLowerCase():
    v.decision==="new_intent_task"?/^ctr-intent-[a-f0-9]{28}$/.test(v.relatedId||""):v.relatedId===null;
  const age=Date.parse(v.checkedAt)-Date.parse(v.searchedAt);
  return related&&matchesMarket(v)&&
    v.clicks<=v.impressions&&age>=0&&age<=14*86400000&&!!v.finding===!!v.next;
});
export const ctrSchema=z.strictObject({
  day:z.iso.date(),mode:z.enum(["manual","daily"]),start:z.iso.date(),end:z.iso.date(),
  pages:count,queries:count,eligible:count,delivered:count,target:z.literal(15),
  rows:z.array(row).max(15),reviews:z.array(review).min(1).max(500).optional(),releaseAllowed:z.literal(false),
}).refine(r=>r.start===shiftDay(r.end,-27) && r.end<r.day && r.pages>=r.eligible &&
  r.rows.length===Math.min(r.eligible,Math.max(0,r.target-r.delivered)) &&
  new Set(r.rows.map(x=>x.id)).size===r.rows.length && new Set(r.rows.map(x=>x.url)).size===r.rows.length&&
  (!r.reviews||r.reviews.length<=r.pages&&new Set(r.reviews.map(x=>x.id)).size===r.reviews.length&&
    new Set(r.reviews.map(x=>x.url)).size===r.reviews.length&&r.reviews.every(x=>{
      const live=r.rows.find(y=>y.id===x.id||y.url===x.url);
      return Number.isFinite(Date.parse(x.checkedAt))&&seoToday(new Date(x.checkedAt))===r.day&&
        (!live||x.decision==="optimize_original"&&live.state!=="discovered"&&live.id===x.id&&live.url===x.url&&
          live.country===x.country&&live.language===x.language&&live.query===x.leadingQuery&&
          (x.query!==live.query||live.queryLanguage===x.queryLanguage&&live.days===x.days&&
            live.position===x.position&&live.clicks===x.clicks&&live.impressions===x.impressions));
    })));
export type CtrReport=z.infer<typeof ctrSchema>;
