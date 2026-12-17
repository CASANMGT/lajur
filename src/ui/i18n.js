/**
 * Lightweight DOM translator for the ID/EN language switch.
 * Default UI language is Indonesian; English is applied to rendered text and
 * common attributes via an exact dictionary plus safe phrase fallback.
 */

const EN = {
  // Shell / navigation / topbar
  'Lewati ke konten utama': 'Skip to main content',
  'Gudang tekstil': 'Textile warehouse',
  'Dashboard': 'Dashboard',
  'Master Data': 'Master Data',
  'Customer': 'Customer',
  'Supplier': 'Supplier',
  'Produk & Barang': 'Products & Variants',
  'Operasional Gudang': 'Warehouse Operations',
  'Stok & Roll': 'Stock & Rolls',
  'Pergerakan Stok': 'Stock Movements',
  'Tugas Operasi': 'Operational Tasks',
  'Stock Opname': 'Stock Opname',
  'Permintaan Gudang': 'Warehouse Requests',
  'Produksi WIP': 'WIP Production',
  'Penjualan': 'Sales',
  'Pembelian': 'Purchasing',
  'Pembayaran': 'Payments',
  'Pengiriman': 'Deliveries',
  'Proyek': 'Projects',
  'Buku Sample': 'Sample Books',
  'Pesanan': 'Sales Orders',
  'Daftar Pembelian': 'Purchase List',
  'Buat Pembelian': 'Create Purchase',
  'Penerimaan Barang': 'Goods Receiving',
  'Retur Pembelian': 'Purchase Returns',
  'Pembelian Internal': 'Internal Purchases',
  'Pengiriman Impor': 'Import Shipments',
  'Tagihan & Pembayaran': 'Bills & Payments',
  'Daftar Penjualan': 'Sales List',
  'Buat Penjualan': 'Create Sale',
  'Pengambilan Barang': 'Picking',
  'Retur Penjualan': 'Sales Returns',
  'Daftar pembelian': 'Purchase list',
  'Buat pembelian': 'Create purchase',
  'Penerimaan barang': 'Goods receiving',
  'Retur pembelian': 'Purchase returns',
  'Pembelian internal': 'Internal purchases',
  'Pengiriman impor': 'Import shipments',
  'Tagihan & pembayaran': 'Bills & payments',
  'Daftar penjualan': 'Sales list',
  'Buat penjualan': 'Create sale',
  'Pengambilan barang': 'Picking',
  'Retur penjualan': 'Sales returns',
  'Belum diambil': 'Not picked',
  'Sudah diambil': 'Picked',
  'Buat retur': 'Create return',
  'Piutang Usaha': 'Accounts Receivable',
  'Hutang Usaha': 'Accounts Payable',
  'Pembayaran Masuk': 'Incoming Payments',
  'Pembayaran Keluar': 'Outgoing Payments',
  'Daftar Pengiriman': 'Delivery List',
  'Riwayat Pengiriman': 'Delivery History',
  'Buat Pengiriman': 'Create Delivery',
  'Arsip internal & impor': 'Internal & import archive',
  'Laporan': 'Reports',
  'Pengaturan': 'Settings',
  'Panduan': 'Guide',
  'Simulasi Data': 'Data Simulation',
  'Beranda': 'Home',
  'Tugas': 'Tasks',
  'Stok': 'Stock',
  'Kirim': 'Ship',
  'Akun': 'Account',
  'Gudang aktif': 'Active warehouse',
  'Semua gudang': 'All warehouses',
  'Simulasi aktif': 'Simulation active',
  'Ganti mode operasi': 'Switch operation mode',
  'Buka navigasi': 'Open navigation',
  'Scan QR': 'Scan QR',
  'Lihat riwayat versi': 'View version history',
  'Kembali ke data utama': 'Back to main data',
  'MODE SIMULASI': 'SIMULATION MODE',
  'Mode Sederhana': 'Simple Mode',
  'Mode Lanjutan': 'Advanced Mode',
  'Mode Simple': 'Simple Mode',
  'Mode Advanced': 'Advanced Mode',
  'Ganti bahasa': 'Change language',
  'Ganti bahasa / Switch language': 'Change language / Ganti bahasa',
  'Dataset simulasi — aman untuk dicoba.': 'Simulation dataset — safe to try.',
  'Tersinkron ke cloud Neon.': 'Synced to Neon cloud.',
  'Demo lokal. Data tersimpan di perangkat ini.': 'Local demo. Data is stored on this device.',
  'Pengaturan': 'Settings',

  // Route titles / subtitles
  'Kondisi operasi hari ini': "Today's operation overview",
  'Antrean potong, terima, picking, QC, dan kirim': 'Cutting, receiving, picking, QC and shipping queue',
  'Potong → jahit → QC per piece, payroll, dan kapasitas': 'Cut → sew → QC per piece, payroll and capacity',
  'Fisik, terpesan, tersedia, karantina, dan transit': 'Physical, reserved, available, quarantine and transit',
  'Riwayat penerimaan, potong, transfer, penyesuaian, dan penjualan': 'History of receiving, cutting, transfers, adjustments and sales',
  'PO internal antar gudang — tanpa pemasok': 'Internal PO between warehouses — without supplier',
  'PO pemasok, penerimaan, dan utang': 'Supplier POs, receiving and payables',
  'Surat jalan, driver, kurir, dan konfirmasi penerimaan': 'Delivery notes, drivers, couriers and receipt confirmation',
  'Faktur, pembayaran, dan retur': 'Invoices, payments and returns',
  'Piutang, status bayar, dan riwayat penerimaan': 'Receivables, payment status and receipt history',
  'Pesanan sebelum menjadi faktur — stok belum keluar': 'Orders before invoicing — stock not yet issued',
  'Reservasi material sampai serah terima': 'Material reservation until handover',
  'CRM, buku sample, deposit, dan riwayat': 'CRM, sample books, deposits and history',
  'Stok buku sample pabrik per koleksi, distribusi, konversi, dan deposit': 'Factory sample book stock per collection, distribution, conversion and deposits',
  'Daftar produk dan harga untuk pelanggan — cetak/PDF': 'Product and price list for customers — print/PDF',
  'Hitung buta, review, dan penyesuaian': 'Blind count, review and adjustment',
  'Saldo saat ini dan riwayat — bukan buku besar': 'Current balances and history — not a ledger',
  'Produk induk, varian, spare part, stok sample, dan katalog': 'Parent products, variants, spare parts, sample stock and catalog',
  'Produk induk, varian, buku sample, dan katalog': 'Parent products, variants, sample books and catalog',
  'Produk induk, varian, dan buku sample per koleksi': 'Parent products, variants and sample books per collection',
  'Identitas produk induk, varian/warna, dan buku sample per koleksi. Stok fisik roll ada di Stok & Roll.': 'Parent product identity, colour variants and sample books per collection. Physical roll stock lives in Stock & Rolls.',
  'Satu tampilan hierarki: produk induk di atas, varian warna di bawahnya. Tidak mencatat ID roll, jumlah roll, atau sisa meter — stok fisik ada di Stok & Roll.': 'One hierarchy view: parent product above, colour variants below. No roll IDs, roll count or remaining metres here — physical stock lives in Stock & Rolls.',
  'Satu koleksi memiliki satu produk induk; varian warna dikelola langsung di bawah produknya. Kode varian lama tidak diubah saat migrasi.': 'Each collection has one parent product; colour variants are managed directly under it. Existing variant codes are unchanged by migration.',
  'Harga beli master mengikuti harga pemasok terbaru. Swatch tidak pernah diturunkan dari kode warna; bila belum diset, operator mencocokkan kode + lot secara fisik.': 'Master buy price follows the latest supplier price. Swatch is never derived from colour code; when unset, match code + lot physically.',
  'Satuan m': 'Unit m',
  'Tambah Varian': 'Add Variant',
  'Edit Produk': 'Edit Product',
  'Produk induk, varian, spare part, stok sample, dan katalog': 'Parent products, variants, spare parts, sample stock and catalog',
  'Produsen induk, varian, spare part, stok sample, dan katalog': 'Parent products, variants, spare parts, sample stock and catalog',
  'Produk induk, varian, buku sample, dan stok': 'Parent products, variants, sample books and stock',
  'Akun, PIN, pengguna dan peran, master operasional, preferensi, audit, serta cadangan data.': 'Accounts, PIN, users and roles, operational master, preferences, audit and backups',
  'Akun, PIN, pengguna dan peran, preferensi operasional, audit, serta cadangan data.': 'Accounts, PIN, users and roles, operational preferences, audit and backups',
  'Langkah input untuk setiap proses bisnis': 'Input steps for every business process',
  'Dataset terpisah untuk uji alur': 'Separate dataset for flow testing',
  'Supplier bersama dua PT, kontak, rekening bank, dan performa': 'Shared supplier master for both PTs, contacts, bank accounts and performance',

  // Login
  'Tentang Lavishome': 'About Lavishome',
  'Sistem gudang gorden': 'Curtain warehouse system',
  'Setiap roll, tercatat.': 'Every roll, accounted for.',
  'Stok fisik, terpesan, tersedia, karantina, dan transit — dipisahkan sampai potongan terakhir.': 'Physical, reserved, available, quarantine and transit stock — separated down to the last cut.',
  'Roll, lot, dan rak yang bisa ditelusuri': 'Traceable rolls, lots and bins',
  'Transfer antar gudang tanpa pengiriman ganda': 'Inter-warehouse transfers without duplicate shipping',
  'Faktur, proyek, sample, dan deposit terhubung': 'Invoices, projects, samples and deposits connected',
  'Demo lokal · data per perangkat': 'Local demo · data per device',
  'Masuk': 'Sign in',
  'Pilih akun, masukkan PIN': 'Select an account, enter PIN',
  'Setiap peran punya akses dan PIN sendiri. Sesi berakhir dalam 8 jam.': 'Each role has its own access and PIN. Session expires in 8 hours.',
  'Pilih pengguna': 'Select user',
  'Manajer / pemilik': 'Manager / owner',
  'Operator gudang': 'Warehouse operator',
  'Sales & customer service': 'Sales & customer service',
  'Driver / transport': 'Driver / transport',
  'Persetujuan, laporan, master': 'Approvals, reports, master data',
  'Stok, transfer, opname': 'Stock, transfers, opname',
  'Faktur, pesanan, proyek, pelanggan': 'Invoices, orders, projects, customers',
  'Surat jalan dan tugas pengiriman': 'Delivery notes and delivery tasks',
  'Akses sesuai peran': 'Role-based access',
  'Tidak ada akun aktif. Hubungi manajer.': 'No active account. Contact the manager.',
  '4–6 angka': '4–6 digits',
  'Tampilkan PIN': 'Show PIN',
  'Sembunyikan PIN': 'Hide PIN',
  'PIN demo': 'Demo PIN',
  'Hanya untuk mencoba. Ganti PIN setelah masuk.': 'For trial only. Change PIN after signing in.',
  'Login ini berjalan di browser dan bukan batas keamanan produksi. Data tersimpan lokal pada perangkat ini.': 'This login runs in the browser and is not a production security boundary. Data is stored locally on this device.',
  'Tidak ada akun aktif. Hubungi manajer.': 'No active account. Contact the manager.',

  // Common actions / labels
  'Simpan': 'Save',
  'Batal': 'Cancel',
  'Tutup': 'Close',
  'Tambah': 'Add',
  'Edit': 'Edit',
  'Hapus': 'Delete',
  'Ubah': 'Change',
  'Lihat': 'View',
  'Kembali': 'Back',
  'Lanjutkan': 'Continue',
  'Reset': 'Reset',
  'Filter': 'Filter',
  'Cari': 'Search',
  'Export': 'Export',
  'Impor': 'Import',
  'Import': 'Import',
  'Unduh': 'Download',
  'Pilih': 'Select',
  'Semua': 'All',
  'Aktif': 'Active',
  'Nonaktif': 'Inactive',
  'Ya': 'Yes',
  'Tidak': 'No',
  'Status': 'Status',
  'Aksi': 'Actions',
  'Tanggal': 'Date',
  'Catatan': 'Notes',
  'Nama': 'Name',
  'Kode': 'Code',
  'Kategori': 'Category',
  'Koleksi': 'Collection',
  'Tipe Kain': 'Fabric Type',
  'Varian': 'Variant',
  'Produk Induk': 'Parent Product',
  'Harga': 'Price',
  'Tersedia': 'Available',
  'Terpesan': 'Reserved',
  'Habis': 'Out of stock',
  'Lunas': 'Paid',
  'Sebagian': 'Partial',
  'Terbuka': 'Open',
  'Draf': 'Draft',
  'Draft': 'Draft',
  'Disetujui': 'Approved',
  'Diterima sebagian': 'Partially received',
  'Diterima lengkap': 'Fully received',
  'Dibatalkan': 'Cancelled',
  'Warna': 'Colour',
  'Ukuran': 'Size',
  'Lebar': 'Width',
  'Satuan': 'Unit',
  'Jumlah': 'Quantity',
  'Total': 'Total',
  'Subtotal': 'Subtotal',
  'Alamat': 'Address',
  'Telepon': 'Phone',
  'Email': 'Email',
  'Kota': 'City',
  'Provinsi': 'Province',
  'Kode Pos': 'Postal Code',
  'Negara': 'Country',
  'Tipe Badan Usaha': 'Business Type',
  'Molai': 'Start',
  'Mulai': 'Start',
  'Selesai': 'Done',
  'Buka': 'Open',
  'Cetak': 'Print',
  'Semua status': 'All statuses',
  'Semua koleksi': 'All collections',
  'Semua tipe': 'All types',
  'Semua kategori': 'All categories',
  'Semua asal': 'All origins',
  'Semua gudang': 'All warehouses',
  'Cari...': 'Search...',
  'Belum ada data': 'No data yet',
  'Tidak ditemukan': 'Not found',
  'Berhasil': 'Success',
  'Gagal': 'Failed',
  'Kembali ke atas': 'Back to top',

  // Master Produk & Barang
  'Produk & Varian': 'Products & Variants',
  'Daftar Produk': 'Product List',
  'Daftar Varian': 'Variant List',
  'Kelola Koleksi & Tipe': 'Manage Collections & Types',
  'Tambah Produk': 'Add Product',
  'Tambah Varian': 'Add Variant',
  'Edit Produk': 'Edit Product',
  'Tambah Produk Induk': 'Add Parent Product',
  'Edit Produk Induk': 'Edit Parent Product',
  'Produk Induk *': 'Parent Product *',
  'Koleksi *': 'Collection *',
  'Kode Produk Induk *': 'Parent Product Code *',
  'Nama Produk *': 'Product Name *',
  'Nama Produk & Brand': 'Product Name & Brand',
  'Kode Produk Induk': 'Parent Product Code',
  'Total Varian': 'Total Variants',
  'Tipe Satuan': 'Unit Types',
  'Jumlah Varian': 'Variant Count',
  'Varian': 'Variant',
  'aktif': 'active',
  'SKU warna di bawah produk': 'Colour SKUs under product',
  'Buku sample per koleksi': 'Sample books per collection',
  'Satu tampilan hierarki: produk induk di atas, varian warna di bawahnya. Tidak mencatat ID roll, jumlah roll, atau sisa meter — stok fisik ada di Stok & Roll.': 'One hierarchy view: parent product above, colour variants below. No roll IDs, roll count or remaining metres here — physical stock lives in Stock & Rolls.',
  'Satu koleksi memiliki satu produk induk; varian warna dikelola langsung di bawah produknya. Kode varian lama tidak diubah saat migrasi.': 'Each collection has one parent product; colour variants are managed directly under it. Existing variant codes are unchanged by migration.',
  'Kode Varian': 'Variant Code',
  'Nama Varian / Warna': 'Variant / Colour Name',
  'Beli / m': 'Buy / m',
  'Jual / m': 'Sell / m',
  'Harga beli': 'Buy price',
  'Harga jual': 'Sell price',
  'Harga beli / m': 'Buy price / m',
  'Harga jual / m': 'Sell price / m',
  'Harga beli / pcs': 'Buy price / pcs',
  'Harga jual / pcs': 'Sell price / pcs',
  'Kode tampilan *': 'Display Code *',
  'Kode warna': 'Colour Code',
  'Nama warna (opsional)': 'Colour Name (optional)',
  'Lebar kain (cm)': 'Fabric Width (cm)',
  'Brand': 'Brand',
  'Tipe Kain *': 'Fabric Type *',
  'Kategori': 'Category',
  'Catatan produk': 'Product Notes',
  'Foto produk (opsional)': 'Product Photo (optional)',
  'Set swatch visual': 'Set visual swatch',
  'Buat produk induk': 'Create parent product',
  'Simpan produk': 'Save product',
  'Buat varian': 'Create variant',
  'Varian baru': 'New variant',
  'Varian dibuat di bawah produk induk.': 'Variant created under parent product.',
  'Varian diperbarui; ID dan riwayat tetap.': 'Variant updated; ID and history preserved.',
  'Produk induk dibuat. Tambahkan varian warna di bawahnya.': 'Parent product created. Add colour variants under it.',
  'Produk induk diperbarui.': 'Parent product updated.',
  'Memuat Lavishome…': 'Loading Lavishome…',
  'Memuat data…': 'Loading data…',
  'Belum ada varian': 'No variants yet',
  'Klik Tambah Varian untuk menambah warna/warna turunan produk ini.': 'Click Add Variant to add colour variants for this product.',
  'Belum ada produk induk': 'No parent products yet',
  'Klik Tambah Produk untuk membuat produk induk dari koleksi.': 'Click Add Product to create a parent product from a collection.',
  'Kelola Koleksi & Tipe': 'Manage Collections & Types',
  'Daftar Produk & Varian': 'Products & Variants',
  'Buku Sample': 'Sample Books',
  'Buka Buku Sample': 'Open Sample Books',
  'Tambah Koleksi': 'Add Collection',
  'Koleksi Sample': 'Sample Collections',
  'Total Buku Sample': 'Total Sample Books',
  'Nilai Sample': 'Sample Value',
  'Perlu Restock': 'Needs Restock',
  'Harga Sample': 'Sample Price',
  'Deposit': 'Deposit',
  'Gudang / Lokasi': 'Warehouse / Location',
  'Minimum': 'Minimum',
  'Dikelola per koleksi. Buku sample dari pabrik; tidak memotong roll. Distribusi tetap di halaman Buku Sample.': 'Managed per collection. Factory sample books do not cut rolls. Distribution stays on the Sample Books page.',
  'Kelola': 'Manage',
  'Harga beli master mengikuti harga pemasok terbaru. Swatch tidak pernah diturunkan dari kode warna; bila belum diset, operator mencocokkan kode + lot secara fisik.': 'Master buy price follows the latest supplier price. Swatch is never derived from colour code; when unset, match code + lot physically.',

  // Stok & Roll
  'Stok Barang (Rekap)': 'Stock Items (Recap)',
  'Stok Sample (Buku Sample)': 'Sample Stock (Sample Books)',
  'Rekap Stok': 'Stock Recap',
  'Daftar roll': 'Roll list',
  'Setiap panjang adalah roll fisik. Rekap: Koleksi → Tipe Kain → Varian → Roll ID; saldo tersedia = fisik − reservasi.': 'Every length is a physical roll. Recap: Collection → Fabric Type → Variant → Roll ID; available = physical − reserved.',
  'Setiap panjang adalah roll fisik. Saldo tersedia = fisik − reservasi, dan transit tidak dihitung di gudang mana pun.': 'Every length is a physical roll. Available = physical − reserved, and transit is not counted in any warehouse.',
  'Tambah stok manual': 'Add stock manually',
  'Terima PO': 'Receive PO',
  'Tag A4': 'A4 Tags',
  'Info stok WA': 'WhatsApp stock info',
  'CSV': 'CSV',
  'Riwayat versi': 'Version history',
  'Sinkron stok 13 Nov': 'Sync stock 13 Nov',
  'Impor Excel': 'Import Excel',
  'Fisik': 'Physical',
  'Tersedia': 'Available',
  'Roll tersedia': 'Available rolls',
  'Koleksi berstok': 'Collections with stock',
  'Karantina / transit': 'Quarantine / transit',
  'Cari roll, barcode, lot, warna, rak…': 'Search roll, barcode, lot, colour, bin…',
  'Cari roll atau barcode': 'Search roll or barcode',
  'Urutkan': 'Sort',
  'Hanya ada stok': 'In stock only',
  'Koleksi → Tipe → Stok fisik': 'Collection → Type → Physical stock',
  'Meter tersedia terbanyak': 'Most available metres',
  'Nama A–Z': 'Name A–Z',
  'Nama Z–A': 'Name Z–A',
  'ID Roll': 'Roll ID',
  'Jumlah Roll': 'Roll Count',
  'Total Meter': 'Total Metres',
  'Lot': 'Lot',
  'Lokasi': 'Location',
  'Gudang / Rak': 'Warehouse / Bin',
  'Roll / Lot': 'Roll / Lot',
  'Produk & warna': 'Product & colour',
  'Tidak ada stok': 'No stock',
  'Ubah kata kunci, filter, atau gudang.': 'Change keyword, filter or warehouse.',
  'Tidak ada roll': 'No rolls',
  'Tidak tersedia': 'Unavailable',
  'Koleksi sample': 'Sample collections',
  'Total Buku Sample': 'Total Sample Books',
  'pcs di semua gudang': 'pcs across all warehouses',
  'Stok di bawah minimum': 'Stock below minimum',
  'Stok sample dikelola per koleksi di Master Data → Produk & Varian → Stok Sample. Distribusi dan konversi tetap di halaman Buku Sample.': 'Sample stock is managed per collection in Master Data → Products & Variants → Sample Books. Distribution and conversion stay on the Sample Books page.',
  'Stok sample dikelola per koleksi di Master Data → Produk & Varian → Buku Sample. Distribusi dan konversi tetap di halaman Buku Sample.': 'Sample stock is managed per collection in Master Data → Products & Variants → Sample Books. Distribution and conversion stay on the Sample Books page.',
  'Stok Sample (Buku Sample)': 'Sample Stock (Sample Books)',
  'Stok buku sample dari pabrik — tidak memotong roll.': 'Factory sample book stock — does not cut rolls.',
  'Gudang / Lokasi': 'Warehouse / Location',
  'Menampilkan': 'Showing',
  'dari': 'of',
  'data': 'records',
  'roll. Swatch hanya referensi visual; cocokkan kode warna dan lot saat memotong.': 'rolls. Swatch is a visual reference only; match colour code and lot when cutting.',
  'Spare part': 'Spare parts',
  'Satuan pcs — induk/child per kategori · klik gambar untuk memperbesar': 'Unit pcs — parent/child per category · click image to enlarge',

  // Settings
  'Akun saya': 'My Account',
  'Pengguna & peran': 'Users & Roles',
  'Operasional': 'Operations',
  'Preferensi': 'Preferences',
  'Audit': 'Audit',
  'Data': 'Data',
  'Driver & armada': 'Drivers & Fleet',
  'Driver internal': 'Internal Drivers',
  'Transport & kurir': 'Transport & Couriers',
  'Armada internal': 'Internal Fleet',
  'Gudang & lokasi': 'Warehouses & Locations',
  'Master data': 'Master data',
  'Tambah pengguna': 'Add user',
  'Reset PIN': 'Reset PIN',
  'Nama pengguna': 'User name',
  'Peran': 'Role',
  'Status PIN': 'PIN Status',
  'PIN saat ini': 'Current PIN',
  'PIN baru': 'New PIN',
  'Ulangi PIN baru': 'Repeat new PIN',
  'Ganti PIN': 'Change PIN',
  'Keluar': 'Log out',
  'Akun & keamanan': 'Account & security',
  'Sesi berakhir': 'Session expires',
  'Master Supplier': 'Master Supplier',
  'Master Customer': 'Master Customer',
  'Total Supplier': 'Total Suppliers',
  'Total Customer': 'Total Customers',
  'Import': 'Import',
  'Tambah Supplier': 'Add Supplier',
  'Tambah Customer': 'Add Customer',
  'Pencarian': 'Search',
  'Detail gudang': 'Warehouse detail',
  'Buka detail': 'Open detail',
  'Hubungi kami': 'Contact us',
  'Tipe': 'Type',
  'Asal': 'Origin',
  'Kode Customer': 'Customer Code',
  'Nama Customer': 'Customer Name',
  'Kode Supplier': 'Supplier Code',
  'Nama Supplier': 'Supplier Name',
  'Kontak Person': 'Contact Person',
  'No. Telp': 'Phone',
  'Aktivitas Terakhir': 'Last Activity',
  'Aktivitas terakhir': 'Last activity',
  'Dibuat Oleh': 'Created By',
  'Diedit Pada': 'Edited At',
  'Performa': 'Performance',
  'Detil': 'Detail',
  'Lokal': 'Local',
  'Impor': 'Import',
  'Lokal (Indonesia)': 'Local (Indonesia)',
  'Semua status': 'All statuses',
  'Semua asal': 'All origins',
  'Semua kategori': 'All categories',
  'Semua tipe': 'All types',
  'Karantina': 'Quarantine',
  'Transit': 'Transit',
  'Terjual / terpakai': 'Sold / used',
  'Bisa dijual / dikirim': 'Ready to sell / ship',
  'roll di lokasi': 'rolls on site',
  'motif': 'motifs',
  'roll': 'rolls',
  'aktif': 'active',
  'Nonaktif': 'Inactive',
  'Perlu perhatian': 'Needs attention',
  'Sangat baik': 'Very good',
  'Baik': 'Good',
  'Kurang': 'Poor',
  'Belum ada transaksi': 'No transactions yet',
  'Menampilkan': 'Showing',
  'dari': 'of',
  'data': 'records',
  'Kembali ke daftar': 'Back to list',
  'Semua supplier': 'All suppliers',
  'Semua pelanggan': 'All customers',
  'Business Transactions': 'Business Transactions',
  'Report & System': 'Report & System',
  'Tambah Roll': 'Add Roll',
  'Terima Barang': 'Receive Goods',
  'Penyesuaian Stok': 'Stock Adjustment',
  'Aksi Lainnya': 'More Actions',
  'Riwayat Aktivitas': 'Activity History',
  'Buka Pergerakan Stok': 'Open Stock Movements',
  'Export CSV': 'Export CSV',
  'Import Excel': 'Import Excel',
  'Total fisik': 'Total physical',
  'Total tersedia': 'Total available',
  'Kelola persediaan fisik roll dan jumlah meter setiap varian. Rekap: Koleksi → Tipe Kain → Varian → Roll ID.': 'Manage physical roll stock and metres per variant. Recap: Collection → Fabric Type → Variant → Roll ID.',
  'Persediaan fisik roll, meter per varian, dan riwayat aktivitas': 'Physical roll stock, metres per variant and activity history',
  'Penyesuaian stok': 'Stock adjustment',
  'Riwayat Aktivitas': 'Activity History',
  '60 mutasi stok terbaru di semua gudang — penerimaan, potong, transfer, penyesuaian, penjualan, retur.': 'Latest 60 stock movements across all warehouses — receiving, cutting, transfers, adjustments, sales, returns.',
  'Belum ada mutasi stok.': 'No stock movements yet.',
  'Tambah Roll': 'Add Roll',
  'Terima Barang': 'Receive Goods',
  'Penyesuaian Stok': 'Stock Adjustment',

  // Placeholders / common hints
  'Cari kode, nama, alamat, atau kontak...': 'Search code, name, address or contact...',
  'Cari kode, nama, alamat, atau kontak…': 'Search code, name, address or contact…',
  'Cari kode, nama, alamat, atau kontak': 'Search code, name, address or contact',
  'Cari supplier': 'Search supplier',
  'Cari pelanggan': 'Search customer',
  'Nama PIC': 'PIC Name',
  'Contoh: Budi': 'Example: Budi',
  'Pilih file Excel terlebih dahulu.': 'Select an Excel file first.',
  'Pilih file Excel lalu klik “Baca Excel”.': 'Select an Excel file then click “Read Excel”.',
  'Baca Excel': 'Read Excel',
  'Baca file': 'Read file',
  'Unduh template CSV': 'Download CSV template',

  // Status / badges / misc
  'qty': 'qty',
  'pcs': 'pcs',
  'roll': 'roll',
  'm': 'm',
  'cm': 'cm',
  'Hari ini': 'Today',
  'Kemarin': 'Yesterday',
  'Tidak ada': 'None',
  'Belum ada': 'None yet',
  'Tanpa brand': 'No brand',
  'Tanpa kategori': 'No category',
  'Tidak ada perubahan': 'No changes',
  'Anda': 'You',
  'Sistem': 'System',
  'Total Roll': 'Total Rolls',
  'Total Meter': 'Total Metres',
  'Total Varian': 'Total Variants',
  'Total Produk': 'Total Products',
  'Total Stok': 'Total Stock',
  'Harga pokok': 'Cost price',
  'Harga jual': 'Selling price',
  'Harga beli': 'Buying price',
  'Stok tersedia': 'Available stock',
  'Stok fisik': 'Physical stock',
  'Stok sample': 'Sample stock',
  'Kelola Koleksi & Tipe': 'Manage Collections & Types',
  // Transaction lists, toolbars and shared labels
  'Daftar penjualan': 'Sales list',
  'Daftar pembelian': 'Purchase list',
  'Buat PO': 'Create PO',
  'Cari faktur, pelanggan, tanggal…': 'Search invoice, customer, date…',
  'Cari PO, pemasok, status…': 'Search PO, supplier, status…',
  'Cari faktur penjualan': 'Search sales invoices',
  'Cari purchase order': 'Search purchase orders',
  'Cari faktur atau pelanggan': 'Search invoice or customer',
  'Cari tagihan atau supplier': 'Search bill or supplier',
  'Cari data': 'Search records',
  'Semua status': 'All statuses',
  'Semua koleksi': 'All collections',
  'Import varian': 'Import variants',
  'Tambah produk': 'Add product',
  'Tambah varian': 'Add variant',
  'Tambah koleksi': 'Add collection',
  'Kelola koleksi': 'Manage collections',
  'Tipe & satuan': 'Types & units',
  'Tutup': 'Close',
  'Detail': 'Details',
  'Hapus': 'Delete',
  'Simpan': 'Save',
  'Batal': 'Cancel',
  'Cari': 'Search',
  'Filter': 'Filter',
  'Ekspor': 'Export',
  'Import': 'Import',
  'Total': 'Total',
  'Sisa': 'Remaining',
  'Status': 'Status',
  'Tanggal': 'Date',
  'Aksi': 'Action',
  'Belum ada faktur': 'No invoices yet',
  'Belum ada PO': 'No POs yet',
  'Tidak ada tagihan': 'No bills',
  'Riwayat revisi': 'Revision history',
  'Sinkron sekarang': 'Sync now',
  'Tarik data cloud': 'Pull cloud data',
  'Backup terakhir': 'Last backup',
  'Pulihkan': 'Restore',
  'Pilih tindakan': 'Choose action',
  'Konflik sinkron cloud': 'Cloud sync conflict',
  'Konflik sinkron cloud.': 'Cloud sync conflict.',
  'Penyimpanan lokal gagal.': 'Local storage failed.',
  'Pengingat backup': 'Backup reminder',
  'Mode lokal.': 'Local mode.',
  'Data cloud ditarik': 'Cloud data pulled',
  'Data lokal dikirim': 'Local data pushed',
  'Sesi berakhir': 'Session expired',
  'Judul': 'Title',
  'Belum ada data': 'No data yet',
  'Tidak ada data': 'No data',
  'Semua gudang': 'All warehouses',
  'Gudang aktif': 'Active warehouse',
  'Mode Sederhana': 'Simple mode',
  'Mode Lanjutan': 'Advanced mode',
  'Kelola': 'Manage',
  'Tambah pengguna': 'Add user',
  'Reset PIN': 'Reset PIN',
  'Riwayat': 'History',
  'Tanggal jatuh tempo': 'Due date',
  'Jatuh tempo': 'Due date',
  'Lunas': 'Paid',
  'Belum dibayar': 'Unpaid',
  'Dibayar sebagian': 'Partially paid',
  'Menunggu persetujuan': 'Awaiting approval',
  'Sudah diterima': 'Received',
  'Sisa piutang': 'Outstanding receivable',
  'Total piutang': 'Total receivable',
  'Sisa utang': 'Outstanding payable',
  'Total tagihan': 'Total bills',
  'Sudah dibayar': 'Paid',
  'Buku Sample': 'Sample Book',
  'Total Varian': 'Total Variants',
  'Buku Sampel': 'Sample Books',
  'Produk Induk': 'Parent Products',
};

