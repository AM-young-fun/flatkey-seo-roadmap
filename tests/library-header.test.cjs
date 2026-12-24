require("./register-ui-modules.cjs");
const {test} = require("node:test");
const assert = require("node:assert/strict");
const {renderToStaticMarkup} = require("react-dom/server");
const Module = require("node:module");

const original = Module._load;
let library, liveSearch, libraryRequest, libraryResult;
try {
  Module._load = function(name, parent, ...args) {
    if (name.endsWith(".module.css")) return {};
    if(parent?.filename.endsWith("/KeywordLibrary.tsx")){
      if(name==="next/navigation")return {useSearchParams:()=>liveSearch};
      if(name==="./useSeoAnalytics")return {useSeoRead:url=>{
        if(!url)return {data:null};
        libraryRequest=new URL(url,"https://test.invalid").searchParams;
        return {data:libraryResult?.(libraryRequest)};
      }};
    }
    if (name === "next/navigation" && parent?.filename.endsWith("/WorkDirectory.tsx")) {
      return {useSearchParams: () => new URLSearchParams("view=plan")};
    }
    return original.call(this, name, parent, ...args);
  };
  library = require("../src/app/library/page.tsx").default;
} finally { Module._load = original; }

async function render(params) {
  const html = renderToStaticMarkup(await library({searchParams: Promise.resolve(params)}));
  assert.doesNotMatch(html, /<nav[^>]*aria-label="总词库"/);
  assert.equal(html.match(/href="\/knowledge(?:\?[^"]*)?"/g)?.length, 1);
  assert.doesNotMatch(html,/接入凭证|href="\/(credentials|competitors|daily-seo-work-items)"/);
  return html;
}

test("the keyword library keeps the collection picker without a second navigation row", async () => {
  const html = await render({});
  assert.match(html, /role="combobox" aria-label="词库目录"/);
  assert.doesNotMatch(html, /周排期|view=plan/);
});

test("the dedicated schedule returns to the selected week and past never loops", async () => {
  const planWeek = "2026-12-18";
  const html = await render({view:"plan", planWeek});
  assert.match(html, /<h1>周排期<\/h1>/);
  assert.match(html, /<a[^>]*href="\/library\?planWeek=2026-12-18"[^>]*>返回总词库/);
  assert.match(await render({planWeek:"past"}), /<a[^>]*href="\/library"[^>]*>返回总词库/);
});

test("browser back restores the live library filters and record even with stale server props", async t=>{
  const {buildLibrary}=require("../src/lib/keyword-library.ts");
  const {libraryPage}=require("../src/lib/keyword-library-view.ts");
  const keyword="api de busca do google", week="2026-12-04", id="seo-20261210-flatkey-br-api-de-busca-do-google-dados-serp";
  const data=buildLibrary([],{targets:[],asOf:null},{tasks:[{id,siteDomain:"flatkey.ai",country:"BR",language:"pt-BR",keyword,
    pageUrl:"https://flatkey.ai/pt/tools/google-search-api",source:"human",kind:"landing",status:"review_pending",dueAt:week+"T11:45:00+08:00"}]});
  const entry=data.terms[0].id;
  t.after(()=>{liveSearch=undefined;libraryResult=undefined;});
  liveSearch=new URLSearchParams({planWeek:"2026-12-18",collection:"overdue",stage:"all",q:keyword,entry});
  libraryResult=p=>libraryPage(data,p,new Date("2026-12-23T03:00:00Z"));
  const html=await render({planWeek:"2026-12-25",q:"stale"});
  for(const [key,value] of liveSearch)if(key!=="entry")assert.equal(libraryRequest.get(key),value);
  assert.equal(libraryRequest.has("entry"),false);
  assert.equal(libraryRequest.get("details"),"page");
  const request=libraryRequest.toString();
  liveSearch.delete("entry");
  assert.doesNotMatch(await render({}),/<dialog/);
  assert.equal(libraryRequest.toString(),request);
  assert.match(html,/<dialog[^>]*>.*api de busca do google/s);
  assert.ok(html.includes('href="/work/'+id+'?planWeek='+week+'"'));
  assert.doesNotMatch(html,/stale/);
});
