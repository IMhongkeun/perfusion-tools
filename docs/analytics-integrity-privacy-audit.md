# Analytics integrity and clinical privacy audit — 2026-12-11

Status: code and VM regression checks completed; browser/network/recording verification remains blocked. Keep this PR in draft pending the validation described below. No merge or production deployment was performed.

## Baseline and open work

Audited main `ca578a5838312e1dc1b336d9ce80bbca6c29063c`, root AGENTS.md, analytics.js, main.js, pwa.js, all calculator HTML, privacy policy, build pipeline, source worker, tracked dist and analytics tests. Existing PR #206 changes sidebar category counts, not this task. PR #234 (input range warnings) appeared while this audit was in progress; its changes overlap main.js/calculator HTML/generated dist but do not implement analytics hardening. Neither PR was merged or modified. Resolve generated-output conflicts with a fresh build if either lands first.

Live read-only HTTP checks on December 11 confirmed `https://perfusiontools.com/` returns 200 and `https://www.perfusiontools.com/` returns 301 to the apex. This matches root `_redirects`. Approve only HTTPS `perfusiontools.com`, with no non-default port; www must redirect before executing the document.

Confirmed issues in the baseline:

- GA4 and Clarity initialized on every hostname, including Pages previews.
- Manual pageviews forwarded raw href/search/title; GA4's default pageview used browser metadata.
- Only home search had explicit Clarity masking. Clinical results, rendered tables, attributes, SVG charts, dynamic case labels and summaries were not comprehensively protected by default input masking.
- Priming completion checked only `priming-builder-total`. A valid single-segment result did not complete until an item was added to the builder.
- Shared interaction detection accepted unrelated inputs and free-text segment/timer labels. Visibility checks did not consistently account for hidden ancestors.
- Time feedback readiness parsed summary text. A label such as `08:00` or the Live summary's `Cardioplegia interval setting: 30 min` could satisfy the analytics regex without a complete interval.
- Re-evaluation reconfigured GA4 and reset calculator deduplication; only Clarity had a top-level initialization guard.
- Unknown mode strings could produce distinct completion deduplication keys even though the mode parameter itself was discarded.

Not established: a clinical calculator defect, transmission of actual patient information, the reason for the November Priming decline, or the proportion of historic events attributable to previews. Monthly counts and dead-click percentages do not establish those conclusions.

The publicly delivered Google tag was inspected read-only. Its configuration included automatic form/history/site-search/outbound/download/video measurement and automatic email/phone/address detection capabilities. This is evidence of tag capabilities, not proof that the property has processed patient data or that every capability fired. Account settings require administrator review.

## Entry points and event contract

| Entry point | Events / permitted custom parameters |
| --- | --- |
| Shared analytics.js, loaded once by public HTML and generated research template | GA4 configuration, initial manual `page_view`, Clarity initialization on selected routes |
| main.js push-state/popstate navigation | `page_view`; fixed approved page path/title/location and origin-only referrer |
| main.js trusted calculator input/change and narrowly selected calculation buttons | `calculator_start`, `calculation_complete`; only `calculator_slug`, optional allowlisted `calculator_mode` |
| Cannula target-chart flow exploration | Same start/completion contract; active in-range result, never a new event type |
| Successful Timecalc / Transplant clipboard copy | `result_copy`; calculator/mode only; clipboard content stays local |
| pwa.js installation and launch hooks | `pwa_install_prompt_shown`, `pwa_install_accepted`, `pwa_install_dismissed`, `pwa_installed`, `pwa_launch`; optional `pwa_platform` limited to android/ios/desktop |

Start remains once per calculator slug per document load, after a trusted calculation interaction. Completion remains once per slug + supported mode per document load, following a start. A mode switch does not create another start. Non-mode calculators share one completion key even if callers pass an unsupported mode. Unknown modes on supported multi-mode calculators cannot create extra completions. Reloading/navigating to a new document resets this scope; resetting a calculator or starting a new case does not. Copy remains per successful trusted copy, without per-document deduplication.

These are workflow-adoption events, not counters of every calculation or case. November's 315/398 and October's 341/444 are aggregate event ratios, not matched user-level conversion rates. Starts/completions can occur in different modes, documents and time periods; distinct modes can yield multiple completions for one document's start. Even dividing monthly distinct-user totals does not establish a matched cohort conversion rate. Use user/session-linked funnels with consistent scope for conversion analysis.

