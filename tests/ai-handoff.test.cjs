const test=require("node:test"),assert=require("node:assert/strict");
const {createHash}=require("node:crypto");
const {classifyResponse,requestMatches,fundedPlan}=require("../scripts/seo-loop/neon-cli.cjs");
const model="gemini-4-neon",provider="flatkey:"+model;
const response={model,id:"test",usage:{prompt_tokens:5,completion_tokens:2},choices:[{finish_reason:"stop",message:{content:"draft"}}]};
test("Neon CLI requires a real stop, usage and exact model, with no release capability",()=>{
 const good=classifyResponse(response);assert(good.verified);assert(!good.releaseAllowed);assert.equal(good.via,"flatkey-cli");
 assert.equal(classifyResponse({...response,model:"different"}).status,"wrong-model");
 assert.equal(classifyResponse({...response,usage:null}).status,"unknown");
 assert.equal(classifyResponse({...response,id:null}).status,"unknown");
 assert.equal(classifyResponse({...response,choices:[{finish_reason:"length"}]}).status,"truncated");
 assert.equal(classifyResponse({...response,choices:[{finish_reason:"stop",message:{content:" "}}]}).status,"invalid-receipt");
 assert.equal(classifyResponse({...response,choices:[{finish_reason:"stop",message:{content:"BLOCKED: source"}}]}).status,"blocked");
 assert.equal(classifyResponse({...response,choices:[]}).status,"invalid-receipt");
 assert.equal(classifyResponse(response,503).status,"unknown");
});
test("an unrelated model, private prompt mutation or altered cap cannot be sent via the CLI",()=>{
 const plan={model,messages:[{role:"user",content:"hello"}]};
 assert.equal(requestMatches(plan,"hello",128).max_tokens,128);
 for(const m of [{...plan,n:2},{...plan,max_tokens:129},{...plan,tools:[]},{...plan,model:"other"},{...plan,stream:true},{...plan,messages:[...plan.messages,...plan.messages]}])
  assert.throws(()=>requestMatches(m,"hello",128));
 assert.throws(()=>requestMatches(plan,"draft",128));
 for(const n of [0,-1,1.5,65537])assert.throws(()=>requestMatches(plan,"hello",n));
});
test("a real charge needs a routed exact task, purpose, verified cap, price evidence and approved available funds",()=>{
 const brief="public",sourceHash=createHash("sha256").update(brief).digest("hex");
 const base={sanitized:true,factsReady:true,taskId:"p",sourceHash};
 const funding={purpose:"single-draft",taskId:"p",sourceHash,model,verified:true,approvalId:"test",boundedCostMicros:24000,availableMicros:30000,
  priceEvidenceHash:"a".repeat(64),inputMicrosPerToken:4,outputMicrosPerToken:18,maxTokens:500};
 assert.throws(()=>fundedPlan(provider,base,brief));
 const order={...base,funding};
 assert.throws(()=>fundedPlan("funding-required",order,brief));assert.throws(()=>fundedPlan(provider,order,"other"));
 assert.equal(fundedPlan(provider,order,brief).upper,11072);
 for(const change of [{purpose:"trial"},{purpose:"single-analysis"},{approvalId:" "},{maxTokens:5000},{model:"different"},{approvalId:null},{taskId:"q"},{verified:false},{availableMicros:100},
   {inputMicrosPerToken:0},{priceEvidenceHash:null},{outputMicrosPerToken:0},{boundedCostMicros:1000}])
    assert.throws(()=>fundedPlan(provider,{...order,funding:{...funding,...change}},brief));
});

test("a one-off approval and a task version can each only be reserved once, even after an unknown outcome",t=>{
 const fs=require("node:fs"),path=require("node:path"),os=require("node:os");
 const {reserve}=require("../scripts/seo-loop/neon-cli.cjs");
 const parent=fs.mkdtempSync(path.join(os.tmpdir(),"neon-reserve-"));
 t.after(()=>fs.rmSync(parent,{recursive:true,force:true}));
 const key="a".repeat(64), other="b".repeat(64);
 assert.equal(reserve(parent,key,"approved-once"),path.join(parent,key));
 assert.throws(()=>reserve(parent,key,"other"),{code:"EEXIST"});
 assert.throws(()=>reserve(parent,other,"approved-once "),{code:"EEXIST"});
 assert.throws(()=>reserve(parent,other,"new-after-unknown"),{code:"EEXIST"});
 assert.equal(fs.readdirSync(parent).filter(file=>file.startsWith("grant-")).length,1);
});
