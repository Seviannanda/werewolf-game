// Isi alamat server WebSocket (Railway) setelah deploy.
// Contoh: window.WS_URL = "wss://werewolf-server-abc123.up.railway.app";
// JANGAN pakai VITE_ / NEXT_PUBLIC_ di sini: client ini HTML statis,
// env build-time tidak terbaca oleh browser. Satu-satunya cara yang benar
// adalah file ini, yang dibaca game.js saat halaman dimuat.
window.WS_URL = "wss://werewolf-game-production-84df7c20.up.railway.app";