## Calculator coverage matrix

All rows below have source/readiness and VM instrumentation coverage. VM tests model trusted events; they do not constitute native browser-event or vendor verification. Clinical formulas, constants, defaults, thresholds, units and datasets are unchanged.

| Route / slug | Modes sent | Completion readiness | Audit outcome |
| --- | --- | --- | --- |
| BSA / bsa | none | Existing visible numeric BSA result; visible ancestor chain | Preserve result semantics; add unit-switch calculation buttons; reject load/untrusted events |
| GDP / gdp | none | Existing visible DO2i result | Preserve validation/result semantics; include fixed target-selection calculation buttons |
| Predicted Hct / predicted_hct | pre, onpump | Positive numeric result in active visible mode panel | One completion per mode; inactive/stale panel excluded |
| Heparin & Protamine / heparin | none | Visible valid results card | Preserve clinical validation; dose/BSA-method calculation buttons included |
| Priming Volume / priming_volume | none | Valid finite positive current tubing segment OR positive assembled total, visibly displayed | Fix missing segment completion; preserve builder completion; labels do not start |
| Z-score / z_score | none | Existing valid visible model result; model BSA warning absent | Preserve model readiness and BSA helper actions |
| Cannula Pressure Drop / cannula_pressure_drop | none | Active visible single/target view; existing exact/interpolated or in-range readiness | Reference-only, hidden and out-of-range states excluded; single and target share existing default dedup scope |
| Circuit Pressure / no calculation slug | none | No numerical calculation/result workflow | CPB/ECMO scenario reference navigation only; intentionally no calculator events |
| LBM / lbm | none | Positive height/weight and existing positive visible result | Preserve readiness; hidden ancestor excluded |
| Unit Converter / unit_converter | flow, pressure, cannula | Active visible panel: positive flow; numeric pressure including zero; positive cannula OR tubing conversion | Preserve one completion per existing mode and tubing preset actions |
| CPB Time / timecalc | record, live | At least one row with two valid timestamps and a visible result; running Live rows excluded | Use interval state instead of summary regex; free-text labels cannot qualify |
| Transplant / timecalc | transplant | Existing completed interval for the active heart/lung configuration and visible summary | Preserve heart/lung and single/bilateral semantics; one existing transplant mode key |

Shared guards reject programmatic initialization, feedback/search fields, readonly summary fields, unrelated/hidden calculator sections, free-text segment names/timer labels, reset/clear/new-case/copy/reference buttons. Calculation and readiness exceptions are contained. API calls tolerate missing/throwing vendor functions. Existing clinical update functions are not rewritten. No events were added for general reference browsing.

### Priming reproduction

Baseline source workflow: choose 3/8-inch ID, enter 150 cm and quantity 1. The displayed tubing volume is approximately 106.9 mL; the assembled total remains 0 until Add item. The old analytics readiness therefore remained false. The regression now checks the existing segment validity and positive finite result as an alternative to builder readiness. Adding an oxygenator/tubing item and further recalculation still complete only once per document. Empty/invalid/hidden output does not complete. No arithmetic or builder behavior changed.

This establishes an instrumentation gap, not the cause of the October 10 → November 1 key-event change. Low actual calculation use, workflow mix, traffic pollution, changed instrumentation or GA key-event settings remain hypotheses. The 63 views / 50 active users do not reveal how many valid segments were calculated. Native browser reproduction remains pending.

### Circuit Pressure finding

The implemented page is an evidence/reference aid: CPB/ECMO toggles reveal scenario cards and source links. It has no pressure inputs, numerical calculator, or valid-result state. Adding it to calculation analytics would manufacture starts/completions from reference browsing. It remains outside the slug allowlist, with an explicit regression assertion.

## Privacy / masking matrix

