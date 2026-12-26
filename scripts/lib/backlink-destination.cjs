"use strict";
// A technical pass is evidence for this exact public page, never permission to send.
const marketLanguage = new Map([["US","en"],["ES","es"],["BR","pt"],["JP","ja"]]);
function publicTarget(url, market) {
  let u;
  try { u = new URL(url); } catch {return false;}
  if (!marketLanguage.has(market) || u.origin!=="https://flatkey.ai" || url!==u.origin+u.pathname ||
      u.pathname.includes("//") || /%(?:2f|5c|2e|00|0[ad])/i.test(u.pathname) ||
      /^\/(?:[a-z]{2}\/)?(?:_next|api|admin|auth|login|dashboard)(?:\/|$)/i.test(u.pathname) ||
      /^\/(?:(?:es|pt|ja)\/)?(?:blog|models|tools)?\/?$/.test(u.pathname) || /^\/[a-z]{2}\/?$/.test(u.pathname))return false;
  return market!=="US"?u.pathname.startsWith("/"+marketLanguage.get(market)+"/"):!/^\/[a-z]{2}(?:[-_][a-z]{2})?\//i.test(u.pathname);
}
function attr(tag,name) {
  const fields=tag.matchAll(/\s+([a-z0-9:_-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/ig);
  for(const m of fields)if(m[1].toLowerCase()===name)return (m[2]??m[3]??m[4]).trim();
  return "";
}
const denied=content=>/(?:^|[:,\s])(?:none|noindex)(?:$|[,\s])/i.test(content);
function inspectDestination({url,market,status,finalUrl,html,robots="",refresh="",type=""}) {
  if(!publicTarget(url,market))return "invalid_target";
  if(status!==200||finalUrl!==url)return "http_or_redirect";
  if(!/^text\/html(?:\s*;|$)/i.test(type)||!html)return "not_html";
  if(refresh||/NEXT_REDIRECT;|NEXT_HTTP_ERROR_FALLBACK;404|NEXT_NOT_FOUND|__next-page-redirect/i.test(html))return "soft_redirect";
  const source=html.replace(/<!--[\s\S]*?-->|<(script|style|noscript|template)\b[^>]*>[\s\S]*?<\/\1\s*>/gi,"");
  const meta=source.match(/<meta\b[^>]*>/gi)||[];
  if(meta.some(m=>attr(m,"http-equiv").toLowerCase()==="refresh"))return "soft_redirect";
  if(denied(robots)||meta.some(m=>/^(?:robots|googlebot)$/i.test(attr(m,"name"))&&denied(attr(m,"content"))))return "noindex";
  const canonical=(source.match(/<link\b[^>]*>/gi)||[]).filter(t=>attr(t,"rel").toLowerCase().split(/\s+/).includes("canonical"));
  if(canonical.length!==1 || attr(canonical[0],"href")!==url)return "canonical";
  const lang=attr(source.match(/<html\b[^>]*>/i)?.[0]||"","lang").toLowerCase();
  if(market==="JP"?!["ja","ja-jp"].includes(lang):lang.split("-")[0]!==marketLanguage.get(market))return "language";
  const heading=source.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i)?.[1].replace(/<[^>]*>/g,"").trim();
  if(!heading || /^(?:404\b|page not found|not found|página no encontrada)/i.test(heading))return "missing_page";
  return "";
}
async function checkDestination(url,market,request=fetch) {
  if(!publicTarget(url,market))return {ok:false,reason:"invalid_target"};
  try {
    const response=await request(url,{method:"GET",redirect:"manual",cache:"no-store",credentials:"omit",
      headers:{accept:"text/html"},signal:AbortSignal.timeout(10000)});
    if(response.status!==200||response.redirected||response.url!==url||!response.body) {
      await response.body?.cancel();
      return {ok:false,reason:"http_or_redirect",status:response.status};
    }
    let size=0,html="";
    const reader=response.body.getReader(), decoder=new TextDecoder();
    while(true) {
      const {done,value}=await reader.read();
      if(done)break;
      size+=value.byteLength;
      if(size>4*1024*1024) {await reader.cancel();return {ok:false,reason:"incomplete"};}
      html+=decoder.decode(value,{stream:true});
    }
    const reason=inspectDestination({url,market,html:html+decoder.decode(),status:response.status,finalUrl:response.url,
      type:response.headers.get("content-type")||"",robots:response.headers.get("x-robots-tag")||"",
      refresh:response.headers.get("refresh")||""});
    return {ok:!reason,reason,status:response.status,checkedAt:new Date().toISOString()};
  } catch {return {ok:false,reason:"unavailable"};}
}
// A historical same-query assignment is not a fallback for an unpublished page.
function retiredBinding(market,keyword,url) {
  return market==="US" && typeof keyword==="string" &&
    keyword.normalize("NFKC").trim().toLowerCase().replace(/\s+/g," ")==="uncensored llm api" &&
    url!=="https://flatkey.ai/blog/uncensored-llm-api";
}
async function preflight(scope,item,request=fetch,now=Date.now()) {
  const {market,keyword,targetUrl}=item??{};
  const reject=reason=>({ok:false,reason,sendAllowed:false});
  if(!publicTarget(targetUrl,market)||typeof keyword!=="string"||!keyword.trim())return reject("invalid_target");
  if(retiredBinding(market,keyword,targetUrl))return reject("historical_target");
  const targets=scope?.targets?.filter(t=>t.market===market&&t.keyword===keyword&&t.url===targetUrl);
  if(!scope?.period||targets?.length!==1)return reject("unmatched_target");
  const [t]=targets;
  if(t.retained||t.preparationOnly||t.language!==({US:"en",ES:"es",BR:"pt-BR",JP:"ja"})[market])return reject("preparation_only");
  const age=now-Date.parse(t.auditAt);
  if(t.landingIssue!==""||!Number.isFinite(age)||age<0||age>86400000)return reject("audit_required");
  const live=await checkDestination(targetUrl,market,request);
  return {...live,sendAllowed:false};
}
module.exports={inspectDestination,checkDestination,publicTarget,retiredBinding,preflight};
if(require.main===module) {
  const [market,url]=process.argv.slice(2);
  checkDestination(url,market).then(result=>{
    console.log(JSON.stringify({...result,market,url:publicTarget(url,market)?url:undefined,sendAllowed:false}));
    if(!result.ok)process.exitCode=1;
  });
}
