"use strict";
const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const { createHash } = require("node:crypto");
const digest = data => createHash("sha256").update(data).digest("hex");
const check = (ok,message) => { if(!ok) throw Error(message); };
const sha = /^[a-f0-9]{64}$/;
function evidence(root,ref) {
  check(sha.test(ref),"invalid_proof");
  const file = path.join(root,ref+".json");
  const info = fs.lstatSync(file);
  check(info.isFile() && info.nlink===1 && info.size<8000000 && fs.realpathSync(file)===file,"unsafe_proof");
  const bytes = fs.readFileSync(file);
  check(digest(bytes)===ref,"changed_proof");
  return JSON.parse(bytes);
}
function inspect(repo,settings) {
  check(path.isAbsolute(repo) && fs.realpathSync(repo)===repo,"unsafe_repository");
  const git = (...args)=>execFileSync("git",args,{cwd:repo,encoding:"utf8",stdio:["ignore","pipe","ignore"],
    maxBuffer:4000000,timeout:5000,env:{...process.env,GIT_OPTIONAL_LOCKS:"0",GIT_TERMINAL_PROMPT:"0"}}).trim();
  const revision=git("rev-parse","HEAD");
  const origin=git("remote","get-url","origin").replace(/^git@([^:]+):/,"https://$1/").replace(/\.git$/,"");
  check(git("rev-parse","--show-toplevel")===repo && origin.toLowerCase()===settings.repository.toLowerCase() &&
    revision===settings.commit && /^[0-9a-f]{40}$/.test(revision),"repository_mismatch");
  const files=git("ls-tree","-r","--name-only",revision).split("\n");
  const roots=files.filter(f=>/(?:^|\/)package\.json$/.test(f)).map(f=>path.dirname(f));
  const candidates=[...new Set([".",...roots])].filter(dir=>{
    const base=dir==="."?"":dir+"/";
    return files.some(f=>f.startsWith(base) && /^(?:CNAME|public\/CNAME|(?:src\/)?(?:app|pages)\/(?:page|index|layout)\.[jt]sx?|(?:public\/)?index\.html)$/.test(f.slice(base.length)));
  });
  const matches=candidates.filter(dir=>{
    const base=dir==="."?"":dir+"/";
    const names=files.filter(f=>f.startsWith(base) && /^(?:CNAME|public\/CNAME|(?:public\/)?(?:robots\.txt|sitemap\.xml)|(?:src\/)?(?:app|pages)\/(?:page|index|layout|sitemap|robots)\.[jt]sx?|(?:public\/)?index\.html|(?:next|astro|vite)\.config\.[mc]?[jt]s)$/.test(f.slice(base.length)));
    const hostname=new URL(settings.homepage).hostname;
    const match=new RegExp("(?:^|[^a-zA-Z0-9.-])"+hostname.replaceAll(".","\\.")+"(?![a-zA-Z0-9.-])","i");
    return names.some(f=>match.test(git("show",revision+":"+f)));
  });
  check(matches.length===1 || settings.app && matches.includes(settings.app),"ambiguous_application");
  const app=settings.app??matches[0];
  check(matches.includes(app),"unverified_application");
  const prefix=app==="."?"":app+"/";
  const sources=files.filter(f=>f.startsWith(prefix)).map(f=>f.slice(prefix.length));
  const routes=sources.filter(f=>/^(?:src\/)?(?:pages|app)\/(?:[\w[\]-]+\/)*(?:page|index)\.[jt]sx?$/.test(f)).slice(0,40);
  const deployment=sources.find(f=>/^(?:vercel\.json|netlify\.toml|wrangler\.toml|Dockerfile)$/.test(f))??null;
  return {app,commit:revision,routes,deployment,repositoryProof:digest(JSON.stringify([origin,revision,app,routes,deployment]))};
}
// The operator supplies a previously approved digest and a local checkout.
// No repository fetch, package execution, provider request or approval creation.
function prepare(root,repo,approvalHash,now=new Date()) {
  check(path.isAbsolute(root) && fs.realpathSync(root)===root,"unsafe_root");
  const approval=evidence(root,approvalHash);
  const {settings,source,owner,domain,observedAt,expiresAt}=approval;
  check(approval.schema==="seo-portfolio-authorization-v1" && approval.scopes?.includes("observe") &&
    Date.parse(observedAt)<=+now && Date.parse(expiresAt)>+now,"approval_required");
  const profile=evidence(root,settings);
  const ownership=evidence(root,source);
  check(profile.domain===domain && profile.owner===owner && ownership.schema==="seo-site-ownership-v1" &&
    ownership.method==="browser-ui" && ownership.verified===true && ownership.status===200 &&
    ownership.domain===domain && ownership.owner===owner && ownership.canonical===profile.homepage &&
    Date.parse(ownership.checkedAt)<=Date.parse(observedAt) && ownership.redirects?.every(r=>[301,308].includes(r.status) &&
      r.to===profile.homepage && new URL(r.from).hostname.replace(/^www\./,"")===domain),"ownership_required");
  const result=inspect(repo,profile);
  const {resources,assets,destination}=profile;
  const verified={};
  for(const [provider,ref] of Object.entries(resources??{})) {
    const connection=evidence(root,ref);
    check(connection.provider===provider && connection.verified===true && connection.owner===owner &&
      connection.domain===domain && Date.parse(connection.observedAt)<=Date.parse(observedAt),"resource_mismatch");
    verified[provider]=connection.property;
    if(provider==="ga4") {
      check(connection.hosts?.length===1 && connection.hosts[0]===new URL(profile.homepage).hostname &&
        connection.stream && typeof connection.crossDomain==="boolean","ga4_stream_mismatch");
      profile.ga4={stream:connection.stream,account:connection.account,timeZone:connection.timeZone,crossDomain:connection.crossDomain};
    }
  }
  const grant={...profile,...result,observedAt,expiresAt,ownership:source,permissions:approval.scopes,resources:verified};
  if(!verified.ga4) delete grant.ga4;
  if(assets) {
    const pack=evidence(root,assets);
    check(pack.domain===domain && pack.owner===owner && pack.approved===true && pack.homepage===profile.homepage,"asset_mismatch");
    grant.assets={version:pack.version,homepage:pack.homepage,logo:pack.logo,cover:pack.cover,copy:pack.copy,rights:pack.rights};
  }
  if(destination) {
    const cms=evidence(root,destination);
    check(cms.verified===true && cms.owner===owner && cms.domain===domain && cms.provider==="cms","destination_mismatch");
    grant.destination=cms.property;
  }
  return grant;
}
module.exports={prepare,inspect};
