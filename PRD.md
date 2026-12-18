# PRD - Lavishome v2.83.0

**Product:** Lavishome - curtain & textile inventory management
**Company model:** two PT companies (Jakarta and Bali) with shared supplier master
**Locale:** Indonesian default UI + English toggle, IDR, Asia/Jakarta
**Version:** 2.83.0 (schema 26)
**Status:** interactive demo complete (browser-only); reference API with optional PostgreSQL store built, UI not yet wired
**Date:** 9 November 2026
**Related:** [DESIGN-SYSTEM.md](./DESIGN-SYSTEM.md) · [README.md](./README.md) · [CHANGELOG.md](./CHANGELOG.md)

> **Brand line:** *Setiap roll, tercatat.*
> Lavishome (formerly Lajur) is the product name; internal storage keys and transaction IDs keep the legacy prefix for data compatibility.

---

## 1. Problem and goals

Curtain businesses sell fabric by the metre, but they buy and store fabric as **individual physical rolls with different lengths, dye lots and costs**. A "stock: 324 m" number is not actionable on the warehouse floor: the operator must know *which roll* is 61.2 m, which lot it belongs to, where it sits, and whether part of it is already promised to a project.

Lavishome exists to keep one traceable chain:

**collection → colour variant/SKU → lot → physical roll → warehouse / bin**

and one consistent set of quantities:

**physical − reserved = available**, with **quarantine** and **in-transit** shown separately.

### Goals

| # | Goal | Measure of success |
|---|------|--------------------|
| G1 | Find any roll, lot, colour or part in seconds | Search returns the roll by ID, lot, SKU, colour name/code, bin |
| G2 | Never sell or ship stock that is reserved, quarantined or in transit | Domain rejects the operation; invariant tests pass |
| G3 | Make internal warehouse requests safe without duplicate shipping | Requested / dispatched / received / outstanding / transit stay distinct |
| G4 | Keep money and stock separate | Transfers create no revenue, AR, or supplier debt; invoice posting is the only stock issue |
| G5 | Give owners a daily exception list | Dashboard shows approvals, late transfers, aging, shortages |
| G6 | Make the demo reusable without contaminating real data | Separate simulation dataset, reset, guided cycle |

### Non-goals (v2 demo)

- It is **not** an accounting ledger, tax invoice, or payroll system.
- It does **not** provide server-side authentication or authorization; the PIN gate is a local demo, not a security boundary.
- It does **not** model multi-company ownership or profit per warehouse.
- It does **not** support partial project fulfilment (one invoice per project).

---

## 2. Assumptions

1. **One legal entity, two warehouses** (Jakarta and Bali). Warehouses are stock locations, not profit centres.
2. **Fabric is the unit of truth in metres**, stored as integer millimetres. Spare parts are integer pieces. They are never summed.
3. **Opening stock** is given for Luna:
   - colour 01: 60, 61.2, 63, 70, 70 m (324.2 m)
   - colour 02: 70, 70, 63, 50.3, 80 m (333.3 m)
   Each length is a separate roll.
4. Prices are **exclusive of tax**; the demo does not compute PPN. Money is integer IDR.
5. "Manager" approves internal requests, purchase orders, opname adjustments and indent refunds.
6. A **project** is fulfilled as one document in the demo. Partial fulfilment is a production item.
7. Sales may be **whole roll**, **cut length**, or **mixed** with parts on one invoice.
8. Colour swatches are **visual hints only**; a numeric colour code never determines a colour. An unset swatch is valid.
9. The demo is single-user. Role switching simulates the experience, not security.
10. Demo payments, supplier messages and banking are recordings, never real transactions.

---

## 3. Personas and role-specific defaults

Each persona signs in with their own account and PIN; the session determines the role. There is no role switcher. Demo PINs are `2468` (manager), `1357` (operator), `8642` (sales) until changed. This is a local gate, not server security.

Role scope in v2.44.1: **operator** (Fauzi) can reach Dashboard, tasks, production WIP (Advanced + enabled), stock, stock movements, internal requests, supplier receiving, opname and simulation (Advanced); **sales** (Henny, Sales/Owner) can reach Dashboard, tasks, read-only stock, stock movements, invoices, internal sales, deliveries, catalog, projects, customers, samples and simulation (Advanced); **manager** (Henry admin/owner in Jakarta, Nicolas owner in Bali) can reach everything, with Simple/Advanced switching, reports, master data, drivers/transport/fleet assets and settings. Drivers are master data only and have no login account.

Sidebar navigation (v2.53.0; Buku Sample menu v2.83.0): **Dashboard** followed by four consistent collapsible folders: **Master Data** (Customer, Supplier, Produk & Varian), **Operasional Gudang** (Stok & Roll, **Buku Sample**, Pergerakan Stok, Tugas Operasi, Stock Opname, Permintaan Gudang, Produksi WIP), **Business Transactions** (Pembelian, Penjualan, Pembayaran, Pengiriman), and **Report & System** (Laporan, Pengaturan, Panduan, Simulasi Data). Buku Sample is a single dedicated page at `#/buku-sample`; `#/sampel`, `#/penjualan?tab=sampel|sample`, `#/master?tab=sampel|buku-sample|buku`, and `#/stok?tab=sample|sampel` redirect there. Pesanan is hidden from menu and preferences; existing order data remains stored. All folders use the same chevron toggle; the folder containing the active route opens automatically. Customer → `#/pelanggan`, Supplier → `#/pemasok` and Produk & Varian → `#/master?tab=produk`. Katalog is hidden from navigation and product tab; `#/katalog` redirects to `#/master?tab=produk` for managers (sales keeps read-only legacy access).

Tabs Pembelian & Penjualan (v2.54.0): **Pembelian** has tabs **Daftar Pembelian**, **Penerimaan Barang** (pending PO list with Terima barang + GR table), **Retur Pembelian** (supplier return wizard and table), and **Tagihan & Pembayaran** (manager + advanced); **Buat PO** is a page-header button (outside the tab menu) opening the PO modal. Tabs Buat Pembelian, Pembelian Internal, and Pengiriman Impor are hidden from the UI; legacy `?tab=po|buat|internal|pengiriman` resolve to `daftar` and their data/functions remain stored. Partial supplier returns accept metres per roll and pcs per part, reduce the linked supplier bill (floor zero), void fully returned rolls, reduce partially returned roll `currentMm`, record `supplier_return` movements and audit. **Penjualan** has tabs **Daftar Penjualan**, **Pengambilan Barang** (picking monitor per posted invoice: roll, lot, bin, warehouse, Belum/Sudah diambil status, audited Tandai sudah diambil, link `#/tugas?type=picking`), and **Retur Penjualan** (partial/full customer return wizard, condition/disposition, credit reduces invoice `credited`, stock returns, damaged lines stay quarantine); **Buku Sample** was moved out to its own page in v2.83.0. **Buat faktur** is a page-header button on every Penjualan tab opening the invoice modal, and `?tab=buat` / `?new=1&roll=...` still open it. Legacy `faktur` tab resolves; `?tab=sampel|sample` redirects to `#/buku-sample`. Picking never moves stock again — invoice posting remains the single stock-issue event.

Sheer removal (v2.52.0): the Sheer fabric category, Aria collection, parent product `PRD-002`, variants `Aria-01`/`Aria-02`, related supplier prices, rolls, sample stock and dependent demo records are removed from seed and from existing local/cloud documents by a one-time schema-25 migration. Non-Sheer demo flows that referenced Aria were reassigned to Luna/Nova. Supplier `PT Kilau Sheer` stays. Sheer may be added manually later via Kelola Koleksi & Tipe because the purge runs only when migrating from schema < 25.

Produk & Varian (v2.62.0): renamed from Produk & Barang; tabs **Produk & Varian** and **Buku Sample**. Produk & Varian combines parent products and variants into one expandable hierarchy: the parent card summary shows code, name/brand, collection, cloth type, category, variant count and status; the body shows the variant table (variant code, colour name/code, width, buy/sell price, status, actions) plus **Tambah Varian** and **Edit Produk**. Spare Part and Katalog tabs are temporarily hidden from Produk & Barang; spare-part stock remains visible in Stok & Roll. One parent product (Produk Induk) is created per collection; existing SKUs are migrated as variants under their parent and retain old variant codes. Master stores identity only (code, name, brand, collection, cloth type, category, unit, status) — no roll IDs, roll counts or metres. **Buku Sample** manages buku sample per collection. Koleksi & Tipe are managed via the **Kelola Koleksi & Tipe** modal. Driver & armada and Gudang moved to **Pengaturan → Operasional**; legacy master tab links redirect there or fall back to Produk & Varian.

Produk & Varian prototype refresh (v2.82.0): page now follows the three-screen UI prototype — KPI strip (**Total Produk**, **Kain Utuh**, **Buku Sample**, **Lainnya**), category tabs (**Semua Produk**, **Kain Utuh**, **Buku Sample**, **Lainnya**), search/filter toolbar with live product count, and a product table (**Produk**, **Kode Produk**, **Kategori**, **Jumlah Varian**, **Status**, actions). Each product row expands to show its variant table with stock links, price aging, edit and row actions; on ≤700px the table becomes compact product cards and expanded variants stack into mobile cards. **Tambah Produk** now creates the parent collection and product atomically from **Nama Produk / Koleksi**, **Kategori**, **Satuan**, readonly auto **Kode Produk**, status radio, notes, and optional brand/tipe kain; editing a product keeps its collection locked. **Tambah Varian** can only be opened from an existing parent (row button or **Simpan & Tambah Varian**): the parent product/collection is locked in a read-only card, **Nama Varian** is required, **Kode Varian** is auto-suggested as `{KODE_PRODUK}-{A..Z}` (unique, with matching hidden `colourCode`), optional photo upload, status radio and notes remain, while technical/price details are collapsible. Data flow: `Tambah Produk` → create collection + `ensureProductForCollection` → `saveProduct`; `Tambah Varian` → locked `productId` + `collectionId` → `saveSku`; no variant can be created without a parent or moved across collections from the modal. Group mapping for tabs/KPIs derives from existing categories/cloth types: `cat-part`/`cat-motor` or rel/aksesori/motor → **Lainnya**, sample/sampel → **Lainnya**, remaining fabric → **Kain Utuh**.

Buku Sample Workspace (v2.83.0): setelah council UI/UX + functionality, Buku Sample dipisah total dari Produk & Varian dan Penjualan serta menjadi satu halaman kanonik **Operasional Gudang → Buku Sample** (`#/buku-sample`). Produk & Varian kini murni produk/varian: tab halaman dihapus, tab kategori **Buku Sample** dihapus, KPI **Buku Sample** diganti **Total Varian**; Stok & Roll kembali ke tab **Stok Barang (Rekap)** dan **Riwayat Aktivitas**. Semua link lama (`#/sampel`, `#/penjualan?tab=sampel|sample`, `#/master?tab=sampel|buku-sample|buku`, `#/stok?tab=sample|sampel`) redirect ke `#/buku-sample`. Halaman tunggal berisi KPI (Stok tersedia, Perlu restock, Buku sample aktif, Konversi, Deposit terbuka) dan tab internal **Stok & Katalog**, **Buku Pelanggan**, **Permintaan Antar-PT**, **Deposit**. Katalog menampilkan per baris stok: koleksi (foto/motif/tipe/kategori), **varian** (swatch + jumlah + nama warna), harga sample, deposit, stok vs minimum, lokasi/PT, status, aksi cepat **Beri**, **+ Stok**, **Detail**, serta menu **Riwayat procurement**, **Minta sample ke PT ini**, **Edit stok & harga**, **Hapus dari katalog**. Pencarian/filter kategori/PT-gudang/chip status bekerja client-side dengan hitungan baris dan alert restock yang bisa diklik; mobile memakai kartu produk terpisah. **Detail** membuka drawer berisi varian/SKU, stok per lokasi, riwayat procurement, dan distribusi terbaru. **Tambah Stok** (header/`+ Stok`) mencatat procurement pabrik per koleksi+gudang; lokasi showroom yang ada dipertahankan bila field lokasi dikosongkan. **Buat Buku Sample** merakit kit `sampleBooks` dari multi-pilih koleksi berstok di PT pengguna (1 pcs per koleksi berkurang, mode free, tidak memotong roll), lalu kit muncul di **Buku Pelanggan** dengan aksi **Detail**, **Tandai diberikan** (`giveSampleBook`), dan **Kaitkan faktur** (menautkan semua item kit yang belum terkait via `linkSampleToInvoice`). **Beri** per baris tetap memakai `createSample` (gratis/berbayar/deposit). Role: manager penuh (edit/hapus/approve/refund), sales boleh membuat/memberi/mengaitkan/minta, operator boleh melihat, menambah stok, dan membuka detail/riwayat (tanpa memberi ke pelanggan atau membuat kit). Domain `procureSampleStock` diperbaiki agar tidak menimpa lokasi showroom saat restock di gudang yang sama. Tidak ada perubahan schema (tetap 26).

