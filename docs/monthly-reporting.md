# P3-2a: Offline private monthly reporting

This first reporting PR follows the user-authorized merge of #237 at `6ec75eafdedaca49e3190f3ec33577995df1e87e`. It adds a dependency-free Node CLI for normalized aggregate JSON/CSV, Korean standalone HTML and a comparison CSV. It does not fetch accounts, collect telemetry, create scheduled jobs, store credentials, upload reports, alter the public website or claim the full monthly automation is finished.

## Run locally

Keep both operational inputs and generated reports **outside this git repository** in a private local folder. Only the clearly labeled synthetic fixture belongs in git. No patient identifiers, clinical inputs/results, search terms/hashes, raw URLs, recordings, session/user identifiers or arbitrary notes are accepted.

```sh
npm run report:monthly -- --input /private/monthly-input.json --out /private/report-2026-11
```

The output directory must be new, its immediate parent must already exist, and it must resolve outside the repository (including symlinks). Existing output is never overwritten. The CLI writes `report.html` and `comparison.csv`, with owner-only directory/file modes on POSIX. Windows ACLs and the privacy of the chosen parent folder remain the operator's responsibility. The HTML is self-contained with no JavaScript, fonts, images or network dependencies and a restrictive CSP. This is a local report, not a web route. Do not upload it to a public website or repository. Logs contain only success/error codes, not input values or paths.

For a reproducible synthetic demonstration, use an existing private/temp parent folder:

```sh
npm run report:monthly -- --input tests/fixtures/monthly-report.synthetic.json --out /private/synthetic-report-2026-11
```

Every generated synthetic report is labeled **합성 테스트 데이터 · 운영 실적이 아닙니다**; these invented counts do not describe PerfusionTools performance. The output CSV has a dataset label on every row. Never replace fixture data with real operations data.

## JSON contract (schemaVersion 1)

Use the synthetic fixture as a complete example. Root keys are exactly:

- `schemaVersion`: `1`.
- `month`: reporting calendar month `YYYY-MM`; the comparison month is the preceding calendar month, including year/leap-year boundaries.
- `synthetic`: required boolean.
- `sources`: up to six source/period records, one each for `gsc`, `ga4`, `clarity` × `current`, `previous`. An absent source/period stays missing rather than becoming zero.
- `changes`: optional array of `{ "date": "YYYY-MM-DD", "code": "P0" }`. Allowed codes: P0, P1, P2-1, P2-2, P3-1. Record actual production application dates; do not infer dates from a PR title or fabricate historical cleanup. No free-text notes are accepted.

Each source record has these metadata fields:

| Field | Meaning |
| --- | --- |
| `source`, `period` | Fixed identifiers above |
| `status` | `complete`, `partial`, `missing`, `failed` |
| `startDate`, `endDate` | Actual covered dates in the reporting/comparison month, inclusive |
| `timeZone` | Explicit valid IANA source timezone; retain the GA4 property timezone, GSC reporting timezone and Clarity export timezone rather than relabeling everything KST |
| `productionOnly` | `true`, `false`, or `null` (unknown); true is an input-owner assertion, not proof of host filtering |
| `coverage` | `all_routes`, `selected_routes`, `unknown` |
| `routes` | Required nonempty public-path list for selected_routes; omit/empty otherwise. Paths must be known sitemap routes; queries/fragments/full URLs are rejected. |
| `metrics` | Optional object of allowed monthly metrics; absent/null metric is missing, explicit zero is an observed zero |

A `complete` record must cover the whole, closed calendar month. Partial records must use their actual bounded dates, and remain visibly partial. Future months/dates and duplicate source/period records are rejected. Missing/failed records cannot carry non-null metric values or old rows masquerading as current data.

### Allowed metrics and rows

| Source | Summary metrics |
| --- | --- |
| GSC | `clicks`, `impressions`, `averagePosition` |
| GA4 | `activeUsers`, `totalUsers`, `sessions`, `views`, `calculatorStarts`, `calculatorCompletes`, `resultCopies`, `pwaInstalls`, `searches`, `searchNoResults`, `searchSelections` |
| Clarity | `sessions`, `deadClickPercent`, `rageClickPercent` |

Counts must be nonnegative safe integers. Average position must be finite/nonnegative; supplied percentages use 0–100 units (12.5 means 12.5%, not 0.125). Clarity percentages must be the service's **monthly session-based dashboard measures**, not raw dead/rage click counts divided by sessions. A zero-session percentage is shown as missing; a positive percentage with zero sessions is rejected. Raw daily/windowed Clarity rows are unsupported. Summary GSC clicks cannot exceed impressions; searchNoResults cannot exceed searches.

Optional breakdown collections contain `{ "key": "...", "metrics": {...} }` and an optional supported calculator `mode`. Rows must be unique by key/mode and must already be aggregated for that month; the renderer never adds them to derive a site total or monthly unique users.

- GSC `pages`: known sitemap paths; `devices`: desktop/mobile/tablet. Each accepts the GSC metrics above.
- GA4 `pages`: known sitemap paths, metrics views/activeUsers/sessions. `devices`: desktop/mobile/tablet, metrics activeUsers/sessions/views.
- GA4 `calculators`: bsa, gdp, heparin, predicted_hct, priming_volume, z_score, cannula_pressure_drop, lbm, unit_converter, timecalc. Metrics: starts/completes/startUsers/completeUsers/resultCopies. Modes: predicted_hct pre/onpump; unit_converter flow/pressure/cannula; timecalc record/live/transplant. Omit mode for an aggregate calculator row. Aggregate and mode rows are displayed separately and never added together.
- GA4 `tools`: the calculator slugs above plus circuit_pressure/quick_reference; metric selections. These are search destinations, not new calculator event support.
- Clarity breakdown rows are unsupported in this first version to avoid implying complete clinical-route coverage or averaging rates.

