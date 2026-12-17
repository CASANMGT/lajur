# Lavishome — Council Audit Report & Improvement Checklist

> **Latest council report & batch delivery:** see [`AUDIT-COUNCIL-v2.81.md`](./AUDIT-COUNCIL-v2.81.md) (Batch G2/G3 delivery: click-to-load maps, unified inline filters, dashboard empty states, inventory split, conflict diff + backup; remaining list). Previous: [`AUDIT-COUNCIL-v2.80.md`](./AUDIT-COUNCIL-v2.80.md), [`AUDIT-COUNCIL-v2.79.md`](./AUDIT-COUNCIL-v2.79.md), [`AUDIT-COUNCIL-v2.78.md`](./AUDIT-COUNCIL-v2.78.md), [`AUDIT-COUNCIL-v2.77.md`](./AUDIT-COUNCIL-v2.77.md), [`AUDIT-COUNCIL-v2.76.md`](./AUDIT-COUNCIL-v2.76.md), [`AUDIT-COUNCIL-v2.75.md`](./AUDIT-COUNCIL-v2.75.md), [`AUDIT-COUNCIL-v2.73.md`](./AUDIT-COUNCIL-v2.73.md). This file retains the v2.69 baseline checklist.

**Audit date:** 2026-12-17  
**Audited release:** v2.69.0 (schema 25); UX regression fixes included in v2.69.1  
**Live URL:** https://lavishome.vercel.app  
**Repo:** `C:\Users\claux\OneDrive\Documents\Default Project\Lajur`  
**Scope:** Product experience, accessibility/mobile, performance/code health, ERP functional/data integrity, security/cloud sync.  
**Method:** code inspection (read-only), live browser checks across Dashboard, Laporan, Pelanggan, Pemasok, Pembayaran, Produk & Varian, Stok & Roll, plus test/build inspection (`130 passed`, 70 modules, render check).  
**Status:** Findings and proposals below are **pending owner approval** unless marked **DONE**. No P0/P1 items in this report have been implemented yet, except the metric-card consistency work shipped in **v2.69.0**.

---

## 1. The Five Councils

| # | Council | Mandate | Verdict |
|---|---------|---------|---------|
| 1 | **Product Experience & Visual Design Council** | Visual consistency, navigation, hierarchy, forms, filters, terminology, empty states, overall polish. | 🟡 Good baseline; needs shared UI primitives and consistency pass. |
| 2 | **Accessibility & Mobile Craft Council** | WCAG 2.2 AA, keyboard/focus, ARIA, forms, contrast, touch targets, responsive/mobile usage. | 🟡 Strong foundation (skip link, modal focus trap, reduced motion); menus/tabs/forms need work. |
| 3 | **Performance & Code Health Council** | Load size, rendering strategy, large-data behavior, persistence cost, test/DOM coverage, maintainability. | 🔴 Needs work before data volume and team size grow. |
| 4 | **ERP Functional Integrity & Data Governance Council** | Two-PT rules, stock/roll state, payments, returns, samples, pricing, backup/restore, migration, totals. | 🟡 Domain rules are largely enforced and tested; PT scoping and backup validation have gaps. |
| 5 | **Security, Cloud Sync & Privacy Council** | Auth/PIN, role enforcement, XSS boundaries, cloud API, secret exposure, conflict/data-loss safety, headers. | 🔴 Critical risk: sync key is shipped to every browser; cloud is last-write-wins single copy. |

**Overall verdict:** The application is feature-rich and the domain logic is disciplined, but it is **not yet production-safe for multi-user / multi-PT cloud use**. Council recommends approving **P0 security & data-safety** first, then **P1 reliability/accessibility/performance**, then **P2 polish**.

---

## 2. Executive Summary — Top 10 Findings

| Rank | ID | Finding | Severity | Council |
|------|----|---------|----------|---------|
| 1 | SEC-01 | Cloud sync key is embedded in `public/index.html` and sent to every browser, so any visitor can extract it and read/overwrite the whole workspace via `/api/cloud`. | **Critical** | 5 |
| 2 | SEC-02 | Authentication, role, and PT checks are client-side only; a user can change `localStorage`/JS state to act as manager or another PT. | **Critical** | 5 |
| 3 | SYNC-01 | Cloud sync is whole-dataset last-write-wins with no server-side revision history; a stale device or a 409 retry can overwrite newer data (this already happened once before rev 14). | **Critical** | 5 |
| 4 | DATA-01 | Every mutation clones/stringifies the whole ~2.4 MB dataset into `localStorage` (quota ~5–10 MB) and uploads the whole dataset after 1.2 s; storage-full or crash can lose recent edits. | **High** | 3/4 |
| 5 | FUNC-01 | Company scoping is incomplete: warehouse selector lists all PT warehouses; Bali dashboard uses company-scoped receivables but global payables; client checks can be bypassed. | **High** | 4 |
| 6 | A11Y-01 | Custom menu panels (Kelola, ⋯ product/payment/stock menus) lack full keyboard/menu behavior; tabs lack tabpanel/arrow-key support; form errors are not wired to `aria-describedby`/`aria-invalid`. | **High** | 2 |
| 7 | PERF-01 | Router eager-imports every view and heavy libraries (`jsqr`, `qrcode`); raw public bundle ≈ 2.16 MB with no code splitting/minification; every render replaces full page HTML. | **High** | 3 |
| 8 | SEC-03 | Security headers are minimal (no CSP/frame-ancestors/Permissions-Policy/HSTS); print PDF pulls `html2canvas` + `jsPDF` from jsDelivr at runtime without SRI/self-host. | **High** | 5 |
| 9 | DATA-02 | Backup validation covers core FKs but misses newer collections/fields; migration drops Sheer/Aria by rule; no revision snapshots in cloud. | **Medium** | 4 |
| 10 | UX-01 | Page headers, tabs, filter bars, and table-to-card mobile patterns are inconsistent between modules; metric cards now unified (v2.69.0) but other shells still differ. | **Medium** | 1 |

---

## 3. Council 1 — Product Experience & Visual Design

### Checklist

