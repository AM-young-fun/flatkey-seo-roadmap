require("./register-ui-modules.cjs");
const {test} = require("node:test");
const assert = require("node:assert/strict");
const {renderToStaticMarkup} = require("react-dom/server");
const Module = require("node:module");

const original = Module._load;
let library;
try {
  Module._load = function(name, parent, ...args) {
    if (name.endsWith(".module.css")) return {};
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
