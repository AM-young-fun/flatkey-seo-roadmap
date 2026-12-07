type MarketKeyword = {
  keyword: string;
  destination: string;
  volume: number;
  action: string;
  preview?: true;
};

export const marketKeywordPlan: readonly {
  id: string;
  label: string;
  keywords: readonly MarketKeyword[];
}[] = [
  {
    id: "br",
    label: "巴西葡语",
    keywords: [
      { keyword: "api gemini preço", destination: "/pt/blog/gemini-api-pricing", volume: 100, action: "更新官方价和雷亚尔成本算例，复用原定价刷新任务。先守住已有前十曝光。" },
      { keyword: "aluguel de gpu", destination: "/pt/compute", volume: 100, action: "从葡语价格指南导向 Compute，核型号、实际部署地区、可用配置与询价动作。" },
      { keyword: "alternativa ao openrouter", destination: "/pt/blog/openrouter-alternatives", volume: 10, action: "补模型覆盖、计费和可复现的 SDK 迁移步骤，保住已有点击。" },
      { keyword: "seedance 2.5 api", destination: "/pt/models/seedance-2.5", volume: 50, action: "补葡语首次调用、输入方式、分辨率和计费说明。" },
      { keyword: "api de ia gratuita", destination: "/pt/blog/free-llm-api", volume: 350, action: "按供应商列可用免费额度、卡和账户要求、速率限制、超额后的计费。" },
      { keyword: "claude api preço", destination: "/pt/blog/claude-api-pricing", volume: 40, action: "更新各模型输入、输出和缓存费率，给出雷亚尔费用算例。" },
      { keyword: "deepseek api preço", destination: "/pt/blog/deepseek-api-pricing", volume: 20, action: "核主要模型的输入、输出、缓存及其他收费条件，补一页内可复算的成本表。" },
      { keyword: "gateway de ia", destination: "/pt/blog/what-is-an-llm-gateway", volume: 30, action: "用葡语解释网关、路由、接入和兼容性，并链到文档和模型目录。" },
      { keyword: "api de busca do google", destination: "https://staging-website.flatkey.ai/pt/tools/google-search-api", volume: 10, action: "沿原任务验收输入参数、SERP 返回字段和首个请求示例。", preview: true },
      { keyword: "modelos chineses de ia", destination: "/pt/chinese-ai-models-api", volume: 10, action: "按任务比较 DeepSeek、Qwen、GLM、Kimi，标记已支持版本和调用入口。" },
    ],
  },
  {
    id: "us",
    label: "美国英语",
    keywords: [
      { keyword: "seedance 2.5 api", destination: "/models/seedance-2.5", volume: 300, action: "做出可对比的分辨率、计费和首次调用样例，首批外链优先推此页。" },
      { keyword: "gpu rental prices", destination: "/blog/gpu-rental-prices-guide", volume: 200, action: "沿原任务补按小时价格、附加成本和可复算案例，导向 GPU 租赁页。" },
      { keyword: "gemini base url", destination: "/blog/gemini-api-openai-compatible-router", volume: 10, action: "核 Google 直连和 Flatkey 兼容接入的 URL、鉴权、模型 ID，保住已有前五。" },
      { keyword: "gemini api pricing", destination: "/blog/gemini-api-pricing", volume: 2500, action: "更新官方费率、免费额度、缓存和成本例子，与接入指南互链。" },
      { keyword: "ai gateway", destination: "/gateway", volume: 3600, action: "用已有产品页讲清模型覆盖、兼容接口、计费和路由条件，引到实际文档。" },
      { keyword: "h100 rental", destination: "/compute/gpus/h100", volume: 200, action: "讲清 SXM 型号、实例规格、部署地区和按需询价。" },
      { keyword: "deepseek api pricing", destination: "/blog/deepseek-api-pricing", volume: 400, action: "沿现有定价页核已支持模型、缓存与工具计费，并补使用量算例。" },
      { keyword: "claude api pricing", destination: "/blog/claude-api-pricing", volume: 7300, action: "更新输入、输出、缓存和 Batch 的实际价格口径，明确核价日期。" },
      { keyword: "video generation api", destination: "/blog/ai-video-generator-api", volume: 250, action: "补多模型选型、异步提交和轮询、错误处理与规格成本。" },
      { keyword: "b200 rental", destination: "/compute/gpus/b200", volume: 90, action: "完善 B200 的实例和集群规格、实际供应及询价条件。" },
    ],
  },
];

export const marketKeywordBreakthroughCount = 3;