| ID | Check | Status | Evidence / Observation | Proposed Improvement | Effort |
|----|-------|--------|------------------------|----------------------|--------|
| UX-01 | Metric/KPI card design consistent across pages | ✅ PASS | v2.69.0: `statCard` in `src/ui/views/common.js`; `.kpi-strip`, `.stat`, `.stat-icon` in `src/styles/app.css`; legacy `.cust-kpi`, `.pay-summary`, `.prod-summary` removed; 130 tests include unified KPI check. | Keep; add visual regression screenshots. | — |
| UX-02 | Header pattern consistent (title, breadcrumbs, tabs, actions) | ⚠️ WARN | Produk & Varian uses inline pill tabs + Kelola menu (`src/ui/views/master.js`); Customer/Supplier use custom `cust-head` + breadcrumb; Pembayaran uses `pay-switch`; other pages use `pageHead` + full-width `.tabs`. | Create shared `PageHead` presets (with optional breadcrumb, inline tabs, action menu) and migrate top pages. | M |
| UX-03 | Filter/search/export pattern consistent | ⚠️ WARN | Four patterns: `pay-filters` (Pembayaran/Produk), `cust-toolbar` + hidden `cust-filter-panel`, `filterbar` (Stok & Roll), ad-hoc inputs in Penjualan/Pembelian. Saved filters/export only on Pembayaran. | Shared `FilterBar` component (search, status, period/date, sort, export, saved filter) used on list pages. | M |
| UX-04 | Empty / loading / error states | ⚠️ WARN | Good empty states (`emptyState`, custom `.empty`) and toast; error boundary exposes raw `err.stack` in `router.js errorPanel`; no loading skeleton for cloud pull. | Friendly error panel (no stack in production), skeleton/“memuat cloud” state, retry button. | S |
| UX-05 | Modal & drawer consistency | ✅ PASS / ⚠️ | `openModal`/`openDrawer` in `src/ui/dom.js` share focus trap, Escape, backdrop close, return focus, error box. Some forms still very wide/dense (product/variant, payments). | Standardize footer button order/labels; keep destructive actions right-aligned; review long forms with section headers. | S |
| UX-06 | Long values & numeric readability | ⚠️ WARN | `.stat .value` uses `white-space: nowrap; text-overflow: ellipsis`; large Rupiah amounts can truncate on narrow cards without tooltip. | Compact currency rule (e.g. `Rp 14,5 jt` on cards with full value in `title`/detail) or adaptive font size; add full-value tooltip. | S |
| UX-07 | Terminology & language consistency | ⚠️ WARN | Indonesian primaries now consistent on Produk & Varian; EN dictionary (`src/ui/i18n.js`) still contains old terms (`Produk & Barang`, `Tagihan & Pembayaran`) and many new labels lack EN mappings. | Add translation coverage test; update dictionary to current nav/report labels; decide which pages are bilingual. | M |
| UX-08 | Mobile table/card behavior | ⚠️ WARN | `.mobile-cards` used in payments/sales some lists; complex tables (variant table, inventory hierarchy, reports, suppliers detail) rely on horizontal scroll inside `.table-wrap`; dense actions. | Define one rule: primary transaction lists get card view; analytical tables keep horizontal scroll with sticky first column and visible scroll hint. | M |
| UX-09 | Dashboard analytics design | 🟡 PARTIAL | KPI cards unified in v2.69.0; dashboard chart/legend, “Operasi gudang” compact cards, exceptions list, and report charts still use separate visual styles. | Define analytics blocks: chart card, compact metric row, exception list, trend label; apply to Dashboard + Laporan. | M |
| UX-10 | Destructive action clarity | ✅ PASS / ⚠️ | `confirmAction` used for delete/archive/reset; delete collection has guard messages; some inline danger buttons rely on color only. | Always include explicit verb + object in confirm title/button (e.g. “Hapus koleksi LUNA?”), keep danger icon/text. | S |
| UX-11 | KPI values on mobile | ⚠️ WARN | `.stat .label/.value/.meta` currently `nowrap + ellipsis` (`app.css`); on ≤700px with 2-column grid, long Rupiah values like “Rp 1.234.567.890” clip with no tooltip. | Let labels/meta wrap to 2 lines; never ellipsis numeric values; use compact currency scale/tooltip or 1-column money KPI layout on narrow screens. | S/M |
| UX-12 | Tablet topbar overflow (701–1020px) | ⚠️ WARN | Sidebar collapses at 1020px while `.hide-sm` only hides ≤700px; `.topbar-actions` is nowrap. Hamburger + title + warehouse + Mode + Simulasi + cloud + language + notification + account overflows 768–1020px. | Header priority budget: keep warehouse/notifications/avatar; move Mode/Simulasi/Cloud/language into overflow/account sheet below ~1180px; test 768/900/1020px. | M |
| UX-13 | Empty state lost on mobile cards | ❌ FAIL / HIGH | Penjualan/Pembayaran empty state lives inside `.desktop-table` (hidden ≤700px) while `.mobile-cards` renders without fallback (`sales.js:151/154`, `payments.js:396/398`, `521/523`); Pembelian PO list has no empty state. | Render one shared empty state outside desktop/mobile split (use `emptyState()` helper), mirrored in mobile cards. | S |
| UX-14 | Produk & Varian filter clips on mobile | ❌ FAIL / HIGH | Filter row reuses `.pay-filters` (`flex-wrap: nowrap`, children `flex:0 0 auto`); inline override sets `overflow:visible` not wrapping; at 390px selects/Import clip off-card under `body { overflow-x: clip }`. | Use shared responsive list toolbar: wrap on desktop, stack/collapse filter panel on mobile; stop reusing `pay-*` classes across pages. | S/M |
| UX-15 | Primary lists lack search + four filter patterns | ⚠️ WARN | Penjualan only status chips; Pembelian no search; Stok open filterbar; Customer hidden filter panel; Pembayaran nowrap saved-filter row; Laporan none. | Build one `ListToolbar` component (search, status, period, sort, active count, reset); adopt across list pages; optionally sync query in URL. | M/L |
| UX-16 | Raw enums & mixed language in reports/detail | ⚠️ WARN | Laporan shows raw order/deposit/return/opname statuses; invoice detail prints raw `kind`/`status`; mixed terms “due”, “Aging”, “Statement PDF”; nav groups mix Dashboard/Master Data/Business Transactions/Report & System; Customer vs Pelanggan vs Pemasok drift. | Central label maps for every status/type with Indonesian fallback; adopt one glossary (Pelanggan, Pemasok, Data Induk, Operasional Gudang, Transaksi Bisnis, Laporan & Sistem); add shared constants. | S/M |
| UX-17 | KPI row count vs grid columns | ⚠️ WARN | Pembelian conditional card removal leaves 2 cards in 4-col grid for manager vs 3 for others (`purchasing.js:67-71`); Penjualan picking renders 2 cards in 4-col grid (`sales.js:193-196`). | Use `.cols-2`/`.cols-3` based on fixed count or always render complete set; add render test asserting card count matches grid class. | S |
| UX-18 | Mobile vs desktop status mismatch | ⚠️ WARN | Penjualan desktop shows “Lunas”/danger for overdue (`sales.js:148-149`); mobile card shows `Rp 0` and always `warn` for outstanding (`sales.js:155-162`). | One invoice-status presenter returning label, tone, outstanding display; reuse in table and mobile card. | S |
| UX-19 | Inline `.stat` regression | ✅ FIXED in v2.69.1 | Direct `.stat` markup in customer detail (`customers.js:405`) and simulation (`simulation.js:49`) bypassed `statCard` and broke under new row layout; converted to compact `statCard` inside `kpi-strip`. | Audit remaining hand-written `.stat` uses; enforce `statCard` helper in tests. | — |
| UX-20 | Duplicate page title (topbar + H1) & breadcrumb target | ⚠️ WARN | Topbar title/sub repeats page `<h1>` on Stok/Laporan/Pengaturan; topbar says “Pembelian” while page title is “Penerimaan barang”; Customer/Supplier “Master Data” links redirect to Produk & Varian. | Topbar = context/breadcrumb, page = single `<h1>`; consistent tab titles; make “Master Data” non-link grouping or real landing page. | M |

