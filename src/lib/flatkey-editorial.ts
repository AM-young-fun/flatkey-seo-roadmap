import { z } from "zod";

export const CUTOVER = Date.parse("2026-12-18T00:00:00+08:00");
export const BLOG_MARKETS = { en: "US", "es-ES": "ES", "pt-BR": "BR" } as const;
export const BLOG_HOLD = true; // Only a separate release decision may lift this hold.
const detail = z.string().trim().min(2).max(800);
const sha = z.string().regex(/^sha256:[a-f0-9]{64}$/);
const points = (n:number) => z.number().int().min(0).max(n);
export const editorialReview = z.object({
  taskId: z.string().min(1).max(160), pageUrl: z.url(), language: z.enum(["en","es-ES","pt-BR"]),
  country: z.enum(["US","ES","BR"]), contentVersion: sha, rawQuery:z.string().min(1).max(300),
  queryLanguage: z.string().min(2).max(24), querySource: detail, audience:detail, contribution:detail,
  writer: detail, reviewer:detail, writingRun:detail, reviewRun:detail, reviewedAt:z.iso.datetime({offset:true}),
  sourceEvidence:z.array(z.url().startsWith("https://")).min(1).max(24),
  evidenceHash:sha, reviewReceipt:detail,
  scores:z.object({intent:points(15), audience:points(15), accuracy:points(20), originality:points(15),
    fluency:points(15), structure:points(10), product:points(5), technical:points(5)}).strict(),
  checks:z.object({facts:z.boolean(), links:z.boolean(), locale:z.boolean(), claims:z.boolean(),
    intent:z.boolean(), unique:z.boolean(), useful:z.boolean(), examples:z.boolean(), images:z.boolean(), arithmetic:z.boolean(),
    // Legacy receipts remain readable. They cannot pass the updated reader checks.
    queryFit:z.boolean().optional(), titlePromises:z.boolean().optional(),
    buyerQuestions:z.boolean().optional(), addedValue:z.boolean().optional()}).strict(),
  blockers:z.array(detail).max(30), feedback:detail, verdict:z.enum(["pass","revise"]),
}).strict().superRefine((v,ctx)=>{
  if(v.writingRun===v.reviewRun || /^(?:unknown|und|mul|zxx)$/i.test(v.queryLanguage) || v.country!==BLOG_MARKETS[v.language] || v.evidenceHash===v.contentVersion)
    ctx.addIssue({code:"custom",message:"需要独立审核记录、匹配的市场和独立证据。"});
  if(v.verdict==="pass" && (Object.values(v.scores).reduce((a,b)=>a+b,0)<90 || v.blockers.length || !Object.values(v.checks).every(Boolean)))
    ctx.addIssue({code:"custom",message:"低于 90 分、存在否决项或核验未通过，须退回修改。"});
});
export type EditorialReview=z.infer<typeof editorialReview>;
type Page={id?:string;siteDomain:string;pageUrl?:string|null;pageType?:string;kind?:string;
  country?:string|null; language?:string|null;keyword?:string|null;contentVersion?:string|null;editorialReview?:EditorialReview};
export function blogPage(p:Page,url=p.pageUrl){
  if(p.pageType==="blog"||p.kind==="blog")return true;
  try {return /(?:^|\/)blogs?(?:\/|$)/i.test(decodeURIComponent(new URL(url||"").pathname))} catch {return false}
}
export function validBlogMarket(p:Page){
  if (!p.language || !Object.hasOwn(BLOG_MARKETS,p.language) || BLOG_MARKETS[p.language as keyof typeof BLOG_MARKETS]!==p.country) return false;
  if (!p.pageUrl) return true;
  try {
    const u=new URL(p.pageUrl);
    const prefix=p.language==="en"?"":"/"+p.language.slice(0,2);
    return u.origin==="https://flatkey.ai" && !u.username && !u.password && !u.search && !u.hash &&
      u.pathname.startsWith(prefix+"/blog/") && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(u.pathname.slice(prefix.length+6));
  }catch{return false}
}
export function editorialState(task:Page,now=Date.now()){
  if(!task.editorialReview)return "pending";
  const parsed=editorialReview.safeParse(task.editorialReview);
  if(!parsed.success)return "invalid";
  const r=parsed.data;
  if(!validBlogMarket(task)||r.taskId!==task.id||r.contentVersion!==task.contentVersion||r.pageUrl!==task.pageUrl||
    r.language!==task.language||r.country!==task.country||task.keyword!==r.rawQuery||Date.parse(r.reviewedAt)>now)return "stale";
  if (r.verdict !== "pass") return "revise";
  if (!r.checks.queryFit || !r.checks.titlePromises || !r.checks.buyerQuestions || !r.checks.addedValue) return "stale";
  return "held";
}
export function officialStage(preview:string|null|undefined,page:string){
  try{
    const p=new URL(preview||"");
    return p.origin==="https://staging-website.flatkey.ai" && !p.username && !p.password && !p.hash &&
      p.pathname===new URL(page).pathname;
  } catch { return false }
}
export function newPublicationBlock(task:Page, url:string,policy?:string){
  if(BLOG_HOLD && (blogPage(task,url)||policy==="auto_blog"))return "blog_publication_held";
  if(task.siteDomain==="flatkey.ai" && policy)return "official_stage_required";
  return null;
}
