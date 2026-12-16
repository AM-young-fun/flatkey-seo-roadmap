import { ApiKeyPanel } from "@/components/ApiKeyPanel";
import { SeoImportCredentials } from "@/components/SeoImportCredentials";
import { WorkspaceFrame } from "@/components/WorkspaceFrame";
import styles from "@/components/SeoImportCredentials.module.css";

export const metadata = { title: "接入凭证 · Flatkey SEO" };

export default function Page() {
  return <WorkspaceFrame active="credentials" title="接入凭证">
    <SeoImportCredentials />
    <div className={styles.api}><ApiKeyPanel /></div>
  </WorkspaceFrame>;
}
