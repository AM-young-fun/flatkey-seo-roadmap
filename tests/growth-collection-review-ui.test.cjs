require('./register-ui-modules.cjs');
const {test}=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),Module=require("node:module"),ts=require("typescript");
const filename=path.resolve(__dirname,"../src/components/GrowthCollectionReview.tsx"),originalLoad=Module._load;
let slots=[],cursor=0,effects=[];
const react={useState(initial){const index=cursor++;if(!(index in slots))slots[index]=typeof initial==="function"?initial():initial;return[slots[index],value=>{slots[index]=typeof value==="function"?value(slots[index]):value;}];},useEffect(effect){effects.push(effect);},useMemo(fn){return fn();},useCallback(fn){return fn;}};
function FeedbackButton(){};
Module._load=function(name,parent,...rest){if(parent?.filename===filename){if(name==="react")return react;if(name==="next/link")return {__esModule:true,default:"a"};if(name==="@/lib/serp-periods")return {serpPeriod:()=>({key:"2026-11-17"})};if(name==="./FeedbackButton")return {FeedbackButton};if(name.endsWith(".css"))return {__esModule:true,default:{}};}return originalLoad.call(this,name,parent,...rest);};
const m=new Module(filename,module);m.filename=filename;m.paths=module.paths;m._compile(ts.transpileModule(fs.readFileSync(filename,"utf8"),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}}).outputText,filename);Module._load=originalLoad;
const render=()=>{cursor=0;effects=[];return m.exports.GrowthCollectionReview();};
function nodes(node){if(Array.isArray(node))return node.flatMap(nodes);if(!node||typeof node!=="object")return[];return[node,...(Array.isArray(node.props?.children)?node.props.children:[node.props?.children]).flatMap(nodes)];}
const manifest={hash:"a".repeat(64),periodLabel:"本期",preparedAt:"2026-11-23T00:00:00Z",expiresAt:"2026-11-24T00:00:00Z",targets:[],reused:[],held:[],queries:[],maxCostMicros:6000};
const view={state:{id:"2026-11-17",version:7,manifest,approval:null,runId:null},run:null};
const button=(tree,label)=>nodes(tree).find(node=>node.type===FeedbackButton&&[node.props.children].flat(Infinity).join("")===label);

test("reading the fee review only GETs; approval requires explicit confirmation and posts exact frozen version/hash/cap",async t=>{
 slots=[];let calls=[];t.mock.method(globalThis,"fetch",async(url,options={})=>{calls.push({url,options});return new Response(JSON.stringify(view),{status:200,headers:{"content-type":"application/json"}});});
 render();assert.equal(calls.length,0);await effects[0]();await new Promise(resolve=>setImmediate(resolve));assert.equal(calls.length,1);assert.equal(calls[0].options.method,undefined);
 let tree=render(),approve=button(tree,"批准此清单及费用");assert.equal(approve.props.disabled,true);await approve.props.onClick();assert.equal(calls.length,1);
 const checkbox=nodes(tree).find(node=>node.type==="input"&&node.props.type==="checkbox");checkbox.props.onChange({target:{checked:true}});
 tree=render();approve=button(tree,"批准此清单及费用");assert.equal(approve.props.disabled,false);await approve.props.onClick();await new Promise(resolve=>setImmediate(resolve));
 const writes=calls.filter(call=>call.options.method==="POST");assert.equal(writes.length,1);const payload=JSON.parse(writes[0].options.body);assert.equal(payload.action,"approve");assert.equal(payload.manifestHash,manifest.hash);assert.equal(payload.maxCostMicros,6000);assert.equal(payload.expectedVersion,7);assert.equal(payload.periodKey,"2026-11-17");assert.equal(payload.allowSubmit,undefined);
 assert.equal(slots[4],false,"approval confirmation resets after the saved version is read back");
});
test("opening an approved manifest exposes no second approve or direct submit action",()=>{
 slots=["2026-11-17",{...view,state:{...view.state,approval:{actor:"human",maxCostMicros:6000}}},"",false,false,0];const tree=render();assert.equal(button(tree,"批准此清单及费用"),undefined);assert.ok(!nodes(tree).some(node=>node.props?.children==="立即付费采集"));
});

