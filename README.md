# Perfusion Tools

**A browser-based calculator suite for CPB & ECMO Perfusionists**

[perfusiontools.com](https://perfusiontools.com) is a lightweight, privacy-focused collection of web calculators designed for perfusionists working in cardiopulmonary bypass (CPB) and ECMO. Calculations run locally in the browser; calculator inputs and results are not intentionally sent to the server through the calculators. The optional feedback form stores the submitted rating/comment and limited anonymous browser metadata as described below.

---

## Calculators

| Tool                          | Description |
|-------------------------------|-------------|
| **BSA Calculator**            | Supports Mosteller, DuBois, Haycock, and other formulas with obesity adjustment options |
| **Goal-Directed Perfusion (GDP / DO₂i) Calculator** | Evaluates pump flow against oxygen delivery index targets |
| **Oxygen Extraction Ratio (O₂ER)** | Compare saturation and content methods, calculate DO₂i and VO₂i and track readings in memory |
| **Heparin Management**        | Weight-based CPB heparin dosing with obesity safety adjustments |
| **Predicted Hematocrit**      | Estimates post-dilution hematocrit considering circuit prime, blood products, and EBV |
| **Lean Body Mass (LBM) Calculator** | Boer, Hume, and other LBM estimation formulas |
| **Priming Volume Calculator** | Calculates tubing prime volume based on diameter and length |
| **Pediatric Echo Z-Score Calculator** | BSA-based normal range prediction for pediatric cardiac structures (aortic annulus, mitral valve, tricuspid valve, MPA/LPA/RPA, etc.) using PHN inverse prediction |
| **Time Calculator**           | Tracking for CPB time, cross-clamp time, total procedure time, and more |
| **Unit Converter**            | Flow rate, pressure, and other common unit conversions |
| **Quick Reference**           | Intraoperative reference for ACP, RCP, HCA, MUF, and other key concepts |

---

## Features
- **Mobile-friendly** — Fully optimized for use on smartphones and tablets in the OR and ICU
- **Transparent formulas** — Every calculator displays the exact equations and clinical references
- **Installable & offline capable** — Can be installed to the home screen (PWA). A service worker caches every calculator page after the first visit; online requests are always network-first so deployed formula changes apply immediately, and each deploy gets an automatic content-hash version (`npm run build` writes it into `dist/sw.js`).
- **Privacy by design** — No accounts and no intentional collection of patient inputs, calculator inputs, calculated results, hospital names, or IP addresses through the feedback form


## Privacy and feedback data

When a user submits calculator feedback, PerfusionTools stores the submitted rating and optional comment. The feedback record also stores limited metadata: page path, calculator key, language, device type, app version, commit SHA when available, and an anonymous browser-generated `visitor_id`.

The `visitor_id` is generated in `localStorage` and is used only for feedback prompt frequency control, duplicate prevention, and lightweight rate limiting. It is not a login identity and should not be treated as a reliable unique-user analytics identifier.

PerfusionTools does not intentionally collect or store patient inputs, calculator inputs, calculated results, hospital names, or IP addresses through the feedback form. Users should not include patient-identifiable information in feedback comments.

---

## Who Is This For?
- Adult and pediatric cardiac surgery perfusionists
- ECMO Specialists
- Cardiac anesthesiologists
- Pediatric cardiologists (especially the Z-score tool)

---

## Disclaimer
All calculators on this site are provided for **educational and reference purposes only**.  
They are **not approved medical devices**.  
Clinical decisions must always be made by qualified healthcare professionals based on comprehensive patient assessment and institutional protocols. These tools do not replace clinical judgment.

---

## Feedback
Bug reports and feature suggestions are welcome through the feedback form on each calculator page or by email at admin@perfusiontools.com.

---

## License
See [LICENSE](./LICENSE).
