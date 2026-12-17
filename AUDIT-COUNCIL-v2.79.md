# Council Audit & Batch E1/E2 Delivery — Lavishome v2.79.0

**Date:** 2026-12-18  
**Baseline:** v2.78.0 live; this release executes Batch E1 (CSP phase 2) fully and Batch E2 partially.

---

## 1. Verification Gates (v2.79.0)

| Gate | Result |
|---|---|
| Unit tests | **145 passed**, 0 failed |
| Lint | OK — **739** unique i18n entries, 96 source files clean |
| CSP audit | **0 inline style attributes · 0 inline `<style>` blocks · 0 `setAttribute('style')`** — CSP `style-src 'self'` strict |
| Module / render | **81** modules load, all views render |
| Bundle raw | entry **85 KB**, CSS **67 KB**, initial **152 KB**, 60 chunks, max chunk **82 KB** |
| Bundle gzip | entry **28 KB**, CSS **13 KB**, initial **41 KB**, max chunk **23 KB** |
| Bundle brotli | entry **24 KB**, CSS **12 KB**, initial **36 KB**, max chunk **21 KB** |
| Build warnings | **0** |
| E2E (local/mock, strict CSP headers) | **10 passed** — includes print popup under strict CSP, dynamic styles via CSSOM, encryption, wipe, mobile cards/overflow, axe 22 routes |
| Real Postgres/Neon E2E | 1 passed (API unchanged from v2.78; CI job/branch automation in place) |

---

## 2. Batch E1 — CSP phase 2 (DONE)

| Item | Delivered |
|---|---|
| Static inline styles | **648 occurrences → 203 utility classes** in `src/styles/utilities.css`, linked from `index.html` and print popup. |
| Dynamic inline styles | **21 occurrences → `data-dyn-style`** + `src/style-runtime.js`: parses declarations, applies via CSSOM (`el.style.setProperty(prop, value, priority)`) and cleans attribute; MutationObserver covers modals/dynamic innerHTML. |
| Print popup | Removed inline `<style>` from `printDocument` + 3 `print.js` style blocks (`tag-sheet`, `sj-sheet`, `dm`) → `src/styles/print.css`; popup loads external same-origin `print.css` + `utilities.css`; dynamic `@page` applied via `adoptedStyleSheets`; `print-doc.js` imports `applyDynamicStyles` (copied by build). |
| App HTML | `noscript` paragraph uses class; print doc-head right-align uses utility class. |
| CSP header | `vercel.json`: `style-src 'self'` (removed `'unsafe-inline'`). `tools/serve.mjs` sends identical strict CSP for E2E validation. |
| Enforcement | `tools/csp-audit.mjs` now fails build on any inline style attr, `<style>` block, `setAttribute('style')`, or non-strict CSP; baseline `0`. |
| E2E proof | New test opens invoice print popup under strict CSP: external print CSS applied (`toolbar` position fixed, `h1` 18px), `adoptedStyleSheets >= 1`, dashboard bar chart dynamic height via CSSOM, zero CSP console errors. |

**Traceability note:** v2.76 report mentioned “~1,300” inline styles due to double-counting; actual baseline was **670**, all migrated in v2.79.0.

---

## 3. Batch E2 — Decomposition & Product Polish (PARTIAL)

| Item | Status | Delivered / Remaining |
|---|---|---|
| **CODE-01 split master/inventory** | **Partial** | Extracted `src/ui/views/master-ops.js` (22 KB): drivers/transports/fleet, categories/collections manager, warehouses/cards, `renderOperational`/`mountOperational`; `master.js` 103→81 KB. **Remaining:** master still 81 KB; `inventory.js` 95 KB; `sales.js` 106 KB; `payments.js` 71 KB; not yet all under ~50 KB. |
| **UX-01 shared filters + analytics** | **Partial** | `listToolbar` now used by **Pelanggan, Pemasok, and Stok** (joining Penjualan/Pembelian); dashboard analytics block exists (6-month chart + peak + legend + styling). **Remaining:** Customer/Supplier filter panels still toggle while Stok/transactions are inline; no extra dashboard empty-state/analytics redesign. |
| **I18N-01 threshold test** | **Done (test)** | Added EN dictionary coverage threshold + required core vocabulary test (min. 739 entries); 739 unique entries. Dynamic seed data remains data as documented. |
| **A11Y-02 real-device + screenshots** | **Checklist only** | `A11Y-CHECKLIST.md` written (VoiceOver/TalkBack/NVDA, flows, responsive checks, visual baseline plan). **Not built:** real-device execution and committed Playwright screenshot baselines. |

---

## 4. Not Built / Open Items (honest)

1. **Full under-50 KB view decomposition** — master 81 KB, inventory 95 KB, sales 106 KB, payments 71 KB still large; only `master-ops.js`, `payment-proof.js`, `payment-statement.js`, `pagination.js`, `labels.js`, `migrate.js` extracted so far.
2. **Remaining filter UX differences** — Customer/Supplier collapsible filter panels vs inline filters on Stok/transactions.
3. **Real-device a11y validation & visual regression screenshot baselines** — checklist documented, execution/baselines not done.
4. **`utilities.css` delivery** — currently unhashed `/src/styles/utilities.css` (not counted in hashed bundle budget); could fold into hashed CSS or minify separately.
5. **Existing threat-model caveats** — encryption is at-rest only (plaintext in memory while unlocked); JSON exports/backups remain plaintext.
6. **Neon verification branch** `br-empty-cherry-a1uhyhe3` still exists pending owner confirmation to delete.

---

## 5. Next Schedule

### Batch F1 — Finish decomposition (P1, ~3–4 days)
- Split `inventory.js`: move print-tags/share/add-stock modals into `inventory-modals.js`, detail panels into `inventory-detail.js`.
- Split `sales.js`: invoice form/delivery fields into `sales-delivery.js` / `sales-form.js`.
- Split `master.js` products/variants render + dialogs into `master-products.js`; target each module ≤ ~50 KB; run module/render/E2E/budget gates.

### Batch F2 — Product polish & device QA (P2, ~2–3 days)
- Make Customer/Supplier filters inline like Stok/transactions (or share a single filter panel component); add dashboard empty-state analytics polish.
- Capture Playwright visual baselines in Chromium Linux CI; execute and sign off `A11Y-CHECKLIST.md` on real devices (VoiceOver/TalkBack/NVDA).
- Move `utilities.css` into hashed build pipeline or minify/hash it.

---

*Council gates green for v2.79.0: strict CSP live, 0 inline styles, 145 unit tests, 10 E2E passed. Remaining items above are explicitly not built or partial.*