Bahasa (v2.49.0): topbar toggle **ID | EN** switches UI language; default Indonesian, preference persisted in UI state. English translation applies to navigation, shell, login, common actions, Produk & Barang, Stok & Roll, Buku Sample, Customer/Supplier tables, Settings tabs, modals and toasts via a DOM translator with exact dictionary, dynamic count patterns and safe phrase fallback; user-entered data is not translated.

Stok & Roll (v2.51.0; tabs simplified v2.83.0): tabs **Stok Barang (Rekap)** and **Riwayat Aktivitas** (latest 60 movements + link to Pergerakan Stok); the old Stok Sample/Buku Sample tab was removed and redirects to `#/buku-sample`. Top actions are limited to **Tambah Roll**, **Terima Barang**, **Penyesuaian Stok**, and **Aksi Lainnya** dropdown (Tag A4, Info stok WA, Export CSV, Import Excel, Sinkron stok, Riwayat versi, Buka Pergerakan Stok). The Rekap hierarchy Koleksi → Tipe Kain → Varian/Warna → Roll ID is collapsed by default. One row at Roll level equals one physical roll (`Jumlah Roll = 1`) with ID Roll, total meter, lot, location, reserved, available and status. Default order: Koleksi A–Z → Tipe Kain A–Z → Varian by total physical metres including reserved (largest to smallest) → Roll ID A–Z. Header rows show roll count, total physical metres (including reserved) and availability badge. A Tipe Kain filter is available. KPI strip has 4 cards (Total fisik, Total tersedia, Roll tersedia, Koleksi berstok); reserved/quarantine totals sit in one inline note. The separate **Spare part / Rel & Aksesori / Motor & Otomasi** section is removed from Stok & Roll; spare-part data remains for records/backups.

Master Customer (v2.45.0): the Customer page lists customers with **Total Customer / Aktif / Nonaktif** KPIs, search, status/type filter, dense columns (Tipe, Kode, Nama, Alamat, Kontak Person, No. Telp, Status, Aktivitas Terakhir, Dibuat Oleh, Diedit Pada, Aksi), 10-row pagination, CSV export and a right-side Tambah/Edit drawer. Customers have a persisted `status` (default **Aktif**). **Nonaktif** keeps history and receivables but is excluded from new invoices, sales orders, projects, samples and deposits. The list activity column shows the latest CRM activity or follow-up; the full timeline remains on `#/pelanggan/:id`. No customer photo/logo field is added.

Master Supplier (v2.46.0): the Supplier page (`#/pemasok`, manager only) mirrors Master Customer with **Total Supplier / Aktif / Nonaktif** KPIs, search, Status/Asal/Kategori filters, dense table (Tipe, Kode Supplier, Nama Supplier, Alamat, Kontak Person, No. Telp, Status, Performa, Aktivitas Terakhir, Dibuat Oleh, Diedit Pada, Aksi), mobile cards, 10-row pagination and a right-side Tambah/Edit drawer. Suppliers are shared by both PTs and store NPWP, NIB, PKP flag, buyer PIC, city/province/postal code, supplier type, category, multiple contacts (one primary) and multiple bank accounts (one primary; IDR/CNY/USD). **Nonaktif** keeps PO/bill/price/performance history but is blocked from new POs/RFQs and hidden from PO, master-price and sample-stock supplier pickers. Performance score (0–100) derives from on-time receipts and supplier returns; no receipts yet shows “Belum ada data”. Excel/CSV import has preview, duplicate skip and template download; CSV export follows the active filters. Detail page `#/pemasok/:id` shows performance summary, PO/bill history, returns, prices, contacts, banks, legal/address info and audit trail. Legacy `#/pembelian?tab=pemasok` redirects to `#/pemasok`.

### 3.1 Warehouse operator ("Operator Gudang")

Needs speed on the floor, often on a phone, sometimes with gloves.

**Default landing:** `#/ringkasan` with warehouse-scoped KPIs and work queue, or `#/stok` when arriving from a scan/link.

**Primary tasks**
- Search roll / lot / colour / part; read physical, reserved, free, quarantine, transit.
- Receive supplier goods and record each roll length separately.
- Prepare and dispatch internal requests; record partial receipts.
- Follow cutting and packing instructions.
- Perform blind stock opname.
- Trace a roll's full history.

**UI rules**
- Warehouse selector is always visible; quantities are scoped to it.
- Mobile cards lead with roll ID, colour and the three quantities.
- Quantities use tabular numerals and metres with Indonesian decimals (`61,2 m`).
- Destructive or financial actions are absent, not just disabled.

### 3.2 Sales / customer service ("Sales / CS")

**Default landing:** `#/penjualan` or manager-style overview with customer follow-ups.

**Primary tasks**
- Customer profile: projects, samples, purchases, invoices, payments, deposits, activity.
- Quotes/orders/invoices/payments (demo: invoice is the sales document).
- Whole-roll and cut-length sales, mixed with parts.
- Samples and sample-to-purchase conversion.
- Customer deposits for indent and sample deposits.
- Returns and outstanding balances.

### 3.3 Manager / owner ("Manajer")

**Default landing:** `#/ringkasan` company view.

**Primary tasks**
- Decide exceptions: approvals, late deliveries, aging, project shortages.
- Compare stock availability across warehouses.
- Sales, gross margin, inventory value, slow-moving stock.
- Sample conversion and project material cost.

---

## 4. Scope

### 4.1 Implemented in the demo

| Area | What works |
|------|------------|
| Inventory | Collections, SKUs, lots, rolls, bins; physical/reserved/available/quarantine/transit; search and filters; roll trace; split and cut; whole-roll sale; quarantine; movement ledger; direct intake (opening/correction) with unique doc, lot, cost and reason; manager-confirmed Excel stock sync with archive of prior rolls |
| Tasks | Receive, putaway, picking, cutting, sewing/finishing, QC, transfer, shipment, opname, sample; assign/start/block/resume/complete/cancel; priority, due date, cutting queue, manager monitor, optional proof |
| Import purchasing | Local and Chinese suppliers; CNY prices and locked FX; PO value in CNY + IDR; CNY bills and payments; landed cost (freight/insurance/duty) in roll HPP; shipment BL/container, ETD/ETA, customs, arrival, documents |
| Access | Per-role login (manager/operator/sales) with PBKDF2 PIN, 8-hour session, 5-attempt lockout, PIN change, logout; role-specific home and action gating |
| Settings | Account/PIN, staff users (add/edit role/activate/deactivate/reset PIN), operational preferences, audit, backup/restore |
| Sales orders | Draft/confirmed order, customer + available roll/part, **reserves stock**, creator and full contents, **editable draft with re-reservation**, line prices, printable sales order, convert to invoice once; stock only moves at invoice. Optional module |
| Invoice discount | Fixed rupiah or percentage of subtotal, snapshot on the invoice, shown in detail and print |
| Faktur pajak | After posting: DPP/PPN 11% calculated from the invoice total, optional NPWP (customer fallback, 15/16 digits when filled), number, printable tax invoice; no manual price input; invoice total unchanged |
| Surat jalan | After posting: exactly one create action, editable while draft; customer/recipient + PIC, estimated arrival, courier (Internal/J&T/JNE/Lalamove/GoSend/Bali Kargo), courier-specific service, AWB typed **or photo**, weight, pieces, shipping/insurance/COD, any internal driver + any internal vehicle, address autocomplete + map, draft → dispatched → delivered → receiver confirmation; consignment-note print/PDF; stock never moves again |
| Print + PDF | Every printable document opens a preview with Cetak and Unduh PDF; PDF generated from the same layout |
| Driver master | Driver name, phone, vehicle type (motor/mobil/truk) and plate stored in Master Data; a driver may be linked to several vehicles and a vehicle to several drivers; surat jalan snapshots the selected driver/vehicle independently |
| Mobile drawer | Sidebar navigation scrolls independently at 320/390, including Advanced mode with all menu groups |
| Roll hierarchy | Default collection/motif → colour view ordered by most available; available rolls separated from sold/consumed; root roll → child rows keep parent/root identity, split lineage and conserved metres |
| QR stock tags | A4 sheet with 2 × 4 tags: searchable checkbox list of all rolls (select any set), repeated copies, or bulk collection/available scopes; include-sold option; QR opens `#/scan/:id` |
| AWB scan | Photo of the label is decoded by platform barcode detection, ZXing, or Tesseract OCR; the resi field is filled automatically and stays editable |
| Tracking | Stored app share link (Grab/GoSend/Lalamove) or official courier tracking page; “Lacak” buttons on invoice and Pengiriman |
| Arrival alert | Delivered deliveries add a Pengiriman nav badge and in-app notice; browser notifications can be enabled and fire when a delivery is marked Tiba |
| Supplier price book | Every fabric/part lists its supplier(s), latest price, currency, MOQ and validity; new quotes update master buy price; PO defaults to latest supplier price |
| Foreign buying | Explicit IDR/CNY; latest CNY→IDR shown only as reference, the **user must enter the rate**, which is snapshotted on the PO with timestamp/source; IDR HPP, bill and payment |
| Production WIP | Per-piece order: cutting → sewing → QC, reject/rework, piece-rate payroll, work-centre capacity, source roll/lot trace |
| Reporting | Stock, sales/margin, production WIP/payroll/capacity, orders, AR/AP, deposits, returns, samples, slow-moving |
| Master | Editable warehouses (create, code, name, prefix, contact, deactivate with usage guard); editable collections; categories; products with brand/image/notes; parts with brand/image/notes and optional parent part in the same category; suppliers local/import |
| Part hierarchy in stock | Parts grouped by category, with parent/child rows when `parentPartId` is set; stocked children remain visible when the parent has no stock in the selected warehouse |
| Image preview | Click/tap any product or part thumbnail to open a full-size preview; available to manager, sales and operator |
| Optional modules | WIP Production and Pesanan are hidden by default; manager enables them in Settings. Menu, dashboard links, report tabs and direct routes follow the flag |
| Simple / Advanced mode | Simple is the default daily operation: stock, tasks, transfers, purchasing, invoices, projects, customers, samples, opname and master-data updates. Advanced adds reports, simulation, tax invoice, surat jalan, import tabs, and unlocks optional WIP/Pesanan. Direct advanced routes redirect in Simple |
| Task tickets + online assignment | Task detail and filtered queue print tickets/PDF; printing is counted; online assignment can be disabled so tickets are printed and workers update status manually |
| Driver accounts | Asep/Rudi/Slamet are users with role driver and linked driver records; driver sees assigned deliveries/tasks, can Kirim/Tiba, but not confirm receiver |
| Transport & courier master | Lavishome Fleet internal plus third-party delivery options (Lalamove, GoSend, Bali Kargo, J&T Express, JNE Express); third parties are not fleet assets |
| Internal fleet | Motor/mobil/truk owned by Lavishome Fleet with plate, capacity, tax expiry and a many-to-many list of drivers; no one-driver/one-vehicle lock |
| Buku sample | Factory-supplied stock per collection; distribute one book to a customer, track history and conversion; no in-app book assembly |
| Catalog | Customer-facing colour/width/price/availability listing; print/PDF |
| In-app guide | 14 tutorial sections covering every business-process input |
| Manual stock | Stok → Tambah stok manual records fabric rolls or parts without a PO |
| Delivery schedule | Driver/date/courier/status overview; surat jalan warns about another delivery for the same driver on the same day |
| Chinese supplier demos | Ningbo, Shaoxing, Yiwu and Guangzhou suppliers, CNY price records and a draft Shaoxing PO |
| Internal requests | Create, submit, approve/reject, cancel before dispatch, dispatch from exact rolls, partial dispatch, partial receive, print request and surat jalan, 5-quantity progress |
| Purchasing | Suppliers, price list, PO, approval, partial receiving with per-roll lengths and lots, duplicate receipt block, over-receipt block, auto supplier bill (demo simplification), payables, supplier returns |
| Sales | Multi-line invoice, fabric + parts + service lines, draft → post, snapshot description/price/cost, payments, deposit application, customer returns with credit and quarantine, print |
| Projects | Create, requirements, FIFO auto-allocation, reservation, invoice/stock issue, handover, shortage, material cost, instructions print |
| CRM | Contacts, stage, next action, follow-up, activity log, projects/invoices/samples/deposits |
| Samples & deposits | Free / paid / refundable sample; roll cut; conversion link; deposit ledger; refund guards; indent deposit |
| Opname | Session per warehouse, snapshot, blind count, save draft, completeness, review, variance, recount, approve/post, permanent history, freeze |
| Reports | Stock by warehouse/SKU, valuation, movement, sales/margin, product performance, AR/AP aging, deposits, returns, samples, project shortage, slow-moving, audit |
| Demo | Separate simulation dataset, banner, start/resume/reset/exit, guided 60→10→50→partial payment cycle, JSON backup/restore with reference validation |

