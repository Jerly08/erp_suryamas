# Manufaktur di ERP Suryamas

## Urutan pengujian

Gunakan salinan database untuk pelatihan. Pengeluaran bahan dan penerimaan hasil langsung mengubah stok dan memposting jurnal. Pembatalan hanya tersedia sebelum pengeluaran pertama.

1. Di Produk, buat barang biasa dengan satuan g dan buat SKU rakitan baru dengan stok nol. Catat pembelian bahan melalui proses pembelian yang berlaku agar stok dan buku besar sama-sama terisi.
2. Di Manufaktur → Bahan & produk, tetapkan bahan baku dan barang jadi. Tetapkan barang setengah jadi untuk subrakitan yang disimpan. Klasifikasi hasil produksi bersifat permanen untuk SKU tersebut. Rakitan lama tanpa klasifikasi tetap memakai perakitan langsung ketika dijual.
3. Di Master BOM, tentukan kebutuhan **per satu unit keluaran**, misalnya 1.250 g. Jumlah target di formulir BOM adalah ukuran batch acuan. Buat BOM anak terlebih dahulu. Produksi dan terima subrakitan sebelum reservasi produk induk.
4. Buat perintah produksi untuk dua unit dari BOM tersebut. Pilih stok atau Sales Order terkonfirmasi yang memuat SKU yang sama. Tetapkan tenggat bila perlu. Perintah menyimpan salinan kebutuhan dan harga rencana sesuai revisi saat dibuat.
5. Reservasi membutuhkan 2.500 g stok bebas. Bila kurang, buat draf permintaan pembelian untuk selisih bahan beli dan periksa pesanan pembelian yang masih terbuka sebelum melanjutkan. Pembatalan perintah tidak membatalkan permintaan pembelian terpisah.
6. Mulai satu unit. Isi pemakaian aktual bersih 1,25 kg, jam kerja, biaya tenaga kerja Rp500 dan overhead Rp100. Jika biaya bahan Rp10/g, nilai barang dalam proses bertambah Rp13.100. Ulangi sekali lagi. Nilai dalam proses sekarang Rp26.200.
7. Terima satu unit. Nilai dalam proses tersisa Rp13.100. Terima unit kedua untuk menyelesaikan perintah. Nilai barang dalam proses kembali nol dan persediaan hasil produksi bertambah Rp26.200.
8. Di Sales, buat invoice untuk satu unit seharga Rp20.000 setelah promo, sebelum pajak. Biaya penjualan Rp13.100 dan laba kotor Rp6.900. Periksa tab Biaya & margin. Nota kredit penuh untuk satu unit yang belum dibayar mengembalikan stok dan biaya sesuai invoice asal.

## Hak akses dan pencatatan

- Menu mengikuti hak lihat BOM. Admin, manajer keuangan dan manajer inventori dapat menyiapkan produksi sesuai izin edit dan buat. Direktur dapat memantau. Klasifikasi juga membutuhkan izin edit produk. Permintaan pembelian membutuhkan izin buat pada modul tersebut.
- Pengeluaran dan penerimaan memerlukan hak persetujuan jurnal. Gunakan akun manajer keuangan (finance atau finance_manager). Admin bawaan hanya dapat melihat jurnal. Nomor jurnal tersedia di riwayat perintah. Tanggal transaksi menggunakan WIB dan tidak boleh mendahului transaksi terakhir pada perintah yang sama.
- Akun persediaan bahan mengikuti konfigurasi ERP. Pengeluaran mendebit barang dalam proses 1103-102 dan mengkredit persediaan bahan atau hasil produksi, akrual tenaga kerja 2181 serta overhead 2182. Penerimaan mendebit persediaan hasil produksi 1103-103 dan mengkredit barang dalam proses. Akun detail baru dibuat saat dipakai. Konflik kode akan menghentikan transaksi.
- Jam kerja dicatat untuk penelusuran. Biaya tenaga kerja dan overhead diisi sebagai nominal total untuk unit yang baru dimulai. Tim keuangan perlu merekonsiliasi kedua akrual dengan biaya aktual. Penerimaan menggunakan rata-rata nilai pekerjaan yang masih terbuka. Persediaan hasil memakai rata-rata tertimbang dan menyimpan nilai total untuk mengatasi selisih pembulatan.
- Stok memakai satuan terkecil dalam bilangan bulat. Konversi saat pengeluaran mendukung kg ke g, L ke ml, m ke cm atau mm, dan cm ke mm. Kebutuhan total harus dapat dinyatakan dalam satuan stok. Reservasi dihitung per SKU pada stok gabungan.
- Laporan margin menampilkan seluruh invoice terposting untuk SKU produksi, setelah alokasi diskon dan retur yang disetujui. Pajak dan ongkos kirim dikeluarkan dari pendapatan produk.

## Batas tahap awal

Belum ada pengembalian bahan setelah posting, pembatalan produksi yang sudah berjalan, pencatatan limbah terpisah, pemeriksaan mutu, penjadwalan mesin, alokasi otomatis jam kerja ke penggajian atau perencanaan pembelian otomatis. Pastikan nilai pemakaian bersih dan biaya benar sebelum konfirmasi. Pembalikan jurnal produksi secara terpisah diblokir.

## Uji teknis

Jalankan tes integrasi hanya di PostgreSQL sementara bernama `mfg_sandbox` dengan skema ERP yang sudah dimigrasikan, tanpa data transaksi. Setel `MFG_TEST_DSN` ke database tersebut. Dari direktori backend jalankan `go test -p 1 ./services ./controllers -run 'Test(Production|Manufacturing)' -count=1`. Tanpa konfigurasi itu, tes PostgreSQL dilewati. Tes konversi satuan tetap berjalan.
