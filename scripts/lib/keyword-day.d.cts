export const KIND: "flatkey-keywords-v1";
export const PROPERTY: "sc-domain:flatkey.ai";
export const ROWS: 25000;
export const DIMENSIONS: { byProperty: ["country","query"]; byPage: ["country","page","query"] };
export type PropertyLine = [country: string, query: string, clicks: number, impressions: number, position: number];
export type PageLine = [country: string, url: string, query: string, clicks: number, impressions: number, position: number];
type View<K extends keyof typeof DIMENSIONS, Line> = {
  aggregationType: K; dimensions: typeof DIMENSIONS[K]; observedAt: string; pageSizes: number[]; rows: Line[];
};
export type KeywordDay = {
  kind: typeof KIND; property: typeof PROPERTY; type: "web"; date: string; dataState: "final"; complete: true; observedAt: string;
  byProperty: View<"byProperty", PropertyLine>; byPage: View<"byPage", PageLine>;
};
export function shift(date: string, days: number): string;
export function validDay(date: unknown): date is string;
export function validateDay(data: unknown, now?: Date): KeywordDay;