### Deep Dive Notes

- The v2.69.0 metric unification removed the specific bug where the 4th Produk & Varian metric wrapped because `.pay-summary` (3 columns) overrode `.prod-summary` (4 columns). All metric strips now use the same icon + label + value + meta card.
- The next visible inconsistency is not the cards anymore, but the **page chrome**: header layouts, filter bars, and mobile table strategy differ page to page. This is the highest-ROI design system investment.
- Dashboard analytics would feel more cohesive if charts and compact metrics used the same tokens and spacing as KPI cards (e.g. chart card header pattern, consistent legend/empty-chart state).

---

## 4. Council 2 — Accessibility & Mobile Craft

### Checklist

| ID | Check | Status | Evidence / Observation | Proposed Improvement | Effort |
|----|-------|--------|------------------------|----------------------|--------|
| A11Y-01 | Landmarks, skip link, page titles | ✅ PASS | `public/index.html` has skip link + `#main`; router sets `document.title`; topbar/sidebar use nav/buttons. | Keep; add automated landmark/title checks. | — |
| A11Y-02 | Modal/drawer focus management | ✅ PASS / ⚠️ | Focus trap + Escape + return focus in `src/ui/dom.js`; `role="dialog" aria-modal="true" aria-labelledby`. Background content not marked `inert`/`aria-hidden`; no `aria-describedby` for description. | Add `inert` on `#app` while modal open, wire description id, ensure one live dialog root. | S |
| A11Y-03 | Custom menus keyboard accessibility | ❌ FAIL / HIGH | `.menu-panel` menus (`master-kelola-menu`, `prod-menu`, `pay-menu`, `stock-more`) toggle with clicks; no ArrowUp/Down/Home/End/Escape handling, no focus move into menu, no `role="menu"`/`menuitem`/`aria-controls`. Outside-click listener closes but focus can be lost. | Shared accessible `DropdownMenu` component: button `aria-expanded`/`aria-controls`, menu role, arrow keys, Escape closes and returns focus, click-outside closes, roving focus. | M |
| A11Y-04 | Tabs ARIA & keyboard | ❌ FAIL / HIGH | Tabs use `role="tab"` + `aria-selected` but no `role="tabpanel"`, `aria-controls`, `id`, roving `tabindex`, ArrowLeft/Right/Home/End. Affects master, sales, payments, reports, deliveries, inventory. | Shared `Tabs` helper + `tabpanel` wrapper; arrow-key navigation; keep URL hash/tab query sync. | M |
| A11Y-05 | Form labels, hints, errors | ⚠️ WARN | `field()` wires `<label for>` and hint; modal error box is not connected via `aria-describedby`/`aria-invalid`; server/domain error appears in `.notice-danger` but focus stays in submit/field. | Pass `aria-describedby` error id to fields, set `aria-invalid` on submit error, focus first invalid field or error summary (`role="alert"`). | S/M |
| A11Y-06 | Keyboard access to image zoom/rows | ✅ PASS / ⚠️ | `[data-zoom]` handled for click + Enter/Space in router; `tr[data-href]` clickable in dashboard/suppliers but maybe not keyboard reachable. | Add keyboard handler/tabindex for `tr[data-href]` or use real links in cells. | S |
| A11Y-07 | Touch target sizes on mobile | ⚠️ WARN | Mobile CSS sets 44–48px for `.btn`, `.input`, `.nav-link`; `.btn-sm` min-height 38px and `.prod-more-btn` 32px / `.pay-more-btn` small can be under 44px. | Raise mobile `.btn-sm`/icon buttons to ≥44×44px with adequate spacing; verify dense action columns. | S |
| A11Y-08 | Contrast & focus visibility | ⚠️ WARN | Token palette looks coherent, but no measured contrast audit; focused buttons/links rely on browser default unless CSS defines `:focus-visible`. | Add verified focus-visible ring token and automated axe/contrast check on key routes; fix any muted-on-ivory failures. | S/M |
| A11Y-09 | Mobile layout & iOS behavior | ✅ PASS / ⚠️ | `viewport-fit=cover`, safe-area padding, 16px inputs, no hover-only critical actions observed; 380px breakpoint collapses KPI grid. Test 320px/200% zoom; nowrap KPI values may truncate. | Add viewport tests at 320/375/768/1280; verify no horizontal overflow on key routes. | S |
| A11Y-10 | Reduced motion & live regions | ✅ PASS | Global `prefers-reduced-motion` rule; toast region `role="status" aria-live="polite"`; sync status not announced. | Add `aria-live="polite"` for cloud sync status chip; avoid moving/animated bars under reduced motion (global rule already shortens). | S |
| A11Y-11 | Language & i18n semantics | ⚠️ WARN | `applyLanguage`/observer translate DOM text; ensure `<html lang>` switches and dynamic content translation doesn't corrupt proper names/errors. Many new strings missing EN dict. | Set `document.documentElement.lang`; add missing dictionary entries + test that switching ID/EN and back is lossless for key routes. | S/M |

