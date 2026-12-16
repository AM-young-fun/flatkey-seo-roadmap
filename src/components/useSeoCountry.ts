import type { SeoCountry } from "@/lib/seo";

// Old bookmarks must also open the combined view. Source evidence and target markets stay separate.
export function useSeoCountry(): readonly [SeoCountry] {
  return ["all"];
}
