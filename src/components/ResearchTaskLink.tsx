import Link from "./AppLink";
import { workTaskHref } from "@/lib/seo-workspace-routes";
import { validWeek } from "@/lib/competitor-view";
import styles from "./ResearchTaskLink.module.css";

// Research snapshots are untyped. Link only a complete workflow record ID.
export function ResearchTaskLink({id,planWeek}:{id:string;planWeek?:string}) {
  if (!/^[a-zA-Z0-9_.:-]{1,160}$/.test(id) || /^\.+$/.test(id)) return <>{id}</>;
  const back=planWeek && validWeek(planWeek)?"?planWeek="+planWeek:"";
  return <Link className={styles.taskLink} prefetch={false} href={workTaskHref({id})+back}>
    <span>{id}</span>
  </Link>;
}
