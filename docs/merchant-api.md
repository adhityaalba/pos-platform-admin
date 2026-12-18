# API lisensi merchant v1

Pemanggil adalah backend instalasi merchant. Simpan `client_id` sebagai identitas tetap bisnis dan simpan token instalasi di penyimpanan rahasia backend. Kirim kredensial melalui body atau header sesuai endpoint. Gunakan HTTPS ketika lalu lintas melewati jaringan selain loopback. Jangan catat body aktivasi, respons bertoken, atau header Authorization pada log merchant maupun proxy.

## Aktivasi

`POST /api/v1/merchant/activate` menerima `Content-Type: application/json`. Kirim objek dengan string `activation_code` dan `app_version` (1–64 karakter alfanumerik, titik, plus atau setrip, diawali alfanumerik). Field opsional `expected_client_id` membatasi aktivasi pengganti pada UUID bisnis yang sudah terpasang. Jika berbeda, platform mengembalikan INVALID_ACTIVATION_CODE dan kode masih dapat digunakan oleh bisnis asal. Body maksimal 4096 byte. Aktivasi membutuhkan klien aktif, langganan berlaku, slot instalasi kosong dan kode yang masih dapat dipakai. Semua pemeriksaan dan konsumsi kode berada dalam satu transaksi. Apabila terjadi penolakan, konsumsi kode dibatalkan.

Contoh respons 201 (nilai kredensial dan waktu di bawah adalah contoh).

```json
{
  "client_id":"4ffa4df6-85d8-4626-8049-aad1feeafb62",
  "installation_id":"6860ab25-e14c-4c6b-9f2f-8856b59043e4",
  "business_name":"Kopi Sore",
  "installation_token":"<token satu kali>",
  "entitlements":{
    "client_id":"4ffa4df6-85d8-4626-8049-aad1feeafb62",
    "installation_id":"6860ab25-e14c-4c6b-9f2f-8856b59043e4",
    "access_status":"active",
    "plan":{"code":"usaha","version":1},
    "features":{"sales.qris":true,"fnb.tables":false},
    "limits":{"branches":1,"terminals":0},
    "refresh_after":"2026-12-18T08:15:00.000Z",
    "valid_until":"2026-12-19T08:00:00.000Z"
  }
}
```

Portal bersama mengirim dua field tambahan pada aktivasi: `owner_email` sesuai kontak klien dan `request_key` berupa 64 digit hex acak yang hanya diketahui backend. Platform memeriksa email sebelum mengonsumsi kode. Jika respons terputus, percobaan dengan pasangan kode dan kunci yang sama mengembalikan instalasi yang sama selama izin aktif. Kunci yang berbeda tetap tunduk pada aturan kode sekali pakai. Respons juga memuat `client_code` untuk login kasir, misalnya `KL-2`. Rilis API ini lebih dahulu dari portal bersama.

## Sinkronisasi

`GET /api/v1/merchant/entitlements` memakai `Authorization: Bearer <installation_token>`. Header opsional `X-Merchant-Version` menggunakan format yang sama dengan app_version. Server menyimpulkan instalasi dan klien dari token, memperbarui last_seen_at serta versi jika disertakan, lalu mengirim objek dengan bentuk persis seperti `entitlements` pada respons aktivasi. Respons kedua endpoint memiliki `Cache-Control: no-store`.

| access_status pada HTTP 200 | Arti |
|---|---|
| active | Status klien aktif dan saat ini berada dalam periode langganan [mulai, akhir). |
| suspended | Klien ditangguhkan. |
| archived | Klien diarsipkan. |
| expired | Klien aktif, saat ini tanpa langganan berlaku dan ada periode yang telah berakhir. |
| no_subscription | Klien aktif tanpa periode berlaku maupun periode lampau. Termasuk bila hanya ada jadwal di masa depan. |

Status klien didahulukan atas status langganan. Semua status selain active memiliki plan null, seluruh fitur false dan kuota 0. valid_until sama dengan waktu keputusan, refresh_after adalah waktu keputusan ditambah interval sinkronisasi. Contoh langganan habis pada sinkronisasi pukul 08.00 UTC:

