# P1 GDP / Predicted Hct regression audit — 2026-12-11

## Scope and baseline

Audited main `b94b8a70bcf75cae7bf0f38bede1d448942ea9c0`, including merged input-safety PR #234 and analytics/privacy PR #235. The remaining open PR #206 concerns sidebar category counts and is unrelated. The P1 portion changes GDP/Hct input parsing/validation, associated regression tests, this report, and generated outputs. The requested P2-1 Heparin mobile section navigation is included in the same PR and documented below. It does not merge or deploy production.

Clinical formulas, EBV coefficients/patient types, default product assumptions, Q10, temperature/target limits, units, manufacturer datasets, GDP/Hct HTML/CSS/layout, SEO and analytics/privacy gates remain unchanged. P2-1 adds only the Heparin section links and focus/scroll offsets described below. Source comparisons confirmed the entire Hct math block, shared CaO2/DO2i functions, and GDP Q10/computation block are unchanged.

This is regression work on the model that is actually implemented on main. It is not a redesign of that model. There is no HF O/X toggle: on-pump RBC addition and HF/UF removal are independent inputs. The equivalent test conditions use removal 0 mL versus removal equal to the added product volume. Shipped product defaults remain 300 mL/unit and 60% Hct. The 250 mL / 66% fixture is an explicitly entered synthetic test product, not a new default. Pre-CPB prime and separately entered RBC product volumes remain additive under the existing documented model.

## Confirmed defects and changes

| Trigger | Baseline behavior | Fixed behavior |
| --- | --- | --- |
| GDP current flow -1 L/min, BSA 1.8, Hb 8, SaO2 100, PaO2 200 | Displays current DO2i -63 while status says No data; no visible flow warning | Current DO2i/difference/gauge cleared, field warning shown; valid 4.44 L/min selected-target planning remains available |
| GDP required values are non-finite/native badInput, or derived arithmetic overflows | Non-finite numbers can reach result rendering | Clear invalid results and identify finite-number errors; preserve warning-only handling for finite out-of-range clinical entries from #234 |
| Hct numeric input contains an incomplete exponent such as e | Native value is empty with validity.badInput=true; optional RBC units become zero or invalid EBV coefficient becomes the patient-type fallback | Preserve invalid state through the existing finite-number validators; show Check inputs and clear invalid result/alternative cards |
| On-pump Net I/O contains only - | Treats incomplete text as 0 and displays Estimated result | Preserve typing but report invalid/incomplete input; no numerical result until corrected |
| Target Hct contains native badInput | Treats it as an empty target | Report invalid target and clear alternative cards; keep an otherwise valid planned adjustment result |

GDP negative-flow and Hct malformed-number/incomplete-sign defects were reproduced in a real browser on the baseline Cloudflare preview `516ed8bc`. Synthetic fixtures only. The new tests failed on the unmodified source before the fix (negative DO2i and Estimated result for malformed RBC units), then passed after the parsing/validation changes.

Blank optional values still mean zero where the existing model specifies that behavior. Blank optional EBV coefficients still use the selected patient-type coefficient. Blank required priming values still require entry, while explicit prime 0 remains valid. Negative Net I/O remains a valid prior-removal input; negative planned additions/removals continue to use the existing validation rules. Scientific notation that is a complete finite number remains valid.

## Regression coverage

