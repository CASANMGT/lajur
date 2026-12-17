# Council Audit & Build Schedule — Lavishome v2.76.0 (next release)

**Audit date:** 2026-12-18  
**Audited baseline:** v2.75.0 live + uncommitted v2.76.0 fixes (schema 26)  
**Release under audit:** v2.76.0 — Council Audit Fixes & Build Schedule  
**Live URL:** https://lavishome.vercel.app  
**Method:** cold build, 138 unit tests, full-route Playwright crawl (desktop + 360px mobile, 23 routes), axe-core automated WCAG scan on all routes, code inspection of five councils, live production verification.

---

## 1. Executive Verdict

**All automated council gates pass on v2.76.0. No open P0 defects.**  
The v2.76.0 patch cleared the two moderate a11y findings discovered in the fresh full-route crawl (duplicate sidebar landmarks and duplicate table-region names). Full-route axe scan is now clean for **critical, serious and landmark-unique** across all 23 routes tested.

Remaining work is **deliberately not built yet** and is scheduled below: real Neon-branch cloud E2E, local PII encryption/retention, CSP inline-style removal, distributed rate limiting/rolling sessions, and full decomposition of the five large view modules. Nothing in this list is silently claimed as done.

---

## 2. Verification Gates (latest)

| Gate | Result |
|---|---|
| Unit tests (`node --test`) | **138 passed**, 0 failed |
| Lint (`tools/lint.mjs`) | OK — **702** i18n entries unique, 90 source files clean |
| Module check | **75** modules loaded, 0 failed |
| Render check | all views render |
| Bundle raw | entry **81 KB**, CSS **67 KB**, initial **148 KB**, 55 chunks, max chunk **98 KB** |
| Bundle gzip | entry **27 KB**, CSS **13 KB**, initial **40 KB**, max chunk **30 KB** |
| Bundle brotli | entry **23 KB**, CSS **12 KB**, initial **35 KB**, max chunk **27 KB** |
| E2E Playwright | **7 passed** — server-auth mock, nav, language, IDB hydration, mobile overflow, mobile cards, axe **22 routes** |
| Axe critical/serious | **0** across all 22 E2E routes |
| Axe `landmark-unique` | **0** across all 22 E2E routes (fixed in v2.76.0) |
| Mobile 360px crawl (23 routes) | **overflow = 0** on every route; tables stacked where visible |
| Live | v2.76.0 deployed; Cloud rev 14; schema 26; CSP/HSTS/XFO present; no error box |

**Crawl note:** `/api/auth/session` returns HTTP 404 in local demo fallback (expected — it is how the client detects "no server API"). This produces one console 404 line locally; production returns 200/401 from the server endpoint.

---

## 3. What Changed in v2.76.0 (audit fixes shipped)

| Fix | Area | Detail |
|---|---|---|
| Unique sidebar landmarks | A11y | Each `.nav-group` now has a unique `aria-label` derived from its items (Dashboard, Master Data, Operasional Gudang, Business Transactions, Report & System) instead of five identical `Utama` labels. |
| Unique table-region names | A11y | `.table-wrap` `aria-label` now includes the nearest card/section heading (`Tabel data: <heading> — dapat digeser`) with a numeric suffix if the same heading repeats; translated prefix/suffix in EN. Table `<caption>` reuses the unique name. |
| i18n additions | i18n | Added `Tabel data`, `dapat digeser`, `Tabel data — dapat digeser` (702 unique entries, dedupe gate intact). |
| E2E gate expansion | QA | Axe test now covers **22 routes** (ringkasan, tugas, produksi, stok, pergerakan, transfer, pembelian, pengiriman, penjualan, pembayaran, pesanan, proyek, pelanggan, pemasok, sampel, katalog, opname, laporan keuangan, master, pengaturan, panduan, simulasi) and asserts `landmark-unique` = 0 in addition to serious/critical = 0. |

