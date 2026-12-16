/* global console, process, fetch, AbortSignal */
// Run from the local collector project. No third-party URL is requested by this client.
import { readFile } from "node:fs/promises";
import { parseEnv } from "node:util";
import { URL } from "node:url";

const endpoint = "https://flatkey-seo-roadmap.vercel.app/api/seo/backlinks/collection";
const [command, file] = process.argv.slice(2);
const readOnly=["queue","scope"].includes(command);
if ((!readOnly && !["propose", "observe"].includes(command)) || (readOnly ? !!file : !file))
  throw new Error("Usage: node scripts/backlink-collection.mjs queue | scope | propose candidates.json | observe checks.json");
const token = process.env.SEO_IMPORT_TOKEN ||
  parseEnv(await readFile(".local/seo-analytics-sync.env", "utf8")).SEO_PREVIEW_UPSTREAM_TOKEN;
if (!token) throw new Error("Missing local collector credential.");

async function request(body) {
  const response = await fetch(endpoint+(command==="scope"?"?view=scope":""), {
    method: body ? "POST" : "GET", redirect: "error", signal: AbortSignal.timeout(30000),
    headers: {Authorization:"Bearer "+token, "Content-Type":"application/json"},
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await response.json();
  if (!response.ok) throw new Error(response.status+" "+(data.message || "Collection request failed."));
  if (command==="scope") {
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
  if (command === "propose") {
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
