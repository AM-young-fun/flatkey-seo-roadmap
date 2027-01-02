import { SeoCycleDirectory } from "@/components/SeoCycleDirectory";
import { cycleEntries } from "@/lib/seo-cycles";
import Link from "@/components/AppLink";
import { ArrowUpRight } from "lucide-react";
import schedule from "@/components/SeoAutomationSchedule.module.css";
import { PageHeader } from "@/components/PageHeader";
import { SeoAutomationSchedule } from "@/components/SeoAutomationSchedule";
import styles from "@/components/SeoWorkspace.module.css";

export const metadata = { title: "自循环与定时任务 · Flatkey SEO" };

export default function Page() {
  return <main className={styles.shell}>
    <PageHeader active="automations" />
    <div className={schedule.pageTitle}>
      <h1>自循环与定时任务</h1>
      <nav className={schedule.links} aria-label="复盘与规则">
        <Link href="/results?view=weekly">周计划<ArrowUpRight size={15} aria-hidden="true" /></Link>
        <Link href="/results?view=rules">制作与复查规则<ArrowUpRight size={15} aria-hidden="true" /></Link>
      </nav>
    </div>
    <SeoCycleDirectory entries={cycleEntries()} />
    <SeoAutomationSchedule />
  </main>;
}
