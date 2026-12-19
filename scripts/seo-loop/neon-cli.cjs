"use strict";
// Offline replay is the default. Real work requires the original, separately
// funded task, one exact brief and an explicit command. No direct model client.
const fs=require("node:fs"), path=require("node:path"), crypto=require("node:crypto");
const {pathToFileURL}=require("node:url");
const {execFileSync}=require("node:child_process");
const MODEL="gemini-4-neon", PROVIDER="flatkey:"+MODEL;
const PURPOSES=new Map(Object.entries({draft:"single-draft",review:"independent-review",revision:"single-revision",
  localization:"single-localization",analysis:"single-analysis",copy:"single-copy"}));
const ROOT=path.resolve(__dirname,"../..");
const sha=bytes=>crypto.createHash("sha256").update(bytes).digest("hex");
const load=file=>JSON.parse(fs.readFileSync(file,"utf8"));
const save=(file,data)=>fs.writeFileSync(file,JSON.stringify(data),{flag:"wx",mode:0o600});
function cliRoot(){
  const bin=fs.realpathSync(execFileSync("which",["flatkey"],{encoding:"utf8"}).trim());
  const dir=path.dirname(path.dirname(bin)), pkg=load(path.join(dir,"package.json"));
  if(pkg.name!=="@flatkey-ai/cli" || path.resolve(dir,pkg.bin.flatkey)!==bin)throw Error("invalid_cli");
  return {dir,version:pkg.version};
}
function classifyResponse(data,http=200) {
  const choice=data?.choices?.[0], usage=data?.usage, text=choice?.message?.content;
  const complete=Number.isSafeInteger(usage?.prompt_tokens) && usage.prompt_tokens>0 &&
    Number.isSafeInteger(usage?.completion_tokens) && usage.completion_tokens>0;
  const status=http!==200 || !data?.id || !complete ? "unknown" :
    data.model!==MODEL ? "wrong-model" : choice?.finish_reason==="length" ? "truncated" :
    choice?.finish_reason!=="stop" || typeof text!=="string" || !text.trim() ? "invalid-receipt" :
    text.trimStart().toUpperCase().startsWith("BLOCKED:") ? "blocked" : "success";
  return {status,http,writer:PROVIDER,actualModel:data?.model,run:data?.id,via:"flatkey-cli",
    outputHash:sha(typeof text==="string"?text:""),usage:usage||null,finish:choice?.finish_reason,
    verified:status==="success",releaseAllowed:false};
}
function requestMatches(plan,prompt,maxTokens){
  if(!plan || Object.keys(plan).some(k=>!["model","messages","max_tokens","stream"].includes(k)) ||
    plan.model!==MODEL || !Array.isArray(plan.messages) || plan.messages.length!==1 || !plan.messages[0] ||
    Object.keys(plan.messages[0]).length!==2 || typeof prompt!=="string" || !prompt.trim() ||
    (Object.hasOwn(plan,"max_tokens") && plan.max_tokens!==maxTokens) || plan.messages[0]?.role!=="user" || plan.messages[0]?.content!==prompt ||
    !Number.isSafeInteger(maxTokens) || maxTokens<=0 || maxTokens>65536 || (plan.stream!=null && plan.stream!==false))
    throw Error("cli_request_mismatch");
  return {...plan,max_tokens:maxTokens,stream:false};
}
async function cliRequest({prompt,maxTokens,offline,send,cli=cliRoot()}) {
  if((!offline&&!send)||(offline&&send))throw Error("one_mode_required");
  const {parseArgv,runCommand}=await import(pathToFileURL(path.join(cli.dir,"src/cli.js")).href);
  const command=parseArgv(["text","generate","--model",MODEL,"--prompt",prompt,"--json"]);
  if(offline)command.options.api_key="offline-replay-placeholder";
  let count=0,body,upstream,http;
  const transport=async(url,init)=>{
    if(++count!==1 || String(url)!=="https://router.flatkey.ai/v1/chat/completions" || init.method!=="POST")
      throw Error("unexpected_cli_transport");
    body=requestMatches(JSON.parse(init.body),prompt,maxTokens);
    if(offline){
      http=offline.http;upstream=offline.response;
      return new Response(JSON.stringify(upstream),{status:http,headers:{"Content-Type":"application/json"}});
    }
    const result=await send(url,{...init,body:JSON.stringify(body),redirect:"error",signal:AbortSignal.timeout(180000)});
    http=result.status;upstream=await result.clone().json();
    return result;
  };
  let result;
  try {
    result=await runCommand(command,{fetch:transport,...(offline?{env:{},configDir:path.join(ROOT,".local","empty-replay")}:{})});
  } catch { if(!upstream||count!==1)throw Error("unresolved_request"); }
  if(!body || !upstream || count!==1)throw Error("missing_receipt");
  const summary=classifyResponse(upstream,http);
  if(summary.verified && result?.text!==upstream.choices[0].message.content)throw Error("output_mismatch");
  return {body,upstream,summary:{...summary,cliVersion:cli.version,offline:!!offline,promptHash:sha(prompt)}};
}
async function replay(prefix) {
  const request=load(prefix+".request.json"), response=load(prefix+".response.json"), status=load(prefix+".status.json");
  const plan=request.req, prompt=plan?.messages?.[0]?.content;
  if(!prompt || request.promptHash!==sha(prompt) || plan.model!==MODEL || response.model!==status.returned ||
     response.id!==status.id || response.choices?.[0]?.finish_reason!==status.finish)throw Error("receipt_mismatch");
  const {summary,body}=await cliRequest({prompt,maxTokens:plan.max_tokens,offline:{http:status.http,response}});
  if(!require("node:util").isDeepStrictEqual(body,plan) || summary.outputHash!==status.hash ||
    !require("node:util").isDeepStrictEqual(summary.usage,status.tokens))throw Error("receipt_mismatch");
  return summary;
}
function fundedPlan(route,order,brief) {
  const grant=order.funding || {}, {maxTokens,inputMicrosPerToken,outputMicrosPerToken}=grant;
  const purpose=PURPOSES.get(order.stage??"draft");
  if(route!==PROVIDER||!purpose||grant.purpose!==purpose||typeof order.taskId!=="string"||!order.taskId.trim()||
      grant.taskId!==order.taskId||grant.verified!==true||typeof grant.approvalId!=="string"||!grant.approvalId.trim()||
      grant.model!==MODEL||grant.sourceHash!==sha(brief)||order.sourceHash!==grant.sourceHash||order.sanitized!==true||
      order.factsReady!==true||!brief.trim()||!grant.priceEvidenceHash?.match(/^[0-9a-f]{64}$/)||
      ![maxTokens,inputMicrosPerToken,outputMicrosPerToken,grant.availableMicros,grant.boundedCostMicros].every(n=>Number.isSafeInteger(n)&&n>0)
      || maxTokens>65536)throw Error("funding_required");
  const upper=(Buffer.byteLength(brief)+512)*inputMicrosPerToken+maxTokens*outputMicrosPerToken;
  if(!Number.isSafeInteger(upper) || upper>grant.boundedCostMicros || grant.boundedCostMicros>grant.availableMicros)throw Error("budget_exceeded");
  return {maxTokens,upper};
}
// Reserve both identities before transport. An existing approval can never
// fund another task or version. Keep uncertain reservations for reconciliation.
function reserve(parent,key,approvalId){
  const folder=path.join(parent,key);
  fs.mkdirSync(parent,{recursive:true,mode:0o700});
  fs.mkdirSync(folder,{mode:0o700});
  save(path.join(parent,"grant-"+sha(approvalId.trim())+".json"),{key});
  return folder;
}
async function dispatch(orderPath,briefPath) {
  const order=load(orderPath),brief=fs.readFileSync(briefPath,"utf8");
  const route=JSON.parse(execFileSync("python3",["-B",path.join(__dirname,"editorial.py"),"route",orderPath],{encoding:"utf8"}));
  if(!require("node:util").isDeepStrictEqual(order,load(orderPath)))throw Error("changed_order");
  const {maxTokens,upper}=fundedPlan(route.writerOrStop,order,brief);
  const key=sha(JSON.stringify([order.taskId,order.stage||"draft",order.sourceHash,MODEL]));
  const cli=cliRoot();
  const folder=reserve(path.join(ROOT,".local","flatkey-handoff"),key,order.funding.approvalId);
  const write=(file,value)=>save(path.join(folder,file),value);
  write("request.json",{taskId:order.taskId,stage:order.stage||"draft",purpose:order.funding.purpose,priceEvidenceHash:order.funding.priceEvidenceHash,sourceHash:order.sourceHash,model:MODEL,maxTokens,upper,at:new Date().toISOString(),
    approvalId:order.funding.approvalId,via:"flatkey-cli",cliVersion:cli.version});
  try {
    const {summary,upstream}=await cliRequest({prompt:brief,maxTokens,cli,send:fetch});
    write("response.json",upstream);
    write("result.json",{...summary,taskId:order.taskId,stage:order.stage||"draft",sourceHash:order.sourceHash,receiptHash:sha(JSON.stringify(upstream)),billingState:"pending"});
    if(summary.verified)fs.writeFileSync(path.join(folder,"draft.md"),upstream.choices[0].message.content,{flag:"wx",mode:0o600});
    return {key,status:summary.status,verified:summary.verified,billingState:"pending",releaseAllowed:false};
  }catch{
    write("unresolved.json",{status:"unknown",at:new Date().toISOString(),releaseAllowed:false});
    return {key,status:"unknown",releaseAllowed:false};
  }
}
module.exports={reserve,classifyResponse,requestMatches,replay,fundedPlan,cliRequest};
if(require.main===module) {
  const [mode,...args]=process.argv.slice(2);
  const job=mode==="--replay"&&args.length===1 ? replay(args[0]) :
    mode==="--authorized"&&args.length===2 ? dispatch(...args) : Promise.reject(Error("scope_required"));
  job.then(result=>{
    console.log(JSON.stringify(result));
    if(result.status!=="success")process.exitCode=1;
  }).catch(()=>{console.error("No verified result. Reconcile the original receipt before any retry.");process.exitCode=1;});
}
