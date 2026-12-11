# Cannula pressure-drop source provenance — 2026-12-11

Display-only follow-up to the AI usability reviews. No curve points, test media text or source URLs were changed.

## Current state (224 datasets)

| Source link | Datasets |
|---|---|
| Manufacturer domain (medtronic.com, livanova.com, getinge.com) | 153 |
| External host (distributor or CDN) | 21 |
| No public link recorded | 50 |

Test medium: 141 datasets mention water/H2O; 83 say the medium is not specified by the source.

No dataset links to a specific PDF page yet (`#page=`).

## What the site now shows

- External-host links are labelled `Open PDF (external host)` with a note naming the host and asking to verify against the manufacturer's current document. An external host may still be operated by the manufacturer (for example a CDN); the label only states that the domain is not a manufacturer domain.
- Comparing curves where some were tested in water and others have an unspecified medium shows a `Test media differ` caution under the target-flow table.

## Data follow-up (needs primary documents)

### External host — find the manufacturer-hosted copy

| Manufacturer | Source label | Datasets | Current host |
|---|---|---|---|
| LivaNova | LivaNova Adult Cannulae - Femoral Cannulae brochure | 10 | imko.ru, replantmed.hu, www.medicare-hellas.gr |
| LivaNova | LivaNova Adult Cannulae - Minimally Invasive Cardiac Surgery Cannulae brochure | 2 | replantmed.hu |
| LivaNova | LivaNova Aortic Arch Cannulae brochure | 9 | d2wzb2yxq0vcns.cloudfront.net |

### No public link — add the manufacturer document URL

| Manufacturer | Source label | Datasets |
|---|---|---|
| Getinge / Maquet | Arterial HLS cannulae product pressure-flow graph | 1 |
| Getinge / Maquet | Avalon Elite manufacturer pressure-drop-vs-flow graph | 7 |
| Getinge / Maquet | Getinge/Maquet HLS Arterial Cannula pressure-drop chart and product order table | 10 |
| Getinge / Maquet | Getinge/Maquet HLS venous cannula product order table and PVL 2155 pressure-drop chart | 1 |
| Getinge / Maquet | Getinge/Maquet HLS venous cannula product order table and PVL 2355 pressure-drop chart | 1 |
| Getinge / Maquet | Getinge/Maquet HLS venous cannula product order table and PVL 2555 pressure-drop chart | 1 |
| Getinge / Maquet | Getinge/Maquet HLS venous cannula product order table and PVL 2955 pressure-drop chart | 1 |
| Getinge / Maquet | Getinge/Maquet HLS venous cannula product order table and PVS 1938 pressure-drop chart | 1 |
| Getinge / Maquet | Getinge/Maquet HLS venous cannula product order table and PVS 2138 pressure-drop chart | 1 |
| Getinge / Maquet | Getinge/Maquet HLS venous cannula product order table and PVS 2338 pressure-drop chart | 1 |
| Getinge / Maquet | Getinge/Maquet HLS venous cannula product order table and PVS 2538 pressure-drop chart | 1 |
| LivaNova | LivaNova Adult Cannulae - Minimally Invasive Cardiac Surgery Cannulae brochure | 2 |
| LivaNova | LivaNova Single Stage Right Angle Bullet Tip Venous Return Cannulae with Suture Ring brochure | 4 |
| LivaNova | LivaNova Single Stage Right Angle Lighthouse Tip Venous Return Cannulae brochure | 14 |
| LivaNova | LivaNova Single Stage Straight Bullet Tip Venous Return Cannulae brochure | 4 |

### Page anchors

Adding the chart page (`#page=N`) to each manufacturer PDF link would let the Details panel open the exact chart. Page numbers must be read from the PDF itself; they were not guessed here.
