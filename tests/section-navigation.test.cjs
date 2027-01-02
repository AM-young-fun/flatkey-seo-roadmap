const {test}=require("node:test");
const assert=require("node:assert/strict");
require("./register-ui-modules.cjs");
const React=require("react");
const {renderToStaticMarkup}=require("react-dom/server");
const {SectionNav,visibleSection}=require("../src/components/SectionNav.tsx");

test("reading line follows the visible section in either direction and handles short final reports",()=>{
  assert.equal(visibleSection([230,800,1500],160,false),0);
  assert.equal(visibleSection([-630,160,950],160,false),1);
  assert.equal(visibleSection([-600,161,970],160,false),0);
  assert.equal(visibleSection([-1700,-850,400],160,true),2);
  assert.equal(visibleSection([-1700,-850,400],160,false),1);
});
test("server markup exposes one active location before hydration and keeps native anchors",()=>{
  const items=["progress","signals","traffic","sites","rankings"].map(id=>({id,label:id}));
  const h=renderToStaticMarkup(React.createElement(SectionNav,{items,label:"overview",className:"shortcuts"}));
  assert.match(h,/^<nav /);
  assert.equal(h.match(/aria-current="location"/g)?.length,1);
  assert.match(h,/<a (?=[^>]*href="#progress")(?=[^>]*aria-current="location")/);
  for(const {id} of items)assert.ok(h.includes('href="#'+id+'"'));
});