```json
{
  "client_id":"4ffa4df6-85d8-4626-8049-aad1feeafb62",
  "installation_id":"6860ab25-e14c-4c6b-9f2f-8856b59043e4",
  "access_status":"expired","plan":null,
  "features":{"sales.qris":false,"fnb.tables":false},
  "limits":{"branches":0,"terminals":0},
  "refresh_after":"2026-12-18T08:15:00.000Z",
  "valid_until":"2026-12-18T08:00:00.000Z"
}
```

Backend merchant boleh menggunakan keputusan aktif terakhir selama offline hingga valid_until. Pada keputusan aktif, valid_until adalah waktu terdekat antara akhir toleransi offline dan akhir langganan. refresh_after adalah waktu terdekat antara jadwal sinkronisasi dan valid_until. Setelah valid_until, merchant harus memperoleh keputusan aktif baru untuk melanjutkan fitur berlisensi. Penggantian paket, penangguhan atau pencabutan diketahui pada kontak berikutnya. Token dicabut selalu menghasilkan 401, termasuk setelah klien diaktifkan kembali.

Backend merchant menegakkan batas cabang dan jumlah terminal gabungan untuk satu bisnis. Key integer `limits.branches` dikirim sebagai `limits.branches` dalam struktur objek, misalnya `{"limits":{"branches":3}}`. Kuota yang tak diberikan bernilai 0 dan fitur boolean yang tak diberikan bernilai false. Abaikan key baru yang belum didukung. Gunakan default ini juga saat key yang dikenal merchant belum tersedia di platform.

## Mencoba dengan curl

Jalankan di Bash dengan curl dan jq. Contoh menyimpan respons aktivasi yang mengandung token di memori shell, menampilkan hak, kemudian memakai token untuk sinkronisasi.

```bash
BASE=http://127.0.0.1:3000
read -rs -p 'Kode aktivasi: ' ACTIVATION_CODE
printf '\n'
ACTIVATED=$(printf '%s' "$ACTIVATION_CODE" |
  jq -Rs '{activation_code: ., app_version:"1.0.0"}' |
  curl -sS --fail-with-body -H 'Content-Type: application/json' \
    --data-binary @- "$BASE/api/v1/merchant/activate")
unset ACTIVATION_CODE
printf '%s' "$ACTIVATED" | jq '.entitlements // .error'
TOKEN=$(printf '%s' "$ACTIVATED" | jq -er '.installation_token')
unset ACTIVATED
printf 'Authorization: Bearer %s\n' "$TOKEN" |
  curl -sS -H @- -H 'X-Merchant-Version: 1.0.1' "$BASE/api/v1/merchant/entitlements" | jq
unset TOKEN
```

## Kesalahan dan pemulihan

```json
{"error":{"code":"INSTALLATION_EXISTS","message":"Admin perlu mencabut instalasi aktif sebelum pindah server."}}
```

| HTTP | error.code | Tindakan merchant |
|---|---|---|
| 400 | INVALID_REQUEST | Perbaiki JSON, ukuran, Content-Type atau versi aplikasi. |
| 400 | INVALID_ACTIVATION_CODE | Periksa input. Jika kedaluwarsa, terpakai, atau dicabut, minta kode baru. |
| 401 | INVALID_INSTALLATION_TOKEN | Hentikan penggunaan token dan hubungi admin untuk penggantian server. |
| 403 | CLIENT_ACCESS_DENIED | Saat aktivasi, minta admin memeriksa status klien dan masa langganan. Coba lagi dengan kode yang masih berlaku. |
| 409 | INSTALLATION_EXISTS | Minta admin mengonfirmasi server yang benar dan mencabut instalasi lama sebelum aktivasi. |
| 429 | RATE_LIMITED | Tunggu Retry-After (60 detik). Batas aktivasi pusat adalah 60 permintaan per menit kalender, dibagi semua pemanggil. |
| 500 | INTERNAL_ERROR | Ulangi sinkronisasi dengan jeda bertahap. Jika respons aktivasi terputus dan percobaan berikutnya ditolak, minta admin memeriksa apakah instalasi sudah tercatat. |

Jika aktivasi sebenarnya berhasil tetapi respons hilang, token asli hanya ada pada respons tersebut. Admin dapat mencabut instalasi itu dan menerbitkan kode pengganti untuk client_id yang sama.
