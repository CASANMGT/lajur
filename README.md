# Lavishome

**Inventory and business management for curtain fabric — traced to the last metre.**
*Setiap roll, tercatat.*

**Live app:** https://lavishome.vercel.app (alias: https://lajur-lake.vercel.app)
**Source:** https://github.com/CASANMGT/lajur

Lavishome (formerly Lajur) is an Indonesian-language ERP demo for a curtain company with **one company and two warehouses: Jakarta and Bali**. It treats every fabric length as a distinct physical roll, keeps reservations and transit separate from stock on hand, and connects inventory to sales, projects, samples, deposits, purchasing and stock opname.

![Build](https://img.shields.io/badge/build-esbuild-brightgreen) ![Tests](https://img.shields.io/badge/tests-148%2F148-brightgreen) ![Version](https://img.shields.io/badge/version-2.83.0-blue) ![A11y](https://img.shields.io/badge/lighthouse%20a11y-100-brightgreen) ![License](https://img.shields.io/badge/demo-only-orange)

---

## Quick start

```bash
cd Lajur
npm run dev
# → http://127.0.0.1:8787
```

No install and no build step. The app is plain ES modules, CSS and `localStorage`; serve the folder with any static server.

```bash
npm test          # domain invariants (node:test)
npm run check     # import every module in Node
node tools/render-check.mjs   # render every view without a DOM
```

> On Windows PowerShell, if `npm` is blocked by execution policy, use `npm.cmd run dev` or `node tools/serve.mjs`.

### Deploy

The repository is linked to Vercel (`lajur` project) and deploys `main` automatically.

```bash
npx vercel --prod
```

Or import the GitHub repository in Vercel with framework preset **Other**, build command empty, output directory `.`. The production alias is **https://lavishome.vercel.app**; the original **https://lajur-lake.vercel.app** stays attached.

### Sign in (demo)

Each role has its own account and PIN. The PIN is hashed with PBKDF2-SHA256 and kept in local storage; a session lasts 8 hours (per browser tab). Five wrong attempts lock that account for 60 seconds.

| Akun | Peran | PIN awal |
|------|-------|----------|
| Henry Martin | Manajer / pemilik | `2468` |
| Henny | Operator gudang | `1357` |
| Belinda | Sales & customer service | `8642` |
| Asep | Driver / transport | `1212` |
| Rudi | Driver / transport | `2323` |
| Slamet | Driver / transport | `3434` |

Change the PIN from the avatar menu (top right) → **Ganti PIN**. The demo PIN hint disappears once a PIN is changed. Resetting site data restores the defaults.

> This is still a browser demo: PINs gate the UI and the demo session, not a server. Production authorization must be enforced by the API.

### Versioning

- Semver in `package.json` and `src/version.js` (`APP_VERSION`), schema in `SCHEMA_VERSION`.
- Git tags: `v2.0.0`, `v2.1.0`, `v2.2.0`, `v2.3.0`, `v2.4.0`, `v2.5.0`, `v2.6.0`, `v2.7.0`, `v2.8.0`, `v2.8.1`, `v2.9.0`, `v2.10.0`, `v2.11.0`, `v2.12.0`, `v2.13.0`, `v2.14.0`, `v2.15.0`, `v2.16.0`, `v2.16.1`, `v2.17.0`, `v2.17.1`, `v2.18.0`, `v2.19.0`, `v2.20.0`, `v2.21.0`, `v2.22.0`, `v2.22.1`, `v2.22.2`, `v2.23.0`, `v2.24.0`, `v2.25.0`, `v2.26.0`, `v2.27.0`, `v2.28.0`, `v2.28.1`, `v2.29.0`, `v2.29.1`, `v2.30.0`, `v2.30.1`, `v2.31.0`, `v2.32.0`, `v2.32.1`, `v2.33.0`, `v2.34.0`, `v2.35.0`, `v2.36.0`, `v2.37.0`, `v2.38.0`, `v2.39.0`, `v2.39.1`, `v2.40.0`, `v2.41.0`, `v2.42.0`, `v2.43.0`, `v2.43.1`, `v2.44.0`, `v2.44.1`, `v2.45.0`, `v2.46.0`, `v2.47.0`, `v2.48.0`, `v2.49.0`, `v2.50.0`, `v2.51.0`, `v2.52.0`, `v2.53.0`, `v2.54.0`, `v2.55.0`, `v2.56.0`, `v2.57.0`, `v2.58.0`, `v2.59.0`, `v2.60.0`, `v2.61.0`, `v2.62.0`, `v2.63.0`, `v2.64.0`, `v2.65.0`, `v2.66.0`, `v2.67.0`, `v2.68.0`, `v2.69.0`, `v2.69.1`, `v2.70.0`, `v2.71.0`, `v2.72.0`, `v2.73.0`, `v2.74.0`, `v2.75.0`, `v2.76.0`, `v2.77.0`, `v2.78.0`, `v2.79.0`, `v2.80.0`, `v2.81.0`, `v2.82.0`, `v2.83.0`.
- `CHANGELOG.md` records every release and review fix.
- `.github/workflows/ci.yml` runs the 148 unit tests, lint, CSP audit, module check, render check and bundle budget on every push/PR.
- Backups carry a format version; datasets are migrated forward on load (`store.migrate`).

### Shared backend (reference)

`npm run server` starts `server/server.mjs` on `127.0.0.1:8790`: scrypt PIN auth, HttpOnly sessions, RBAC per action, revisioned shared state and atomic writes. It exposes `/api/actions/*` for production cut/sew/QC, task updates, transfer receive, sales orders and invoice posting.

Set `DATABASE_URL` to use PostgreSQL instead of `server/data/state.json`:

```bash
npm install                         # installs the pg driver
psql "$DATABASE_URL" -f db/schema.sql
DATABASE_URL=postgres://... npm run server
# GET /api/health → { "storage": "postgres" }
```

The PostgreSQL store keeps the versioned domain document in JSONB inside ACID transactions, with optimistic revision checks (a stale writer gets `REVISION_CONFLICT`), audit rows, users/sessions and idempotency tables. The JSON-file store remains the zero-setup fallback when `DATABASE_URL` is unset.

The static Vercel demo intentionally remains browser-local; the UI is not yet wired to this API. See [server/README.md](./server/README.md) for endpoints, RBAC, PostgreSQL setup and production gaps.

### Production database & backup (recommended)

- **Do not use Vercel static `/ localStorage` as the production stock database.** It is per-browser, has no shared concurrency, and cannot support multiple staff or devices.
- **Recommended production topology:** Vercel for the UI and the built-in `/api/cloud` function, with **Neon Postgres** for one shared document. For simultaneous editors, use `server/server.mjs` on Render/Fly/VM with row-level PostgreSQL tables and per-action transactions.
- **Seed data is only for first-run/demo.** Do not update production stock by editing `src/domain/seed.js` or by re-syncing an Excel in one browser. The Excel import should go through the API and a PostgreSQL transaction so every user sees the same stock.
- **Backups:** daily `pg_dump` plus provider point-in-time recovery/WAL, stored offsite; run a restore drill monthly. Keep the app-level JSON backup for portability, but it is not a replacement for database backups.
- **Excel sync:** upload the dated Excel → preview → archive old rolls → import new rolls → commit in one transaction. Keep `meta.stockSyncHistory`/audit rows for the date and source.

### Neon shared dataset (optional, built in)

The shared path is **Vercel Function → Neon Postgres**. The browser never holds the database connection string. The app is pinned to Singapore: the `/api/cloud` function runs in Vercel region **`sin1`**, so create the Neon project in **AWS `ap-southeast-1` (Singapore)** for the lowest latency.

1. Create a Neon project in **Singapore / AWS `ap-southeast-1`** and copy the pooled connection string (`postgresql://...`).
2. In Vercel → Project → **Settings → Environment Variables**, add:
   - `DATABASE_URL` = the Neon Singapore connection string
   - `LAJUR_SYNC_KEY` = a long random key (12+ characters)
3. Redeploy. `api/cloud.js` creates `lajur_cloud` automatically; `db/neon.sql` is the same schema if you prefer to run it manually.
4. Open Lavishome → **Pengaturan → Data → Sinkronisasi cloud (Neon)**. Leave **URL API** empty for the same domain, set workspace `lavishome`, and enter `LAJUR_SYNC_KEY`.
5. **Simpan & uji** pulls the cloud copy on first use; if the workspace is empty it pushes the current browser dataset. Other devices with the same workspace + key pull it on start.

This repository is currently linked to Neon project **Lavishome** (`cold-frog-43511102`), production branch, region **AWS `ap-southeast-1`**. Local commands:

```bash
neon deploy          # apply neon.ts, pull DATABASE_URL* into .env.local
npm run build        # tests + module + render checks
npm start            # static app + /api/cloud on http://127.0.0.1:8787
```

The API stores the versioned document in JSONB with an optimistic revision guard. Request/response bodies are gzip-compressed so the ~3.7 MB dataset stays under Vercel's 4.5 MB function limit. This is shared back-office sync (last-write-wins for the whole document), **not** per-action transactional concurrency. For simultaneous editors, split the domain into row-level tables and per-action transactions, or use `server/server.mjs` with PostgreSQL.

The JSON **Unduh database** / **Unggah database** buttons in the same tab remain the portable backup path.

---

## What is inside

```
Lajur/
├── index.html
├── vercel.json
├── package.json
├── PRD.md                    product requirements, rules, roadmap
├── DESIGN-SYSTEM.md          brand, tokens, components, accessibility
├── GAP-ANALYSIS.md           requirement-by-requirement status
├── CHANGELOG.md
├── .github/workflows/ci.yml  tests on every push and PR
├── api/cloud.js               Vercel Function ↔ Neon shared dataset
├── db/neon.sql                lajur_cloud schema for Neon
├── server/                    reference shared API (auth/RBAC/transactions)
├── assets/                    mark + favicon + part illustrations
├── src/
│   ├── version.js            app version + schema version
│   ├── domain/               pure business logic (no DOM)
│   │   ├── core.js           units (mm), IDR, Jakarta dates, IDs, audit
│   │   ├── inventory.js      rolls, availability, splits, parts, direct intake
│   │   ├── transfers.js      internal requests: approve/dispatch/receive
│   │   ├── sales.js          invoices, posting, payments, returns
│   │   ├── purchasing.js     suppliers, PO, receiving, payables, FX
│   │   ├── shipments.js      import shipment tracking + landed cost
│   │   ├── tasks.js          receive/pick/cut/sew/QC/opname tasks
│   │   ├── orders.js         sales orders, editing, reservations
│   │   ├── deliveries.js     surat jalan, PIC, delivery status + confirmation
│   │   ├── pricing.js        supplier prices, latest price, FX snapshots
│   │   ├── features.js       Simple/Advanced mode and route visibility
│   │   ├── production.js     WIP orders, pieces, payroll, capacity
│   │   ├── settings.js       operational preferences
│   │   ├── attachments.js    optional physical-proof metadata
│   │   ├── projects.js       allocation, reservation, issue, handover
│   │   ├── crm.js            customers, samples, deposits, refunds
│   │   ├── opname.js         blind count, review, adjustment
│   │   ├── reports.js        derived metrics (no stored totals)
│   │   ├── master.js         warehouse + collection invariants
│   │   └── seed.js           realistic linked fixtures
│   ├── data/
│   │   ├── store.js          main/sim persistence, migration, clone-commit
│   │   ├── backup.js         export/restore with reference validation
│   │   ├── auth.js           PIN hashing, sessions, lockout
│   │   ├── cloud.js          Neon API client, sync key, revision/dirty state
│   │   ├── cloud-sync.js     pull on start, debounced push after writes
│   │   ├── changelog.js      in-app release history
│   │   └── simulation.js     guided 60 → 10 → 50 cycle
│   ├── ui/
│   │   ├── dom.js            escaping, icons, modal, toast, print
│   │   ├── shell.js          sidebar, topbar, account menu, simulation banner
│   │   ├── router.js         auth gate, hash routes, error boundary
│   │   └── views/            login, dashboard, tasks, production, inventory, movements, transfers,
│   │                         purchasing, sales, orders, projects, customers, samples,
│   │                         opname, reports, master, settings, simulation, print documents
│   └── styles/
│       ├── tokens.css
│       └── app.css
├── tests/
│   ├── invariants.test.js    29 business invariant tests
│   ├── operations.test.js    4 import/task/shipment tests
│   ├── admin.test.js         9 master/user/driver/order/settings tests
│   ├── orders-pricing.test.js 5 hierarchy/order/supplier-price/FX tests
│   ├── invoice-delivery.test.js 3 discount/tax/surat-jalan tests
│   ├── production.test.js    4 WIP/payroll/capacity tests
│   └── auth.test.js          2 PIN hashing / policy tests
└── tools/
    ├── serve.mjs             tiny static server
    ├── check.mjs             module import check
    ├── render-check.mjs      server-side view render check
    └── seed-check.mjs        dataset sanity output
```

### Layer rules

- **Domain** never touches the DOM, storage, or the network. It takes a `db` object and mutates it, throwing `DomainError` codes on invalid operations.
- **Store** clones the active dataset, runs the mutation, and only commits if no error was thrown.
- **Views** render strings from the same records; totals are computed, not hardcoded.
- **Persistence** uses `lajur.v2.main` and `lajur.v2.sim` as separate keys.

---

## Demo walkthrough (8 minutes)

0. **Masuk** — choose an account and enter its PIN (manager `2468`, operator `1357`, sales `8642`). Change it from the avatar menu.
1. **Dashboard** — manager defaults: inventory value, receivables, month margin, payables, exception feed.
2. **Stok & Roll** — search `RL-0001`; open it. See 60 m physical, 0 reserved, 60 m available, lot `LOT-2608-A`, bin `A-01-01`, and the full movement trail. Switch to **Hierarki koleksi** to see collection → colour → root roll → child rolls, with parent/child totals. Scroll to **Spare part**: parts are grouped by category with parent/child rows; click any thumbnail to enlarge it.
3. **Whole vs cut** — open `#/penjualan?new=1&roll=RL-0001`, add 10 m, post. The roll becomes 50 m and the sold piece is a separate traceable child. You can also choose **Roll utuh** (blocked when reserved).
4. **Permintaan Gudang** — open `TRF-0001`. It is the canonical partial case:
   **15 requested · 5 dispatched · 2 received · 10 not yet dispatched · 3 in transit.**
   Approve does not reserve; dispatch re-checks availability.
5. **Pembelian** — open `PO-0001`. Receive 60 m as two rolls (e.g. `20, 40`), each with its own lot. Try the same receipt ref twice: it is rejected. **Buat PO** shows the supplier's latest price list (price, MOQ, validity) and prefills the line price; for CNY it shows the latest rate only as a reference and requires you to enter the rate — no default is applied.
6. **Proyek** — open `PRJ-001`. See reservations on an exact roll and parts. `PRJ-002` shows a shortage. Issue posts the invoice and deducts stock; handover does not deduct again.
7. **Pelanggan** — open `CUS-0002`: projects, invoices, samples, deposits, activity. Samples record the source roll; sample deposit refund is blocked until a purchase is linked.
8. **Stock Opname** — start a session for Bali. Expected balances are hidden; save, submit, then approve as manager. The warehouse is frozen while counting.
9. **Laporan** — stock by warehouse/SKU, valuation, AR/AP aging, slow-moving, sample conversion, project shortage, audit trail.
10. **Simulasi Data** — click the copper button, start, then run the cycle:
    **receive 60 m → sell 10 m → 50 m left → 40% dummy payment.** Main data stays at 60 m.
11. **Tambah stok manual** — on Stok, “Tambah stok manual” records opening stock or a correction without a PO: unique document, lot, each roll length, cost, reason, and a movement per roll.
12. **Master Data → Gudang** — add or rename a warehouse, change its code/prefix/contact, or deactivate an empty one. Deactivation is refused while stock, transit, parts, active requests, or an opname still reference it. Collection names can be renamed without changing SKU IDs.
13. **Tugas Operasi** — create receive/picking/cutting/sewing/QC/shipment tasks, assign to Henny, start and complete with an optional proof. Manager sees overdue and cutting queues; tasks never move stock.
14. **Pembelian → Pengiriman impor / PO-0004** — CNY PO at Rp 2,250/CNY, BL/container, ETA, landed cost; update status to customs/arrived. Receiving this PO posts roll HPP including freight/duty. The rate is entered by the user at PO time and stored with timestamp/source.
15. **Buku Sample** — satu halaman di **Operasional Gudang → Buku Sample** (`#/buku-sample`): katalog stok + varian tiap koleksi, **Tambah Stok**, **Beri** sample cepat, **Buat Buku Sample** (kit multi-koleksi dari stok PT Anda via `sampleBooks`), **Tandai diberikan**, kaitan faktur, permintaan antar-PT, deposit/refund, pencarian/filter/restock alert, dan drawer detail varian/procurement/distribusi. Tab Buku Sample lama di Produk & Varian, Penjualan, dan Stok & Roll sudah dihapus dan dialihkan ke halaman ini. **Katalog** lists colours/prices for customers.
16. **Panduan** - open the in-app tutorial for every process, from manual stock and import PO to tax invoice, surat jalan, buku sample and reporting. Driver accounts (Asep/Rudi/Slamet) see only their Pengiriman/Tugas.
17. **Settings** (`#/pengaturan`, manager) — add staff with role/PIN, reset PIN, choose **Mode Sederhana/Lanjutan**, edit preferences, see master audit, export/restore. **Pesanan** and **Produksi WIP** are off by default; enable either in Advanced mode when needed.
18. **Pesanan** (`#/pesanan`, after enabling it) — open `SO-0001` to see the creator, full contents and prices; edit quantity/price on a draft, then print **Pesanan Penjualan**. Confirming and invoicing keep stock unchanged until the invoice posts.
19. **Master data** — product and part lists show **pemasok** and the latest supplier price; **Harga** records a new quote and updates the master buy price. Add/edit spare parts with brand, optional parent part, and image; each edit writes to audit. Click a thumbnail to enlarge it. **Driver & armada** stores internal drivers and links them to one **or more** Lavishome Fleet vehicles (and a vehicle to several drivers); the **Armada internal** table holds only internal motor/mobil/truk with capacity and tax expiry. **Transport & kurir** keeps third-party delivery options (Lalamove, GoSend, Bali Kargo, J&T, JNE) separate from assets.
20. **Produksi WIP** (after enabling it) — create an order from a roll, cut into pieces, sew/QC, reject/rework, see payroll and capacity. Stock leaves raw fabric at cutting; no invoice is created.
21. **Laporan → Produksi & payroll** (when WIP is enabled) — WIP metres, open payroll, QC rejects, capacity and order progress.
22. **Laporan → Penjualan** — invoice performance; the optional sales-order table appears only when Pesanan is enabled.
23. **Faktur → Buat faktur** — line prices fill from master (no blank part price); choose fixed or percentage discount; post. On the invoice detail, issue **Faktur Pajak**, create or edit **Surat Jalan** with customer/recipient, PIC, estimated arrival, courier (internal, J&T, JNE, Lalamove, GoSend), a service list that follows the selected courier (JNE = REG/YES/OKS), AWB typed **or photographed**, recipient/phone, weight, pieces, shipping/insurance/COD, any internal driver + any internal vehicle, address autocomplete and map preview, then Kirim → Tandai tiba → Konfirmasi terima. Every print action opens **Cetak** and **Unduh PDF**; the surat jalan prints as a J&T/JNE-style consignment note with AWB barcode and signature blocks.

### Role experience

| Role | Sees | Cannot do |
|------|------|-----------|
| Manajer | Approvals, all reports, master, settings, refunds | — |
| Operator Gudang | Stock, receiving, dispatch/receive, opname, production cut/sew/QC (when WIP enabled), tasks | Invoices/orders, sales/CRM, reports, master/settings, approvals |
| Sales / CS | Invoices, orders (when Pesanan enabled), projects, customers, samples, catalog, deliveries, read-only stock | Purchasing, production, opname, master/settings, approvals, dispatch |
| Driver | Ringkasan, Tugas, Pengiriman, Panduan; only assigned surat jalan/tasks | Invoices, prices, stock/master/settings, purchasing, reports |

Log in as each account to see the difference. Hiding a button is still not server authorization.

---

## Business rules that are actually enforced

| Invariant | Where |
|-----------|-------|
| Available = physical − reserved, never negative | `inventory.availableMm`, all issue paths |
| Cut conserves length and keeps parent identity | `splitRoll`, `postInvoice`, `dispatchLine` |
| Reserved metres cannot be sold | `splitRoll`, `postInvoice` |
| Whole roll blocked when reserved | `sellWholeRoll` |
| Quarantine / transit cannot be sold | `isSellable`, `postInvoice` |
| Dormant SKU blocked | `buildFabricLine`, `postInvoice` |
| Whole-roll draft cannot post if its length changed | `postInvoice` (`ROLL_CHANGED`) |
| Direct intake is documented, unique and traceable | `receiveAdhocStock` |
| Warehouse codes/prefixes are unique; deactivation requires empty stock | `master.saveWarehouse` |
| Sample deposits are refund-only, never invoice credit | `applyDepositToInvoice` |
| Metres and pieces never summed | summary and report functions |
| Invoice posts stock once | `postInvoice`; handover is status-only |
| Transfer outstanding = requested − dispatched | `lineStats`, tested as 10 with transit 3 |
| Receipt over transit and dispatch over outstanding rejected | `receiveLine`, `dispatchLine` |
| Duplicate receipt ref and over-receipt rejected | `receivePO` |
| Returns cannot exceed sold quantity | `createCustomerReturn` |
| Deposit cannot be refunded twice or applied + refunded | `depositBalance`, `applyDepositToInvoice`, `refundDeposit` |
| Sample refund needs a linked purchase | `sampleQualifyingPurchase` |
| Opname freezes mutations | `assertWarehouseOpen` |
| Adjustment below reservation rejected | `approveOpname` |
| Simulation is isolated | separate storage key + test |
| Restore validates references | `backup.validateBackup` |
| PINs are salted PBKDF2 hashes; sessions expire; 5 failures lock | `data/auth.js` (demo only) |

---

## Verification (actually run)

**Date:** 9 November 2026 · Node 24.14.0 · Chromium via OpenCode browser

| Check | Result |
|-------|--------|
| `node --test` | **109 passed, 0 failed** (107 domain/UI/API + 2 auth) |
| Module import check | **64/64 modules** |
| Server-side render of all views | **26/26 render, no exceptions** (incl. login and 3 roles) |
| Browser route sweep | **22/22 simple routes (incl. Master Data, Pengiriman, Katalog, Panduan)** and **28/28 advanced routes with WIP + Pesanan enabled**, zero console errors |
| Task operations | create → start → complete with note/proof; stock unchanged |
| WIP production | 10 m cut into 5 pieces, payroll Rp 25.000, sew/QC, reject + rework, capacity load |
| Roll hierarchy | Split RL-0001 → child keeps parent/root; collection tree conserves physical metres |
| Sales order edit | Creator shown; 20 m × Rp 125.000 → 22 m × Rp 130.000; total and reservation both updated |
| Sales order print | “Pesanan Penjualan” contains creator, lines, roll/lot, total and “bukan faktur” note |
| Supplier pricing | Latest Luna-01 price 69.500; new quote 71.500 updates master buy price; suppliers listed |
| Import price/FX | PO prefilled CNY 27 from Ningbo; FX starts blank and must be entered; missing rate rejected; entered 2.250 snapshotted |
| Sales order reserve | 10 m reserved at order; conversion released reservation and reduced stock once |
| Nota CNY | PO currency explicit; 26.5 CNY × 2.250 + landed Rp 600.000 → roll HPP Rp 71.625/m |
| Server auth | reference API login (scrypt), shared revision, operator task action; operator invoice action → 403 |
| Part imagery | 10 parts with local SVG product images; bracket set displays **Rp 140.000** |
| Part hierarchy | Category cards; Motor → Remote, Bracket → Bracket set, Rel 3 m → Rel 4 m (6 pcs in Jakarta) |
| Image enlarge | Thumbnail click opens full preview at 320/390; manager, sales and operator see it; 0 overflow |
| Optional modules | Fresh seed hides WIP + Pesanan; enabling both restores menu, routes, dashboard links and report tabs |
| Simple / Advanced | Simple default: 22 routes incl. Master Data, Pengiriman, Katalog, Panduan; no reports/simulation/tax/delivery/import tabs; Advanced: 28 routes with WIP + Pesanan enabled; direct advanced URLs redirect in Simple |
| Invoice discount | Part price auto-filled 85.000; 4 × 85.000 with 10% discount → total Rp 306.000 |
| Faktur pajak | INV-0005: DPP 275.676 + PPN 30.324 = 306.000; second issue blocked; print shows DPP/PPN |
| NPWP opsional | Customer and tax-invoice forms accept a blank NPWP; filled NPWP validates 15/16 digits; tax invoice falls back to customer NPWP; blank prints `-` |
| Surat jalan | Seed SJ-0001 (PIC Henny) confirmed by Budi; new flow draft → dispatched → delivered → confirmed; stock unchanged |
| Print + PDF | Print preview has Cetak + Unduh PDF; test PDF generated 60.370 bytes (`Tes-PDF-Lajur.pdf`) |
| Driver master | 3 drivers seeded (motor/mobil/truk); multi-select links a driver to several vehicles; delivery snapshots driver/vehicle |
| Driver accounts | Asep/Rudi/Slamet login with driver role; nav only Ringkasan/Tugas/Pengiriman/Panduan; invoice redirect |
| Transport master | Lavishome Fleet, Lalamove, GoSend, Bali Kargo, J&T Express, JNE Express; drivers linked to a transport |
| Fleet assets | 3 seeded internal vehicles (Honda Vario, Hilux, Isuzu Elf), each linked to several drivers; third-party courier vehicles are not assets |
| Driver assignment | Asep can keep the Vario and add the Hilux; Rudi stays linked too. Changing the default vehicle updates Asep’s plate/type without removing the other link |
| Consignment surat jalan | SJ-0001 seeded as JNE REG with AWB `JNE-REG-0001`, recipient Budi Santoso, 18.5 kg, 6 koli; print shows AWB barcode and signature blocks |
| Internal vs third-party | Internal delivery snapshots FLT-002 / Toyota Hilux / Lavishome Fleet; J&T delivery has no fleet asset and stores courier driver + AWB |
| Collection metadata | Luna/Aria/Nova define Blackout/Sheer/Dimout and default 60 m × 300 cm; new SKUs inherit the cloth type |
| Buku sample stock | 10 factory books across Luna/Aria/Nova; Luna price Rp 25.000 and refundable deposit Rp 50.000; giving SS-0001 reduced stock 4 → 3; manager can edit qty/price/warehouse |
| QR stock tag A4 | **Tag A4** lists every roll with search and checkboxes; select any rolls, set copies, and print 8 tags per A4 sheet (2 × 4) |
| Stock hierarchy | Default **Hierarki koleksi**: motif → colour, most available first; available rolls above a separate **Terjual / habis** group; list view shows the same split |
| Surat jalan edit | Exactly one **Buat surat jalan** action; **Edit surat jalan** works for draft, dispatched and delivered (not confirmed) and supports customer/recipient, PIC from user roles (including driver), ETA, courier service, AWB photo and tracking link |
| Surat jalan print | Chooser for **A4 laser — 3 copies** (ORIGINAL, POD, ARSIP LOGISTIK with cut lines) or **dot matrix — 9.5 × 11 in** monochrome continuous form; each copy has a driver signature |
| Surat jalan modes | Internal: internal SJ number + manual driver, no resi/link. Online (Grab/GoSend/Lalamove): app share link only. Logistics (JNE/J&T/SiCepat/AnterAja/Bali Kargo): AWB upload/scan only |
| Day display | Surat jalan cards/list/print show **Hari** (e.g. Jumat), not a raw date |
| AWB removal | Edit surat jalan → **Hapus foto resi**; the typed resi remains |
| Sample-book photo | Buku sample stock/procurement accepts a photo; thumbnail opens full-size and can be replaced/removed |
| Stock sync 13 Nov | Manager-only **Sinkron stok 13 Nov** preview: 257 SKUs, 2,175 rolls, 144,590.62 m, 40 samples; old rolls archived, invoice history preserved |
| Courier marks | JNE, J&T, SiCepat, AnterAja, Grab, GoSend, Lalamove, Bali Kargo and Lavishome Fleet wordmarks in cards, tables and print |
| AWB photo scan | Uploaded label photo is read by barcode/ZXing/OCR; Code128 `541680005420019` and a faint photo both filled the resi field in browser QA |
| Package tracking | GoSend/Grab/Lalamove share links are stored per delivery; JNE/J&T/SiCepat/AnterAja/Bali Kargo open official tracking pages; **Salin** copies courier + resi + URL for WhatsApp |
| Arrival notification | Marking **Tiba** adds a Pengiriman badge and in-app notice; browser notifications can be enabled from the page |
| QR scan landing | Public `#/scan/RL-0001` shows stock status while logged out; login/detail link preserves roll; RL-0007 shows 1 cut 70 m → 69.5 m |
| WA stock share | Graha message lists available Aria/Luna/Nova metres and opens `wa.me/6281290004003` with prefilled text |
| Price review | Luna-01 last changed 170 days ago; save was blocked until the 90-day confirmation was checked, then Rp 125.000 → Rp 130.000 |
| Transfer ongkir | Transfer with Rp 300.000 over 10 m adds Rp 30.000/m to destination roll HPP |
| Surat jalan missing | Pengiriman lists INV-0004, INV-0003 and INV-0001 as posted invoices without a surat jalan |
| PostgreSQL store | Schema 16 with JSONB state, revision guard, audit/users/sessions/idempotency; JSON fallback verified via `/api/health` |
| Buku sample | 10 factory books available after seeding; giving SS-0001 reduces stock 4 → 3 and records customer history; no in-app book assembly |
| Catalog | 5 active SKUs; print/PDF contains collections, colours and prices |
| Guide | 14 in-app tutorial sections rendered |
| Courier + map | Internal/J&T/JNE/Lalamove/GoSend/SiCepat/AnterAja/Bali Kargo; address autocomplete from customers/history; map iframe updates with address |
| Mobile sidebar | Advanced mode at 320/390: scrollHeight 1037/1021 > viewport; scrollTop 220 works |
| Task simulation | Create → Mulai → Selesai with note; history created/mulai/selesai |
| Task tickets | Detail and queue print; TSK-0003 printCount 1, printedBy Henry Martin; PDF toolbar present |
| Online assignment off | Setting saved; tasks page notice; create form has no assignee field |
| Manual stock | `#/stok?add=1` opens Tambah stok with Jakarta + Bali only |
| Chinese suppliers | Ningbo, Shaoxing, Yiwu, Guangzhou (4 CNY suppliers); draft PO-0006 from Shaoxing |
| Delivery schedule | Sales schedule card; overlapping Asep/2026-10-06 shows SJ-0001 conflict notice |
| Warehouses | Exactly JKT Jakarta and DPS Bali |
| Role QA | Manager full; sales invoice/tax/delivery yes, purchasing/master/settings redirected; operator receiving/stock yes, invoices/prices redirected/absent |
| Mobile drawer | bottom nav 61 px, sidebar z60 / scrim z55 / nav z45; Esc closes; 0 overflow |
| Import CNY | PO `26.5 CNY × 2.250`, landed `Rp 600.000`, roll HPP `Rp 71.625/m`; bill `CNY 1.325` |
| Shipment tracking | ETD/ETA, in-transit → received, landed cost, progress |
| Direct intake proof | optional file metadata on receiving/task/shipment/transfer receipt |
| Mobile bottom nav | Beranda / Tugas / Stok / Akun at 320/390; 2-column task tiles |
| PIN login | wrong PIN shows remaining attempts; correct PIN reaches role home |
| PIN change | manager changed PIN, logged out, logged in with the new PIN |
| PIN lockout | 5 failures → 60 s account lock (logic + message) |
| Warehouse editing | created MDN, edited code, deactivated empty site; JKT deactivation refused with stock reasons |
| Direct stock intake | 2 rolls (`12 m + 8 m`) created with lot, cost, receipt and movements |
| Guided cycle | receive 60 → cut 10 → **50 remaining**, payment **Rp 500.000** (40%) |
| Simulation isolation | main `RL-0001` stayed **60 m** after sim mutations |
| Mobile widths 320 / 390 / 768 | overflow **0 px**, inputs **16 px**, targets **≥ 44 px** |
| Drawer / account button | opens, focus moves inside, Esc closes; account 44 px on touch |
| Modal at 320/390 | fits viewport, footer/submit visible, body scrolls |
| Blind opname | only `Hitungan` column; no expected balance in DOM |
| Staff account | created “Sinta” with PIN; appeared on login; sales nav enforced; direct purchasing URL redirected |
| Sales order | created 5 m order, stock unchanged; converted to invoice, stock 60 → 55 m once |
| Master product/part | part with brand `Somfy`, prices and audit entry; product image field |
| Preferences | fresh seed hides Pesanan + WIP; enabling either restores the menu and direct route; disabling hides again |
| Lighthouse (login, dashboard, tasks, production, stock, purchasing, orders, samples, master, settings, simulation) | **Accessibility 100, Best Practices 100, SEO 100** |

Reproduce:

```bash
npm test
node tools/check.mjs
node tools/render-check.mjs
```

---

## Feature matrix

### Implemented

- Per-role login with PBKDF2-hashed PIN, 8-hour session, 5-attempt lockout, PIN change, logout.
- **Settings workspace:** account/PIN, staff user management (add, edit role, activate/deactivate, reset PIN), preferences, audit and data.
- **Dynamic users:** new staff accounts appear on the login screen; role changes and deactivation apply immediately.
- **Role-restricted navigation:** operator sees only warehouse work; sales sees sales/CRM/sample; manager sees all, settings and master. Operator purchasing hides PO prices/totals, supplier bills and the supplier master.
- **Roll hierarchy:** collection → colour/SKU → root roll → child rolls, with parent/root links and conserved metres.
- **Sales orders with detail, editing and print:** creator, contents, line prices, draft editing with re-reservation, printable “Pesanan Penjualan”. Optional module.
- **Invoice discount:** fixed rupiah or percentage, applied to the subtotal with the computed discount shown on screen and in print.
- **Faktur pajak:** issued after posting, DPP/PPN 11% calculated from the invoice total, optional NPWP (15/16 digits when filled, falls back to the customer record), printable tax invoice; no manual price entry.
- **Surat jalan & delivery tracking:** courier-style consignment note (Internal/J&T/JNE/Lalamove/GoSend/Bali Kargo), courier-specific service list (JNE = REG/YES/OKS, others rejected server-side), AWB typed or read from a photo (barcode/ZXing/OCR), customer/recipient + PIC from user roles + estimated arrival, stored app share link or official courier tracking page, weight, pieces, shipping/insurance/COD, any internal driver + any internal vehicle, address autocomplete and map preview, dispatch → arrived → receiver confirmation; editable before dispatch; printable surat jalan with barcode and signatures; stock never moves again after the invoice.
- **Print + PDF everywhere:** every printable document opens a preview with **Cetak** and **Unduh PDF**. PDF is generated in the browser from the document layout.
- **Driver & vehicle master:** names, phone, motor/mobil/truk and plate numbers are stored in Master Data and selected independently on surat jalan; driver details snapshot into the delivery.
- **Internal fleet & many-to-many assignment:** only Lavishome Fleet vehicles; a driver can be linked to several vehicles and a vehicle to several drivers. The first/default vehicle is only a prefill, never a restriction, and every change is audited.
- **Third-party delivery:** Lalamove/J&T/JNE/GoSend/Bali Kargo remain courier options, not fleet assets; their surat jalan uses courier/AWB and an optional courier driver name.
- **Mobile drawer scroll:** sidebar navigation scrolls independently on small phones, including Advanced mode with many menu items.
- **Supplier price book:** every product/part lists its suppliers, latest price, MOQ and validity; new quotes update the master buy price.
- **Manual CNY rate on import POs:** the latest rate is shown only as a reference; the field starts blank, the user must enter the rate, and that value, timestamp and source are snapshotted on the PO.
- **WIP production orders:** cut → sew → QC per piece, reject/rework, payroll per piece, work-centre capacity, source roll/lot trace.
- **Sales orders reserve stock:** reservation at order, release on cancel, consume once at invoice conversion.
- **CNY buying:** explicit currency + FX on PO, foreign line prices, IDR HPP including landed cost.
- **Production reporting:** WIP metres, payroll open/paid, QC rejects, capacity load and order progress.
- **Part hierarchy in stock:** spare parts are grouped by category with parent/child rows (e.g. rel 3 m → rel 4 m, bracket → bracket set, motor → remote); parents with no stock in the selected warehouse do not hide stocked children.
- **Image enlarge:** click/tap any product or part thumbnail to open a full-size preview. Works for manager, sales and operator wherever the image appears.
- **Simple vs Advanced mode:** Simple is the default and keeps the daily flow (stock, tasks, transfers, purchasing, invoices, projects, customers, samples, opname) plus **Master Data updates**. Advanced adds reports, simulation, tax invoice, surat jalan, import tabs, and enables optional WIP. Switch from the topbar chip or Settings → Preferensi.
- **Optional modules:** WIP Production is hidden by default. Managers can enable it from **Pengaturan → Preferensi**; the menu, dashboard links, report tabs and direct routes follow the setting. Pesanan is hidden from the menu and preferences as of v2.52.0 while its data remains stored.
- **Part imagery:** local product illustrations and optional uploaded image; hex swatch values shown.
- **Reference shared backend:** scrypt login, HttpOnly session, RBAC per action, revisioned shared state; optional PostgreSQL JSONB store with ACID transactions, revision guard, audit and idempotency tables (not wired to static UI).
- **Product & part master:** create/edit SKU with brand, optional image, notes and active flag; audit history per record.
- **Supplier master:** dedicated **Master Data → Supplier** page (`#/pemasok`, manager only) shared by both PTs, matching Master Customer with KPI cards, search, Status/Asal/Kategori filters, performance score, activity, pagination, detail page and right-side drawer. Stores NPWP/NIB/PKP, buyer PIC, city/province/postal code, supplier type, category, multiple contacts and multiple bank accounts. Supports Excel/CSV import (preview, duplicate skip, template) and CSV export. **Nonaktif** suppliers keep history but are blocked from new POs and excluded from supplier pickers.
- **Buku Sample Workspace (v2.83.0):** single destination **Operasional Gudang → Buku Sample** (`#/buku-sample`), accessible to manager, sales, and operator according to role. KPI strip (Stok tersedia, Perlu restock, Buku sample aktif, Konversi, Deposit terbuka) + tabs **Stok & Katalog**, **Buku Pelanggan**, **Permintaan Antar-PT**, **Deposit**. Catalog shows collection, variant swatches/count, sample price, deposit, stock vs minimum, PT/warehouse location, status and quick actions (**Beri**, **+ Stok**, **Detail**, menu Riwayat/Minta/Edit/Hapus). **Buat Buku Sample** builds a customer kit from selected in-stock collections (`sampleBooks`), then **Tandai diberikan** and **Kaitkan faktur**. **Tambah Stok** from the header or row records factory procurement. Detail drawer shows variants/SKUs, stock per location, procurement history, and latest distribution. Search by collection/motif/variant/location, category + PT/warehouse filters, status chips, and clickable restock alert. Mobile uses dedicated product cards. Penjualan tabs return to **Daftar Penjualan, Pengambilan Barang, Retur Penjualan**; Stok & Roll returns to **Stok Barang (Rekap), Riwayat Aktivitas**. Legacy `#/sampel`, `#/penjualan?tab=sampel|sample`, `#/master?tab=sampel|buku-sample|buku`, and `#/stok?tab=sample|sampel` redirect to `#/buku-sample`.
- **Produk & Varian (v2.82.0):** standalone product table with KPI cards (**Total Produk**, **Kain Utuh**, **Lainnya**, **Total Varian**), category tabs (**Semua Produk**, **Kain Utuh**, **Lainnya**), search/filter toolbar, expandable product rows (Produk, Kode Produk, Kategori, Jumlah Varian, Status) and variant table underneath (old SKU codes preserved). **Tambah Produk** creates collection + parent product atomically; **Tambah Varian** locks product/collection and auto-suggests `{KODE_PRODUK}-{A-Z}`. Buku Sample is no longer mixed into this page (v2.83.0). Spare Part and Katalog tabs remain hidden; spare-part stock stays in Stok & Roll. Koleksi & Tipe managed via **Kelola Koleksi & Tipe**; Master never stores roll IDs or metres.
- **Bahasa ID/EN (v2.49.0):** topbar toggle `ID | EN` switches the UI to English and persists per device; default is Bahasa Indonesia. Covers navigation, shell, login, common actions, Produk & Barang, Stok & Roll, Buku Sample, Customer/Supplier tables, Settings tabs, modals and toasts.
- **Stok & Roll (v2.51.0; tabs simplified v2.83.0):** tabs **Stok Barang (Rekap)** and **Riwayat Aktivitas** (Stok Sample/Buku Sample moved to its own menu). Rekap hierarchy Koleksi → Tipe Kain → Varian → Roll ID is collapsed by default; one row per physical roll; sorted Koleksi A–Z → Tipe Kain A–Z → Varian by total fisik incl. reserved (largest first) → Roll ID A–Z. Top actions are **Tambah Roll**, **Terima Barang**, **Penyesuaian Stok**, and **Aksi Lainnya** dropdown. KPI strip reduced to 4 cards. Spare-part/Rel & Aksesori section is hidden from Stok & Roll; page focuses on fabric rolls. Driver & armada and Gudang live under **Pengaturan → Operasional**.
- **Sidebar (v2.50.0):** all four groups — Master Data, Operasional Gudang, Business Transactions, Report & System — use the same collapsible folder control; active folder opens automatically; Dashboard stays a direct link. Produk & Varian hierarchy is also collapsed by default.
- **Business Transactions (v2.55.0):** order is **Pembelian**, **Penjualan**, **Pembayaran**, **Pengiriman** — one collapsible folder, no extra submenus. Proyek is removed from the sidebar; `#/proyek` redirects to Dashboard while project data stays stored. Buku Sample no longer has a separate menu; `#/sampel` redirects to `#/penjualan?tab=sampel`. Pesanan is hidden from menu and preferences; existing order data stays stored.
- **Pembayaran (v2.56.0):** two tabs **Pembayaran Masuk** and **Pembayaran Keluar**. Pembayaran Masuk shows **Daftar Piutang Customer** with KPI cards (Total Piutang, Sudah Diterima, Sisa Piutang, Jatuh Tempo), search, status filter, Export CSV, and per-invoice **Bayar**; Payment Masuk history remains below. Pembayaran Keluar mirrors it with **Daftar Hutang Supplier**, KPI cards (Total Hutang, Sudah Dibayar, Sisa Hutang, Jatuh Tempo), search/filter/Export and Bayar, plus Riwayat Pembayaran Keluar. **Catat Pembayaran** is a page-header button that opens the invoice/bill picker for the active tab. Legacy `piutang`/`hutang`/`tagihan` tab aliases still resolve; `#/pembelian?tab=tagihan` redirects to `#/pembayaran?tab=keluar`. **Filter tanggal (v2.57.0):** both Pembayaran tabs have a date picker with **Semua Tanggal / Harian / Mingguan / Bulanan / Kuartalan** period options; filtering combines with search and status and applies to Export CSV. **Tempo & sub-tab (v2.58.0):** tables show **Tempo** (days) and **Sisa Hari** (countdown/overdue badge; paid rows show Lunas); each main tab has sub-tabs **Daftar Piutang | Riwayat Masuk** and **Daftar Hutang | Riwayat Keluar** so history is not stacked below; lists default sort **Terbaru** with **Jatuh Tempo Terdekat** and **Sisa Terbesar** options. **Payment ops (v2.59.0):** aging buckets, topbar Notification Center with H-3/due/every-7-days reminders + WhatsApp quick link, quick payment modal per row, combined multi-invoice payment, customer credit limit enforcement, live totals footer, printable PDF statement per customer/supplier, and saved filters. **Payment UI (v2.60.0):** inline Masuk/Keluar switch next to title, 3-column summary card, card header with count + overdue chip + history link/back, one-row filter bar with Ekspor, simplified reference-style tables with Tempo/status under Jatuh tempo, Terima/Bayar/Detail + ellipsis menu (WA reminder, open document/supplier, PDF statement), compact aging strip. **Filter polish (v2.61.0):** clean primary filter row, calendar-icon period select with date picker hidden until a period is chosen, wider search, uniform 38px controls, and saved-filter panel collapsed behind a filter icon toggle. **One-line filter (v2.62.0):** the 5 filter controls stay strictly on one line (no wrap) with auto-width selects, 38px height controls, and the saved-filter toggle moved to the card header. **Consistency & sync (v2.63.0):** variant swatches fill the 34×34 thumbnail box like photo variants; topbar shows a live cloud status chip (Cloud rev N / Sync… / Sync gagal) that runs `syncNow()` when clicked.
- **Pengiriman (v2.55.0):** tabs **Daftar Pengiriman** (monitoring, filters, missing surat jalan) and **Riwayat Pengiriman** (status history and proof). **Buat Pengiriman** is a page-header button opening an invoice picker (posted invoices without surat jalan) then the delivery form.
- **Arsip internal & impor (v2.55.0):** read-only panel in **Pengaturan → Data** listing internal POs, internal invoices, import POs, and import shipments while keeping them exported/backed up/synced.
- **Tab Pembelian (v2.54.0):** **Daftar Pembelian**, **Penerimaan Barang** (PO menunggu penerimaan + daftar GR), **Retur Pembelian** (pilih penerimaan, qty roll sebagian/penuh atau pcs spare part, alasan, posting; kredit mengurangi tagihan pemasok), and **Tagihan & Pembayaran** (manager + advanced). **Buat PO** is a page-header button opening the PO modal. Tabs Buat Pembelian, Pembelian Internal, and Pengiriman Impor are hidden; legacy `?tab=po|buat|internal|pengiriman` resolve to Daftar Pembelian and their data/functions remain stored.
- **Tab Penjualan (v2.54.0; Buku Sample dipisah v2.83.0):** **Daftar Penjualan**, **Pengambilan Barang** (roll/lot/bin/gudang per faktur terbit, status Belum/Sudah diambil, tandai sudah diambil, link `#/tugas?type=picking`), **Retur Penjualan** (retur sebagian/penuh per baris, kondisi baik/rusak, disposisi; kredit mengurangi piutang dan stok kembali; barang rusak selalu karantina). **Buat faktur** is a page-header button opening the invoice modal; `#/penjualan?new=1&roll=...` still opens the modal with the roll preselected. Legacy `faktur` tab resolves; `?tab=sampel` dialihkan ke `#/buku-sample`.
- **Master data (v2.52.0):** Sheer fabric type and Aria collection are removed completely (seed + one-time schema-25 migration); existing demo references reassigned to Luna/Nova. Sheer can be added manually again later via Kelola Koleksi & Tipe. Supplier PT Kilau Sheer remains.
- Editable warehouses (create, rename, recoordinate, deactivate with usage guard) and editable collections.
- Direct stock intake without PO (opening balance/correction) with unique document, lot, per-roll lengths, cost, reason and audit.
- **Driver role & portal:** Asep/Rudi/Slamet have user accounts (PIN 1212/2323/3434), see only their deliveries/tasks, and can Kirim/Tiba; receiver confirmation stays with sales/manager.
- **Transport master:** internal Lavishome Fleet + Lalamove, GoSend, Bali Kargo, J&T Express, JNE Express; drivers link to a transport company.
- **Fleet assets:** internal motor/mobil/truk with plate, capacity, tax expiry and a many-to-many list of drivers who may use it.
- **Buku sample stock:** factory books per collection with price/deposit, procurement history, distribution, conversion, and in-app kit assembly (`sampleBooks`) from available factory stock (not roll cuts).
- **Catalog:** colour/width/price/availability listing with Cetak/PDF for potential customers.
- **In-app tutorial:** Panduan covers 14 processes from stock and purchasing to tax/surat jalan, buku sample, catalog, tasks and reporting.
- **Task operations:** receive, putaway, picking, cutting, sewing/finishing, QC, transfer, shipment, opname and sample tasks; assign, start, block, resume, complete, cancel; due dates, priority, cutting queue, manager board; completion note and optional physical proof.
- **Printed task tickets:** task detail and filtered queue print tickets with Cetak/PDF; printing increments the ticket count. Online assignment can be disabled in Settings so managers print tickets and workers update Mulai/Selesai manually.
- **Manual stock addition:** Stok → **Tambah stok manual** (also `#/stok?add=1`) records opening stock/correction without a PO for fabric or parts.
- **Delivery schedule:** sales list shows driver/date/courier/status; the surat jalan form warns when the selected driver already has another delivery that day.
- **Chinese supplier demos:** Ningbo, Shaoxing, Yiwu and Guangzhou import suppliers, CNY price lists and a draft Shaoxing PO (`PO-0006`).
- **Import suppliers:** local vs import (China), CNY pricing, locked FX rate, PO value in CNY and IDR, CNY supplier bills and payments, landed cost (freight/insurance/duty/other) allocated to roll HPP, shipment tracking (BL/container, ETD/ETA, customs, arrival) and document metadata.
- **Buku Sample workspace:** one page for factory book stock per collection, variant summaries, kit builder, customer distribution, conversion linking, inter-PT requests, deposit ledger and refunds.
- **Optional physical proof:** file metadata on supplier receipts, internal transfer receipts, tasks and shipments.
- **Mobile workspace:** bottom navigation (Beranda/Tugas/Stok/Akun), 2-column task tiles, task-first operator dashboard, compact task cards.
- Consistent 18 px icon system with 14 px stat icons (fixes oversized/missing-looking dashboard icons).
- Roll-level inventory with collection → colour → lot → roll → warehouse/bin.
- Opening stock exactly as specified, each length separate.
- Physical / reserved / available / quarantine / transit, with transit excluded from both warehouses.
- Cut and whole-roll sales, mixed invoices, snapshotted lines, partial payments.
- Internal requests with approval, partial dispatch, partial receipt, print documents, no financial postings.
- Supplier PO, partial receiving per roll/lot, duplicate and over-receipt protection, payable payments, supplier returns.
- Projects: allocate, reserve, invoice/stock issue, handover, shortage, material cost, instructions.
- Customers, CRM stages, activities, optional NPWP for faktur pajak, WhatsApp number, samples with conversion, sample deposits, indent deposits, refund guards.
- **Buku sample stock:** factory books per collection with price, refundable deposit, stock, procurement history, warehouse location, filters and manager editing; give one to a customer, assemble a multi-collection kit, or see per-customer purchase history.
- **Collection motif & pricing:** each collection has a motif and base motif price; each colour/SKU has its own sell price.
- **Public QR stock page:** scan status works before login and shows stock/leftover plus cut history; full actions prompt login.
- **QR stock tags on A4:** every roll carries a QR tag with collection, motif, colour, width, location and length; select any rolls in the tag dialog, repeat copies, and print 8 per A4 sheet; scanning opens the roll detail.
- **Price control:** selling-price history with last update, old/new price and a 90-day review confirmation.
- **WA stock share:** customer detail and Stock build a copy-paste availability message and open WhatsApp.
- **Internal warehouse sale:** transfer ongkir is capitalised into destination roll HPP.
- Customer returns with credit and quarantine.
- Blind stock opname with freeze, variance, recount, posting, permanent history.
- Reports and role-specific dashboards.
- Separate simulation dataset with guided cycle, reset and return.
- JSON backup/export/restore with referential validation and schema migration.
- Versioned release (`v2.28.0`), changelog and GitHub Actions CI.
- Collection → motif → roll invoicing with whole-roll default, customer map/PIC, stock sorting, database download/upload, in-app changelog, and optional Neon shared-dataset sync via `/api/cloud`.
- Two PTs (Jakarta/Bali) with scoped customers, internal sales/purchases, Bali-initiated PO internal with cheaper internal pricing and shipment tracking, free/paid sample requests without deposit, driver master without login accounts, third-party surat jalan note handling, estimated roll/lot weight, staged payments, a payment page with unpaid/partial/paid tracking, editable receipts, screenshot proof, and stock opname sorted by collection/motif with counted/uncounted split, presence-only marks, mobile QR scan, participant/duration/missing-metre results, and Perusahaan Internal naming.

### Partial

- Supplier bill is created with goods receipt (demo simplification).
- One invoice per project; no partial project fulfilment.
- **Production WIP is implemented.** Payroll is piece-rate records (no tax/HR), capacity is a daily estimate without machine calendar or shift scheduling.
- Attachments and product images are metadata/data URLs; no object storage or CDN.
- Landed cost is allocated per unit at receipt; reallocation after a later shipment cost change is manual.
- Paid sample uses a service invoice; no separate sample price list.
- As-of inventory balances are not reconstructed; movement history is.
- QR tags are scannable by a phone camera; there is no handheld scanner or label-printer integration.
- AWB reading is on-device and best-effort: barcode/ZXing is tried first, OCR second. If the label is blurry, the resi field stays editable.
- Courier tracking is link-based. Live status polling, webhooks and push notifications across different users need each courier’s API credentials and a shared backend; the static demo notifies on **Tiba** in the browser where it was marked and shows an in-app badge/notice.
- Permissions are UI-level only in the static demo; a reference API exists but the UI is not wired to it.
- Quotes are not a separate document; sales orders are.
- Return credit above the remaining invoice balance is not carried as a customer credit balance.

### Planned

- Wire the reference shared API to the UI; move from whole-document JSONB writes to row-level immutable posted documents and idempotency keys.
- GR/IR reconciliation and supplier invoice matching.
- Partial project invoicing and deliveries.
- Barcode/QR scanning and label printer integration.
- Accounting integration (AR/AP/GL), PPN.
- Transit exception workflow (damaged/lost/disputed).
- Offline/PWA sync and shared multi-user data.
- Warehouse attribution policy for profitability.

---

## Limitations (browser-only demo)

- **PIN login is local, not real authentication.** PINs are hashed, but everything runs in the browser; anyone with the device can clear storage. There is no server, no shared session, and no secure multi-user authorization.
- **No secure multi-user authorization in the static demo.** Two browsers do not share data; sessions are per tab. A reference API with scrypt auth and RBAC exists, but the static UI is not wired to it.
- **No shared transactional backend in the static demo.** The reference server provides revision checks, audit and an optional PostgreSQL ACID store, but the browser demo itself has no concurrency control or server audit.
- **No actual payments, bank messages, or supplier communication.** Payment records are local.
- **Local persistence only.** Clearing site data deletes the demo (and resets PINs); the backup JSON is the escape hatch.
- **Not accounting.** Reports are management summaries, not a ledger, tax invoice, or P&L.
- **Production WIP is per piece**; payroll is a recorded piece-rate ledger, not a payroll/tax system.
- **Object storage is not available.** Product images are local SVG/data URLs and proof is metadata; production needs S3/R2.
- **No shared settings across devices.** Settings live in the local dataset; restore does not include PIN hashes.
- **Single currency and time zone** (IDR, Asia/Jakarta) by design.

Production requirements are defined in [PRD.md §12](./PRD.md#12-production-architecture).

---

## Design and accessibility notes

- Brand from the Lajur guide: Midnight Navy, Warm Ivory, Muted Teal, Copper; Manrope + Inter; tabular numerals.
- Status always has a text label; swatches never encode numeric codes.
- Motion is limited to 120–260 ms, specific properties, and disabled under `prefers-reduced-motion`.
- Mobile: drawer navigation, 16 px inputs, 44 px targets, bottom-sheet dialogs, cards instead of wide tables.
- Modal focus trap, Esc, focus restore; skip link; semantic headings; visible focus.
- Lighthouse accessibility 100 on the four audited screens.
- Remaining gap: no manual screen-reader pass; no forced-colours theme.

See [DESIGN-SYSTEM.md](./DESIGN-SYSTEM.md).

---

## Data notes

- Lengths are stored in **integer millimetres**; `61,2 m` is `61200`.
- Money is integer rupiah, rounded at posting boundaries.
- Business dates are `YYYY-MM-DD` in Asia/Jakarta; timestamps are ISO UTC.
- Invoice lines snapshot description, quantity, price and cost so master edits never rewrite history.
- Internal transfers preserve cost: child rolls inherit `costPerM`.
- IDs are stable; display codes can change.

## License and use

Demo/prototype for evaluation. Do not enter real customer or payroll data. The Lajur name, logo and brand assets belong to their owner; this repository is not a production system.
