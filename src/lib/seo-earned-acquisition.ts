import { z } from "zod";
import { FLATKEY_BUSINESS_HOSTS } from "./ga4-host-scope";
import { CLUSTER_SITES } from "./seo-cluster-sites";

export const seoAcquisitionSites = [
  { domain: "flatkey.ai", name: "Flatkey", ga4: "541304395", ga4TimeZone: "America/Los_Angeles", hosts: FLATKEY_BUSINESS_HOSTS },
  ...CLUSTER_SITES.map(site => ({ ...site, hosts: [site.domain, "www." + site.domain] })),
] as const;

export const seoAcquisitionKind = (domain: string) => "ga4-seo-acquisition-v1-" + domain;
export const seoAcquisitionDaySchema = z.object({
  date: z.iso.date(),
  observedAt: z.iso.datetime(),
  organic: z.number().int().nonnegative(),
  external: z.number().int().nonnegative(),
  owned: z.number().int().nonnegative(),
  organicRegistration: z.object({
    observedAt: z.iso.datetime(),
    visitors: z.number().int().nonnegative(),
    registered: z.number().int().nonnegative(),
  }).strict().refine(row => row.registered <= row.visitors).optional(),
}).strict();

export type SeoAcquisitionDay = z.infer<typeof seoAcquisitionDaySchema>;

// Keep source matching in GA4 so the report need not group by high-cardinality campaign names.
const exact = (fieldName: string, value: string) => ({
  filter: { fieldName, stringFilter: { matchType: "EXACT", value, caseSensitive: false } },
});
const regex = (fieldName: string, value: string) => ({
  filter: { fieldName, stringFilter: { matchType: "PARTIAL_REGEXP", value, caseSensitive: false } },
});
const sourceHost = (hosts: string) => String.raw`^(https?://)?([a-z0-9_-]+\.)*(${hosts})([/:?#]|$)`;
const ownedDomains = seoAcquisitionSites.map(site => site.domain.replaceAll(".", "\\.")).join("|");
const source = "sessionSource";
const channel = "sessionDefaultChannelGroup";
const ads = String.raw`(^|[^a-z0-9])(paid|ads?|advertising|sponsored|sponsorship|cpc|ppc|cpm|cpa|cpv|display|banner|retargeting|pmax)([^a-z0-9]|$)`;
const socialHost = String.raw`x\.com|twitter\.com|t\.co|facebook\.com|fb\.com|fb\.me|instagram\.com|threads\.(net|com)|linkedin\.com|lnkd\.in|reddit\.com|redd\.it|tiktok\.com|youtube\.com|youtu\.be|pinterest\.com|pin\.it|discord\.(com|gg)|t\.me|telegram\.org|bsky\.app|weibo\.com|weixin\.qq\.com|xiaohongshu\.com|xhslink\.com|zhihu\.com|bilibili\.com`;

export function seoAcquisitionFilters(domain: string) {
  const exclusions = { notExpression: { orGroup: { expressions: [
    regex(source, sourceHost(socialHost)),
    regex(source, String.raw`^(x|twitter|facebook|instagram|threads|linkedin|reddit|tiktok|youtube|pinterest|discord|telegram|bluesky|weibo|wechat|xiaohongshu|zhihu|bilibili)$`),
    regex("sessionMedium", ads),
    regex("sessionMedium", String.raw`(^|[^a-z0-9])(social|social-network|affiliate)([^a-z0-9]|$)`),
    regex("sessionCampaignName", ads),
    regex("sessionSourcePlatform", String.raw`^(google ads|search ads 360|display & video 360|campaign manager 360|sa360|dv360|cm360)$`),
  ] } } };
  const organic = { andGroup: { expressions: [exact(channel, "Organic Search"), exclusions] } };
  const referral = { andGroup: { expressions: [
    exact(channel, "Referral"),
    regex(source, String.raw`^(https?://)?([a-z0-9-]+\.)+[a-z]{2,}([/:?#]|$)`),
    { notExpression: regex(source, sourceHost(domain.replaceAll(".", "\\."))) },
    exclusions,
  ] } };
  const owned = regex(source, sourceHost(ownedDomains));
  return {
    organic,
    external: { andGroup: { expressions: [referral, { notExpression: owned }] } },
    owned: { andGroup: { expressions: [referral, owned] } },
  };
}
