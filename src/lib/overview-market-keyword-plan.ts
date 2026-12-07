type MarketKeyword = {
  keyword: string;
  destination: string;
  volume: number;
  preview?: true;
};

export const marketKeywordPlan: readonly {
  id: string;
  country: string;
  language: string;
  label: string;
  keywords: readonly MarketKeyword[];
}[] = [
  {
    id: "br",
    country: "BR",
    language: "pt-BR",
    label: "巴西葡语",
    keywords: [
      { keyword: "api gemini preço", destination: "/pt/blog/gemini-api-pricing", volume: 100 },
      { keyword: "aluguel de gpu", destination: "/pt/compute", volume: 100 },
      { keyword: "alternativa ao openrouter", destination: "/pt/blog/openrouter-alternatives", volume: 10 },
      { keyword: "seedance 2.5 api", destination: "/pt/models/seedance-2.5", volume: 50 },
      { keyword: "api de ia gratuita", destination: "/pt/blog/free-llm-api", volume: 350 },
      { keyword: "claude api preço", destination: "/pt/blog/claude-api-pricing", volume: 40 },
      { keyword: "deepseek api preço", destination: "/pt/blog/deepseek-api-pricing", volume: 20 },
      { keyword: "gateway de ia", destination: "/pt/blog/what-is-an-llm-gateway", volume: 30 },
      { keyword: "api de busca do google", destination: "https://staging-website.flatkey.ai/pt/tools/google-search-api", volume: 10, preview: true },
      { keyword: "modelos chineses de ia", destination: "/pt/chinese-ai-models-api", volume: 10 },
    ],
  },
  {
    id: "us",
    country: "US",
    language: "en",
    label: "美国英语",
    keywords: [
      { keyword: "seedance 2.5 api", destination: "/models/seedance-2.5", volume: 300 },
      { keyword: "gpu rental prices", destination: "/blog/gpu-rental-prices-guide", volume: 200 },
      { keyword: "gemini base url", destination: "/blog/gemini-api-openai-compatible-router", volume: 10 },
      { keyword: "gemini api pricing", destination: "/blog/gemini-api-pricing", volume: 2500 },
      { keyword: "ai gateway", destination: "/gateway", volume: 3600 },
      { keyword: "h100 rental", destination: "/compute/gpus/h100", volume: 200 },
      { keyword: "deepseek api pricing", destination: "/blog/deepseek-api-pricing", volume: 400 },
      { keyword: "claude api pricing", destination: "/blog/claude-api-pricing", volume: 7300 },
      { keyword: "video generation api", destination: "/blog/ai-video-generator-api", volume: 250 },
      { keyword: "b200 rental", destination: "/compute/gpus/b200", volume: 90 },
    ],
  },
];

export const marketKeywordBreakthroughCount = 3;
