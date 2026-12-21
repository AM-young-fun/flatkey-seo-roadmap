require("./register-ui-modules.cjs");
const {test}=require("node:test");
const assert=require("node:assert/strict");
const Module=require("node:module");
const {collectionPeriod,firstPageIdentity,pendingFirstPage}=require("../src/components/growth-collection-period.ts");
const key="2026-12-01", now=new Date("2026-12-21T10:00:00Z");

test("allow only the original biweekly collection key through the current Beijing period",()=>{
  const select=value=>collectionPeriod({view:"collection",periodKey:value},now);
  assert.deepEqual(select(undefined),{key:"2026-12-15",historical:false});
  assert.deepEqual(select("2026-12-15"),{key:"2026-12-15",historical:false});
  assert.deepEqual(select(key),{key,historical:true});
  assert.equal(collectionPeriod({view:"collection",supplement:"1"},now).historical,false);
  for(const input of [["2026-12-01"],"2026-12-29","2026-12-02","2026-10-06","2026-12-1","2026-02-29","",null])
    assert.equal(select(input),null);
  for(const params of [{view:"priority"},{view:"collection",supplement:"1"},{view:"collection",supplement:["1","0"]}])
    assert.equal(collectionPeriod({...params,periodKey:key},now),null);
});

function fixture(country="US",language="en") {
  const id="period_"+key+"_"+country;
  return {id,version:7,approval:null,reason:"REVIEW_PENDING",pages:[],nextPage:0,complete:false,
    manifest:{periodKey:key,id,country,language,site:"flatkey.ai",hash:"a".repeat(64),limit:1000,maxPages:1,
      connectionVersion:5,preparedAt:new Date(+now-1000).toISOString(),expiresAt:new Date(+now+86399000).toISOString(),
      maxCostMicros:132000,pages:[{index:0,offset:0,runId:"discovery-"+key+"-flatkey-ai-"+country,maxCostMicros:132000}]}};
}
test("bind first page to version, hash and country, with no stale, started or retired scope",()=>{
  const token=x=>pendingFirstPage(x,key,"US",+now);
  const valid=fixture();
  assert.ok(token(valid));
  assert.ok(pendingFirstPage(fixture("ES","es-ES"),key,"ES",+now));
  assert.equal(pendingFirstPage(fixture("BR","pt-BR"),key,"BR",+now),null);
  assert.equal(pendingFirstPage(valid,key,"US",Date.parse(valid.manifest.expiresAt)),null);
  assert.notEqual(token({...valid,version:8}),token(valid));
  assert.notEqual(token({...valid,manifest:{...valid.manifest,hash:"b".repeat(64)}}),token(valid));
  for(const change of [s=>s.id="other",s=>s.manifest.periodKey="2026-12-15",s=>s.manifest.id="other",
    s=>s.manifest.country="ES",s=>s.manifest.site="modelfit.cc",s=>s.manifest.language="es-ES",
    s=>s.manifest.pages[0].offset=1000,s=>s.manifest.pages[0].index++,s=>s.manifest.pages[0].runId="other",
    s=>s.manifest.pages[0].maxCostMicros++,s=>s.manifest.maxPages++,s=>s.manifest.limit--,s=>s.manifest.maxCostMicros++,
    s=>s.version=0,s=>s.manifest.hash="",s=>s.approval={},s=>s.nextPage++,s=>s.reason="UNKNOWN",s=>s.complete=true,
    s=>s.pages=[{status:"UNKNOWN"}]]) {
    const value=fixture();change(value);assert.equal(token(value),null);
  }
});

