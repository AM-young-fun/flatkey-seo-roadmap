import { DAILY_SEO_PAGE_GROUPS } from "./daily-seo-page-groups";

const modelDetail = DAILY_SEO_PAGE_GROUPS.find(group => group.key === "model_detail")!;
export const TRAFFIC_PAGE_GROUP_ROUTES = {
  modelDetail: { include: modelDetail.pathPattern, exclude: modelDetail.excludePathPattern },
  blogArticle: { include: "^/(?:en/|zh/|es/|fr/|pt/|ru/|ja/|vi/|de/|id/)?blog/[^/]+/?$", exclude: "^/(?:en/|zh/|es/|fr/|pt/|ru/|ja/|vi/|de/|id/)?blog/(?:category|rss[.]xml)/?$" },
} as const;

export type TrafficPageGroup = keyof typeof TRAFFIC_PAGE_GROUP_ROUTES;
const patterns = Object.entries(TRAFFIC_PAGE_GROUP_ROUTES).map(([key, route]) =>
  [key as TrafficPageGroup, new RegExp(route.include), route.exclude && new RegExp(route.exclude)] as const);

export function trafficPageGroup(value: string) {
  if (!URL.canParse(value)) return null;
  const { hostname, pathname, protocol } = new URL(value);
  if (protocol !== "https:" || !["flatkey.ai", "www.flatkey.ai"].includes(hostname)) return null;
  return patterns.find(([, include, exclude]) => include.test(pathname) && !exclude?.test(pathname))?.[0] ?? null;
}
