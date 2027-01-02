const test=require('node:test'),assert=require('node:assert/strict'),Module=require('node:module'),path=require('node:path');
require('./register-ui-modules.cjs');
let cookie,transactions=0;
const original=Module._load;
Module._load=function(name,...args){
  if(name==='server-only')return {};
  if(name==='next/headers')return {cookies:async()=>({get:()=>cookie?{value:cookie}:undefined})};
  return original.call(this,name,...args);
};
const mock=(file,exports)=>{const filename=path.resolve(__dirname,'..',file);require.cache[filename]={id:filename,filename,loaded:true,exports};};
mock('src/lib/auth.ts',{AUTH_COOKIE_NAME:'session',isAuthEnabled:()=>true,isValidAuthToken:async value=>value==='fixture-human'});
mock('src/lib/services/import-tokens.ts',{authenticateImportToken:async request=>request.headers.get('authorization')==='Bearer fixture-collector'});
mock('src/lib/prisma.ts',{prisma:{$transaction:async fn=>{transactions++;return fn({fixtureOnly:true});}}});
mock('src/lib/services/content-intake-evidence.ts',{amendContentIntakeEvidence:async(tx,input,actor)=>{
  assert(tx.fixtureOnly);return {status:'preview',site:input.site,originalId:input.originalId,actor,write:false,claimAllowed:false,releaseAllowed:false};}});
const {NextRequest}=require('next/server'),{proxy}=require('../src/proxy.ts'),route=require('../src/app/api/seo/content-intake/evidence/route.ts');
const endpoint='https://seo.test/api/seo/content-intake/evidence';
const body={action:'preview',site:'modelfit.cc',originalId:'original-fixture',expectedTaskVersion:3,expectedIntakeVersion:2,
  evidence:{author:'fixture analyst',language:{query:'fixture query',country:'US',nativeLanguage:'English',
    source:{provider:'ahrefs',url:'https://app.ahrefs.com/keywords-explorer/list/fixture',sha256:'a'.repeat(64),record:1,observedAt:'2026-11-28T00:00:00Z'}},secondary:[]}};
const request=(headers={},suffix='',method='POST')=>new NextRequest(endpoint+suffix,{method,headers,...(method==='POST'?{body:JSON.stringify(body)}:{})});
test('the exact collector POST crosses the real proxy and unchanged handler authorization',async t=>{
  t.mock.method(globalThis,'fetch',()=>assert.fail('This boundary check cannot fetch a provider or publish'));
  const req=request({authorization:'Bearer fixture-collector'});assert.equal((await proxy(req)).headers.get('x-middleware-next'),'1');
  const response=await route.POST(req);assert.equal(response.status,200);const result=await response.json();
  assert.equal(result.actor,'collector');assert(!result.write&&!result.claimAllowed&&!result.releaseAllowed);assert.equal(transactions,1);
});
test('wrong bearer reaches the handler but fails before a transaction; anonymous and origins remain blocked',async()=>{
  const bad=request({authorization:'Bearer wrong'});assert.equal((await proxy(bad)).headers.get('x-middleware-next'),'1');
  assert.equal((await route.POST(bad)).status,401);assert.equal((await proxy(request())).status,401);
  for(const origin of ['https://seo.test','https://foreign.test']){
    const req=request({authorization:'Bearer fixture-collector',origin});assert.equal((await proxy(req)).status,401);assert.equal((await route.POST(req)).status,403);
  }
  assert.equal(transactions,1);
});
test('neighboring paths and unsupported verbs do not inherit the evidence POST delegation',async()=>{
  const headers={authorization:'Bearer fixture-collector'};
  for(const method of ['GET','HEAD','PUT','PATCH','DELETE'])assert.equal((await proxy(request(headers,'',method))).status,401);
  for(const suffix of ['/','/admin','-private','/nested'])assert.equal((await proxy(request(headers,suffix))).status,401);
  assert.equal(transactions,1);
});
test('existing same-origin human sessions retain normal handler access and foreign-origin rejection',async()=>{
  cookie='fixture-human';
  try{
    const good=request({cookie:'session='+cookie,origin:'https://seo.test'});assert.equal((await proxy(good)).headers.get('x-middleware-next'),'1');
    const response=await route.POST(good);assert.equal(response.status,200);assert.equal((await response.json()).actor,'human');
    assert.equal((await route.POST(request({cookie:'session='+cookie,origin:'https://foreign.test'}))).status,403);
  }finally{cookie=undefined;}
  assert.equal(transactions,2);
});