### Deep Dive Notes

- Biggest accessibility gap is **custom interactive widgets** (menus/tabs), not base semantics. Replacing them with two shared primitives (`DropdownMenu`, `Tabs`) fixes many pages at once and reduces duplicated event code.
- Modal focus trap is solid; marking the app `inert` while modal/drawer is open prevents screen-reader/virtual cursor users from wandering behind the dialog.
- Mobile body is generally well prepared (safe areas, 16px inputs, touch heights). Dense action cells and small icon buttons are the remaining risk.

---

## 5. Council 3 — Performance & Code Health

### Checklist

| ID | Check | Status | Evidence / Observation | Proposed Improvement | Effort |
|----|-------|--------|------------------------|----------------------|--------|
| PERF-01 | Code splitting / lazy loading | ❌ FAIL / HIGH | `src/ui/router.js` statically imports all 20+ views; heavy libs `public/jsqr.js` (≈257 KB) and `qrcode.js` (≈57 KB) loaded globally; no route-level chunks. | Dynamic `import()` per route; lazy load QR scanner/print/tax/report views; preload only dashboard/shell. | M |
| PERF-02 | Asset & CSS weight | ⚠️ WARN | `public/` total ≈ 2.16 MB raw; view files large (`sales.js` 108 KB, `master.js` 103 KB, `inventory.js` 96 KB, `app.css` 80 KB); no minification; external Google Fonts CSS. | Optional build minify/concatenate; self-host fonts with `font-display: swap`; prune unused CSS/print styles; measure gzip/brotli budget in CI. | M |
| PERF-03 | Large-data render cost | ⚠️ WARN | Full-page HTML re-render on every store emit/route change; products render all variants per card (261 SKUs), stock hierarchy renders roll subtrees, payments render desktop table + mobile cards simultaneously. | Render active tab only; defer/collapse heavy sections; virtualize long lists (inventory/movements/reports); targeted DOM updates where cheap. | L |
| PERF-04 | Persistence cost & quota | ❌ FAIL / HIGH | `store.js persist()` does synchronous `JSON.stringify(state.db)` on every commit; dataset ~2.4 MB JSON; proof/product images stored as data URLs inside same DB (up to 800 KB each); localStorage limit ~5–10 MB. | Move dataset to IndexedDB (async quota-safe), store image attachments in IndexedDB/Blob store or compressed thumbs, debounce writes, show quota warning + export prompt. | L |
| PERF-05 | Cloud upload payload & frequency | ⚠️ WARN | Every persistence event marks dirty and pushes the entire ~2.4 MB dataset after 1.2 s debounce; 30 s timeout; gzip used in browser via `CompressionStream` when available. | Delta/patch push per changed collection or at least coalesce/limit pushes; add server snapshot/history; compress with safe limits. | L |
| PERF-06 | Event listener hygiene | ✅ PASS / ⚠️ | Document-level listeners are mostly guarded (`masterDocMenusBound`, `payMenuDocBound`, `window.__lajurStockMoreClick`, shell nav key). View-level listeners rebind each render (expected), watch for duplicates in new views. | Centralize delegated listeners in one shell controller; add regression test/manual checklist for repeated navigation. | S/M |
| PERF-07 | Algorithmic hot spots | ⚠️ WARN | Many `db.rolls.filter(...)` scans repeated per row/card in render (`master.js` variant rows, inventory summary, dashboard metrics calls); stock/dashboard may become slow at 10× rows. | Pre-index maps (`skuId → rolls`, `productId → skus`, `customerId → invoices`) per render/selector; memoize derived metrics per db revision. | M |
| PERF-08 | Automated tests & CI | ⚠️ WARN | `node --test`: 130 invariant tests pass, module check 70, render check passes. No browser E2E, no axe/accessibility test, no visual regression, no bundle-size budget, no cloud API integration test in suite. | Add Playwright smoke for login/CRUD/cloud mock + axe checks; add bundle budget; add tests for cloud conflict/migration/backup validation. | M |
| PERF-09 | Code organization / duplication | ⚠️ WARN | Very large view modules mixing render, modals, mounts; duplicated capability tables (`src/ui/views/common.js`) and formatting/label logic; `i18n.js` dictionary grows manually. | Split views by tab/modal submodules, promote shared modal/form/list components, keep domain selectors pure and tested. | L |
| PERF-10 | External print/PDF dependency | ⚠️ WARN | `printDocument` dynamically imports `html2canvas@1.4.1` and `jspdf@2.5.1` from jsDelivr at click time in a new window (needs network, no SRI, supply-chain risk). | Bundle local PDF libs or generate PDF server-side/simple print stylesheet; if CDN kept, pin + SRI + offline fallback message. | M |

### Deep Dive Notes

- Performance is currently acceptable at seed scale in a fast local test, but the architecture pays a fixed large cost on load and on every save. The restored dataset (~2.2k rolls, 261 SKUs) already produces a ~2.4 MB JSON document; adding payment proof photos or product images can approach localStorage quota quickly.
- The single most valuable code-health change is moving the database persistence off synchronous whole-JSON `localStorage` into an async IndexedDB store with separate attachment blobs. This also reduces main-thread jank.
- Code splitting in the router is a medium effort with immediate load-time benefit because many heavyweight views (purchasing, production, reports, scan) are not needed for first paint.

---

## 6. Council 4 — ERP Functional Integrity & Data Governance

### Checklist

