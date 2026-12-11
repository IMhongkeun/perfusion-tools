# P3-1: Contextual clinical content links

## Baseline audit

Based on main `ffce2d8050b1be9ea5a4327f4ff937fa7fd828e3` after user-authorized merge of #236. Existing calculator workflow links are already present for BSA, LBM, Priming Volume, Predicted Hct and GDP. GDP and Cannula Pressure Drop already have generated, bidirectional links to selected weekly research entries. Clinical Reference already exposes five topics (temperature, ACP, RCP, circulatory arrest and MUF), plus existing Circuit Pressure and Cannula page cards. These connections are retained rather than duplicated.

Clinical Reference has no dedicated adult CPB anticoagulation topic; its latest pediatric medical ECMO UFH research does not match the adult CPB Heparin calculator's scope. No Heparin-to-pediatric-ECMO connection is added. Other tools without a direct match to the existing topics are left unmapped. No clinical explanation, guideline value, formula or study summary is rewritten and no new study is published or independently re-reviewed.

## New connections

| Calculator | Clinical Reference topic | Return link purpose |
| --- | --- | --- |
| GDP | `#temp` | Temperature-management context alongside existing oxygen-delivery and temperature-reference features |
| Predicted Hct | `#muf` | Hematocrit volume-balance context alongside existing MUF notes; no MUF endpoint is inferred |
| Time Calculator | `#acp`, `#rcp`, `#tca` | Interval records alongside cerebral-perfusion and circulatory-arrest notes; no safe-duration inference |
| Unit Converter | `#acp`, `#rcp` | Flow/pressure unit conversion alongside existing reference notes; no new target |

Each calculator gets one small static Clinical Reference block below the existing content. A grouped return-link section below the Clinical Reference notes links back to the four tools. Existing Tailwind/lower-section styling is reused, with native keyboard-focusable links and minimum 44px link height. The calculator controls, layouts, clinical text, global navigation and mobile navigation are unchanged.

The existing `data/research-tool-links.json` / build renderer also connects Clinical Reference to `/research/2026-10-25/#pmid-42911832`, the already published observational emergency hemiarch temperature study. The study card links back to Clinical Reference. The mapping text explicitly says the study establishes neither a temperature target nor a validated safe arrest duration. The original study body and all 22 published entries remain unchanged. Existing GDP/Cannula research mappings are unchanged. No new generator or runtime code is needed.

## Privacy and routing

Links contain only fixed public paths and topic/paper identifiers. No input values, calculated results, search text or case details are copied into URLs. Existing topic/PMID routing and header offsets handle deep links. P0's query/fragment analytics exclusion remains in place: topic and paper fragment visits intentionally do not initialize analytics. No new analytics event, Clarity exception/unmasking or advertising behavior is added.

## Validation

- Standard `npm run build` regenerates research cards, the Clinical Reference research block, tracked dist HTML and content-hashed service worker.
- Existing workflow-link suite extended to check exact topic destinations, bidirectional links, no duplicate blocks, known topic resolution, source/dist synchronization, native links and the absence of executable controls.
- Existing research architecture tests cover the new mapping in both directions, exact study anchors, historical study-body preservation, repeated-build determinism and removal of generated mappings.
- `npm run build`, all 44 `npm test` commands and `git diff --check` passed. Byte comparisons confirm shared runtime/analytics, clinical datasets and original content/controls are preserved. GitHub CI and Cloudflare preview build passed for implementation commit `37d836cd391870bce97a3114c3615a631cf4e6cb`. Patched desktop browser verification passed on `https://bbaf6c0c.perfusion-tools.pages.dev/`: followed all seven calculator-to-topic links, all four topic-page return links, and the Clinical Reference/research-card pair in both directions. Correct topic details open for temperature, MUF, ACP, RCP and circulatory arrest; the temperature detail starts approximately 103px below the viewport top, and the study anchor approximately 96px. At the available 1357px viewport, the reference page has no horizontal overflow and all nine contextual links measure 44px high. Body masking remains true and no GA4/Clarity scripts are inserted on preview. Physical mobile/touch testing, other browser engines and vendor recordings remain unverified. No clinical test values were needed for this link-only change.

No P3-2 monthly report automation, new clinical recommendations, SEO changes, dependency changes or production merge/deployment for P3-1 is included.
