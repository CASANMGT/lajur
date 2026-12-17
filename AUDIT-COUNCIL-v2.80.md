# UI/UX · Accessibility · Feature · Functional Council Audit — Lavishome v2.80.0

**Date:** 2026-12-18  
**Audited release:** v2.80.0 (baseline v2.79.0 live + fixes)  
**Live:** https://lavishome.vercel.app  
**Method:** 24-route desktop + 360 px mobile crawl under strict CSP, 15 detail-route render + axe scan, interactive search/filter/navigation/keyboard flows, print popup/encryption regression, code inspection of the four councils.

---

## 1. Executive Verdict

Core flows are healthy and automated gates pass. This audit found **2 concrete defects**; both are **fixed in v2.80.0**. Everything else is a prioritized improvement/gap list, not a release blocker.

| Gate | Result |
|---|---|
| Unit tests | **145 passed** |
| Lint / i18n | 739 unique EN entries, 97 source files clean |
| CSP audit | 0 inline style attrs, 0 `<style>`, 0 `setAttribute('style')`; `style-src 'self'` strict |
| Modules / render | 81 modules load; all views render |
| Bundle raw / gzip / brotli | entry 85/28/24 KB; CSS 67/13/12; initial 152/41/36; max chunk 82/23/21 KB |
| E2E (strict CSP headers) | **10 passed** (print popup under CSP, encryption, wipe, mobile cards/overflow, 22-route axe, server-auth mock) |
| Full route crawl | 24 routes: axe serious/critical **0**, landmark-unique **0**, mobile 360 overflow **0**, page/console errors **0** |
| Detail crawl | 15 detail/settings routes render; axe serious/critical **0**; keyboard menu/modal Escape OK; only CSP map error found → fixed |

---

## 2. Confirmed Defects Fixed in v2.80.0

| ID | Council | Finding / Evidence | Fix |
|---|---|---|---|
| BUG-01 | UI/UX + Feature + Security | **Google Maps iframes blocked by strict CSP.** Customer detail (`#/pelanggan/CUS-0002`) and delivery address map (`sales.js`) load `https://www.google.com/maps?...&output=embed`, but CSP had no `frame-src` so it fell back to `default-src 'self'`. Detail crawl logged: `Framing 'https://www.google.com/' violates Content Security Policy directive "default-src 'self'"`; map preview blank. | Explicit **`frame-src https://www.google.com https://maps.google.com`** added to `vercel.json` and `tools/serve.mjs`; `script-src`/`style-src` remain strict `'self'`. Detail crawl re-run clean (0 console errors). |
| BUG-02 | Accessibility / Mobile | **Stacked mobile table cells lost column context for screen readers.** Labels were rendered only via CSS `td::before { content: attr(data-label) }`, which assistive tech does not expose. Numeric/text cells in stacked tables (Stok, Laporan, Opname, Master, detail) were announced without their column header. | `router.enhanceRenderedDom` now sets `aria-label="<header>: <cell text>"` on **non-interactive** cells (cells containing links/buttons/inputs keep native controls untouched). E2E 22-route axe stays green. |

---

## 3. What the Audit Verified Working

- **Search/filter behavior** (debounced): Customer search `Klinik` → 1 result; status `inactive` → 1; Supplier search `Sinar` → 1; origin `import` → 1; Stok list 11 rolls → search `RL-0001` → 1; `transit` status → valid empty state; Sales search `INV-0003` → 1; Purchasing search `PO-0001` → 1. Reset buttons restore all rows.
- **Toolbar unification**: shared `listToolbar` renders on Pelanggan, Pemasok, Stok, Penjualan, Pembelian; no console errors after CSP migration.
- **Navigation & keyboard**: mobile sidebar opens via hamburger and closes with Escape; Master Kelola menu opens, ArrowDown/Escape closes; modal Escape closes and clears modal root.
- **Master operational tab**: drivers/warehouses render; Driver & Gudang modals open/close after `master-ops.js` extraction.
- **CSP strictness**: 0 inline styles/`<style>` blocks/`setAttribute('style')`; print popup loads external `print.css` + `utilities.css` and dynamic `@page`; dynamic CMS styles applied via CSSOM (0 leftover `data-dyn-style`).
- **Data/security regression**: encryption unlock/wrong-passphrase/disable; local wipe; real-Postgres server API E2E (v2.78 path unchanged).