const SAFE_SELECTOR = [
  'button', 'label', 'th', 'h1', 'h2', 'h3', 'h4', 'legend', 'option',
  '.tab', '.nav-link', '.nav-parent', '.eyebrow', '.brand-word', '.badge',
  '.page-head', '.cust-crumb', '.field-label', '.hint', '.notice', '.empty',
  '.stat', '.cust-kpi', 'p.sub', '.card-head', '.topbar-title', '.crumbs',
  '.prod-hier-toolbar', '.stock-hier-toolbar', '.item-title',
].join(',');

const PATTERNS = [
  [/^(\d[\d.,]*)\s+Varian$/i, '$1 Variants'],
  [/^(\d[\d.,]*)\s+aktif$/i, '$1 active'],
  [/^(\d[\d.,]*)\s+Roll$/i, '$1 Rolls'],
  [/^(\d[\d.,]*)\s+motif$/i, '$1 motifs'],
  [/^(\d+)\s+hari$/i, '$1 days'],
  [/^Menampilkan\s+(\d+)\s*[–-]\s*(\d+)\s+dari\s+([\d.,]+)\s+data$/i, 'Showing $1–$2 of $3 records'],
  [/^(\d+)\s+Koleksi$/i, '$1 Collections'],
  [/^(\d+)\s+SKU$/i, '$1 SKU'],
  [/^(\d+)\s+roll$/i, '$1 rolls'],
];