| ID | Check | Status | Evidence / Observation | Proposed Improvement | Effort |
|----|-------|--------|------------------------|----------------------|--------|
| FUNC-01 | Per-PT access scoping | ❌ FAIL / HIGH | Sidebar warehouse picker renders `activeWarehouses(db)` (all companies) in `src/ui/shell.js`, not filtered by user's `companyId`; `dashboardMetrics` filters receivables by company but `payablesAging(db)` has no company filter; route/role gates are client-side. | Filter warehouse options and all list/report queries by active user's company (with explicit cross-PT “internal” views allowed); server-side enforcement when cloud auth exists. | M |
| FUNC-02 | Internal sales JKT→Bali, internal PO Bali→JKT, 10% internal price | ✅ PASS | `src/domain/internal-po.js` enforces buyer≠seller, seller-only ship, buyer-only receive, `internalDiscountPct` clamped 0–50, default 10%; `shipInternalPO` creates/posts internal invoice and moves stock; invariants tests cover price & flow. | Keep; add negative tests for wrong-company ship/receive and manual price tamper audit trail. | S |
| FUNC-03 | Customer normalization/sharing between PTs | ✅ PASS / ⚠️ | `customersForCompany` returns own + `shared` + `internal`; `linkSimilarCustomers` marks shared + `sharedWith`; `createCustomer` sets `companyId`. | Document sharing rules in UI (badge “Dibagikan ke PT lain”) and ensure edit/merge cannot accidentally unshare operational history. | S/M |
| FUNC-04 | Stock/roll state machine & reservations | ✅ PASS | Strong assertions in `src/domain/sales.js`/`inventory.js` (`ROLL_MOVED`, `ROLL_RESERVED`, `INSUFFICIENT_AVAILABLE`, `DORMANT_PRODUCT`, quarantine/transit handling); `validateBackup` checks roll length/reservation. | Add property-based/invariant test for total roll metres conservation across receive/cut/sale/return/opname; audit UI flows that allow raw admin overrides. | M |
| FUNC-05 | Payments, overpayment, credit limit, edit/delete audit | ✅ PASS / ⚠️ | `recordPayment` rejects `OVERPAYMENT`; `updatePayment` validates max; `deletePayment` likely requires manager via UI but domain should assert capability/audit; credit limit enforced in `createInvoice` when `creditLimit > 0` and non-internal. | Add explicit audit entries + role assertion in domain for payment edit/delete; add combined payment idempotency guard/reference uniqueness check. | S/M |
| FUNC-06 | Purchases, receipts, returns, landed cost | ✅ PASS / ⚠️ | `purchasing.js` validates qty/price, rounds IDR consistently, allocates landed cost per unit, creates supplier bill; returns recalc bill amount and roll status; tests cover partial returns. | Add test for foreign-currency rounding drift (paidForeign vs amountForeign) and over-credit guard in returns. | S |
| FUNC-07 | Samples & deposits rules | ✅ PASS / ⚠️ | Samples free/paid/deposit without mandatory deposit (setting `sampleDepositRequired` can disable free); `createSampleBook` creates samples and decrements stock; deposit balance guarded in backup validation. | Ensure partial failure inside multi-item sample book rolls back (verify store clone transaction); add UI confirm when stock low. | S |
| FUNC-08 | Pricing history & 90-day confirmation | ✅ PASS | `sellPriceHistory`/supplier price history exist; variant UI shows `Cek harga · N hari`; test covers price change history. | Add guard against selling below HPP or unusual discount? Optional business rule; keep as configurable warning. | S |
| FUNC-09 | Backup/restore validation coverage | ⚠️ WARN | `validateBackup` checks core FKs; newer collections (sampleBooks, internalPOs, returns details, deliveries, supplier payments, production) are only partially checked or skipped in optional list; `importBackup` trusts validated clone without running `migrate`. | Expand validator to every current collection/FK/status; run `migrate()` after import when schema older; add fixture tests for old schema + corrupted refs. | M |
| FUNC-10 | Cloud data governance / audit trail | ⚠️ WARN | Audit trail stored inside dataset; cloud only keeps latest `jsonb` row (no revision history table); last-write-wins. | Server revision history (append-only snapshots or diff log), restore UI for owner, actor/device metadata, optional “lock” during opname. | L |
| FUNC-11 | Migration safety (Sheer/Aria, schema 21→25) | ✅ PASS / ⚠️ | v2.67 restored old rev 6 via `migrate()`; purge Sheer/Aria runs once when previous version <25; counts verified (50 collections / 261 SKUs / 2195 rolls). | Keep migration tests from schema 21 fixture; make purge explicitly previewed/logged rather than silent for future destructive migrations. | S |
| FUNC-12 | Date/time & timezone behavior | ⚠️ WARN | `todayJakarta()` used in many places; some code uses local `new Date()`/`toLocaleString` and date-only strings; `addBusinessDays`/due dates need edge tests around weekends/holidays. | Centralize Jakarta date service; add tests for month-end, weekend, DST-free Jakarta, due-date/aging buckets. | S/M |

### Deep Dive Notes

- The domain layer is the strongest part of the codebase: operations assert preconditions, avoid silent invalid states, and the invariant suite covers many edge cases. That should be preserved.
- The largest functional risk is **cross-PT data visibility**: the warehouse selector can show all warehouses even for a single-PT user, and several reports/metrics are not company-filtered consistently. In a two-PT deployment this leaks operational data and permits wrong-warehouse actions when client checks are bypassed.
- Backup validation is a safety net for imports/cloud pulls; it should know about every current collection before being treated as a hard gate.

---

## 7. Council 5 — Security, Cloud Sync & Privacy

### Checklist

