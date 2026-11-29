import { z } from "zod";
import { growthWebsitePageUrl } from "./growth-live-page";
import { keywordLanguageIssue } from "./keyword-market-policy";
import { GROWTH_MARKET_LANGUAGES, GROWTH_RESEARCH_COUNTRIES } from "./seo-growth-markets";

const timestamp = z.iso.datetime({ offset: true });
const sha256 = z.string().regex(/^[a-f0-9]{64}$/u);
const referenceUrl = z.url({ protocol: /^https?$/u }).max(2000).refine(value => {
  const url = new URL(value);
  return !url.username && !url.password;
}, "证据须使用公开 HTTP 或 HTTPS 地址");
const evidence = z.object({
  label: z.string().trim().min(1).max(300),
  url: referenceUrl.optional(),
  artifact: z.string().trim().min(1).max(1000).optional(),
  observedAt: timestamp.optional(),
}).strict().refine(row => row.url || row.artifact, "证据须有网址或原文件");

function blogLocale(language: string) {
  if (language === "en") return "";
  return `/${language.split("-")[0]}`;
}

const target = z.object({
  siteDomain: z.literal("flatkey.ai"),
  keyword: z.string().trim().min(1).max(160),
  topicId: z.string().regex(/^[a-zA-Z0-9_.:-]{1,160}$/u),
  country: z.enum(GROWTH_RESEARCH_COUNTRIES),
  language: z.enum(["en", "ja", "pt-BR", "zh-CN", "es-ES", "fr", "de", "vi", "id"]),
  pageUrl: referenceUrl,
  pageVerifiedAt: timestamp,
  firstPublishedAt: timestamp,
  cmsId: z.string().regex(/^[a-zA-Z0-9_.:-]{1,200}$/u),
  contentSha256: sha256,
  evidence: z.array(evidence).min(1).max(16),
  serpResults: z.array(referenceUrl).length(10),
  openedResults: z.array(referenceUrl).min(5).max(10),
}).strict().superRefine((row, ctx) => {
  const invalid = (path: string, message: string) => ctx.addIssue({ code: "custom", path: [path], message });
  if (GROWTH_MARKET_LANGUAGES[row.country] !== row.language) invalid("language", "该语种与已核目标市场不一致");
  const languageProblem = keywordLanguageIssue(row.keyword, { primaryCountry: row.country, language: row.language,
    reviewedAt: row.pageVerifiedAt, secondaryMarkets: [], evidence: "确切原词和市场人工复核" });
  if (languageProblem) invalid("keyword", languageProblem);
  const normalized = growthWebsitePageUrl(row.pageUrl, row.siteDomain);
  if (normalized !== row.pageUrl) invalid("pageUrl", "请填写 Flatkey 正式规范地址");
  if (normalized) {
    const url = new URL(normalized);
    const prefix = `${blogLocale(row.language)}/blog/`;
    const slug = url.pathname.slice(prefix.length);
    if (!url.pathname.startsWith(prefix) || !slug || slug.includes("/") || url.search || url.hash) {
      invalid("pageUrl", "请填写该市场语种下的已发博客原页地址");
    }
  }
  if (Date.parse(row.firstPublishedAt) > Date.parse(row.pageVerifiedAt)) invalid("firstPublishedAt", "首次发布时间须早于页面核验");
  if (Date.parse(row.pageVerifiedAt) > Date.now() || row.evidence.some(item => item.observedAt && Date.parse(item.observedAt) > Date.now())) {
    invalid("pageVerifiedAt", "核验和来源观测不能来自未来");
  }
  if (!row.evidence.some(item => item.url === row.pageUrl)) invalid("evidence", "缺少对该确切规范页的页面核验记录");
  const opened = new Set(row.openedResults);
  if (new Set(row.serpResults).size !== 10 || opened.size !== row.openedResults.length ||
    row.serpResults.slice(0, 5).some(url => !opened.has(url)) || row.openedResults.some(url => !row.serpResults.includes(url))) {
    invalid("openedResults", "须提供当地十条不同自然结果及实际打开的前五页");
  }
});

export const publishedTargetRegistrationSchema = z.object({
  kind: z.literal("published-target-registration"),
  action: z.enum(["preview", "apply"]),
  requestId: z.string().regex(/^[a-zA-Z0-9_.:-]{8,160}$/u),
  expectedStateHash: sha256.optional(),
  rows: z.array(target).min(1).max(12),
}).strict().superRefine((command, ctx) => {
  if (command.action === "apply" && !command.expectedStateHash) {
    ctx.addIssue({ code: "custom", path: ["expectedStateHash"], message: "请先预览并核对当前生产状态" });
  }
  const words = new Set(command.rows.map(row => row.keyword.normalize("NFKC").toLowerCase().replace(/\s+/gu, " ")));
  if (words.size !== command.rows.length || new Set(command.rows.map(row => row.pageUrl)).size !== command.rows.length) {
    ctx.addIssue({ code: "custom", path: ["rows"], message: "同批原词和规范页不得重复" });
  }
});

export type PublishedTargetRegistrationCommand = z.infer<typeof publishedTargetRegistrationSchema>;
