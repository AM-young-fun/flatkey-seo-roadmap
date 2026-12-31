import { PageHeader } from "@/components/PageHeader";
import { PortfolioView } from "@/components/PortfolioView";

export const metadata = {title:"项目地图 · Flatkey SEO"};
export default async function Page({searchParams}:{searchParams:Promise<{site?:string}>}) {
  const {site}=await searchParams;
  return <main><PageHeader active="portfolio"/><PortfolioView site={site}/></main>;
}
