const {test}=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const ts=require("typescript");
require.extensions[".ts"]=(m,f)=>m._compile(ts.transpileModule(fs.readFileSync(f,"utf8"),{
  compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}
}).outputText,f);
const {changeBacklinkBook}=require("../src/lib/backlinks.ts");
const {classifyBacklink,inFocus,isTopTen}=require("../src/lib/backlink-scope.ts");
const url="https://flatkey.ai/es/blog/example";
const keyword="precio de prueba";
const example={keyword,url,basis:"source",sample:"Guía para estimar el coste."};
const add=(items,book={items:[]})=>changeBacklinkBook(book,{action:"addSpanishCore",items});
const targets=add([example]).spanishCore;
const screening={origin:"skill",availability:"free",access:"direct",type:"directory",industry:"ai",
  destination:"deep",language:"both",draftLanguage:"es",exampleUrl:"https://publisher.example/sample",fit:"Test"};
const item={id:"free-example",name:"Sample",keyword:"PRECIO   DE prueba",targetUrl:url+"?utm_source=one",market:"ES",channel:"free",
  category:"token",contact:"form",pitch:"cost per token",draft:"Consulta nuestra guía en "+url+".",
  sourceUrl:"https://publisher.example/",profile:{method:"form",screening,evidenceUrl:"https://publisher.example/help",
    checkedAt:"2025-01-01",requirements:"test",turnaround:"unknown"}};
const check=(overrides={},rules={})=>classifyBacklink({...item,profile:{...item.profile,screening:{...screening,...rules}},...overrides},{targets});

test("private workspace additions cannot smuggle rankings, duplicate words, locales, or actions",()=>{
  assert.equal(targets.length,1);
  assert.equal(targets[0].market,"ES");
  assert.equal(targets[0].position,undefined);
  for (const bad of [{position:3},{stage:"approved"},{url:"https://flatkey.ai/es"},{url:"https://flatkey.ai/pt/test"},
    {url:"https://staging-website.flatkey.ai/es/test"},{url:url+"#test"},{url:url+"?utm_source=one"},{url:url+"/../../en/test"}])
    assert.throws(()=>add([{...example,...bad}]));
  assert.throws(()=>add([example,{...example,keyword:"PRECIO  DE PRUEBA"}]));
  assert.throws(()=>add([example],{items:[],spanishCore:targets}));
  const imported=changeBacklinkBook({items:[],spanishCore:targets},{action:"import",items:[item]});
  assert.deepEqual(imported.spanishCore,targets);
  assert.equal(imported.items.length,1);
});
test("Spanish matching requires the same market, full original word and real deep page",()=>{
  assert.equal(check().eligible,true);
  assert.equal(check({targetUrl:"https://flatkey.ai/"}).label,"品牌曝光");
  for(const bad of [{market:"BR"},{market:"GLOBAL"},{market:"US"},{targetUrl:url+"?model=other"},
    {keyword:keyword+"s"},{targetUrl:url+"-other"},{targetUrl:"https://flatkey.ai/pt/blog/example"},
    {draft:"Consulta https://flatkey.ai/blog/example"},{stage:"closed"},{category:"gpu"},{priceCents:1},{expenses:[{state:"pending"}]}])
    assert.equal(check(bad).eligible,false);
});
test("no unverified, sponsored, reciprocal or untranslated recommendation passes free review",()=>{
  for(const rules of [{origin:"rival"},{availability:"paid"},{availability:"reciprocal"},{availability:"unknown"},
    {industry:"other"},{destination:"home"},{destination:"product"},{language:"en"},{draftLanguage:"en"},{access:"unknown"},
    {type:"unknown"},{rel:"sponsored"},{fit:""},{indexing:"noindex"},{exampleUrl:undefined}])
    assert.equal(check({},rules).eligible,false);
  assert.equal(check({},{rel:"nofollow"}).eligible,true);
});
test("top-ten qualifier is independent from core, requires a receipt and excludes GPU",()=>{
  const ranked={...targets[0],core:false,token:false,position:10,checkedAt:"2026-12-10",period:"2026-12-01",evidenceId:"receipt"};
  assert.equal(inFocus(ranked),true);
  for(const bad of [{position:0},{position:11},{checkedAt:""},{evidenceId:""},{period:undefined}])
    assert.equal(isTopTen({...ranked,...bad}),false);
  assert.equal(inFocus({...ranked,keyword:"precio gpu"}),false);
  assert.equal(inFocus({...targets[0],market:"BR",language:"pt-BR",url:"https://flatkey.ai/pt/blog/example"}),false);
});
