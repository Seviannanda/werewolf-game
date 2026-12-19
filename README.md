# Werewolf — Multiplayer Ringan (Vercel + Railway)

Game Werewolf virtual buat main bareng teman. Ringan, tanpa login,
tanpa video call, tanpa CAPTCHA berat. Diskusi suara pakai WA call /
Discord — website ini hanya untuk peran, aksi malam, dan voting.

Arsitektur: HP → Cloudflare → **Vercel** (frontend statis) +
**Railway** (server WebSocket kecil, region Singapore). Pesan antar
client-server berupa JSON kecil (~60 byte untuk pesan umum).

> **Ini kode + panduan deploy, bukan server live.** Teman baru bisa
> join setelah langkah deploy di bawah dijalankan di akun Vercel dan
> Railway milikmu sendiri. Jangan pernah commit file `.env` asli.

## Isi repo

```
werewolf-game/
├── README.md               # file ini
├── .gitignore
├── client/                 # Frontend statis → deploy ke Vercel
│   ├── index.html          # Lobby, peran, malam, voting, chat teks
│   ├── game.js             # Logika client + Mode Demo lawan bot
│   ├── styles.css
│   ├── config.js           # window.WS_URL — ISI SETELAH DEPLOY RAILWAY
│   └── vercel.json
└── server/                 # Server WebSocket → deploy ke Railway
    ├── server.js           # Room, peran, event, timer, anti-bot
    ├── package.json        # dependensi: ws saja
    ├── railway.json
    └── .env.example
```

## Fitur

- **Kode room 4 huruf** (tanpa I/O/0/1/L supaya tidak salah baca).
  Host buat room → dapat kode → teman join pakai kode + nama.
- **28 peran** (saran teman, 2026-12-05): Serigala, Warga, Peramal
  (cek kubu Pihak Baik/Pihak Jahat/Netral, Mayor teridentifikasi langsung),
  Dokter (selamatkan 1 dari daftar korban malam itu, hanya 1x per
  2 malam), Penjaga
  (lindungi 1 pemain, tidak boleh yang sama 2 malam berturut-turut;
  Malam 1 diberi tahu siapa Mayor), Penyihir
  (pilih salah satu per malam: 1 racun ATAU 1 bangkit — bangkit max
  3 ronde lalu, tidak bisa bangkitkan Peramal; Pasar Gelap: ramuan
  ke-3 tukar nyawa),
  Pemburu, Cupid (ikatan kekasih aktif mulai Malam 2), Kekasih,
  Wali Kota (vote ×2 hanya saat voting seri + veto hukuman gantung
  1x sepanjang game),
  Murid Peramal, Saudara Rahasia, Pengkhianat (terbaca Pihak Jahat, tahu 1
  Serigala), Alpha (ubah 1 warga mulai Malam 2, terbaca Pihak Jahat),
  Serigala Tunggal
  (terbaca Pihak Jahat, menang tetap solo), Serigala Murka (digantung atau ditembak
  Polisi → pack murka, malam berikut bunuh 2), Lycan (terbaca Pihak Baik), Badut,
  Polisi (tembak siang/malam mulai Ronde 2, 2 peluru, termasuk saat eksekusi; tidak bisa
  menembak di Ronde 1; salah tembak Pihak Baik ikut mati),
  Penyelidik (petunjuk barang samar), Castor & Pollux
  (saudara Divided Sibling; Castor kebal serangan Serigala), Fatamorgana
  (aktifkan untuk membalik SEMUA hasil terawangan Peramal malam itu,
  tiap 2 malam, TANPA batas pemakaian), Penyihir Jahat (cari Peramal:
  hasil "Peramal"/"Bukan Peramal"; Murid Peramal yang belum naik pangkat tetap
  Bukan Peramal, yang sudah jadi Peramal = Peramal),
  Peniru (tirukan 1 pemain Malam 1, berubah jadi perannya
  setelah hidup 1 malam lagi), Pembunuh Berantai (bunuh 1 tiap 2 malam,
  cooldown 1 malam, kebal serangan Serigala tapi BISA diracun Penyihir),
  Wabah (tulari 1 tiap 2 malam, menang kalau 90% pemain hidup selain Wabah terinfeksi),
  Penyintas (2 lapis perisai otomatis, menang dengan kubu mana pun
  selama masih hidup). Semua efeknya jalan di server
  (lihat `server/server.js`) dan di Mode Demo.
