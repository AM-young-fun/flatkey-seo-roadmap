import { LoaderCircle } from "lucide-react";
import styles from "./PageLoading.module.css";

export function PageLoading({ label = "正在加载页面数据…", shared = false }: { label?: string; shared?: boolean }) {
  if (shared) return <div className={styles.notice} data-page-loading="shared" role="status">
    <LoaderCircle size={16} className="feedback-spinner" aria-hidden />{label}
  </div>;
  return <div className={styles.skeleton} data-page-loading="local" role="status" aria-label={label}>
    <div className={styles.status}><LoaderCircle size={15} className="feedback-spinner" aria-hidden />{label}</div>
    <div aria-hidden="true">
      {[0, 1, 2, 3, 4].map(i => <div className={styles.row} key={i}>
        <span><i /><i /></span><i /><i />
      </div>)}
    </div>
  </div>;
}
