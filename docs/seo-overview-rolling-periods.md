# Six-site rolling SEO overview

The overview uses six-site organic search plus non-advertising external and owned referrals. Both cards and comparisons read exact whole-interval GA4 scalars for rolling 7 and 30 closed Los Angeles days, plus the preceding equal-length interval. The quarter keyword identity and 1,075 daily target remain unchanged.

A collector run captures one `asOf`. At Beijing 2026-12-10 11:00, LA yesterday is December 8: December 2–8 and November 9–December 8. Source metadata timezone remains authoritative. Shanghai properties use an exact dateHour filter spanning the corresponding LA UTC instants, including DST; ambiguous repeated source hours fail closed. Users and registrations remain dimensionless whole-interval distinct counts. Flatkey registrations retain the original property-wide sign_up_success and firstUserPrimaryChannelGroup scope without adding a hostname restriction.

`/api/seo/acquisition-period` archives a new versioned kind by site/start/end; legacy daily archives remain unchanged. A missing site leaves the cluster total null. Native LA daily curves read daily reports. ModelFit daily curves use three dimensionless session reports per closed LA day, with the LA day translated into its exact Shanghai dateHour filter. The results retain source references and may be reused by overlapping windows within the same run. Period totals and registrations use their original whole-interval queries. Other foreign hourly curves are published only when their sum agrees with the scalar. A missing site-day leaves the chart point empty.

Install the added stage into the original runtime:

```
rtk proxy node scripts/sync-overview-period-collector.cjs /absolute/original/runtime
rtk proxy python3 /absolute/original/runtime/local-collector.py analytics --overview-recheck
```

The installer verifies the source dependency closure and preserves the original five stages. For a previously completed run, `--overview-periods-only` executes only the newly added stage. `SEO_ACQUISITION_PERIOD_CACHE` may point to an already collected exact-period artifact; the importer reuses those sources and verifies production readback without requerying Google. The collector retries missing ModelFit daily rows when reusing a cached period, checks the imported daily values, and retains a verified archive if a new daily source is incomplete. Output records the fixed asOf and each exact site/window. Raw new source reports are retained beside the period output.

December 9 audit snapshots are kept separately: original asOf 03:00Z ends December 7; follow-up actual asOf 10:31:59.351Z ends December 8. The latter measured 1,851 sessions (1,752 organic + 99 referrals) over 7 days, and 7,627 (7,079 + 548) over 30 days. These are observations, not constants. Original frozen collection receipts are not rewritten.