- **Setting peran manual** di lobby: host atur jumlah tiap peran
  dengan +/− dalam 3 grup lipat per faksi (Pihak Baik / Pihak Jahat /
  Netral — grid ringkas 2 kolom, tanpa deskripsi panjang di lobby),
  atau pakai preset Klasik / Lengkap / Chaos.
  Centang manual mengikuti preset yang dipilih; kalau kamu ubah
  +/−, preset otomatis jadi Custom. Jumlah pemain 6–40
  (atau Custom untuk ketik sendiri). Warga mengisi sisa.
  Preset seimbang: peran khusus ikut bertambah kalau pemain
  bertambah, Warga tidak pernah mendominasi (contoh 40 pemain:
  Klasik 15 Warga, Lengkap 11 Warga, Chaos 6 Warga;
  contoh 20 pemain: Klasik 6 Warga, Lengkap 2 Warga, Chaos 2 Warga).
  Validasi: total harus pas, minimal 1 Serigala, minimal 2 Warga.
- **Timer per fase, diatur Room Master, 5 detik – 1 menit**:
  SEMUA langkah malam punya timer sendiri — Peniru, Cupid, Kekasih,
  Serigala, Alpha, Fatamorgana, Penyihir Jahat, Peramal, Penyelidik,
  Penyelidik, Wabah, Pembunuh Berantai, Penjaga, Dokter, Penyihir — plus Voting.
  Diskusi terpisah 1–5 menit, pembelaan kandidat 30–90 detik (default 60). Preset: Kilat / Normal / Santai.
  Tampilan lobby sederhana: preset + 3 slider (Malam = semua peran
  malam sekaligus, Voting, Diskusi); detail per peran ada di balik
  tombol "Detail per peran". Mengubah satu slider detail membuat
  preset jadi Custom.
- **Chat 2 kanal**: Chat Desa (semua pemain) untuk semua, Chat Serigala (tema merah
  gelap) hanya untuk tim Serigala — dan Narator, yang memantau
  percakapan pack sebagai moderator. Narator mengirim pengumuman
  dengan badge emas di kedua kanal; warga tidak pernah melihat
  tab Serigala maupun isinya.
- **Voting pack Serigala (mayoritas)**: tiap malam, semua serigala
  hidup (Serigala, Alpha, Serigala Tunggal, Serigala Murka — Pengkhianat tidak ikut) memberi
  vote 1 korban (2 korban saat Bulan Purnama, atau saat pack murka
  karena Serigala Murka mati) lewat picker dua langkah
  (pilih dulu, lalu ✅ Konfirmasi — bisa diubah sebelum semua vote
  masuk). Tally live hanya terlihat di dalam pack. Suara terbanyak
  menang; kalau semua serigala sudah vote langsung dihitung, kalau
  timer habis dihitung vote yang sudah masuk. Seri dan pack yang voting
  lebih dari 2 = pack voting ulang di antara target yang seri (masih
  seri baru diundi acak); pack 2 atau kurang langsung diundi acak.
  Narator tidak memutuskan siapa yang dimakan.
