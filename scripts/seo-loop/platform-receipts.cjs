"use strict";
// Private dashboard projection only. Do not write to the analytics or CMS tables.
const fs = require("node:fs"), path = require("node:path"), crypto = require("node:crypto");
const sha = bytes => crypto.createHash("sha256").update(bytes).digest("hex");
const read = file => {
  if (!fs.lstatSync(file).isFile()) throw Error("invalid_source");
  return JSON.parse(fs.readFileSync(file, "utf8"));
};
function browserEvidence(file) {
  const doc = read(file);
  if (doc.schema !== "browser-gsc-cluster-v1" || doc.source !== "Google Search Console browser UI export" ||
    !Array.isArray(doc.observations) || !Array.isArray(doc.archives) || !doc.archives.length ||
    !/^\d{4}-\d\d-\d\d$/.test(doc.finalizedThrough) || !Number.isFinite(Date.parse(doc.generatedAt))) throw Error("invalid_browser_evidence");
  const byProperty = new Map();
  for (const a of doc.archives) {
    const zip = path.join(path.dirname(file),path.basename(a.archive));
    if (!fs.lstatSync(zip).isFile() || sha(fs.readFileSync(zip)) !== a.archiveSha256 || byProperty.has(a.property)) throw Error("invalid_archive");
    byProperty.set(a.property,a);
  }
  const keys = new Set();
  const observations = doc.observations.map(({kind,date,observedAt,source,complete,property,clicks,impressions,position})=>{
    const a = byProperty.get(property), key = property + "/" + date;
    if (!a || keys.has(key) || kind !== "gsc-site" || source !== "browser-export" ||
        date < a.start || date > a.end || observedAt !== a.observedAt || typeof complete !== "boolean" ||
        complete && (date > doc.finalizedThrough || date > a.finalizedThrough) ||
        ![clicks,impressions].every(n=>Number.isSafeInteger(n) && n>=0) ||
        position!==null && (!Number.isFinite(position) || position<0)) throw Error("invalid_browser_row");
    keys.add(key);
    return {kind,date,observedAt,source,complete,property,clicks,impressions,position};
  });
  return {schema:doc.schema,source:doc.source,generatedAt:doc.generatedAt,finalizedThrough:doc.finalizedThrough,observations};
}
function verifiedChecks(proof) {
  if (proof.source !== "https://flatkey.ai" || !Array.isArray(proof.retired)) throw Error("invalid_production_proof");
  const checks = new Map();
  for (const {path,checkedAt,http,robots,cache} of proof.retired) {
    if (!/^\/(?:[a-z]{2}\/)?(?:blog|tools)\/[a-z0-9_-]+(?:\/[a-z0-9_-]+)*$/i.test(path) ||
        !Number.isFinite(Date.parse(checkedAt)) || !Number.isInteger(http) || http<200 || http>599 ||
        (http === 410 && (!/\bnoindex\b/i.test(robots) || !/\bno-store\b/i.test(cache)))) throw Error("invalid_http_check");
    if (!checks.has(path) || Date.parse(checkedAt)>Date.parse(checks.get(path).checkedAt)) checks.set(path,{path,http,checkedAt});
  }
  return [...checks.values()];
}
function enrich(panels, root, day) {
  const directory=path.resolve(root,"../lifecycle/production");
  if (panels.retirements?.rows && fs.existsSync(directory)) {
    const latest = new Map();
    for (const file of fs.readdirSync(directory).filter(f=>/^\d{4}-\d\d-\d\d[-a-z0-9]*\.json$/.test(f)&&f.slice(0,10)<=day).sort()) {
      for (const check of verifiedChecks(read(path.join(directory,file)))) {
        if (!latest.has(check.path) || Date.parse(check.checkedAt)>Date.parse(latest.get(check.path).checkedAt)) latest.set(check.path,check);
      }
    }
    if (latest.size) panels.retirements.productionChecks=[...latest.values()];
  }
  if (panels.knowledge && panels.knowledge.status!=="absent" && fs.existsSync(root)) {
    const days=fs.readdirSync(root).filter(name=>/^\d{4}-\d\d-\d\d$/.test(name) && name<=day).sort().reverse();
    for (const source of days) {
      const file=path.join(root,source,"browser-gsc/overview/observations.json");
      if (fs.existsSync(file)) { panels.knowledge.browserGsc=browserEvidence(file); break; }
    }
  }
}
module.exports={browserEvidence,verifiedChecks,enrich};
