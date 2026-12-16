"use strict";
// Fixed first-party URLs. No redirects, upload, credentials, or URL inference.
const fs=require("node:fs")
const input=JSON.parse(fs.readFileSync(0,"utf8"))
const urls=[...new Set(input)]
async function read(url){
 const d=new URL(url)
 if(d.origin!=="https://flatkey.ai" || d.username || d.password || d.search || d.hash || !url.startsWith("https://flatkey.ai/"))throw Error("invalid_url")
 try{
   const r=await fetch(url,{redirect:"manual",signal:AbortSignal.timeout(14000)})
   const html=await r.text()
   const attrs=tag=>Object.fromEntries([...tag.matchAll(/([\w:-]+)\s*=\s*["']([^"']+)["']/ig)].map(m=>[m[1].toLowerCase(),m[2]]))
   let destination=null
   if(r.status>=300 && r.status<400 && r.headers.get("location")){
     const to=new URL(r.headers.get("location"),url)
     if(to.origin===d.origin && !to.username && !to.password)destination=to.origin+to.pathname
   }
   const links=(html.match(/<link\b[^>]*>/ig)||[]).map(attrs)
   return {url,at:new Date().toISOString(),status:r.status,...(destination && {destination}),
     lang:attrs(html.match(/<html\b[^>]*>/i)?.[0]||"").lang,
     canonical:links.find(t=>t.rel==="canonical")?.href,
     alternates:Object.fromEntries(links.filter(t=>t.rel==="alternate"&&t.hreflang&&t.href).map(t=>[t.hreflang.toLowerCase().split('-')[0],t.href])),
     h1:html.match(/<h1\b[^>]*>(.*?)<\/h1>/si)?.[1]?.replace(/<[^>]*>/g,'').trim().slice(0,160),
     noindex:/noindex/i.test(r.headers.get("x-robots-tag")||"") || (html.match(/<meta\b[^>]*>/ig)||[]).map(attrs).some(t=>/^(robots|googlebot)$/i.test(t.name)&&/noindex/i.test(t.content))}
 }catch{return {url,at:new Date().toISOString(),status:null}}
}
async function run(){
 const all={}
 for(let i=0;i<urls.length;i+=4){
  await Promise.all(urls.slice(i,i+4).map(async u=>{all[u]=await read(u)}))
 }
 console.log(JSON.stringify(all))
}
run().catch(()=>{process.exitCode=1})
