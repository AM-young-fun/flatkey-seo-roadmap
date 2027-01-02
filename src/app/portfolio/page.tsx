import { PageHeader } from "@/components/PageHeader";
import { PortfolioView } from "@/components/PortfolioView";

export const metadata = {title:"项目地图 · Flatkey SEO"};
export default async function Page({searchParams}:{searchParams:Promise<{site?:string;queue?:string}>}) {
  const {site,queue}=await searchParams;
  const bucket=site && (queue==="newToday" || queue==="deferredToday" || queue==="overdue") ? queue : undefined;
  return <main><PageHeader active="portfolio"/><PortfolioView key={JSON.stringify([site,bucket])} site={site} queue={bucket}/></main>;
}
