# Council Re-Audit — Lavishome v2.73.0

**Date:** 2026-12-17  
**Scope:** latest working tree + live behavior; 5 councils (UX/Visual, Accessibility/Mobile, Performance/Code Health, ERP Functional/Data, Security/Cloud).  
**Baseline:** v2.72.0 bundler/IndexedDB/CI + v2.73.0 P2 backlog, schema 26.  
**Verification run:** 134 unit tests, 70 module checks, all-view render, bundle budget, 5 Playwright/axe E2E tests.

---

## 1. Council Verdict Table

| Council | v2.72 Status | v2.73 Update / Remaining Verdict |
|---|---|---|
| 1 — Product Experience & Visual Design | Metric cards + empty states fixed | 🟡 Good; still inconsistent page chrome (topbar title repeats H1, some raw enums, filter patterns differ) |
| 2 — Accessibility & Mobile | Traps/inert/tabs/menus/focus/touch mostly fixed | 🟡 Strong improvement; remaining non-top-level panels, some icon labels, table semantics, hover-on-touch |
| 3 — Performance & Code Health | IDB blobs, esbuild lazy routes, 53 chunks | 🟢 Major lift; remaining per-mutation IDB clone and full re-render on search keystrokes |
| 4 — ERP Functional & Data Integrity | C4–L1 fixed | 🟢 Much safer; remaining H1 internal PO role checks + already-merged sample-stock caveat |
| 5 — Security, Cloud Sync & Privacy | P0 auth/conflict/hardening live | 🟢 Architecture safe; remaining default PIN policy, whole-document overwrite semantics, local PII at rest |

---

## 2. What Is Verified Working Now

- **Build/perf:** esbuild entry **74 KB**, CSS **65 KB**, initial **139 KB**, **53 lazy chunks**, max chunk **98 KB**; hash + immutable cache; bundle budget enforced in CI.
- **Persistence:** IndexedDB `lajur-idb` (`kv`, `blobs`), blob extraction/restoration, hydrate-after-localStorage-clear tested in Playwright.
- **E2E/A11y:** 5 Playwright tests pass; axe critical = 0 on Dashboard & Produk; language toggle `html[lang]` verified; 360px mobile overflow test passes.
- **Functional:** schema 26 migration runs once for v25 datasets; project part ledger, sample stock composite key, return validation, PT ownership, due dates, credit limit, internal price, production freeze/QC, ID/audit sequences covered by 134 tests.
- **Security:** no sync key in client bundle; old key returns 401; HttpOnly server session; role-restricted push; CSP/HSTS/XFO/Permissions-Policy; critical dependency audit 0.

---

## 3. Latest Findings & Gaps

### Council 1 — UX / Visual
1. **Topbar and page H1 duplicate context** (e.g. “Pembelian” + “Daftar pembelian”); breadcrumb Customer/Supplier “Master Data” points to Produk & Varian.
2. **Raw enums still printed in views**: order/deposit/return/opname statuses in Laporan, `d.kind`/`r.status` in invoice detail; mixed “due/Aging/Statement PDF” jargon.
3. **Filter patterns still differ** per page (Sales/Purchasing now share `listToolbar`, but Customer/Supplier hidden filter panel and Stok filterbar remain different).
4. **Raw tables on mobile** for Stok hierarchy, Laporan, Master variant, Opname: horizontal scroll only for some pages.
5. **Dashboard charts/legends** visually inherit tokens but not a dedicated analytics block/empty state.

### Council 2 — Accessibility / Mobile
1. **Non-top-level tabs** (Pembayaran Masuk/Keluar, possibly sub-tabs) point `aria-controls` to a fallback region but lack their own `role="tabpanel"` wrapper; nested tabs do not move focus to content.
2. **Table semantics**: data tables still lack `<caption>`/`scope="col"` in most views; `.table-wrap` is now focusable region but has generic label.
3. **Icon-only controls**: some dynamic `.prod-more-btn`/`.pay-more-btn` rely on `title`, not `aria-label`; check dynamic labels after render.
4. **Hover rules** still unwrapped on touch devices; `.table-wrap` scrollbars hidden in some views.
5. **i18n coverage**: 140+ new EN entries added, but dynamic notes/labels and some view-specific strings remain Indonesian; duplicate dictionary keys warning in build.
6. **ARIA expanded controls** from view handlers may not always update after dynamic menu re-render; global Escape handles visible panels only.

### Council 3 — Performance / Code Health
1. **IDB write on every mutation**: `store.persist()` does `structuredClone` + full dataset traversal + IDB transaction on each update; no debounce/coalescing. At 2.4 MB + images this can add 20–40 ms per mutation on low-end phones. Recommend queued/debounced IDB save with `requestIdleCallback` or 250 ms trailing save, flush on `pagehide`.
2. **Search re-render per keystroke**: Sales/Purchasing search calls `store.emit()` → full shell re-render each character. Recommend local list filtering or 150–200 ms debounce.
3. **Large view modules remain**: `sales.js` (~1.6k lines), `inventory.js`, `master.js`, `payments.js`; only `migrate.js` split from `store.js` this round. Shared duplicated list/pager/payment-proof functions still exist.
4. **`byId` cache** invalidates on array length change (push/filter) and still caches stale entries for replace-in-place arrays of same length; acceptable but document/guard.
5. **Bundle budget uses raw bytes only**; add gzip/brotli budgets and CI lint/knip/dead-export check.
6. **Route chunks**: dynamic imports good, but shared chunk graph includes 50+ chunks; consider manual chunk grouping for `vendor`/`domain` and preload next likely view.

