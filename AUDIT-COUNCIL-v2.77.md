# Council Audit & Batch A/B/C Delivery — Lavishome v2.77.0

**Date:** 2026-12-18  
**Baseline:** v2.76.0 live; this release executes the prioritized Batch A, B, C schedule.  
**Scope:** trust/verification, privacy/rate-limit hardening, CSP phase 1, decomposition/polish, fresh full-route audit.

---

## 1. Verification Gates (v2.77.0)

| Gate | Result |
|---|---|
| Unit tests | **143 passed**, 0 failed |
| Lint | OK — **708** unique i18n entries, 92 source files clean |
| CSP phase-1 audit | **670** inline style attributes, baseline gate passes (was double-counted as ~1,300 in v2.76 report) |
| Module / render check | **77** modules loaded, all views render |
| Bundle raw | entry **82 KB**, CSS **67 KB**, initial **149 KB**, 56 chunks, max chunk **98 KB** |
| Bundle gzip | entry **27 KB**, CSS **13 KB**, initial **40 KB**, max chunk **31 KB** |
| Bundle brotli | entry **23 KB**, CSS **12 KB**, initial **35 KB**, max chunk **27 KB** |
| E2E (mock/local) | **8 passed** — includes settings device wipe, 22-route axe (350 ms settle), mobile overflow/cards, server-auth mock |
| Real Postgres/Neon server E2E | **1 passed** locally against Neon branch `br-empty-cherry-a1uhyhe3` (login/session roll, cloud push/409 conflict/history/restore, sales 403 guard, logout) |
| Build warnings | **0** (qrcode CommonJS-in-ESM warning removed) |

**Note:** Neon branch `br-empty-cherry-a1uhyhe3` was created only for verification; its manager/sales PINs were reset and cloud revision incremented by the test. It is safe to delete (not deleted automatically because deletion is destructive).

---

## 2. Batch A — Trust & Verification (delivered)

| ID | Status | Delivered |
|---|---|---|
| QA-01 | **DONE** (local real-DB verified; CI secret step added) | `playwright.server.config.mjs` + `e2e/server-live.spec.mjs` run against real Postgres/Neon via `E2E_DATABASE_URL`; `tools/serve.mjs` routes `/api/auth/*` + `/api/cloud` when `LAJUR_SERVE_API=1`. Verified locally against Neon branch: session 401 before login, HttpOnly SameSite cookie + rolling refresh, admin list, cloud 409 conflict, history contains new rev, restore creates new head, sales protected-settings push 403, logout 401. CI job `server-e2e` runs when secret `E2E_DATABASE_URL` exists, otherwise prints skip notice. |
| QA-02 | **DONE** | Local demo `/api/auth/session` returns `200 { localOnly: true }`; client `detectServerAuth` treats that as local mode. No more expected 404 console error. |
| CODE-02 | **DONE** | Removed CommonJS UMD wrapper from `src/vendor/qrcode.js`; esbuild warning gone. |

---

## 3. Batch B — Privacy & Hardening (partial delivered)

| ID | Status | Delivered / Remaining |
|---|---|---|
| SEC-02 | **DONE** | Postgres-backed fixed-window rate limiter (`lajur_rate_limits` + `rateLimitDistributed`) used by login, admin, change-pin, cloud; in-memory fallback only if DB query fails. Rolling session: `getSessionUser` extends `expires_at` +8h on each valid request, and handlers refresh the HttpOnly cookie. Tests added (`tests/server-auth-helpers.test.js`). |
| SEC-01 | **PARTIAL** | **Built:** Settings → Data "Privasi & retensi perangkat" + destructive confirm + `clearLocalDeviceData()` (`src/data/privacy.js`) wiping `lajur.*` localStorage/sessionStorage and `lajur-idb`; E2E test verifies wipe logs out and removes extra local key; unit test covers helper. **Not built:** WebCrypto at-rest encryption of the browser dataset/blobs and automatic retention expiry. Device data remains plaintext until wiped. |
| SEC-03 | **PHASE 1 ONLY** | `tools/csp-audit.mjs` + `tools/csp-baseline.json` count inline `style="..."` occurrences in `src/ui` (actual **670** in 31 files; baseline gate in `npm run build` blocks growth). **Not built:** migrating inline styles to classes and dropping `style-src 'unsafe-inline'` from `vercel.json`. Top offenders: `print.js` 93, `sales.js` 69, `master.js` 49, `purchasing.js` 42, `inventory.js` 39. |