// Pre-sort keys longest-first for phrase fallback on safe UI elements.
const PHRASE_KEYS = Object.keys(EN).filter((k) => k.length >= 3 && k !== EN[k]).sort((a, b) => b.length - a.length);
const escapeRegExp = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const PHRASE_RULES = PHRASE_KEYS.map((key) => {
  const before = /^[\w]/.test(key) ? '(?<![\\p{L}\\p{N}])' : '';
  const after = /[\w]$/.test(key) ? '(?![\\p{L}\\p{N}])' : '';
  return [new RegExp(`${before}${escapeRegExp(key)}${after}`, 'gu'), EN[key]];
});

let activeLang = 'id';
let observer = null;

export function isEnglish() {
  return activeLang === 'en';
}

export function setLanguage(lang) {
  activeLang = lang === 'en' ? 'en' : 'id';
  if (typeof document !== 'undefined' && document.documentElement) {
    document.documentElement.lang = activeLang;
  }
  return activeLang;
}

export function translateText(raw, { safe = false } = {}) {
  if (activeLang !== 'en') return raw;
  const text = String(raw ?? '');
  const trimmed = text.trim();
  if (!trimmed) return text;
  const lead = text.slice(0, text.indexOf(trimmed));
  const tail = text.slice(text.indexOf(trimmed) + trimmed.length);
  let out = trimmed;
  if (Object.hasOwn(EN, trimmed)) {
    out = EN[trimmed];
  } else {
    for (const [pattern, replacement] of PATTERNS) {
      if (pattern.test(trimmed)) {
        out = trimmed.replace(pattern, replacement);
        break;
      }
    }
    if (out === trimmed && safe) {
      for (const [rule, replacement] of PHRASE_RULES) {
        if (rule.test(out)) {
          rule.lastIndex = 0;
          out = out.replace(rule, replacement);
        }
      }
    }
  }
  return out === trimmed ? text : `${lead}${out}${tail}`;
}