### 4.2 Partial in the demo

| Area | Limitation |
|------|------------|
| Supplier billing | Goods receipt and supplier invoice are created together; production separates them |
| Quote → order → invoice | Invoice is the only sales document |
| Project fulfilment | One invoice; no partial issue or multi-invoice project |
| Permissions | PIN session gates the UI; no server enforcement, no shared session |
| Attachments | File metadata only; bytes are not stored |
| QR / scan | QR printable; public scan page shows local stock status; no handheld-scanner integration |
| Payments | Recorded locally; no gateway, bank or reconciliation |
| As-of inventory | Movement history exists; historical balance reconstruction is not exposed |
| Transit exceptions | Damaged/lost/disputed goods in transit need a future workflow |

### 4.3 Planned (production)

Authentication and server authorization; transactional posting with idempotency; immutable posted documents; concurrency control; GR/IR reconciliation; partial project fulfilment; barcode/QR; accounting integration; notifications; offline sync; warehouse-level attribution policy; audit export; backups and disaster recovery.

---

## 5. Domain model

### 5.1 Entities

| Entity | Key fields |
|--------|-----------|
| `warehouse` | id, code, name, bin prefix, address, phone, **active** |
| `collection` | id, name, category, clothType, motive, motivePrice, defaultRollLengthM (60), defaultWidthCm (300), samplePrice, sampleDeposit, sampleMin, description |
| `sku` (colour variant) | id, collectionId, collectionName, clothType, code, colourCode, colourName, swatch (nullable), widthCm, unit `m`, buy/sell price, sellPriceUpdatedAt, brand/notes/image optional, active/dormant |
| `part` | id, SKU, name, category, brand, unit `pcs`, buy/sell price, image/notes optional, parentPartId optional (same category), active |
| `roll` | id, barcode (stable QR value), skuId, lot, receivedAt, receiptRef, originalMm, currentMm, reservedMm, warehouseId, bin, status, condition, costPerM, parentRollId, rootRollId, transit, reservations[] |
| `movement` | id, at, type, ref, warehouse from/to, sku/part/roll, qty, before/after, unit cost, value, user, role, note |
| `transfer` | id, from/to warehouse, neededBy, reason, projectId, transferKind internal_sale, shippingCost, shippingCostPerM, status, lines[] |
| `transfer line` | skuId, requestedMm, dispatchedMm, receivedMm, allocations[{rollId, dispatchedMm, receivedMm}] |
| `supplier` | id, name, contact, country, origin local/import, currency, fxRate, incoterm, port, terms, leadTime, notes |
| `purchase order` | id, supplier, currency, fxRate, dates, terms, status, lines[] with foreign price + IDR cost, totalForeign, total IDR |
| `goods receipt` | id, unique ref, kind `po`/`adhoc`, PO, supplier (nullable for adhoc), date, warehouse, currency/fx, lines with lot/lengths/rollIds, total, attachments |
| `supplier invoice` | id, supplier, PO, receipt, currency, fxRate, amountForeign, amount IDR, paid, paidForeign, payments[] |
| `shipment` | id, PO, supplier, mode, BL/AWB ref, container, ETD, ETA, status, history[], costs{freight,insurance,duty,other}, landedCostIdr, attachments |
| `task` | id, type, title, warehouse, assignee, priority, status, dueDate, project, roll, qtyMm, notes, printCount, printedAt, printedBy, history[], attachments |
| `customer` | id, name, company, npwp (optional), phone, whatsapp, contact, address, stage, nextAction, followUpDate, salesperson, activities[] |
| `project` | id, customer, name, location, targetDate, status, requirements[], allocations, invoiceId, attachments, history[] |
| `invoice` | id, customer, project, date, dueDate, status, lines[] (snapshot), subtotal, discountType, discountValue, discount, total, taxInvoice{number,npwp,ratePercent,dpp,ppn,total,issuedAt,issuedBy}, deliveryId, credited, depositApplied, payments[] |
| `delivery` | id, invoiceId, customer, recipientCustomerId, date, eta, pic, picUserId, picRole, address, courier, transportId, transportName, service, fleetAssetId, driverId, driver, driverPhone, vehicleType, plateNumber, trackingRef/AWB, trackingUrl, awbImage, recipientName, recipientPhone, weightKg, pieces, shippingCost, insurance, codAmount, instructions, status draft/dispatched/delivered/confirmed, lines[], receivedBy, confirmationNote, history[] |
| `driver` | id, userId (role driver), name, phone, vehicleType motor/mobil/truk, plateNumber, transportId, active, notes |
| `transport company` | id, code, name, type internal/third_party, contact, phone, address, active, notes |
| `fleet asset` | id, code/plate, name, type motor/mobil/truk, transportId (Lavishome Fleet), driverId (default driver), driverIds[] (all allowed drivers), capacityKg, taxExpiry, active, notes |
| `sales order` | id, customer, project, date, status draft/confirmed/converted/cancelled, createdBy/userId, lines[] with qty + unit price + amount, total, invoiceId, history[] |
| `supplier price` | id, supplierId, skuId/partId, price, currency, unit, moqMm/moqPcs, validFrom, validTo, priceIdr, createdAt, createdBy |
| `fx rate` | id, currency, rate, asOf, source, poId, createdBy |
| `production order` | id, customer/project, warehouse, targetDate, status, lines[] (roll, qty, piece length), notes |
| `production piece` | id, orderId, lineId, roll/lot, qtyMm, stage cutting/sewing/done/rejected, worker, QC note, operations[] |
| `payroll entry` | id, orderId, pieceId, stage, worker, rate, amount, date, paid |
| `work centre` | stage, name, capacityPerDay, ratePerPiece |
| `settings` | lowStockMm, taskDueDays, requireProofOnReceipt, uiMode simple/advanced (default simple), onlineAssignmentEnabled (default on), salesOrderEnabled (default off), productionEnabled (default off), operatorCanSeeCosts, sampleDepositRequired |
| `sample` | id, customer, sku, source roll/stockId, qty, mode free/paid/deposit, depositId, linkedInvoiceId, status |
| `sample stock` | id, collectionId, qty pieces, minQty, samplePrice, sampleDeposit, unitCost, warehouseId, location, photo (data URL), procurements[] (with photo), history[] |
| `sell price history` | id, itemType sku/part, itemId, oldPrice, newPrice, changedAt, changedBy, note, staleDays |
| `sample book` | id, name, customer/prospect, date, status ready/given, items[] (sampleId, skuId, rollId, qtyMm), givenTo, givenAt, history[] |
| `deposit` | id, customer, kind indent/sample, amount, applied, refunded, ledger[], sampleId |
| `return` | id, type customer/supplier, source invoice/receipt, lines, credit, status |
| `opname session` | id, warehouse, status, snapshot lines (expected, counted), adjustments, approvals, history[] |
| `audit` | id, at, user, role, action, entity, entityId, detail |

### 5.2 Units and precision

- `currentMm`, `reservedMm`, `originalMm` are **integer millimetres**.
- UI parses metres with comma or dot, formats with `Intl.NumberFormat('id-ID')`.
- Parts use `qtyPcs` integers; fractional part input is rejected.
- Money is `Math.round`ed to whole rupiah at every posting boundary.
- Invoice lines snapshot `qty`, `unitPrice`, `unitCost`, `description`, `lot`.

### 5.3 Roll identity rules

- Every physical roll has a unique stable ID (`RL-0001`) and a printable label.
- Cutting keeps the **parent roll identity** and creates a **child piece** with `parentRollId` and `rootRollId`.
- Wholesale of an entire roll does not split it; the roll becomes `sold`.
- A cut for sale creates a `sold` piece; a sample creates a `consumed` piece.
- A transit dispatch either moves the whole roll or creates a transit child; receipt may split it again.
- Parent + children lengths must equal the original length.

### 5.4 Statuses

| Entity | Values |
|--------|--------|
| Roll | available, quarantine, sold, consumed, void (+ `transit` object) |
| Transfer | draft, submitted, approved, rejected, dispatched, partially_received, received, cancelled |
| PO | draft, approved, partial, received, cancelled |
| Invoice | draft, posted, void |
| Project | draft, reserved, issued, handover, cancelled |
| Opname | counting, review, posted, cancelled |
| Deposit | open, partial, cleared, refunded |

---

## 6. Workflows

### 6.1 Receiving supplier goods

1. Create PO (supplier, dates, terms, fabric/parts).
2. Manager approves.
3. Receiver enters unique document ref, warehouse, and per line: lot and **each roll length separately** (parts: pcs).
4. System rejects duplicate refs and over-receipt per line.
5. Each length creates a new roll with its own ID, lot, bin, cost.
6. Demo creates a supplier bill at the same time. **Production:** GR and supplier invoice are separate documents reconciled before payables post.

### 6.2 Whole-roll and cut-length sale

1. Select customer, then a roll from a specific warehouse.
2. Choose **cut** or **whole**.
3. Cut `10 m` from `RL-0001` (60 m): parent becomes 50 m, a sold child piece of 10 m is created with the same lot/cost; total metres conserved.
4. Whole roll: only allowed when no metres are reserved; roll status becomes sold.
5. Invoice posting validates every line first, then issues stock **once** and snapshots costs.
6. Multi-line invoices may mix fabric (m) and parts (pcs).

### 6.3 Internal warehouse request / PO Internal

1. Destination warehouse requests products, colours, quantities, source warehouse, needed-by date, reason and optional project.
2. Manager approves or rejects.
3. **Approval does not reserve stock.** Availability is re-checked at dispatch.
4. Source warehouse selects exact roll IDs and quantities; dispatch reduces source metres and creates transit pieces.
5. Destination records partial or full receipt; each receipt creates a roll at destination, preserving lot and cost.
6. Print request and internal delivery note (surat jalan).

**Canonical example**

> Requested 15 m · dispatched 5 m · received 2 m
> **Not yet dispatched = 10 m** (`requested − dispatched`)
> **Still in transit = 3 m** (`dispatched − received`)

Outstanding dispatch is **never** derived from received quantity; doing so causes duplicate shipping.

**Cancellation** is allowed only before any dispatch. Transfer of damaged/lost/disputed goods needs a future exception workflow; it must not silently adjust transit.

**Financial rule:** transfers preserve quantity and cost and create **no** revenue, AR, or supplier payables.

### 6.4 Project fulfilment

**Draft → material reservation → invoice/stock issue → handover**

- Requirements are fabric (SKU + metres) and parts (pcs + warehouse).
- Fabric allocations point to exact rolls; FIFO auto-allocation is available.
- Reservation increases `reservedMm` / part `reserved`; availability drops immediately.
- **Invoice posting is the single authoritative stock issue.** Handover only changes status and records a date. Posting twice and handover double-deduction are rejected.

### 6.5 Samples and deposits

- **Free:** one factory sample piece, no money.
- **Paid:** one factory sample piece plus a service invoice (revenue), no second stock issue.
- **Deposit:** one factory sample piece plus a refundable liability; amount defaults to the collection deposit.
- Every sample records customer, SKU, source roll, metres, date, mode and linked invoice.
- Sample refund is only allowed after a qualifying linked posted purchase.
- Deposit ledger records receive/apply/refund; `amount − applied − refunded` is the balance.
- The same deposit amount can never be both applied and refunded.
- Indent deposits are obligations, not revenue; they are applied once to an invoice and unused balances stay visible.

### 6.6 Stock opname

1. Start session per warehouse (one active session per warehouse).
2. Snapshot all physical rolls.
3. Blind count: expected balance hidden; inputs accept metres.
4. Save draft; completeness is required to submit.
5. Manager reviews variance and value.
6. Recount or approve with a mandatory reason.
7. Approval posts adjustments with before/after, user, timestamp, reference and financial impact.
8. Session history is permanent.

**Freeze policy (demo):** while `counting` or `review`, sales, receiving, transfers and returns for that warehouse are blocked. Approval is rejected if a counted roll would fall below its committed reservations (`ALLOCATION_CONFLICT`).

### 6.7 Returns

- Customer return is against original invoice lines; cumulative returns cannot exceed sold quantity.
- Credit reduces the invoice outstanding; fabric returns create quarantine rolls; parts restock only when disposition is good.
- Supplier return is against received stock and reduces the linked payable.
- Duplicate credits are blocked by the cumulative quantity check.

### 6.8 Import suppliers, CNY and shipments

1. Supplier master marks **local** or **import**, with currency (IDR/CNY/USD), FX rate, incoterm and port, plus status, supplier type, category, NPWP/NIB/PKP, buyer PIC, address fields, multiple contacts and multiple bank accounts. New POs require an **Aktif** supplier; inactive suppliers remain readable for history.
2. Purchase order stores the **currency and FX at PO time**; line prices stay in the supplier currency and each line gets an IDR cost.
3. A shipment records BL/AWB, container, mode, ETD/ETA, and costs: freight, insurance, duty, other. Statuses: preparing → in transit → customs → arrived → received.
4. Receiving uses the PO FX for goods cost and allocates **landed cost** by line value, adding it to each received roll's cost per metre (parts: per piece).
5. The supplier bill is in CNY with an IDR equivalent; payments record the CNY amount, FX snapshot and IDR value. Payables aging remains IDR.
6. Duplicate shipment references and duplicate receipt references are rejected.
7. Landed cost is not a stock quantity, revenue or payable; it is part of inventory cost.

