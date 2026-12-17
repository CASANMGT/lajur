# Council Batch G2/G3 Delivery — Lavishome v2.81.0

**Date:** 2026-12-18  
**Scope:** execute Batch G2 (UX & accessibility polish) and Batch G3 (decomposition & scale) from `AUDIT-COUNCIL-v2.80.md`; **P1 Batch G1 intentionally skipped** per owner request (default-PIN enforcement, encrypted backup export, transaction Playwright suite, Neon secret setup).

---

## 1. Verification Gates (v2.81.0)

| Gate | Result |
|---|---|
| Unit tests | **147 passed**, 0 failed |
| Lint | OK — 739 unique i18n entries, **99** source files clean |
| CSP audit | 0 inline style attrs · 0 `<style>` · 0 `setAttribute('style')`; `style-src 'self'` strict |
| Module / render | **84** modules load, all views render |
| Bundle raw | entry **85 KB**, CSS **77 KB** (now includes minified `utilities.css`), initial **163 KB**, 61 chunks, max chunk **81 KB** |
| Bundle gzip | entry **28 KB**, CSS **16 KB**, initial **44 KB**, max chunk **23 KB** |
| Bundle brotli | entry **24 KB**, CSS **14 KB**, initial **38 KB**, max chunk **21 KB** |
| Build warnings | 0 |
| E2E (strict CSP) | **12 passed** — added click-to-load map test + inline filter & stock action-modal test |

---

## 2. Batch G2 — Delivered

| ID | Status | Delivery |
|---|---|---|
| UX-02 click-to-load maps | **DONE** | New `src/ui/views/map-embed.js`: detail Customer and delivery form now show “Peta dimuat atas permintaan” instead of auto-embedding the customer address. Clicking “Tampilkan peta” creates the Google Maps iframe on demand (`referrerpolicy=no-referrer`); `syncMapBox` updates URL when address changes. E2E verifies no iframe before click and google iframe after. |
| UX-01 unified filters | **DONE (pattern)** | Customer & Supplier filter controls moved inline into shared `listToolbar` (Status/Tipe; Status/Asal/Kategori) with badge **“N filter aktif”**; collapsible toggle panels removed. Stok/Transactions were already inline via `listToolbar`. |
| UX-03 dashboard empty states | **DONE** | Manager and Sales 6-month chart cards show an explicit empty state (“Belum ada penjualan terbit” + link to Penjualan) when no revenue exists; unit test added. |
| A11Y-03 action-cell context | **DONE** | Stacked mobile table cells with interactive controls now carry `aria-label` = column header (non-interactive cells keep `header: content`). E2E 22-route axe remains green. |
| A11Y-04 modal autofocus race | **DONE** | Modal/drawer autoFocus timers now skip stealing focus if focus is already inside the dialog; fixes fast-typing/Playwright race where text could append into the first field. |
| UX-05 utilities CSS | **DONE (minified + budgeted)** | `utilities.css` and `print.css` are minified during build; `/src/styles/utilities.css` is included in initial CSS bundle budget (hence CSS raw/gzip increase). Still served from stable URL (print popup needs it), not content-hashed. |
| A11Y-01 real-device pass | **NOT BUILT** | Checklist remains in `A11Y-CHECKLIST.md`; real-device execution pending. |
| A11Y-02 screenshot baselines | **NOT BUILT** | No committed Playwright visual baselines yet (cross-platform CI baseline still pending). |

---

## 3. Batch G3 — Delivered / Partial

| ID | Status | Delivery |
|---|---|---|
| FUNC-02 decomposition | **PARTIAL** | Extracted `src/ui/views/inventory-modals.js` (36 KB: `openAddStock`, `openPrintTags`, `openStockShare`) + `inventory-shared.js` (`rollStatus`); `inventory.js` **95→60 KB**. E2E opens Tambah Roll, Tag A4, and Info stok WhatsApp modals after split. Remaining: `sales.js` 106 KB, `master.js` 81 KB, `payments.js` 71 KB, `purchasing.js` 71 KB, `inventory.js` 60 KB — not all under ~50 KB yet. |
| FEAT-03 conflict diff + backup | **DONE (UI/unit tested)** | `cloud-sync.js` computes changed collection keys via `datasetDiffKeys` when entering conflict and includes them in status detail/message; Settings cloud panel shows “Perbedaan data lokal vs cloud: …”; both conflict resolutions (tarik cloud / timpa cloud) auto-download local JSON backup before replacing data. Unit test covers diff keys; browser conflict E2E not yet automated. |
| FEAT-04 print localization | **NOT BUILT** | Printed docs still Indonesian-only labels; UI has ID/EN toggle. |
| FEAT-05 offline shell/PWA | **NOT BUILT** | No service worker/offline caching. |
| FEAT-06 legacy sample audit | **NOT BUILT** | No reconciliation tool for old merged v25 sample metadata. |
| FUNC-05 retention auto-lock | **NOT BUILT** | Manual local wipe + encryption exist; no automatic expiry/auto-lock setting. |

---

## 4. Verification Details
- Unit tests **147** (new: dashboard empty state render, datasetDiffKeys; existing crypto/auth/privacy/labels/i18n tests).
- E2E **12** (new: maps click-to-load and inline filters + inventory action modals; all prior encryption, print CSP, wipe, mobile cards/overflow, 22-route axe, server-auth mock pass).
- CSP audit clean across 48 files, strict `style-src 'self'`, `frame-src` limited to Google Maps hosts.
- Build: 84 modules load, 0 warnings; budget raw/gzip/brotli within limits.

---

## 5. Remaining / Not Built (honest)
1. **P1 Batch G1 intentionally skipped**: default-PIN enforcement, encrypted backup export/import, Playwright transaction workflow suite, Neon CI secrets configuration.
2. **Full view decomposition <50 KB**: sales, master, payments, purchasing, inventory remain above 50 KB (inventory down to 60 KB; master-ops 22 KB, inventory-modals 36 KB extracted).
3. **Real-device accessibility pass & Playwright screenshot baselines** (A11Y-01/02).
4. **Print document localization / offline PWA / legacy sample reconciliation / auto-lock retention**.
5. **Conflict resolution browser E2E** not automated (unit diff test only).
6. **utilities.css not content-hashed** (minified + budgeted, stable URL for print popup).
7. **Neon verification branch** `br-empty-cherry-a1uhyhe3` still exists pending owner confirmation.

---

## 6. Suggested Next Focus (when P1 lifted)
- **Batch H1**: configure Neon secrets + Playwright transaction flows + default-PIN enforcement + encrypted backup export.
- **Batch H2**: split `sales.js` (invoice form/delivery sections) and `master.js` (products/variants) to reach ≤50 KB; add screenshot baselines in Linux container; complete print localization and retention auto-lock.

---

*Prepared by the council review panel against v2.81.0, 2026-12-18. Batch G1 P1 items intentionally skipped per request.*
