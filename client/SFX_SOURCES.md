# SFX Werewolf — sumber & lisensi

Semua file di `client/sfx/` diunduh dari **Mixkit** (https://mixkit.co),
di bawah **Mixkit License**: gratis diunduh dan dipakai untuk proyek
pribadi maupun komersial, tanpa atribusi wajib. Setiap file dipotong
maksimal 3 detik, fade-out 0,5 detik, dan di-encode ulang ke MP3 mono
22,05 kHz 80 kbps supaya ringan (total semua file ±240 KB).

| File | Dipakai saat | Sumber Mixkit | Durasi | Ukuran |
|---|---|---|---|---|
| `night.mp3` | Masuk fase malam tiap ronde — jangkrik, sangat pelan | "Night crickets near the swamp" (id 1782) | 2,0 dtk | 21 KB |
| `howl.mp3` | Giliran Serigala | "Wolf howling" (id 1775) | 3,0 dtk | 31 KB |
| `attack.mp3` | Pagi ada korban (serangan Serigala) | "Wolf attack" (id 1773) | 1,5 dtk | 16 KB |
| `heartbeat.mp3` | Giliran Dokter / Penjaga | "Human single heart beat" (id 490) | 1,1 dtk | 12 KB |
| `potion.mp3` | Giliran Penyihir | "Magic bubbles spell" (id 2999) | 1,7 dtk | 18 KB |
| `chime.mp3` | Giliran Peramal / Penyihir Jahat | "Crystal chime" (id 3108) | 2,0 dtk | 21 KB |
| `gunshot.mp3` | Polisi / Pemburu menembak | "Game gun shot" (id 1662) | 1,9 dtk | 20 KB |
| `bell-vote.mp3` | Voting dimulai | "Bell notification" (id 933) | 1,5 dtk | 16 KB |
| `bell-discuss.mp3` | Diskusi dimulai | "Attention bell ding" (id 586) | 1,5 dtk | 16 KB |
| `win.mp3` | Game selesai — kubumu menang | "Winning chimes" (id 2015) | 2,6 dtk | 27 KB |
| `lose.mp3` | Game selesai — kubumu kalah | "Losing piano" (id 2024) | 2,7 dtk | 27 KB |
| `shimmer.mp3` | Fatamorgana mengaktifkan pembalikan — HANYA didengar pemain Fatamorgana itu sendiri (misterius, pemain lain tidak mendengar apa-apa) | "Magic glitter or particles" (id 2352) | 2,0 dtk | 21 KB |

URL preview asli: `https://assets.mixkit.co/active_storage/sfx/<id>/<id>-preview.mp3`

## Aturan main SFX di game

- Volume default 0,25 (pelan), malam/jangkrik 0,15, shimmer 0,20.
- Preload hanya setelah interaksi pertama user (browser memblokir
  autoplay); bunyi 1x per fase/langkah, tidak pernah looping, tidak
  pernah barengan.
- Tombol 🔊/🔇 di kanan atas; pilihan mute disimpan di `localStorage`
  (`ww_sfx_muted`).
- Peran tanpa SFX khusus (Peniru, Cupid, Kekasih, Alpha, Penyelidik,
  Pembunuh Berantai, Wabah) sengaja tidak berbunyi — lebih baik diam
  daripada bunyi yang salah.
