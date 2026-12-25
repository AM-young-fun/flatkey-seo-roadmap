// This module also runs directly in Node against the private GA4 landing export.
// Keep it free of framework dependencies, URLs in output and source-side I/O.
type Bucket = { rows: number; sessions: number };
type Landing = Bucket & {
  freshness: string;
  source: string;
  at: string;
  visibleSum: number;
  residual: number;
  items: readonly { path: string; sessions: number }[];
  nonPublic: Bucket;
  unassigned: Bucket;
  unclassified: Bucket;
};

function valid(condition: unknown): asserts condition {
  if (!condition) throw new Error("invalid_module_landing");
}

const locales = new Set(["en", "es", "pt", "ja", "zh", "de", "fr", "ru", "id", "vi"]);
const gpuModels = new Set(["a100", "b200", "b300", "h100", "h200", "l40s", "rtx-pro-6000", "rtx-4090", "rtx-5090"]);
const apiPages = new Set([
  "model", "docs", "gateway", "playground", "compare", "rankings", "glm-5-2", "chinese-ai",
  "chinese-ai-models-api", "claude-api", "deepseek-api", "gpt-api", "gpt-api-alternative",
  "kimi-api", "openai-compatible", "qwen-api",
]);
const generalPages = new Set([
  "about", "apify-alternative", "br", "careers", "careers/business-development-representative", "cli",
  "contact", "higgsfield-alternative", "id-market", "in", "pricing", "privacy", "refund-policy", "sla",
  "status", "terms", "topup", "usecases", "use-case/claude-code", "use-case/codex", "use-case/image-buddy",
  "lp/cto-ai-savings", "lp/image-buddy", "lp/personal-ai", "lp/tools-ads-review", "5-credit-promo",
]);

// Only explicit product tokens in content slugs can change the general bucket.
// A model name, token count, or more than one product signal is ambiguous.
function content(slug: string, general: "blog" | "tool") {
  const gpu = /(?:^|[-_])(?:gpus?|vram|cuda|rocm|nvlink|nvswitch|rtx|a100|b200|b300|gb200|gb300|h100|h200|l40s)(?:$|[-_])/i.test(slug);
  const prompt = /(?:^|[-_])prompts?(?:$|[-_])/i.test(slug);
  const api = /(?:^|[-_])(?:apis?|(?:ai|llm)-gateway)(?:$|[-_])/i.test(slug);
  if (Number(gpu) + Number(prompt) + Number(api) !== 1) return general;
  return gpu ? "gpuContent" : prompt ? "promptContent" : "apiContent";
}

// Landing page minus query string is already a path. Never decode, resolve or
// redirect it. Private and missing rows must arrive as aggregate buckets.
function classify(path: string) {
  valid(typeof path === "string" && path.length <= 220 && path.startsWith("/") && !path.includes("//"));
  valid(!/(?:\d{9,}|[0-9a-f]{20,}|[a-z0-9]{32,}|\b(?:sk|pk|fk-ak)-[\w-]{8,})/i.test(path));
  valid(!/\/(?:console|dashboard|sign-in|sign-up|login|signup|logout|setup|onboarding|auth|oauth|user|users|private|token|account|session|profile|reset|invite|checkout|password|callback|workspace|settings)(?:\/|$)/i.test(path));
  const parts = path.split("/").slice(1);
  if (parts.at(-1) === "") parts.pop();
  valid(parts.every((s,i) => (parts[i-1]==="models" && i===(locales.has(parts[0])?2:1) && /^[a-z0-9_-]+~2F[a-z0-9_-]+(?:\.[a-z0-9_-]+)*$/i.test(s)) || /^[a-z0-9_-]+(?:\.[a-z0-9_-]+)*$/i.test(s)));
  if (locales.has(parts[0])) parts.shift();
  if (!parts.length) return "home";

  const [root, sub, detail] = parts;
  const depth = parts.length;
  if (root === "compute") {
    if (depth === 1 || (depth === 2 && sub === "prices")) return "gpu";
    // Historical /gpus and current /prices must name a known product.
    if (depth === 3 && (sub === "gpus" || sub === "prices") && gpuModels.has(detail)) return "gpu";
  }
  if (root === "prompts" && (depth <= 2 || (depth === 3 && ["image", "video", "model", "use-case"].includes(sub)))) return "prompt";
  if (root === "models" && sub !== "prompts") {
    if (depth === 4 && detail === "prompts") return "prompt";
    if (depth <= 2) return "api";
  }
  if ((root === "collections" && depth <= 2) || (depth === 1 && apiPages.has(root))) return "api";
  if (root === "blog") {
    if (depth === 1 || (depth === 3 && sub === "category")) return "blog";
    if (depth === 2) return content(sub, "blog");
  }
  if (root === "tools" && depth <= 4) return content(parts.slice(1).join("-"), "tool");
  if (generalPages.has(parts.join("/")) || (root === "cli" && ["image", "video"].includes(sub) && depth <= 3) ||
      (root === "lp" && sub === "tools-ads" && detail === "claude" && depth === 4)) return "other";
  return "unclassified";
}

// Event exports have a path, not the host at entry. The caller must isolate
// ambiguous and non-web hosts first. Do not persist any incoming path.
export function publicPathGroup(path: string) {
  try {
    const id = classify(path);
    if (id === "gpuContent" || id === "promptContent" || id === "apiContent") {
      return id === "gpuContent" ? "gpu" : id === "apiContent" ? "api" : "prompt";
    }
    return id;
  } catch {
    return "unclassified";
  }
}

const count = (n: number) => Number.isSafeInteger(n) && n >= 0;

export function aggregateLandings(landing: Landing) {
  valid(landing && Array.isArray(landing.items) && landing.freshness !== "empty" &&
    count(landing.rows) && landing.rows > 0 && count(landing.sessions) &&
    count(landing.visibleSum) && Number.isSafeInteger(landing.residual) &&
    landing.sessions - landing.visibleSum === landing.residual);
  const { nonPublic, unassigned, unclassified, items } = landing;
  let publicRows = landing.rows;
  for (const bucket of [nonPublic, unassigned, unclassified]) {
    valid(bucket && count(bucket.rows) && count(bucket.sessions) && (bucket.rows > 0 || bucket.sessions === 0));
    publicRows -= bucket.rows;
  }
  // The apex and www hosts can contribute to a single public path.
  valid(publicRows >= items.length && publicRows <= items.length * 2);
  const result = {
    home: 0, other: 0, blog: 0, tool: 0, nonPublic: nonPublic.sessions,
    gpu: 0, gpuContent: 0, prompt: 0, promptContent: 0, api: 0, apiContent: 0,
    unassigned: unassigned.sessions, unclassified: unclassified.sessions,
  };
  const seen = new Set<string>();
  for (const item of items) {
    valid(item && Object.keys(item).length === 2 && Object.hasOwn(item, "path") && Object.hasOwn(item, "sessions") &&
      count(item.sessions) && !seen.has(item.path));
    seen.add(item.path);
    result[classify(item.path)] += item.sessions;
  }
  valid(Object.values(result).reduce((a, b) => a + b, 0) === landing.visibleSum);
  return result;
}
