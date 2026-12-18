# Adi POS · Administrasi platform

Panel pusat untuk pemilik platform yang mengelola identitas bisnis, versi paket, langganan dan lisensi server merchant. Aplikasi full-stack ini memakai Next.js App Router, TypeScript, driver `pg` dan PostgreSQL. Data operasional berada di database masing-masing bisnis.

## Menjalankan secara lokal

Siapkan Node.js 22.18+ dan PostgreSQL 17+ yang sudah berjalan. Role aplikasi harus dapat membuat tabel dan memasang ekstensi `btree_gist` di database aplikasi. Contoh ini memakai role PostgreSQL dengan nama yang sama dengan pengguna lokal.

```sh
cd pos-platform-admin
npm ci
createdb pos_platform_admin
cp .env.example .env
npm run db:migrate
```

Sesuaikan `DATABASE_URL` di `.env` dengan role, host, port dan autentikasi PostgreSQL lokal. Migrasi dijalankan secara transaksional dan dapat diulang. Empat fitur awal tersedia setelah migrasi. Admin, klien, dan paket dibuat oleh pengguna.

### Bootstrap superadmin

Jalankan blok berikut di Bash. Sandi harus 12–256 karakter. CLI membaca sandi dari stdin dan menyimpan hash scrypt dengan salt acak. Gunakan email Anda sendiri.

```bash
read -rs -p 'Kata sandi admin baru: ' ADMIN_PASS
printf '\n'
printf '%s' "$ADMIN_PASS" | npm run admin:create -- admin@example.test
unset ADMIN_PASS
```

```sh
npm run dev -- --hostname 127.0.0.1
```

Buka [panel lokal](http://127.0.0.1:3000) dan masuk dengan akun yang dibuat. Sesi admin berlaku delapan jam. Untuk menjalankan hasil kompilasi lokal, jalankan `npm run build` lalu `npm start -- --hostname 127.0.0.1`.

## Mencoba alur Kopi Sore

1. Di **Fitur & paket**, buat paket Usaha. Susun versi 1, isi Cabang dengan 1, tentukan Terminal untuk seluruh bisnis, pilih **Terbitkan versi tetap**, lalu simpan. Draf juga bisa disimpan dan dilanjutkan sebelum publikasi.
2. Di **Klien**, buat Kopi Sore dan isi kontak owner. Di detail bisnis, pilih Usaha v1 dan tetapkan paket. Mulai yang kosong berlaku segera, akhir kosong berarti terbuka. Semua isian waktu di panel menggunakan WIB.
3. Terbitkan kode dan salin sekali ke backend merchant. Gunakan contoh curl di [kontrak API](docs/merchant-api.md) untuk mengaktifkan server dan menyinkronkan haknya. Dashboard menghitung klien aktif tanpa instalasi yang belum dicabut sebagai menunggu aktivasi. Waktu sinkronisasi berasal dari permintaan entitlements dengan token sah.
4. Susun Usaha v2 dengan Cabang 3, terbitkan, lalu ganti paket Kopi Sore. Sinkronkan dengan token yang sama. Bisnis lain pada v1 tetap menerima batas 1. Penggantian menutup periode yang melintasi waktu mulai baru. Jadwal yang masih bertumpang tindih ditolak secara atomik.
5. Untuk pindah server, cabut instalasi aktif, isi alasan dan konfirmasi. Terbitkan kode baru untuk klien yang sama, lalu ulangi aktivasi. Kedua instalasi dan alasan pencabutan dapat dilihat pada detail klien.
6. Penangguhan dapat dibatalkan lewat **Aktifkan kembali**. Pengarsipan klien bersifat final di panel. Pengarsipan paket menghentikan penetapan baru dan mempertahankan langganan serta riwayat yang ada.

## Konfigurasi

| Variabel | Bawaan | Fungsi |
|---|---|---|
| DATABASE_URL | Isi di .env | Koneksi database pusat |
| REFRESH_MINUTES | 15 | Jeda sampai sinkronisasi berikutnya |
| OFFLINE_MINUTES | 1440 | Masa izin offline maksimum |
| ACTIVATION_TTL_MINUTES | 1440 | Umur kode sejak diterbitkan |
| COOKIE_SECURE | false | Gunakan true bila panel dilayani melalui HTTPS |

Interval berupa menit bulat positif hingga 525600. Waktu keputusan API selalu UTC. Token sesi admin, kode aktivasi dan token instalasi memiliki ruang kredensial terpisah dan disimpan sebagai hash. Kode aktivasi diterbitkan ke superadmin dan token instalasi ke backend pemanggil. Kehilangan token setelah aktivasi memerlukan penggantian instalasi.

## Verifikasi

```sh
npm run typecheck
npm run build
npm test
```

Uji browser/HTTP menjalankan hasil build pada port sementara, membuat cluster PostgreSQL terisolasi, menerapkan migrasi dua kali dan membuat admin uji. Jalankan sebagai pengguna biasa dengan `pg_config` di PATH dan utilitas server PostgreSQL tersedia di bindir-nya. Di macOS pengujian dapat memakai Google Chrome terpasang. Di sistem lain pasang Chromium dengan `npx playwright install chromium` atau atur `CHROME_BIN`. Harness membersihkan cluster, proses dan data setelah pengujian. Database di `.env` tidak dipakai oleh harness.

- Panel dan operasi superadmin berada di [app](app), dengan validasi serta transaksi di [lib/admin.ts](lib/admin.ts).
- [Migrasi awal](migrations/001_platform.sql) menetapkan integritas tipe nilai, keabadian versi terbit, keunikan instalasi aktif dan periode langganan.
- [Layanan merchant](lib/merchant.ts) menghitung satu keputusan hak akses untuk kedua endpoint. [Skenario Kopi Sore](tests/workflow.mjs) menguji panel melalui browser dan bertindak sebagai backend merchant melalui HTTP.