- **Mode Narator (slot terpisah)**: di Lobby (⚙️ Pengaturan Room
  Master), centang "🎙️ Mode Narator — Berperan sebagai Narator" —
  pembuat room jadi Narator,
  bukan pemain: tidak dihitung di slot 6–40, tidak dapat peran, tidak
  bisa mati / vote. Narator melihat dashboard semua peran, tally vote
  pack, dan tally voting siang. Narator yang klik tombol **▶ Lanjut**
  untuk memajukan fase (Event → Malam → Pagi → Diskusi → Voting → Pembelaan → Eksekusi →
  Hasil → Ronde berikut), dengan naskah yang disarankan tiap fase untuk
  dibacakan di WA call / Discord. Mode Narator juga ada di Mode Demo:
  centang di Lobby demo, semua pemain jadi bot, dan Narator menguji
  sendiri alur Lanjut + event. Event tiap ronde bisa **Random**
  (diundi otomatis) atau **Manual** (Narator memilih 1 dari 13 event
  sebelum malam dimulai; kalau tidak memilih sampai timer habis,
  fallback Random). Narator juga bisa mengirim
  pengumuman di chat desa dengan badge emas "Narator". Kalau Narator
  terputus / AFK, timer tetap jalan sebagai pengaman dan Narator bisa
  reconnect dengan nama + kode yang sama. Tanpa Mode Narator, game
  jalan otomatis pakai timer seperti biasa.
- **History Narator (3 tab di Panel Narator)**: Panel Narator berisi
  3 tab — 📜 Naskah (naskah fase + pilihan event manual), 🕘 History
  (timeline aksi tiap ronde), 👥 Peran (dashboard semua peran). Hanya
  satu isi yang kebuka supaya panel tetap pendek; tombol **▶ Lanjut
  ke Fase Berikutnya** selalu ada di bawah dan tidak ikut ganti pas
  pindah tab. History hanya Narator yang melihatnya (pemain biasa
  tidak pernah menerima field ini): vote pack Serigala (siapa vote
  siapa, tally, hasil mayoritas / undian seri), Penyihir (bangkit / racun
  / tukar nyawa), Peramal (siapa dicek, kubunya), Dokter, Cupid,
  Kekasih, Alpha, Fatamorgana, Penyihir Jahat, Penyelidik, Pembunuh Berantai,
  Wabah, Penjaga, Pemburu, Polisi, veto Wali Kota, Peniru,
  event (manual / acak), korban pagi, dan voting siang (siapa vote
  siapa, total, Skip, pembelaan, keputusan eksekusi, cooldown). Tiap ronde ada kalimat cerita siap baca
  yang disarankan, dengan tombol **📋 Salin naskah** (copy untuk
  WA / Discord) dan **📢 Umumkan ke desa** (kirim sebagai pengumuman
  Narator berbadge emas). History tercatat di Mode Demo (aksi bot)
  maupun multiplayer (aksi pemain asli, dari server).
- **Anti-bot ringan (0 KB di HP)**: kode room + rate limit
  (maks 5x join gagal → cooldown 1 menit) + rate limit pesan
  (30 pesan / 10 detik) + Cloudflare di depan. Tanpa CAPTCHA
  gambar, tanpa video call, tanpa avatar 3D.
- **Room Master & reconnect**: kalau host putus, host pindah ke
  pemain hidup tertua yang masih terhubung. Kalau koneksi pemain
  putus (tab tertutup / sinyal hilang), client **menyambung lagi
  otomatis** (backoff eksponensial, maks ~10 detik) dan pemain
  kembali ke tempatnya semula — peran, fase, ronde, dan vote yang
  sudah dikirim tetap sama. Kalau game sudah jalan selagi dia putus,
  dia masuk di fase/ronde yang sedang berjalan, bukan dari awal.
  Reconnect tidak pernah membagi ulang peran (tidak bisa curang
  dengan restart). Selama menyambung, muncul banner
  "Kamu terputus, menyambung lagi…" dan setelah kembali ada
  "✅ Kembali ke game". Room kosong dihapus setelah `ROOM_TTL_MIN`
  (default 30 menit).
