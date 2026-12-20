/* global console, process, fetch, AbortSignal */
// Run from the local collector project. No third-party URL is requested by this client.
import { readFile } from "node:fs/promises";
import { Buffer } from "node:buffer";
import { parseEnv } from "node:util";
import { URL } from "node:url";
import { preflight } from "./lib/backlink-destination.cjs";

const endpoint = "https://flatkey-seo-roadmap.vercel.app/api/seo/backlinks/collection";
const [command, file] = process.argv.slice(2);
const readOnly=["queue","scope","impact"].includes(command);
if ((!readOnly && !["preflight","retain","supplement","compare","propose", "observe"].includes(command)) || (readOnly ? !!file : !file))
  throw new Error("Usage: node scripts/backlink-collection.mjs queue | scope | impact | preflight target.json | retain audit.json | supplement results.json | compare samples.json | propose candidates.json | observe checks.json");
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
  if (!response.ok) {
    const error = new Error(response.status+" "+(data.message || "Collection request failed."));
    error.status = response.status;
    throw error;
  }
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

// The transport limits apply to one request, never to a page's evidence.
function* comparisonChunks(row) {
  const { sources,...page }=row;
  if (!Array.isArray(sources) || new Set(sources.map(s=>s.url)).size!==sources.length)
    throw new Error("Expected unique source URLs for "+row.url);
  const empty=Buffer.byteLength(JSON.stringify({...page,sources:[]}));
  let part=[], bytes=empty;
  for (const source of sources) {
    const size=Buffer.byteLength(JSON.stringify(source));
    if (empty+size>125*1024) throw new Error("One reference exceeds the request limit.");
    if (bytes+size+1>125*1024 && part.length) {
      yield {...page,sources:part};
      part=[]; bytes=empty;
    }
    bytes+=size+(part.length?1:0);
    part.push(source);
  }
  yield {...page,sources:part};
}