### Council 4 — ERP Functional / Data
1. **H1 partial**: internal PO pricing is now master-derived and cancel is PT-scoped, but `shipInternalPO`/`receiveInternalPO` still trust company claim without requiring role manager; add role assertion and stock-reservation hold before ship if concurrent orders matter.
2. **Sample stock already-merged caveat**: schema 26 runs migration once for v25 devices, but historical v25 datasets that were already merged by old code may not retain original per-PT split metadata; audit current cloud sampleStocks after migration and reconstruct where possible from location/company.
3. **Whole-document sync overrides** remain explicit user choice; no row-level merge/diff. Server snapshots mitigate but two simultaneous devices can still lose one device’s local change after “Timpa dengan data lokal”.
4. **M1 persistence**: quota failure is visible (toast + banner), but `store.update` keeps in-memory state; if both localStorage and IDB fail, reload loses last edits unless cloud push completes. Consider commit rollback or read-only mode on dual failure.
5. **Migration tests**: schema 26 assertions updated; add fixture for already-v25 merged sample stock behaviour.

### Council 5 — Security / Cloud / Privacy
1. **Default PINs** (`2468`, `8642`, `1357`, `4321`) remain active until manually changed; add “must change default PIN” policy/banner or force reset flow for production.
2. **IDB/local PII unencrypted at rest**; attachments are Blobs but any XSS/user with device access can read. Recommend device lock confirmation, encrypted IndexedDB option (WebCrypto + user PIN key), or minimal PII fields.
3. **Server auth E2E** not covered in CI: Playwright runs local fallback (no `/api/auth`), so server session/login/conflict/restore flows are only tested via API unit tests. Add preview/DB-backed E2E stage with Neon branch or test endpoint mock.
4. **Rate limiter in-memory per serverless instance**; distributed rate limiting not yet on `/api/auth/login`/`/api/cloud` (only server DB lockout for login; admin endpoints no rate limit).
5. **CSP `style-src 'unsafe-inline'`** still required by templates; migrate inline style attributes to classes/nonces.
6. **Old `LAJUR_SYNC_KEY` Vercel env may still exist**; API ignores it, but remove env var to reduce secret exposure surface.
7. **Session/CSP details**: session cookie rolling expiry absent (fixed 8h), logout removes current session only; inactive user sessions are checked per request via DB join (good).

---

## 4. Recommended Next Priorities

### P1 — Next sprint (high value)
1. **Debounce/coalesce IDB + search input** and flush-on-unload; add IDB unit/fake-indexedDB tests.
2. **Force/guide default PIN change** + add Vercel env cleanup and server-mode E2E on CI (Neon branch).
3. **H1 role checks** on internal PO ship/receive/cancel and add domain tests.
4. **Finish ARIA semantics**: tabpanel for pay-switch/nested tabs, table captions/scope, dynamic `aria-label` on icon buttons; run axe serious violations check.
5. **Split large views** into shared list/controller modules (customers/suppliers pagers, sales/payments proof modals, report label maps).

### P2 — Polish / scale
- Full EN coverage test + dedupe `i18n.js`; translate remaining dashboard/report/dynamic labels.
- Replace raw enum labels in Laporan/detail; consistent PageHead/breadcrumb/analytics block.
- Mobile table card fallback for Stok/Laporan/Opname/Master variants; touch-safe hover rules.
- CSP inline-style refactor; gzip bundle budget + lint/dead-code check; encrypted local storage/retention policy.

---

## 5. Follow-up Delivered in v2.74.0 (P1 Sprint)

- IDB save debounced 250 ms + flush on `pagehide`/hidden; search Sales/Purchasing debounced 180 ms.
- Default PIN banner with quick change action; old `LAJUR_SYNC_KEY` removed from Vercel production and `.env.local`.
- Internal PO ship/receive/cancel require manager role + regression test.
- `pay-switch` tabpanel, table captions/`scope`, icon-button labels, lang-switch accessible name; axe **critical + serious** passes on Dashboard & Produk.
- `statementFrame` extracted to `src/ui/views/payment-statement.js` (alongside `src/data/migrate.js` split).
- Still recommended: larger view decomposition, full EN dictionary coverage + duplicate-key cleanup, server-mode E2E/Neon branch, IDB blob encryption/retention, gzip budget + lint, CSP inline-style removal, raw enum labels cleanup.

*Prepared by the five-council review panel against v2.73.0 working tree, 2026-12-17; updated follow-up v2.74.0.*