| Workflow | Checks and independent expectations | Status |
| --- | --- | --- |
| GDP automatic/manual BSA | All existing formula choices; manual override, cleared override, dimension changes, reset | VM pass; desktop initialization checked |
| GDP valid unit example | BSA 1.8, Hb 8 g/dL, SaO2 100%, PaO2 200 mmHg, flow 4.5 L/min -> CaO2 11.34, current DO2i 284, selected target 280, difference +4, target flow 4.44 L/min | VM pass; patched desktop browser pass |
| GDP Q10 separation | Current DO2i 261 / target 280 / difference -19 remains identical at 37 and 28 C; target flow 4.44, 28 C reference flow 2.19; presets/custom targets and temperature sweep preserved | VM pass; patched desktop 28 C case pass |
| GDP invalid/optional flow | Negative, zero, non-finite and native badInput clear current result; blank flow stays optional; corrected values restore output without changing target-flow estimate | New regressions and patched desktop browser pass |
| GDP required values | Empty, zero, negative, native badInput, non-finite; valid finite values outside warning ranges still calculate; reset clears stale output | Existing and extended regressions pass; representative patched desktop workflows pass |
| Hct pre-CPB | Patient-type defaults/custom EBV coefficient; zero/blank prime distinction; RBC product validation and mass-balance oracles | Existing regressions and patched desktop browser pass |
| Hct on-pump | Explicit 70 kg, 70 mL/kg, prime 1200, Net I/O 0, measured Hct 25%, one 250 mL unit at 66% -> current volume 6100; no removal -> final 6350, Hct 26.6%; removal 250 -> final 6100, Hct 27.7% | New independent workflow regressions pass |
| Prior removal and mode changes | Net I/O -500 with product/removal 250 -> current/final 5600, Hct 27.9%; pre/on-pump mode roundtrip preserves entries/results | New regressions and patched desktop browser pass |
| Target Hct alternatives | Alternatives derive from current state, do not add to planned adjustments; RBC-only/neutral-HF/UF-only retain existing math, equal/lower/impossible target rules | Existing and extended regressions pass; representative patched desktop workflows pass |
| Hct malformed numbers | Native badInput across required/optional pre/on-pump inputs, EBV coefficient fallback, incomplete Net I/O, invalid target, recovery to valid inputs | New regressions and patched desktop browser pass |
| Invalid result clearing | No NaN/Infinity displayed; invalid planned volume hides stale results/cards; invalid alternative target leaves valid planned result usable | Existing and extended regressions pass; representative patched desktop workflows pass |
| Shared wiring/privacy | Existing input listeners, route/mode analytics readiness/deduplication, preview exclusion, Clarity clinical-route block | Full regression suite pass; patched browser shows no analytics vendor scripts on preview |
| Mobile layout and interaction | Existing markup/styles and mobile-related tests preserved | Automated tests pass; physical mobile/touch/virtual-keyboard verification not performed |

## Validation

- `npm run build`: passed; tracked dist/main.js and content-hashed dist/sw.js generated by the established build.
- `npm test`: all 44 test commands passed, including the merged input-range warning suite.
- `git diff --check`: passed.
- No new dependency, framework, test runner, or package-script change.
- Baseline and patched desktop browser verification are complete. Tested the exact patched preview `https://ef76cc26.perfusion-tools.pages.dev` at commit `9ffb2652b0e2fc158e9b52e49e04de92565bb7cb`. Verified native malformed inputs, GDP negative/blank flow and recovery, 28 C reference separation, reset, pre-CPB blank/zero prime, RBC/HF volume comparisons, incomplete/negative Net I/O, invalid alternative target, and pre/on-pump mode roundtrip. Source body masking remained true and no GA4/Clarity vendor scripts were inserted on preview.
- The supported browser surface provided a 1357 CSS-pixel desktop viewport. A browser zoom shortcut did not change it; no unsupported viewport/emulation API was substituted. Existing mobile layout/navigation tests pass and P1 does not change GDP/Hct HTML/CSS. P2-1 adds the Heparin markup documented below. Narrow-viewport, physical-device touch and virtual-keyboard behavior remain manual follow-up checks. Do not report desktop verification as a mobile-device pass.
- No GA4/Clarity dashboard settings or recordings were accessed or changed. P0's remaining vendor-side validation is separate from this P1 change.

## Monitoring follow-up

Priming instrumentation was already corrected in #235; no duplicate Priming change is made here. This audit does not explain historical month-to-month usage or claim a measured conversion/usability improvement. December 2026 is incomplete on the audit date. Compare full-month figures after month end, annotate the #234/#235 and P1 rollout dates if this PR is later released, and separate traffic/instrumentation changes from actual use. Monthly start/complete event ratios are not matched user-level conversion rates.


## P2-1: Heparin mobile section navigation (same PR)

Added a mobile-only three-column shortcut row above the existing Heparin workflow sections: Initial UFH, During CPB, Protamine. Each link targets an existing section heading, has a minimum 44px tap height, and participates in normal keyboard navigation. The existing bottom calculator nav and desktop layout remain in place; the shortcut row itself is not fixed or sticky.

Normal activation transfers focus to the destination heading and scrolls it below the fixed header using the existing header-height variable. Reduced-motion preference selects immediate scrolling. JavaScript prevents the normal hash change so structural navigation does not alter URL-based analytics eligibility; the native fragment links remain a no-JavaScript fallback and modified-click behavior is preserved. No calculator inputs/results are read, reset or stored, and no events are added for these links. Heparin/protamine formulas, dosing defaults, thresholds, safety copy and calculation listeners are unchanged.

Extended the existing mobile navigation regression suite to verify all three destinations, focus/scroll order, reduced motion, initialization deduplication, missing targets, unrelated/modified clicks, desktop-hidden markup, fixed-header offsets, tap height and separation from the bottom route nav. All 44 test commands and the standard build pass with synchronized generated output. Source comparisons confirm the Heparin planning, update and initialization functions are unchanged.

