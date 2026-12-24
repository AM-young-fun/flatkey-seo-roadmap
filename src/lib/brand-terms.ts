import { brandKeywords } from "./reviewed-brand-keywords";
import { marketKeywordPlan } from "./overview-market-keyword-plan";
import { closeoutCoreKeywords, closeoutCoreKey } from "./seo-quarter-targets";

type Binding = { keyword: string; url: string };
type CoreTerm = Binding & { country: string; language: string };

// Product vocabulary from the sites' titles, navigation and approved category
// pages. These labels alone are not evidence of search demand or core status.
const profiles: Record<string, { brand: readonly string[]; category: string[] }> = {
  "flatkey.ai": {
    brand: brandKeywords,
    category: ["ai infrastructure platform", "ai gateway", "ai api gateway", "video generation api",
      "gpu rental prices", "gateway de ia", "aluguel de gpu", "plataforma de infraestructura de ia"],
  },
  "rackrate.org": { brand: ["RackRate"], category: ["Cloud GPU pricing", "GPU rental prices"] },
  "modelfit.cc": { brand: ["ModelFit"], category: ["LLM VRAM calculator", "Open-model deployment planner"] },
  "rougecue.org": { brand: ["Rouge Cue"], category: ["NSFW prompts", "Prompt library"] },
};

export function brandTerms(site: string, spanish: Binding[] | null) {
  const profile = Object.hasOwn(profiles, site) ? profiles[site] : { brand: [], category: [] };
  if (site !== "flatkey.ai") return { ...profile, core: [], spanishUnavailable: false };

  const core = new Map<string, CoreTerm>();
  function add(country: string, language: string, keyword: string, url: string) {
    const id = closeoutCoreKey(country, language, keyword);
    if (!core.has(id)) core.set(id, { country, language, keyword, url });
  }
  // Match the library's precedence: current market destinations before older quarterly bindings.
  for (const { country, language, keywords } of marketKeywordPlan) {
    for (const word of keywords) {
      if (!word.preview && /^\/(?!\/)/.test(word.destination)) {
        add(country, language, word.keyword, "https://flatkey.ai" + word.destination);
      }
    }
  }
  for (const word of closeoutCoreKeywords) {
    add(word.country, word.language, word.keyword, "https://flatkey.ai" + word.path);
  }
  let spanishUnavailable = spanish === null;
  const category = new Set(profile.category);
  for (const { keyword, url } of spanish ?? []) {
    const page = URL.parse(url);
    if (!keyword.trim() || !page || page.origin !== "https://flatkey.ai" || page.username || page.password ||
        page.hash || !page.pathname.startsWith("/es/")) {
      spanishUnavailable = true;
      continue;
    }
    add("ES", "es-ES", keyword, url);
    if (["/es/gateway", "/es/blog/ai-api-gateway"].includes(page.pathname)) category.add(keyword);
  }
  return { ...profile, category: [...category], core: [...core.values()], spanishUnavailable };
}