| ID | Check | Status | Evidence / Observation | Proposed Improvement | Effort |
|----|-------|--------|------------------------|----------------------|--------|
| SEC-01 | Cloud sync key confidentiality & pre-login dataset exposure | ❌ **CRITICAL** | `tools/build.mjs` injects `window.__LAJUR_CLOUD_DEFAULT__` (including `key`) into `public/index.html`; deployed page source exposes workspace key to every visitor. Worse, `src/ui/router.js` calls `startCloudSync()` **before login**, which pulls the full remote dataset and persists it to `localStorage` (`lajur.v2.main`) — PIN/login is only a UI gate over data already delivered to the browser. `src/ui/views/settings.js` also pre-fills the key into a form input. | **Move sync/auth behind server:** remove key from client bundle; implement server session auth (per-user login / signed HttpOnly cookie) and call `/api/cloud` without client-held shared secret; gate sync until after authentication; never prefill secrets in inputs; rotate the exposed key after migration. | M/L |
| SEC-02 | Authentication & authorization boundary | ❌ **CRITICAL** | `src/data/auth.js` is explicit browser demo: PBKDF2 hash + sessionStorage session + role/user data all in browser; `sessionUser()` trusts an unsigned `sessionStorage` object — setting `{"userId":"u-mgr","expiresAt":9999999999999}` grants manager without PIN. Attempt counters live in localStorage and can be cleared. `createAccount`/`adminSetPin` have no caller role check; most domain functions trust caller-supplied `user` (e.g. `saveSettings`, `saveUser`); `actor` sent to cloud is `store.ui.role`. Capability tables live in `src/ui/views/common.js`. | Server-side auth + session; server validates every write (role, company, state transitions); derive actor/audit identity server-side; add role checks in privileged domain functions as defense in depth. Until then, treat as internal demo only. | L |
| SEC-03 | API input validation & abuse limits | ❌ FAIL / HIGH | `api/cloud.js`: key validation happens **after** reading the full body and `gunzipSync(raw)`; `MAX_DECOMPRESSED_BYTES` is 60 MB and decompression has no `maxOutputLength` (gzip bomb/OOM before auth). Oversize body throws → HTTP 500 instead of 413; raw `err.message` leaked on 500; no rate limiting; POST accepts `{ rolls: 2 }` as dataset (only object check); TLS to Neon sets `rejectUnauthorized: false` whenever `sslmode=require|neon.tech` appears. | Reject missing/invalid key before reading body; stream/compressed limit; `gunzipSync(raw, { maxOutputLength: 20 * 1024 * 1024 })` and RangeError→413; strict dataset schema/shape/size/nesting validation; sanitize 500 errors; rate limit; verified TLS (`verify-full`/provider CA); add CSP/frame-ancestors/Permissions-Policy/HSTS. | M |
| SEC-04 | Cloud conflict & data-loss safety | ❌ **CRITICAL** | `src/data/cloud-sync.js` `pushNow` catches **any** error (not only 409), pulls remote, then pushes local over remote; `pullNow` with local dirty pushes local over newer remote; `syncNow()` pushes without conflict detection; `pushing` boolean drops edits arriving mid-push and clears dirty even if edit not sent. No server revision snapshots; rev 6→7 historical overwrite incident proves risk. | Only handle genuine 409; on conflict fetch remote and present merge/choice or 3-way merge; server keeps append-only revisions with restore; mutation generation counter + pending-push queue; local backup before migration/push. | L |
| SEC-05 | Cloud backup/restore operations | ⚠️ WARN | Manual cloud pull/push exists in Pengaturan; pushing overwrites whole workspace; no automatic pre-push server snapshot; backup export is manual JSON download. | Automatic snapshot on every revision; owner UI to list/restore revisions; scheduled export retention; show last updated/actor from server. | M |
| SEC-06 | XSS / HTML injection boundaries | ❌ FAIL / HIGH | Many values interpolated raw into HTML attributes (`data-edit-sku`, `data-*`, `href="${i.href}"`, `<option value="${s.id}">`); `statCard()` inserts `value`/`meta` as raw HTML (e.g. plate number, dates); router error boundary interpolates `err.message`/`err.stack` raw; `deliveryTrackingUrl()` returns stored custom URL without re-validation (can be `javascript:` in forged/imported dataset); `validateBackup` does not validate ID charset/URL schemes/data URLs. | Escape every interpolation; make `statCard`/error rendering text-safe or require explicit safe-HTML wrapper; URL allowlist (`http:`, `https:`, internal `#/...`) at domain/backup/cloud validation; strict schema/type/ID charset validation for backup and cloud payloads; CSP defense in depth. | M/L |
| SEC-07 | Session & PIN policy | ⚠️ WARN | PBKDF2 120k iterations good for demo; 4–6 digit PIN weak space; default demo PINs remain active unless changed and shown on login; 8h session; 5 attempts/60s lock client-side (bypassable); `changePin` wrong current PIN doesn’t increment attempts; `createAccount`/`adminSetPin` don’t call `weakPin()`; settings accepts `1234`/`0000`. | Force PIN change / disable default PINs in production mode; require ≥6 non-weak digits on all create/reset paths; server-side lockout/rate limiting; remove demo credentials in production; MFA/magic link for owner; rotate default credentials. | S/M |
| SEC-08 | Dependency & third-party risk | ❌ FAIL / HIGH | `src/ui/excel.js` dynamically injects `xlsx@0.18.5` from jsDelivr without SRI (known advisories: CVE-2023-30533 prototype pollution, CVE-2024-22363 ReDoS); print imports `html2canvas@1.4.1` + `jspdf@2.5.1` from jsDelivr at runtime without SRI; Google Fonts external; `npm audit --omit=dev` flags critical transitive `cross-spawn@7.0.6` via `@vercel/functions`. | Self-host pinned patched copies (SheetJS, html2canvas, jsPDF) or bundle; add SRI if CDN unavoidable; update `@vercel/functions`/lockfile; run `npm audit` in CI; self-host fonts. | M |
| SEC-09 | Secrets in repository / build | ✅ PASS / ⚠️ | `.env.local` ignored; earlier `.env.check` incident removed; `DATABASE_URL` stays server-side. However build output exposes sync key (SEC-01); verify `.env*` never re-committed. | Add pre-commit secret scan / CI guard; rotate exposed sync key after server auth; add `.gitleaks`/pattern check. | S |
| SEC-10 | Data privacy & audit | ⚠️ WARN | Customer/supplier PII stored in plain browser localStorage and cloud jsonb; anonymous pre-login pull exposes it (SEC-01); no retention/export/delete policy; audit trail inside dataset can be overwritten by cloud push; public scan route shows roll ID/collection/colour/stock/length/warehouse/lot/cut history refs+notes. | Define privacy policy & retention; encrypt sensitive fields at rest; restrict exports to manager; immutable server audit log; confirm public QR visibility policy & redact notes/references or require signed scan token. | M/L |
| SEC-11 | CSV formula injection in exports | ⚠️ WARN | `csvEscape()` only quotes `,`/`"`/newline; cells starting with `=`, `+`, `-`, `@`, tab, CR not neutralized. Exports include customer/supplier names, notes, descriptions, payment data (`payments.js`, `customers.js`, `suppliers.js`, `inventory.js`, `movements.js`, `reports.js`). | Prefix formula-leading cells with apostrophe/single quote and quote all cells in every export path. | S |
| SEC-12 | PIN/account state per-device vs cloud-synced users | ❌ FAIL / HIGH | `auth.js` stores accounts/hashes only in local `lajur.v3.auth`; PIN hashes never enter cloud dataset. User created/reset on Device A appears in cloud `users`; Device B has no hash and `ensureAccounts()` generates random unknown PIN on next load. PIN reset does not revoke/change credential on other devices. | Store accounts/PIN hashes/reset state/sessions in server DB (schema already defines `lajur_users`/`lajur_sessions`); stop auto-creating credentials for synced users; server auth resolves. | M/L |
| SEC-13 | Public QR scan route hardening | ⚠️ LOW | `#/scan/<id>` bypasses login; shows roll ID, collection/motive/colour, stock lengths, warehouse/location, lot, cut history refs/notes; `decodeURIComponent(route.id)` outside try/catch can throw on malformed `%` hash before error boundary. | Confirm public visibility intended; use signed/opaque scan token or require login; redact refs/notes; wrap decode/render safely. | S/M |
| SEC-14 | Custom cloud URL permits HTTP & secret prefill | ⚠️ WARN | `settings.js` validates API URL with `/^https?:\/\//` while error says must be `https://`; `cloud.js` sends key to arbitrary configured URL; settings input pre-fills key value into DOM. | Allow only `https://` (except localhost dev); default same-origin `/api/cloud`; never prefill stored secret; restrict origins server-side. | S |