let state = await request(undefined,command==="scope"||command==="preflight");
if (command==="preflight") {
  const item=JSON.parse(await readFile(file,"utf8"));
  const check=await preflight(state,item);
  console.log(JSON.stringify(check));
  if(!check.ok)process.exitCode=1;
} else if (readOnly) {
  console.log(JSON.stringify(state, null, 2));
} else {
  const input = JSON.parse(await readFile(file,"utf8"));
  const before = state.version;
  const inspected = [];
  const rejected = [];
  if (command === "retain") {
    const active=await request(undefined,true);
    if (!active.period || active.period!==input.period || !Array.isArray(input.rows)) throw new Error("Refresh the original scope and audit first.");
    const targets=new Set(active.targets.map(t=>t.url));
    const checks=input.rows.filter(r=>targets.has(r.url) && Number.isInteger(r.status) && r.observedAt &&
      (r.status!==200 || (typeof r.robotsAllowed==="boolean" && typeof r.noindex==="boolean" &&
        Array.isArray(r.canonical) && r.htmlLang))).map(r=>{
      const lang=active.targets.find(t=>t.url===r.url).language.split("-")[0];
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
    const active = await request(undefined, true);
    if (!active.period || input.period !== active.period || !Array.isArray(input.items) || !input.items.length)
      throw new Error("Refresh scope and provide the missing keyword receipts.");
    const identify = item => JSON.stringify([item.market, item.keyword.trim().toLowerCase()]);
    const targets = new Map(active.targets.filter(item => !item.retained).map(item => [identify(item), item]));
    const unique = new Map();
    for (const item of input.items) {
      const key = identify(item);
      const target = targets.get(key);
      if (!target) throw new Error("Unknown target: " + item.keyword);
      if (unique.has(key)) throw new Error("Duplicate query: " + item.keyword);
      // Each market and term has a single immutable snapshot per ranking period.
      if (target.serp?.pages?.length === 10) continue;
      unique.set(key, item);
    }
    const pending = [...unique.values()];
    for (let start = 0; start < pending.length;) {
      const items = pending.slice(start, start + 25);
      while (items.length && Buffer.byteLength(JSON.stringify(items)) > 125 * 1024) items.pop();
      if (!items.length) throw new Error("One search receipt exceeds the limit.");
      start += items.length;
      state = await request({ version: state.version, change: { action: "supplement", period: active.period, items } });
    }
    const after = await request(undefined, true);
    for (const item of pending) {
      const saved = after.targets.filter(target => !target.retained && identify(target) === identify(item));
      if (after.period !== active.period || !saved.length || saved.some(({serp}) =>
        serp?.source !== "google-free" || serp.period !== input.period || serp.queryUrl !== item.queryUrl ||
        Date.parse(serp.checkedAt) !== Date.parse(item.checkedAt) ||
        serp.pages.length !== 10 || serp.pages.some((page,index) =>
          page.position !== item.pages[index].position || page.url !== item.pages[index].url))) {
        throw new Error("Free search readback mismatch: " + item.keyword);
      }
    }
    console.log(JSON.stringify({ before, version:state.version, verified:pending.length }));
  } else if (command === "compare") {
    if (!input.period || !Array.isArray(input.items) || !input.items.length) throw new Error("Expected exact page samples.");
    const active=await request(undefined,true);
    const byPage=scope=>new Map(scope.targets.flatMap(t=>t.serp?.pages.map(p=>[p.url,p])??[]));
    const pages=byPage(active);
    if (input.period!==active.period || input.items.some(i=>!pages.has(i.url))) throw new Error("Refresh the original SERP first.");
    const expected=new Map();
    const chunks=[];
    for (const row of input.items) {
      const prior=expected.get(row.url);
      const at=prior?.checkedAt??pages.get(row.url).comparedAt;
      if (at && Date.parse(at)>Date.parse(row.checkedAt)) throw new Error("Older comparison for "+row.url);
      // Equal timestamps can be a retry after any chunk was committed.
      for (const chunk of comparisonChunks(row)) chunks.push(chunk);
      const urls=prior?.urls??new Set();
      for(const s of row.sources) urls.add(s.url);
      expected.set(row.url,{urls,checkedAt:row.checkedAt,exact:row.exact});
    }
    for(let start=0;start<chunks.length;) {
      const batch=[];
      let bytes=2;
      while(start<chunks.length && batch.length<40) {
        const size=Buffer.byteLength(JSON.stringify(chunks[start]))+1;
        if (bytes+size>126*1024) break;
        bytes+=size;
        batch.push(chunks[start++]);
      }
      if(!batch.length) throw new Error("One reference exceeds the request limit.");
      state=await request({version:state.version,change:{action:"compare",period:input.period,items:batch}});
    }
    const after=await request(undefined,true);
    const saved=byPage(after);
    let stored=0, remaining=0;
    for(const [url,row] of expected) {
      const page=saved.get(url);
      if (after.period!==input.period || !Number.isSafeInteger(page?.storedSources) ||
          Date.parse(page.comparedAt)!==Date.parse(row.checkedAt) || page.exactSources!==row.exact ||
          page.storedSources<row.urls.size || page.storedSources>row.exact)
        throw new Error("Comparison readback mismatch: "+url);
      stored+=page.storedSources;
      remaining+=page.exactSources-page.storedSources;
    }
    console.log(JSON.stringify({before,version:state.version,compared:expected.size,stored,remaining}));
  } else if (command === "propose") {
    if (!input.review || !Array.isArray(input.items) || Object.keys(input).some(k=>!["review","items"].includes(k)))
      throw new Error("Expected a review-only import.");
    const scope=await request(undefined,true);
    const known = new Set(state.publishers);
    const items = input.items.filter(item => {
      if (item.channel !== "free" || !item.profile || item.category === "gpu")
        throw new Error("Free proposals with a verified profile only.");
      const key = publisher(item.sourceUrl);
      if (known.has(key)) return false;
      known.add(key);
      return true;
    });
    // A single source per version keeps partial runs resumable by publisher key.
    for (const item of items) {
      const key = publisher(item.sourceUrl);
      const check=await preflight(scope,item);
      if(!check.ok) {
        rejected.push({publisher:key,reason:check.reason});
        continue;
      }
      try {
        state = await request({version:state.version,change:{action:"import",review:true,items:[item]}});
      } catch (error) {
        // A validation rejection is definitive. Never retry an uncertain write or a conflict.
        if (error.status !== 400) throw error;
        rejected.push({publisher:key,reason:error.message});
        continue;
      }
      if (!state.publishers.includes(key)) throw new Error("Missing proposal receipt.");
      inspected.push(key);
    }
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
  console.log(JSON.stringify({before, version:saved.version, recorded:inspected, rejected, publishers:saved.publishers.length, due:saved.due.length}));
  if (rejected.length) process.exitCode = 1;
}