### 6.9 Operational tasks
- Task types: receive, putaway, picking, cutting, sewing/finishing, QC, transfer, shipment, opname, sample.
- Any task can link a warehouse, assignee, project, roll, target metres, priority and due date.
- Lifecycle: open → in progress → blocked/resumed → done, or cancelled.
- **Tasks never post stock.** Cutting as a task is only coordination; actual cutting is recorded by a WIP production order (`#/produksi`).
- Managers see all tasks and the cutting queue; operators default to their own tasks; sales can create sample tasks.
- Completion accepts a note and optional physical proof metadata.

### 6.10 WIP production orders

1. Create a production order from one or more available rolls, total metres and a piece length (e.g. 2.4 m per panel). The roll is reserved.
2. Cutting consumes the reservation, reduces the source roll and creates one WIP piece per length. Each piece keeps the source roll, lot and a unique code.
3. Each piece moves cutting → sewing → QC. QC can pass (done) or fail (rejected); rejected pieces can be reworked back to sewing.
4. Every completed stage writes one payroll entry at the work-centre piece rate. Payroll can be marked paid without a bank transfer.
5. Capacity shows active pieces per stage versus daily capacity and estimated days. It is an estimate, not a machine calendar.
6. Production never creates a sales invoice; invoicing remains a separate event. Cancellation before cutting releases the reservation; after cutting it requires a scrap workflow (planned).

### 6.11 Roll/part hierarchy, order documents and supplier pricing

1. **Roll hierarchy:** each roll has at most one parent. A split creates a child with `parentRollId` and the original `rootRollId`; the parent and child lengths conserve the original. Stock exposes a toggle between the flat roll list and a collection → colour/SKU → root → child tree.
2. **Sales order visibility:** the list shows the creator; the detail shows customer, project, creator, dates, history, every line with quantity/price/amount and the reservation. A confirmed or converted order is read-only except for printing.
3. **Draft order editing:** editing releases the old fabric/part reservations and reserves the new lines in one operation. A failed edit leaves the previous order and reservations intact.
4. **Sales order document:** printing produces “Pesanan Penjualan” with creator, lines, roll/lot, prices, total and signature space. It is not a tax invoice.
5. **Supplier price book:** each SKU/part can have quotes from multiple suppliers. The latest valid quote on the PO date is the default PO price; saving a newer quote refreshes the master IDR buy price.
6. **Import rate:** when buying in CNY, the PO shows the latest rate only as a reference and never prefills it. The user must enter the rate; that value, its timestamp and source are stored on the PO and become the new latest reference.
7. **Part hierarchy:** a part can point at one parent part in the same category. Stock groups parts by category and renders parents first with indented children; a stocked child whose parent has no stock in the selected warehouse is shown as a root so stock never disappears.
8. **Image preview:** product and part thumbnails are buttons. Activating one opens the full image in a modal; Escape, the close button or the backdrop returns to the previous screen. This works for every role that can see the image.
9. **Optional modules:** WIP Production and Pesanan are disabled by default. The manager can enable either in Settings; all entry points and direct routes are gated by the same flags.

### 6.12 Invoice discounts, faktur pajak and surat jalan

1. **Discount:** the invoice form accepts either a fixed rupiah amount or a percentage of subtotal. The resolved amount is shown before posting, snapshotted on the invoice and printed; line unit prices do not change.
2. **Faktur pajak:** after posting, the invoice detail shows the computed DPP and PPN 11% based on the invoice total. Issuing stores a tax number, optional NPWP, DPP, PPN and issuer; the invoice total and receivables do not change. NPWP is prefilled from the customer when available and may be left blank; when filled it must be 15 or 16 digits. Printing shows the same line prices, the tax breakdown and `-` for a blank NPWP.
3. **Surat jalan:** a posted invoice can create one delivery note with PIC pengiriman, driver, vehicle and address. Status moves draft → dispatched → delivered → confirmed; confirmation stores the receiver’s name and note. Printing excludes prices and states that stock already left at invoice posting.
4. **No second stock event:** delivery creation and every delivery status change are logistics events only; roll and part balances must remain unchanged.

### 6.13 Simple and Advanced modes

1. **Simple** is the default. It exposes ringkasan, tugas, stok, transfer, pembelian (PO + penerimaan), penjualan, proyek, pelanggan, sampel, opname, **master data** and pengaturan.
2. **Advanced** adds laporan, simulasi, tax invoice, surat jalan, purchasing import/shipment/bill/supplier tabs, and unlocks optional WIP/Pesanan when their toggles are on.
3. The manager switches mode from the topbar chip or Settings → Preferensi. Route guards redirect direct URLs to advanced screens while Simple is active.
4. Simple mode keeps the invoice discount, payments and returns; it hides only the advanced layers. WIP/Pesanan remain optional even in Advanced mode.
5. Demo user names are **Henry Martin** (manager), **Henny** (operator) and **Belinda** (sales).

### 6.14 Print/PDF, drivers, couriers and mobile drawer

1. **Print/PDF:** all printable documents use one preview with Cetak and Unduh PDF. PDF is generated from the same layout; no record changes.
2. **Driver master:** driver name, phone, vehicle type (motor/mobil/truk), plate and active flag live in Master Data. Surat jalan picks a driver and snapshots the details.
3. **Couriers:** Internal, J&T, JNE, Lalamove, GoSend, SiCepat, AnterAja and Bali Kargo are selectable; service, AWB/resi and consignment charges can be stored.
4. **Address:** the delivery address uses autocomplete from customer/previous delivery addresses and shows a map preview plus an external map link.
5. **Mobile drawer:** the sidebar scrolls independently; all menu items and the footer must be reachable at 320/390 without page overflow.
6. **Task simulation:** create → start → complete must work with note and optional proof; stock never changes.
7. **Task tickets/online assignment:** ticket printing and queue printing use the same Cetak/PDF preview; printing increments the ticket count. When online assignment is disabled, tasks are created without an online assignee and the ticket is used to assign the worker manually.
8. **Manual stock:** Tambah stok manual can add fabric rolls or spare parts without a PO.
9. **Delivery schedule:** sales shows driver/date/courier/status, and the surat jalan form warns when the driver is already scheduled that day.
10. **Warehouses:** only Jakarta (`JKT`) and Bali (`DPS`) are active demo locations; legacy Bandung/Surabaya references migrate to Bali.
11. **Chinese suppliers:** at least four import suppliers (Ningbo, Shaoxing, Yiwu, Guangzhou), CNY price records and a draft Chinese PO are available in Advanced mode.

### 6.15 Driver accounts, buku sample, catalog and guide

1. **Driver users:** Asep/Rudi/Slamet exist as users with role `driver`, each linked to a driver record. Driver can log in, see assigned surat jalan/tasks, Kirim/Tiba; sales/manager confirms the receiver.
2. **Transport & courier:** Lavishome Fleet internal plus third-party Lalamove/GoSend/Bali Kargo/J&T/JNE as delivery options. Third parties are not fleet assets; internal drivers are attached to a Lavishome Fleet vehicle.
3. **Buku sample:** factory books are stocked per collection. Distribute one to a customer/prospect and record mode/history. The app does not assemble its own book from roll cuts.
4. **Catalog:** customer-facing colors, width, sell price and availability; print/PDF; no cost/margin.
5. **Guide:** in-app Panduan with 14 sections covering every input flow and links to the relevant screen.

### 6.16 Internal fleet, consignment notes and production database

1. **Internal fleet:** Master Data → Driver & armada includes an **Armada internal** table. Each vehicle stores code/plate, name, type (motor/mobil/truk), Lavishome Fleet transport, a many-to-many list of drivers (with one default), capacity in kg, tax expiry and active flag. Seeded fleet is Honda Vario (Asep/Rudi), Toyota Hilux (Rudi/Asep/Slamet) and Isuzu Elf (Slamet/Rudi). Lalamove/J&T/JNE vehicles are not assets.
2. **Consignment surat jalan:** the delivery form captures recipient name/phone, courier, service (REG/YES/OKS/COD/CARGO), AWB/resi, weight, pieces, shipping cost, insurance, COD and delivery instructions. Master driver/vehicle still snapshots into the document.
3. **Consignment print:** the surat jalan prints as a courier-style note with sender/recipient blocks, AWB header, service, weight/pieces, charges, pseudo barcode and PIC/receiver signature lines. Goods lines remain price-free because the invoice issued the stock.
4. **PostgreSQL:** the reference server selects PostgreSQL when `DATABASE_URL` is set; otherwise it keeps the JSON file store. `db/schema.sql` defines state (JSONB + revision), audit, users, sessions and idempotency tables. Writes run in a transaction with `revision = previous + 1`; stale writes return `REVISION_CONFLICT`.
5. **Fallback:** `npm run server` without `DATABASE_URL` still starts with `storage: json`, so local demos need no database.
6. **Driver ↔ vehicle assignment:** drivers and vehicles are many-to-many. The driver form multi-selects vehicles and the vehicle form multi-selects drivers; linking never removes other links. The first/default pair is only a prefill on surat jalan. A driver without a vehicle is shown as **Belum ditugaskan**.
7. **Delivery modes:** internal delivery shows driver + assigned vehicle and snapshots `fleetAssetId`, `vehicleName`, `vehicleType` and plate. Third-party delivery hides internal fleet fields, keeps courier/service/AWB and stores an optional courier driver name with no fleet asset. The delivery stores `transportId`/`transportName`; card, list and print show the vehicle and transport.

### 6.17 Buku sample stock, roll QR, WA stock and price review

1. **Collection first, colour second:** collection defines cloth type and default roll size; SKU defines colour and actual width. The default is 60 m × 300 cm.
2. **Buku sample stock:** factory-procured books per collection in **Operasional Gudang → Buku Sample**. Add stock with **Tambah Stok** or row **+ Stok** (qty, cost, supplier, date, warehouse Jakarta/Bali, location/showroom, photo). Catalog filters stock by Tersedia/Perlu restock/Habis, category, PT/warehouse, and text (collection/motif/variant/location); Pelanggan tab filters distribution by Terkonversi/Belum konversi. Managers can edit qty, price, refundable deposit, minimum, warehouse, location, and photo. Giving a book or building a kit never cuts a roll; `Buat Buku Sample` assembles a multi-collection kit from the user's PT stock. Collection modal keeps sample price/deposit/min defaults only (no initial stock intake there).
3. **Roll tags:** each roll has a stable QR code and prints a stock tag with collection, motif, colour, width, lot, length and warehouse/bin. Scanning `#/scan/:id` opens a public stock-status page even when logged out; it shows current stock, total cut, remaining metres and cut history, with a login prompt for full actions. Searching `RL-0001` or the barcode value finds the roll.
4. **WA stock:** customer master stores a WhatsApp number. Customer detail and Stock generate a message of available metres/prices, copy it, or open `wa.me`.
5. **Price review:** sell-price changes are separate from master edits. The price editor shows current price, last update, history and a 90-day confirmation gate.
6. **Warehouse sale:** transfer ongkir is recorded per transfer and divided across requested metres; received rolls carry the higher landed HPP.
7. **Surat jalan:** Pengiriman lists posted invoices without a delivery note and links back to the invoice.

---

## 7. Business rules (normative)

