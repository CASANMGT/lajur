# Council Audit & Batch D Delivery — Lavishome v2.78.0

**Date:** 2026-12-18  
**Baseline:** v2.77.0 live; this release executes Batch D from the v2.77 schedule (encryption, CSP planning, CI Neon automation) plus fresh audit.

---

## 1. Verification Gates (v2.78.0)

| Gate | Result |
|---|---|
| Unit tests | **144 passed**, 0 failed |
| Lint | OK — **739** unique i18n entries, 94 source files clean |
| CSP phase-1 baseline | **670** inline style attributes in 31 files (unchanged; gate passes) |
| Module / render | **79** modules load, all views render |
| Bundle raw | entry **84 KB**, CSS **67 KB**, initial **151 KB**, 60 chunks, max chunk **83 KB** |
| Bundle gzip | entry **28 KB**, CSS **13 KB**, initial **41 KB**, max chunk **23 KB** |
| Bundle brotli | entry **24 KB**, CSS **12 KB**, initial **36 KB**, max chunk **21 KB** |
| Build warnings | **0** |
| E2E (local/mock) | **9 passed** — new encryption E2E included; axe 22 routes clean; wipe; language; IDB; mobile cards/overflow; server-auth mock |
| Real Postgres/Neon server E2E | **1 passed** against Neon branch `br-empty-cherry-a1uhyhe3` (unchanged API; v2.77 verified, re-run v2.78) |

---

## 2. Delivered in v2.78.0 (Batch D)

### SEC-01 — Local at-rest encryption (DONE)
- **Crypto**: `src/data/crypto.js` — PBKDF2-SHA256 (150,000 iterations, 16-byte random salt) derives an AES-GCM-256 key; encryption uses random 12-byte IV; envelope `{__enc:1, alg:'A256GCM', iv, data}`. The key lives only in memory and is never stored.
- **Persistence**: when enabled, `store.js` writes encrypted envelopes to `lajur.v2.main` / `lajur.v2.sim` and IndexedDB `kv` (no plaintext blob extraction); save queue serialises encrypt→store in order; legacy plaintext `blobs` store is cleared with `idb.clearBlobStore()` on enable. `hydrate()` decrypts newer IDB envelope.
- **Unlock flow**: `store.init()` detects `lajur.v2.lock` and sets locked state; `router.start()` shows `src/ui/views/unlock.js` before any app boot. Wrong passphrase shows error (GCM auth failure); "Lupa passphrase" offers wipe-local-data-and-restart.
- **Settings**: Pengaturan → Data now shows **Enkripsi lokal aktif** status, **Aktifkan enkripsi lokal** (min. 8 chars + repeat, warning that forgetting passphrase loses local data) and **Matikan enkripsi lokal** (returns data to plaintext). Downloaded JSON backups remain plaintext by design.
- **Tests**: `tests/crypto.test.js` (roundtrip, wrong passphrase rejected, tampered ciphertext rejected, short passphrase rejected); E2E test enables lock, verifies stored JSON has `__enc=1` and no `customers`, reloads to unlock screen, rejects wrong passphrase, unlocks, then disables back to plaintext.
- **Threat model / limits (honest)**: protects data at rest in browser storage. While unlocked, data is plaintext in memory; XSS while unlocked can read it; exported JSON backups remain plaintext; a forgotten passphrase cannot be recovered (wipe + re-login/cloud pull).

### Batch D — CI Neon branch automation (DONE)
- Workflow `server-e2e` now supports two paths:
  1. `E2E_DATABASE_URL` secret provided → run `npm run test:e2e:server` against it.
  2. Else if `NEON_API_KEY` + `NEON_PROJECT_ID` available → `neondatabase/create-branch-action@v6` creates disposable branch `e2e-<run_id>-<attempt>`, runs E2E with `db_url_pooled`, and `neondatabase/delete-branch-action@v3` deletes it in an `always()` step.
  3. Else prints skip notice.
- Verified locally against the Neon branch (real DB server E2E); GitHub Actions branch action path is configured per official action docs (not executed locally).

---

## 3. Batch D/E — Not Built Yet (honest list)

| Item | Status | Notes / next step |
|---|---|---|
| **SEC-03 CSP phase 2** | **Not built** | 670 inline style attributes remain (top: `print.js` 93, `sales.js` 69, `master.js` 49, `purchasing.js` 42, `inventory.js` 39); `style-src 'self' 'unsafe-inline'` remains in CSP. Phase-1 baseline gate blocks growth only. |
| **CODE-01 full decomposition** | **Partial** | `payment-proof.js`, `payment-statement.js`, `pagination.js`, `labels.js`, `migrate.js` extracted; `sales.js` 108 KB, `master.js` 103 KB, `inventory.js` 96 KB, `payments.js` 71 KB, `purchasing.js` 71 KB remain monolithic. |
| **UX-01 unified filters + analytics block** | **Partial** | Topbar duplicate H1 fixed in v2.77; Customer/Supplier/Stok filter patterns still differ; dashboard analytics block/empty states not built. |
| **I18N-01 threshold test + remaining labels** | **Partial** | 739 unique entries, new unlock/settings labels translated; no i18n coverage threshold test yet; dynamic seed data/notes remain data. |
| **A11Y-02 real-device & screenshots** | **Not built** | Real VoiceOver/TalkBack/NVDA keyboard pass and Playwright visual regression baselines not done. |
| **Backup encryption** | **Not built** | Manual JSON export/import still plaintext. |
| **Local branch cleanup** | Pending decision | Neon branch `br-empty-cherry-a1uhyhe3` from verification still exists (compute auto-suspends); deleting it is destructive, so left for owner confirmation. |

---

## 4. Next Build Schedule

### Batch E1 — CSP phase 2 (P1, ~3–5 days)
1. Extract inline styles in `print.js`, `sales.js`, `master.js`, `purchasing.js`, `inventory.js` into utility/component classes; add no new inline styles (CSP baseline must decrease each PR).
2. Lower `tools/csp-baseline.json` per batch until 0; switch `vercel.json` to `style-src 'self'` (add nonce/hash only if absolutely needed); verify live headers + visual/mobile/budget gates.
3. Acceptance: CSP baseline 0, live CSP has no `unsafe-inline`, axe/budgets/143+ unit tests/E2E green.

### Batch E2 — Decomposition & UX polish (P1/P2, ~4–6 days)
1. Split `master.js` (products vs sample stock vs dialogs) and `inventory.js` (hierarchy/list/detail/modals) into modules under ~50 KB each; keep dynamic route chunk budget.
2. Unify Customer/Supplier/Stok filters on shared `listToolbar`/filter panel; add dashboard analytics block + empty states; keep axe 22-route clean.
3. Add i18n coverage threshold test and finish safe static translations.
4. Add Playwright screenshot baselines on key responsive views + document real-device a11y checklist.

---

*Council gates green for v2.78.0. Built: SEC-01 local encryption + unlock/wipe, Neon branch CI. Remaining items above are explicitly not built or partial.*