function safeParent(node) {
  const parent = node.parentElement;
  if (!parent) return false;
  return Boolean(parent.closest(SAFE_SELECTOR));
}

function translateAttributes(el) {
  for (const attr of ['placeholder', 'title', 'aria-label']) {
    const value = el.getAttribute?.(attr);
    if (!value) continue;
    const next = translateText(value, { safe: true });
    if (next !== value) el.setAttribute(attr, next);
  }
}

function walk(node) {
  if (!node) return;
  if (node.nodeType === 3) {
    const parentTag = node.parentElement?.tagName;
    if (['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEXTAREA', 'CODE', 'PRE'].includes(parentTag)) return;
    const next = translateText(node.nodeValue, { safe: safeParent(node) });
    if (next !== node.nodeValue) node.nodeValue = next;
    return;
  }
  if (node.nodeType !== 1 && node.nodeType !== 11 && node.nodeType !== 9) return;
  if (node.nodeType === 1) {
    const tag = node.tagName;
    if (['SCRIPT', 'STYLE', 'NOSCRIPT'].includes(tag)) return;
    translateAttributes(node);
    if (tag === 'TEXTAREA' || tag === 'INPUT') return;
  }
  const children = node.childNodes;
  for (let index = 0; index < children.length; index += 1) walk(children[index]);
}

export function applyLanguage(root = document.body) {
  if (activeLang !== 'en' || !root) return;
  walk(root);
}

export function observeLanguage(getLang) {
  if (observer || typeof MutationObserver === 'undefined' || typeof document === 'undefined') return;
  observer = new MutationObserver((mutations) => {
    if (getLang() !== 'en') return;
    for (const mutation of mutations) {
      if (mutation.type === 'childList') {
        mutation.addedNodes.forEach((node) => {
          if (node.nodeType === 1 || node.nodeType === 3) walk(node);
        });
      } else if (mutation.type === 'characterData') {
        const parentTag = mutation.target.parentElement?.tagName;
        if (!['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEXTAREA', 'CODE', 'PRE'].includes(parentTag)) {
          const next = translateText(mutation.target.nodeValue, { safe: safeParent(mutation.target) });
          if (next !== mutation.target.nodeValue) mutation.target.nodeValue = next;
        }
      }
    }
  });
  observer.observe(document.body, { childList: true, subtree: true, characterData: true });
}