---

## 4. Batch C — Code Health & Polish (partial delivered)

| ID | Status | Delivered / Remaining |
|---|---|---|
| CODE-01 | **PARTIAL** | Extracted shared `src/ui/views/payment-proof.js` (proof preview binding, clipboard paste, read proof image) used by sales payment modal and payments quick/combined/edit modals; `sales.js` 108.9→108.1 KB, `payments.js` 71.9→71.3 KB. Large modules remain: `sales.js` 108 KB, `master.js` 103 KB, `inventory.js` 96 KB, `payments.js` 71 KB, `purchasing.js` 71 KB. Not yet split: master tabs, inventory tabs, list controllers. |
| CODE-03 | **DONE** | `byId` WeakMap cache now tracks indices and verifies cached object identity against the array; in-place same-length replacement/removal no longer returns stale objects. Unit test added (`tests/core-cache.test.js`). |
| UX-01 | **PARTIAL** | Topbar title now shows company + role instead of duplicating page H1/sub. **Not built:** unified filter pattern across Customer/Supplier/Stok, dedicated analytics block on dashboard. |
| I18N-01 | **PARTIAL** | Added 6 privacy-related EN entries (708 unique). Remaining dynamic seed notes/names stay as data; audit threshold test not yet added. |
| A11Y-03 | **DONE** | Axe scan waits 350 ms after navigation to avoid mid-transition contrast captures; 22-route axe + landmark gate still green (8 E2E passed). |
| A11Y-02 | **NOT BUILT** | Real-device VoiceOver/TalkBack/NVDA keyboard pass and visual screenshot baselines. |

---

## 5. Not Built (honest list, carried forward)

1. **SEC-01 at-rest encryption** — PII dataset/blobs in localStorage/IndexedDB are still plaintext; only explicit wipe/retention control is delivered.
2. **SEC-03 CSP removal** — 670 inline styles remain; `style-src 'self' 'unsafe-inline'` still required. Phase-1 gate only.
3. **CODE-01 full decomposition** — only `payment-proof.js` added this batch; large views remain monolithic.
4. **UX-01 full polish** — filter patterns across Customer/Supplier/Stok still differ; dashboard analytics block not built.
5. **I18N-01 100% dynamic translation** — seed data/notes intentionally remain Indonesian; no i18n audit-threshold test yet.
6. **A11Y-02 real-device a11y + visual regression baselines** — not built.
7. **CI Neon branch automation** — CI job requires `E2E_DATABASE_URL` secret pointing to a disposable DB/branch; per-run Neon branch creation/deletion is not automated in workflow yet.

---

## 6. Next Priority Schedule (v2.78+)

### Batch D — Encryption & CSP (P1, ~4–6 days)
1. **SEC-01 encryption**: implement WebCrypto AES-GCM local store with passphrase/PIN-derived key (PBKDF2) + unlock flow, or at minimum encrypt IndexedDB `kv`/`blobs`; define forgot-passphrase = wipe local data; keep session/local fallback compatible. Acceptance: reload requires unlock when enabled; plaintext not readable in DevTools storage.
2. **SEC-03 CSP phase 2**: extract top 5 files' inline styles into utility classes; lower baseline each PR; add lint failure for new inline styles; then drop `'unsafe-inline'` and verify live headers. Acceptance: `style-src 'self'`, baseline 0.
3. **CI Neon automation**: add optional `neondatabase/create-branch-action` + delete-branch action keyed by `NEON_API_KEY` secret; fallback remains `E2E_DATABASE_URL`.

### Batch E — Decomposition & Product Polish (P1/P2, ~5–7 days)
1. **CODE-01**: split `master.js` tabs (products/variants/samples/categories/pricing) and `inventory.js` tabs; extract shared list/controller helpers; keep each view under ~50 KB and budgets unchanged.
2. **UX-01**: unify list filter controls using `listToolbar` across Customer/Supplier/Stok; add dashboard analytics block & empty states; keep axe clean.
3. **I18N-01**: add i18n coverage threshold test for safe static strings; translate remaining safe labels.
4. **A11Y-02**: real-device a11y pass + Playwright screenshot baselines in CI.

---

*Council gates green for v2.77.0. Remaining items above are explicitly not built or partial.*