| ID | Rule |
|----|------|
| BR-01 | Available = physical − reserved; never negative. |
| BR-02 | A cut may not consume reserved metres; whole-roll sale requires zero reservation. |
| BR-03 | A split conserves length: parent after + child = parent before. |
| BR-04 | Each cut piece keeps a parent reference and root roll ID. |
| BR-05 | Quarantine and transit stock can never be sold. |
| BR-06 | New sales of inactive/dormant SKUs are blocked. |
| BR-07 | Parts accept integers only; metres and pieces are never added. |
| BR-08 | Invoice posting issues stock exactly once; handover never issues. |
| BR-09 | Posted invoice lines keep snapshotted description, qty, price and cost. |
| BR-10 | Transfer outstanding = requested − dispatched, not requested − received. |
| BR-11 | Transit = dispatched − received; transit is not stock at either warehouse. |
| BR-12 | Internal transfers create no revenue, AR, or supplier AP. |
| BR-13 | Approval does not reserve; dispatch re-checks availability. |
| BR-14 | Transfer cancellation is only before dispatch. |
| BR-15 | Receipt document refs are unique; over-receipt per PO line is rejected. |
| BR-16 | Project issue requires complete allocation and reserves before invoicing. |
| BR-17 | Deposit balance = amount − applied − refunded; refunds above balance are rejected. |
| BR-18 | Sample refund requires a linked qualifying purchase. |
| BR-19 | Opname blocks warehouse mutations while counting/reviewing. |
| BR-20 | An adjustment below committed reservation requires allocation resolution first. |
| BR-21 | Returns cannot exceed sold quantity; credit cannot be duplicated. |
| BR-22 | Simulation writes to a different storage key and never mutates main data. |
| BR-23 | Restore validates every reference before replacing data. |
| BR-24 | Financial reports are company-level; warehouse profit needs an explicit policy. |
| BR-25 | Warehouse code and bin prefix are unique; deactivation is refused while physical stock, transit, parts, active requests, or an active opname reference it. |
| BR-26 | Direct stock intake requires a unique document reference, warehouse, lot (fabric), individual lengths, cost, reason, and audit; it creates no supplier payable. |
| BR-27 | A whole-roll invoice line may only post if the roll length still equals the draft snapshot. |
| BR-28 | Sample deposits are refund-only; they cannot be applied as invoice credit. |
| BR-29 | PINs are stored as salted PBKDF2 hashes; sessions expire after 8 hours; five failures lock the account for 60 seconds. Demo only, not production auth. |
| BR-30 | Operational tasks coordinate work but never change stock; stock changes only through receipts, transfers, invoices, samples and opname adjustments. |
| BR-31 | Import POs store the supplier currency and the FX rate at PO time; receipt cost and supplier bill store the resulting IDR at that rate. |
| BR-32 | Landed cost (freight, insurance, duty, other) is allocated proportionally by line value and added to received unit cost; it is not revenue or a separate stock quantity. |
| BR-33 | Shipment reference (BL/AWB) is unique per PO; ETA must be after ETD; status changes are kept in a timeline. |
| BR-34 | Physical proof is optional and stored as metadata (name, type, size, note, user, time); file bytes are not persisted in the demo. |
| BR-35 | A manager must be able to see open/overdue tasks, cutting queue, sales and receivables from the dashboard. |
| BR-36 | Operator navigation is limited to attendance/warehouse work: summary, tasks, stock, internal requests, purchasing receiving, opname and simulation; sales/CRM/report/settings are not reachable. |
| BR-37 | Sales navigation is limited to summary, tasks, stock (read-only), invoices, orders, projects, customers, samples and simulation; purchasing/opname/master/settings are not reachable. |
| BR-38 | A sales order posts no stock. Converting it to an invoice posts stock exactly once; a converted or cancelled order cannot be converted again. |
| BR-39 | At least one active manager must remain; deactivating the last manager is rejected. |
| BR-40 | Product, part, supplier, warehouse, user and settings edits are written to the audit trail; images are optional and stored as small data URLs in the demo. |
| BR-41 | A sales order reserves fabric and parts immediately; cancelling releases them, converting consumes them and posts stock exactly once. |
| BR-42 | Cutting a production order consumes its reservation and creates one WIP piece per piece length; the piece keeps the source roll, lot and code. |
| BR-43 | Each completed production stage writes one payroll entry at the work-centre piece rate; payroll is marked paid without a bank transfer. |
| BR-44 | Production never creates a sales invoice; invoicing is a separate commercial event. Capacity is a daily estimate from active pieces. |
| BR-45 | Import PO currency and FX are entered at buying time; the rate is never prefilled from the supplier, latest reference or previous PO. Received HPP and supplier bills use that snapshot. |
| BR-46 | Rolls form a parent/child forest per collection: a split creates a child whose `parentRollId` and `rootRollId` preserve lineage, and parent + child lengths conserve the original. |
| BR-47 | A sales order records its creator, line quantities and unit prices. Only a draft can be edited; saving releases the old reservations and reserves the new lines in the same operation. |
| BR-48 | A printable sales order is a commercial order document, not a tax invoice; stock still moves only when the order is converted and the invoice is posted. |
| BR-49 | Supplier price records are the source of truth for PO defaults: the latest price valid on the PO date is used, and saving a newer quote refreshes the master buy price in IDR. |
| BR-50 | Every import PO requires a user-entered CNY→IDR rate and stores it with timestamp and source; each saved rate is appended to the FX history as the new reference. |
| BR-51 | A spare part may have one parent part only within the same category; cycles are rejected. Stock groups parts by category and renders parents before their children; a child with stock remains visible if its parent has no stock in the selected warehouse. |
| BR-52 | Product and part thumbnails open a full-size preview for every role; closing returns focus to the thumbnail. |
| BR-53 | WIP Production and Pesanan are optional modules, off by default. When off, their navigation entries, dashboard links, report tabs and direct routes are unavailable; enabling the setting restores all of them. |
| BR-54 | Invoice discount may be fixed rupiah or a percentage of subtotal (0–100). The resolved discount is snapshotted and never exceeds subtotal; line prices are unchanged. |
| BR-55 | Faktur pajak is issued only for a posted invoice, once. DPP and PPN are derived from the invoice total (PPN 11%), not entered manually, and the invoice total and AR stay unchanged. NPWP is optional: it falls back to the customer record, accepts 15 or 16 digits when filled, and may print as `-` when blank. |
| BR-56 | A surat jalan belongs to one posted invoice and captures PIC pengiriman. Dispatch, arrival and receiver confirmation are status events only; stock was already issued by the invoice and must not move again. |
| BR-57 | Simple mode exposes only the daily flow; Advanced mode additionally exposes reports, simulation, tax invoice, surat jalan, import tabs and optional WIP/Pesanan. Master-data updates are available in Simple for the manager. Advanced routes are blocked in Simple mode and the mode switch is manager-only. |
| BR-58 | Every printable item opens a preview with Cetak and Unduh PDF. The PDF uses the same document layout and never alters the underlying record. |
| BR-59 | A delivery may reference a driver from master; the delivery snapshots name, phone, vehicle type and plate so later master edits do not rewrite history. Courier is Internal, J&T, JNE, Lalamove, GoSend, SiCepat, AnterAja or Bali Kargo. |
| BR-60 | The mobile sidebar must scroll independently of the page; a drawer must never trap nav items or the footer behind the viewport. |
| BR-61 | Printing a task ticket increments `printCount` and records who/when. When online assignment is off, task creation omits the online assignee and the printed ticket carries the manual assignment. |
| BR-62 | Manual stock addition is the only stock-in path that does not need a PO; it still writes movements, lot/roll identity and audit. |
| BR-63 | Only Jakarta and Bali are active demo warehouses. Legacy Bandung/Surabaya references migrate to Bali. |
| BR-64 | A driver is a user with role `driver` linked to a driver record. Driver access is limited to assigned deliveries/tasks; drivers may dispatch/mark arrived but only sales/manager confirm receipt. |
| BR-65 | Corporate transport companies are master data; a driver may be linked to one. Delivery keeps the driver/vehicle snapshot. |
| BR-66 | A buku sample is stock procured from the factory per collection. The app never assembles its own book; giving a book consumes one stock piece, records recipient/date and does not move roll stock. |
| BR-67 | The catalog shows active sellable colours, width, sell price and available stock; it never exposes cost, supplier or margin. |
| BR-68 | Internal fleet codes/plates are unique. Drivers and vehicles are many-to-many: `driverIds` stores every allowed driver and `driverId` is only the default. Linking/unlinking never silently removes unrelated links. Later edits never rewrite deliveries that already snapshotted driver/vehicle. |
| BR-69 | A surat jalan may carry consignment fields (service, AWB text/photo/scanned number, recipient customer, ETA, PIC user, tracking share link, weight, pieces, shipping, insurance, COD, instructions). The service must belong to the selected courier (`SERVICES_BY_COURIER`); tracking links must be http/https. These fields are delivery data only and never change stock, invoice total or AR. |
| BR-70 | The reference API writes state with an optimistic revision: a write is accepted only when `newRevision = currentRevision + 1` inside a transaction; otherwise it returns `REVISION_CONFLICT` and the caller must reload. |
| BR-71 | `DATABASE_URL` selects PostgreSQL; without it the server uses the JSON file store. Both paths use the same domain validation and audit contract. |
| BR-72 | A surat jalan snapshots its transport/armada. An internal delivery uses the selected internal vehicle and its Lavishome Fleet transport; a third-party courier maps to its transport and carries no internal fleet asset. Later master edits never rewrite the delivery. |
| BR-73 | Third-party couriers are options, not assets. They may store courier/AWB and an optional courier driver name but never an internal `fleetAssetId`. |
| BR-74 | Every collection defines a cloth type and default roll size (default 60 m × 300 cm); colour remains on the SKU. |
| BR-75 | Buku sample stock is counted per collection. Factory procurement increases stock and records qty, cost, supplier and date; giving a book decrements one piece and writes customer, date, mode, source and conversion history. Buku sample never cut sellable rolls. |
| BR-76 | Every roll has a stable QR code; the printable tag includes QR, collection, motif, colour, width, lot, length and warehouse/bin. A4 sheets print 2 columns × 4 rows with plain margins from an explicit multi-roll selection, repeated copies, or a collection/available bulk scope. |
| BR-77 | Selling prices keep a change history. A price unchanged for 90 days or more cannot be changed without explicit confirmation; the old/new price, user and note are retained. |
| BR-78 | Stock hierarchy is ordered by most available metres. Available rolls and sold/consumed rolls must be visually separated; a sold roll never inflates available totals. |
| BR-79 | An invoice has exactly one create action for a surat jalan. A draft surat jalan can be edited; once dispatched it is read-only. Resubmitting the create action must fail with `DELIVERY_EXISTS`. |
| BR-78 | WhatsApp is optional on a customer. The stock message lists only available stock and never cost or supplier data. |
| BR-79 | Warehouse-to-warehouse transfer is an internal sale: ongkir is recorded and added to destination roll HPP when received. |
| BR-80 | A posted invoice without a surat jalan is surfaced as an operational warning; printing remains delivery-only. |
| BR-81 | QR scan needs no login to show a read-only stock status page; actions require login and the scanned roll URL is retained. |
| BR-82 | Buku sample stock supports Tersedia/Habis and Terkonversi/Belum konversi filters; managers may edit qty, price, deposit, minimum, Jakarta/Bali warehouse and an optional photo. Photos are local data URLs and can be removed. |
| BR-83 | Each collection defines a motif and base motif price; each colour/SKU keeps an independent sell price. |
| BR-84 | A draft, dispatched or delivered surat jalan may be edited; a confirmed one is locked. Edits never move stock. |
| BR-85 | Surat jalan print has two layouts: A4 laser with exactly three copies (ORIGINAL customer, POD, logistic archive) separated by cut lines, or a 9.5 × 11 in monochrome dot-matrix form. Neither layout shows prices. |
| BR-86 | Excel stock sync is manager-only and requires a preview plus explicit confirmation. It archives prior available rolls (void) instead of deleting them, keeps invoice/movement references, imports samples to Buku Sample, and refuses to run twice for the same plan key. |
| BR-87 | Stock workspace defaults to collections with available stock, collapsed; drill-down is collection → motif/colour → lot/roll. Analytics rank collections and motifs by available metres. |
| BR-88 | Buku sample deletion is a soft delete: the stock row disappears and qty becomes 0, but customer distribution history remains valid. |
| BR-89 | WA share supports multiple collections and motifs; an empty motif selection means all motifs in the selected collections. Resi copy is number-only; link copy is separate. |
| BR-90 | Customer Excel import is previewed and confirmed, normalizes phone numbers, skips duplicates by normalized phone or case-insensitive name, and keeps contact/source metadata. |
| BR-91 | Invoice fabric lines select collection → motif/colour → roll, default to whole roll, and only allow cut mode when the roll has no active reservation. |
| BR-92 | The customer profile stores a delivery map address and PIC penerimaan. The map is an embedded Google Maps query, not a stored coordinate. |
| BR-93 | Cloud sync is optional. The whole main dataset is revisioned in one Neon Postgres JSONB row through `/api/cloud`; conflicts are last-write-wins. This is shared back-office sync, not per-action transactional concurrency. |
| BR-95 | The `/api/cloud` function is pinned to Vercel region `sin1` (Singapore). The Neon project should use AWS `ap-southeast-1` (Singapore); the connection string and sync key live only in Vercel environment variables. |
| BR-96 | Two PTs: PT Lavishome Tekstil Nusantara (Jakarta, code LVS) and PT Lavishome Bali (code LVB, owner Nicolas). Users belong to one PT; Jakarta wh-jkt, Bali wh-bali. |
| BR-97 | Accounts: Henry Martin (manager, admin/owner, Jakarta), Henny (sales, sales/owner, Jakarta), Fauzi (operator, Jakarta), Nicolas (manager, owner, Bali). Drivers are master data only and never get login accounts. |
| BR-98 | Customer visibility is per PT. A customer is visible to another PT only when `shared` is true; creating a customer with a matching normalized phone or case-insensitive name in another PT marks both records shared. |
| BR-99 | Internal sales Jakarta→Bali are invoices with `companyId` seller and `internalCompanyId` buyer. Posting moves rolls/parts to the buyer warehouse and keeps them available; it is not a normal stock sale. Bali creates internal purchase drafts; only the seller PT may post them. |
| BR-100 | Sample book stock is visible to both PTs. A non-owning PT requests sample stock free or paid; the owning PT approves, decrementing source qty and creating/incrementing destination sample stock. |
| BR-101 | Third-party expeditions never store/display a driver. Driver and vehicle fields are cleared and the surat jalan notes say the driver is determined by the expedition. Internal fleet selections still snapshot driver, phone and company vehicle. |
| BR-102 | Bali initiates an internal PO to Jakarta from Jakarta stock. The internal price is the sell price minus `internalDiscountPct` (default 10%), always below outside-sale pricing. The PO tracks requested → shipped → received. Seller approves/ships; shipping creates and posts the internal invoice and moves stock. Buyer confirms receipt. |
| BR-103 | Internal sample requests are free or paid, never deposit. The requesting PT sees status/history; the owning PT approves and stock moves to the requester's warehouse. |
| BR-104 | Surat jalan estimates weight per roll/lot from width × GSM. A cut line uses its cut metres, so it is lighter than the whole roll. The delivery stores roll count, unique lot count and per-line estimated kg; the printed surat jalan shows them and the total. |
| BR-105 | Payments can be recorded multiple times as deposit, installment or full. Full pays the entire remaining balance. Each payment stores date, kind, method, transfer number/reference, note and optional proof photo. Amounts use Indonesian thousand separators for readability. |
| BR-106 | A company-scoped payment ledger lists every receipt with payer, invoice, date/time, kind, method, transfer number, amount and proof screenshot. Proof can be selected from a file or pasted from the clipboard (Ctrl+V); clicking opens the full screenshot. |
| BR-107 | A4 tag printing supports scope per roll, per katalog/koleksi, per motif/warna and all available rolls. Sorting supports katalog A–Z → motif → roll, motif A–Z → katalog → roll, roll A–Z, most available metres, and lot A–Z. |
| BR-108 | The Pembayaran page tracks posted invoices as Belum bayar (paid 0), Belum lunas (partial) or Lunas. It shows total/paid/outstanding, last payment, filters, sorting and small stats. Receipts are listed by date and can be edited or deleted; deleting restores the outstanding balance. |
| BR-109 | A4 tag printing accepts multiple catalogs and multiple motif/colours. The motif list follows the selected catalogs; the preview and printed sheet use the union of rolls. |
| BR-110 | Payment entry shows the live remaining balance after the entered amount. Bank sender uses Indonesian bank marks; each receipt stores bank, method, transfer number and proof. The payment page keeps bank/method on each receipt but does not show a separate method-summary card. |
| BR-111 | Stock opname lines are ordered by collection, then motif/colour, then roll A–Z. The count row shows Belum dicek / Ada tanpa meter / Tidak ada / Ada · X m live. Sudah/Belum dicek chips, plus collection and motif filters, narrow the list. Mobile QR scan marks the roll Ada and focuses its metre input. |
| BR-112 | Presence-only counts are valid and keep the system metres; “Tidak ada” counts as 0. Each checked line stores countedBy/countedAt. The result shows participants, duration, measured/presence-only/missing counts and variance. |
| BR-114 | Review compares Sebelum (sistem) and Hitungan fisik side by side with Selisih. The counter/submitter cannot approve their own session. A supervisor may recount (archiving the previous round), open an investigation, then approve the final adjustment. Opname updates the same RL/lot; it never creates a new RL or lot. |
| BR-115 | Mobile QR scanning uses BarcodeDetector when available and a bundled jsQR canvas decoder otherwise; QR image upload is also decoded with jsQR. |
| BR-116 | A QR action lives in the centre of the mobile bottom navigation and opens the camera directly. It must not auto-focus a text field or open the keyboard. After a scan, show a confirmation page with roll, lot, collection/motif, location and default system metres; the physical metre field is always editable. Empty metre + Ada = presence only; Tidak ada = missing. |
| BR-117 | The desktop opname page hides the camera QR action; mobile is the primary QR experience. |
| BR-113 | Internal-company naming is **Perusahaan Internal**, not PT. Dalam. |
| BR-94 | Stock sorting applies to collections, motifs, roll rows and mobile cards. Options are most available metres, name A–Z and name Z–A; the default is most metres. |