### Deep Dive Notes

- **Stop-ship / urgent:** the workspace sync key is in the client HTML. Anyone who opens the site can read the key and call `GET /api/cloud?workspace=lavishome` to download the full business dataset, or `POST` with a guessed/observed revision to overwrite it. The key was acceptable only as a temporary single-owner bridge, not for production or multi-user rollout. Rotate it after moving to authenticated server access.
- **Data-loss pattern already observed:** last-write-wins plus stale-device push caused the historical dataset to be overwritten before a backup was restored (v2.67.0). Until conflict-safe sync exists, the owner should avoid editing from multiple devices/tabs simultaneously and should download periodic JSON backups.
- **Interim mitigation (if P0 takes time):** keep `LAJUR_SYNC_KEY` known only to trusted owner, avoid sharing the app URL publicly, and export backups often. This is not a fix—just risk reduction.

---

## 8. Proposed Improvement Backlog (for Approval)

> Owner approval needed before implementation. Suggested order: **Wave 1 (P0) → Wave 2 (P1) → Wave 3 (P2)**. Effort: S ≤ ½ day, M ≈ 1–2 days, L ≈ 3–5 days (relative).

### Wave 1 — P0: Security & Data Safety (approve first)

| Proposal | Covers | Scope / Acceptance Criteria | Effort |
|----------|--------|-----------------------------|--------|
| **P0-1 Server-authenticated cloud access** | SEC-01, SEC-02, SEC-12 | Remove sync key from client bundle; stop pre-login auto-pull; add server login/session (per user, HttpOnly signed cookie) with role & company claims and server-stored PIN hashes; `/api/cloud` authorizes session; migrate browser sync to credentialed fetch; rotate exposed key; keep local-only mode working; fix per-device PIN state. | L |
| **P0-2 Conflict-safe sync + revision history** | SYNC-01, SEC-04, SEC-05 | Server stores immutable revision snapshots; 409 never auto-overwrites without explicit merge/choice; stale device cannot silently overwrite newer data; track mutation generation + pending-push queue; owner UI to view/restore snapshots; add integration tests for conflicts. | L |
| **P0-3 API, XSS & supply-chain hardening** | SEC-03, SEC-06, SEC-08, SEC-11, SEC-14 | Validate key before reading/gunzipping body; `maxOutputLength` + 413 handling; strict schema/size/nesting validation; sanitize 500 errors; rate limiting; verified TLS to Neon; allow only HTTPS custom cloud URL; escape all attribute/text interpolations, text-safe `statCard`/error panel, URL allowlists; neutralize CSV formula cells; self-host patched SheetJS/html2canvas/jsPDF; update `@vercel/functions` lockfile; add CSP/frame-ancestors/Permissions-Policy/HSTS; CI secret scan. | M/L |
| **P0-4 Pre-release safety net** | SEC-05, DATA-01 | Before enabling multi-device edits: automatic server snapshot on every push + “Unduh backup JSON” reminder/throttle; storage quota guard with user-visible error; no silent localStorage drop. | M |

### Wave 2 — P1: Reliability, Accessibility & Performance

| Proposal | Covers | Scope / Acceptance Criteria | Effort |
|----------|--------|-----------------------------|--------|
| **P1-1 Per-PT data scoping** | FUNC-01 | Filter warehouse selector, stock/report queries, dashboard payables/receivables, and route data by active user's company; add explicit owner cross-PT view if needed; add tests for Bali user not seeing Jakarta warehouse in selector and returns. | M |
| **P1-2 Accessible Tabs & DropdownMenu primitives** | A11Y-03, A11Y-04, AX-07 | Replace custom tabs/menus with shared components: role=tablist/tab/tabpanel, arrow/Home/End keys; menu arrow/Escape/focus return; apply across Master, Pembayaran, Penjualan, Laporan, Pengiriman, Stok. Add keyboard/a11y tests. | M |
| **P1-3 Form & dialog a11y pass** | A11Y-02, A11Y-05, A11Y-07, A11Y-08 | `inert` background under modals; `aria-describedby`/`aria-invalid` on errors; focus error summary; mobile tap targets ≥44px; focus-visible ring; axe/contrast audit on key routes. | M |
| **P1-4 IndexedDB persistence + attachment blobs** | PERF-04, DATA-01 | Move main dataset from localStorage JSON to IndexedDB with migration from existing localStorage; store photos/proofs as blobs/thumbs separately; async debounced writes; storage quota handling; import/export compatibility. | L |
| **P1-5 Route-level code splitting** | PERF-01, PERF-02 | Dynamic imports per route; lazy load jsqr/qrcode/scan/print; measure initial JS and set budget; optional minify/build bundling; self-host fonts. | M |
| **P1-6 Backup validation coverage + migration safety** | FUNC-09, FUNC-11, FUNC-12 | Validate every current collection/FK/status; run migration after old-schema import; add old-schema fixture tests; add date edge tests. | M |
| **P1-7 FilterBar / PageHead / mobile layout** | UX-02, UX-03, UX-08, UX-09, UX-11..UX-15, UX-17, UX-18, UX-20 | Shared PageHead + responsive ListToolbar (wrapping filters, mobile collapse) + empty-state parity on mobile + KPI wrap/no-ellipsis numeric rule + tablet topbar overflow budget + invoice status presenter + card-count/grid match; migrate key pages. | M/L |
| **P1-8 E2E, a11y & sync CI** | PERF-08 | Playwright smoke for login, Produk & Varian, payments, stock, cloud mock; axe checks on key routes; bundle budget; cloud conflict/backup tests in `node --test`. | M |

### Wave 3 — P2: Polish & Scale

