# Council Delivery — Buku Sample Workspace (Lavishome v2.83.0)

**Date:** 2026-12-18  
**Scope:** Buku Sample UI/UX + functionality council and implementation after owner confirmation (menu placement: Operasional Gudang → Buku Sample; scope: full workspace; cleanup: remove all scattered Buku Sample views and redirect).

---

## 1. Council Findings (before build)

| Area | Finding | Decision |
|---|---|---|
| Information architecture | Buku Sample appeared as a tab in Produk & Varian, a tab in Penjualan, and a tab in Stok & Roll, plus a hidden `#/sampel` redirect. | One canonical page `#/buku-sample` under Operasional Gudang; remove all duplicates; legacy links redirect. |
| Header leakage | Produk & Varian header buttons (**Kelola**, **Tambah Produk**) appeared on the Buku Sample tab. | Buku Sample has its own page header actions: **Buat Buku Sample** and **Tambah Stok**. |
| Domain semantics | Three concepts collided: `sampleStocks` (factory sample stock per collection), `samples` (distribution ledger), `sampleBooks` (multi-collection customer kit existed in domain/tests but had no UI). | Keep one page with internal tabs and distinct terms: **Stok & Katalog**, **Buku Pelanggan**, **Permintaan Antar-PT**, **Deposit**. |
| Variant visibility | Stock catalog showed product identity only; variants were not visible. | Show variant swatches/count/names from `skus`; detail drawer lists all collection variants. |
| Efficiency | No search/filter, restock alert not actionable, stock 0 collections mixed equally, actions scattered. | Search, category/PT-warehouse/status filters, clickable restock alert, per-row quick actions, detail drawer, dedicated mobile cards. |

## 2. Delivered

### Single destination & cleanup
- Sidebar: **Operasional Gudang → Buku Sample** (`#/buku-sample`), accessible to manager, sales, and operator according to role.
- Produk & Varian: page-level Buku Sample tab removed; category tab **Buku Sample** removed; KPI **Buku Sample** replaced by **Total Varian**; tabs now only Semua Produk / Kain Utuh / Lainnya.
- Penjualan tabs: Daftar Penjualan / Pengambilan Barang / Retur Penjualan (Buku Sample tab removed).
- Stok & Roll tabs: Stok Barang (Rekap) / Riwayat Aktivitas (Stok Sample tab removed).
- Collection modal keeps sample price/deposit/minimum defaults only; initial factory stock intake moved to Buku Sample.
- Redirects: `#/sampel`, `#/penjualan?tab=sampel|sample`, `#/master?tab=sampel|buku-sample|buku`, `#/stok?tab=sample|sampel` → `#/buku-sample`.

### Buku Sample Workspace
- Header: **Buat Buku Sample** + **Tambah Stok**.
- KPI: Stok tersedia, Perlu restock, Buku sample aktif, Konversi, Deposit terbuka.
- Tabs: **Stok & Katalog** (default), **Buku Pelanggan**, **Permintaan Antar-PT**, **Deposit**.
- Catalog table: collection, variant swatches/count/names, sample price, deposit, stock vs minimum, PT/warehouse/location, status, actions (**Beri**, **+ Stok**, **Detail**, more menu: Riwayat procurement, Minta sample, Edit stok & harga, Hapus dari katalog).
- Filters: search by collection/motif/variant/location, category, PT/warehouse, status chips; live count; restock alert button.
- Detail drawer: variants/SKUs, stock per location/PT, procurement history, latest distribution.
- **Tambah Stok**: header and row `+ Stok` prefill collection/warehouse; existing showroom location is preserved when location is left empty at the same warehouse (`procureSampleStock` fix).
- **Buat Buku Sample**: multi-select in-stock collections of the user's PT, live count summary, auto name from customer, saves `sampleBooks` (`SB-xxxx`) and consumes 1 pcs per collection (free mode, no roll cut).
- **Buku Pelanggan**: kit table/cards with status Siap diberikan / Sudah diberikan; actions Detail, Tandai diberikan (`giveSampleBook`), Kaitkan faktur (links all unlinked kit items); distribution history with conversion filter and customer summary.
- **Permintaan Antar-PT** and **Deposit** tables moved inside the workspace tabs.
- Roles: manager full; sales create/give/build/link/request; operator view, add stock, detail/procurement history, without give/kit/request.

## 3. Verification (v2.83.0)

| Gate | Result |
|---|---|
| Unit tests | **148 passed**, 0 failed |
| Lint | OK — 757 unique i18n entries, 99 source files clean |
| CSP audit | 0 inline style attrs / `<style>` / `setAttribute(style)`; `style-src 'self'` strict |
| Modules / render | 84 modules load; all views render including Buku Sample for manager, operator, sales |
| Bundle raw | entry 87 KB, CSS 90 KB, initial 176 KB, 60 chunks, max chunk 80 KB |
| Bundle gzip | entry 29 KB, CSS 18 KB, initial 46 KB, max chunk 23 KB |
| Bundle brotli | entry 25 KB, CSS 16 KB, initial 40 KB, max chunk 20 KB |
| E2E strict CSP | **13 passed** — new Buku Sample workspace test + axe + mobile 360 include `#/buku-sample` |

## 4. Known boundaries
- Sample stock is per collection + PT/warehouse (not per variant). Variants are displayed and carried in kit samples via the domain's first active SKU; choosing specific colour variants per kit item would need a domain extension.
- `createSampleBook` creates kit items as free samples; paid/deposit kits are supported through the single **Beri** flow, not yet as a kit payment mode.
- Schema remains 26; no data migration required. `sampleBooks` already existed in backup/migration/dataset guard.