---

## 4. Council Findings & Recommendations (not yet built)

Priority: **P1** next sprint · **P2** polish · **P3** nice-to-have.

### Council A — UI / Visual / UX
| ID | Pri | Finding / Improvement | Effort | Recommendation |
|---|---|---|---|---|
| UX-01 | P2 | **Filter pattern inconsistency**: Pelanggan/Pemasok use a collapsible “Filter” panel; Stok/Penjualan/Pembelian show inline fields. | 1d | Standardise one filter pattern (inline on desktop; sheet/popover on mobile) and show active filter chips near the toolbar. |
| UX-02 | P2 | **Maps auto-embed customer addresses**: rendering an iframe sends the address to Google on page open (privacy + third-party dependency). | 0.5–1d | Replace auto-iframe with a click-to-load placeholder (“Tampilkan peta (Google Maps)”) + existing “Buka Maps” link; keeps CSP tight and avoids leaking PII by default. |
| UX-03 | P2 | **Dashboard empty states**: chart shows zero-height bars if no posted invoice; conversion card shows 0% when no samples. | 0.5d | Add explicit empty-state copy + link to create invoice/sample; keep analytics block. |
| UX-04 | P3 | Topbar shows company + role while sidebar repeats company/version; could use topbar for breadcrumb/current page context instead. | 0.5d | Optional visual cleanup; verify H1 not duplicated. |
| UX-05 | P3 | `utilities.css` is unhashed `/src/styles/utilities.css` (not minified / not in bundle budget). | 0.5d | Fold generated utilities into hashed CSS or minify separately and include in budget. |
| UX-06 | P3 | Mobile card labels appear via uppercase pseudo-elements only; long labels can wrap awkwardly. | 0.5d | Visual polish after real-device review; consider truncation/2-line clamp. |

### Council B — Accessibility
| ID | Pri | Finding / Improvement | Effort | Recommendation |
|---|---|---|---|---|
| A11Y-01 | P2 | **Real-device a11y pass not executed** (VoiceOver/iOS, TalkBack/Android, NVDA/Windows); checklist exists in `A11Y-CHECKLIST.md`. | 1d | Execute checklist, log issues, verify mobile stacked cards with screen reader after BUG-02 fix. |
| A11Y-02 | P2 | **No committed visual regression baselines**; CSP migration touched 58 files and utility classes. | 1–2d | Generate Playwright screenshot baselines in Chromium Linux CI (dashboard, Master, Stok, Laporan mobile, print popup, settings privacy). |
| A11Y-03 | P3 | Interactive stacked cells (buttons/links) still rely on native control text; cell context not announced when navigating cell-by-cell. | 0.5–1d | Add hidden header context via `aria-labelledby` on cells or use explicit card markup on mobile for action tables. |
| A11Y-04 | P3 | `prefers-reduced-motion`: verified for axe scans; verify sheet/toast transitions respect it on real hardware. | 0.5d | Include in A11Y-01 device pass. |

### Council C — Feature / Product
| ID | Pri | Finding / Improvement | Effort | Recommendation |
|---|---|---|---|---|
| FEAT-01 | P1 | **Default PINs remain usable indefinitely** (`2468/8642/1357/4321`); banner warns but does not force change. | 1d | Require PIN change after first login in server mode (or block default PIN outside demo), log/confirm on manager dashboard. |
| FEAT-02 | P2 | **Backup JSON is plaintext**; local-at-rest encryption exists but export/import bypasses it. | 1–2d | Add optional passphrase-encrypted backup (`AES-GCM` using `crypto.js`) with format marker and import prompt; keep plaintext export as explicit fallback. |
| FEAT-03 | P2 | **Cloud conflict is whole-document overwrite** (explicit user choice); no row-level merge. | 2–3d | Keep explicit choice; add pre-overwrite diff summary (changed collections/counts) and “download local backup before overwrite”. |
| FEAT-04 | P2 | **Printed documents/i18n**: UI chrome has EN dictionary, but printed docs and dynamic seed notes stay Indonesian. | 1–2d | Add print-doc label map for EN or explicitly label documents “Indonesian” in EN mode; keep data as-is. |
| FEAT-05 | P2 | **No offline shell/PWA**; app relies on network for initial load (local data works, assets may not). | 2–3d | Optional service worker caching hashed chunks; out of scope if online-only is accepted. |
| FEAT-06 | P3 | Sample-stock legacy caveat: v25 datasets merged by older code may lack original per-PT split metadata. | 1d | Provide one-time audit/reconciliation report for affected collections. |

