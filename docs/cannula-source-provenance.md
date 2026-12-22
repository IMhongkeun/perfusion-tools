# Cannula pressure-drop source provenance — 2026-12-11

Follow-up to the AI usability reviews. Curve points and test-media text are unchanged; only source links and chart page numbers were added, and only where the linked document was checked against the digitized curves.

## Current state (224 datasets)

| Source link | Datasets |
|---|---|
| Manufacturer domain (medtronic.com, livanova.com, getinge.com) | 198 |
| External host (distributor or CDN) | 21 |
| No public link recorded | 5 |

Datasets with a chart page anchor (`sourcePage` → `#page=N`): 138.

Test medium: 141 datasets mention water/H₂O; 83 say the medium is not specified by the source.

## Documents checked on 2026-12-11 (copies supplied by the site owner)

| Document | Public URL used | Chart pages | Datasets |
|---|---|---|---|
| Medtronic Cannulae US Product Catalog (PDF dated 2025-12) | medtronic.com `cannulae-us-product-catalog.pdf` (already linked) | EOPA 3D 9, Select 3D II 10, EOPA 11, DLP Pediatric One-piece 13, Select Series Angled 18, NextGen Pediatric arterial 26 / venous 27, NextGen Femoral arterial & jugular 28, Multi-stage femoral 30, NextGen Bi-caval 32, DLP metal tip 40, DLP single stage 41, DLP right angle 43, DLP malleable 44, MC2 50–51 | 112 (page only) |
| Getinge HLS Cannulae brochure 32284 (DMS-0004352, © 2025) | getinge.com `hls_cannulae_brochure-32284-en.pdf` | 3 (arterial and venous charts) | 19 |
| Getinge Avalon Elite brochure 31961 (DMS-0005279, 07/2023) | getinge.com `avalon_elite_brochure-31961-en.pdf` | 2 | 7 |
| livanova.com product pages ("Performance chart" image) | one product page per order code (manufacturer domain) | — (HTML pages) | 19 |
| LivaNova Cannulation Solutions Product Catalogue 2024 (cross-check only, not linked) | — | Straight bullet tip 19, Right angle lighthouse tip 20, Right angle bullet tip with suture ring 21, Aortic root long needle 60 | — |

How the match was checked: chart page located by product family and order codes, then curve endpoints and axis ranges compared with the stored points (for example NextGen Bi-caval, HLS PAS 1315 / PVL 2955, LivaNova lighthouse 18–36 Fr, straight and right-angle bullet tips, long needle).

Notes:

- The Medtronic `sourceLabel` text still cites 2020 catalogue page numbers (for example MC2 "p. 39"); the `sourcePage` anchors follow the current PDF at the linked URL.
- The site owner recalls that the LivaNova curves were digitized from the livanova.com product-page performance charts, so datasets link the product page for their order code. The 2024 catalogue charts (18–36 Fr for the lighthouse tip) were used only to cross-check the stored curves.
- RV-41012, RV-41014, RV-41016, RV-41038 (lighthouse tip) and V900-02 (bullet tip with suture ring, 32 Fr) are listed in LivaNova safety information and older catalogues, but their product pages no longer open on livanova.com and they are not in the 2024 catalogue. The datasets are kept (the product is still in use) and marked `sourceAvailability: "withdrawn"`; the site says the source is no longer publicly available and points to the current IFU or the manufacturer.
- The Medtronic NextGen portfolio brochure (3 datasets) was not supplied, so it has no page anchor.

## Still open

### External host — find a manufacturer-hosted copy

| Manufacturer | Source label | Datasets | Current host |
|---|---|---|---|
| LivaNova | LivaNova Adult Cannulae - Femoral Cannulae brochure | 10 | imko.ru, replantmed.hu, www.medicare-hellas.gr |
| LivaNova | LivaNova Adult Cannulae - Minimally Invasive Cardiac Surgery Cannulae brochure | 2 | replantmed.hu |
| LivaNova | LivaNova Aortic Arch Cannulae brochure | 9 | d2wzb2yxq0vcns.cloudfront.net |

### No public link (`sourceAvailability: "withdrawn"`)

| Manufacturer | Product | Size | Order code |
|---|---|---|---|
| LivaNova | Single Stage Right Angle Lighthouse Tip Venous Return Cannulae — Right Angle Lighthouse Tip, Wire-reinforced Tubing | 12 Fr | RV-41012 |
| LivaNova | Single Stage Right Angle Lighthouse Tip Venous Return Cannulae — Right Angle Lighthouse Tip, Wire-reinforced Tubing | 14 Fr | RV-41014 |
| LivaNova | Single Stage Right Angle Lighthouse Tip Venous Return Cannulae — Right Angle Lighthouse Tip, Wire-reinforced Tubing | 16 Fr | RV-41016 |
| LivaNova | Single Stage Right Angle Lighthouse Tip Venous Return Cannulae — Right Angle Lighthouse Tip, Wire-reinforced Tubing | 38 Fr | RV-41038 |
| LivaNova | Single Stage Right Angle Bullet Tip Venous Return Cannulae with Suture Ring — Right Angle Bullet Tip with Suture Ring, Wire-reinforced Tubing, V900-02 short angled tip 1.4 cm | 32 Fr | V900-02 |

The femoral, MICS and aortic arch brochures above are older LivaNova documents; their order codes (for example FA-119, A252, A212) are not in the 2024 catalogue, so the existing links were kept.

### 2026-12-22 source review

- Medtronic US Cannula Catalog, PDF page 13 (printed page 12), DLP Pediatric One-piece Arterial Cannulae. Codes 77006, 77106, 77206 and 77306 share the same 22 samples. The four medium QC findings represent one region of one water curve. The plotted 6 Fr line rises smoothly around 0.285 L/min. The adjacent digitized points (0.25989, 51.66), (0.28530, 58.40), (0.29179, 64.24) produce a local change in slope.
- Independent vector check on the supplied PDF: approximate grid origin (512.127, 444.905) in page coordinates, 38.88 points per L/min and 0.5443 points per mmHg. At 0.2853 L/min, the path center is roughly 67 mmHg. The stored point lies about 0.79 PDF points away from the path, compared with a stroke width of 1.08 points. The steep line and narrow x-axis make this sensitive to calibration. This is a review flag, not a replacement measurement. Retain the original samples, range, QC limits and interpolation pending independent re-digitization.
- LivaNova CP Product Catalogue, printed p. 43, lists all nine RCS self-inflating 14 Fr variants. The RCS-11114 product link verifies a representative model only. The existing shared F14 pressure curve is attributed to the Cardioplegia Products brochure. The product listing does not independently validate that curve across all configurations.