const flatten=n=>Array.isArray(n)?n.flatMap(flatten):n?.props?[n,...flatten(n.props.children)]:[];
const drain=()=>new Promise(resolve=>setImmediate(resolve));
function FeedbackButton(){}
function mount(t){
  const state=[],effects=[];
  let i=0;
  const react={
    useState(initial){const k=i++;if(!(k in state))state[k]=initial;return[state[k],x=>{state[k]=x;}];},
    useRef(initial){const k=i++;return state[k]??={current:initial};},
    useEffect(fn){effects.push(fn);},useCallback(fn){return fn;}
  };
  const filename=require.resolve("../src/components/OriginalLabsReview.tsx");
  const original=Module._load;
  delete require.cache[filename];
  const stub=t.mock.method(Module,"_load",function(name,parent,...rest){
    if(parent?.filename===filename){
      if(name==="react")return react;
      if(name==="@/components/SeoLink")return {__esModule:true,default:"a"};
      if(name==="./FeedbackButton")return {FeedbackButton};
      if(name.endsWith(".css"))return {__esModule:true,default:{}};
    }
    return original.call(this,name,parent,...rest);
  });
  const {OriginalLabsReview}=require(filename);
  stub.mock.restore();
  const tree=flatten(OriginalLabsReview({periodKey:key}));
  const regions=tree.filter(n=>n.props.country);
  assert.deepEqual(regions.map(n=>n.props.country),["US","ES"]);
  assert.ok(tree.some(n=>n.type==="p"&&n.props.children.includes(key)));
  const render=()=>{i=0;effects.length=0;return flatten(regions[0].type(regions[0].props));};
  render();effects[0]();
  return ()=>{const nodes=render();return {check:nodes.find(n=>n.type==="input")?.props,
    approve:nodes.find(n=>n.type===FeedbackButton&&Array.isArray(n.props.children))?.props};};
}
for(const mode of ["valid","changed-version","changed-hash","wrong-market","failed-refresh","double-click"]){
  test("historical human approval "+mode,async t=>{
    t.mock.method(Date,"now",()=>+now);
    const calls=[];
    let record=fixture(),fail=false;
    t.mock.method(globalThis,"fetch",async(url,options={})=>{
      calls.push({url,options});
      if(options.method==="POST")record={...record,version:8,approval:{actor:"human",hash:record.manifest.hash,maxCostMicros:132000,approvedAt:now.toISOString()}};
      return new Response(JSON.stringify({state:record}),{status:fail?503:200});
    });
    const view=mount(t);await drain();
    assert.equal(view().approve.disabled,true);
    await view().approve.onClick();assert.equal(calls.length,1);
    view().check.onChange({target:{checked:true}});
    assert.equal(view().approve.disabled,false);
    if(mode==="changed-version")record.version++;
    if(mode==="changed-hash")record.manifest.hash="c".repeat(64);
    if(mode==="wrong-market")record=fixture("ES","es-ES");
    if(mode==="failed-refresh")fail=true;
    const action=view().approve;
    action.onClick();
    if(mode==="double-click")action.onClick();
    await drain();
    const writes=calls.filter(c=>c.options.method==="POST");
    assert.ok(calls.every(c=>c.url===(c.options.method==="POST"?"/api/seo/growth/discovery":
      "/api/seo/growth/discovery?id=period_2026-12-01_US")));
    if(mode==="valid"||mode==="double-click"){
      assert.equal(writes.length,1);
      assert.deepEqual(JSON.parse(writes[0].options.body),{action:"approve",id:fixture().id,
        expectedVersion:7,manifestHash:"a".repeat(64),maxCostMicros:132000});
      assert.equal(view().approve,undefined);
    }else {
      assert.equal(writes.length,0);
      assert.ok(!view().check?.checked);
    }
  });
}

test("a saved approval is readable only on the original page, actor, period, language, hash and cap",()=>{
  const value=fixture();
  value.approval={actor:"human",hash:value.manifest.hash,maxCostMicros:132000,approvedAt:now.toISOString()};
  const read=s=>firstPageIdentity(s,key,"US");
  assert.ok(read(value));
  assert.equal(pendingFirstPage(value,key,"US",+now),null);
  for(const change of [s=>s.approval.actor="collector",s=>s.approval.hash="b".repeat(64),
    s=>s.approval.maxCostMicros++,s=>s.manifest.pages=[null],s=>s.manifest.language="es-ES",
    s=>s.pages=[null],s=>s.pages=[{index:0,status:"SAVED",offset:0,runId:"other"}],
    s=>s.manifest.country="ES",s=>s.approval.approvedAt=s.manifest.expiresAt]){
    const v=structuredClone(value);change(v);assert.equal(read(v),null);
  }
});
