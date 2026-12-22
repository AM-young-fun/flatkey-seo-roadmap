type Metrics = [number, number];
export type MarketSearchDay = {
  market: "US" | "ES" | "BR" | "JP";
  date: string;
  observedAt: string;
  visibleRows: number;
  site: Metrics;
  pageView: Metrics;
  officialByPage: Metrics;
};
export type MarketSearchReport = {
  schema: "browser-gsc-market-v1";
  property: "sc-domain:flatkey.ai";
  source: "Google Search Console browser UI";
  type: "Web";
  start: string;
  end: string;
  verifiedAt: string;
  days: MarketSearchDay[];
};
export function validMarketPages(input: unknown, asOf?: number): input is MarketSearchReport;
