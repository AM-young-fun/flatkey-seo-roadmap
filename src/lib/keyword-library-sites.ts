// This list controls only the read-only library. Business goals, paid capture
// admissions and the six-site monitoring registry have separate scopes.
export const librarySites = {
  "flatkey.ai": "Flatkey",
  "rackrate.org": "RackRate",
  "modelfit.cc": "ModelFit",
  "rougecue.org": "RougeCue",
  "mochichatbot.com": "Mochain",
  "jev-llm.com": "JEV",
} as const;

// Each cold-start site has one canonical homepage.
export const coldSiteInfo = {
  "flatkey.ai": {
    label: "Flatkey",
    targetPages: [{ path: "/", label: "首页", intent: "产品定位与核心入口" }],
    policy: "flatkey-complete", allowFree: true, allowPaid: true, registrationScope: "flatkey-only",
  },
  "rackrate.org": {
    label: "RackRate",
    targetPages: [{ path: "/", label: "首页", intent: "GPU 价格比较与选型入口" }],
    policy: "free-first-value-review", allowFree: true, allowPaid: true, registrationScope: "none",
  },
  "modelfit.cc": {
    label: "ModelFit",
    targetPages: [{ path: "/", label: "首页", intent: "模型显存适配与部署规划" }],
    policy: "free-first-value-review", allowFree: true, allowPaid: true, registrationScope: "none",
  },
  "rougecue.org": {
    label: "RougeCue",
    targetPages: [{ path: "/", label: "首页", intent: "Prompt 库定位与使用入口" }],
    policy: "free-first-value-review", allowFree: true, allowPaid: true, registrationScope: "none",
  },
  "jev-llm.com": {
    label: "JEV",
    targetPages: [{ path: "/", label: "首页", intent: "历史监测" }],
    policy: "free-first-value-review", allowFree: true, allowPaid: false, registrationScope: "none",
  },
  "mochichatbot.com": {
    label: "Mochain",
    targetPages: [{ path: "/", label: "首页", intent: "历史监测" }],
    policy: "free-first-value-review", allowFree: true, allowPaid: false, registrationScope: "none",
  },
} as const;

export type ColdSiteInfo = (typeof coldSiteInfo)[keyof typeof coldSiteInfo];

export type LibrarySite = keyof typeof librarySites;

const productionSites = new Set<LibrarySite>(["flatkey.ai","rackrate.org","modelfit.cc","rougecue.org"]);

export function libraryDirectory(collection:string|null) {
  const monitoring=collection==="global" || collection==="observed";
  return (Object.keys(librarySites) as LibrarySite[]).filter(site=>monitoring || productionSites.has(site));
}

// Normalize old bookmarks and direct API reads in the same way. Exact
// competitor research stays read-only and must retain its original query.
export function restrictLibraryScope(params:URLSearchParams,site:LibrarySite) {
  if(productionSites.has(site))return;
  const collection=params.get("collection");
  const research=params.get("mode")==="research" && params.get("exact")==="1" &&
    !!params.get("q") && !params.has("collection");
  if(!research)params.set("collection",collection==="observed"?"observed":"global");
  for(const key of ["stage","channel","planWeek"])params.delete(key);
}

export function librarySite(value: string | null): LibrarySite | null {
  if (value === null) return "flatkey.ai";
  return Object.hasOwn(librarySites, value) ? value as LibrarySite : null;
}

// Only the unfiltered Flatkey list can render before the backlink ledger.
// A week-specific first page gets a distinct cache key on both sides.
export function libraryFirstPage(params:URLSearchParams) {
  const week=params.get("planWeek");
  return params.get("mode")==="active" && params.get("scope")==="all" && params.get("stage")==="all" &&
    [...params.keys()].every(k=>["mode","scope","stage","planWeek","profile"].includes(k) && params.getAll(k).length===1) &&
    (week===null || /^\d{4}-\d\d-\d\d$/.test(week) && new Date(week).getUTCDay()===5 && new Date(week).toISOString().slice(0,10)===week);
}