- **Mode Demo**: di client, main sendiri lawan bot tanpa server — masuk lobby dulu untuk atur jumlah pemain (6–40), peran, dan timer, baru klik Mulai Demo. Mode Narator bisa dicentang di lobby demo juga — host jadi Narator (slot terpisah, tidak dapat peran), semua pemain diisi bot, dan Narator mengendalikan Lanjut + event (Random/Manual) dari Panel Narator, persis seperti di multiplayer.
- **Room (ruang tunggu)**: setelah host selesai atur setting, semua pemain masuk Room — kartu pemain dalam grid (bukan daftar memanjang), masing-masing harus menekan **Siap**, dan ada tombol **📖 Lihat Panduan** yang membuka popup Panduan Role & Event (28 peran • 13 event — bisa dicari, difilter per faksi, dan diklik untuk lihat detail) supaya pemain baru tidak bingung, tanpa daftar panjang di halaman. Tombol Bagi Peran baru aktif kalau semua sudah Siap; lalu ada animasi bagi kartu (tiap kartu berubah jadi "?"). Setelah itu tiap pemain **membalik kartunya sendiri** untuk melihat perannya — kartu pemain lain terkunci dan tidak pernah menampilkan peran mereka, server pun hanya mengirim peranmu sendiri. Kalau sudah melihat peranmu, host menekan **▶ Main** dan Ronde 1 dimulai.
- **Game ringkas**: layar game berupa grid kotak pemain (bukan daftar memanjang) — **hijau = hidup, merah = mati**. Peranmu menempel di kotakmu sendiri: ketuk kotaknya untuk membalik kartu (animasi koin berputar) dan melihat peranmu lagi. Header besar hanya di homepage; di Lobby / Room / Game hanya ada header kecil 🐺 Werewolf di pojok kiri atas.

- **Diskusi anti dominasi (patch 2026-12-13)**: host memilih Mode
  Diskusi **Bergiliran** (default) atau **Bebas**. Bergiliran tahap 1:
  pernyataan bergiliran — tiap pemain hidup bicara satu-satu sesuai
  urutan join, yang mulai berputar tiap ronde, 45/30/20 detik per
  orang menurut jumlah pemain, tombol Selesai/Lewati. Tahap 2: debat
  terbuka memakai timer Diskusi (1–5 menit) dengan antrian
  ✋ Minta giliran, maks 45 detik per giliran, antri lagi dari belakang.
  Yang tidak dapat giliran mute dulu di voice (website tidak bisa
  mute Discord).
