import Link from "./AppLink";
import { workTaskHref } from "@/lib/seo-workspace-routes";

// Research snapshots are untyped. Link only a complete workflow record ID.
export function ResearchTaskLink({id}:{id:string}) {
  if (!/^[a-zA-Z0-9_.:-]{1,160}$/.test(id) || /^\.+$/.test(id)) return <>{id}</>;
  return <Link prefetch={false} href={workTaskHref({id})}>{id}</Link>;
}
