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
