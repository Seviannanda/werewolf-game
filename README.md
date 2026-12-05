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
- **15 peran**: Werewolf, Warga, Peramal, Dokter, Witch, Pemburu,
  Cupid, Wali Kota, Murid Peramal, Mason, Pengkhianat, Serigala Alpha,
  Lone Wolf, Lycan, Tanner. Semua efeknya jalan di server
  (lihat `server/server.js`).
- **Setting peran manual** di lobby: host atur jumlah tiap peran
  dengan +/−, atau pakai preset Klasik / Lengkap / Chaos.
  Centang manual mengikuti preset yang dipilih; kalau kamu ubah
  +/−, preset otomatis jadi Custom. Jumlah pemain 6–20
  (atau Custom untuk ketik sendiri). Warga mengisi sisa.
  Preset seimbang: peran khusus ikut bertambah kalau pemain
  bertambah, Warga tidak pernah mendominasi (contoh 20 pemain:
  Klasik 8 Warga, Lengkap 7 Warga, Chaos 3 Warga).
  Validasi: total harus pas, minimal 1 Werewolf.
- **Timer per fase, diatur Room Master, 5 detik – 1 menit**:
  Werewolf, Peramal, Dokter, Witch, Voting. Diskusi terpisah
  1–3 menit. Preset: Kilat / Normal / Santai.
- **Voting pack Werewolf (mayoritas)**: tiap malam, semua serigala
  hidup (Werewolf, Alpha, Lone Wolf — Pengkhianat tidak ikut) memberi
  vote 1 korban (2 korban saat Bulan Purnama) lewat picker dua langkah
  (pilih dulu, lalu ✅ Konfirmasi — bisa diubah sebelum semua vote
  masuk). Tally live hanya terlihat di dalam pack. Suara terbanyak
  menang; kalau semua serigala sudah vote langsung dihitung, kalau
  timer habis dihitung vote yang sudah masuk. Seri = diundi acak di antara yang seri — Narator tidak memutuskan
  siapa yang dimakan.
- **Mode Narator (slot terpisah)**: di Lobby (⚙️ Pengaturan Room
  Master), centang "🎙️ Mode Narator — Berperan sebagai Narator" —
  pembuat room jadi Narator,
  bukan pemain: tidak dihitung di slot 6–20, tidak dapat peran, tidak
  bisa mati / vote. Narator melihat dashboard semua peran, tally vote
  pack, dan tally voting siang. Narator yang klik tombol **▶ Lanjut**
  untuk memajukan fase (Event → Malam → Pagi → Diskusi → Voting →
  Hasil → Ronde berikut), dengan naskah yang disarankan tiap fase untuk
  dibacakan di WA call / Discord. Mode Narator juga ada di Mode Demo:
  centang di Lobby demo, semua pemain jadi bot, dan Narator menguji
  sendiri alur Lanjut + event. Event tiap ronde bisa **Random**
  (diundi otomatis) atau **Manual** (Narator memilih 1 dari 8 event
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
  tidak pernah menerima field ini): vote pack Werewolf (siapa vote
  siapa, tally, hasil mayoritas / undian seri), Witch (heal / racun),
  Peramal (siapa dicek, hasilnya), Dokter, Cupid, Alpha, Pemburu,
  event (manual / acak), korban pagi, dan voting siang (siapa vote
  siapa, total, abstain). Tiap ronde ada kalimat cerita siap baca
  yang disarankan, dengan tombol **📋 Salin naskah** (copy untuk
  WA / Discord) dan **📢 Umumkan ke desa** (kirim sebagai pengumuman
  Narator berbadge emas). History tercatat di Mode Demo (aksi bot)
  maupun multiplayer (aksi pemain asli, dari server).
- **Anti-bot ringan (0 KB di HP)**: kode room + rate limit
  (maks 5x join gagal → cooldown 1 menit) + rate limit pesan
  (30 pesan / 10 detik) + Cloudflare di depan. Tanpa CAPTCHA
  gambar, tanpa video call, tanpa avatar 3D.
- **Room Master & reconnect**: kalau host putus, host pindah ke
  pemain hidup tertua yang masih terhubung. Pemain putus bisa
  reconnect dengan nama + kode yang sama, peran dipertahankan.
  Room kosong dihapus setelah `ROOM_TTL_MIN` (default 30 menit).
- **Mode Demo**: di client, main sendiri lawan bot tanpa server — masuk lobby dulu untuk atur jumlah pemain (6–20), peran, dan timer, baru klik Mulai Demo. Mode Narator bisa dicentang di lobby demo juga — host jadi Narator (slot terpisah, tidak dapat peran), semua pemain diisi bot, dan Narator mengendalikan Lanjut + event (Random/Manual) dari Panel Narator, persis seperti di multiplayer.
- **Room (ruang tunggu)**: setelah host selesai atur setting, semua pemain masuk Room — kartu pemain dalam grid (bukan daftar memanjang), masing-masing harus menekan **Siap**, dan ada penjelasan **Tentang Role** (15 peran) + **Event Malam** (8 event) supaya pemain baru tidak bingung. Tombol Bagi Peran baru aktif kalau semua sudah Siap; lalu ada animasi bagi kartu (tiap kartu berubah jadi "?"). Setelah itu tiap pemain **membalik kartunya sendiri** untuk melihat perannya — kartu pemain lain terkunci dan tidak pernah menampilkan peran mereka, server pun hanya mengirim peranmu sendiri. Kalau sudah melihat peranmu, host menekan **▶ Main** dan Ronde 1 dimulai.
- **Game ringkas**: layar game berupa grid kotak pemain (bukan daftar memanjang) — **hijau = hidup, merah = mati**. Peranmu menempel di kotakmu sendiri: ketuk kotaknya untuk membalik kartu (animasi koin berputar) dan melihat peranmu lagi. Header besar hanya di homepage; di Lobby / Room / Game hanya ada header kecil 🐺 Werewolf di pojok kiri atas.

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
   - `MAX_PLAYERS_PER_ROOM=20`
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
4. Malam: giliran Cupid (malam 1) → Werewolf → Alpha → Witch →
   Peramal → Dokter. Satu event acak diumumkan tiap malam.
5. Pagi: pengumuman korban → diskusi (suara di luar) →
   voting → yang terbanyak dikeluarkan, perannya dibuka.
6. Ulangi sampai: Warga menang (semua tim Werewolf habis),
   Werewolf menang (jumlahnya sama dengan Warga), atau ada
   pemenang solo (Tanner / Lone Wolf / sepasang kekasih).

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

## Biaya (perkiraan, tier gratis)

- Vercel Hobby: gratis, bandwidth 100 GB/bulan.
- Railway: trial $5, setelah itu pay-as-you-go; server ini
  kecil (satu proses Node, state di memori) — untuk game
  sesekali bersama teman, biayanya mendekati nol.
- Cloudflare: gratis.
