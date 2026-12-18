/** Panduan langkah demi langkah untuk semua proses input di Lavishome. */

import { esc, icon } from '../dom.js';
import { pageHead } from './common.js';

const steps = [
  {
    id: 'mulai',
    title: 'Mulai: peran dan mode',
    body: `
      <ol>
        <li>Masuk dengan akun: <strong>Henry Martin</strong> (manajer, PIN 2468), <strong>Henny</strong> (operator, 1357), <strong>Belinda</strong> (sales, 8642), atau akun driver (Asep 1212, Rudi 2323, Slamet 3434).</li>
        <li>Manajer memilih <strong>Mode Sederhana</strong> atau <strong>Mode Lanjutan</strong> di topbar atau Pengaturan → Preferensi.</li>
        <li>Sederhana = operasi harian + Master Data. Lanjutan = laporan, simulasi, faktur pajak, surat jalan, impor, WIP.</li>
        <li>Gunakan menu <strong>Panduan</strong> ini kapan saja.</li>
      </ol>`,
  },
  {
    id: 'stok',
    title: 'Stok, roll, dan tambah stok manual',
    body: `
      <ol>
        <li>Buka <a href="#/stok">Stok & Roll</a>. Pilih gudang Jakarta atau Bali.</li>
        <li>Setiap roll adalah panjang fisik dengan lot dan rak sendiri. Gunakan pencarian atau filter koleksi/status.</li>
        <li><strong>Tambah stok manual</strong> untuk saldo awal/koreksi tanpa PO: pilih kain atau part, gudang, lot, panjang roll, biaya, dan alasan.</li>
        <li>Buka detail roll untuk melihat mutasi, induk/turunan, dan mencetak <strong>tag stok / QR</strong>. QR dapat discan kamera ponsel dan membuka roll beserta lokasi gudang/rak.</li>
        <li>Gunakan <strong>Info stok WA</strong> untuk membuat pesan stok tersedia dan membuka WhatsApp pelanggan.</li>
        <li>Gunakan <strong>Hierarki koleksi</strong> untuk melihat collection → tipe kain → warna → roll induk → turunan.</li>
      </ol>`,
  },
  {
    id: 'transfer',
    title: 'Permintaan gudang / transfer internal',
    body: `
      <ol>
        <li>Buka <a href="#/transfer">Permintaan Gudang</a> → Buat permintaan.</li>
        <li>Pilih gudang asal/tujuan, produk, warna, jumlah meter, tanggal butuh, alasan, dan <strong>ongkir antar gudang</strong>.</li>
        <li>Operator submit; manajer approve. Persetujuan tidak mereservasi stok.</li>
        <li>Saat dispatch, pilih roll fisik. Barang transit bukan stok gudang asal maupun tujuan.</li>
        <li>Terima sebagian atau penuh; ongkir menambah HPP roll di gudang tujuan. Cetak permintaan atau surat jalan internal.</li>
      </ol>`,
  },
  {
    id: 'pembelian',
    title: 'Pembelian lokal dan impor',
    body: `
      <ol>
        <li>Buka <a href="#/pembelian">Pembelian</a> lalu klik tombol <strong>Buat PO</strong> di kanan atas halaman.</li>
        <li>Pilih pemasok. Harga baris diisi dari harga pemasok terbaru; Anda tetap bisa mengubahnya.</li>
        <li>Untuk CNY, <strong>kurs wajib diisi pengguna</strong>. Tidak ada default; angka terbaru hanya referensi.</li>
        <li>Simpan PO → Setujui. Buka tab <strong>Penerimaan Barang</strong> untuk mencatat barang datang; lot dan panjang setiap roll dicatat per baris dan kelebihan terima ditolak.</li>
        <li>Tab <strong>Retur Pembelian</strong>: pilih dokumen penerimaan, isi qty roll sebagian/penuh atau pcs spare part, lalu posting. Kredit otomatis mengurangi tagihan pemasok.</li>
        <li>Data PO internal dan impor tidak lagi tampil di menu utama; arsipnya tersedia di Pengaturan → Data.</li>
      </ol>`,
  },
  {
    id: 'penjualan',
    title: 'Faktur penjualan dan diskon',
    body: `
      <ol>
        <li>Buka <a href="#/penjualan">Penjualan</a> lalu klik tombol <strong>Buat faktur</strong> di kanan atas halaman.</li>
        <li>Pilih pelanggan, lalu kain (roll tertentu) atau spare part. Harga otomatis terisi dari master.</li>
        <li>Pilih diskon <strong>nominal Rp</strong> atau <strong>persentase %</strong>; total dihitung langsung.</li>
        <li>Terbitkan faktur: stok keluar satu kali. Simpan draf jika belum ingin mengeluarkan stok.</li>
        <li>Tab <strong>Pengambilan Barang</strong> memonitor roll, lot, dan lokasi yang harus diambil per faktur terbit serta status Belum/Sudah diambil.</li>
        <li>Tab <strong>Retur Penjualan</strong> mencatat retur sebagian/penuh; kredit mengurangi piutang faktur dan stok kembali sesuai kondisi.</li>
        <li>Catat pembayaran, deposit, dan cetak faktur/PDF dari daftar atau detail faktur.</li>
        <li>Menu <a href="#/pembayaran">Pembayaran</a> punya tab Piutang Usaha, Hutang Usaha, Pembayaran Masuk, dan Pembayaran Keluar.</li>
      </ol>`,
  },
  {
    id: 'pajak-pengiriman',
    title: 'Faktur pajak dan surat jalan',
    body: `
      <ol>
        <li>Setelah faktur terbit, buka detail faktur.</li>
        <li><strong>Faktur pajak</strong>: DPP/PPN 11% dihitung otomatis; isi nomor dan NPWP pelanggan (opsional) lalu terbitkan. Dapat dicetak/PDF.</li>
        <li><strong>Surat jalan wajib</strong> untuk setiap faktur terbit. Pengiriman menampilkan faktur yang belum memiliki surat jalan.</li>
        <li><strong>Surat jalan</strong>: pilih PIC, kurir internal/pihak ketiga, driver dan kendaraan internal yang ditugaskan, alamat dengan autocomplete dan peta.</li>
        <li>Alur: Buat → Kirim → Tiba → Konfirmasi terima oleh PIC pelanggan. Stok tidak berubah lagi.</li>
        <li>Menu <a href="#/pengiriman">Pengiriman</a> punya tab Daftar Pengiriman dan Riwayat Pengiriman; tombol Buat Pengiriman ada di kanan atas.</li>
        <li>Driver melihat tugasnya di menu <a href="#/pengiriman">Pengiriman</a>.</li>
      </ol>`,
  },
  {
    id: 'sample',
    title: 'Buku sample dan katalog',
    body: `
      <ol>
        <li>Semua buku sample dikelola di satu tempat: <a href="#/buku-sample">Operasional Gudang → Buku Sample</a>. Buku sample adalah stok koleksi dari pabrik, bukan potongan roll jual.</li>
        <li><strong>Tambah Stok</strong> mencatat procurement buku sample pabrik per koleksi dan gudang/PT; tombol <strong>+ Stok</strong> pada baris mengisi koleksi dan lokasi lebih cepat.</li>
        <li><strong>Beri</strong> memberi satu buku sample koleksi ke pelanggan (gratis/berbayar/deposit). <strong>Buat Buku Sample</strong> merakit kit berisi beberapa koleksi pilihan dari stok PT Anda, lalu <strong>Tandai diberikan</strong> saat diserahkan.</li>
        <li>Tab <strong>Stok &amp; Katalog</strong> menampilkan varian, harga sample, deposit, stok vs minimum, lokasi/PT, dan status restock. Klik <strong>Detail</strong> untuk melihat varian/SKU, procurement, dan distribusi koleksi.</li>
        <li>Tab <strong>Buku Pelanggan</strong> memuat kit siap/diberikan, riwayat distribusi, konversi ke faktur, dan ringkasan pelanggan. Tab <strong>Permintaan Antar-PT</strong> dan <strong>Deposit</strong> menangani transfer sample dan refund.</li>
        <li>Stok buku sample berkurang satu per pemberian/kit; roll jual tidak pernah dipotong untuk sample. Katalog sementara disembunyikan dari menu; data warna, lebar, dan harga jual tetap bersumber dari Produk &amp; Varian dan Stok &amp; Roll.</li>
      </ol>`,
  },
  {
    id: 'tugas',
    title: 'Tugas operasi, tiket cetak, dan penugasan',
    body: `
      <ol>
        <li>Buka <a href="#/tugas">Tugas Operasi</a> → Buat tugas. Pilih jenis, gudang, prioritas, jatuh tempo, roll bila perlu.</li>
        <li>Bila penugasan online aktif, pilih petugas. Bila nonaktif, cetak tiket dan tulis petugas di tiket.</li>
        <li><strong>Cetak tiket</strong> atau <strong>Cetak antrean</strong>; setiap cetak menambah printCount.</li>
        <li>Pekerja membuka tugas dan menekan <strong>Mulai</strong> lalu <strong>Selesai</strong> dengan catatan/bukti.</li>
        <li>Tugas tidak pernah mengubah stok.</li>
      </ol>`,
  },
  {
    id: 'produksi',
    title: 'Produksi WIP (opsional)',
    body: `
      <ol>
        <li>Aktifkan Produksi WIP di Pengaturan (mode Lanjutan), lalu buka <a href="#/produksi">Produksi WIP</a>.</li>
        <li>Buat order dari roll, total meter, dan panjang per piece. Roll dicadangkan.</li>
        <li>Cutting mengonsumsi kain dan membuat piece WIP; lalu Jahit → QC.</li>
        <li>QC gagal dapat dijahit ulang; payroll borongan per piece dan kapasitas dihitung dari piece.</li>
      </ol>`,
  },
  {
    id: 'opname',
    title: 'Stock opname',
    body: `
      <ol>
        <li>Buka <a href="#/opname">Stock Opname</a> → Mulai sesi per gudang.</li>
        <li>Hitung fisik tanpa melihat saldo sistem; simpan hitungan.</li>
        <li>Submit → manajer review dan posting. Selisih membuat mutasi penyesuaian.</li>
        <li>Gudang dibekukan selama counting/review.</li>
      </ol>`,
  },
  {
    id: 'master',
    title: 'Master data, driver, transport, dan pengguna',
    body: `
      <ol>
        <li>Buka <a href="#/master">Master Data</a>. Tersedia di mode Sederhana untuk manajer.</li>
        <li>Koleksi: tipe kain sebelum warna, default roll 60 m × 300 cm; warna dan lebar ada di produk.</li>
        <li>Produk kain: kode, warna, swatch hex, lebar, harga beli, gambar, supplier dan harga pemasok.</li>
        <li><strong>Harga jual</strong>: gunakan tombol Harga jual untuk melihat riwayat dan mengubah harga. Harga yang tidak berubah ≥90 hari meminta konfirmasi.</li>
        <li>Spare part: SKU, brand, induk/child, harga beli/jual, gambar.</li>
        <li><strong>Driver & transport</strong>: driver punya akun pengguna, telepon, kendaraan (motor/mobil/truk), plat, dan transport internal/pihak ketiga (Lalamove, GoSend, Bali Kargo).</li>
        <li>Pengguna & peran: tambah staf, ubah peran, reset PIN. Driver dapat login untuk melihat pengiriman.</li>
      </ol>`,
  },
  {
    id: 'laporan',
    title: 'Laporan, pengaturan, dan cadangan',
    body: `
      <ol>
        <li>Mode Lanjutan → <a href="#/laporan">Laporan</a>: stok, penjualan, produksi/payroll, AR/AP, kontrol.</li>
        <li>Pengaturan → Preferensi: mode, penugasan online, WIP, bukti fisik, harga pokok.</li>
        <li>Pengaturan → Data: ekspor/impor JSON dan reset dataset demo.</li>
        <li>Semua dokumen cetak punya opsi Cetak dan Unduh PDF.</li>
      </ol>`,
  },
];

export function render() {
  return `
    ${pageHead({
      eyebrow: 'Belajar',
      title: 'Panduan proses bisnis',
      sub: 'Langkah input dari stok sampai surat jalan, buku sample, katalog, dan laporan.',
    })}
    <div class="notice notice-info u-2b583d73">${icon('listCheck')}<div>Setiap langkah memakai data demo yang bisa Anda ubah. Ikuti urutan, atau lompat ke bagian yang dibutuhkan.</div></div>
    <div class="stack">
      ${steps.map((step, index) => `<details class="card guide-step" ${index < 2 ? 'open' : ''}>
        <summary class="u-956179ea">
          <span class="badge no-dot">${index + 1}</span><strong>${esc(step.title)}</strong>
        </summary>
        <div class="card-pad u-2d94f11d">${step.body}</div>
      </details>`).join('')}
    </div>`;
}
