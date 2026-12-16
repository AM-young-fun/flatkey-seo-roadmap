require("./register-ui-modules.cjs");
const assert = require("node:assert/strict");
const { test } = require("node:test");
const Module = require("node:module");
const React = require("react");
const { renderToStaticMarkup: render } = require("react-dom/server");

// The routes are rendered without a session or credentials. Server rendering never runs their effects.
const originalLoad = Module._load;
Module._load = function (name, parent, ...rest) {
  if (name.endsWith("/AppLink")) return { __esModule: true, default: "a" };
  if (name === "@/lib/auth") return { isAuthEnabled: () => true };
  if (name.endsWith(".module.css")) return { __esModule: true, default: new Proxy({}, { get: (_, key) => String(key) }) };
  if (name === "./PageHeader" || name === "@/components/PageHeader") {
    return { PageHeader: ({ active }) => React.createElement("header", { "data-seo-workspace": active }) };
  }
  return originalLoad.call(this, name, parent, ...rest);
};
const credentials = require("../src/app/credentials/page.tsx").default;
const collect = require("../src/app/collect/page.tsx").default;
const login = require("../src/app/login/page.tsx").default;
Module._load = originalLoad;

test("API keys and import credentials share one workspace and navigation", () => {
  const html = render(React.createElement(credentials));
  assert.equal(html.match(/<main\b/g)?.length, 1);
  assert.match(html, /<main[^>]*><header data-seo-workspace="credentials"/);
  const main = html.split("</main>")[0];
  assert.match(main, /id="create-credential-title"/);
  assert.match(main, /id="api-key-heading"/);
  assert.match(main, /href="\/collect"/);
  assert.match(main, /<button[^>]*disabled=""[^>]*>生成凭据/);
  assert.doesNotMatch(main, /id="new-credential-value"/);
});

test("the collection screen keeps the workspace header and separates import actions", () => {
  const html = render(React.createElement(collect));
  assert.match(html, /<main[^>]*><header data-seo-workspace="manage"/);
  assert.equal(html.match(/<h1\b/g)?.length, 1);
  assert.match(html, /href="\/credentials"/);
  assert.match(html, /aria-label="选择采集JSON文件"/);
  assert.match(html, /<button[^>]*disabled=""[^>]*>预览数据/);
  assert.match(html, /导入待审执行记录[\s\S]*正式词页面关联与原页复核[\s\S]*登记 Flatkey 主话题/);
  assert.doesNotMatch(html, /保存采集数据|确认登记并读回|确认保存页面关联/);
});

test("login uses Flatkey branding, native POST and an accessible password error", async () => {
  const html = render(await login({ searchParams: Promise.resolve({ error: "1", next: "/work?tab=tasks" }) }));
  assert.match(html, /src="\/flatkey-mark.svg"/);
  assert.match(html, /<form[^>]*action="\/api\/auth\/login\?next=%2Fwork%3Ftab%3Dtasks"[^>]*method="post"/);
  assert.match(html, /<input[^>]*type="password"[^>]*aria-describedby="login-error"/);
  assert.match(html, /id="login-error"[^>]*role="alert"/);
  assert.match(html, /<button[^>]*type="submit"[^>]*>登录/);
  assert.doesNotMatch(html, /data-seo-workspace|SEO 洞察/);
});
