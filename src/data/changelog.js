/**
 * In-app changelog. Keep the newest release first; the UI renders this list
 * from Settings → Data and the sidebar version button.
 */

export const CHANGELOG = [
  {
    version: '2.51.0',
    date: '2026-12-17',
    name: 'Stok & Roll Fokus Roll Kain',
    items: [
      'Section Spare part (termasuk Rel & Aksesori dan Motor & Otomasi) dihapus dari halaman Stok & Roll.',
      'Catatan stok spare part pcs di bawah ringkasan stok juga dihapus; halaman fokus pada roll kain dan buku sample.',
      'Data spare part tetap tersimpan untuk riwayat/backup dan halaman lain.',
    ],
  },
  {
    version: '2.50.0',
    date: '2026-12-17',
    name: 'Stok Ringkas, Aksi Terfokus & Sidebar Konsisten',
    items: [
      'Hierarki Produk & Varian serta Stok & Roll tertutup semua secara default; buka koleksi → tipe kain → varian untuk melihat detail.',
      'Tombol atas Stok & Roll diringkas menjadi Tambah Roll, Terima Barang, Penyesuaian Stok, dan Aksi Lainnya (dropdown): Tag A4, Info stok WA, Export CSV, Import Excel, Sinkron stok 13 Nov, Riwayat versi, Buka Pergerakan Stok.',
      'Tab Stok & Roll: Stok Barang (Rekap), Stok Sample (Buku Sample), Riwayat Aktivitas (60 mutasi terbaru + link ke Pergerakan Stok).',
      'Ringkasan stok diringkas menjadi 4 kartu; terpesan/karantina/transit/spare part jadi catatan satu baris; bagian Top koleksi/motif dihapus dari halaman Stok agar tidak panjang.',
      'Sidebar konsisten: Master Data, Operasional Gudang, Business Transactions, dan Report & System memakai folder lipat yang sama; folder aktif terbuka otomatis.',
    ],
  },
  {
    version: '2.49.0',
    date: '2026-12-17',
    name: 'Hierarki Produk & Varian dan Bahasa ID/EN',
    items: [
      'Daftar Produk dan Daftar Varian digabung menjadi satu tampilan hierarki Produk & Varian: produk induk di atas, varian warna dapat dibuka di bawahnya, dengan tombol Tambah Varian dan Edit Produk.',
      'Tab Produk & Barang kini: Produk & Varian dan Buku Sample. Tautan lama ke tab varian/spare part/katalog diarahkan ke Produk & Varian.',
      'Tambah tombol bahasa ID | EN di topbar. Pilihan bahasa tersimpan di preferensi UI; default tetap Bahasa Indonesia.',
      'Terjemahan Inggris mencakup navigasi, shell, login, aksi umum, Produk & Barang, Stok & Roll, Buku Sample, tabel Customer/Supplier, tab Pengaturan, serta modal/toast melalui translator DOM.',
    ],
  },
  {
    version: '2.48.0',
    date: '2026-12-17',
    name: 'Produk & Barang: Produk Induk, Varian & Buku Sample',
    items: [
      'Tab Produk & Barang kini: Daftar Produk, Daftar Varian, dan Buku Sample.',
      'Tab Spare Part dan Katalog disembunyikan dari Produk & Barang untuk sementara.',
      'Tab Stok Sample diganti namanya menjadi Buku Sample; pengelolaan tetap per koleksi.',
      'Tautan lama ke tab Spare Part/Katalog diarahkan ke Daftar Produk.',
    ],
  },
  {
    version: '2.47.0',
    date: '2026-12-17',
    name: 'Produk Induk, Varian & Rekap Stok per Roll',
    items: [
      'Produk & Barang kini mengelola identitas produk induk (satu per koleksi) dan varian/warna; SKU lama dimigrasikan menjadi varian dengan kode lama tetap.',
      'Tab Produk & Barang dirapikan: Daftar Produk, Daftar Varian, Spare Part, Stok Sample (buku sample per koleksi), dan Katalog. Koleksi & Tipe dikelola lewat tombol Kelola Koleksi & Tipe.',
      'Katalog digabung sebagai tab di Produk & Barang; menu Katalog di sidebar dihapus dan tautan lama dialihkan. Sales tetap dapat membuka katalog read-only lewat tautan lama.',
      'Spare Part menampilkan parent-child, stok pcs total, tersedia, dan rincian per gudang di Master; detail lengkap tetap di Stok & Roll.',
      'Stok & Roll memiliki tab Stok Barang (Rekap) dan Stok Sample (Buku Sample). Rekap menampilkan hierarki Koleksi → Tipe Kain → Varian → Roll ID; satu baris roll = satu roll fisik.',
      'Urutan default Rekap: Koleksi A–Z → Tipe Kain A–Z → Varian berdasarkan total fisik termasuk terpesan (terbesar ke terkecil) → Roll ID A–Z. Ada filter Tipe Kain.',
      'Driver & armada serta Gudang dipindah dari Produk & Barang ke Pengaturan → tab Operasional.',
      'Migrasi data lama/cloud membuat produk induk per koleksi dan menautkan varian; skema naik ke 24.',
    ],
  },
  {
    version: '2.46.0',
    date: '2026-12-17',
    name: 'Master Supplier & Performa Pemasok',
    items: [
      'Halaman Master Supplier baru di #/pemasok (khusus manajer): KPI Total/Aktif/Nonaktif, pencarian, filter Status/Asal/Kategori, tabel padat, pagination 10 baris, panel Tambah/Edit dari kanan, serta halaman detail supplier.',
      'Data supplier kini mencakup NPWP, NIB, status PKP, buyer PIC, kota/provinsi/kode pos, tipe badan usaha, kategori, multi-kontak (utama + sales/finance/logistik), dan multi-rekening bank (utama + tambahan, IDR/CNY/USD).',
      'Status Aktif/Nonaktif tersimpan di data; supplier Nonaktif tetap menyimpan riwayat PO, tagihan, harga, dan performa tetapi diblokir dari PO baru dan tidak muncul di pilihan supplier PO, harga master, serta buku sample.',
      'Skor performa pemasok (0–100) dihitung dari penerimaan tepat waktu dan retur pemasok, ditampilkan di daftar dan ringkasan detail.',
      'Import Excel/CSV dengan pratinjau dan lewati duplikat, unduh template CSV, serta Export CSV daftar supplier yang sedang difilter.',
      'Menu Master Data › Supplier kini mengarah ke #/pemasok; tab Pemasok di Pembelian dihapus dan tautan lama dialihkan otomatis. Migrasi data lama/cloud mengisi field baru tanpa kehilangan kontak lama.',
    ],
  },
  {
    version: '2.45.0',
    date: '2026-12-17',
    name: 'Master Customer & Status Pelanggan',
    items: [
      'Halaman Master Customer baru: KPI Total/Aktif/Nonaktif, pencarian, filter status/tipe, tabel padat, pagination 10 baris, Export CSV, dan panel Tambah/Edit dari kanan.',
      'Status customer Aktif/Nonaktif tersimpan di data (default Aktif); customer Nonaktif tetap menyimpan riwayat tetapi diblokir dari transaksi baru.',
      'Kolom Aktivitas Terakhir menampilkan aktivitas CRM atau follow-up terbaru; timeline lengkap tetap di halaman detail.',
      'Kolom Tipe, Kode Customer, Dibuat Oleh, dan Diedit Pada diisi dari data yang ada tanpa field foto/logo baru.',
      'Migrasi data lama mengisi status Aktif dan nama pembuat dari audit.',
    ],
  },
  {
    version: '2.44.1',
    date: '2026-12-17',
    name: 'Urutan Menu Business Transactions',
    items: [
      'Urutan BUSINESS TRANSACTIONS: Penjualan, Pembelian, Pembayaran, Pengiriman, Proyek, Buku Sample.',
      'Pesanan tetap tersedia di akhir grup saat modul Pesanan diaktifkan.',
    ],
  },
  {
    version: '2.44.0',
    date: '2026-12-17',
    name: 'Menu Baru & Pergerakan Stok',
    items: [
      'Sidebar memakai grup Dashboard, DATA MANAGEMENT, OPERATIONS, BUSINESS TRANSACTIONS, REPORT & SYSTEM.',
      'Submenu Master Data dan Operasional Gudang bisa dilipat; grup aktif terbuka otomatis.',
      'Customer, Supplier, dan Produk & Barang membuka halaman/tab yang sudah ada.',
      'Halaman baru Pergerakan Stok dengan filter tanggal, gudang, jenis mutasi, pencarian, dan ekspor CSV.',
      'Fitur lama tetap tersedia di grup terdekat dan bottom nav mobile tidak berubah.',
    ],
  },
  {
    version: '2.43.1',
    date: '2026-11-21',
    name: 'Audit Pembayaran & Opname',
    items: [
      'Edit pembayaran menjadi Pelunasan otomatis mengambil seluruh sisa tagihan.',
      'Audit QR mobile, opname, dan pembayaran tidak menemukan bug blocker lain.',
    ],
  },
  {
    version: '2.43.0',
    date: '2026-11-21',
    name: 'QR Kamera, Konfirmasi Opname & Meter Default',
    items: [
      'QR di tengah bottom nav langsung membuka kamera tanpa keyboard.',
      'Setelah scan tampil halaman konfirmasi roll, lot, lokasi, dan meter default.',
      'Meter fisik selalu bisa diedit; kosongkan untuk menandai Ada tanpa meter.',
      'Pilih Tidak ada untuk roll yang hilang.',
    ],
  },
  {
    version: '2.42.0',
    date: '2026-11-21',
    name: 'QR Mobile di Bottom Nav & Opname Cepat',
    items: [
      'Tombol QR ada di bottom navbar khusus mobile.',
      'Saat opname aktif, scan langsung menandai Ada / Ada dengan meter / Tidak ada dan menyimpan ke sesi.',
      'Tanpa opname, scan menampilkan stok, lot, lokasi, dan sisa meter.',
      'Tombol Scan QR di halaman opname disembunyikan di desktop.',
    ],
  },
  {
    version: '2.41.0',
    date: '2026-11-21',
    name: 'QR Mobile, Review Berdampingan & Investigasi',
    items: [
      'QR mobile memakai jsQR saat BarcodeDetector tidak tersedia (Safari/iPhone).',
      'Review menampilkan Sebelum (sistem) | Hitungan fisik | Selisih berdampingan.',
      'Penghitung tidak bisa menyetujui opname sendiri; butuh supervisor lain.',
      'Hitung ulang menyimpan putaran sebelumnya; investigasi lalu penyesuaian akhir.',
      'Opname tidak membuat RL/lot baru; roll dan lot yang sama diperbarui.',
    ],
  },
  {
    version: '2.40.0',
    date: '2026-11-21',
    name: 'Opname QR, Ada/Tidak Ada & Hasil',
    items: [
      'Stock opname memisahkan roll yang sudah dicek dan belum dicek.',
      'Setiap roll bisa ditandai Ada atau Tidak ada tanpa mengisi meter.',
      'Scan QR menandai roll ada dan langsung fokus ke kolom meter (opsional).',
      'Nama penghitung tersimpan per roll; hasil opname menampilkan peserta, durasi, dan meter hilang.',
      'Penjualan internal memakai nama "Perusahaan Internal".',
    ],
  },
  {
    version: '2.39.1',
    date: '2026-11-21',
    name: 'Label PT. Dalam',
    items: [
      'Tombol penjualan internal sekarang berbunyi "Jual ke PT. Dalam".',
    ],
  },
  {
    version: '2.39.0',
    date: '2026-11-21',
    name: 'Opname per Koleksi, Motif & Scan QR',
    items: [
      'Stock opname diurutkan koleksi → motif/warna → roll A–Z.',
      'Filter koleksi dan motif, status langsung: belum dicek, tidak ada, atau ada X meter.',
      'Tombol Scan QR membuka kamera belakang; bisa juga ketik roll atau upload foto QR.',
      'Kartu Metode pembayaran dihapus dari daftar utama Pembayaran.',
    ],
  },
  {
    version: '2.38.0',
    date: '2026-11-20',
    name: 'Pembayaran Sebagian & Logo Bank',
    items: [
      'Input pembayaran menampilkan sisa setelah bayar secara langsung.',
      'Bank pengirim bisa dipilih dengan logo/marka bank Indonesia.',
      'Halaman Pembayaran menampilkan statistik bank/metode yang dipakai.',
      'Baris pembayaran menampilkan bank, metode, dan no. transfer.',
    ],
  },
  {
    version: '2.37.0',
    date: '2026-11-20',
    name: 'Tag A4 Multi-Katalog & Multi-Warna',
    items: [
      'Katalog dan motif/warna bisa dipilih lebih dari satu dengan Ctrl/Cmd + klik.',
      'Preview menghitung gabungan roll dan halaman A4 dari semua pilihan.',
      'Urutan tag tetap mengikuti pilihan sorting.',
    ],
  },
  {
    version: '2.36.0',
    date: '2026-11-20',
    name: 'Pembayaran, Piutang & Edit Penerimaan',
    items: [
      'Menu Pembayaran menampilkan siapa yang belum bayar, belum lunas, dan lunas.',
      'Statistik kecil di atas: jumlah status, total sisa, total tagihan, dan terkumpul.',
      'Filter status dan urutkan berdasarkan tanggal, sisa terbesar, atau nama.',
      'Riwayat penerimaan per tanggal bisa diedit nominal/jenis/no. transfer/bukti atau dihapus.',
    ],
  },
  {
    version: '2.35.0',
    date: '2026-11-20',
    name: 'Tag A4 per Roll, Katalog & Motif',
    items: [
      'Cetak tag A4 bisa per roll, per katalog/koleksi, per motif/warna, atau semua roll.',
      'Pilihan motif otomatis mengikuti katalog yang dipilih.',
      'Urutkan tag: katalog, motif/warna, roll, meter tersedia, atau lot.',
      'Ringkasan jumlah roll dan halaman A4 langsung diperbarui.',
    ],
  },
  {
    version: '2.34.0',
    date: '2026-11-20',
    name: 'Riwayat Pembayaran & Bukti Screenshot',
    items: [
      'Tombol Riwayat pembayaran menampilkan semua penerimaan: siapa, kapan, jenis, metode, no. transfer, nominal.',
      'Bukti pembayaran bisa upload file atau tempel screenshot dengan Ctrl+V.',
      'Klik bukti untuk melihat screenshot penuh dari invoice atau ledger.',
    ],
  },
  {
    version: '2.33.0',
    date: '2026-11-20',
    name: 'Berat Roll & Pembayaran Bertahap',
    items: [
      'Surat jalan otomatis menghitung estimasi kg per roll/lot dari lebar × GSM.',
      'Potongan lebih pendek otomatis lebih ringan; total kg, roll, dan lot masuk surat jalan.',
      'Cetak A4 3-copy dan dot-matrix menampilkan Roll/Lot dan estimasi kg per baris.',
      'Pembayaran bisa deposit, angsuran, atau pelunasan; pelunasan otomatis membayar sisa.',
      'Setiap pembayaran menyimpan no. transfer, tanggal, catatan, dan foto bukti.',
    ],
  },
  {
    version: '2.32.1',
    date: '2026-11-20',
    name: 'Harga Internal Manual & PO Bali',
    items: [
      'Harga jual luar bisa diisi manual saat PO internal; harga internal otomatis 10% lebih murah.',
      'Cocok untuk stok 13 Nov yang belum punya harga master.',
    ],
  },
  {
    version: '2.32.0',
    date: '2026-11-20',
    name: 'PO Internal Bali & Harga Internal',
    items: [
      'Bali bisa membuat PO internal dari stok Jakarta langsung dari halaman Pembelian internal.',
      'Harga internal otomatis 10% lebih murah dari harga jual luar; total hemat terlihat.',
      'Tracking PO: diminta → dikirim → diterima, dengan faktur internal dan roll yang berpindah.',
      'Contoh PO Bali ← Jakarta tersedia di data demo.',
      'Permintaan sample antar-PT menampilkan riwayat dan tanpa deposit.',
    ],
  },
  {
    version: '2.31.0',
    date: '2026-11-20',
    name: 'Dua PT, Internal Sales & Driver Master',
    items: [
      'PT Jakarta dan PT Bali terpisah; pelanggan dibatasi per PT dan bisa dibagi jika mirip.',
      'Jakarta bisa menjual internal ke Bali; stok berpindah ke gudang Bali.',
      'Bali bisa membuat pembelian internal dan meminta sample gratis/berbayar.',
      'Driver hanya master nama, telepon, kendaraan; tanpa akun login.',
      'Ekspedisi pihak ketiga tidak menampilkan driver dan menambah catatan otomatis.',
      'Akun: Henry (Admin/Owner), Henny (Sales/Owner), Fauzi (Operation), Nicolas (Owner Bali).',
    ],
  },
  {
    version: '2.30.1',
    date: '2026-11-20',
    name: 'Build Statis Vercel & Neon',
    items: [
      'npm run build sekarang membuat folder public/ untuk Vercel.',
      'API /api/cloud tetap berjalan sebagai Vercel Function.',
      'Deploy production kembali normal dengan data Neon.',
    ],
  },
  {
    version: '2.30.0',
    date: '2026-11-20',
    name: 'Neon Terhubung & Build Pipeline',
    items: [
      'Project Neon Lavishome (Singapore) terhubung ke branch production.',
      'API /api/cloud memakai node-postgres + attachDatabasePool untuk Vercel Fluid compute.',
      'Dataset 2.203 roll dan 20 pelanggan sudah masuk ke Neon.',
      'npm run build menjalankan tes, cek modul, dan render check.',
    ],
  },
  {
    version: '2.29.1',
    date: '2026-11-20',
    name: 'Sinkron Neon Region Singapura',
    items: [
      'Function /api/cloud dipasang di region Vercel sin1 (Singapura).',
      'Project Neon disarankan di AWS ap-southeast-1 (Singapore) agar latency rendah.',
      'DATABASE_URL dan LAJUR_SYNC_KEY tetap hanya di environment Vercel.',
    ],
  },
  {
    version: '2.29.0',
    date: '2026-11-20',
    name: 'Sinkron Neon & Domain Lavishome',
    items: [
      'Sinkronisasi cloud memakai Neon Postgres melalui /api/cloud di Vercel.',
      'DATABASE_URL dan LAJUR_SYNC_KEY disimpan sebagai environment variable Vercel, bukan di browser.',
      'Body dataset dikompresi gzip agar muat di batas 4,5 MB Vercel.',
      'Domain produksi pindah ke lavishome.vercel.app dengan data 13 Nov 2026 dan 20 pelanggan.',
    ],
  },
  {
    version: '2.28.1',
    date: '2026-11-20',
    name: 'Perbaikan Restore Database',
    items: [
      'Restore database tidak lagi gagal ketika riwayat harga menunjuk SKU yang sudah diarsipkan oleh sinkron stok.',
      'Dataset 13 Nov 2026 + 20 pelanggan dipulihkan ke domain lavishome.vercel.app.',
    ],
  },
  {
    version: '2.28.0',
    date: '2026-11-20',
    name: 'Faktur per Roll & Sinkron Cloud',
    items: [
      'Faktur memilih koleksi → motif/warna → roll, dan default ke roll utuh.',
      'Tombol surat jalan dan faktur pajak tersedia dari halaman Penjualan.',
      'Peta lokasi pengiriman dan PIC penerimaan di profil pelanggan.',
      'Unduh/unggah database dan sinkronisasi cloud antar perangkat (kemudian dipindah ke Neon di v2.29.0).',
      'Urutkan stok menurut nama atau meter tersedia terbanyak.',
    ],
  },
  {
    version: '2.27.0',
    date: '2026-11-20',
    name: 'WA Multi-Stok & Impor Customer',
    items: [
      'WA share bisa memilih beberapa koleksi dan beberapa motif sekaligus.',
      'Salin resi hanya menyalin nomor; salin link terpisah.',
      'Cek resi pihak ketiga lewat cekresi.com.',
      'Tag QR memuat URL scan, PIC cetak, dan tanggal cetak.',
      'Impor pelanggan dari Excel dengan deteksi duplikat.',
    ],
  },
  {
    version: '2.26.0',
    date: '2026-11-20',
    name: 'Workspace Stok & Impor Excel',
    items: [
      'Workspace Koleksi dengan drill-down koleksi → motif → lot.',
      'Statistik top koleksi dan top motif.',
      'Impor stok Excel per tanggal dengan pratinjau dan arsip roll lama.',
    ],
  },
  {
    version: '2.25.0',
    date: '2026-11-19',
    name: 'Sinkron Stok 13 Nov 2026',
    items: [
      'Sinkronisasi 2.175 roll / 144.590,62 m dari Excel 13 Nov 2026.',
      'Roll demo lama diarsipkan tanpa merusak referensi faktur.',
    ],
  },
  {
    version: '2.24.0',
    date: '2026-11-18',
    name: 'Surat Jalan Internal',
    items: [
      'Surat jalan internal dengan tanda tangan driver.',
      'Foto sample dan bukti pengiriman.',
    ],
  },
];