Patched desktop browser inspection passed on `https://d746c6b7.perfusion-tools.pages.dev/heparin/` at commit `48dbba1aabe16a80af39a8ea4ad121e3cd0140d8`: the shortcut row is hidden at 1357 CSS pixels, initialization ran once, all three headings are focusable with 76px scroll margins, and the preview inserts no GA4/Clarity vendor scripts while body masking remains enabled. Synthetic 175cm/70kg inputs produce the existing 21,000U initial UFH, 168.0mg estimated / 175mg rounded protamine result. The URL stays unchanged during this calculator input check. Mobile shortcut activation, hash preservation and reduced-motion behavior are covered by the automated handler tests, not a mobile browser observation. Browser DevTools/device-toolbar shortcuts did not change the available 1357px viewport. Narrow-viewport, physical mobile/touch and virtual-keyboard checks remain unverified. GitHub CI and the Cloudflare preview build passed for the implementation commit. P2-2 home search instrumentation was subsequently added in this same PR; see below.

## P2-2: Privacy-preserving home search analytics (same PR)

Scope is the home tool directory search only. Cannula catalog/model searches and clinical fields remain outside search analytics. The search still runs locally with the same matching, aliases, result cap, native links and Escape behavior. Search text remains only in the input/local runtime memory: no raw text, substring, text hash, query length, case data or arbitrary properties are sent or persisted. No URL query, fragment or title is created. The input, stable results ancestor and body are explicitly Clarity-masked; clinical-route recording restrictions are unchanged.

| Event | Allowed custom parameters | Trigger / deduplication |
| --- | --- | --- |
| `internal_search` | `result_count_bucket`: `zero`, `one`, `multiple` | Trusted home input settles for 800ms, or pending search is committed by trusted non-composition Enter / result selection. Once per normalized current query until it changes; clearing starts a new search cycle. |
| `internal_search_result_click` | `tool_slug`: one of the 12 fixed home registry tool identifiers | Trusted native result activation after a recorded search, including middle-click; once per target in the current search cycle. No new user/session identifier or raw query is used to join events. |

Programmatic initialization/input, empty/reset/Escape states, unfinished IME composition, repeated Enter, stale results, hidden documents and abandoned pending searches do not finalize searches. Result selection flushes a pending search before recording its target. Analytics exceptions never prevent the native link or search filtering. Excluded/opted-out/storage-failure documents initialize no analytics vendors; shared APIs recheck production eligibility for every event. Dropped searches are not queued/replayed after analytics is enabled. Existing calculator and PWA event contracts remain unchanged. `circuit_pressure` and `quick_reference` are valid search destinations, not new calculation workflows.

Extended the existing calculator-analytics and home discovery tests rather than adding infrastructure. Tests cover exact payload keys/allowlists, sensitive-value rejection, host/URL/opt-out/storage guards, idempotency, debounce, Enter/click ordering, duplicate prevention, Korean IME, native link preservation, missing/throwing analytics, stale/hidden/abandoned states, no persistence and stable dynamic masking. `npm run build`, all 44 `npm test` commands and `git diff --check` passed. Tracked dist files and the hashed service worker are synchronized by the standard build. Patched desktop browser verification passed on `https://7117b725.perfusion-tools.pages.dev/` at implementation commit `b09e64b4e234bb730de81d3980ceef82d7832061`: Korean alias `산소전달` resolves to GDP, synthetic unmatched text shows the no-match message, Escape clears/hides results, `heparin` / `protamine` resolve to Heparin, and native result selection navigates successfully. Search leaves the home URL unchanged. Body/input/results masking attributes are all true and no GA4/Clarity vendor scripts are inserted on the excluded preview host. GitHub CI and Cloudflare preview build passed. Restricted payloads and production/opt-out/storage behavior were verified using the real UI script plus sender in the deterministic local harness; actual production collector requests and vendor recordings were not inspected. The browser does not provide a network interception/emulation surface here, so browser success is limited to preview UI and DOM evidence; physical mobile/IME keyboard verification remains separate.

Manual GA4 review remains necessary: keep Enhanced Measurement Site Search, form interactions and other automatic collection disabled as described in the P0 audit. Register `result_count_bucket` and `tool_slug` as event-scoped custom dimensions if reporting by these fields is required; these discovery events should not become clinical calculation key events. Clarity Strict masking / dashboard unmask overrides and actual masked recordings require account access and have not been verified here. Search-result-zero ratio describes recorded settled searches, including pauses during editing; it does not prove a search defect. Selection event counts are not a matched user-level conversion rate and cannot identify which unmatched query or synonym failed. No new keyword dashboard or claim of improved clinical outcomes is included.