---

## 8. Permissions

Demo role switching is a **UX simulation**. Production must enforce the following on the server for every mutation and query.

In v2.43.1 the role comes from a PIN session (PBKDF2 hash, 8-hour session, 60-second lockout after five failures). This improves the demo flow but remains client-side: clearing storage resets it, and a user with devtools can bypass it. Server-side permission checks are still mandatory.

| Capability | Operator | Sales | Manager |
|-----------|:--------:|:-----:|:-------:|
| View stock, roll trace | ✓ | ✓ | ✓ |
| Direct stock intake (no PO) | ✓ | – | ✓ |
| Create/submit internal request | ✓ | – | ✓ |
| Dispatch / receive transfer | ✓ | – | ✓ |
| Approve / reject transfer | – | – | ✓ |
| Count opname | ✓ | – | ✓ |
| Approve / post opname | – | – | ✓ |
| Receive supplier PO | ✓ | – | ✓ |
| Create PO | – | ✓ | ✓ |
| Create/post invoice, payment | – | ✓ | ✓ |
| Apply invoice discount (fixed / percent) | – | ✓ | ✓ |
| Issue/print faktur pajak | – | ✓ | ✓ |
| Create/dispatch/confirm surat jalan | – | ✓ | ✓ |
| Create sales order / convert to invoice | – | ✓ | ✓ |
| Create project / reserve / issue | – | ✓ | ✓ |
| Create customer / sample / deposit | – | ✓ | ✓ |
| Refund sample deposit | – | – | ✓ |
| Refund indent deposit | – | – | ✓ |
| Edit master data / suppliers | – | – | ✓ |
| Create/edit warehouses | – | – | ✓ |
| Manage staff users, roles and PIN resets | – | – | ✓ |
| Manage settings and preferences | – | – | ✓ |
| Login and change own PIN | ✓ | ✓ | ✓ |
| Backup / restore | – | – | ✓ |

**Production requirements:** deny-by-default policy, role + warehouse scope on queries, immutable audit of every mutation, idempotency keys on posting endpoints, and no trusting client-computed totals.

---

## 9. Reporting definitions

| Report | Definition | Label |
|--------|-----------|-------|
| Stock by warehouse/SKU | Sum of physical rolls at location; reserved and available separated | **Current balance** |
| Inventory value | Σ `currentMm/1000 × costPerM` + parts `qty × buyPrice`; transit shown separately | Current |
| Movement history | Append-only view of `movement` records with ref/user/time | Historical |
| Sales summary | Posted invoices; revenue, snapshotted COGS, gross margin | Period |
| Receivables aging | Outstanding by due-date age buckets | As of today |
| Payables aging | Supplier bill balance by due-date buckets | As of today |
| Slow-moving | Stock with no posted sale in ≥ 90 days | Current |
| Sample conversion | Converted samples ÷ total samples | Period |
| Project shortage | Required − allocated per requirement; material cost at cost | Current |
| P&L | **Not provided.** Management margin only, not a ledger | Clearly labelled |

No dashboard figure is hardcoded: all are computed from the same records.

---

## 10. Acceptance criteria

Statuses refer to the automated suite in `tests/` and browser verification on 7 Nov 2026.