### Full-route audit before the fix (evidence)
- 23 routes desktop crawl: only `moderate:landmark-unique` repeated (1–2 nodes per route); one transient `serious:color-contrast` on `#/pengiriman` that did **not** reproduce in 3 targeted re-scans (0 nodes after 400 ms settle — likely captured mid-transition; axe scans in audit should wait for animations). Recommend `prefers-reduced-motion` / settle wait in future scanner.
- 23 routes 360px mobile crawl: **0 horizontal overflow**, 0 unstacked visible `table.data` tabs; stacked tables present on dashboard, produksi, stok, pengiriman, penjualan, pesanan, proyek, sampel, katalog, laporan, master.
- No uncaught page errors; the only console error was the expected local `/api/auth/session` 404 probe.

---

## 4. Five-Council Findings & Fix List

Priority scale: **P0** release blocker · **P1** next 1–2 sprints · **P2** polish/scale. Effort is rough engineer-days.

| ID | Pri | Council | Finding / Fix | Effort | Status | Files / Acceptance |
|---|---|---|---|---|---|---|
| A11Y-01 | — | A11y/Mobile | Duplicate sidebar `nav` landmarks & duplicate table region labels | 0.5d | **DONE v2.76.0** | `shell.js`, `router.js`; axe `landmark-unique`=0 on 22 routes |
| A11Y-02 | P2 | A11y/Mobile | Real-device screen-reader/keyboard validation & visual regression snapshots | 1–2d | Not built | Manual pass on iOS VoiceOver/Android TalkBack/desktop NVDA + screenshot baselines |
| A11Y-03 | P2 | A11y/Mobile | Stable axe scan wait (animations/reduced-motion) to eliminate transient contrast capture | 0.5d | Not built | Audit helper waits for `prefers-reduced-motion` or 400ms settle |
| QA-01 | P1 | Security/Cloud | Real Postgres/Neon-branch E2E: login/server session, cloud GET/POST, 409 conflict, history & restore, role-restricted push | 2–3d | **Not built** | CI job creates ephemeral Neon branch, seeds users, runs Playwright against real `/api/auth/*` + `/api/cloud`; no mocks |
| QA-02 | P2 | Security/Cloud | Local demo server returns 401 JSON for `/api/auth/session` instead of 404 to remove console noise | 0.5d | Not built | `tools/serve.mjs` + test |
| SEC-01 | P1 | Security/Privacy | Encrypted local PII at rest (WebCrypto AES-GCM with user/device passphrase) + explicit retention/device-wipe control | 2–3d | **Not built** | `src/data/idb.js`, `store.js`, Settings → Data; locked store unreadable without passphrase; wipe clears IDB/localStorage/blobs |
| SEC-02 | P1 | Security/Cloud | Distributed rate limiting + rolling session expiry (currently per-instance limiter, fixed 8h) | 1–2d | **Not built** | Shared store (Postgres/Upstash) for `/api/auth/login` + `/api/cloud`; session refreshed on activity; tests |
| SEC-03 | P1 | Security/CSP | Remove `style-src 'unsafe-inline'`: migrate ~1,300 inline `style="..."` occurrences in `src/ui` to classes/tokens or nonce/hash for dynamic values | 3–5d | **Not built** | `vercel.json` CSP has `style-src 'self'`; build/lint fails on new inline style attrs |
| CODE-01 | P1 | Performance/Code | Decompose large views: `sales.js` 109 KB, `master.js` 103 KB, `inventory.js` 96 KB, `payments.js` 72 KB, `purchasing.js` 71 KB | 3–4d | **Partial** (only `migrate.js`, `payment-statement.js`, `pagination.js`, `labels.js` extracted) | Extract shared payment proof/quick-payment modal, list/pager helpers, tab controllers; chunk budget remains ≤ budget |
| CODE-02 | P2 | Performance/Code | Clean `src/vendor/qrcode.js` CommonJS-in-ESM warning | 0.5d | Not built | Build has zero warnings |
| CODE-03 | P2 | Performance/Code | Guard `byId` WeakMap cache invalidation (same-length array replacement) | 0.5d | Not built | Cache invalidates on structural change or add test |
| UX-01 | P2 | Product/Visual | Remove topbar/H1 duplication; unify filter pattern across Customer/Supplier/Stok; dedicated analytics block for dashboard charts | 1–2d | Not built | Visual review + screenshot check |
| I18N-01 | P2 | Product/Visual | Translate remaining safe dynamic UI phrases; keep seed data as data; add coverage snapshot test | 1d | **Partial** (282 → 163 flagged; data strings intentionally remain) | i18n audit threshold test; EN screenshot pass |

