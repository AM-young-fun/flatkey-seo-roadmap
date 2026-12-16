import { Suspense, type ComponentProps, type ReactNode } from "react";
import { PageHeader } from "./PageHeader";
import { PageLoading } from "./PageLoading";
import workspace from "./SeoWorkspace.module.css";

export function WorkspacePending({ title }: { title: string }) {
  return <>
    <div className={workspace.titleRow}><h1 className={workspace.title}>{title}</h1></div>
    <PageLoading label={`正在读取${title}…`} />
  </>;
}

// Keep the masthead mounted across server streaming, hydration and client reads.
export function WorkspaceFrame({ active, title, children }: {
  active: ComponentProps<typeof PageHeader>["active"]; title: string; children: ReactNode;
}) {
  return <main className={workspace.shell}>
    <PageHeader active={active} />
    <Suspense fallback={<WorkspacePending title={title} />}>{children}</Suspense>
  </main>;
}
