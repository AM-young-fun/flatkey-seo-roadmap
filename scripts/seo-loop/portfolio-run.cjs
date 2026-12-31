"use strict";
// Only the existing journal supplies the opening context. A missing or invalid
// portfolio is a separate gap and can never consume the original job.
const {createHash}=require("node:crypto");
const {z}=require("zod");
const sha=z.string().regex(/^[a-f0-9]{64}$/);
const opening=z.strictObject({job:z.string(),day:z.iso.date(),slot:z.string(),opening:sha});
const row=z.strictObject({
  site:z.string().regex(/^site-[0-9a-f]{24}$/),domain:z.string(),revision:z.int().positive(),owner:z.string(),
  job:z.string(),day:z.iso.date(),slot:z.string(),status:z.enum(["paused","notApplicable","partial","ready","noWork"]),
  issues:z.array(z.string()),scope:z.array(z.string()),input:sha,orders:z.array(z.strictObject({
    id:z.string(),source:sha,page:z.url(),slot:z.int().positive()
  })),followup:z.array(sha),claimAllowed:z.literal(false),releaseAllowed:z.literal(false),
  sendAllowed:z.literal(false),paidAllowed:z.literal(false)
});
async function project(context,endpoint,token,fetcher=fetch) {
  const args=opening.parse(context);
  const url=new URL(endpoint);
  if(url.protocol!=="https:" || url.username || url.password || url.search || url.hash ||
      url.pathname!=="/api/seo/portfolio" || !token || token.length<32) throw Error("portfolio_configuration");
  url.search=new URLSearchParams(args).toString();
  const response=await fetcher(url,{headers:{authorization:"Bearer "+token},
    redirect:"error",cache:"no-store",signal:AbortSignal.timeout(6000)});
  if(!response.ok) throw Error("portfolio_unavailable");
  const result=opening.extend({sites:z.array(row)}).parse(await response.json());
  const ids=new Set();
  if(Object.keys(args).some(k=>args[k]!==result[k])) throw Error("portfolio_opening_mismatch");
  for(const site of result.sites) {
    if(site.job!==args.job || site.day!==args.day || site.slot!==args.slot || ids.has(site.site) ||
      site.site!=="site-"+createHash("sha256").update("seo-site-v1:"+site.domain).digest("hex").slice(0,24) ||
      site.orders.some(order=>new URL(order.page).hostname.replace(/^www\./,"")!==site.domain))
      throw Error("portfolio_site_mismatch");
    ids.add(site.site);
  }
  return result;
}
module.exports={project};
if(require.main===module) {
  const [job,day,slot,opening]=process.argv.slice(2);
  project({job,day,slot,opening},process.env.SEO_PORTFOLIO_READ_ENDPOINT,process.env.SEO_PORTFOLIO_TOKEN)
    .then(value=>console.log(JSON.stringify(value)),()=>{process.exitCode=1;});
}
