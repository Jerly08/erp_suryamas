# Presentasi manufaktur lokal

Gunakan [aplikasi presentasi](http://localhost:3020/manufacturing) dengan data fiktif PT Lentera Prima Nusantara. Database `erp_suryamas_demo` berada di volume Docker tersendiri. Port 3000 tetap untuk ERP utama. Jangan gunakan identitas atau rekening asli.

## Persiapan di komputer baru

Jalankan dari direktori utama proyek dengan Docker Compose. Simpan variabel lokal di luar repositori. Gunakan kata sandi acak khusus lingkungan ini.

```sh
umask 077
mkdir -p "$HOME/.suryamas-presentasi"
export DEMO_ENV="$HOME/.suryamas-presentasi/.env"
if [ ! -f "$DEMO_ENV" ]; then
  for key in DB_PASSWORD JWT_SECRET REFRESH_SECRET SESSION_SECRET ADMIN_PASSWORD; do
    printf "DEMO_%s=%s\n" "$key" "$(openssl rand -hex 24)"
  done > "$DEMO_ENV"
fi
demo_compose() {
  docker compose --env-file "$DEMO_ENV" -f docker-compose.demo.yml "$@"
}
demo_compose up -d --build
demo_compose logs --tail 10 backend
```

Tunggu sampai layanan mencatat `Server starting on port 8080`. Jalankan dua langkah berikut hanya untuk database baru. Tahap pertama menyiapkan profil perusahaan dan kategori. Tahap kedua dilakukan setelah aplikasi memuat daftar akun manufaktur.

```sh
demo_compose exec -T db psql -X -U postgres -d erp_suryamas_demo -v ON_ERROR_STOP=1 < backend/scripts/demo_manufacturing.sql
demo_compose restart backend
demo_compose logs --tail 10 backend
```

Tunggu layanan kembali siap sebelum menyiapkan rekening simulasi.

```sh
demo_compose exec -T db psql -X -U postgres -d erp_suryamas_demo -v ON_ERROR_STOP=1 < backend/scripts/demo_manufacturing_accounts.sql
```

Gunakan akun admin dan finance dengan kata sandi khusus presentasi. Hindari menaruh kredensial, cadangan database atau berkas lingkungan dalam Git. Untuk menjalankan kembali instalasi yang sudah ada, gunakan konfigurasi dan berkas lingkungan yang sama dengan `demo_compose up -d`. Data tetap berada di volume. Jangan menjalankan ulang tahap inisialisasi.

## Urutan presentasi

1. **Admin** membuka Produk. Siapkan 200 pcs modul LED 12W seharga Rp40.000 per unit dengan SKU `MOD-LED-12W`. Buat rakitan `PNL-LED-24W` seharga jual Rp200.000, stok awal nol.
2. **Master BOMs** menggunakan dua modul untuk satu panel. Nilai bahan Rp80.000 per panel. Di Manufaktur pilih Komponen untuk modul dan Barang jadi untuk panel. Tinjau peringatan klasifikasi permanen.
3. **Perintah produksi** sebanyak 40 panel membutuhkan 80 modul. Reservasi menyisakan 120 modul bebas. Gunakan tombol Kembali untuk mendemonstrasikan pembatalan konfirmasi tanpa mengubah reservasi.
4. **Manajer keuangan** mengeluarkan bahan senilai Rp3.200.000, mencatat 40 jam kerja senilai Rp800.000 dan overhead Rp400.000. Tunjukkan biaya dalam proses sebelum menerima 40 panel. Biaya produksi Rp4.400.000, atau Rp110.000 per unit.
5. **Sales Promotion** menargetkan hanya produk panel dengan minimum Rp5 juta dan potongan Rp500 ribu. Gunakan tanggal pesanan dalam periode promosi.
6. **Penjualan** ke PT Arunika Interior sebanyak 30 panel menghasilkan nilai awal Rp6 juta. Pastikan diskon sudah masuk sebelum membuat invoice. Tarif PPN simulasi 11% menghasilkan Rp605.000 atas nilai neto Rp5.500.000.
7. **Pembayaran** menerima Rp6.105.000 pada Giro Operasional. Simulasikan setoran PPN Rp605.000. Pastikan penerimaan muncul sekali.
8. **Biaya & margin dan Jurnal** menunjukkan laba kotor, HPP, mutasi stok dan bank, lalu neraca. Untuk memeriksa persediaan secara terpisah, gunakan perintah berikut.

```sh
demo_compose exec -T db psql -X -U postgres -d erp_suryamas_demo -v ON_ERROR_STOP=1 < backend/scripts/reconcile_inventory.sql
```

Setiap pengeluaran dan penerimaan mengubah stok dan jurnal. Tampilkan riwayat untuk mengulangi penjelasan tanpa menggandakan transaksi. Gunakan perintah produksi baru jika ingin mempraktikkan transaksi lagi.