| Surface | GA4 protection | Clarity protection / verification status |
| --- | --- | --- |
| Static/dynamic clinical inputs, selects, selections | Identifier-only event APIs; no values or arbitrary parameter objects forwarded | Every public source body explicitly has `data-clarity-mask="true"`; descendants inherit masking. Clinical recording initialization disabled |
| Results, output cards, clinical tables, charts/SVG and numeric tooltip/title attributes | Readiness evaluated locally; no result text or values sent | Body mask is defense in depth. Clinical routes disabled because masking of attributes/chart encodings has not been independently verified |
| Timecalc/Transplant timestamps, case summaries, notes, labels | Interval validity only; no timestamps, case details, labels, notes or summary text sent | Clinical route disabled; dynamic rows/summaries remain under stable masked body |
| Clipboard | Only trusted successful copy outcome and calculator/mode identifiers | Clinical route disabled; no clipboard API is called by shared analytics |
| Home/catalog search and echoed search summary | Raw query is not emitted by custom events; initial query/fragment URLs block initialization | Home input plus entire body masked; catalog/echoed summary is on disabled clinical route |
| Feedback fields/cards | Not a calculator interaction; no feedback/free text passed to shared analytics | Stable masked body covers dynamically inserted cards; clinical routes disabled. Separate user-initiated feedback API remains unchanged |
| page_location / page_path | Only fixed approved route; queries/fragments/credentials/unknown paths blocked, not cleaned in the user's address bar | Same initial URL gate; no recording on clinical/unknown routes |
| Referrer | Explicit origin only; never path, query, fragment or credentials; external tag script requests use no-referrer | Disable initialization for referrers with any path other than `/`, query, fragment or credentials because no supported referrer sanitizer is assumed |
| Page title | Fixed route-derived analytics label; SEO/document titles unchanged | Selected static home/reference routes only; no case-specific titles |
| Automatic collection | No native forms or embedded videos in audited public calculators; no input values in navigation/download URLs. Explicit user_data null, denied ad_user_data/ad_storage/ad_personalization, signals/personalization disabled | No identify/custom tags/unmask calls added. Structural clicks/scroll/layout remain available on selected masked home/reference routes |

Masking is in source HTML before parsing any clinical content. Clarity initialization waits for DOMContentLoaded, checks the mask and absence of unmask attributes, then loads the vendor. It does not rely on a MutationObserver racing newly inserted content. Both stable body coverage and generated-template coverage are tested. The script's route allowlist currently permits Clarity only on `/`, `/circuit-pressure/`, `/quick-reference/`, `/info/`, `/privacy/`, `/terms/`, `/contact/`. Research is conservatively excluded. Local tests verify markup/gates, not the vendor's actual recording pipeline. Do not re-enable clinical routes on the strength of markup assertions alone.

## Production traffic eligibility and opt-out

The shared predicate requires exact approved HTTPS hostname, no non-default port, a fixed approved public route, no query/fragment/credentials, and readable browser-local storage with opt-out not equal to `1`. It rejects localhost, 127.0.0.1, *.pages.dev, preview deployments, deceptive hostname suffix/prefix matches, www and other hosts. Excluded documents create neither vendor script nor vendor event queue; calculator/PWA/pageview APIs safely return false. No opt-out state is included in event parameters.

Current published research issue paths are explicitly listed. New public routes/issues must be reviewed and added to the analytics route set; unknown paths intentionally collect nothing. This avoids transmitting arbitrary case identifiers in paths.

The Google tag uses send_page_view=false with one initial explicit sanitized pageview. Shared history/pageview calls maintain sanitized metadata. Before loading Google, history wrappers and capture listeners disable GA4 with its documented ga-disable flag when a document changes to an unsafe URL. This does not modify requested application navigation. GA4 then stays disabled for that document, even after returning to a clean URL. Normal safe browser-history automatic pageviews still require dashboard-side disabling to prevent duplicates; send_page_view=false alone is not a reliable enhanced-measurement switch.

On `https://perfusiontools.com`, run in the browser console:

```js
// Exclude this browser from both GA4 and Clarity; then reload immediately.
localStorage.setItem('perfusiontools.analytics.optOut', '1');
location.reload();

// Restore eligibility in this browser; then reload.
localStorage.removeItem('perfusiontools.analytics.optOut');
location.reload();
```

The preference is per browser/profile and origin, persists until removed/site data cleared, and stores no patient information. It is evaluated before any vendor initialization. Use a browser with the preference already set for production testing; setting it after loading a page cannot retract requests already made and must be followed by a reload. If storage access throws/is unavailable, initialization fails closed; clinical functionality remains independent. A `0` or absent value allows eligibility, subject to all other gates. No new preference UI or consent manager was added.

Historical polluted GA4/Clarity data and prior recordings cannot be removed or reclassified by this code. Document the change date, segment hostname where available, and handle historical exclusions/deletion through the vendor's account tools separately. Body masking and route exclusions affect future eligible page loads only.

