"use client";
import { PageHeader } from "@/components/PageHeader";
import { SourceSyncStatus } from "@/components/SourceSyncStatus";
import { OperationsPanel } from "@/components/OperationsPanel";

export function ManagementDashboard() {
  return <main className="appShell managementPage">
    <PageHeader active="manage" />
    <div className="managementIntro"><h1>数据管理</h1><span>洛杉矶时间 · 自动适用夏令时</span></div>
    <OperationsPanel />
    <div className="managementColumns"><SourceSyncStatus /></div>
  </main>;
}
