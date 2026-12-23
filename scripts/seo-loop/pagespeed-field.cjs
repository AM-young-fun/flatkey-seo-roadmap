"use strict";

// Browser evidence supplements the lab run. Never infer the selected scope
// from the order of the two labels or mix CrUX with Lighthouse scores.
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const sites = new Set(["flatkey.ai", "rackrate.org", "modelfit.cc", "rougecue.org"]);
const beijing = new Intl.DateTimeFormat("en-CA", {timeZone: "Asia/Shanghai"});
const hash = data => crypto.createHash("sha256").update(data).digest("hex");
const labels = {url:"This URL",origin:"Origin",mobile:"smartphone Mobile",desktop:"computer Desktop"};
const norm = value => typeof value==="string" ? value.replace(/\s+/g," ").trim() : "";
function selected(tabs, keys) {
  if (!Array.isArray(tabs) || tabs.length!==2 ||
    !tabs.every(t=>Array.isArray(t) && t.length===2 && ["true","false",true,false].includes(t[1])) ||
    !keys.every(key=>tabs.some(t=>norm(t[0])===labels[key]))) return null;
  const chosen=tabs.filter(t=>String(t[1])==="true");
  return chosen.length===1 ? keys.find(key=>norm(chosen[0][0])===labels[key]) : null;
}
function expectedReportFile(folder, row) {
  const direct = path.join(folder, "official-"+row.site+"-"+row.strategy+".json");
  const short = path.join(folder, "official-"+row.strategy+".json");
  return fs.existsSync(direct) ? direct : row.site==="flatkey.ai" && fs.existsSync(short) ? short : null;
}
function selectedScope(file, report, row, digest) {
  if (report.scopeTabs!==undefined) return selected(report.scopeTabs,["url","origin"]);
  // Older browser captures have no programmatic state on the scope control.
  // Bind a separate visual check to both the original screenshot and the text.
  const stem=file.slice(0,-5);
  const evidence=JSON.parse(fs.readFileSync(stem+".scope.json","utf8"));
  if(evidence.reportHash!==digest || evidence.pngHash!==hash(fs.readFileSync(stem+".png")) ||
     evidence.method!=="screenshot" || evidence.url!==row.url || evidence.device!==row.strategy) return null;
  return ["url","origin"].includes(evidence.scope) ? evidence.scope : null;
}
function parseReport(file,row,day,now=new Date()) {
  if(!file || !sites.has(row.site) || row.url!=="https://"+row.site+"/" ||
     !["mobile","desktop"].includes(row.strategy)) return null;
  try {
    const raw=fs.readFileSync(file),report=JSON.parse(raw),url=new URL(report.url);
    const parts=url.pathname.split("/");
    if(url.origin!=="https://pagespeed.web.dev" || url.username || url.password || url.hash ||
       parts.length!==4 || parts[1]!=="analysis" || parts[2]!=="https-"+row.site.replaceAll(".","-") ||
       !/^[a-z0-9_-]{5,80}$/i.test(parts[3]) || url.searchParams.getAll("form_factor").length!==1 ||
       url.searchParams.get("form_factor")!==row.strategy ||
       selected(report.tabs,["mobile","desktop"])!==row.strategy) return null;
    const checked=Date.parse(report.checkedAt);
    if(typeof report.checkedAt!=="string" || !/(Z|[+-]\d\d:\d\d)$/.test(report.checkedAt) ||
       !Number.isFinite(checked) || checked>+now || beijing.format(checked)!==day) return null;
    const digest=hash(raw),scope=selectedScope(file,report,row,digest);
    if(!scope) return null;
    const text=report.text.split("Diagnose performance issues")[0].replace(/[\u00a0\u202f]/g," ");
    const labDate=text.match(/Report from ([A-Za-z]{3} \d{1,2}, \d{4}),/);
    if(!labDate || new Date(labDate[1]+" 00:00:00 UTC").toISOString().slice(0,10)!==day ||
       !text.includes("Latest 28-day period") || !text.includes("Chrome UX Report") ||
       !text.includes("Various "+row.strategy+" devices") || !text.includes(labels[scope])) return null;
    const assessment=text.match(/Core Web Vitals Assessment:\s*(Passed|Failed)\b/i);
    if(!assessment) return null;
    const lines=text.split(/\r?\n/).map(norm).filter(Boolean);
    const metrics={};
    for (const [key,label] of Object.entries({
      lcp:"Largest Contentful Paint (LCP)", inp:"Interaction to Next Paint (INP)",
      cls:"Cumulative Layout Shift (CLS)", fcp:"First Contentful Paint (FCP)", ttfb:"Time to First Byte (TTFB)"
    })) {
      const i=lines.indexOf(label);
      if(i<0 || i!==lines.lastIndexOf(label)) return null;
      const match=/^(\d+(?:\.\d+)?)\s*(ms|s)?$/.exec(lines[i+1]);
      if(!match || (key==="cls")!==!match[2]) return null;
      const percentile=Number(match[1])*(match[2]==="s"?1000:1);
      if(!Number.isFinite(percentile)) return null;
      metrics[key]={percentile,unit:key==="cls"?"ratio":"ms",category:null};
    }
    const good=metrics.lcp.percentile<=2500 && metrics.inp.percentile<=200 && metrics.cls.percentile<=.1;
    if(good!==(assessment[1].toLowerCase()==="passed")) return null;
    return {source:"CrUX via PageSpeed Insights web report",scope,reportUrl:url.href,
      checkedAt:new Date(checked).toISOString(),reportHash:digest,overallCategory:good?"GOOD":"NEEDS_IMPROVEMENT",metrics};
  } catch { return null; }
}
function attachFields(receipt,folder,now=new Date()) {
  const result=structuredClone(receipt);
  if(!Array.isArray(result.results))return result;
  result.results=result.results.map(row=>{
    if(row.status!=="available")return row;
    const field=parseReport(expectedReportFile(folder,row),row,result.day,now);
    return field ? {...row,field} : row;
  });
  result.summary={...result.summary,
    fieldAvailable:result.results.filter(row=>["url","origin"].includes(row.field?.scope)).length};
  return result;
}
module.exports={attachFields,parseReport};
