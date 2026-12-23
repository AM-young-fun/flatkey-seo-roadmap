"use client";
import { PageHeader } from "@/components/PageHeader";
import { SourceSyncStatus } from "@/components/SourceSyncStatus";
import { OperationsPanel } from "@/components/OperationsPanel";

export function ManagementDashboard() {
  return <main className="appShell managementPage">
    <PageHeader active="manage" />
    <div className="managementIntro"><h1>数据管理</h1><span>北京时间 · UTC+8</span></div>
    <OperationsPanel />
    <div className="managementColumns"><SourceSyncStatus /></div>
  </main>;
}
