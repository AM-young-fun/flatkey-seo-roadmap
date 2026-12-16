/* global console, process, fetch, AbortSignal */
// Run from the local collector project. No third-party URL is requested by this client.
import { readFile } from "node:fs/promises";
import { Buffer } from "node:buffer";
import { parseEnv } from "node:util";
import { URL } from "node:url";

const endpoint = "https://flatkey-seo-roadmap.vercel.app/api/seo/backlinks/collection";
const [command, file] = process.argv.slice(2);
const readOnly=["queue","scope","impact"].includes(command);
if ((!readOnly && !["retain","supplement","compare","propose", "observe"].includes(command)) || (readOnly ? !!file : !file))
  throw new Error("Usage: node scripts/backlink-collection.mjs queue | scope | impact | retain audit.json | supplement results.json | compare samples.json | propose candidates.json | observe checks.json");
const token = process.env.SEO_IMPORT_TOKEN ||
  parseEnv(await readFile(".local/seo-analytics-sync.env", "utf8")).SEO_PREVIEW_UPSTREAM_TOKEN;
if (!token) throw new Error("Missing local collector credential.");

async function request(body, scope=command==="scope") {
  const response = await fetch(endpoint+(scope?"?view=scope":command==="impact"?"?view=impact":""), {
    method: body ? "POST" : "GET", redirect: "error", signal: AbortSignal.timeout(30000),
    headers: {Authorization:"Bearer "+token, "Content-Type":"application/json"},
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await response.json();
  if (!response.ok) throw new Error(response.status+" "+(data.message || "Collection request failed."));
  if (command==="impact") {
    if (!Array.isArray(data.live)) throw new Error("Missing live review readback.");
    return data;
  }
  if (scope) {
    if (!Array.isArray(data.targets)) throw new Error("Missing scope readback.");
    return data;
  }
  if (!Array.isArray(data.due) || !Array.isArray(data.publishers) || !Number.isSafeInteger(data.version))
    throw new Error("Missing collection readback.");
  return data;
}

function publisher(url) {
  const parsed = new URL(url);
  const host = parsed.hostname.replace(/^www\./,"").replace(/\.$/,"");
  return host === "github.com" ? host + parsed.pathname.split("/").slice(0,3).join("/").toLowerCase() : host;
}

let state = await request();
if (readOnly) {
  console.log(JSON.stringify(state, null, 2));
} else {
  const input = JSON.parse(await readFile(file,"utf8"));
  const before = state.version;
  const inspected = [];
  if (command === "retain") {
    const active=await request(undefined,true);
    if (!active.period || active.period!==input.period || !Array.isArray(input.rows)) throw new Error("Refresh the original scope and audit first.");
    const targets=new Set(active.targets.map(t=>t.url));
    const checks=input.rows.filter(r=>targets.has(r.url) && Number.isInteger(r.status) && r.observedAt &&
      (r.status!==200 || (typeof r.robotsAllowed==="boolean" && typeof r.noindex==="boolean" &&
        Array.isArray(r.canonical) && r.htmlLang))).map(r=>{
      const lang=active.targets.find(t=>t.url===r.url).language;
      return {url:r.url,status:r.status,checkedAt:new Date(r.observedAt).toISOString(),
        canonical:r.finalUrl===r.url && r.canonical?.length===1 && r.canonical[0]===r.url,
        language:r.htmlLang?.toLowerCase().split("-")[0]===lang,indexable:r.robotsAllowed===true && r.noindex===false};
    });
    for(let start=0;start<Math.max(1,checks.length);start+=100){
      state=await request({version:state.version,change:{action:"retain",period:active.period,checks:checks.slice(start,start+100)}});
    }
    const latest=await request(undefined,true);
    const saved=new Map(latest.targets.map(t=>[t.url,t.auditAt]));
    if(checks.some(c=>!saved.get(c.url) || saved.get(c.url)<c.checkedAt)) throw new Error("Audit readback mismatch.");
    console.log(JSON.stringify({period:latest.period,checked:checks.length,blocked:latest.targets.filter(t=>t.landingIssue).length}));
  } else if (command === "supplement") {
    if (!input.period || !Array.isArray(input.items) || !input.items.length || input.items.length > 25)
      throw new Error("Expected one batch of up to 25 Google search receipts.");
    const change = {action:"supplement", period:input.period, items:input.items};
    if (Buffer.byteLength(JSON.stringify(change)) > 126 * 1024) throw new Error("Split the search receipts into smaller batches.");
    state = await request({version:state.version, change});
    const after = await request(undefined,true);
    for (const item of input.items) {
      const receipt = after.targets.find(t => t.market === item.market && t.keyword === item.keyword && !t.retained)?.serp;
      if (receipt?.source !== "google-free" || receipt.period !== input.period || receipt.checkedAt !== item.checkedAt ||
          receipt.queryUrl !== item.queryUrl || receipt.pages.length !== 10 ||
          receipt.pages.some((p,i) => p.position !== item.pages[i].position || p.url !== item.pages[i].url))
        throw new Error("Google supplement readback mismatch. Refresh the original scope before retrying.");
    }
    console.log(JSON.stringify({before, version:state.version, verified:input.items.length}));
  } else if (command === "compare") {
    if (!input.period || !Array.isArray(input.items) || !input.items.length) throw new Error("Expected exact page samples.");
    const active=await request(undefined,true);
    const pages=new Map(active.targets.flatMap(t=>t.serp?.pages.map(p=>[p.url,p.comparedAt])??[]));
    if (input.period!==active.period || input.items.some(i=>!pages.has(i.url))) throw new Error("Refresh the original SERP first.");
    const items=input.items.filter(i=>!pages.get(i.url) || Date.parse(pages.get(i.url))<Date.parse(i.checkedAt));
    for (let start=0;start<items.length;) {
      const batch=items.slice(start,start+40);
      while(batch.length && Buffer.byteLength(JSON.stringify(batch))>125*1024) batch.pop();
      if(!batch.length) throw new Error("One sample exceeds the limit.");
      state=await request({version:state.version,change:{action:"compare",period:input.period,items:batch}});
      start+=batch.length;
    }
    const after=await request(undefined,true);
    const saved=new Map(after.targets.flatMap(t=>t.serp?.pages.map(p=>[p.url,p.comparedAt])??[]));
    if (items.some(i=>saved.get(i.url)!==i.checkedAt)) throw new Error("Sample readback mismatch.");
    console.log(JSON.stringify({before, version:state.version, compared:items.length}));
  } else if (command === "propose") {
    if (!input.review || !Array.isArray(input.items) || Object.keys(input).some(k=>!["review","items"].includes(k)))
      throw new Error("Expected a review-only import.");
    const known = new Set(state.publishers);
    const items = input.items.filter(item => {
      if (item.channel !== "free" || !item.profile || item.category === "gpu")
        throw new Error("Free proposals with a verified profile only.");
      const key = publisher(item.sourceUrl);
      if (known.has(key)) return false;
      known.add(key);
      inspected.push(key);
      return true;
    });
    if (items.length) state = await request({version:state.version,change:{action:"import",review:true,items}});
  } else {
    if (input.today !== state.today || !Array.isArray(input.checks))
      throw new Error("Expected today's observation file.");
    for (const check of input.checks) {
      if (!state.due.some(item=>item.id===check.id)) continue;
      state = await request({version:state.version, change:{...check,action:"visit"}});
      inspected.push(check.id);
    }
  }
  const saved = await request();
  if (saved.version < state.version || inspected.some(id => command === "propose"
    ? !saved.publishers.includes(id) : saved.due.some(item=>item.id===id))) throw new Error("Check readback before retrying.");
  console.log(JSON.stringify({before, version:saved.version, recorded:inspected, publishers:saved.publishers.length, due:saved.due.length}));
}