const controls={config:{revision:14,maxRunCostMicros:6000,maxMonthCostMicros:33594000,paidEnabled:false},connection:{configured:true},gate:{environmentEnabled:true},budget:{monthReservedCostMicros:0}};
const lab={id:'period_2026-11-17_US',version:1,manifest:{hash:'b'.repeat(64),maxCostMicros:132000,country:'US',language:'en',site:'flatkey.ai',limit:1000,maxPages:1,pages:[{offset:0}],expiresAt:'2026-11-24T00:00:00Z'},approval:null};
test('reachable controls only read on mount; free balance posts its existing fixed free action without approvals',async t=>{slots=[];const calls=[];t.mock.method(globalThis,'fetch',async(url,options={})=>{calls.push({url,options});return new Response(JSON.stringify(url==='/api/serp-monitor'?(options.method==='POST'?{balanceMicros:25000000,checkedAt:'2026-11-23T00:00:00Z'}:controls):url.includes('/discovery?')?{state:null}:view));});render();await Promise.all(effects.map(effect=>effect()));await new Promise(resolve=>setImmediate(resolve));assert.ok(calls.every(c=>!c.options.method));const tree=render();await button(tree,'免费核实供应商余额').props.onClick();await new Promise(resolve=>setImmediate(resolve));const writes=calls.filter(c=>c.options.method==='POST');assert.equal(writes.length,1);assert.deepEqual(JSON.parse(writes[0].options.body),{action:'sampleBalance'});});
test('cap control requires explicit confirmation and sends only original revision, frozen cap and paid false',async t=>{const updated={...view,state:{...view.state,manifest:{...manifest,maxCostMicros:19038000,configRevision:14}}};slots=['2026-11-17',updated,'',false,false,0,controls,null,{},false,{}];const calls=[];t.mock.method(globalThis,'fetch',async(url,options={})=>{calls.push({url,options});return new Response(JSON.stringify(url==='/api/serp-monitor'?controls:{state:null}));});let tree=render();assert.equal(button(tree,'仅更新单轮上限').props.disabled,true);await button(tree,'仅更新单轮上限').props.onClick();assert.equal(calls.length,0);slots[9]=true;tree=render();await button(tree,'仅更新单轮上限').props.onClick();await new Promise(resolve=>setImmediate(resolve));const writes=calls.filter(c=>c.options.method==='POST');assert.equal(writes.length,1);assert.deepEqual(JSON.parse(writes[0].options.body),{action:'configure',paidEnabled:false,expectedRevision:14,maxRunCostMicros:19038000});});
test('each Labs approval needs its own checkbox and uses its exact independent original hash and cap',async t=>{slots=['2026-11-17',view,'',false,false,0,controls,null,{US:lab},false,{}];const calls=[];t.mock.method(globalThis,'fetch',async(url,options={})=>{calls.push({url,options});return new Response(JSON.stringify(url==='/api/serp-monitor'?controls:{state:lab}));});let tree=render();const label='批准 US Labs 首批费用';assert.equal(button(tree,label).props.disabled,true);await button(tree,label).props.onClick();assert.equal(calls.length,0);slots[10]={US:true};tree=render();await button(tree,label).props.onClick();await new Promise(resolve=>setImmediate(resolve));const writes=calls.filter(c=>c.options.method==='POST');assert.equal(writes.length,1);assert.equal(writes[0].url,'/api/seo/growth/discovery');assert.deepEqual(JSON.parse(writes[0].options.body),{action:'approve',id:lab.id,expectedVersion:1,manifestHash:lab.manifest.hash,maxCostMicros:132000});assert.ok(!writes.some(c=>/claim|resume/.test(c.options.body)));});

test('manual frozen-manifest refresh clears prior confirmation before a changed hash/version can be approved',async t=>{slots=['2026-11-17',view,'',false,true,0];const changed={...view,state:{...view.state,version:8,manifest:{...manifest,hash:'c'.repeat(64)}}};t.mock.method(globalThis,'fetch',async()=>new Response(JSON.stringify(changed)));let tree=render();assert.equal(button(tree,'批准此清单及费用').props.disabled,false);await button(tree,'刷新已保存清单').props.onClick();await new Promise(resolve=>setImmediate(resolve));tree=render();assert.equal(slots[1].state.version,8);assert.equal(slots[1].state.manifest.hash,changed.state.manifest.hash);assert.equal(slots[4],false);assert.equal(button(tree,'批准此清单及费用').props.disabled,true);});

test('retired Labs scopes remain readable without an approval action',()=>{
 const scope=(country,language)=>({...lab,id:'period_2026-11-17_'+country,manifest:{...lab.manifest,country,language}});
 slots=['2026-11-17',view,'',false,false,0,controls,null,{US:lab,ES:scope('ES','es-ES'),JP:scope('JP','ja'),BR:scope('BR','pt-BR')},false,{JP:true,BR:true}];
 const tree=render();
 for(const country of ['JP','BR']){
   assert.equal(button(tree,'批准 '+country+' Labs 首批费用'),undefined);
   assert.ok(nodes(tree).some(n=>n.type==='p' && [n.props.children].flat().includes('period_2026-11-17_'+country)));
 }
 for(const country of ['US','ES']) assert.equal(button(tree,'批准 '+country+' Labs 首批费用').props.disabled,true);
});
