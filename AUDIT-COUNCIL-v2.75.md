# Council Re-Audit — Lavishome v2.75.0

**Date:** 2026-12-18  
**Scope:** latest working tree (v2.74 P1 sprint + v2.75 P2 polish batch), schema 26.  
**Method:** code inspection, cold `npm run build`, Playwright + axe (desktop & 360px mobile), production API/live behavior verification, direct import of every view and helper module.

---

## 1. Verification Gates

| Gate | Result |
|---|---|
| Unit tests (`node --test`) | **138 passed**, 0 failed |
| Lint (`tools/lint.mjs`) | OK — 700 i18n entries unique, 90 source files clean |
| Module check (`tools/check.mjs`) | 75 modules loaded, 0 failed |
| Render check | all views render (manager/operator/sales as applicable) |
| Bundle raw | entry **81 KB**, CSS **67 KB**, initial **148 KB**, 55 chunks, max chunk **98 KB** |
| Bundle gzip | entry **27 KB**, CSS **13 KB**, initial **40 KB**, max chunk **30 KB** |
| Bundle brotli | entry **23 KB**, CSS **12 KB**, initial **35 KB**, max chunk **27 KB** |
| E2E (`playwright`) | **7 passed** — server-auth mock flow, smoke/nav, language toggle, IDB hydration, mobile 360px overflow (7 routes), mobile table cards, axe 10 routes |
| Axe serious/critical | **0** across Dashboard, Master, Penjualan, Pembayaran, Stok, Laporan, Opname, Pelanggan, Pemasok, Pembelian |
| Live | verified after deployment (version, bundle hash, cloud rev 14, schema 26, no error box) |

---

## 2. Council Verdict Table (Latest)

| Council | Status | Remaining / Honest Gaps |
|---|---|---|
| 1 — Product Experience & Visual Design | 🟢 Good; polish left | Raw enums removed from Laporan/detail/print/dashboard; Customer/Supplier breadcrumb no longer misroutes to Produk & Varian; mobile table cards added. Remaining: topbar title still repeats H1, filter patterns differ between pages, no dedicated analytics block/empty state on charts. |
| 2 — Accessibility & Mobile | 🟢 Strong | Tabpanels/aria-controls/roving tabindex, table captions & `scope`, dynamic icon labels, axe serious/critical 0 on 10 routes, stacked table cards at ≤700px, 37 hover blocks wrapped in `@media (hover: hover)`. Remaining: real-device screen-reader/keyboard pass, `aria-expanded` sync after some dynamic menu re-renders, contrast audit beyond axe automated checks. |
| 3 — Performance & Code Health | 🟢 Good | IDB persistence debounced 250ms + flush on `pagehide`, search debounce 180ms, lazy route chunks, compressed (gzip+brotli) budgets enforced, lint gate in build. Remaining: large views still monolithic (`sales.js` ~109 KB, `master.js` ~103 KB, `inventory.js` ~96 KB); `src/vendor/qrcode.js` still emits a CommonJS-in-ESM build warning; no dead-export analysis beyond lint patterns. |
| 4 — ERP Functional & Data Integrity | 🟢 Solid | H1 manager checks on internal PO ship/receive/cancel, schema 26 samples, enum label maps shared (`labels.js`), label translation audit improved. Remaining: whole-document cloud overwrite is still user-chosen semantics (no row-level merge); DB-backed E2E for server/cloud not built; v25 datasets already merged by old code may lack original split metadata. |
| 5 — Security, Cloud & Privacy | 🟢 Architecture safe; privacy debt | No sync key in bundle; server session/HttpOnly cookie; old `LAJUR_SYNC_KEY` removed from Vercel & `.env.local`; default-PIN banner + change flow verified in mocked server-auth E2E; CSP/HSTS/XFO/Permissions-Policy headers live. **Not built:** local PII encryption at rest, automatic retention policy/device wipe, removal of CSP `style-src 'unsafe-inline'`, real Postgres/Neon-branch E2E, distributed rate limiting (current limiter is per serverless instance). |

---

## 3. Built in This Batch (v2.75.0)

1. **i18n cleanup**
   - Removed **94 duplicate keys** from EN dictionary; **700 unique** entries remain, all non-empty.
   - Added **127** static UI translations (reports, payments, deliveries, opname, sample, print/PDF labels).
   - Audit of rendered views: Indonesian-looking untranslated chunks **282 → 163**; remaining entries are mostly data values/notes/lot codes or words identical in EN (`Status`, `Total`, `Master Data`, numbers/units).
   - New `tests/i18n.test.js` and lint check prevent duplicate/empty dictionary regressions.