| ID | Criterion | Status |
|----|-----------|--------|
| AC-01 | Opening Luna rolls exist as individual lengths (60, 61.2, 63, 70, 70 / 70, 70, 63, 50.3, 80) | Pass |
| AC-02 | Cutting 10 m from a 60 m roll leaves 50 m and a traceable 10 m piece | Pass |
| AC-03 | Reserved metres cannot be sold; available never negative | Pass |
| AC-04 | Whole-roll sale is blocked when reservations exist | Pass |
| AC-05 | Mixed invoice keeps metres and pieces separate and posts once | Pass |
| AC-06 | Transfer 15/5/2 yields outstanding 10 and transit 3; no revenue/AP created | Pass |
| AC-07 | Dispatch over outstanding and receipt over transit are rejected | Pass |
| AC-08 | Approval does not reserve; dispatch re-checks availability | Pass |
| AC-09 | Transfer preserves metres and unit cost; transit excluded from warehouse stock | Pass |
| AC-10 | Duplicate receipt ref and over-receipt are rejected | Pass |
| AC-11 | Return cannot exceed sold quantity or be credited twice | Pass |
| AC-12 | Deposit cannot be refunded twice or refunded + applied | Pass |
| AC-13 | Sample refund requires a qualifying linked purchase | Pass |
| AC-14 | Project issue deducts once; handover deducts nothing; second issue rejected | Pass |
| AC-15 | Part reservations are released exactly once on project issue | Pass |
| AC-16 | Opname freezes warehouse mutations and requires completeness | Pass |
| AC-17 | Opname adjustment below reservation is rejected | Pass |
| AC-18 | Dormant SKU sale is rejected | Pass |
| AC-19 | Simulation dataset is independent from main | Pass |
| AC-20 | Backup validates references and refuses broken restore | Pass |
| AC-21 | Key screens render without console errors; no page-level horizontal overflow at 320/390/768/desktop | Pass |
| AC-22 | Blind opname view exposes no expected balances | Pass |
| AC-23 | Lighthouse accessibility = 100 on dashboard, stock detail, transfer detail, simulation | Pass |
| AC-24 | Guided cycle: receive 60 → sell 10 → 50 remaining → partial payment | Pass |
| AC-25 | Each role logs in with its own PIN; wrong PIN reduces attempts; 5 failures lock 60 s | Pass |
| AC-26 | PIN can be changed after verifying the current PIN; weak/duplicate PINs are rejected | Pass |
| AC-27 | Warehouse can be created/edited; duplicate code/prefix rejected; deactivation blocked while in use | Pass |
| AC-28 | Direct intake creates individual rolls/parts with unique ref, lot, cost, reason and movements | Pass |
| AC-29 | Whole-roll draft with changed length is rejected | Pass |
| AC-30 | Sample deposit cannot be applied to an invoice | Pass |
| AC-31 | Task can be created, assigned, started, blocked/resumed and completed; stock unchanged | Pass |
| AC-32 | Manager sees overdue tasks and cutting queue on the dashboard | Pass |
| AC-33 | Import PO in CNY stores FX, converts to IDR, and records a CNY payable | Pass |
| AC-34 | Landed cost increases received roll cost per metre | Pass |
| AC-35 | Shipment tracks ETD/ETA/status and rejects duplicate reference | Pass |
| AC-36 | Optional proof metadata is stored on task/receipt/shipment | Pass |
| AC-37 | Mobile bottom navigation and 2-column task tiles work at 320/390 | Pass |
| AC-38 | Manager creates staff with role/PIN; new account logs in; deactivated account cannot | Pass |
| AC-39 | Last active manager cannot be deactivated | Pass |
| AC-40 | Product/part create-edit keeps stable ID, stores brand/image and audit entry | Pass |
| AC-41 | Supplier can be created/edited as local or CNY import | Pass |
| AC-42 | Sales order does not move stock; conversion issues stock once | Pass |
| AC-43 | Operator cannot reach sales/CRM/settings; sales cannot reach purchasing/opname/master | Pass |
| AC-44 | Preference “sales order off” hides the menu and document | Pass |
| AC-45 | Sales order reserves stock; conversion releases and issues once | Pass |
| AC-46 | Production order cuts 10 m into 5 pieces, payroll 25k, and preserves qty | Pass |
| AC-47 | Piece can be sewn, QC pass/reject, reworked; stats update | Pass |
| AC-48 | Capacity load and payroll payment are derived from pieces | Pass |
| AC-49 | Import PO accepts explicit CNY + FX at buying | Pass |
| AC-50 | Production/payroll/capacity report derives from same pieces | Pass |
| AC-51 | Reference server: scrypt login, shared revision, RBAC action; operator cannot post invoice | Pass |
| AC-52 | Stock hierarchy groups collection → colour → root → child and conserves metres after a split | Pass |
| AC-53 | Sales order shows creator, contents and prices; draft edit re-reserves and recalculates total | Pass |
| AC-54 | Printable sales order contains creator, lines, prices and “bukan faktur” note | Pass |
| AC-55 | Product/part master lists suppliers and latest price; a new quote updates buy price | Pass |
| AC-56 | PO defaults to latest supplier price; CNY PO requires a user-entered rate and stores it with timestamp/source | Pass |
| AC-57 | Part parent must share category, cycles are rejected, and stock shows parent/child rows by category | Pass |
| AC-58 | Product/part thumbnail opens a full-size preview for manager, sales and operator | Pass |
| AC-59 | Fresh seed hides WIP + Pesanan; enabling/disabling the setting updates menu, routes, dashboard and report tabs | Pass |
| AC-60 | Invoice applies fixed or percentage discount; 10% of Rp 340.000 gives Rp 306.000 total | Pass |
| AC-61 | Posted invoice issues one tax invoice; DPP + PPN equals total; duplicate issue rejected | Pass |
| AC-62 | Surat jalan captures PIC, follows draft → dispatched → delivered → confirmed, and leaves stock unchanged | Pass |
| AC-63 | Simple mode exposes 22 core routes (incl. Master Data, Pengiriman, Katalog, Panduan); Advanced exposes 28 with WIP+Pesanan; advanced URLs redirect in Simple | Pass |
| AC-64 | Every print preview offers Cetak and Unduh PDF; PDF file generated from the document | Pass |
| AC-65 | Driver master stores name/phone/vehicle/plate; surat jalan selects a driver and snapshots vehicle + plate | Pass |
| AC-66 | Courier options include Lalamove/GoSend; address autocomplete and map preview work; mobile sidebar scrolls at 320/390 | Pass |
| AC-67 | Task ticket and queue print increment printCount; online assignment off hides assignee/assign action | Pass |
| AC-68 | Manual stock add works from Stok/`?add=1`; warehouse list is Jakarta + Bali only | Pass |
| AC-69 | Driver schedule shows driver/date/courier/status and warns about same-day double assignment | Pass |
| AC-70 | Four Chinese suppliers and a draft Chinese PO are present and selectable | Pass |
| AC-71 | Driver users can log in, see only assigned deliveries/tasks, and cannot open invoices/master/settings | Pass |
| AC-72 | Transport master shows 4 companies; drivers link to internal/Bali Kargo | Pass |
| AC-73 | Buku sample stock is procured per collection and distribution reduces books; no in-app book assembly | Pass |
| AC-74 | Catalog renders active colours/prices and prints/PDFs; in-app guide renders 14 sections | Pass |
| AC-75 | Internal fleet seeds 3 vehicles, links drivers many-to-many, stores capacity/tax and rejects duplicate vehicle codes | Pass |
| AC-76 | Surat jalan captures J&T/JNE consignment fields and prints an AWB/barcode/signature consignment note without prices | Pass |
| AC-77 | `db/schema.sql` defines revisioned state, audit, users/sessions and idempotency tables; PG store uses transactions and rejects stale revisions | Pass |
| AC-78 | Server without `DATABASE_URL` starts with the JSON store and `/api/health` reports `storage: json` | Pass |
| AC-79 | Customer and faktur pajak accept a blank NPWP; a filled NPWP validates 15/16 digits and falls back to the customer record | Pass |
| AC-80 | Surat jalan selects any driver and any internal vehicle independently; generated card/list/print show the chosen vehicle and Lavishome Fleet transport | Pass |
| AC-81 | Linking a driver to another vehicle keeps earlier links; third-party delivery has no fleet asset and keeps courier/AWB only | Pass |
| AC-82 | Collections render cloth type and 60 m × 300 cm default; new SKUs inherit the cloth type | Pass |
| AC-83 | Factory buku sample stock is priced per collection, decremented when given, and customer/collection history shows books/purchases and procurement | Pass |
| AC-84 | Every roll prints a QR tag with stable barcode value and location | Pass |
| AC-85 | Customer WhatsApp is stored and the stock share action produces a copy-paste message and wa.me link | Pass |
| AC-86 | A price unchanged ≥90 days blocks saving until confirmation and records old/new price history | Pass |
| AC-87 | Transfer ongkir increases destination roll HPP by ongkir ÷ requested metres | Pass |
| AC-88 | Pengiriman lists posted invoices without a surat jalan | Pass |
| AC-89 | Logged-out QR scan renders stock status; detail button prompts login and preserves the scanned roll | Pass |
| AC-90 | Buku sample filters Tersedia/Habis and Terkonversi/Belum konversi; manager edits stock/price/warehouse | Pass |
| AC-91 | Collection stores motif/base price; colour variants keep independent prices | Pass |
| AC-92 | A4 tag output is 210 × 297 mm with 8 tags per sheet; arbitrary multi-roll selection, repeated copies and collection scopes work | Pass |
| AC-95 | PIC is selectable from active users grouped by role, including driver, and the name/role are snapshotted | Pass |
| AC-96 | AWB photo decoding fills the resi field; manual entry remains when decoding fails | Pass |
| AC-97 | Tracking links open from the delivery; delivered packages show a nav badge, in-app notice and optional browser notification | Pass |
| AC-98 | Surat jalan can be edited while draft, dispatched or delivered; confirmed documents are locked | Pass |
| AC-99 | AWB OCR reduces merged text to the leading 8–20 digit resi and prefers long numeric groups | Pass |
| AC-100 | Surat jalan prints either 3 A4 copies (ORIGINAL, POD, ARSIP) with cut lines, or a 9.5 × 11 in monochrome dot-matrix form | Pass |
| AC-101 | Courier marks are visible for every courier without relying on external logo files | Pass |
| AC-102 | Internal surat jalan hides resi/link, shows the internal SJ number and accepts a manual driver name | Pass |
| AC-103 | Online couriers show the app share link; logistics couriers show AWB upload/scan, never both | Pass |
| AC-104 | Editing an active surat jalan can remove the AWB photo without losing the typed resi | Pass |
| AC-105 | Surat jalan print shows weekday (Hari) and a driver signature block | Pass |
| AC-106 | Buku sample stock/procurement stores a photo and shows a clickable thumbnail | Pass |
| AC-107 | Opening Tag A4 from a roll detail puts that roll first in the picker and in the print order | Pass |
| AC-108 | Manager can preview the 13 Nov 2026 plan, confirm it, and import 2,175 rolls / 144,590.62 m / 40 samples | Pass |
| AC-109 | Prior available rolls become void with movement notes; invoice/project/movement references remain valid | Pass |
| AC-110 | Stok default view is a collapsed collection list with only available stock; collection → motif → lot drill-down works | Pass |
| AC-111 | Stock stats show available rolls, collections with stock and active motifs, plus top collection/motif rankings | Pass |
| AC-112 | WA share requires collection then motif and shows available rolls/metres for that scope | Pass |
| AC-113 | Manager can soft-delete a buku sample stock row while distribution history remains | Pass |
| AC-114 | Manager can upload a dated Excel, preview counts, download a backup, and sync a different date | Pass |
| AC-115 | WA share can select multiple collections and multiple motifs, with a combined roll/metre preview | Pass |
| AC-116 | Resi copy writes only the tracking number; the link copy is separate | Pass |
| AC-117 | Cek resi opens cekresi.com with the resi prefilled | Pass |
| AC-118 | QR tags print the scan URL plus manual PIC and date | Pass |
| AC-119 | Customer Excel import normalizes phones, previews count, skips duplicates, and creates new customers | Pass |
| AC-120 | Creating an invoice offers collection → motif → roll, defaults to whole roll, and fills the roll length | Pass |
| AC-121 | Penjualan links to surat jalan and can print/create surat jalan and faktur pajak from the invoice detail | Pass |
| AC-122 | Customer profile shows a delivery map and PIC penerimaan | Pass |
| AC-123 | Settings downloads and restores the full database JSON | Pass |
| AC-124 | Neon cloud sync saves and pulls the shared dataset with a revision guard | Pass (code path; needs DATABASE_URL + LAJUR_SYNC_KEY) |
| AC-125 | Sidebar, Stock page and Settings open the in-app changelog | Pass |
| AC-126 | Stock sort switches between most metres and A–Z/Z–A | Pass |
| AC-127 | The cloud API deploys to Singapore (`sin1`) and reads `DATABASE_URL`/`LAJUR_SYNC_KEY` from Vercel env | Pass (region verified after deploy) |
| AC-128 | Login shows Henry, Henny, Fauzi and Nicolas with PT/job title; no driver login | Pass |
| AC-129 | Customer list/detail is scoped per PT, and matching customers in both PTs become shared | Pass |
| AC-130 | Jakarta can sell internally to Bali; posting moves a roll from wh-jkt to wh-bali | Pass |
| AC-131 | Bali can create an internal purchase draft; Jakarta sees and posts it | Pass |
| AC-132 | Bali can request sample stock free/paid; source PT approval moves qty to Bali | Pass |
| AC-133 | Third-party surat jalan hides driver/vehicle and adds the expedition note | Pass |
| AC-134 | Bali can see Jakarta stock, create a PO internal, and see internal price cheaper than list price | Pass |
| AC-135 | Jakarta approves/ships the PO; invoice posts and stock moves to Bali; Bali confirms receipt | Pass |
| AC-136 | Sample requests show tracking history and no deposit | Pass |
| AC-137 | Surat jalan auto-fills estimated kg, roll count and lot count from the invoice; cut pieces are lighter | Pass |
| AC-138 | Every roll/lot line on surat jalan shows estimated kg and totals in print | Pass |
| AC-139 | Payments can be deposit/installment/full with transfer number and proof photo | Pass |
| AC-140 | Payment ledger lists payer, invoice, date/time, kind, method, transfer no., amount and proof screenshot | Pass |
| AC-141 | Proof can be pasted from clipboard and opened full-size | Pass |
| AC-142 | A4 tags can print per roll, katalog, motif/colour or all available rolls | Pass |
| AC-143 | Tag ordering can be changed by katalog, motif, roll, metres or lot | Pass |
| AC-144 | Pembayaran page filters unpaid/partial/paid and sorts by date, outstanding or customer | Pass |
| AC-145 | Payment receipts can be edited or deleted later | Pass |
| AC-146 | Multiple catalogs and multiple motif/colours print in one A4 run | Pass |
| AC-147 | Partial payment shows the remaining balance before saving | Pass |
| AC-148 | Bank sender and method stats are stored and displayed | Pass |
| AC-149 | Opname sorts collection → motif → roll and filters by both | Pass |
| AC-150 | Opname shows live ada/tidak ada and metre count | Pass |
| AC-151 | Mobile QR scan focuses the matching roll count row | Pass |
| AC-152 | Opname splits counted/uncounted and supports presence-only marks | Pass |
| AC-153 | Opname result lists participants, duration, missing rolls and metres | Pass |
| AC-154 | Internal company label uses Perusahaan Internal | Pass |
| AC-155 | Review shows before/after/selisih side by side | Pass |
| AC-156 | Counter cannot self-approve; recount and investigation are available | Pass |
| AC-157 | Mobile QR works via BarcodeDetector or jsQR fallback | Pass |
| AC-158 | QR action is in the mobile bottom nav and updates opname presence/metres | Pass |
| AC-159 | Desktop hides the opname camera QR action | Pass |
| AC-160 | Mobile QR opens camera without forcing keyboard focus | Pass |
| AC-161 | Scan confirmation shows roll/lot and editable default metres | Pass |
| AC-162 | Master Supplier page renders Total/Aktif/Nonaktif KPIs, search, Status/Asal/Kategori filters, 12-column table, mobile cards, 10-row pagination and right drawer | Pass |
| AC-163 | Supplier stores multiple contacts and bank accounts with one primary each; legacy contact/phone/email stay synced to the primary contact | Pass |
| AC-164 | Inactive supplier is blocked from createPO with `SUPPLIER_INACTIVE` and excluded from PO, master-price and sample-stock pickers; reactivation restores eligibility | Pass |
| AC-165 | Supplier Excel/CSV import previews rows, skips duplicate code/name, maps status/origin/PKP and creates contacts/banks; CSV export follows filters; legacy Supplier tab link redirects to `#/pemasok` | Pass |
| AC-166 | Legacy SKUs migrate to one parent product per collection as variants with old variant codes preserved; products/backup validate links | Pass |
| AC-167 | Produk & Barang renders tabs Daftar Produk, Daftar Varian, Buku Sample; Spare Part and Katalog are hidden for now and legacy links fall back to Daftar Produk | Pass |
| AC-168 | Stok & Roll Rekap shows Koleksi → Tipe Kain → Varian → Roll ID, one row per physical roll, sorted collection A–Z → type A–Z → variant by total physical incl. reserved descending → Roll ID A–Z | Pass |
| AC-169 | Stok Sample tab appears in Stok & Roll; Driver & armada and Gudang render under Pengaturan → Operasional with legacy master tab redirects | Pass |
| AC-170 | Produk & Barang combines parent products and variants in one expandable hierarchy with Tambah Varian/Edit Produk actions and only Produk & Varian + Buku Sample tabs | Pass |
| AC-171 | Topbar ID/EN toggle translates navigation, shell, Produk & Barang, Stok & Roll and common labels, persists the choice, and leaves user data unchanged | Pass |
| AC-172 | Produk & Varian and Stok & Roll hierarchies are collapsed by default; Stok & Roll top actions are 4 (Tambah Roll, Terima Barang, Penyesuaian Stok, Aksi Lainnya) with secondary items in the dropdown | Pass |
| AC-173 | Stok & Roll tabs are Stok Barang (Rekap), Stok Sample (Buku Sample), Riwayat Aktivitas; sidebar Master Data, Operasional Gudang, Business Transactions, Report & System all use consistent collapsible folders | Pass |
| AC-174 | Stok & Roll renders no Spare part / Rel & Aksesori / Motor & Otomasi section and no spare-part pcs note | Pass |
| AC-175 | Schema-24 to 25 migration purges Sheer category, Aria collection/product/variants/rolls/prices/sample stock and dependent records while backup validation stays green | Pass |
| AC-176 | Penjualan has Faktur & Pembayaran and Buku Sample tabs; Buku Sample and Pesanan are absent from the sidebar; Pesanan toggle is absent from Preferences; `#/sampel` redirects to Penjualan → Buku Sample | Pass |
| AC-177 | Business Transactions order is Pembelian, Penjualan, Pembayaran, Pengiriman, Proyek; Pembelian has tabs Daftar, Buat (inline form), Penerimaan, Retur, Internal, Pengiriman Impor, Tagihan | Pass |
| AC-178 | Penjualan has tabs Daftar, Pengambilan Barang, Retur, Buku Sample with Buat faktur as a page-header button; supplier and customer returns support partial quantities, update bills/receivables and stock, and picking status is tracked with link to Tugas Operasi | Pass |
| AC-179 | Pembelian shows only Daftar, Penerimaan, and Retur tabs; Buat PO is a header button and legacy tab queries resolve to Daftar | Pass |
| AC-180 | Pembayaran has Pembayaran Masuk and Pembayaran Keluar tabs; Masuk shows Daftar Piutang Customer with search/status/export/Bayar; Keluar shows Daftar Hutang Supplier with search/status/export/Bayar; Catat Pembayaran header button opens picker for active tab; `#/pembelian?tab=tagihan` redirects to Keluar | Pass |
| AC-183 | Both Pembayaran lists include a date picker with Semua Tanggal / Harian / Mingguan / Bulanan / Kuartalan period filters, range hint, row count update, and combined search/status/export filtering | Pass |
| AC-184 | Both Pembayaran lists show Tempo and Sisa Hari, default sort Terbaru with due/outstanding sort options, and nested sub-tabs Daftar Piutang / Riwayat Masuk and Daftar Hutang / Riwayat Keluar with matching UI/UX | Pass |
| AC-185 | Aging buckets (Belum jatuh tempo, 1–30, 31–60, 61–90, >90) show totals; totals footer updates with filters | Pass |
| AC-186 | Notification Center shows H-3, due-date, and 7-day overdue reminders with WhatsApp quick link | Pass |
| AC-187 | Quick payment modal per row, combined payment allocation across invoices, credit limit blocking, PDF statements, and saved filters work | Pass |
| AC-188 | Pembayaran adopts the reference UI: inline Masuk/Keluar switch, 3-column summary, card header with count/overdue chip/history link, one-row filter bar with Ekspor, simplified tables with Tempo/status under Jatuh tempo, Terima/Bayar/Detail plus ellipsis menu | Pass |
| AC-189 | Filter bar stays clean: date input hidden until period chosen, calendar-icon period select, saved-filter panel collapsed behind icon toggle, uniform control heights | Pass |
| AC-190 | Pembayaran filter stays on one line for Masuk and Keluar; saved-filter toggle is in card header; Master Data menu/page renamed Produk & Varian | Pass |
| AC-191 | Variant thumbnails are uniformly 34×34 (photo or swatch); topbar cloud status chip shows live status/revision and triggers syncNow when clicked | Pass |
| AC-192 | Cloud sync configured automatically via build-injected default workspace/key; existing local data is pushed as newest revision, fresh devices pull latest; per-device opt-out marker works | Pass |
| AC-193 | Produk & Varian shows Tambah Koleksi directly; manager modal buttons say Tambah Koleksi/Tambah Kategori; creating a collection reopens manager modal and prepares its parent product | Pass |
| AC-194 | Product cards have Edit Koleksi; delete is blocked when variants/rolls/sample stock exist; archive toggles product active; product search/filter; bulk Excel/CSV variant import; Roll/Stok indicator links to filtered Stok & Roll | Pass |
| AC-195 | Previous rich cloud dataset restored as revision 14 (50 collections, 36 products, 261 variants, 2195 rolls, 22 customers) and cloud bootstrap pulls remote first (no local overwrite) | Pass |
| AC-196 | Produk & Varian uses pill tabs, Kelola dropdown (Tambah/Kelola koleksi, Tipe & satuan), 4-column summary, filter bar with Import varian, product card menus, variant table with stock links, and Tambah produk modal with Simpan & tambah varian | Pass |
| AC-197 | All KPI/metric strips across Dashboard, Laporan, Produk & Varian, Pelanggan, Pemasok, Pembayaran, Stok & Roll, Transfer, and Buku Sample use the unified icon metric card (`statCard` / `.kpi-strip`); no legacy `.cust-kpi`/`.pay-summary`/`.prod-summary` metric markup remains | Pass |
| AC-198 | P0-1..P0-4: server-side auth (HttpOnly session cookie, PBKDF2 PIN hashes, server lockout), no sync key in browser, sync only after login, conflict-safe sync with explicit resolution + mutation-generation queue, 50 server revision snapshots with manager restore, quota error banner, backup reminder/last-backup stamp, strict dataset guard, role-restricted pushes, CSP/security headers, self-hosted fonts/vendor libraries, CSV formula neutralization | Pass |
| AC-181 | Pengiriman has Daftar Pengiriman and Riwayat Pengiriman tabs; Buat Pengiriman is a header button opening the invoice picker | Pass |
| AC-182 | Proyek is absent from sidebar and `#/proyek` redirects to Dashboard; Settings Data shows the read-only internal & import archive | Pass |
| AC-93 | JNE accepts REG/YES/OKS only; an invalid service is rejected on create and update; AWB photo and ETA persist | Pass |
| AC-94 | Stock hierarchy/list groups available above sold and sorts colour groups by most available metres | Pass |

