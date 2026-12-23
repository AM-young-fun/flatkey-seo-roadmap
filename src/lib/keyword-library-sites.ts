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

export function librarySite(value: string | null): LibrarySite | null {
  if (value === null) return "flatkey.ai";
  return Object.hasOwn(librarySites, value) ? value as LibrarySite : null;
}
