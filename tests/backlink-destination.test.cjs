const test=require("node:test"),assert=require("node:assert/strict");
const {inspectDestination,checkDestination}=require("../scripts/lib/backlink-destination.cjs");
const url="https://flatkey.ai/models/research-example";
const html='<html lang="en-US"><head><link href="'+url+'" rel="canonical"></head><body><h1>Model API</h1></body></html>';
const testPage=(patch={})=>inspectDestination({market:"US",url,finalUrl:url,status:200,type:"text/html; charset=utf-8",html,...patch});
test("HTTP 200 alone is insufficient, even when the response contains a canonical",()=>{
  assert.equal(testPage(),"");
  for(const extra of [
    '<meta id="__next-page-redirect" content="1;url=/blog" http-equiv="refresh">',
    "<meta content='0; URL=/blog' http-equiv='Refresh'>",
    "<script>NEXT_REDIRECT;replace;/blog;307;</script>",
    '<script>NEXT_HTTP_ERROR_FALLBACK;404</script>',
    '<meta content="follow, noindex" name="robots">',
    '<meta name="googlebot" content="none">',
    '<link rel="canonical" href="'+url+'">'
  ])assert.ok(testPage({html:html+extra}));
  for(const patch of [{robots:"googlebot: noindex"},{refresh:"1;url=/blog"},{type:"application/json"},{finalUrl:url+"/"},
    {status:307},{html:html.replace("en-US","es")},{html:html.replace(url,url+"-other")},{html:html.replace("Model API","404 Page not found")},
    {html:html.replace("h1","p")},{html:html.replace('<h1>Model API</h1>','<script>"<h1>dummy</h1>"</script>')}])assert.ok(testPage(patch));
});
test("live preflight never follows redirects or sends credentials, fails closed on network errors",async()=>{
  let requests=0;
  const request=async(input,options)=>{
    requests++;
    assert.equal(input,url);
    assert.equal(options.redirect,"manual");
    assert.equal(options.credentials,"omit");
    assert.deepEqual(Object.keys(options.headers),["accept"]);
    return Object.defineProperty(new Response(html,{headers:{"content-type":"text/html"}}),"url",{value:url});
  };
  for(const raw of ["http://flatkey.ai/page","https://flatkey.ai.evil.test/doc","https://a@flatkey.ai/path",
    "https://flatkey.ai:443/x",url+"?private=1",url+"#hash","https://flatkey.ai/blog","https://flatkey.ai/es/blog/post",
    "https://flatkey.ai/auth","https://flatkey.ai/../post","https://127.0.0.1/"])assert.equal((await checkDestination(raw,"US",request)).ok,false);
  assert.equal(requests,0);
  assert.equal((await checkDestination(url,"US",request)).ok,true);
  assert.equal(requests,1);
  assert.equal((await checkDestination(url,"US",async()=>{throw Error("offline")})).ok,false);
  assert.equal((await checkDestination(url,"US",async()=>new Response(null,{status:301}))).ok,false);
});
test("collector requires an exact binding, current audit and live HTML, never authorizes sending",async()=>{
  const {preflight}=require("../scripts/lib/backlink-destination.cjs");
  const now=Date.parse("2026-12-20T08:00Z");
  const item={market:"US",keyword:"a model api",targetUrl:url};
  const target={market:"US",language:"en",keyword:item.keyword,url,landingIssue:"",auditAt:new Date(now).toISOString()};
  let calls=0;
  const request=async()=>{calls++;return Object.defineProperty(new Response(html,{headers:{"content-type":"text/html"}}),"url",{value:url});};
  const check=(patch={},input=item)=>preflight({period:"2026-12-17",targets:[{...target,...patch}]},input,request,now);
  for(const patch of [{market:"ES"},{keyword:"A model api"},{url:url+"-2"},{auditAt:undefined},{landingIssue:"noindex"},
      {auditAt:new Date(now-86400001).toISOString()},{auditAt:new Date(now+1).toISOString()},{language:"es"},{preparationOnly:true},{retained:{}}])
    assert.equal((await check(patch)).ok,false);
  const keyword="uncensored llm api";
  assert.equal((await check({keyword},{...item,keyword})).reason,"historical_target");
  assert.equal(calls,0);
  const result=await check();
  assert.equal(result.ok,true);assert.equal(result.sendAllowed,false);assert.equal(calls,1);
  const pt="https://flatkey.ai/pt/blog/guia";
  assert.equal(inspectDestination({url:pt,market:"BR",status:200,finalUrl:pt,type:"text/html",
    html:html.replace(url,pt).replace("en-US","pt-BR")}),"");
});

test("JP accepts direct Japanese blog articles but not locale roots, listings or a different language",()=>{
  const {publicTarget}=require("../scripts/lib/backlink-destination.cjs");
  const jp="https://flatkey.ai/ja/blog/gemini-api-pricing";
  const inspect=language=>testPage({market:"JP",url:jp,finalUrl:jp,html:html.replace(url,jp).replace("en-US",language)});
  assert.equal(inspect("ja"),"");assert.equal(inspect("ja-JP"),"");
  for(const language of ["ja-US","pt-BR","en-US",""])assert.equal(inspect(language),"language");
  for(const path of ["/ja","/ja/","/ja/blog/","/ja/models","/ja/api/private","/blog/x","/pt/blog/x","/ja-JP/blog/x"])
    assert.equal(publicTarget("https://flatkey.ai"+path,"JP"),false);
  assert.equal(publicTarget(jp,"BR"),false);
});
