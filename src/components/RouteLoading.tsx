"use client";

import { usePathname } from "next/navigation";
import { PageHeader } from "./PageHeader";
import { WorkspacePending } from "./WorkspaceFrame";
import styles from "./SeoWorkspace.module.css";

const routes = {
  portfolio: ["portfolio", "项目地图"],
  retrospectives: ["overview", "总览"],
  deliveries: ["deliveries", "发布记录"], results: ["results", "消息与跟进"], backlinks: ["backlinks", "外链库"],
  library: ["opportunities", "总词库"], work: ["work", "工作任务"], opportunities: ["opportunities", "关键词目标"],
  "optimization-effects": ["optimization-effects", "优化效果"], automations: ["automations", "定时任务"],
  approvals: ["approvals", "页面审批"], pages: ["pages", "页面优化"],
  collect: ["manage", "采集数据导入"], topics: ["opportunities", "话题详情"],
  "keyword-topic-association": ["opportunities", "关键词话题关联"],
  monitor: ["opportunities", "关键词目标"], okr: ["opportunities", "关键词目标"],
  issues: ["work", "工作任务"], runs: ["automations", "定时任务"],
  records: ["overview", "总览"], traffic: ["overview", "总览"], reports: ["overview", "总览"],
  "model-details": ["model-details", "模型详情"],
  clusters: ["clusters", "站点详情"], knowledge: ["knowledge", "SEO 研究与运营"], competitors: ["knowledge", "竞品分析"], retirements: ["retirements", "废弃页面"], optimizations: ["pages", "页面优化"],
  manage: ["manage", "数据管理"], keywords: ["keywords", "关键词库"], rankings: ["rankings", "排名记录"],
} as const;

export function RouteLoading() {
  const pathname = usePathname(), segment = pathname?.split("/")[1] ?? "";
  if (segment === "login") return <main className={styles.shell}><WorkspacePending title="登录工作台" /></main>;
  const [active, title] = pathname === "/" ? ["overview", "总览"] as const : routes[segment as keyof typeof routes] ?? ["loading", "页面"] as const;
  return <main className={styles.shell}><PageHeader active={active} /><WorkspacePending title={title} /></main>;
}
