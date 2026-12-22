# Browser GSC overview evidence

The six-site overview can consume a private snapshot exported from the Google
Search Console web UI. The importer never calls a Google or SEO data API.

1. Export the Web performance report in the browser with the **day** breakdown.
2. Keep one ZIP per registered property and copy them to a private evidence directory.
3. Run `scripts/import-browser-gsc-cluster.py` with each domain and its ZIP.
4. Set `SEO_BROWSER_GSC_SNAPSHOT` to the resulting `observations.json` file in the staging environment.
5. Re-read the dashboard and keep the archive hashes and `finalizedThrough` value with the task receipt.

The importer keeps values from days after the supplied finalization boundary, but
marks those rows incomplete. The dashboard can show them in a private evidence
archive while excluding them from complete period totals. It never turns a
missing day into zero. An invalid or unmounted snapshot is ignored and the
normal database read remains unchanged.

The 2026-12-22 capture used 2026-12-11 through 2026-12-21 for all six properties,
with 2026-12-20 as the finalization boundary. It produced 66 site-day rows and
retained the SHA-256 of every source ZIP in the wrapper JSON.