- **Voting satu klik (patch #3)**: klik nama kandidat (atau Skip)
  langsung mengirim vote — tidak ada langkah Kunci Vote lagi. Klik
  nama lain sebelum hasil dihitung untuk mengganti vote. Jumlah
  "Sudah vote: x/y pemain" tampil untuk semua orang (hanya hitungan,
  bukan siapa memilih siapa). Host/Narator yang menekan Lanjut saat
  belum semua vote diminta konfirmasi dulu.
- **Voting Skip + cooldown**: Skip menggantikan Abstain. Skip menang
  hanya kalau suaranya melebihi kandidat teratas (seri = kandidat
  lanjut); kalau Skip menang, besok Skip dikunci untuk semua orang.
  Tidak milih sampai timer habis = Skip saat Skip tersedia, suara
  hangus saat Skip cooldown. Cooldown hanya selesai setelah ada
  kandidat terpilih; seri/tidak ada kandidat membuat cooldown lanjut.
  Di Festival Desa voting tetap jalan tapi tidak ada yang digantung
  dan cooldown Skip/Selamatkan tidak berubah.
- **Pembelaan + Keputusan Eksekusi**: kandidat terpilih membela diri
  (default 60 detik, host atur 30–90), lalu desa voting **Gantung vs
  Selamatkan** (kandidat TIDAK ikut voting; Selamatkan menang hanya kalau
  suaranya melebihi Gantung; seri/tidak ada suara = Gantung). Kalau
  Selamatkan menang, eksekusi berikutnya Selamatkan cooldown. Veto
  Wali Kota 1x hanya muncul setelah hasil Gantung.
- **Kondisi menang Pihak Jahat (setting host)**: **Paritas** (default,
  Serigala menang saat jumlahnya sama dengan Warga) atau **Habisi
  Semua Good** (hardcore, Serigala menang hanya kalau tidak ada
  Pihak Baik yang hidup; Netral tidak menghalangi).
- **Voting seri → voting ulang (patch #2)**: voting siang seri (setelah
  suara Wali Kota ×2 dicoba) diadakan satu kali voting ulang, pilihan
  hanya kandidat yang seri, kandidat seri tidak ikut memilih, Skip
  tidak tersedia; masih seri = tidak ada yang dikeluarkan dan cooldown
  Skip lanjut. Kandidat eksekusi juga tidak ikut voting
  Gantung/Selamatkan.
- **Rename peran**: peran cub menjadi **Serigala Murka**, peran
  tanner menjadi **Badut**, peran mason menjadi **Saudara Rahasia**
  (hanya nama tampilan, skill sama).
- **13 event malam** (patch #3 nerf event): mode acak tiap malam
  mulai ronde 2 ada **50% peluang tanpa event** dan event yang sama
  tidak keluar dua malam beruntun (mode manual Narator bebas memilih
  apa pun, termasuk mengulang; Malam 1 tetap tanpa event). Isinya:
  Bulan Purnama, Kabut Tebal, **Gerhana Bulan** (Serigala termasuk
  Alpha convert & Peramal tidak beraksi; Pembunuh Berantai tetap
  beraksi), Anjing Desa Menggonggong, Badai Petir, Wabah,
  **Pasar Gelap** (bonus ramuan Penyihir hanya Pasar Gelap pertama
  se-game, tidak menumpuk; tanpa Penyihir Dokter selamatkan 2),
  Malam Sunyi, **Bulan Darah** (hasil terawangan Peramal
  ❓ Tidak jelas, bukan terbalik), **Festival Desa** (diskusi &
  voting tetap jalan dan hasilnya diumumkan, tapi tidak ada yang
  digantung), **Malam Bertabur Bintang** (Peramal & Penyihir Jahat
  cek 2 pemain), **Kabut Racun** (hanya Penyihir tidak beraksi,
  Dokter tetap bisa), **Gempa Bumi** (2 pemain acak tidak bisa
  voting).
- **Urutan langkah malam** (server + demo sama, patch #2): Peniru →
  Cupid → Kekasih (Malam 1 saja) → Serigala (pack vote) → Alpha →
  Fatamorgana → Penyihir Jahat → Peramal → Penyelidik → Wabah →
  Pembunuh Berantai → Penjaga → Dokter (selamatkan dari daftar korban;
  korban yang sudah dilindungi Penjaga tidak masuk daftar, dan daftar
  kosong tidak memakai cooldown Dokter) → Penyihir. Polisi bisa
  menembak siang maupun malam di luar urutan malam, termasuk saat
  voting ulang, pembelaan, dan keputusan eksekusi (menembak kandidat
  eksekusi membatalkan eksekusi; tidak bisa menembak di Ronde 1).
  Malam 1: Serigala belum saling tahu (buta, tidak melihat daftar
  pack). Nama pemain yang sedang beraksi tidak pernah ditampilkan —
  hanya Narator yang melihat aktornya di History. Fatamorgana
  sengaja misterius: pemain lain hanya melihat "Malam terasa aneh…
  sesuatu bergerak dalam gelap…" dan tidak tahu apakah skillnya
  dipakai malam itu atau tidak; hanya History Narator yang mencatat
  apakah Fatamorgana mengaktifkan pembalikan.
- **Veto Wali Kota**: setelah tally voting, Wali Kota memutuskan
  hukuman disetujui atau dibatalkan (kecuali Wali Kota sendiri yang
  jadi korban). Veto hanya 1x sepanjang game; suara Wali Kota
  dihitung dua hanya kalau voting seri (untuk memecah seri).
  Timer 20 detik = pengaman (fallback: setujui).
- **Kondisi menang baru**: Wabah menang kalau ≥90% pemain hidup selain Wabah
  terinfeksi; Pembunuh Berantai / Serigala Tunggal / Peniru / Penyintas
  menang sendirian kalau tersisa sendiri; Kekasih mengikuti kubu
  pasangan; Penyintas yang masih hidup ikut menang bersama kubu
  yang menang.

## Deploy — langkah 0 sampai 6

### 0. Siapkan akun

- GitHub (repo ini), Vercel, Railway. Semua tier gratis cukup
  untuk main bareng teman.

### 1. Deploy server dulu (Railway)

1. Di Railway: New Project → Deploy from GitHub repo → pilih repo ini.
2. Root Directory / service: `server`.
3. Variables (isi dari `server/.env.example`):
   - `PORT` — diisi otomatis Railway, jangan diisi manual.
   - `ROOM_TTL_MIN=30`
   - `MAX_ROOMS=200`
   - `MAX_PLAYERS_PER_ROOM=40`
4. Deploy. Catat domain-nya, contoh:
   `https://werewolf-server-abc123.up.railway.app`
5. Cek health: buka `https://<domain-railway>/health`
   — harus balas `{"ok":true,"rooms":0}`.

### 2. Hubungkan frontend ke server

Edit `client/config.js`:

```js
window.WS_URL = "wss://werewolf-server-abc123.up.railway.app";
```

Pakai `wss://`, bukan `https://`. **Jangan pakai `VITE_` /
`NEXT_PUBLIC_`**: client ini HTML statis, env build-time tidak
terbaca browser. Satu-satunya cara yang benar adalah file
`config.js` ini, yang dibaca `game.js` saat halaman dimuat.

### 3. Deploy frontend (Vercel)

1. Di Vercel: Add New Project → Import repo ini.
2. Root Directory: `client`. Framework Preset: **Other** (statis).
3. Deploy. Tidak ada env yang perlu diisi di Vercel.
   (`ROOM_TTL_MIN` tempatnya di Railway, bukan Vercel.)
4. (Opsional) Pasang domain Vercel di Cloudflare untuk
   anti-DDoS — Cloudflare gratis sudah cukup.

### 4. Uji go-live

1. Buka URL Vercel di HP, buat room, catat kodenya.
2. Buka URL yang sama di HP kedua / tab lain, join pakai kode.
3. Ulangi sampai 6 pemain, mulai game, cek malam → pagi →
   voting → hasil.
4. Cek `/health` di Railway: `rooms` harus 1 saat game jalan.

## Cara main (ringkas)

1. Host buat room, atur peran + timer, share kode ke grup WA.
2. Teman join pakai kode + nama, masuk lobby.
3. Host klik Mulai. Tiap pemain hanya melihat perannya sendiri.
4. Malam: giliran Cupid (malam 1) → Serigala → Alpha → Fatamorgana →
   Penyihir Jahat → Peramal → Penyelidik → Pembunuh Berantai →
   Dokter → Penjaga → Penyihir → Wabah. Satu event acak diumumkan tiap malam.
5. Pagi: pengumuman korban → diskusi (suara di luar) →
   voting → yang terbanyak dikeluarkan, perannya dibuka.
6. Ulangi sampai: Warga menang (semua tim Serigala habis),
   Serigala menang (jumlahnya sama dengan Warga), atau ada
   pemenang solo (Badut / Serigala Tunggal / sepasang kekasih).
   Saat game selesai, layar akhir menampilkan banner pemenang DAN
   mengungkap peran SEMUA pemain (nama + peran + badge kubu
   Pihak Baik / Pihak Jahat / Netral). Selama game berjalan peran
   tetap rahasia — server hanya mengirim daftar peran ke semua
   pemain setelah fase 'ended'.

## Troubleshooting

| Gejala | Kemungkinan penyebab |
| --- | --- |
| Client "Tidak bisa terhubung ke server" | `window.WS_URL` kosong / salah, atau pakai `https://` bukan `wss://` |
| Room tidak ketemu | Kode salah ketik (perhatikan huruf yang mirip), atau room sudah kedaluwarsa (>30 menit tanpa aktivitas) |
| Game tidak mulai | Pemain < 6 orang, atau total peran manual tidak pas |
| Timer terasa terlalu cepat/lambat | Host ubah di lobby sebelum mulai (5–60 detik per fase) |
| Terkena cooldown 1 menit | 5x join gagal berturut-turut (kode salah) — tunggu, lalu coba lagi |
| `/health` tidak balas | Service Railway belum jalan / belum deploy ulang setelah ubah env |

## Menjalankan lokal

```bash
cd server && npm install && npm start   # http://localhost:8080/health
# lalu buka client/index.html dan isi config.js dengan ws://localhost:8080
```
