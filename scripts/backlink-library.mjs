// Local lead triage only. Never import skill code, fetch a URL or produce a submission payload.
import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import process, { argv } from "node:process";
import { URL } from "node:url";
import { parseArgs } from "node:util";

const { positionals, values } = parseArgs({
  args: argv.slice(2), allowPositionals: true,
  options: { "user-library": { type: "string" }, limit: { type: "string", default: "all" } },
});
const [queueFile, priorFile] = positionals;
const limit = values.limit === "all" ? "all" : Number(values.limit);
if (positionals.length !== 2 || (limit !== "all" && (!Number.isInteger(limit) || limit < 1 || limit > 25))) {
  throw new Error("Usage: node scripts/backlink-library.mjs <queue.json> <prior.json> [--user-library DIR] [--limit 1..25|all]");
}

function parse(text, label) {
  try { return JSON.parse(text); }
  catch { throw new Error("Invalid JSON in " + label); }
}

function host(url) {
  return url.hostname.replace(/^www\./, "").replace(/\.$/, "");
}

// Match the platform's host keys, preserving distinct GitHub repositories.
function publisher(value) {
  if (typeof value !== "string" || !value.trim()) throw new Error("Invalid publisher");
  const url = new URL(/^https?:\/\//i.test(value) ? value : "https://" + value);
  const hostname = host(url);
  return hostname === "github.com" ? hostname + url.pathname.split("/").slice(0, 3).join("/").toLowerCase() : hostname;
}

const queue = parse(await readFile(queueFile, "utf8"), "queue");
const prior = parse(await readFile(priorFile, "utf8"), "prior");
if (!Array.isArray(queue?.publishers) || !Array.isArray(prior)) throw new Error("Expected queue.publishers and a prior array");
const platform = new Set(queue.publishers.map(publisher));
const historical = new Set();
for (const row of prior) {
  // The raw directory export mixes products and includes blank checkbox-only rows.
  if (Object.keys(row).every(k => k === "imkmNPk")) continue;
  if (!row.neAxLXE?.name || !row.Xi2MZKv) throw new Error("Unknown directory export format");
  if (row.neAxLXE.name.trim().toLowerCase() === "flatkey") historical.add(publisher(row.Xi2MZKv));
}

const sites = new Map();
const stats = { bundled: 0, user: 0, replaced: 0 };
async function loadLibrary(dir, origin) {
  let loaded = 0;
  for (const file of ["usable_sites.jsonl", "unusable_sites.jsonl"]) {
    let content;
    try { content = await readFile(join(dir, file), "utf8"); }
    catch (error) {
      if (origin === "user" && error.code === "ENOENT") continue;
      throw error;
    }
    loaded++;
    for (const [index, line] of content.split(/\r?\n/).entries()) {
      if (!line.trim()) continue;
      const label = file + ":" + (index + 1);
      const row = parse(line, label);
      if (!row?.site || typeof row.site !== "string" || !row.verdict) throw new Error("Invalid site at " + label);
      const key = publisher(row.site);
      const old = sites.get(key);
      stats[origin]++;
      if (old) stats.replaced++;
      // User corrections override bundled facts. A negative file wins within a layer.
      sites.set(key, { row, origin, blocked: file === "unusable_sites.jsonl", id: old?.id ?? row.ccg_id ?? null });
    }
  }
  if (!loaded) throw new Error("No local library files found");
}
await loadLibrary(join(homedir(), ".codex/skills/seo-ai-link/assets/library"), "bundled");
if (values["user-library"]) await loadLibrary(values["user-library"], "user");

const industries = ["AI产品工具", "计算机、电子与科技", "综合导航站", "综合论坛博客"];
const channels = ["导航与产品发布类", "社区论坛类", "自建类"];
const methods = ["直接提交", "注册账号提交"];
const sources = ["提交实测", "人工复核"];
const restricted = /回链|反链|徽章|互赞|互投|攒积分|点赞|密钥|提交测试|付费|收费|付款|充值|美元|[$¥]|backlink|badge|reciprocal|upvote|paid\s+(?:only|required)|payment|api[ _-]?key|只收(?:智能体|有预设|免费资源| GitHub)|设计师|仅限开源|站群|要求安装|站方会跑检测|发邮件|邮件提交/i;

function entry(row, key) {
  if (typeof row.entry_url !== "string" || !URL.canParse(row.entry_url)) return;
  const url = new URL(row.entry_url);
  // Only simple public-looking HTTPS links. Do not export credentials or arbitrary cross-site forms.
  const hostname = host(url);
  if (url.protocol !== "https:" || url.username || url.password || url.port || url.search || url.hash ||
      !/\.[a-z]{2,}$/.test(hostname) || /\.(local|localhost|internal|invalid)$/.test(hostname) ||
      (hostname !== key && !hostname.endsWith("." + key) && publisher(url.href) !== key)) return;
  return url.href;
}

const excluded = { notFree: 0, unrelated: 0, platform: 0, historical: 0, restricted: 0, unclear: 0 };
const candidates = [];
for (const [key, { row, origin, id, blocked }] of sites) {
  if (blocked || row.verdict !== "免费类") { excluded.notFree++; continue; }
  if (!industries.includes(row.industry)) { excluded.unrelated++; continue; }
  if (platform.has(key)) { excluded.platform++; continue; }
  if (historical.has(key)) { excluded.historical++; continue; }
  if (row.paid_option || row.noindex === true || row.site_type === "要挂回链或徽章" ||
      restricted.test([row.how, row.check, row.reason].join(" "))) {
    excluded.restricted++; continue;
  }
  const url = entry(row, key);
  if (!url || !channels.includes(row.site_type) || !methods.includes(row.group) || row.scope === "页面") {
    excluded.unclear++; continue;
  }
  if (platform.has(publisher(url))) { excluded.platform++; continue; }
  if (historical.has(publisher(url))) { excluded.historical++; continue; }
  const priority = [industries.indexOf(row.industry), channels.indexOf(row.site_type),
    sources.includes(row.source) ? sources.indexOf(row.source) : sources.length, methods.indexOf(row.group)];
  candidates.push({ priority, lead: {
    publisher: key, entryUrl: url, originalId: /^ccg-\d+$/.test(id) ? id : null, origin,
    industry: row.industry, channel: row.site_type, method: row.group, status: "待人工核实",
  } });
}
candidates.sort((a, b) => {
  for (const [i, v] of a.priority.entries()) if (v !== b.priority[i]) return v - b.priority[i];
  return a.lead.publisher.localeCompare(b.lead.publisher, "en");
});
const leads = (limit === "all" ? candidates : candidates.slice(0, limit)).map(item => item.lead);
const groups = industries.map(industry => ({
  industry, eligible: candidates.filter(item => item.lead.industry === industry).length,
  shown: leads.filter(lead => lead.industry === industry).length,
}));
process.stdout.write(JSON.stringify({
  mode: "local-review-only", queueVersion: queue.version, limit,
  note: "仅供人工复核。逐站确认免费条件、真实入口、行业适配、既有收录及回链要求。未核验前不得导入或投稿。",
  stats: { ...stats, unique: sites.size, platformKeys: platform.size, historicalKeys: historical.size,
    excluded, eligible: candidates.length, shown: leads.length },
  groups, leads,
}, null, 2) + "\n");