**Open P0 items:** none. **Total remaining effort:** ~16–22 engineer-days across batches A–C.

---

## 5. Prioritized Build Schedule

### Batch A — Trust & Verification (P1) · ~3–4 days
1. **QA-01 Neon-branch E2E** (2–3d): ephemeral Neon branch in CI; seed default users + dataset; run server-auth and cloud push/pull/conflict/history/restore tests against real Postgres; keep mocked `e2e/server-auth.spec.mjs` as fast smoke.
2. **QA-02 local auth probe 401** (0.5d): serve JSON 401 for `/api/auth/session` in local fallback to remove console noise.
3. **CODE-02 qrcode warning cleanup** (0.5d): wrap vendor import or convert minimal ESM shim; accept zero esbuild warnings.
- **Exit criteria:** CI job green with real DB; build has 0 warnings; existing 138 unit + 7 E2E pass.

### Batch B — Privacy & Hardening (P1) · ~5–7 days
1. **SEC-01 local encryption & retention** (2–3d): optional passphrase/PIN-derived WebCrypto encryption for `kv`/`blobs`; retention notice + explicit device wipe; backup/restore remains compatible (export stays plaintext user-initiated file).
2. **SEC-02 rate limit + rolling session** (1–2d): shared limiter for login/cloud; rolling session expiry/renewal; tests for lockout across instances.
3. **SEC-03 CSP phase 1** (2d): extract inline styles in shell/dashboard/common templates first (~highest count); add lint/failure baseline so new code uses classes.
- **Exit criteria:** encrypted store round-trip test in Playwright; distributed lockout test; CSP still functional with reduced inline styles; no regression in 138+ tests.

### Batch C — Code Health & Product Polish (P1/P2) · ~6–8 days
1. **SEC-03 CSP phase 2** (1–3d): remaining view templates; drop `'unsafe-inline'`; verify headers live.
2. **CODE-01 view decomposition** (3–4d): extract shared payment/proof pickers from sales/payments, shared list toolbar/pager, split inventory/master tabs into modules; watch raw/gzip/brotli budgets.
3. **UX-01 + I18N-01 + CODE-03** (2d): topbar/H1 cleanup, filter unification, analytics block, safe i18n phrases, `byId` cache guard.
4. **A11Y-02/03** (1–2d): real-device a11y pass, stable axe wait, visual regression snapshots.
- **Exit criteria:** `style-src 'self'` live; chunk views under ~50 KB each; axe serious/critical 0 including stable scans; screenshot baselines in CI; all gates green.

---

## 6. Stock & Opname Council Check

The fresh 23-route crawl includes Stok & Roll, Pergerakan Stok, Permintaan Gudang/Transfer, Laporan Persediaan, and Stock Opname. Results:
- Mobile 360px overflow **0** on all stock/opname routes; tables stack as cards (3 stacked on Stok, 4 on Laporan).
- Axe serious/critical **0** on Stok, Pergerakan, Transfer, Opname, Laporan.
- Domain regression tests (138 unit) still pass, including opname freeze/investigation/roll-to-same-roll adjustment, transfer duplicate allocation, sample stock composite key.
- Remaining stock/privacy caveats already in the fix list: v25 datasets merged by old code may lack per-PT sample split metadata; whole-document cloud overwrite is explicit-user-choice; dual local-storage failure still leaves in-memory edits until reload; encrypted at-rest storage is SEC-01 (not built).

---

## 7. Sign-off

Automated council gates for **v2.76.0** are green (138 unit, lint, 75 modules, render, raw/gzip/brotli budgets, 7 E2E, 22-route axe incl. landmark uniqueness, 23-route 360px crawl). The fix list above is the source of truth for what is still **not built**; Batch A has the highest return and should start next.

*Prepared by the five-council review panel against v2.76.0, 2026-12-18.*