| Proposal | Covers | Scope | Effort |
|----------|--------|-------|--------|
| **P2-1 i18n & glossary completeness** | UX-07, UX-16, A11Y-11 | Update EN dictionary to current labels; central label maps for raw statuses/kinds; adopt single Indonesian glossary; `html[lang]` switching; test ID↔EN round-trip for main routes. | S/M |
| **P2-2 Metric readability** | UX-06, UX-09 | Compact currency abbreviations with full-value tooltip; consistent chart card/legend/empty states; dashboard analytics layout refresh. | S/M |
| **P2-3 View module decomposition** | PERF-03, PERF-07, PERF-09 | Split large view files by tab/modal; index maps & memoize selectors; reduce duplicated capability tables; shared form helpers. | L |
| **P2-4 Print/PDF self-host & polish** | PERF-10 | Self-host or server-generate PDF; remove runtime jsDelivr dependency; print regression check. | M |
| **P2-5 Governance & privacy pack** | SEC-07, SEC-10, FUNC-10 | Owner guide for PIN rotation/backup/device policy; audit log immutability plan; privacy/retention note; default PIN warning banner; mobile guide. | S/M |

---

## 9. Approval Checklist

Tick what should be implemented first; reply with the IDs (e.g. “Approve P0-1, P0-2, P0-3, P0-4 and P1-1”).

- [ ] **P0-1** Server-authenticated cloud access + rotate key
- [ ] **P0-2** Conflict-safe sync + server revision history/restore
- [ ] **P0-3** API & security headers hardening
- [ ] **P0-4** Automatic cloud snapshots + storage quota guard
- [ ] **P1-1** Per-PT scoping (warehouse/report/dashboard)
- [ ] **P1-2** Accessible Tabs & DropdownMenu primitives
- [ ] **P1-3** Form/dialog accessibility pass
- [ ] **P1-4** IndexedDB persistence + attachment blobs
- [ ] **P1-5** Route-level code splitting + asset optimizations
- [ ] **P1-6** Backup validation + migration coverage
- [ ] **P1-7** Shared PageHead/FilterBar/analytics blocks
- [ ] **P1-8** E2E, axe, bundle and sync CI tests
- [ ] **P2-1 … P2-5** (polish; approve later or with wave 2)

**Recommended minimum before sharing the URL with more staff/devices:** **P0-1 + P0-2 + P0-3 + P0-4**, followed immediately by **P1-1** and **P1-4**.

---

## 10a. Implemented — P1/P2 & Data Integrity (v2.71.0)

- **Data integrity C4–L1**: project part ledgers, per-PT sample stock, internal transfer freeze + movements, payment manager/PT audit, supplier/customer return hardening, PT ownership persistence, stock-sync protection, roll transitions, net reports/month keys, price validation, delivery partial patch, production freeze/QC, sequence IDs.
- **P1-1**: warehouse selector, dashboard payables/receivables, orders and sample stocks scoped by user's PT.
- **A11y/mobile/UX**: dialog/image/nav focus traps + `inert`, alert error focus, real cancel button, keyboard row/tab/menu support, focus preservation, focusable tables, contrast/focus ring tokens, 44px touch targets, 16px select, KPI wrapping, mobile filter wrap/topbar compaction/safe areas, mobile empty states, KPI grid counts, invoice mobile status parity, URL-persistent Laporan tabs.
- **Performance/code health**: `byId` WeakMap cache, migrate gate, single-pass monthlySales, per-toast timers, QR scanner cancellation/throttle/downscale; QR scanner listener cleanup.
- **Implemented in v2.72.0**: P1-4 IndexedDB + attachment Blob store/hydration, P1-5 esbuild bundle + route-level dynamic imports (53 chunks, hash + immutable cache + minified CSS), P1-8 CI Playwright E2E + axe + bundle budget; P2 batch: `listToolbar`, Sales & Purchasing search, ARIA menu/menuitem, 60+ EN labels.
- **Still pending**: 100% EN dictionary coverage, ARIA tabpanel wiring/roving tabindex, extraction of all remaining large view modules, deeper E2E coverage beyond smoke/axe critical.

## 10. Implemented — P0 Waves 1 (v2.70.0)

Owner approved **P0-1, P0-2, P0-3, P0-4**; all four are implemented and live in **v2.70.0**:

- **P0-1**: server auth endpoints (`/api/auth/session|login|logout|change-pin|admin`), PBKDF2 PIN hashes + Postgres sessions, HttpOnly/Secure cookie, server-side lockout, no sync key in client build, sync starts only after login, local-only fallback preserved.
- **P0-2**: 409-only conflict state with explicit modal/Settings resolution, stale/local-only conflict protection, mutation generation + pending-push queue, immutable revision snapshots (50 kept) + manager restore, simulation blocked from sync.
- **P0-3**: auth-before-body parsing, gzip maxOutputLength, strict dataset guard, role-restricted dataset diffs, sanitized errors/rate limit/TLS verify, CSP + frame-ancestors + HSTS + Permissions-Policy, escaped `statCard`/error panel/tracking URLs, CSV formula neutralization, self-hosted fonts/SheetJS/html2canvas/jsPDF, `npm audit` 0 vulnerabilities.
- **P0-4**: snapshot on every push, weekly backup reminder + last-backup timestamp, storage quota error toast + persistent banner.
- **Additional data-function fixes shipped with P0**: opname investigation freeze + snapshot match check, transfer duplicate allocation guard, order conversion reservation, due-date off-by-one fix, credit-limit draft/posting check, internal PO master-price enforcement.
- Remaining items (P1/P2 and deeper functional audit findings such as sample-stock composite key, project part reservations, supplier/customer return edge cases) are still pending approval as separate waves.

## 11. Already Done in v2.69.0

- Unified metric cards via `statCard` + `.kpi-strip` across Dashboard, Laporan, Produk & Varian, Pelanggan, Pemasok, Pembayaran, Stok & Roll, Transfer, Buku Sample, and related detail strips.
- Fixed Produk & Varian 4th metric wrapping (now 4 equal icon cards on desktop, responsive 2/1 columns).
- Removed legacy `.cust-kpi`, `.pay-summary`, `.prod-summary` metric markup/styles.
- Tests: 130 passed; browser QA on key routes shows consistent icon cards, no legacy metric markup.

*Report prepared by the five-council review panel, 2026-12-17. All findings are based on the v2.69.0 codebase and live behavior at the time of audit.*