### Council D — Functional / Data / QA
| ID | Pri | Finding / Improvement | Effort | Recommendation |
|---|---|---|---|---|
| FUNC-01 | P1 | **UI transaction flows only partially Playwright-covered**: create invoice/payment/return/internal PO/opname posting are covered by domain unit tests, not end-to-end browser flows. | 2d | Add Playwright flow suite: create sales invoice + pay + partial payment proof + return; create PO + receive; opname count/review/post; assert UI and persisted counts. |
| FUNC-02 | P2 | **Module sizes still >50 KB**: `sales.js` 106 KB, `inventory.js` 95 KB, `master.js` 81 KB, `payments.js` 71 KB, `purchasing.js` 71 KB. | 3–4d | Finish Batch F1 extraction (inventory modals/detail, sales form/delivery, master products/dialogs). |
| FUNC-03 | P2 | No explicit test for utility-class CSS parity (computed styles before/after CSP migration). | 1d | Screenshot baselines (A11Y-02) plus spot computed-style assertions for key components. |
| FUNC-04 | P2 | Real-DB server E2E requires `E2E_DATABASE_URL` or Neon secrets; not exercised on every PR until configured. | 0.5d | Configure repo secret `NEON_API_KEY` + var `NEON_PROJECT_ID` so the existing `server-e2e` job auto-creates/deletes a branch. |
| FUNC-05 | P3 | Cached data/retention: no automatic expiry of local data on shared devices beyond manual wipe. | 1d | Optional auto-lock/expiry setting (e.g., clear local cache after N days idle) in Settings → Data. |

---

## 5. Recommended Next Batches

### Batch G1 — Product safety & functional E2E (P1, ~3–4 days)
1. **FUNC-01** Playwright transaction flows (invoice → payment → return, PO → receive, opname count → post).
2. **FEAT-01** Default-PIN change enforcement (server mode) + manager visibility.
3. **FEAT-02** Passphrase-encrypted backup export/import.
4. Configure `NEON_API_KEY`/`NEON_PROJECT_ID` secrets so server-e2e runs automatically (FUNC-04).

### Batch G2 — UX & accessibility polish (P2, ~3–4 days)
1. **UX-02** click-to-load Google Maps placeholder (privacy + CSP minimal).
2. **UX-01** unified filter pattern across Customer/Supplier/Stok/transactions with active filter chips.
3. **UX-03** dashboard chart/conversion empty states.
4. **A11Y-01/02** real-device pass + Playwright Linux screenshot baselines; **A11Y-03** action-cell context.
5. **UX-05** hash/minify `utilities.css` and include in budget.

### Batch G3 — Decomposition & scale (P2/P3, ~4–5 days)
1. **FUNC-02** finish view decomposition under ~50 KB each.
2. **FEAT-03** conflict diff summary + pre-overwrite backup.
3. **FEAT-04/05** print localization options, optional offline shell.
4. **FEAT-06 / FUNC-05** legacy sample audit tool; optional retention/auto-lock.

---

## 6. Not Built / Honest Residual List
- Default-PIN enforcement, encrypted backup export/import, click-to-load map consent, unified toggle/inline filter panel, dashboard empty states, view decomposition under 50 KB, real-device a11y execution, screenshot baselines, hashed `utilities.css`, offline PWA, row-level cloud merge. All are listed above with priority/effort; none are claimed as done in v2.80.0.

*Prepared by the UI/UX, Accessibility, Feature and Functional council panel against v2.80.0, 2026-12-18.*
