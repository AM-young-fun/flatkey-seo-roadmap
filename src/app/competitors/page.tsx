import { redirect } from "next/navigation";

export default async function Page({ searchParams }: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const target = new URLSearchParams({tab:"competitors"});
  for (const key of ["site","country","q","planWeek","record"]) {
    const field = params[key];
    if (typeof field === "string" && field) target.set(key,field);
  }
  redirect("/knowledge?" + target);
}