2. **Human-readable enums**
   - New `src/ui/labels.js` (roles, deposit status, return type/status, audit action prettifier).
   - Reports now use domain maps for order/deposit/return/opname/production statuses instead of raw codes.
   - Sales invoice detail, Dashboard, Projects, print/PDF (transfer, invoice, sales order, PO, task type), and driver schedule now show labels, not enum codes.

3. **Mobile card fallback & touch**
   - `enhanceRenderedDom` adds `.stack-mobile` and header-derived `data-label` to non-`.desktop-table` `table.data` tables.
   - CSS stacks rows into cards at ≤700px: covers Stok, Laporan, Opname, Master and remaining detail tables.
   - 37 `:hover` rule blocks wrapped in `@media (hover: hover)`.
   - Breadcrumb Pelanggan/Pemasok now correctly points to Dashboard instead of Produk & Varian.

4. **Compressed budgets & lint**
   - `bundle-budget.mjs` enforces raw + gzip + brotli limits for entry, CSS, initial load and largest lazy chunk.
   - `tools/lint.mjs` runs in `npm run build` / CI: i18n duplicates/empty, `debugger`, `console.log` in app source, `eval`/`new Function`, inline event handlers, committed `.only` tests.

5. **Shared helpers / decomposition (partial)**
   - `src/ui/views/pagination.js` shared by Pelanggan & Pemasok.
   - `src/ui/views/payment-statement.js` (prior batch) and `src/data/migrate.js` remain extracted.
   - `tests/ui-helpers.test.js` covers label maps and pager rendering.

6. **Server-auth E2E and broader axe**
   - New Playwright spec mocks `/api/auth/*` to test server-mode login, default-PIN banner, change PIN, banner clearing, logout.
   - Axe now checks 10 key routes for serious/critical violations.
   - Fixed two real findings found during this batch: notification button accessible-name mismatch, and stock-more button label mismatch.

---

## 4. Not Built / Not Claimed (Honest List)

- **DB-backed server/cloud E2E with a real Neon branch** — not built. Current server-auth E2E mocks `/api/auth`; production cloud/auth endpoints are covered by API unit tests and live verification only.
- **Local PII encryption at rest & retention policy** — not built. IndexedDB/localStorage are plaintext (blobs already separated in `blobs` store), no automatic expiry or remote wipe.
- **CSP inline-style removal** — not built. `style-src 'self' 'unsafe-inline'` remains because views use many inline style attributes and dynamic bar widths; needs class/token refactor or nonces.
- **Full decomposition of large view modules** — only partial. `sales.js`, `master.js`, `inventory.js`, `payments.js`, `purchasing.js` still exceed ~70–109 KB and retain duplicated list/proof helpers.
- **100% translation of dynamic data** — not claimed/not built. Seed notes, customer names, task titles, lot codes, and runtime Indonesian notes stay as data; UI chrome dictionary is deduped and covered.
- **Distributed rate limiting / server-side session rolling expiry** — not built; current rate limiter is per serverless instance and session expiry is fixed 8h.
- **Cleanup of qrcode CommonJS warning** — not built; build still prints the `commonjs-variable-in-esm` warning for `src/vendor/qrcode.js`.

---

## 5. Next Recommendations (Priority Order)

1. **P1 — Real Neon branch E2E** in CI: provision ephemeral branch, seed default users/dataset, run login/cloud push/pull/conflict/restore against real Postgres; keep mocked spec as fast smoke.
2. **P1 — Privacy at rest**: optional device passphrase/PIN-derived key for local dataset (WebCrypto AES-GCM), explicit retention/device-wipe control in Settings, plus documented backup retention policy.
3. **P1 — CSP tighten**: replace inline style attributes in templates with utility classes/tokens; consider nonce/hash for dynamic style needs; then drop `'unsafe-inline'` from `style-src`.
4. **P2 — View decomposition**: extract shared payment proof/quick-payment modals from sales/payments, shared list toolbar/table helpers, split inventory/master tabs into modules; monitor budget after each move.
5. **P2 — Product polish**: remove topbar/H1 duplication on pages, unify filter controls (listToolbar) across Customer/Supplier/Stok, add dedicated analytics block for charts; finish remaining dynamic i18n where safe.
6. **P2 — Security hardening**: move auth/cloud rate limiting to shared store (Upstash/Postgres), add rolling session refresh, clean qrcode bundle warning.

---

*Prepared by the five-council review panel against v2.75.0, 2026-12-18. All automated council gates pass; remaining items above are explicitly not built or partially built.*
