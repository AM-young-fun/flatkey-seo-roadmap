"use client";

import type { DateRange } from "@/lib/seo-date-range";
import type { SeoAcquisitionRead } from "@/lib/seo-acquisition-overview";
import { useOverviewRead } from "./useSeoAnalytics";

export function useEarnedAcquisition(range: DateRange | null) {
  return useOverviewRead<SeoAcquisitionRead>(range
    ? "/api/seo/earned-acquisition?" + new URLSearchParams({ start: range.start, end: range.end }) : null);
}