## Validation and limitations

- `npm run build`: passed using the existing standard-library static-copy/research generation/content-hashed worker process.
- `npm test`: all 43 existing test commands passed, including extended analytics/readiness/PWA regressions. No new dependencies or package-script changes.
- `git diff --check`: passed.
- Static source/dist synchronization and source-worker/generated-worker relationship verified by existing tests. External GA4/Clarity requests are not intercepted/cached/replayed by the service worker.
- Local VM tests cover exact hosts, HTTP/preview/deceptive-host rejection, opt-out on/off, storage failure, no blocked-host script/queue, idempotency, parameter/mode rejection, sanitized page metadata, guarded history, mask prerequisites, excluded clinical recordings, route/mode readiness, trusted/untrusted interaction modeling, invalid/hidden states, deduplication, Priming, Circuit reference exclusion, PWA no-ops and successful-copy outcomes.
- Browser-level verification did not complete: connected-browser extension unavailable; cloud browser could not reach the local server; isolated Chrome launch failed with `socket() failed: Operation not permitted`. The preinstalled Chromium wrapper also lacked its binary. Installing a test browser did not resolve the environment socket restriction. No claimed browser pass, actual GA4/Clarity collection-request capture, or vendor recording verification is made. Synthetic values in regression fixtures are not patient data.
- No GA4/Clarity administrator dashboard or recordings were accessed/changed. Tag source inspection and HTTP redirect checks are not a substitute for those validations.
- Hosted Cloudflare Web Analytics/server request logs may exist outside repository-initialized GA4/Clarity; confirm host-side injection/preview exclusions independently. No Cloudflare beacon is present in the audited source HTML. URL gating does not remove request information already processed by hosting providers.

## Manual review before merge / any later release

1. In GA4 Web stream Enhanced Measurement and Google tag automatic event detection, disable form interactions, site search, browser-history pageviews, outbound/download/video auto events. The site's approved pageviews and calculator/PWA events are explicit. Review automatically detected user-provided data / Allow user-provided data capabilities and disable them at tag AND property level. Verify no Google Ads destination/UPD export is attached; this PR activates no advertising.
2. Confirm `calculation_complete` remains the intended key event, with unchanged existing counting semantics. Review event modifications/custom dimensions and any old duplicated tags/connected tags. Define internal/developer filters using exact hostname/known maintainer traffic without assuming they clean historical reports.
3. In Clarity, select Strict masking, remove any dashboard unmask overrides, review smart events/integrations and tracking scope. Verify masked home search/dynamic feedback with synthetic text in actual recordings; inspect network payloads where supported. No clinical route may be enabled until inputs/selects/results/timestamps/notes/attributes/tables/charts and URLs/referrers pass vendor verification. Clarity URL masking does not replace referrer/clicked-link review.
4. In a working isolated browser, serve/map the built site without sending synthetic requests to production collectors. Reproduce all matrix rows, copy success/failure, initial/programmatic no-start, invalid/hidden no-complete, native trusted interaction, opt-out/storage failures and host exclusion. Capture script/collect attempts on approved/blocked hosts, confirm event metadata and verify consent/user-data suppression. Do not test with patient values.
5. Rebuild and rerun the suite after merging/rebasing overlapping input-safety PR #234. Keep clinical formulas/defaults/units and all manufacturer datasets unchanged in this analytics PR.

## Primary documentation consulted

- [GA4 configuration fields](https://developers.google.com/analytics/devguides/collection/ga4/reference/config)
- [Manual pageviews and enhanced history caveat](https://developers.google.com/analytics/devguides/collection/ga4/views)
- [Google tag privacy parameters and ga-disable flag](https://developers.google.com/tag-platform/security/guides/privacy)
- [Consent mode reference](https://developers.google.com/tag-platform/security/guides/consent)
- [User-data null opt-out](https://support.google.com/analytics/answer/13438771?hl=en)
- [User-provided data collection controls](https://support.google.com/analytics/answer/14077171?hl=en)
- [Clarity masking and inheritance](https://learn.microsoft.com/en-us/clarity/setup-and-installation/clarity-masking)
- [Clarity client/HTML API](https://learn.microsoft.com/en-us/clarity/setup-and-installation/clarity-api)
- [Clarity URL/referrer/clicked-URL masking limitations](https://learn.microsoft.com/en-us/clarity/faq/)
