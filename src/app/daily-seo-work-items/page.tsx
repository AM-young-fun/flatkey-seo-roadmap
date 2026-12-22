import { PageHeader } from "@/components/PageHeader";
import styles from "./DailySeoWorkItems.module.css";

const workItems = [
  {
    title: "数据抓取",
    label: "数据",
    detail: "通过已登录的 Google Search Console 和 GA4 浏览器页面读取站点数据。保留属性、日期范围、来源时区、导出文件和完整性，缺失值保持未知。",
  },
  {
    title: "平台数据核验",
    label: "数据",
    detail: "核对六站自然搜索、自然会话、展示、排名和注册口径。区分完整、部分、待核和真实零值，不能用缺失行补零。",
  },
  {
    title: "SEO 自循环",
    label: "循环",
    detail: "运行关键词日检、博客热度、历史词、平台同步、周计划读取、回复证据和质量同步。发现部分退出时继续完成可独立处理的步骤并保存回执。",
  },
  {
    title: "任务排期",
    label: "计划",
    detail: "读取当前排期、容量、原任务 ID、证据状态和重复候选。Token/API 文章优先，GPU 文章控制在 Flatkey 每周 3 篇，GPU 主力安排到 ModelFit。",
  },
  {
    title: "博客制作",
    label: "内容",
    detail: "按原订单制作 en-US、es-ES 和 pt-BR 私稿。先用 Flatkey CLI 的可用模型，缺型号时用已核实的官方资料补齐事实。旧稿不计入新排期，发布保持独立审核和用户暂停状态。",
  },
  {
    title: "模型详情优化",
    label: "产品",
    detail: "核对公开模型目录、官方文档、价格、能力和限制，优先复用现有模型详情 MCP。只修改原 URL 的已核版本，保留版本、事实来源和回读。",
  },
  {
    title: "关键词与排名",
    label: "搜索",
    detail: "按站点、原词、国家、语种和落点核对 GSC 与已有排名证据。保留原始查询文本和证据日期，不把标题或翻译词当作搜索证据。",
  },
  {
    title: "外链发现与复核",
    label: "外链",
    detail: "通过已登录 Ahrefs 网页核对精确 URL、来源上下文、发布方、链接属性、站方规则和历史状态。达到报表体量阈值的报告直接跳过，不新增付费查询或外联。",
  },
  {
    title: "410 废弃复核",
    label: "生命周期",
    detail: "核对完整 60 天无流量条件、外链和站内链接。符合条件的精确地址返回 410，同时清理 sitemap、hreflang、RSS、导航和相关链接，不把内部入口当保护理由。",
  },
  {
    title: "技术索引与页面验收",
    label: "技术",
    detail: "检查 canonical、sitemap、301、404/410、语言链接、桌面和移动端呈现。只在对应 staging 版本验证后进入生产流程，保留可复现的回归证据。",
  },
  {
    title: "质量审查与回执",
    label: "质量",
    detail: "对准确版本做独立事实、意图、链接、图片和格式审查。低于质量门槛或证据不足就保留原版本，写入私有回执、哈希、阻塞原因和下一步。",
  },
] as const;

export default function DailySeoWorkItemsPage() {
  return <main className={styles.shell}>
    <PageHeader active="daily-seo-work-items" />
    <div className={styles.page}>
      <header className={styles.heading}>
        <p className={styles.eyebrow}>FLATKEY SEO · WORK TYPES</p>
        <h1>每日SEO工作事项详细</h1>
        <p>这里展示固定的任务类型和完成要求，不记录具体日期，也不替代任务回执。</p>
      </header>
      <section className={styles.grid} aria-label="SEO 工作事项列表">
        {workItems.map(item => <details className={styles.item} key={item.title}>
          <summary><span className={styles.label}>{item.label}</span><strong>{item.title}</strong><span className={styles.chevron}>+</span></summary>
          <p>{item.detail}</p>
        </details>)}
      </section>
    </div>
  </main>;
}