Test evidence: `node --test` → 100/100 passing; browser route sweep → 22/22 Simple routes and 28/28 Advanced routes with WIP + Pesanan enabled, zero console errors; viewport checks at 320/390/768 show overflow 0 and 16 px inputs; the mobile sidebar scrolls independently; task create/start/complete and ticket printing verified; PDF generated from the print preview. Lighthouse accessibility 100 on login, dashboard, tasks, production, stock hierarchy, purchasing, invoice detail with tax/delivery, sales-order detail, master, settings and simulation.

---

## 11. Non-functional requirements

- **Performance:** client-side render under 100 ms for the demo dataset; avoid per-keystroke full re-render (inventory filters update only the list).
- **Accessibility:** WCAG AA contrast; visible focus; 44 px touch targets on tablets/phones; modal focus trap and Esc; semantic headings; reduced-motion support.
- **Responsiveness:** 320, 390, 768 px and desktop; no page-level horizontal scroll; wide tables scroll inside their container.
- **Data safety:** separate simulation key; reference-validated restore; reset is explicit and confirmed.
- **Time zone:** business dates in Asia/Jakarta; timestamps stored as ISO and rendered local.

---

## 12. Production architecture

### 12.1 Target stack

A runnable **reference API** now lives in `server/` (Node built-ins, scrypt PIN, HttpOnly session, RBAC per action, revisioned state, atomic writes). With `DATABASE_URL` it stores the versioned domain document in PostgreSQL JSONB inside ACID transactions with an optimistic revision guard, audit, users/sessions and idempotency tables (`db/schema.sql`); without it, it falls back to `server/data/state.json`. It proves the auth/transaction contract but is not wired to the static demo and is not yet multi-node.

- **API:** modular monolith (e.g., Node/NestJS or Laravel) with domain modules mirroring `src/domain`.
- **Database:** PostgreSQL. The current store keeps the whole versioned document in JSONB; production should move rolls, reservations, ledger and posted documents to row-level tables with unique constraints on receipt refs and `SELECT … FOR UPDATE` or serializable transactions.
- **Posting:** one transaction per document; idempotency key per submit; outbox for events; immutable posted rows (no updates, reversals only).
- **Auth:** OIDC, server sessions, RBAC + warehouse scope; step-up approval for manager actions.
- **Files:** object storage with signed URLs; virus scanning.
- **Jobs:** aging snapshots, shortage checks, notifications, backups.
- **Observability:** structured audit log, request tracing, alerting on negative stock or failed postings.
- **Deployment:** managed Postgres, container app, CDN static frontend, daily PITR backups, restore drills.

### 12.2 Migration from the demo

1. Freeze master data: SKUs, colours, widths, units, warehouses, bins.
2. Import opening rolls with measured lengths and costs; validate totals against physical count.
3. Import open AR/AP/deposits as opening balances, not as new transactions.
4. Pilot one warehouse for 2–4 weeks with parallel counting.
5. Add barcode labels and scanner test.
6. Train the freeze policy and the distinction between reserved/transit.
7. Go-live with read-only legacy access for one period.

### 12.3 Roadmap

| Phase | Scope | Exit criteria |
|-------|-------|---------------|
| P0 (done) | Demo, invariants, PRD, design system, PIN login, warehouse master, tasks, import shipments, settings, roles, driver accounts/transport/fleet assets, Simple/Advanced mode, roll/part hierarchy, image preview, sample books, catalog, guide, optional WIP/Pesanan, sales orders, invoice discount, faktur pajak, surat jalan/PIC/driver/courier/AWB/map, print+PDF, supplier price book, FX snapshots, production, payroll, capacity, PG schema/store, optional NPWP, internal fleet assignment, third-party delivery mode, Lavishome rebrand, buku sample stock/edit/warehouse, public QR stock scan page, motif/base pricing, WA stock share, sell-price review, transfer ongkir, A4 QR tag sheets, editable surat jalan with ETA/AWB photo/courier services, many-to-many driver–vehicle links, availability-sorted stock hierarchy, multi-roll A4 picker, PIC role dropdown, AWB photo decoding, courier tracking links and arrival notifications, JNE Code128 scan hardening, courier brand marks, active surat jalan editing, number-focused AWB extraction, A4 3-copy and dot-matrix surat jalan print, internal courier mode with manual driver, courier-specific AWB/link fields, AWB photo removal, weekday display, sample-book photos, tag-print priority, manager-confirmed 13 Nov 2026 Excel stock sync, collapsed stock-only collection drill-down, top collection/motif analytics, cascading WA share, sample deletion, dated Excel upload with backup and sync history, WA multi-collection/motif selection, resi-only copy, third-party cek resi, QR tag URL/PIC/date, customer Excel import, collection→motif→roll invoice entry with whole-roll default, surat jalan/tax shortcuts from Penjualan, customer delivery map/PIC, database download/upload, in-app changelog, stock sort by name/metres, optional Neon shared dataset sync via /api/cloud, two PT companies with customer isolation/sharing, internal sales Jakarta→Bali, Bali internal purchases, sample requests free/paid without deposit, Bali-initiated PO internal with cheaper pricing and tracking, driver master without login accounts, estimated roll/lot weight on surat jalan, multi-kind payments with proof photo | 100/100 tests, a11y 100 |
| P1 | Server + Postgres, auth, RBAC, immutable posting, audit, backups — JSONB store and PG schema done in v2.12; wire UI and row-level posting remain | Concurrency and duplicate-submit tests pass |
| P2 | GR/IR separation, supplier invoices, partial project fulfilment, attachments, barcode | Reconciliation report matches |
| P3 | Accounting integration, warehouse attribution policy, forecasting, notifications | Month-end close reconciled |
| P4 | Offline/PWA sync, scanner hardware, driver tracking | Field pilot signed off |

---

## 13. Risks and open questions

| Risk | Mitigation |
|------|------------|
| Local data loss (browser cleared) | Demo discloses; export JSON; production uses Postgres + backups |
| Role confusion (UI hides, server does not enforce) | Documented; production RBAC mandatory |
| Double shipping on partial transfers | Outstanding = requested − dispatched; tested |
| Cost drift on splits | Child inherits `costPerM`; tested |
| Opname freeze blocks urgent shipping | Freeze policy explicit; cancel session is available to manager |
| Colour matching errors | Codes/lots shown; swatch marked as reference only |
| Deposit/refund abuse | Ledger + balance checks + manager approval |
| Partial project delivery not supported | Out of scope; flagged in UI and PRD |

**Open questions for the client**
1. Should whole-roll sale be allowed when the roll is partially reserved? (Current: no.)
2. What is the approval threshold for indent refunds and stock adjustments?
3. Which warehouse owns transit cost and shrinkage?
4. Is PPN required on invoices, and at what rate?
5. Do projects need multi-invoice/partial delivery in phase 1?