Normalize the existing GA4 event names into the summary fields: calculator_start → calculatorStarts; calculation_complete → calculatorCompletes; result_copy → resultCopies; pwa_installed → pwaInstalls; internal_search → searches; internal_search with result_count_bucket=zero → searchNoResults; internal_search_result_click → searchSelections/tools selections. No raw internal search dimension is used. Do not add mode-row users/events to an aggregate row.

Unknown fields/metric names, arbitrary event names, paths with private URL parts, malformed numbers, nonfinite/negative counts and duplicates fail validation. This protects the report shape; it does not prove that an operator has assigned the correct aggregate to a valid field.

## Normalized CSV contract

This is **not a guessed parser for arbitrary GA4/GSC/Clarity vendor CSV exports**. Normalize aggregate exports into this explicit long format first; preserve the source period/timezone/scope. Unknown vendor columns are rejected rather than silently copied into a report.

```csv
source,period,status,timeZone,productionOnly,coverage,routes,startDate,endDate,kind,key,mode,metric,value
gsc,current,complete,America/Los_Angeles,true,all_routes,,2026-11-01,2026-11-30,summary,,,clicks,110
gsc,current,complete,America/Los_Angeles,true,all_routes,,2026-11-01,2026-11-30,summary,,,impressions,1000
ga4,current,complete,Asia/Seoul,true,all_routes,,2026-11-01,2026-11-30,calculators,priming_volume,,starts,4
```

These sample numbers are synthetic. Run with `--month 2026-11 --synthetic`. CSV requires `--month`; omit `--synthetic` only for actual operational inputs. UTF-8 BOM, CRLF and quoted fields are supported. The header/order is exact. `kind` is summary/pages/devices/calculators/tools. Summary key/mode are empty. CSV `productionOnly` is true/false/unknown. Selected routes are joined with `|`. Empty values mean missing. A missing/failed source can use an empty summary metric/value row. Repeated source metadata must match across rows and duplicate metric cells are rejected. Deployment annotations are available through JSON input; CSV has no free-text note column.

## Report interpretation and private storage

The report contains overall metrics, calculator events, page/device breakdowns, selected search tools, collection metadata, change dates, limitations and a fixed next-review checklist. Missing or failed sources do not block useful available sections, but every missing statistic remains **미확인**. Unknown metadata or partial sources suppress source-level comparisons. Comparisons require both full months, the same timezone, verified-in-input production-only traffic and the same known route scope. Percentage differences use percentage points; zero previous denominators have no percent growth. Average position has absolute change only. No significance/causality or matched conversion is inferred.

- calculator_start is deduplicated per calculator/document load; completion per supported mode/document load. Monthly completion/start ratios may exceed 100% and are not matched user-level conversion rates. Separate start/complete user counts are not a matched cohort either.
- Use monthly unique-user totals from the source. Never sum daily/page/device/mode users, and never combine GA4 users with Clarity users/sessions.
- Clarity monthly dashboard percentages are not averaged from daily rates or rolling snapshots. The Export API exposes only recent 24/48/72 hours, with request/row limits; it cannot backfill an arbitrary prior month. This PR therefore has no Clarity collector or synthesized monthly unique counts.
- GSC top-row truncation/anonymization can make row totals differ from the overall total. The renderer does not sum page rows to recreate the source summary, and does not accept query text.
- P0 cannot erase historical development traffic. Mark unknown/mixed months accordingly; a clean hostname on the current site does not establish clean historical property data. Note source settings and deployment dates before interpreting changes.
- Public-path and data-shape checks are safeguards, not a substitute for excluding clinical/sensitive data from exports. Restrict the input and output folder's permissions and retention externally. No operational file or generated report belongs in git/dist/Cloudflare assets. The CLI rejects all output paths inside the repository, not just dist.

## Validation and follow-up

Tests run through the existing Node assert/npm infrastructure with invented data and isolated temporary output. Coverage includes numeric/percentage/zero-denominator math; missing vs zero; partial/mixed/source-scope comparison suppression; leap years/year boundaries; unsupported/sensitive fields and URLs; JSON/CSV errors; duplicates; mode semantics; CSV formula escaping; HTML escaping/CSP; generic error logging; CLI output isolation, symlinks, permissions and non-overwrite behavior. Run `npm run build` and `npm test`; the public build does not include the CLI, fixtures or reports.

P3-2b remains separate: read-only account/property access, explicit source mappings/custom dimensions, private execution/storage, credential handling, collection completeness/retries and only then a monthly schedule (proposed 5th at 09:00 Asia/Seoul). Do not use a public Actions artifact or commit as the operational report store. No scheduled workflow or data-access permission is added here. Actual GA4 automatic collection settings and Clarity masked recordings still require their own verification.

Primary references checked for the design:
- https://developers.google.com/analytics/devguides/reporting/data/v1
- https://developers.google.com/webmaster-tools/v1/searchanalytics/query
- https://learn.microsoft.com/en-us/clarity/setup-and-installation/clarity-data-export-api

Implementation verification: `npm run build` and all **45** `npm test` commands passed, including all 44 pre-existing commands. Generated dist/service-worker bytes are unchanged because no public asset or build pipeline is modified. Synthetic CLI smoke checks generated both files outside the repository, verified 0700/0600 POSIX modes, rejected in-repository/symlinked output and existing directories, and kept errors free of input data. No real account data, browser recording or operational dashboard was accessed. Report validation is local/unit/CLI evidence, not a browser layout or real-source integration check.
