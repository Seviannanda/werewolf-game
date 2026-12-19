// Werewolf multiplayer — server WebSocket ringan.
// Node.js + ws. Tanpa database, tanpa framework berat.
// Semua state game ada di memori (Map). Room dihapus setelah ROOM_TTL_MIN
// tanpa aktivitas. Pesan JSON kecil (~60 byte untuk pesan umum).
// Jalankan: npm install && npm start   (PORT diisi Railway otomatis)
'use strict';
const http = require('http');
const { WebSocketServer } = require('ws');

const PORT = Number(process.env.PORT || 8080);
const ROOM_TTL_MIN = Number(process.env.ROOM_TTL_MIN || 30);
const MAX_ROOMS = Number(process.env.MAX_ROOMS || 200);
const MAX_PLAYERS = Number(process.env.MAX_PLAYERS_PER_ROOM || 40);
const CODE_LEN = 4;
const CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // tanpa I, O, 0, 1, L

// ---- Peran (15) ----
// team: 'wolf' | 'village' | 'solo' | 'lovers'
// night: urutan aksi malam. null = tidak ada aksi malam.
const ROLES = {
  // team: 'wolf' = Pihak Jahat | 'village' = Pihak Baik | 'solo'/'neutral' = Netral
  // night: kunci langkah malam. null = tidak ada aksi malam (atau aksi kapan saja, cth. Sheriff).
  werewolf:     { name: 'Serigala',        team: 'wolf',    night: 'werewolf', max: 8,  desc: 'Tiap malam pilih 1 korban bersama pack (voting mayoritas). Malam 1 belum saling tahu.' },
  villager:     { name: 'Warga',           team: 'village', night: null,       max: 40, desc: 'Tanpa kekuatan. Menang lewat diskusi dan voting.' },
  seer:         { name: 'Peramal',         team: 'village', night: 'seer',     max: 1,  desc: 'Tiap malam cek 1 pemain: kubunya Pihak Baik / Pihak Jahat / Netral. Mayor langsung teridentifikasi.' },
  doctor:       { name: 'Dokter',          team: 'village', night: 'doctor',   max: 1,  desc: 'Moderator membisikkan daftar korban malam itu; Dokter pilih 1 nama untuk diselamatkan. Hanya bisa menyelamatkan 1 orang per 2 malam.' },
  guardian:     { name: 'Penjaga',         team: 'village', night: 'guardian', max: 1,  desc: 'Lindungi 1 pemain dari serangan malam. Tidak boleh melindungi pemain yang sama 2 malam berturut-turut. Malam 1 diberi tahu siapa Mayor.' },
  witch:        { name: 'Penyihir',        team: 'village', night: 'witch',    max: 1,  desc: 'Pilih salah satu per malam: 1 racun ATAU 1 ramuan bangkit (max 3 ronde lalu, tidak bisa bangkitkan Peramal). Event Pasar Gelap: ramuan ke-3 tukar nyawa.' },
  hunter:       { name: 'Pemburu',         team: 'village', night: null,       max: 1,  desc: 'Saat mati, langsung menembak 1 pemain lain.' },
  cupid:        { name: 'Cupid',           team: 'village', night: 'cupid',    max: 1,  desc: 'Malam pertama: jodohkan 2 pemain jadi sepasang kekasih. Ikatan aktif mulai Malam 2.' },
  lover:        { name: 'Kekasih',         team: 'neutral', night: 'lover',    max: 1,  desc: 'Malam pertama: pilih 1 pemain jadi pasangan. Kalau pasangan mati, ikut mati. Menang mengikuti kubu pasangan.' },
  mayor:        { name: 'Wali Kota',       team: 'village', night: null,       max: 1,  desc: 'Suara dihitung dua hanya saat voting seri. Veto hukuman gantung 1x sepanjang game.' },
  apprentice:   { name: 'Murid Peramal',   team: 'village', night: null,       max: 1,  desc: 'Murid Peramal — jadi Peramal kalau Peramal mati.' },
  mason:        { name: 'Saudara Rahasia', team: 'village', night: null,       max: 3,  desc: 'Saling tahu sesama Saudara Rahasia sejak awal.' },
  traitor:      { name: 'Pengkhianat',     team: 'wolf',    night: null,       max: 1,  desc: 'Terbaca Pihak Jahat saat diterawang. Tahu 1 Serigala mulai Malam 2, mengacaukan diskusi. Tidak ikut membunuh.' },
  alpha:        { name: 'Alpha',           team: 'wolf',    night: 'alpha',    max: 1,  desc: 'Sekali sepanjang game, mulai Malam 2: ubah 1 warga jadi Serigala. Terbaca Pihak Jahat saat diterawang.' },
  lone:         { name: 'Serigala Tunggal', team: 'solo',   night: 'werewolf', max: 1,  desc: 'Berburu bersama pack, tapi menang hanya kalau tersisa sendirian. Terbaca Pihak Jahat saat diterawang.' },
  cub:          { name: 'Serigala Murka',  team: 'wolf',    night: 'werewolf', max: 1,  desc: 'Ikut membunuh bersama Serigala. Kalau digantung atau ditembak Polisi, pack murka: malam berikut bunuh 2.' },
  lycan:        { name: 'Lycan',           team: 'village', night: null,       max: 1,  desc: 'Warga biasa, tapi di mata Peramal selalu terbaca Pihak Baik.' },
  tanner:       { name: 'Badut',           team: 'solo',    night: null,       max: 1,  desc: 'Menang sendirian kalau dikeluarkan lewat voting. Dia memang pengen digantung — jangan kasih dia menang.' },
  sheriff:      { name: 'Polisi',          team: 'village', night: null,       max: 1,  desc: 'Bisa menembak kapan saja (2 peluru se-game). Tidak bisa menembak di Ronde 1. Kalau salah menembak Pihak Baik, Polisi ikut mati.' },
  investigator: { name: 'Penyelidik',      team: 'village', night: 'investigator', max: 1, desc: 'Kunjungi 1 rumah tiap malam, dapat petunjuk barang samar. Rumah Serigala/Alpha/Pembunuh Berantai: tidak ada barang.' },
  castor:       { name: 'Castor',          team: 'village', night: null,       max: 1,  desc: 'Saudara baik Divided Sibling. Tahu siapa Pollux, kebal serangan Serigala.' },
  pollux:       { name: 'Pollux',          team: 'wolf',    night: null,       max: 1,  desc: 'Saudara jahat Divided Sibling. Tahu siapa Castor. Tidak ikut membunuh.' },
  mirage:       { name: 'Fatamorgana',     team: 'wolf',    night: 'mirage',   max: 1,  desc: 'Aktifkan untuk membalik SEMUA hasil terawangan Peramal malam ini. Tiap 2 malam, tanpa batas pemakaian. Tidak ikut membunuh.' },
  sorcerer:     { name: 'Penyihir Jahat',  team: 'wolf',    night: 'sorcerer', max: 1,  desc: 'Peramal kubu jahat: mencari Peramal. Hasilnya hanya "Peramal" atau "Bukan Peramal". Tidak ikut membunuh.' },
  doppel:       { name: 'Peniru',          team: 'neutral', night: 'doppel',   max: 1,  desc: 'Malam 1 pilih 1 pemain untuk ditiru. Sebelum berubah terbaca Netral. Kalau target mati, berubah jadi perannya setelah hidup 1 malam lagi.' },
  serial:       { name: 'Pembunuh Berantai', team: 'neutral', night: 'serial', max: 1,  desc: 'Bunuh 1 pemain tiap 2 malam (cooldown 1 malam). Kebal serangan Serigala, tapi BISA diracun Penyihir. Terbaca Netral.' },
  blight:       { name: 'Wabah',           team: 'neutral', night: 'blight',   max: 1,  desc: 'Tulari 1 pemain tiap 2 malam. Menang otomatis kalau 90% pemain hidup selain Wabah terinfeksi.' },
  survivor:     { name: 'Penyintas',       team: 'neutral', night: null,       max: 1,  desc: 'Punya 2 lapis perisai otomatis saat diserang. Menang bersama Pihak Baik/Pihak Jahat selama masih hidup di akhir.' },
};
const WOLF_ROLES = ['werewolf', 'alpha', 'lone', 'cub']; // peran yang ikut memilih korban (voting pack)
const WOLF_TEAM = Object.keys(ROLES).filter(k => ROLES[k].team === 'wolf');
// Urutan langkah malam (server + demo harus sama, patch #2 2026-12-13):
// Peniru -> Cupid -> Kekasih -> Serigala -> Alpha -> Fatamorgana ->
// Penyihir Jahat -> Peramal -> Penyelidik -> Wabah -> Pembunuh Berantai ->
// Penjaga -> Dokter -> Penyihir. Pembunuh Berantai jadi pembunuh terakhir,
// tapi Penjaga/Dokter/Penyihir masih bisa melawan korbannya malam itu juga.
const NIGHT_ORDER = ['doppel', 'cupid', 'lover', 'werewolf', 'alpha', 'mirage', 'sorcerer', 'seer', 'investigator', 'blight', 'serial', 'guardian', 'doctor', 'witch'];
// Kubu efektif untuk hitung menang: Lover mengikuti kubu pasangannya.
function effectiveTeam(room, p) {
  if (!p || !p.role) return null;
  if (p.role === 'lover' && p.loverId) { const q = room.players.get(p.loverId); if (q && q.role) return ROLES[q.role].team; }
  return ROLES[p.role].team;
}
// Kubu yang dibaca Peramal (revisi 2026-12-05):
// Alpha, Traitor & Lone Wolf terbaca Bad; Lycan terbaca Good;
// Serial Killer & Doppelgänger (sebelum berubah) terbaca Neutral;
// Mayor teridentifikasi langsung sebagai "Mayor". Lover mengikuti
// kubu pasangan. Win condition Lone Wolf tetap solo — hanya hasil
// terawangannya yang Bad.
function factionOf(room, p) {
  if (!p || !p.role) return 'neutral';
  if (p.role === 'mayor') return 'Mayor';
  if (p.role === 'lone') return 'bad'; // tim solo, tapi terbaca Bad Side
  if (p.role === 'lycan') return 'good';
  if (p.role === 'serial') return 'neutral';
  if (p.role === 'doppel') return p.copied ? factionOf(room, { role: p.copiedRole }) : 'neutral';
  if (p.role === 'lover' && p.loverId) { const q = room.players.get(p.loverId); if (q) { const f = factionOf(room, q); return f === 'Mayor' ? 'good' : f; } return 'neutral'; }
  const t = ROLES[p.role].team;
  return t === 'village' ? 'good' : t === 'wolf' ? 'bad' : 'neutral';
}
const FACTION_LABEL = { good: 'Pihak Baik', bad: 'Pihak Jahat', neutral: 'Netral', Mayor: 'Mayor', unclear: '❓ Tidak jelas' };

// ---- Event malam (13; patch #3: mode acak 50% tanpa event, tidak beruntun sama) ----
const EVENTS = {
  bulan_purnama: { name: 'Bulan Purnama', desc: 'Serigala bisa pilih 2 korban malam ini.' },
  kabut:         { name: 'Kabut Tebal',   desc: 'Voting besok anonim: rekap hanya total suara.' },
  gerhana:       { name: 'Gerhana Bulan', desc: 'Serigala dan Peramal tidak beraksi malam ini.' },
  anjing:        { name: 'Anjing Desa Menggonggong', desc: 'Tim 1 pemain acak terungkap besok pagi.' },
  badai:         { name: 'Badai Petir',   desc: 'Semua aksi malam gagal malam ini.' },
  wabah:         { name: 'Wabah',         desc: '1 pemain acak tidak bisa voting besok.' },
  pasar:         { name: 'Pasar Gelap',   desc: 'Pasar Gelap pertama: Penyihir dapat ramuan ke-3 (tukar nyawa) + 1 revive + 1 racun (tidak menumpuk di Pasar Gelap berikutnya). Kalau tidak ada Penyihir, Dokter bisa lindungi 2 pemain.' },
  sunyi:         { name: 'Malam Sunyi',   desc: 'Serigala istirahat: tidak ada serangan malam ini.' },
  darah:         { name: 'Bulan Darah',   desc: 'Hasil terawangan Peramal tidak jelas malam ini (❓ Tidak jelas, bukan info terbalik).' },
  festival:      { name: 'Festival Desa', desc: 'Besok diskusi & voting tetap jalan dan hasilnya diumumkan, tapi tidak ada yang digantung — festival melindungi kandidat terpilih.' },
  bintang:       { name: 'Malam Bertabur Bintang', desc: 'Peramal dan Penyihir Jahat bisa cek 2 pemain malam ini.' },
  racun:         { name: 'Kabut Racun',   desc: 'Penyihir tidak bisa beraksi malam ini. Dokter tetap bisa menyelamatkan.' },
  gempa:         { name: 'Gempa Bumi',    desc: '2 pemain acak tidak bisa voting besok.' },
};
// ---- Naskah Narator: dibacakan tiap fase (WA / Discord call) ----
const NARRATION = {
  lobby: 'Selamat datang di desa! Semua pemain sudah berkumpul — Narator akan membagikan peran.',
  room: 'Peran akan segera dibagikan. Semua pemain tekan Siap, lalu balik kartumu sendiri.',
  reveal: 'Peran sudah dibagikan. Hafalkan peranmu, jangan sampai ketahuan tetanggamu.',
  event: 'Malam ini ada event spesial. Narator memilih event malam ini.',
  night_cupid: 'Malam telah tiba. Cupid, bangunlah dan jodohkan dua hati dalam gelap.',
  night_werewolf: 'Malam telah tiba, para Serigala bangunlah dan pilih mangsamu. Voting pack — suara terbanyak yang menang.',
  night_alpha: 'Alpha mengintai dalam gelap. Sekali sepanjang game, dia bisa mengubah seorang warga.',
  night_witch: 'Penyihir meracik ramuannya dalam diam. Ramuan bangkit untuk yang mati, racun untuk membunuh.',
  night_seer: 'Peramal menerawang dalam gelap. Satu nama dibisikkan — kubunya Pihak Baik, Pihak Jahat, atau Netral?',
  night_doctor: 'Dokter menerima bisikan daftar korban malam ini. Satu nama bisa dia selamatkan.',
  night_guardian: 'Penjaga berjaga malam ini. Satu nyawa bisa dia lindungi dari serangan.',
  night_doppel: 'Malam pertama. Peniru memilih seseorang untuk ditiru dalam gelap.',
  night_lover: 'Malam pertama. Kekasih memilih seseorang untuk dijadikan pasangan.',
  // Fatamorgana itu RAHASIA: naskah ini dibacakan Narator ke semua pemain,
  // jadi TIDAK BOLEH menyebut Fatamorgana — pemain tidak boleh tahu apakah
  // skillnya dipakai malam ini atau tidak. Hanya History Narator yang
  // mencatat apakah Fatamorgana mengaktifkan pembalikan.
  night_mirage: 'Malam terasa aneh… sesuatu bergerak dalam gelap.',
  night_sorcerer: 'Penyihir Jahat mencari dalam gelap — siapa di antara kalian yang Peramal?',
  night_investigator: 'Penyelidik mengunjungi sebuah rumah malam ini, mencari petunjuk.',
  night_serial: 'Seseorang bergerak dalam gelap… Pembunuh Berantai memilih mangsanya.',
  night_blight: 'Wabah merayap dalam diam — satu lagi terinfeksi malam ini.',
  morning: 'Fajar menyingsing… ada yang tidak bangun pagi ini. Desa berkumpul dan mendengarkan kabar semalam.',
  discussion: 'Siang hari. Desa berdiskusi — siapa yang mencurigakan semalam? Bicaralah sebelum voting.',
  voting: 'Waktunya voting. Tunjuk siapa yang kalian curigai sebagai Serigala — atau pilih Skip kalau desa belum yakin.',
  runoff: 'Voting seri! Desa voting ulang — pilih di antara kandidat yang seri. Kandidat yang seri tidak ikut memilih.',
  defense: 'Kandidat terpilih diberi kesempatan membela diri. Dengarkan baik-baik sebelum desa memutuskan.',
  execution: 'Desa memutuskan: Gantung atau Selamatkan? Suara terbanyak yang menentukan.',
  tally: 'Suara sedang dihitung. Siapa yang akan dikeluarkan desa hari ini?',
  ended: 'Game selesai. Narator mengumumkan pemenangnya.',
};
const EVENT_KEYS = Object.keys(EVENTS);

function wolfCountFor(n) { return n >= 37 ? 8 : n >= 33 ? 7 : n >= 27 ? 6 : n >= 21 ? 5 : n >= 17 ? 4 : n >= 13 ? 3 : 2; }
// Distribusi preset yang diskalakan ke jumlah pemain (6–40).
// Harus sama dengan presetCounts() di client/game.js.
// Prinsip: peran khusus ikut bertambah seiring pemain bertambah, Warga hanya
// pengisi sisa dan tidak pernah mendominasi (Klasik ~30-40%, Lengkap
// ~20-35%, Chaos ~12-25%; selalu minimal 2 Warga).
function presetCounts(preset, n) {
  n = Math.min(40, Math.max(6, Number(n) || 8));
  let c;
  if (preset === 'lengkap') {
    c = { werewolf: wolfCountFor(n), seer: 1, doctor: 1 };
    if (n >= 7) c.witch = 1;
    if (n >= 8) c.guardian = 1;
    if (n >= 9) c.hunter = 1;
    if (n >= 10) c.cupid = 1;
    if (n >= 11) c.mayor = 1;
    if (n >= 12) c.investigator = 1;
    if (n >= 13) c.apprentice = 1;
    if (n >= 14) c.mason = 1;
    if (n >= 15) c.sheriff = 1;
    if (n >= 16) c.mason = 2;
    if (n >= 18) { c.castor = 1; c.pollux = 1; }
    if (n >= 19) c.survivor = 1;
    if (n >= 21) c.lover = 1;
    if (n >= 24) c.mason = 3;
    if (n >= 26) c.doppel = 1;
    if (n >= 30) c.serial = 1;
    if (n >= 34) c.blight = 1;
    if (n >= 38) c.lone = 1;
  } else if (preset === 'chaos') {
    c = { werewolf: wolfCountFor(n), seer: 1, doctor: 1 };
    if (n >= 7) c.witch = 1;
    if (n >= 8) c.tanner = 1;
    if (n >= 9) c.hunter = 1;
    if (n >= 10) c.cupid = 1;
    if (n >= 11) c.traitor = 1;
    if (n >= 12) c.lycan = 1;
    if (n >= 13) c.apprentice = 1;
    if (n >= 14) { c.alpha = 1; c.werewolf = Math.max(1, c.werewolf - 1); }
    if (n >= 15) c.mason = 1;
    if (n >= 15) c.sheriff = 1;
    if (n >= 16) c.lone = 1;
    if (n >= 16) c.cub = 1;
    if (n >= 17) c.mason = 2;
    if (n >= 17) c.mirage = 1;
    if (n >= 17) c.sorcerer = 1;
    if (n >= 18) c.guardian = 1;
    if (n >= 18) c.serial = 1;
    if (n >= 18) c.mayor = 1;
    if (n >= 19) c.blight = 1;
    if (n >= 19) c.doppel = 1;
    if (n >= 19) c.investigator = 1;
    if (n >= 20) c.lover = 1;
    if (n >= 20) c.survivor = 1;
    if (n >= 22) { c.castor = 1; c.pollux = 1; }
  } else {
    // Klasik: hanya peran inti desa, tapi tetap bertambah seiring pemain.
    c = { werewolf: wolfCountFor(n), seer: 1, doctor: 1 };
    if (n >= 7) c.witch = 1;
    if (n >= 8) c.hunter = 1;
    if (n >= 10) c.mayor = 1;
    if (n >= 12) c.guardian = 1;
    if (n >= 14) c.apprentice = 1;
    if (n >= 15) c.mason = 1;
    if (n >= 16) c.sheriff = 1;
    if (n >= 17) c.mason = 2;
    if (n >= 21) c.cupid = 1;
    if (n >= 22) c.investigator = 1;
    if (n >= 24) c.mason = 3;
    if (n >= 26) c.lover = 1;
    if (n >= 28) c.survivor = 1;
    if (n >= 30) { c.castor = 1; c.pollux = 1; }
  }
  // Jaga minimal 2 Warga: pangkas peran paling tidak penting dulu.
  const specials = Object.entries(c).reduce((a, [, v]) => a + (v || 0), 0);
  if (n - specials < 2) {
    // Pangkas peran utilitas desa dulu (Saudara Rahasia, Polisi, …) supaya peran
    // eksotis khas tiap preset (Serigala Tunggal, Serigala Murka, Fatamorgana, Wabah, Peniru, …)
    // tetap ada walau pemain 40 — Warga minimal 2 selalu dijaga.
    const trim = ['mason', 'sheriff', 'apprentice', 'guardian', 'mayor', 'cupid', 'hunter', 'tanner', 'lycan', 'traitor', 'witch', 'investigator', 'survivor', 'lover', 'doppel', 'blight', 'sorcerer', 'mirage', 'cub', 'lone', 'serial'];
    let over = specials - (n - 2);
    for (const r of trim) { while (over > 0 && (c[r] || 0) > 0) { c[r]--; over--; } if (over <= 0) break; }
  }
  return c;
}
const DEFAULT_TIMERS = { doppel: 20, cupid: 20, lover: 20, werewolf: 30, alpha: 20, mirage: 20, sorcerer: 20, seer: 20, investigator: 20, serial: 20, doctor: 20, guardian: 20, witch: 20, blight: 20, voting: 30, discussion: 120, defense: 60 };
const TIMER_MIN = 5, TIMER_MAX = 60; // voting & aksi malam: 5 detik - 1 menit
const DISCUSS_MIN = 60, DISCUSS_MAX = 300; // diskusi 1–5 menit (patch 2026-12-13)
const DEFENSE_MIN = 30, DEFENSE_MAX = 90;

const rooms = new Map(); // code -> room
const failedJoins = new Map(); // ip -> {count, until} — anti-bot ringan
let idSeq = 1;

function uid() { return 'p' + (idSeq++) + '_' + Math.random().toString(36).slice(2, 8); }
function makeCode() {
  let c = '';
  do { c = Array.from({ length: CODE_LEN }, () => CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)]).join(''); }
  while (rooms.has(c));
  return c;
}
function clamp(n, lo, hi) { n = Number(n); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : lo; }
function shuffle(a) { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
function now() { return Date.now(); }
function alivePlayers(room) { return [...room.players.values()].filter(p => p.alive); }
function wolfSide(room) { return alivePlayers(room).filter(p => ROLES[p.role].team === 'wolf'); }
function villageSide(room) { return alivePlayers(room).filter(p => ROLES[p.role].team === 'village'); }
function send(ws, obj) { try { if (ws.readyState === 1) ws.send(JSON.stringify(obj)); } catch (_) {} }
function broadcast(room, obj, exceptId) {
  for (const p of room.players.values()) if (p.ws && p.id !== exceptId) send(p.ws, obj);
}
function publicPlayer(p) { return { id: p.id, name: p.name, alive: p.alive, connected: !!p.ws, isHost: !!p.isHost, ready: !!p.ready }; }
function isWolfTeam(p) { return p && ROLES[p.role] && ROLES[p.role].team === 'wolf'; }
function isWolfVoter(p) { return p && WOLF_ROLES.includes(p.role); }
// Tally vote pack Werewolf: hanya untuk tim Werewolf + Narator.
function wolfTallyFor(room) {
  const n = room.night;
  if (!n || !n.wolfVotes) return null;
  const ro = n.wolfRunoff || null;
  const votes = ro ? (ro.votes || {}) : n.wolfVotes;
  const counts = {};
  for (const ids of Object.values(votes)) for (const id of ids) counts[id] = (counts[id] || 0) + 1;
  const aliveWolves = alivePlayers(room).filter(isWolfVoter);
  const votedNames = Object.keys(votes).map(id => { const p = room.players.get(id); return p ? p.name : id; });
  return { counts, voted: votedNames, votedCount: Object.keys(votes).length, total: aliveWolves.length,
    need: ro ? 1 : (room.event === 'bulan_purnama' || room.enraged) ? 2 : 1,
    runoff: !!ro,
    runoffCandidates: ro ? ro.candidates.map(id => ({ id, name: pname(room, id) })) : null };
}
function narrScriptFor(room) {
  if (room.phase === 'night' && room.nightStep) return NARRATION['night_' + room.nightStep] || NARRATION.night_werewolf;
  return NARRATION[room.phase] || '';
}
// State yang boleh dilihat tiap pemain: perannya sendiri disembunyikan dari orang lain.
// Narator (me.isNarrator) melihat SEMUA peran lewat allRoles, tapi dia
// bukan pemain: tidak masuk daftar players, tidak bisa vote / beraksi.
// Saat game SELESAI (phase 'ended'), allRoles dikirim ke SEMUA pemain —
// layar akhir mengungkap semua peran (bug 2026-12-06: layar akhir
// membaca s.players yang tidak pernah berisi role, jadi selalu '?').
function voteProgressFor(room) {
  if (room.phase === 'voting') {
    const eligible = alivePlayers(room).filter(p => !isBlockedVoter(room, p));
    return { voted: eligible.filter(p => room.votes && room.votes[p.id]).length, total: eligible.length };
  }
  if (room.phase === 'runoff' && room.runoff) {
    const eligible = runoffEligible(room);
    return { voted: eligible.filter(p => room.runoff.votes && room.runoff.votes[p.id]).length, total: eligible.length };
  }
  return null;
}
function myVoteFor(room, me) {
  if (!me) return null;
  const v = room.phase === 'runoff' ? (room.runoff && room.runoff.votes ? room.runoff.votes[me.id] : null) : (room.votes ? room.votes[me.id] : null);
  if (!v) return null;
  return v.skip || v.abstain ? 'skip' : (v.targetId || null);
}
function stateFor(room, me, narr) {
  const isNarr = !!narr;
  const ended = room.phase === 'ended';
  const canSeeWolf = isNarr || (isWolfTeam(me) && me.role !== 'traitor'); // Pengkhianat hanya tahu 1 Serigala (nerf 2026-12-06), jadi tidak lihat tally pack.
  return {
    type: 'state', code: room.code, phase: room.phase, round: room.round,
    event: room.event, eventName: room.event ? EVENTS[room.event].name : null,
    timerEndsAt: room.timerEndsAt, timerLabel: room.timerLabel,
    narrator: room.narrator ? { name: room.narrator.name, connected: !!room.narrator.ws } : null,
    narrScript: narrScriptFor(room),
    players: [...room.players.values()].map(publicPlayer),
    me: isNarr ? { id: narr.id, name: narr.name, role: null, roleName: 'Narator', roleDesc: 'Pengendali game — klik Lanjut, pilih event, dan bacakan naskah.', alive: true, isHost: true, isNarrator: true, lovers: [], masons: [], wolves: [], witchPotions: null }
      : me ? { id: me.id, name: me.name, role: me.role, roleName: me.role ? ROLES[me.role].name : null, roleDesc: me.role ? ROLES[me.role].desc : null, alive: me.alive, isHost: !!me.isHost, isNarrator: false, voted: room.phase === 'runoff' ? !!(room.runoff && room.runoff.votes && room.runoff.votes[me.id]) : !!(room.votes && room.votes[me.id]), myVote: myVoteFor(room, me), lovers: me.loverId ? [me.loverId] : [], masons: me.role === 'mason' ? alivePlayers(room).filter(x => x.role === 'mason' && x.id !== me.id).map(x => x.name) : [], wolves: (me.role && WOLF_ROLES.includes(me.role)) || isWolfTeam(me) ? (room.round === 1 ? [] : me.role === 'traitor' ? alivePlayers(room).filter(x => WOLF_ROLES.includes(x.role)).slice(0, 1).map(x => ({ id: x.id, name: x.name, role: x.role })) : alivePlayers(room).filter(x => WOLF_ROLES.includes(x.role)).map(x => ({ id: x.id, name: x.name, role: x.role }))) : [], witchPotions: me.role === 'witch' ? me.potions : null,
        // Info privat per peran (hanya pemiliknya yang menerima field ini):
        guardianMayor: me.role === 'guardian' ? ((alivePlayers(room).find(x => x.role === 'mayor') || {}).name || null) : null,
        sibling: (me.role === 'castor' || me.role === 'pollux') && me.siblingId ? pname(room, me.siblingId) : null,
        bullets: me.role === 'sheriff' ? (me.bullets || 0) : null,
        shields: me.role === 'survivor' ? (me.shields || 0) : null,
        infectedNames: me.role === 'blight' ? [...(room.infected || [])].map(id => pname(room, id)) : null,
        doctorVictims: me.role === 'doctor' && room.phase === 'night' && room.nightStep === 'doctor' && room.night ? (room.night.doctorVictims || []).map(id => { const pl = room.players.get(id); return pl ? { id: pl.id, name: pl.name } : null; }).filter(Boolean) : null, doctorSaveMax: me.role === 'doctor' ? (room.doctorSaveMax || 1) : null } : null,
    allRoles: (isNarr || ended) ? [...room.players.values()].map(p => ({ id: p.id, name: p.name, role: p.role, roleName: p.role ? ROLES[p.role].name : null, alive: p.alive, faction: factionOf(room, p) })) : null,
    wolfTally: canSeeWolf ? wolfTallyFor(room) : null,
    history: isNarr ? (room.history || []).slice(-80) : null,
    nightStep: room.nightStep, pendingOut: room.pendingOut || null, enraged: !!room.enraged, morning: room.morning, votes: room.phase === 'voting' && room.event === 'kabut' ? null : room.votes, // Kabut Tebal: voting anonim
    voteTotals: room.voteTotals, voteProgress: voteProgressFor(room), abstainCount: room.abstainCount || 0, skipCount: room.skipCount || 0, skipCooldown: !!room.skipCooldown, saveCooldown: !!room.saveCooldown, discussion: discussionPublic(room), runoff: room.phase === 'runoff' && room.runoff ? { candidates: room.runoff.candidates.map(id => ({ id, name: pname(room, id) })), votes: room.event === 'kabut' ? null : (room.runoff.votes || {}) } : null, executionVotes: room.phase === 'execution' && room.event === 'kabut' ? null : (room.executionVotes || {}), log: room.log.slice(-30), settings: room.settings,
    chat: room.chat.slice(-50), wolfChat: isWolfTeam(me) || isNarr ? room.wolfChat.slice(-50) : [], winner: room.winner, winText: room.winText,
  };
}
function pushState(room) {
  for (const p of room.players.values()) if (p.ws) send(p.ws, stateFor(room, p));
  if (room.narrator && room.narrator.ws) send(room.narrator.ws, stateFor(room, null, room.narrator));
}
function log(room, text) { room.log.push({ t: now(), text }); room.lastActivity = now(); }
// History Narator: catatan terstruktur tiap aksi, HANYA Narator yang
// melihatnya (stateFor memfilter — pemain biasa dapat null). Dipakai
// Narator untuk improvisasi cerita: tiap entri punya kalimat cerita
// siap baca (story). Format: {round, kind, title, detail, story}.
function pname(room, id) { const p = room.players.get(id); return p ? p.name : id; }
function addHistory(room, kind, title, detail, story) {
  if (!room.history) room.history = [];
  room.history.push({ round: room.round, kind, title, detail, story: story || '' });
  if (room.history.length > 120) room.history = room.history.slice(-120);
}
function sysChat(room, text) { room.chat.push({ name: 'Sistem', text, sys: true }); }


// ---- Room ----
function createRoom(hostWs, name, settings) {
  if (rooms.size >= MAX_ROOMS) return { error: 'Server penuh, coba lagi nanti.' };
  const code = makeCode();
  const room = {
    code, phase: 'lobby', round: 0, event: null, nightStep: null, timer: null, timerEndsAt: 0, timerLabel: '', timerCb: null, tallyTimeout: null,
    players: new Map(), narrator: null, log: [], history: [], chat: [], wolfChat: [], votes: {}, voteTotals: null, morning: null,
    winner: null, winText: null, lastActivity: now(), night: null, discussion: null, skipCooldown: false, saveCooldown: false, skipCount: 0, executionVotes: {}, runoff: null, lastEvent: null, pasarBonusUsed: false,
    settings: sanitizeSettings(settings),
  };
  rooms.set(code, room);
  // Mode Narator: pembuat room jadi Narator — BUKAN pemain. Dia tidak
  // dihitung di slot 6–40, tidak dapat peran, tidak bisa mati / vote.
  if (room.settings.narratorMode) {
    const narr = { id: uid(), name: String(name || 'Narator').slice(0, 20), ws: hostWs };
    room.narrator = narr;
    if (hostWs) { hostWs._room = room; hostWs._narrator = true; hostWs._narratorId = narr.id; }
    log(room, `Room ${code} dibuat oleh Narator ${narr.name}.`);
    return { room, narrator: narr };
  }
  const host = addPlayer(room, hostWs, name, true);
  log(room, `Room ${code} dibuat oleh ${name}.`);
  return { room, player: host };
}
function sanitizeSettings(s) {
  s = s || {};
  const t = { ...DEFAULT_TIMERS, ...(s.timers || {}) };
  const timers = {
    doppel: clamp(t.doppel, TIMER_MIN, TIMER_MAX),
    cupid: clamp(t.cupid, TIMER_MIN, TIMER_MAX),
    lover: clamp(t.lover, TIMER_MIN, TIMER_MAX),
    werewolf: clamp(t.werewolf, TIMER_MIN, TIMER_MAX),
    alpha: clamp(t.alpha, TIMER_MIN, TIMER_MAX),
    mirage: clamp(t.mirage, TIMER_MIN, TIMER_MAX),
    sorcerer: clamp(t.sorcerer, TIMER_MIN, TIMER_MAX),
    seer: clamp(t.seer, TIMER_MIN, TIMER_MAX),
    investigator: clamp(t.investigator, TIMER_MIN, TIMER_MAX),
    serial: clamp(t.serial, TIMER_MIN, TIMER_MAX),
    doctor: clamp(t.doctor, TIMER_MIN, TIMER_MAX),
    guardian: clamp(t.guardian, TIMER_MIN, TIMER_MAX),
    witch: clamp(t.witch, TIMER_MIN, TIMER_MAX),
    blight: clamp(t.blight, TIMER_MIN, TIMER_MAX),
    voting: clamp(t.voting, TIMER_MIN, TIMER_MAX),
    discussion: clamp(t.discussion, DISCUSS_MIN, DISCUSS_MAX),
    defense: clamp(t.defense, DEFENSE_MIN, DEFENSE_MAX),
  };
  // roleCounts manual dari host; kalau kosong, pakai preset + auto.
  const roleCounts = {};
  if (s.roleCounts) for (const [k, v] of Object.entries(s.roleCounts)) if (ROLES[k]) roleCounts[k] = clamp(v, 0, ROLES[k].max);
  const preset = ['klasik', 'lengkap', 'chaos', 'custom'].includes(s.preset) ? s.preset : 'klasik';
  // Mode Narator: pembuat room jadi Narator (slot terpisah, bukan pemain).
  // eventMode 'random' = event diundi otomatis tiap malam (seperti biasa);
  // 'manual' = Narator memilih 1 dari 13 event sebelum malam dimulai.
  const narratorMode = !!s.narratorMode;
  const eventMode = s.eventMode === 'manual' ? 'manual' : 'random';
  const discussionMode = s.discussionMode === 'bebas' ? 'bebas' : 'bergiliran';
  const badWinMode = s.badWinMode === 'habisi' ? 'habisi' : 'paritas';
  return { timers, roleCounts, preset, manual: !!s.manual, narratorMode, eventMode, discussionMode, badWinMode };
}
function addPlayer(room, ws, name, isHost) {
  const p = { id: uid(), name: String(name || 'Pemain').slice(0, 20), ws, isHost: !!isHost, alive: true, role: null, loverId: null, potions: null, voted: false, protectedBy: null, alphaUsed: false, ready: false };
  room.players.set(p.id, p);
  if (ws) { ws._room = room; ws._playerId = p.id; }
  return p;
}
// Berperan sebagai Narator di Lobby (hanya di fase lobby): host yang
// tadinya pemain jadi Narator — slot terpisah, bukan pemain, tidak
// dihitung di slot 6–40, tidak dapat peran — atau sebaliknya, Narator
// kembali jadi pemain biasa (Room Master lagi).
function convertToNarrator(room, player) {
  const narr = { id: uid(), name: player.name, ws: player.ws };
  room.players.delete(player.id);
  room.narrator = narr;
  room.settings.narratorMode = true;
  const ws = player.ws;
  if (ws) { ws._playerId = null; ws._narrator = true; ws._narratorId = narr.id; }
  log(room, `${narr.name} jadi Narator (tidak ikut main).`);
  return narr;
}
function convertToPlayer(room, narr) {
  const ws = narr.ws;
  room.narrator = null;
  room.settings.narratorMode = false;
  const p = addPlayer(room, ws, narr.name, true);
  if (ws) { ws._narrator = false; ws._narratorId = null; }
  log(room, `${p.name} kembali jadi pemain.`);
  return p;
}
function buildRoleList(room) {
  const n = room.players.size;
  if (room.settings.manual) {
    // Manual: host yang atur (preset hanya jadi titik awal di client).
    // Warga mengisi sisa.
    const counts = Object.keys(room.settings.roleCounts).length
      ? room.settings.roleCounts
      : presetCounts(room.settings.preset === 'custom' ? 'klasik' : room.settings.preset, n);
    let list = [];
    for (const [role, c] of Object.entries(counts)) for (let i = 0; i < c; i++) list.push(role);
    if (!list.includes('werewolf') && list.length < n) list.push('werewolf');
    while (list.length < n) list.push('villager');
    if (list.length > n) list = list.slice(0, n); // kelebihan dipotong dari akhir (bukan Werewolf)
    return shuffle(list);
  }
  // Preset: distribusi diskalakan ke jumlah pemain (6–40).
  const counts = presetCounts(room.settings.preset === 'custom' ? 'klasik' : room.settings.preset, n);
  let list = [];
  for (const [role, c] of Object.entries(counts)) for (let i = 0; i < c; i++) list.push(role);
  while (list.length < n) list.push('villager');
  return shuffle(list.slice(0, n));
}
function startGame(room) {
  if (room.phase !== 'lobby' && room.phase !== 'room') return { error: 'Game sudah dimulai.' };
  if (room.players.size < 6) return { error: 'Minimal 6 pemain untuk mulai.' };
  if (room.players.size > MAX_PLAYERS) return { error: `Maksimal ${MAX_PLAYERS} pemain.` };
  // Dari Room: semua pemain harus sudah Siap dulu.
  if (room.phase === 'room' && ![...room.players.values()].every(p => p.ready)) return { error: 'Belum semua pemain siap.' };
  // Mode manual: total peran harus sama dengan jumlah pemain, minimal
  // 1 Werewolf dan 2 Warga — kalau tidak, tolak mulai (client juga
  // menonaktifkan tombol Mulai, ini pengaman di server).
  if (room.settings.manual && Object.keys(room.settings.roleCounts).length) {
    const counts = room.settings.roleCounts;
    const total = Object.values(counts).reduce((a, b) => a + (b || 0), 0);
    const n = room.players.size;
    if (total !== n) return { error: `Total peran (${total}) belum sama dengan jumlah pemain (${n}).` };
    if ((counts.werewolf || 0) < 1) return { error: 'Minimal 1 Serigala.' };
    const villagers = counts.villager != null ? counts.villager : n - Object.entries(counts).filter(([k]) => k !== 'villager').reduce((a, [, v]) => a + (v || 0), 0);
    if (villagers < 2) return { error: 'Minimal 2 Warga.' };
  }
  const roles = buildRoleList(room);
  const players = [...room.players.values()];
  players.forEach((p, i) => {
    p.role = roles[i]; p.alive = true; p.loverId = null; p.voted = false; p.alphaUsed = false;
    p.potions = p.role === 'witch' ? { revive: 1, poison: 1, sacrifice: 0 } : null;
    p.bullets = p.role === 'sheriff' ? 2 : 0;
    p.shields = p.role === 'survivor' ? 2 : 0;
    p.copied = false; p.copiedRole = null; p.copyTargetId = null; p.siblingId = null;
    p.mirageLastRound = 0; p.skLastRound = 0; p.infected = false; p.blightLastRound = 0; p.doctorLastRound = 0; p.guardianLastTarget = null; p.deathRound = null; p.pendingCopy = null;
  });
  // Divided Sibling: Castor & Pollux saling tahu.
  const castor = players.find(p => p.role === 'castor');
  const pollux = players.find(p => p.role === 'pollux');
  if (castor && pollux) { castor.siblingId = pollux.id; pollux.siblingId = castor.id; }
  const mayorP = players.find(p => p.role === 'mayor');
  room.mayorName = mayorP ? mayorP.name : null;
  room.infected = new Set(); room.enraged = false; room.cubDiedTonight = false; room.pendingOut = null; room.quakeIds = null; room.doctorSaveMax = 1; room.mayorVetoUsed = false; room.pendingLovers = null; room.skipCooldown = false; room.saveCooldown = false; room.skipCount = 0; room.discussion = null; room.executionVotes = {}; room.runoff = null; room.lastEvent = null; room.pasarBonusUsed = false;
  room.round = 1; room.winner = null; room.winText = null; room.log = []; room.history = []; room.chat = []; room.wolfChat = [];
  log(room, `Game dimulai. ${players.length} pemain, ${roles.filter(r => WOLF_ROLES.includes(r)).length} Serigala.`);
  addHistory(room, 'game', 'Game dimulai', `${players.length} pemain, ${roles.filter(r => WOLF_ROLES.includes(r)).length} Serigala.`, `Game dimulai — ${players.length} pemain berkumpul di desa, ${roles.filter(r => WOLF_ROLES.includes(r)).length} di antaranya adalah Serigala.`);
  // Peran dibagikan, tapi Ronde 1 BELUM mulai: fase 'reveal'. Tiap pemain
  // membalik kartunya sendiri di Room (server hanya mengirim peranmu
  // sendiri lewat stateFor), lalu host menekan Main (begin_play).
  room.phase = 'reveal';
  return { ok: true };
}
function setTimer(room, seconds, label, onTimeout) {
  clearTimer(room);
  room.timerLabel = label; room.timerEndsAt = now() + seconds * 1000;
  room.timerCb = onTimeout || null;
  room.timer = setTimeout(() => { room.timer = null; room.timerCb = null; onTimeout && onTimeout(); }, seconds * 1000);
  pushState(room);
}
function clearTimer(room) { if (room.timer) { clearTimeout(room.timer); room.timer = null; } room.timerCb = null; }
function clearSpeakerTimer(room) { if (room.speakerTimer) { clearTimeout(room.speakerTimer); room.speakerTimer = null; } }
// ---- Event malam ----
// forced: undefined = acak; 'none' = tanpa event; kunci event = event itu.
// source: 'manual' kalau dipilih Narator, 'random' kalau diundi.
function rollEvent(room, forced, source) {
  // Malam pertama selalu tanpa event supaya Cupid dan pengenalan peran tenang.
  if (room.round === 1) { room.event = null; room.lastEvent = null; addHistory(room, 'event', 'Tanpa event', 'Malam pertama — tanpa event supaya Cupid dan pengenalan peran tenang.', 'Malam pertama yang tenang — belum ada event.'); return; }
  if (forced === 'none') room.event = null;
  else if (forced && EVENTS[forced]) room.event = forced;
  else {
    // Patch #3 (nerf event): mode acak 50% tanpa event, dan event yang
    // sama tidak boleh keluar dua malam beruntun. Mode manual Narator
    // (forced terisi) tidak kena aturan ini — boleh memilih apa pun,
    // termasuk mengulang event yang sama.
    if (Math.random() < 0.5) room.event = null;
    else {
      const keys = EVENT_KEYS.filter(k => k !== room.lastEvent);
      room.event = keys[Math.floor(Math.random() * keys.length)];
    }
  }
  room.lastEvent = room.event;
  if (!room.event) {
    room.plagueId = null; room.quakeIds = null; room.dogReveal = null; room.doctorSaveMax = 1;
    log(room, 'Malam ini tanpa event.');
    addHistory(room, 'event', 'Tanpa event', source === 'manual' ? 'Narator memilih tanpa event. Malam ini tanpa event.' : 'Malam ini tanpa event — desa tidur tanpa kejutan.', 'Malam ini tanpa event — desa tidur tanpa kejutan.');
    return;
  }
  log(room, `Event malam ini: ${EVENTS[room.event].name} — ${EVENTS[room.event].desc}`);
  addHistory(room, 'event', `Event: ${EVENTS[room.event].name}`, `${EVENTS[room.event].name} — ${EVENTS[room.event].desc}${source === 'manual' ? ' (dipilih Narator).' : ' (diundi acak).'}`, source === 'manual' ? `Malam ini Narator memilih event ${EVENTS[room.event].name}.` : `Malam ini event ${EVENTS[room.event].name} diundi acak.`);
  if (room.event === 'pasar') {
    const witch = alivePlayers(room).find(p => p.role === 'witch');
    // Patch #3: bonus ramuan Penyihir hanya di Pasar Gelap PERTAMA
    // se-game — tidak menumpuk. Tukar nyawa tetap maks 1.
    if (witch && witch.potions && !room.pasarBonusUsed) { witch.potions.revive++; witch.potions.poison++; witch.potions.sacrifice = 1; room.pasarBonusUsed = true; }
    // Kalau tidak ada Witch, Dokter boleh menyelamatkan 2 korban dari daftar.
    room.doctorSaveMax = witch ? 1 : 2;
  } else room.doctorSaveMax = 1;
  if (room.event === 'wabah') {
    const alive = alivePlayers(room);
    room.plagueId = alive[Math.floor(Math.random() * alive.length)].id;
  } else room.plagueId = null;
  if (room.event === 'gempa') {
    const alive = shuffle([...alivePlayers(room)]);
    room.quakeIds = alive.slice(0, 2).map(pl => pl.id);
  } else room.quakeIds = null;
  if (room.event === 'anjing') {
    const alive = alivePlayers(room);
    const target = alive[Math.floor(Math.random() * alive.length)];
    room.dogReveal = { id: target.id, name: target.name, isWolf: ROLES[target.role].team === 'wolf' };
  } else room.dogReveal = null;
}
// ---- Fase malam ----
function startNight(room, first) {
  // Cupid: ikatan kekasih baru aktif mulai Malam 2 (nerf 2026-12-06).
  if (room.round >= 2 && room.pendingLovers) {
    const [a, b] = room.pendingLovers.map(id => room.players.get(id));
    if (a && b && a.alive && b.alive) { a.loverId = b.id; b.loverId = a.id; addHistory(room, 'cupid', 'Ikatan kekasih aktif', `${a.name} & ${b.name} kini resmi sepasang kekasih.`, `${a.name} dan ${b.name} kini terikat — kalau salah satu mati, yang lain ikut mati.`); }
    room.pendingLovers = null;
  }
  room.phase = 'night'; room.night = { victims: [], wolfChoice: null, seerChoice: null, seerResult: null, doctorChoice: [], doctorSave: [], doctorVictims: [], guardianChoice: null, witchRevive: null, witchSacrifice: null, witchPoison: null, alphaChoice: null, cupidChoice: [], loverChoice: [], doppelChoice: null, mirageActive: false, sorcererChoice: null, sorcererResult: null, investigatorChoice: null, serialChoice: [], blightInfect: null, wolfVotes: {}, wolfResolved: false, wolfRunoff: null };
  room.morning = null; room.votes = {}; room.voteTotals = null;
  room._nightFirst = !!first;
  // Mode Narator + event manual (ronde > 1): Narator memilih event dulu.
  // Fase 'event' menunggu pilihan Narator; timer 30 dtk = fallback acak.
  if (room.settings.narratorMode && room.settings.eventMode === 'manual' && room.round > 1 && room.narrator) {
    room.phase = 'event'; room.event = null;
    setTimer(room, 30, 'Narator memilih event', () => { rollEvent(room); proceedNightSteps(room, first); });
    pushState(room);
    return;
  }
  rollEvent(room);
  proceedNightSteps(room, first);
}
function proceedNightSteps(room, first) {
  room.phase = 'night';
  // Urutan langkah malam (patch #2): Peniru -> Cupid -> Kekasih ->
  // Serigala -> Alpha -> Fatamorgana -> Penyihir Jahat -> Peramal ->
  // Penyelidik -> Wabah -> Pembunuh Berantai -> Penjaga -> Dokter ->
  // Penyihir. (Peniru/Cupid/Kekasih hanya Malam 1.)
  // Badai Petir: semua aksi gagal. Gerhana: Serigala (termasuk Alpha
  // convert) & Peramal tidak beraksi — Pembunuh Berantai TETAP beraksi.
  // Malam Sunyi: Serigala & Pembunuh Berantai istirahat.
  // Kabut Racun (patch #3): hanya Penyihir yang tidak beraksi, Dokter bisa.
  const alive = alivePlayers(room);
  const blocked = room.event === 'badai';
  const steps = [];
  if (first && alive.some(p => p.role === 'doppel')) steps.push('doppel');
  if (first && alive.some(p => p.role === 'cupid')) steps.push('cupid');
  if (first && alive.some(p => p.role === 'lover')) steps.push('lover');
  if (!blocked && room.event !== 'sunyi' && room.event !== 'gerhana' && alive.some(p => WOLF_ROLES.includes(p.role))) steps.push('werewolf'); // Gerhana: Serigala tidak beraksi (bug fix patch #3)
  if (!blocked && room.event !== 'sunyi' && room.event !== 'gerhana' && room.round >= 2 && alive.some(p => p.role === 'alpha' && !p.alphaUsed)) steps.push('alpha'); // Gerhana: Alpha convert juga diblokir // Alpha baru aktif Malam 2 (nerf 2026-12-06)
  if (!blocked && alive.some(p => p.role === 'mirage' && (room.round - (p.mirageLastRound || 0) >= 2 || !p.mirageLastRound))) steps.push('mirage'); // Fatamorgana: tiap 2 malam, TANPA batas pemakaian (koreksi user 2026-12-06 — max 2x dihapus)
  if (!blocked && alive.some(p => p.role === 'sorcerer')) steps.push('sorcerer');
  if (!blocked && room.event !== 'gerhana' && alive.some(p => p.role === 'seer')) steps.push('seer');
  if (!blocked && alive.some(p => p.role === 'investigator')) steps.push('investigator');
  if (!blocked && alive.some(p => p.role === 'blight' && (room.round - (p.blightLastRound || 0) >= 2 || !p.blightLastRound))) steps.push('blight'); // Wabah tulari tiap 2 malam (nerf 2026-12-06)
  if (!blocked && room.event !== 'sunyi' && alive.some(p => p.role === 'serial' && (room.round - (p.skLastRound || 0) >= 2 || !p.skLastRound))) steps.push('serial');
  if (!blocked && alive.some(p => p.role === 'guardian')) steps.push('guardian');
  if (!blocked && alive.some(p => p.role === 'doctor' && (room.round - (p.doctorLastRound || 0) >= 2 || !p.doctorLastRound))) steps.push('doctor'); // Dokter 1x per 2 malam (nerf 2026-12-06)
  if (!blocked && room.event !== 'racun' && alive.some(p => p.role === 'witch')) steps.push('witch');
  room.nightSteps = steps; room.nightStepIndex = 0;
  if (!steps.length) { resolveNight(room); return; }
  runNightStep(room);
}
function runNightStep(room) {
  const step = room.nightSteps[room.nightStepIndex];
  if (!step) { resolveNight(room); return; }
  room.nightStep = step;
  // Dokter menerima daftar korban malam itu (Serigala + Pembunuh Berantai) —
  // dihitung dari pilihan yang sudah masuk sebelum langkah Dokter.
  // Patch #2: Penjaga jalan SEBELUM Dokter, jadi korban yang sudah
  // dilindungi Penjaga TIDAK masuk daftar — jatah selamatin Dokter
  // (1x per 2 malam) tidak kebuang buat orang yang sudah aman.
  // Identitas Penjaga tidak dibocorkan; Dokter hanya melihat daftarnya.
  if (step === 'doctor' && room.night) {
    const ids = [...(room.night.wolfChoice || []), ...(room.night.serialChoice || [])];
    room.night.doctorVictims = [...new Set(ids)].filter(id => { const pl = room.players.get(id); return pl && pl.alive && id !== room.night.guardianChoice; });
    room.night.doctorChoice = room.night.doctorVictims;
  }
  const t = room.settings.timers;
  const secs = step === 'alpha' ? t.werewolf : (t[step] || 30);
  setTimer(room, secs, `Malam: ${ROLES[step] ? ROLES[step].name : step}`, () => advanceNightStep(room));
  pushState(room);
}
// Dipakai saat timer langkah malam habis DAN saat Narator menekan Lanjut
// di tengah langkah: langkah Serigala menally vote dulu sebelum lanjut.
function advanceNightStep(room) {
  // Langkah Serigala menally vote dulu sebelum lanjut. Kalau seri dan
  // pack > 2, tallyWolfVotes memulai voting ulang pack (runoff) dan
  // langkah TIDAK lanjut dulu — timer baru untuk voting ulang.
  if (room.nightStep === 'werewolf' && room.night && !room.night.wolfResolved) {
    const r = room.night.wolfRunoff ? tallyWolfRunoff(room) : tallyWolfVotes(room);
    if (r === 'runoff') return;
  }
  nextNightStep(room);
}
function nextNightStep(room) { room.nightStepIndex++; runNightStep(room); }

// ---- Voting pack Serigala (mayoritas) ----
// Tiap serigala hidup (Serigala, Alpha, Serigala Tunggal, Serigala Murka —
// Pengkhianat TIDAK ikut) memberi 1 vote (atau 2 saat Bulan Purnama/murka).
// Suara terbanyak menang. Patch #2: kalau seri dan pack yang voting
// LEBIH DARI 2, pack voting ulang (runoff) di antara target yang seri;
// kalau voting ulang masih seri, baru diundi acak. Pack <= 2 tetap
// langsung diundi acak (voting ulang 1-1 hasilnya sama saja).
// Narator TIDAK memutuskan siapa yang dimakan.
function packVoterCount(room) { return alivePlayers(room).filter(isWolfVoter).length; }
function startWolfRunoff(room, candidates, pick, fixedWinners, detail, tallyDetail) {
  const n = room.night;
  n.wolfRunoff = { candidates: candidates.slice(), votes: {}, pick: pick || 1, fixedWinners: (fixedWinners || []).slice() };
  const names = candidates.map(id => pname(room, id)).join(', ');
  log(room, 'Malam terasa tegang — sesuatu bergerak dalam gelap…'); // nama target hanya di tally pack + History Narator
  addHistory(room, 'wolf', 'Vote Serigala seri — voting ulang', `${detail} — Tally: ${tallyDetail} — seri antara ${names}, pack voting ulang.`, `Vote pack seri antara ${names} — para serigala voting ulang.`);
  setTimer(room, room.settings.timers.werewolf, 'Voting ulang pack Serigala', () => advanceNightStep(room));
  pushState(room);
  return 'runoff';
}
function finishWolfChoice(room, winners, detail, tallyDetail, note) {
  const n = room.night;
  n.wolfChoice = winners; n.wolfResolved = true; n.wolfRunoff = null;
  const names = winners.map(id => pname(room, id)).join(', ');
  log(room, 'Para serigala sudah menentukan mangsanya dalam gelap.'); // korban tidak diumumkan sebelum pagi
  addHistory(room, 'wolf', 'Vote Serigala', `${detail} — Tally: ${tallyDetail} — korban: ${names}.${note ? ' ' + note : ''}`, `Para serigala sepakat memangsa ${names}.`);
  return 'done';
}
function tallyWolfVotes(room) {
  const n = room.night;
  if (!n || n.wolfResolved) return 'done';
  if (n.wolfRunoff) return tallyWolfRunoff(room);
  const need = (room.event === 'bulan_purnama' || room.enraged) ? 2 : 1;
  const counts = {};
  for (const ids of Object.values(n.wolfVotes || {})) for (const id of ids) counts[id] = (counts[id] || 0) + 1;
  const entries = Object.entries(counts).sort((a, b) => b[1] - a[1]);
  const voteDetail = Object.entries(n.wolfVotes || {}).map(([voter, ids]) => `${pname(room, voter)} → ${ids.map(id => pname(room, id)).join(', ') || 'lewati'}`).join(' • ');
  const tallyDetail = entries.map(([id, c]) => `${pname(room, id)} ${c}`).join(' • ');
  if (!entries.length) { n.wolfChoice = []; n.wolfResolved = true; log(room, 'Pack Serigala tidak memilih korban malam ini.'); addHistory(room, 'wolf', 'Vote Serigala', 'Pack tidak memilih korban malam ini.', 'Para serigala tidak memilih mangsa malam ini.'); return 'done'; }
  const canRunoff = packVoterCount(room) > 2;
  const top = entries[0][1];
  const tiedTop = entries.filter(([, c]) => c === top).map(([id]) => id);
  if (need === 1) {
    if (tiedTop.length === 1) return finishWolfChoice(room, [tiedTop[0]], voteDetail, tallyDetail);
    if (canRunoff) return startWolfRunoff(room, tiedTop, 1, [], voteDetail, tallyDetail);
    const picked = tiedTop[Math.floor(Math.random() * tiedTop.length)];
    return finishWolfChoice(room, [picked], voteDetail, tallyDetail, `Seri diundi (pack <= 2), yang dimakan: ${pname(room, picked)}.`);
  }
  // need === 2 (Bulan Purnama / pack murka): pilih 2 korban berbeda.
  if (tiedTop.length === 2) return finishWolfChoice(room, tiedTop.slice(), voteDetail, tallyDetail);
  if (tiedTop.length > 2) {
    // Seri di posisi atas untuk 2 slot: voting ulang memilih 2 dari yang seri.
    if (canRunoff) return startWolfRunoff(room, tiedTop, 2, [], voteDetail, tallyDetail);
    const pool = shuffle(tiedTop.slice());
    return finishWolfChoice(room, pool.slice(0, 2), voteDetail, tallyDetail, 'Seri diundi (pack <= 2).');
  }
  const first = tiedTop[0];
  const rest = entries.filter(([id]) => id !== first);
  if (!rest.length) return finishWolfChoice(room, [first], voteDetail, tallyDetail);
  const second = rest[0][1];
  const tiedSecond = rest.filter(([, c]) => c === second).map(([id]) => id);
  if (tiedSecond.length === 1) return finishWolfChoice(room, [first, tiedSecond[0]], voteDetail, tallyDetail);
  if (canRunoff) return startWolfRunoff(room, tiedSecond, 1, [first], voteDetail, tallyDetail);
  const picked = tiedSecond[Math.floor(Math.random() * tiedSecond.length)];
  return finishWolfChoice(room, [first, picked], voteDetail, tallyDetail, `Seri korban kedua diundi (pack <= 2): ${pname(room, picked)}.`);
}
function tallyWolfRunoff(room) {
  const n = room.night;
  const ro = n && n.wolfRunoff;
  if (!ro) return tallyWolfVotes(room);
  const counts = {};
  for (const ids of Object.values(ro.votes || {})) for (const id of ids) if (ro.candidates.includes(id)) counts[id] = (counts[id] || 0) + 1;
  const entries = ro.candidates.map(id => [id, counts[id] || 0]).sort((a, b) => b[1] - a[1]);
  const voteDetail = Object.entries(ro.votes || {}).map(([voter, ids]) => `${pname(room, voter)} → ${ids.map(id => pname(room, id)).join(', ') || 'lewati'}`).join(' • ') || 'tidak ada vote voting ulang';
  const tallyDetail = entries.map(([id, c]) => `${pname(room, id)} ${c}`).join(' • ');
  const pick = ro.pick || 1;
  const winners = (ro.fixedWinners || []).slice();
  const chosen = [];
  let i = 0;
  while (chosen.length < pick && i < entries.length) {
    const score = entries[i][1];
    const group = entries.filter(([, c]) => c === score).map(([id]) => id).filter(id => !chosen.includes(id));
    const slots = pick - chosen.length;
    if (group.length <= slots) { chosen.push(...group); i += group.length; }
    else {
      // Voting ulang masih seri untuk slot tersisa: undi acak (fallback terakhir).
      const pool = shuffle(group.slice());
      const drawn = pool.slice(0, slots);
      chosen.push(...drawn);
      return finishWolfChoice(room, winners.concat(chosen), `Voting ulang: ${voteDetail}`, tallyDetail, `Voting ulang masih seri antara ${group.map(id => pname(room, id)).join(', ')} — diundi: ${drawn.map(id => pname(room, id)).join(', ')}.`);
    }
  }
  return finishWolfChoice(room, winners.concat(chosen), `Voting ulang: ${voteDetail}`, tallyDetail, 'Hasil voting ulang pack.');
}
function nightAction(room, player, data) {
  if (room.phase !== 'night') return { error: 'Bukan fase malam.' };
  const step = room.nightStep; const n = room.night;
  const actor = step === 'doppel' ? player.role === 'doppel'
    : step === 'cupid' ? player.role === 'cupid'
    : step === 'lover' ? player.role === 'lover'
    : step === 'werewolf' ? WOLF_ROLES.includes(player.role)
    : step === 'alpha' ? player.role === 'alpha'
    : step === 'mirage' ? player.role === 'mirage'
    : step === 'sorcerer' ? player.role === 'sorcerer'
    : step === 'seer' ? player.role === 'seer'
    : step === 'investigator' ? player.role === 'investigator'
    : step === 'serial' ? player.role === 'serial'
    : step === 'doctor' ? player.role === 'doctor'
    : step === 'guardian' ? player.role === 'guardian'
    : step === 'witch' ? player.role === 'witch'
    : step === 'blight' ? player.role === 'blight' : false;
  if (!actor) return { error: 'Bukan giliranmu.' };
  if (data && data.skip) {
    if (step === 'doctor' && player.role === 'doctor' && (n.doctorVictims || []).length) player.doctorLastRound = room.round; // Ada korban tapi lewati = giliran terpakai; daftar kosong (mis. semua dilindungi Penjaga) = cooldown TIDAK terpakai (patch #2)
    if (step === 'werewolf' && WOLF_ROLES.includes(player.role)) {
      if (n.wolfRunoff) {
        n.wolfRunoff.votes[player.id] = [];
        pushState(room);
        const aliveWolves = alivePlayers(room).filter(isWolfVoter);
        if (Object.keys(n.wolfRunoff.votes).length >= aliveWolves.length) {
          const r = tallyWolfRunoff(room);
          if (r === 'done') nextNightStep(room);
        }
        return { ok: true };
      }
      n.wolfVotes[player.id] = [];
      pushState(room);
      const aliveWolves = alivePlayers(room).filter(isWolfVoter);
      if (Object.keys(n.wolfVotes).length >= aliveWolves.length) {
        const r = tallyWolfVotes(room);
        if (r === 'done') nextNightStep(room);
      }
      return { ok: true };
    }
    nextNightStep(room); return { ok: true };
  }
  const target = data && data.targetId ? room.players.get(data.targetId) : null;
  if (step === 'doppel' && player.role === 'doppel') {
    if (!target || !target.alive || target.id === player.id) return { error: 'Target tidak valid.' };
    n.doppelChoice = target.id; player.copyTargetId = target.id;
    addHistory(room, 'doppel', 'Peniru memilih target', `${player.name} memilih meniru ${target.name}. Kalau ${target.name} mati, ${player.name} mengambil alih peran & kubunya.`, `Peniru diam-diam memilih ${target.name} untuk ditiru.`);
    nextNightStep(room); return { ok: true };
  }
  if (step === 'cupid' && player.role === 'cupid' && Array.isArray(data.targetIds) && data.targetIds.length === 2) {
    n.cupidChoice = data.targetIds;
    const cn = data.targetIds.map(id => pname(room, id)).join(' & ');
    addHistory(room, 'cupid', 'Cupid menjodohkan', `${player.name} menjodohkan ${cn} jadi sepasang kekasih.`, `Cupid diam-diam menjodohkan ${cn} — dua hati kini terikat.`);
    nextNightStep(room); return { ok: true };
  }
  if (step === 'lover' && player.role === 'lover') {
    if (!target || !target.alive || target.id === player.id) return { error: 'Target tidak valid.' };
    n.loverChoice = [player.id, target.id];
    addHistory(room, 'lover', 'Kekasih memilih pasangan', `${player.name} memilih ${target.name} sebagai pasangan. Kalau salah satu mati, yang lain ikut mati.`, `${player.name} memilih ${target.name} sebagai pasangan hidupnya.`);
    nextNightStep(room); return { ok: true };
  }
  if (step === 'werewolf' && WOLF_ROLES.includes(player.role)) {
    if (n.wolfRunoff) {
      // Voting ulang pack: pilih 1 dari target yang seri saja.
      const ids = (data.targetIds || (target ? [target.id] : [])).slice(0, 1);
      if (!ids.length) return { error: 'Pilih target voting ulang dulu.' };
      if (!n.wolfRunoff.candidates.includes(ids[0])) return { error: 'Voting ulang hanya boleh memilih target yang seri.' };
      const t = room.players.get(ids[0]);
      if (!t || !t.alive) return { error: 'Target tidak valid.' };
      n.wolfRunoff.votes[player.id] = ids;
      pushState(room);
      const aliveWolves = alivePlayers(room).filter(isWolfVoter);
      if (Object.keys(n.wolfRunoff.votes).length >= aliveWolves.length) {
        const r = tallyWolfRunoff(room);
        if (r === 'done') nextNightStep(room);
      }
      return { ok: true };
    }
    const need = (room.event === 'bulan_purnama' || room.enraged) ? 2 : 1;
    const ids = (data.targetIds || (target ? [target.id] : [])).slice(0, need);
    for (const id of ids) {
      const t = room.players.get(id);
      if (!t || !t.alive) return { error: 'Target tidak valid.' };
      if (ROLES[t.role].team === 'wolf') return { error: 'Tidak bisa menyerang sesama tim Serigala.' };
    }
    if (!ids.length) return { error: 'Pilih target dulu.' };
    n.wolfVotes[player.id] = ids;
    pushState(room);
    const aliveWolves = alivePlayers(room).filter(isWolfVoter);
    if (Object.keys(n.wolfVotes).length >= aliveWolves.length) {
      const r = tallyWolfVotes(room);
      if (r === 'done') nextNightStep(room);
    }
    return { ok: true };
  }
  if (step === 'alpha' && player.role === 'alpha') {
    if (room.round < 2) return { error: 'Alpha baru bisa mengubah mulai Malam 2.' };
    if (target && target.alive && ROLES[target.role].team === 'village') { n.alphaChoice = target.id; player.alphaUsed = true; addHistory(room, 'alpha', 'Alpha mengubah warga', `${target.name} diubah jadi Serigala.`, `Alpha mengubah ${target.name} menjadi Serigala dalam gelap.`); }
    nextNightStep(room); return { ok: true };
  }
  // Fatamorgana GLOBAL, tanpa batas pemakaian (koreksi user 2026-12-06):
  // TIDAK pilih target. data.activate = balik SEMUA hasil terawangan
  // Peramal malam ini; skip (atau timer habis) = Peramal membaca normal.
  // Cooldown tetap: hanya tiap 2 malam. Pemain lain TIDAK tahu apakah
  // Fatamorgana memakai skillnya — hanya History Narator yang mencatat.
  if (step === 'mirage' && player.role === 'mirage') {
    if (data && data.activate) {
      n.mirageActive = true; player.mirageLastRound = room.round;
      addHistory(room, 'mirage', 'Fatamorgana mengaktifkan pembalikan', 'Fatamorgana membalik SEMUA hasil terawangan Peramal malam ini.', 'Fatamorgana membalik cermin malam — semua terawangan Peramal malam ini terbalik.');
    }
    nextNightStep(room); return { ok: true };
  }
  if (step === 'sorcerer' && player.role === 'sorcerer') {
    if (!target || !target.alive) return { error: 'Target tidak valid.' };
    n.sorcererChoice = target.id;
    // Peran SAAT INI: Apseer yang belum naik pangkat (role 'apprentice')
    // = Bukan Peramal; yang sudah jadi Peramal (role 'seer') = Peramal.
    const isSeer = target.role === 'seer';
    send(player.ws, { type: 'sorcerer_result', result: { id: target.id, name: target.name, isSeer } });
    addHistory(room, 'sorcerer', 'Penyihir Jahat mencari Peramal', `${target.name} — ${isSeer ? 'Peramal!' : 'bukan Peramal'}.`, `Penyihir Jahat memeriksa ${target.name} — ${isSeer ? 'dia Peramal!' : 'bukan dia Peramal-nya.'}`);
    nextNightStep(room); return { ok: true };
  }
  if (step === 'seer' && player.role === 'seer') {
    const max = room.event === 'bintang' ? 2 : 1;
    const ids = (data.targetIds || (target ? [target.id] : [])).slice(0, max);
    if (!ids.length) return { error: 'Pilih target dulu.' };
    const results = [];
    for (const id of ids) {
      const t = room.players.get(id);
      if (!t || !t.alive) return { error: 'Target tidak valid.' };
      let f = factionOf(room, t);
      // Patch #3: Bulan Darah = hasil TIDAK JELAS (bukan terbalik/info
      // palsu), termasuk target Wali Kota. Fatamorgana tidak bisa
      // mengubah tidak-jelas jadi info. Tanpa Bulan Darah, Fatamorgana
      // tetap membalik SEMUA hasil malam ini.
      if (room.event === 'darah') f = 'unclear';
      else if (n.mirageActive && (f === 'good' || f === 'bad')) f = f === 'good' ? 'bad' : 'good';
      results.push({ id: t.id, name: t.name, faction: f, isWolf: f === 'bad', isMayor: f === 'Mayor' });
    }
    n.seerChoice = ids[0];
    n.seerResult = results[0];
    send(player.ws, { type: 'seer_result', result: results.length === 1 ? results[0] : results });
    addHistory(room, 'seer', 'Peramal menerawang', results.map(r => `${r.name} — ${FACTION_LABEL[r.faction]}${r.faction === 'unclear' ? ' (Bulan Darah)' : ''}`).join(' • '), results.map(r => r.faction === 'unclear' ? `Peramal menerawang ${r.name} — hasilnya tidak jelas tertutup Bulan Darah!` : `Peramal menerawang ${r.name} — ternyata ${FACTION_LABEL[r.faction]}!`).join(' '));
    nextNightStep(room); return { ok: true };
  }
  if (step === 'investigator' && player.role === 'investigator') {
    if (!target || !target.alive || target.id === player.id) return { error: 'Target tidak valid.' };
    n.investigatorChoice = target.id;
    let clue;
    if (target.role === 'werewolf' || target.role === 'alpha' || target.role === 'serial') clue = 'tidak menemukan apa-apa';
    else { const f = factionOf(room, target); clue = f === 'good' ? '🕯️ Lilin desa — pemilik rumah dari kubu Pihak Baik' : f === 'bad' ? '🗡️ Belati hitam — pemilik rumah dari kubu Pihak Jahat' : '🎭 Topeng — pemilik rumah dari kubu Netral'; }
    send(player.ws, { type: 'investigator_result', result: { id: target.id, name: target.name, clue } });
    addHistory(room, 'investigator', 'Penyelidik mengunjungi rumah', `${target.name}: ${clue}.`, `Penyelidik mengunjungi rumah ${target.name} — ${clue}.`);
    nextNightStep(room); return { ok: true };
  }
  if (step === 'serial' && player.role === 'serial') {
    const villageAlive = alivePlayers(room).filter(p => ROLES[p.role].team === 'village').length;
    const need = 1; // Final Rampage dihapus (nerf 2026-12-06): Pembunuh Berantai selalu bunuh 1.
    const ids = (data.targetIds || (target ? [target.id] : [])).slice(0, need);
    for (const id of ids) {
      const t = room.players.get(id);
      if (!t || !t.alive || t.id === player.id) return { error: 'Target tidak valid.' };
    }
    if (!ids.length) return { error: 'Pilih target dulu.' };
    n.serialChoice = ids; player.skLastRound = room.round;
    addHistory(room, 'serial', 'Pembunuh Berantai membunuh', `Pembunuh Berantai membunuh ${ids.map(id => pname(room, id)).join(' dan ')}.${need === 2 ? ' (Final Rampage)' : ''}`, `Pembunuh Berantai bergerak dalam gelap — ${ids.map(id => pname(room, id)).join(' dan ')} jadi mangsa.`);
    nextNightStep(room); return { ok: true };
  }
  if (step === 'doctor' && player.role === 'doctor') {
    const max = room.doctorSaveMax || 1;
    const ids = (data.targetIds || (target ? [target.id] : [])).slice(0, max);
    if ((n.doctorVictims || []).length) {
      const bad = ids.filter(id => !(n.doctorVictims || []).includes(id));
      if (bad.length) return { error: 'Hanya bisa menyelamatkan nama dari daftar korban malam ini.' };
    }
    n.doctorSave = ids; n.doctorChoice = ids; if (ids.length || (n.doctorVictims || []).length) player.doctorLastRound = room.round; // Dokter 1x per 2 malam; daftar kosong + tidak menyelamatkan = cooldown tidak terpakai (patch #2)
    addHistory(room, 'doctor', 'Dokter menyelamatkan', ids.length ? ids.map(id => pname(room, id)).join(', ') : 'Tidak menyelamatkan siapa-siapa.', ids.length ? `Dokter menyelamatkan ${ids.map(id => pname(room, id)).join(' dan ')} dari daftar korban.` : 'Dokter tidak menyelamatkan siapa pun malam ini.');
    nextNightStep(room); return { ok: true };
  }
  if (step === 'guardian' && player.role === 'guardian') {
    if (!target || !target.alive) return { error: 'Target tidak valid.' };
    if (player.guardianLastTarget === target.id) return { error: 'Penjaga tidak boleh melindungi pemain yang sama 2 malam berturut-turut.' };
    n.guardianChoice = target.id; player.guardianLastTarget = target.id;
    addHistory(room, 'guardian', 'Penjaga melindungi', `Penjaga melindungi ${target.name} malam ini.`, `Penjaga berjaga di depan rumah ${target.name} malam ini.`);
    nextNightStep(room); return { ok: true };
  }
  if (step === 'witch' && player.role === 'witch') {
    const wd = [];
    const reviveId = data.reviveId || null;
    const poisonId = data.poisonId || null;
    const sacrificeId = data.sacrificeId || null;
    // Nerf 2026-12-06: revive dan racun TIDAK boleh dipakai di malam yang sama.
    if ((reviveId || sacrificeId) && poisonId) return { error: 'Penyihir hanya boleh memakai 1 ramuan per malam (bangkit ATAU racun).' };
    const checkReviveTarget = id => {
      const t = room.players.get(id);
      if (!t || t.alive) return { error: 'Pilih pemain yang sudah mati untuk dibangkitkan.' };
      if (t.role === 'seer') return { error: 'Penyihir tidak bisa membangkitkan Peramal.' };
      if ((room.round - (t.deathRound == null ? room.round : t.deathRound)) > 3) return { error: 'Penyihir hanya bisa membangkitkan pemain yang mati max 3 ronde lalu.' };
      return { t };
    };
    if (reviveId) {
      if (player.potions.revive <= 0) return { error: 'Ramuan bangkit sudah habis.' };
      const r = checkReviveTarget(reviveId); if (r.error) return r;
      n.witchRevive = r.t.id; player.potions.revive--; wd.push(`Bangkitkan ${r.t.name}`);
    }
    if (sacrificeId) {
      if (player.potions.sacrifice <= 0) return { error: 'Ramuan tukar nyawa sudah habis.' };
      const r = checkReviveTarget(sacrificeId); if (r.error) return r;
      n.witchSacrifice = r.t.id; player.potions.sacrifice--; wd.push(`Tukar nyawa: ${r.t.name} bangkit, Penyihir mati`);
    }
    if (poisonId && player.potions.poison > 0) { const t = room.players.get(poisonId); if (t && t.alive && t.id !== player.id) { n.witchPoison = t.id; player.potions.poison--; wd.push(`Racun ke ${t.name}`); } }
    addHistory(room, 'witch', 'Penyihir meracik ramuan', wd.length ? wd.join(' • ') + ` (sisa: revive ${player.potions.revive}×, racun ${player.potions.poison}×, tukar nyawa ${player.potions.sacrifice}×).` : 'Penyihir tidak memakai ramuan malam ini.', n.witchPoison ? `Penyihir meracuni ${pname(room, n.witchPoison)} dalam diam.` : (n.witchRevive || n.witchSacrifice ? `Penyihir membangkitkan ${pname(room, n.witchRevive || n.witchSacrifice)} dari kematian.` : 'Penyihir diam saja malam ini.'));
    nextNightStep(room); return { ok: true };
  }
  if (step === 'blight' && player.role === 'blight') {
    if (!target || !target.alive || target.id === player.id) return { error: 'Target tidak valid.' };
    n.blightInfect = target.id; player.blightLastRound = room.round;
    addHistory(room, 'blight', 'Wabah menulari', `Wabah menulari ${target.name}.`, `Wabah menulari ${target.name} dalam diam.`);
    nextNightStep(room); return { ok: true };
  }
  return { error: 'Bukan giliranmu.' };
}


// ---- Penyelesaian malam ----
// Peniru: jalankan perubahan tertunda — target mati 1 ronde lalu,
// Doppel masih hidup, target belum bangkit lagi. Dipanggil di akhir malam.
function processPendingDoppels(room) {
  for (const d of [...room.players.values()].filter(x => x.alive && x.role === 'doppel' && x.pendingCopy)) {
    const pc = d.pendingCopy;
    const t = room.players.get(pc.targetId);
    if (t && t.alive) { d.pendingCopy = null; continue; } // target bangkit lagi -> batal
    if (room.round - (pc.diedRound == null ? room.round : pc.diedRound) < 1) continue; // belum 1 malam
    d.role = pc.role; d.copied = true; d.copiedRole = pc.role; d.pendingCopy = null;
    d.potions = d.role === 'witch' ? { revive: 1, poison: 1, sacrifice: 0 } : null;
    d.bullets = d.role === 'sheriff' ? 2 : 0;
    d.shields = d.role === 'survivor' ? 2 : 0;
    d.alphaUsed = false; d.mirageLastRound = 0; d.skLastRound = 0; d.blightLastRound = 0; d.doctorLastRound = 0; d.guardianLastTarget = null;
    addHistory(room, 'doppel', `${d.name} mengambil alih peran`, `${d.name} berubah menjadi ${ROLES[pc.role].name} setelah hidup 1 malam lagi.`, `${d.name} berubah — kini dia ${ROLES[pc.role].name}!`);
  }
}

function killPlayer(room, player, cause) {
  if (!player.alive) return [];
  player.alive = false; player.deathRound = room.round;
  // Serigala Murka (aturan lama, nerf 2026-12-06): pack murka HANYA kalau Cub
  // digantung ('dikeluarkan lewat voting') atau ditembak Polisi —
  // bukan mati diserang/diracun malam, ditembak Pemburu, atau patah hati.
  if (player.role === 'cub' && (cause === 'dikeluarkan lewat voting' || cause === 'ditembak Sheriff')) { room.enraged = true; room.cubDiedTonight = true; }
  const deaths = [player];
  log(room, `${player.name} (${ROLES[player.role].name}) mati — ${cause}.`);
  // Kekasih patah hati.
  if (player.loverId) {
    const lover = room.players.get(player.loverId);
    if (lover && lover.alive) { lover.alive = false; lover.deathRound = room.round; deaths.push(lover); log(room, `${lover.name} ikut mati patah hati.`); addHistory(room, 'death', `${lover.name} patah hati`, `${lover.name} ikut mati karena kekasihnya ${player.name} mati.`, `${lover.name} tidak sanggup hidup tanpa ${player.name} — ikut mati patah hati.`); }
  }
  // Peniru: TIDAK langsung berubah (nerf 2026-12-06) — harus hidup
  // 1 malam lagi dulu; perubahan terjadi di akhir malam berikut.
  const dops = [...room.players.values()].filter(x => x.alive && x.role === 'doppel' && !x.copied && x.copyTargetId === player.id);
  for (const d of dops) {
    d.pendingCopy = { targetId: player.id, role: player.role, diedRound: room.round };
    addHistory(room, 'doppel', `${d.name} akan berubah`, `${d.name} meniru ${player.name} (${ROLES[player.role].name}) yang baru mati — berubah setelah hidup 1 malam lagi.`, `${d.name} akan berubah menjadi ${ROLES[player.role].name} setelah 1 malam lagi.`);
  }
  // Murid Peramal naik pangkat.
  if (player.role === 'seer') {
    const app = alivePlayers(room).find(p => p.role === 'apprentice');
    // Naik pangkat itu RAHASIA: jangan masuk log publik — log dikirim ke
    // semua pemain, dan kalau diumumkan semua orang langsung tahu siapa
    // Peramal yang baru. Hanya History (Narator saja) yang mencatatnya.
    if (app) { app.role = 'seer'; app.potions = null; addHistory(room, 'role', `${app.name} naik pangkat`, `${app.name} jadi Peramal menggantikan ${player.name}.`, `${app.name} kini mewarisi mata Peramal.`); }
  }
  return deaths;
}
function hunterShot(room, hunter, targetId) {
  const target = room.players.get(targetId);
  if (!target || !target.alive || target.id === hunter.id) return [];
  return killPlayer(room, target, 'ditembak Pemburu');
}
// Polisi bisa menembak kapan saja mulai Ronde 2 (2 peluru).
// Kalau salah menembak Pihak Baik, Polisi ikut mati. Serigala Murka yang
// ditembak membuat pack murka (malam berikut bunuh 2).
function sheriffShot(room, player, targetId) {
  if (!['night', 'morning', 'discussion', 'voting', 'runoff', 'defense', 'execution'].includes(room.phase)) return { error: 'Tidak bisa menembak sekarang.' };
  if (player.role !== 'sheriff' || !player.alive) return { error: 'Kamu bukan Polisi yang hidup.' };
  if ((player.bullets || 0) <= 0) return { error: 'Peluru Polisi sudah habis.' };
  if (room.round === 1) return { error: 'Polisi belum bisa menembak di Ronde 1.' };
  const target = room.players.get(targetId);
  if (!target || !target.alive || target.id === player.id) return { error: 'Target tidak valid.' };
  player.bullets--;
  const deaths = [];
  const targetGood = effectiveTeam(room, target) === 'village';
  deaths.push(...killPlayer(room, target, 'ditembak Sheriff')); // murka Cub (kalau target Cub) sudah dicatat killPlayer
  if (target.role === 'hunter') hunterAutoShot(room, target, deaths);
  if (targetGood) {
    deaths.push(...killPlayer(room, player, 'salah menembak Good Side'));
    log(room, `Polisi ${player.name} salah menembak ${target.name} (Pihak Baik) dan ikut mati.`);
  } else {
    log(room, `Polisi ${player.name} menembak ${target.name} (${ROLES[target.role].name}).`);
  }
  addHistory(room, 'sheriff', `Polisi menembak ${target.name}`, `${player.name} menembak ${target.name} (${ROLES[target.role].name}).${targetGood ? ` Salah sasaran — ${player.name} ikut mati.` : ''} Sisa peluru: ${player.bullets}.`, `${player.name} menarik pelatuk — ${target.name} tumbang.${targetGood ? ' Tapi dia salah sasaran, dan Polisi ikut tumbang.' : ''}`);
  pushState(room);
  const win = checkWin(room);
  if (win) { endGame(room, win); return { ok: true }; }
  if (room.phase === 'discussion' && room.discussion) {
    const d = room.discussion;
    d.queue = (d.queue || []).filter(id => { const q = room.players.get(id); return q && q.alive; });
    const cur = room.players.get(d.currentId);
    if (d.currentId && (!cur || !cur.alive)) advanceSpeaker(room);
    else pushState(room);
  }
  if (room.phase === 'defense' && room.pendingOut) { const cand = room.players.get(room.pendingOut.id); if (!cand || !cand.alive) { room.pendingOut = null; room.phase = 'tally'; room.morning = { deaths: [], note: 'Kandidat sudah mati sebelum eksekusi.' }; pushState(room); room.tallyTimeout = setTimeout(() => nextRound(room), 3000); } }
  if (room.phase === 'execution' && room.pendingOut) {
    const cand = room.players.get(room.pendingOut.id);
    if (!cand || !cand.alive) {
      // Polisi menembak kandidat eksekusi: eksekusi batal, ronde lanjut
      // (cermin perilaku fase pembelaan).
      clearTimer(room);
      const nm = room.pendingOut.name; room.pendingOut = null;
      addHistory(room, 'execution', 'Eksekusi batal', `Polisi menembak ${nm} sebelum keputusan eksekusi — eksekusi batal.`, `${nm} ditembak Polisi — desa tidak jadi memutuskan gantung atau selamatkan.`);
      afterNoElimination(room, `Kandidat ${nm} ditembak Polisi — eksekusi batal.`);
    } else {
      // Menembak orang lain: voting eksekusi tetap lanjut. Kalau semua
      // pemilih yang tersisa sudah vote, langsung hitung.
      const eligible = alivePlayers(room).filter(p => !isBlockedVoter(room, p) && p.id !== room.pendingOut.id);
      if (eligible.length && eligible.every(p => room.executionVotes[p.id])) tallyExecution(room);
      else pushState(room);
    }
  }
  if (room.phase === 'runoff' && room.runoff) {
    room.runoff.candidates = room.runoff.candidates.filter(id => { const c = room.players.get(id); return c && c.alive; });
    for (const vid of Object.keys(room.runoff.votes)) {
      const voter = room.players.get(vid);
      if (!voter || !voter.alive || !room.runoff.candidates.includes(room.runoff.votes[vid].targetId)) delete room.runoff.votes[vid];
    }
    if (room.runoff.candidates.length === 1) {
      const out = room.players.get(room.runoff.candidates[0]);
      const ctx = room.runoff; room.runoff = null; clearTimer(room);
      room.skipCooldown = false;
      startDefense(room, out, [[out.id, 0]], ctx.detail, ctx.totals, ctx.skipVotes || 0);
    } else if (!room.runoff.candidates.length) {
      room.runoff = null; clearTimer(room);
      afterNoElimination(room, 'Semua kandidat voting ulang sudah mati — tidak ada yang digantung.');
    } else {
      const eligible = alivePlayers(room).filter(p => !isBlockedVoter(room, p) && !room.runoff.candidates.includes(p.id));
      if (eligible.length && eligible.every(p => room.runoff.votes[p.id])) tallyRunoff(room);
      else pushState(room);
    }
  }
  return { ok: true };
}
function hunterAutoShot(room, hunter, deaths) {
  const candidates = alivePlayers(room).filter(p => p.id !== hunter.id);
  if (!candidates.length) return;
  const shot = candidates[Math.floor(Math.random() * candidates.length)];
  deaths.push(...killPlayer(room, shot, 'ditembak Pemburu'));
  addHistory(room, 'hunter', `${hunter.name} menembak ${shot.name}`, `Pemburu ${hunter.name} mati dan sempat menembak ${shot.name} (acak).`, `${hunter.name} tidak mati sendirian — dia membawa ${shot.name} bersamanya.`);
}
function resolveNight(room) {
  clearTimer(room);
  const n = room.night;
  const deaths = [];
  room.cubDiedTonight = false; // reset penanda kematian Cub malam ini (diisi killPlayer selama resolusi)
  // Cupid & Lover malam pertama (pasangan itu RAHASIA: tidak masuk log publik).
  if (room.round === 1 && n.cupidChoice.length === 2) {
    // Ikatan TIDAK langsung aktif (nerf 2026-12-06) — baru mulai Malam 2.
    room.pendingLovers = n.cupidChoice.slice(0, 2);
  }
  if (room.round === 1 && n.loverChoice.length === 2) {
    const [a, b] = n.loverChoice.map(id => room.players.get(id)).filter(Boolean);
    if (a && b) { a.loverId = b.id; b.loverId = a.id; }
  }
  // Alpha convert (berlaku sebelum korban Werewolf dihitung; rahasia, tidak masuk log).
  if (n.alphaChoice) {
    const t = room.players.get(n.alphaChoice);
    if (t && t.alive) { t.role = 'werewolf'; }
  }
  // Korban serangan malam: Werewolf + Serial Killer.
  // Castor kebal serangan Werewolf; Serial Killer kebal serangan malam;
  // Guardian melindungi dari serangan; Dokter menyelamatkan dari daftar korban.
  const wolfVictims = (n.wolfChoice || []).map(id => room.players.get(id)).filter(pl => pl && pl.alive && pl.role !== 'serial' && pl.role !== 'castor');
  const skVictims = (n.serialChoice || []).map(id => room.players.get(id)).filter(pl => pl && pl.alive && pl.role !== 'serial');
  let victims = [...new Set([...wolfVictims, ...skVictims])];
  if (n.guardianChoice) victims = victims.filter(v => v.id !== n.guardianChoice);
  const savedIds = new Set(n.doctorSave || []);
  const savedByDoctor = victims.filter(v => savedIds.has(v.id));
  victims = victims.filter(v => !savedIds.has(v.id));
  // Perisai Penyintas (otomatis, 2 lapis) menahan serangan malam.
  const shielded = [];
  victims = victims.filter(v => {
    if (v.role === 'survivor' && (v.shields || 0) > 0) { v.shields--; shielded.push(v); return false; }
    return true;
  });
  for (const v of victims) deaths.push(...killPlayer(room, v, 'diserang malam ini'));
  // Racun Witch (Serial Killer BISA diracun — nerf 2026-12-06).
  if (n.witchPoison) {
    const t = room.players.get(n.witchPoison);
    if (t && t.alive) deaths.push(...killPlayer(room, t, 'diracun Witch'));
  }
  // Ramuan bangkit Witch — diterapkan SETELAH kematian malam ini, jadi
  // bisa membangkitkan korban yang baru mati malam ini maupun sebelumnya.
  const revived = [];
  for (const rid of [n.witchRevive, n.witchSacrifice]) {
    if (!rid) continue;
    const t = room.players.get(rid);
    if (t && !t.alive) { t.alive = true; t.deathRound = null; revived.push(t); }
  }
  if (n.witchSacrifice) {
    const witch = alivePlayers(room).find(pl => pl.role === 'witch');
    if (witch) deaths.push(...killPlayer(room, witch, 'tukar nyawa membangkitkan ' + pname(room, n.witchSacrifice)));
  }
  // Blight menulari 1 pemain.
  if (n.blightInfect) {
    const t = room.players.get(n.blightInfect);
    if (t && t.alive) { t.infected = true; if (!room.infected) room.infected = new Set(); room.infected.add(t.id); addHistory(room, 'blight', `${t.name} terinfeksi`, `${t.name} terinfeksi wabah.`, `${t.name} kini membawa wabah.`); }
  }
  // Murka malam ini habis dipakai — kecuali Cub baru mati malam ini,
  // maka murka berlaku malam berikut. (Tembakan Pemburu setelah baris
  // ini yang membunuh Cub tetap menyalakan enraged lewat killPlayer.)
  room.enraged = !!room.cubDiedTonight; room.cubDiedTonight = false;
  // Hunter yang mati malam ini menembak (acak di multiplayer).
  for (const d of [...deaths]) if (d.role === 'hunter') hunterAutoShot(room, d, deaths);
  room.morning = { deaths: deaths.map(pl => ({ id: pl.id, name: pl.name, role: pl.role, roleName: ROLES[pl.role].name })), dogReveal: room.dogReveal || null, event: room.event, eventName: room.event ? EVENTS[room.event].name : null, revived: revived.map(pl => ({ id: pl.id, name: pl.name })) };
  room.phase = 'morning';
  log(room, deaths.length ? `Pagi: ${deaths.map(pl => pl.name).join(', ')} mati.` : 'Pagi: tidak ada yang mati semalam.');
  let mDetail = deaths.length ? `Mati: ${deaths.map(pl => `${pl.name} (${ROLES[pl.role].name})`).join(', ')}.` : 'Tidak ada yang mati semalam.';
  if (savedByDoctor.length) mDetail += ` Dokter menyelamatkan ${savedByDoctor.map(pl => pl.name).join(', ')}.`;
  if (shielded.length) mDetail += ` Perisai Penyintas menahan serangan ke ${shielded.map(pl => pl.name).join(', ')}.`;
  if (revived.length) mDetail += ` Penyihir membangkitkan ${revived.map(pl => pl.name).join(', ')}.`;
  if (room.dogReveal) mDetail += ` Anjing: ${room.dogReveal.name} ternyata ${room.dogReveal.isWolf ? 'tim Serigala' : 'bukan Serigala'}.`;
  if (room.plagueId) mDetail += ` Wabah: ${pname(room, room.plagueId)} tidak bisa voting.`;
  if (room.quakeIds && room.quakeIds.length) mDetail += ` Gempa: ${room.quakeIds.map(id => pname(room, id)).join(', ')} tidak bisa voting.`;
  addHistory(room, 'morning', 'Pagi — korban', mDetail, deaths.length ? `Pagi harinya, desa menemukan ${deaths.map(pl => pl.name).join(', ')} sudah tidak bernyawa.` : 'Tidak ada yang mati semalam — desa bernapas lega.');
  // Doppelgänger: perubahan tertunda dieksekusi di akhir malam ini.
  processPendingDoppels(room);
  const win = checkWin(room);
  if (win) { endGame(room, win); return; }
  if (room.settings.narratorMode && room.narrator) {
    setTimer(room, 60, 'Pagi — Narator lanjut ke diskusi', () => startDiscussion(room));
    pushState(room);
    return;
  }
  startDiscussion(room);
}
function speakerSecsFor(count) { return count <= 10 ? 45 : count <= 20 ? 30 : 20; }
function discussionPublic(room) {
  const d = room.discussion;
  if (!d) return null;
  const nameOf = id => { const p = room.players.get(id); return p ? p.name : id; };
  return { mode: d.mode, stage: d.stage, order: (d.order || []).map(id => ({ id, name: nameOf(id) })), index: d.index || 0,
    currentId: d.currentId || null, currentName: d.currentId ? nameOf(d.currentId) : null,
    nextId: d.nextId || null, nextName: d.nextId ? nameOf(d.nextId) : null,
    queue: (d.queue || []).map(id => ({ id, name: nameOf(id) })), speakEndsAt: d.speakEndsAt || 0, perSpeaker: d.perSpeaker || 0 };
}
function startDiscussion(room) {
  clearTimer(room); clearSpeakerTimer(room);
  room.phase = 'discussion';
  const mode = room.settings.discussionMode === 'bebas' ? 'bebas' : 'bergiliran';
  if (mode === 'bebas') {
    room.discussion = { mode, stage: 'bebas', order: [], index: 0, currentId: null, nextId: null, queue: [], speakEndsAt: 0, perSpeaker: 0 };
    setTimer(room, room.settings.timers.discussion, 'Diskusi siang', () => startVoting(room));
    pushState(room);
    return;
  }
  const alive = alivePlayers(room);
  const rot = alive.length ? (room.round - 1) % alive.length : 0;
  const order = alive.slice(rot).concat(alive.slice(0, rot)).map(p => p.id);
  room.discussion = { mode, stage: 'statements', order, index: 0, currentId: null, nextId: null, queue: [], speakEndsAt: 0, perSpeaker: speakerSecsFor(alive.length) };
  addHistory(room, 'discussion', 'Pernyataan bergiliran', `Semua pemain hidup bicara bergiliran (${room.discussion.perSpeaker} dtk/orang), mulai dari ${order.length ? pname(room, order[0]) : '-'}.`, 'Desa berkumpul — tiap orang bicara bergiliran, tidak ada yang mendominasi.');
  runSpeaker(room);
}
function runSpeaker(room) {
  const d = room.discussion;
  if (!d || room.phase !== 'discussion') return;
  clearSpeakerTimer(room);
  if (d.stage === 'statements') {
    while (d.index < d.order.length) { const p = room.players.get(d.order[d.index]); if (p && p.alive) break; d.index++; }
    if (d.index >= d.order.length) { startDebate(room); return; }
    d.currentId = d.order[d.index];
    let ni = d.index + 1;
    while (ni < d.order.length) { const p = room.players.get(d.order[ni]); if (p && p.alive) break; ni++; }
    d.nextId = ni < d.order.length ? d.order[ni] : null;
    d.speakEndsAt = now() + d.perSpeaker * 1000;
    setTimer(room, d.perSpeaker, `Pernyataan: ${pname(room, d.currentId)}`, () => advanceSpeaker(room));
    pushState(room);
    return;
  }
  if (d.stage === 'debate') {
    d.queue = (d.queue || []).filter(id => { const p = room.players.get(id); return p && p.alive && id !== d.currentId; });
    if (!d.currentId && d.queue.length) d.currentId = d.queue.shift();
    d.nextId = d.queue.length ? d.queue[0] : null;
    if (d.currentId) {
      d.speakEndsAt = now() + 45 * 1000;
      room.speakerTimer = setTimeout(() => { room.speakerTimer = null; advanceSpeaker(room); }, 45 * 1000);
    } else d.speakEndsAt = 0;
    pushState(room);
  }
}
function startDebate(room) {
  const d = room.discussion;
  if (!d) return;
  d.stage = 'debate'; d.currentId = null; d.nextId = null; d.queue = []; d.speakEndsAt = 0;
  addHistory(room, 'discussion', 'Debat terbuka', 'Pernyataan selesai — debat terbuka pakai antrian angkat tangan (maks 45 dtk/giliran).', 'Semua sudah bicara — sekarang debat terbuka, angkat tangan untuk minta giliran.');
  setTimer(room, room.settings.timers.discussion, 'Debat terbuka', () => startVoting(room));
  pushState(room);
}
function advanceSpeaker(room) {
  const d = room.discussion;
  if (!d || room.phase !== 'discussion') return { ok: true };
  clearSpeakerTimer(room);
  if (d.stage === 'statements') { d.index++; runSpeaker(room); return { ok: true }; }
  if (d.stage === 'debate') { d.currentId = null; d.speakEndsAt = 0; runSpeaker(room); return { ok: true }; }
  return { ok: true };
}
function speakerDone(room, player, isNarrator) {
  const d = room.discussion;
  if (room.phase !== 'discussion' || !d || d.stage === 'bebas') return { error: 'Tidak ada giliran bicara sekarang.' };
  if (!isNarrator && player && d.currentId !== player.id && !player.isHost) return { error: 'Bukan giliranmu bicara.' };
  return advanceSpeaker(room);
}
function raiseHand(room, player) {
  const d = room.discussion;
  if (room.phase !== 'discussion' || !d || d.stage !== 'debate') return { error: 'Angkat tangan hanya saat debat terbuka.' };
  if (!player.alive) return { error: 'Kamu sudah mati.' };
  if (d.currentId === player.id) return { error: 'Kamu sedang bicara.' };
  if (!d.queue.includes(player.id)) d.queue.push(player.id);
  if (!d.currentId) runSpeaker(room); else pushState(room);
  return { ok: true };
}
function isBlockedVoter(room, p) { return room.plagueId === p.id || (room.quakeIds || []).includes(p.id); }
function startVoting(room) {
  clearTimer(room); clearSpeakerTimer(room);
  room.discussion = null;
  if (checkWin(room)) { const w = checkWin(room); endGame(room, w); return; }
  // Festival Desa (patch #3): diskusi & voting tetap jalan normal dan
  // hasilnya diumumkan, tapi kandidat terpilih TIDAK digantung —
  // lihat festivalNoHang() di tallyVotes/tallyRunoff.
  room.phase = 'voting'; room.votes = {}; room.voteTotals = null; room.abstainCount = 0; room.skipCount = 0; room.runoff = null;
  for (const p of room.players.values()) p.voted = false;
  setTimer(room, room.settings.timers.voting, room.skipCooldown ? 'Voting (Skip cooldown)' : 'Voting', () => tallyVotes(room));
  pushState(room);
}
function castVote(room, player, targetId) {
  if (room.phase !== 'voting') return { error: 'Bukan fase voting.' };
  if (!player.alive) return { error: 'Kamu sudah mati.' };
  if (room.plagueId === player.id) return { error: 'Kamu kena Wabah, tidak bisa voting.' };
  if ((room.quakeIds || []).includes(player.id)) return { error: 'Kamu kena Gempa Bumi, tidak bisa voting.' };
  // Skip menggantikan Abstain: pilihan eksplisit untuk tidak menggantung
  // siapa-siapa hari ini. Saat Skip cooldown, pilihan ini ditolak.
  if (targetId == null || targetId === '' || targetId === 'skip') {
    if (room.skipCooldown) return { error: 'Skip lagi cooldown hari ini — wajib memilih pemain.' };
    room.votes[player.id] = { skip: true };
    player.voted = true;
    const alive = alivePlayers(room).filter(p => !isBlockedVoter(room, p));
    if (Object.keys(room.votes).length >= alive.length) tallyVotes(room);
    else pushState(room);
    return { ok: true };
  }
  const target = room.players.get(targetId);
  if (!target || !target.alive) return { error: 'Target tidak valid.' };
  room.votes[player.id] = { targetId, weight: 1 }; // Suara Wali Kota hanya x2 saat seri — lihat tallyVotes.
  player.voted = true;
  const alive = alivePlayers(room).filter(p => !isBlockedVoter(room, p));
  if (Object.keys(room.votes).length >= alive.length) tallyVotes(room);
  else pushState(room);
  return { ok: true };
}
function afterNoElimination(room, note) {
  room.morning = { deaths: [], note };
  room.phase = 'tally';
  pushState(room);
  if (room.settings.narratorMode && room.narrator) {
    setTimer(room, 30, 'Hasil voting — Narator lanjut ronde berikutnya', () => nextRound(room));
    pushState(room);
    return;
  }
  room.tallyTimeout = setTimeout(() => nextRound(room), 4000);
}
function festivalNoHang(room, out, detail, totalsStr, skipVotes) {
  // Festival Desa: hasil voting diumumkan, kandidat dilindungi festival
  // (lewati Pembelaan/Eksekusi). Cooldown Skip/Selamatkan TIDAK berubah.
  room.pendingOut = null;
  log(room, `Festival Desa: ${out.name} terpilih voting, tapi festival melindunginya — tidak ada yang digantung hari ini.`);
  addHistory(room, 'event', 'Festival Desa melindungi kandidat', `${detail} — Rekap: ${totalsStr}. ${out.name} terpilih, tapi Festival Desa melindunginya: tidak ada yang digantung, tanpa Pembelaan/Eksekusi. Cooldown Skip/Selamatkan lanjut apa adanya.`, `Desa memilih ${out.name}, tapi Festival Desa melindunginya — hari ini tidak ada yang digantung.`);
  afterNoElimination(room, `Festival Desa: ${out.name} terpilih voting, tapi dilindungi festival — tidak ada yang digantung hari ini.`);
}
function tallyVotes(room) {
  clearTimer(room);
  const wasCooldown = !!room.skipCooldown;
  const totals = {};
  let skipVotes = 0;
  const eligible = alivePlayers(room).filter(p => !isBlockedVoter(room, p));
  const detailParts = [];
  for (const p of eligible) {
    const v = room.votes[p.id];
    if (!v) {
      // Tidak milih sampai timer habis: jadi Skip kalau Skip tersedia;
      // kalau Skip cooldown, suaranya hangus (tidak dihitung, tanpa hukuman).
      if (!wasCooldown) { skipVotes++; detailParts.push(`${p.name} tidak milih → Skip`); }
      else detailParts.push(`${p.name} tidak milih (suara hangus)`);
      continue;
    }
    if (v.skip || v.abstain) { skipVotes++; detailParts.push(`${p.name} → Skip`); continue; }
    totals[v.targetId] = (totals[v.targetId] || 0) + (v.weight || 1);
    detailParts.push(`${p.name} → ${pname(room, v.targetId)}${p.role === 'mayor' ? ' (Wali Kota)' : ''}`);
  }
  room.voteTotals = totals;
  room.skipCount = skipVotes;
  room.abstainCount = skipVotes; // kompatibilitas tampilan lama
  let entries = Object.entries(totals).sort((a, b) => b[1] - a[1]);
  const dayVoteDetail = detailParts.join(' • ');
  const totalsStr = () => (entries.map(([id, n]) => `${pname(room, id)} ${n}`).join(' • ') || 'tidak ada suara kandidat') + ` • Skip ${skipVotes}`;
  let dayTotalsStr = totalsStr();
  room.phase = 'tally';
  const topVotes = entries.length ? entries[0][1] : 0;
  // Skip menang HANYA kalau suaranya melebihi kandidat teratas.
  // Seri Skip vs kandidat = kandidat lanjut ke pembelaan.
  if (!wasCooldown && skipVotes > topVotes) {
    if (room.event === 'festival') {
      // Festival: Skip menang tidak memulai cooldown Skip (patch #3).
      log(room, `Voting: Skip menang (${skipVotes} suara) di Festival Desa — tidak ada yang digantung, cooldown Skip tidak dimulai.`);
      addHistory(room, 'voting', 'Skip menang (Festival)', `${dayVoteDetail} — Rekap: ${dayTotalsStr}. Tidak ada yang digantung; Festival Desa membuat cooldown Skip tidak dimulai.`, 'Desa memilih Skip di hari festival — tidak ada yang digantung.');
      afterNoElimination(room, 'Festival Desa: Skip menang — tidak ada yang digantung hari ini.');
      return;
    }
    room.skipCooldown = true;
    log(room, `Voting: Skip menang (${skipVotes} suara) — tidak ada yang digantung. Besok Skip cooldown.`);
    addHistory(room, 'voting', 'Skip menang', `${dayVoteDetail} — Rekap: ${dayTotalsStr}. Tidak ada yang digantung; besok Skip dikunci (cooldown).`, `Desa memilih Skip — tidak ada yang digantung hari ini. Besok desa wajib memilih.`);
    afterNoElimination(room, 'Skip menang — tidak ada yang digantung. Besok Skip cooldown.');
    return;
  }
  if (!entries.length || (entries.length > 1 && entries[0][1] === entries[1][1])) {
    const mayor = alivePlayers(room).find(p => p.role === 'mayor');
    let broken = false;
    if (entries.length > 1 && mayor) {
      const mv = room.votes[mayor.id];
      if (mv && mv.targetId && totals[mv.targetId] === entries[0][1]) {
        totals[mv.targetId] += 1;
        entries = Object.entries(totals).sort((a, b) => b[1] - a[1]);
        dayTotalsStr = totalsStr();
        broken = true;
      }
    }
    if (!broken) {
      if (entries.length > 1) {
        // Patch #2: voting seri -> voting ulang (runoff) di antara
        // kandidat yang seri saja. Skip tidak ikut; kandidat seri
        // tidak ikut memilih.
        const tied = entries.filter(([, c]) => c === entries[0][1]).map(([id]) => id);
        startRunoff(room, tied, { wasCooldown, detail: dayVoteDetail, totals: dayTotalsStr, skipVotes });
        return;
      }
      // Tidak ada suara kandidat sama sekali: cooldown Skip (kalau
      // sedang jalan) LANJUT, tidak hangus.
      log(room, 'Voting tidak ada kandidat: tidak ada yang dikeluarkan.');
      addHistory(room, 'voting', 'Voting siang seri', `${dayVoteDetail} — Rekap: ${dayTotalsStr}. Tidak ada kandidat.${wasCooldown ? ' Cooldown Skip lanjut ke hari voting berikutnya.' : ''}`, 'Voting siang tidak menghasilkan kandidat — tidak ada yang dikeluarkan desa hari ini.');
      afterNoElimination(room, wasCooldown ? 'Tidak ada kandidat. Cooldown Skip lanjut besok.' : 'Tidak ada kandidat.');
      return;
    }
    room.tieBrokenNote = ' Wali Kota memecah seri — suaranya dihitung dua.';
  }
  const out = room.players.get(entries[0][0]);
  if (room.event === 'festival') { festivalNoHang(room, out, dayVoteDetail, dayTotalsStr, skipVotes); return; }
  room.skipCooldown = false; // kandidat terpilih: cooldown Skip selesai
  startDefense(room, out, entries, dayVoteDetail, dayTotalsStr, skipVotes);
}
// ---- Voting ulang siang (runoff, patch #2) ----
// Voting seri (setelah suara Wali Kota x2 dicoba) -> satu kali voting
// ulang, pilihan hanya kandidat yang seri. Kandidat seri TIDAK ikut
// memilih; Skip tidak tersedia; tidak milih = suara hangus. Wali Kota
// (kalau hidup, bukan kandidat, bisa vote) tetap x2 saat seri di
// voting ulang. Masih seri / tidak ada suara = tidak ada yang
// dikeluarkan, cooldown Skip lanjut (belum ada kandidat terpilih).
function startRunoff(room, tiedIds, ctx) {
  room.runoff = { candidates: tiedIds.slice(), votes: {}, wasCooldown: !!ctx.wasCooldown, detail: ctx.detail, totals: ctx.totals, skipVotes: ctx.skipVotes || 0 };
  room.phase = 'runoff';
  const names = tiedIds.map(id => pname(room, id)).join(', ');
  log(room, `Voting seri antara ${names} — voting ulang.`);
  addHistory(room, 'voting', 'Voting seri — voting ulang', `${ctx.detail} — Rekap: ${ctx.totals}. Seri antara ${names} — desa voting ulang, kandidat seri tidak ikut memilih.`, `Voting desa seri antara ${names} — desa voting ulang untuk menentukan kandidat.`);
  setTimer(room, room.settings.timers.voting, 'Voting Ulang', () => tallyRunoff(room));
  pushState(room);
}
function runoffEligible(room) {
  return alivePlayers(room).filter(p => !isBlockedVoter(room, p) && !(room.runoff && room.runoff.candidates.includes(p.id)));
}
function castRunoffVote(room, player, targetId) {
  if (room.phase !== 'runoff' || !room.runoff) return { error: 'Bukan fase voting ulang.' };
  if (!player.alive) return { error: 'Kamu sudah mati.' };
  if (isBlockedVoter(room, player)) return { error: 'Kamu tidak bisa voting hari ini.' };
  if (room.runoff.candidates.includes(player.id)) return { error: 'Kandidat yang seri tidak ikut memilih di voting ulang.' };
  if (!room.runoff.candidates.includes(targetId)) return { error: 'Voting ulang hanya boleh memilih kandidat yang seri.' };
  const target = room.players.get(targetId);
  if (!target || !target.alive) return { error: 'Target tidak valid.' };
  room.runoff.votes[player.id] = { targetId, weight: 1 };
  player.voted = true;
  const eligible = runoffEligible(room);
  if (eligible.length && Object.keys(room.runoff.votes).length >= eligible.length) tallyRunoff(room);
  else pushState(room);
  return { ok: true };
}
function tallyRunoff(room) {
  clearTimer(room);
  const ro = room.runoff;
  if (!ro) return;
  room.runoff = null;
  const totals = {};
  const detailParts = [];
  for (const p of runoffEligible(room)) {
    const v = ro.votes[p.id];
    if (!v) { detailParts.push(`${p.name} tidak milih (suara hangus)`); continue; }
    totals[v.targetId] = (totals[v.targetId] || 0) + (v.weight || 1);
    detailParts.push(`${p.name} → ${pname(room, v.targetId)}${p.role === 'mayor' ? ' (Wali Kota)' : ''}`);
  }
  for (const id of ro.candidates) if (totals[id] == null) totals[id] = 0;
  let entries = Object.entries(totals).sort((a, b) => b[1] - a[1]);
  const runoffDetail = detailParts.join(' • ') || 'tidak ada suara voting ulang';
  const runoffTotalsStr = entries.map(([id, n]) => `${pname(room, id)} ${n}`).join(' • ');
  room.voteTotals = totals;
  room.skipCount = 0; room.abstainCount = 0;
  let broken = false;
  if (entries.length > 1 && entries[0][1] === entries[1][1] && entries[0][1] > 0) {
    const mayor = alivePlayers(room).find(p => p.role === 'mayor');
    if (mayor && !ro.candidates.includes(mayor.id) && !isBlockedVoter(room, mayor)) {
      const mv = ro.votes[mayor.id];
      if (mv && mv.targetId && totals[mv.targetId] === entries[0][1]) {
        totals[mv.targetId] += 1;
        entries = Object.entries(totals).sort((a, b) => b[1] - a[1]);
        broken = true;
        room.tieBrokenNote = ' Wali Kota memecah seri voting ulang — suaranya dihitung dua.';
      }
    }
  }
  const top = entries.length ? entries[0][1] : 0;
  if (!entries.length || top === 0 || (entries.length > 1 && entries[0][1] === entries[1][1])) {
    // Masih seri / tidak ada suara: tidak ada kandidat, cooldown Skip lanjut.
    log(room, 'Voting ulang masih seri: tidak ada yang dikeluarkan.');
    addHistory(room, 'voting', 'Voting ulang seri', `Voting ulang: ${runoffDetail} — Rekap voting ulang: ${runoffTotalsStr}. Masih seri, tidak ada kandidat.${ro.wasCooldown ? ' Cooldown Skip lanjut.' : ''}`, 'Voting ulang desa masih seri — tidak ada yang dikeluarkan hari ini.');
    afterNoElimination(room, ro.wasCooldown ? 'Voting ulang masih seri. Cooldown Skip lanjut besok.' : 'Voting ulang masih seri — tidak ada kandidat.');
    return;
  }
  const out = room.players.get(entries[0][0]);
  if (room.event === 'festival') { festivalNoHang(room, out, `${ro.detail} • Voting ulang: ${runoffDetail}`, `${ro.totals} • Voting ulang: ${runoffTotalsStr}`, ro.skipVotes || 0); return; }
  room.skipCooldown = false; // kandidat terpilih: cooldown Skip selesai
  addHistory(room, 'voting', 'Voting ulang', `Voting ulang: ${runoffDetail} — Rekap voting ulang: ${runoffTotalsStr}.${broken ? ' Wali Kota memecah seri.' : ''} ${out.name} terpilih.`, `Voting ulang desa memilih ${out.name} — sekarang dia membela diri.`);
  startDefense(room, out, entries, `${ro.detail} • Voting ulang: ${runoffDetail}`, `${ro.totals} • Voting ulang: ${runoffTotalsStr}`, ro.skipVotes || 0);
}
function startDefense(room, out, entries, dayVoteDetail, dayTotalsStr, skipVotes) {
  room.pendingOut = { id: out.id, name: out.name, votes: entries[0][1], detail: dayVoteDetail, totals: dayTotalsStr, abstains: skipVotes, skipVotes };
  room.phase = 'defense';
  log(room, `Voting: ${out.name} terpilih (${entries[0][1]} suara) — fase pembelaan.`);
  addHistory(room, 'voting', 'Voting siang', `${dayVoteDetail} — Rekap: ${dayTotalsStr}.${room.tieBrokenNote || ''} ${out.name} terpilih (${entries[0][1]} suara), masuk fase pembelaan.`, `Siang harinya, desa memilih ${out.name} dengan ${entries[0][1]} suara — sekarang dia membela diri.`);
  room.tieBrokenNote = null;
  addHistory(room, 'defense', `Pembelaan ${out.name}`, `${out.name} membela diri (${room.settings.timers.defense} dtk). Chat tetap terbuka.`, `${out.name} diberi kesempatan membela diri sebelum desa memutuskan.`);
  setTimer(room, room.settings.timers.defense, `Pembelaan: ${out.name}`, () => startExecution(room));
  pushState(room);
}
function startExecution(room) {
  clearTimer(room);
  if (!room.pendingOut) return;
  const cand = room.players.get(room.pendingOut.id);
  if (!cand || !cand.alive) { room.pendingOut = null; afterNoElimination(room, 'Kandidat sudah mati sebelum eksekusi.'); return; }
  room.phase = 'execution';
  room.executionVotes = {};
  setTimer(room, room.settings.timers.voting, room.saveCooldown ? 'Keputusan Eksekusi (Selamatkan cooldown)' : 'Keputusan Eksekusi', () => tallyExecution(room));
  pushState(room);
}
function castExecutionVote(room, player, choice) {
  if (room.phase !== 'execution') return { error: 'Bukan fase keputusan eksekusi.' };
  if (!player.alive) return { error: 'Kamu sudah mati.' };
  if (room.pendingOut && player.id === room.pendingOut.id) return { error: 'Kandidat eksekusi tidak ikut memilih Gantung/Selamatkan.' };
  if (isBlockedVoter(room, player)) return { error: 'Kamu tidak bisa voting hari ini.' };
  if (choice !== 'gantung' && choice !== 'selamatkan') return { error: 'Pilihan tidak valid.' };
  if (choice === 'selamatkan' && room.saveCooldown) return { error: 'Selamatkan lagi cooldown — hari ini hanya bisa Gantung.' };
  room.executionVotes[player.id] = choice;
  const eligible = alivePlayers(room).filter(p => !isBlockedVoter(room, p) && !(room.pendingOut && p.id === room.pendingOut.id));
  if (eligible.length && Object.keys(room.executionVotes).length >= eligible.length) tallyExecution(room);
  else pushState(room);
  return { ok: true };
}
function tallyExecution(room) {
  clearTimer(room);
  const po = room.pendingOut;
  if (!po) return;
  let hang = 0, save = 0;
  const detailParts = [];
  for (const p of alivePlayers(room)) {
    if (p.id === po.id) { detailParts.push(`${p.name} kandidat — tidak ikut memilih`); continue; }
    if (isBlockedVoter(room, p)) { detailParts.push(`${p.name} tidak bisa voting`); continue; }
    const c = room.executionVotes[p.id];
    if (!c) { detailParts.push(`${p.name} tidak milih (suara hangus)`); continue; }
    if (c === 'selamatkan') save++; else hang++;
    detailParts.push(`${p.name} → ${c === 'selamatkan' ? 'Selamatkan' : 'Gantung'}`);
  }
  const detail = detailParts.join(' • ');
  // Selamatkan menang hanya kalau suaranya MELEBIHI Gantung.
  // Seri / tidak ada suara = Gantung.
  if (!room.saveCooldown && save > hang) {
    room.saveCooldown = true;
    room.pendingOut = null;
    log(room, `Keputusan eksekusi: Selamatkan menang ${save}–${hang} — ${po.name} batal digantung. Eksekusi berikutnya Selamatkan cooldown.`);
    addHistory(room, 'execution', 'Selamatkan menang', `${detail} — Gantung ${hang} vs Selamatkan ${save}. ${po.name} batal digantung; Selamatkan cooldown di eksekusi berikutnya. Veto Wali Kota tidak terpakai.`, `Desa memilih menyelamatkan ${po.name} — dia batal digantung hari ini.`);
    afterNoElimination(room, `${po.name} diselamatkan desa (${save}–${hang}). Selamatkan cooldown berikutnya.`);
    return;
  }
  addHistory(room, 'execution', 'Gantung menang', `${detail} — Gantung ${hang} vs Selamatkan ${save}${room.saveCooldown ? ' (Selamatkan cooldown)' : ''}.`, `Desa memutuskan menggantung ${po.name}.`);
  const out = room.players.get(po.id);
  if (!out || !out.alive) { room.pendingOut = null; afterNoElimination(room, 'Kandidat sudah mati sebelum eksekusi.'); return; }
  // Veto Wali Kota hanya setelah hasil Gantung.
  const mayor = alivePlayers(room).find(p => p.role === 'mayor');
  if (mayor && mayor.id !== out.id && !room.mayorVetoUsed) {
    room.phase = 'veto';
    log(room, `Eksekusi: Gantung menang (${hang}–${save}) — Wali Kota memutuskan veto.`);
    setTimer(room, 20, 'Veto Wali Kota', () => resolveMayorVeto(room, true));
    pushState(room);
    return;
  }
  room.pendingOut = null;
  finishTally(room, out, [[po.id, po.votes]], po.detail, po.totals, po.skipVotes || 0);
}
function resolveMayorVeto(room, approve) {
  clearTimer(room);
  const po = room.pendingOut;
  if (!po) return;
  room.mayorVetoUsed = true; // Veto hanya 1x sepanjang game (nerf 2026-12-06)
  room.pendingOut = null;
  if (!approve) {
    const out = room.players.get(po.id);
    log(room, `Wali Kota membatalkan hukuman gantung ${po.name}.`);
    addHistory(room, 'veto', 'Veto Wali Kota', `Wali Kota membatalkan hukuman ${po.name} (${po.votes} suara). Tidak ada yang dikeluarkan hari ini.${room.saveCooldown ? ' Cooldown Selamatkan lanjut.' : ''}`, `Wali Kota membatalkan hukuman ${po.name} — desa tidak jadi menggantung siapa pun hari ini.`);
    room.morning = { deaths: [], note: `Veto Wali Kota: ${po.name} batal digantung.` };
    room.phase = 'tally';
    pushState(room);
    if (room.settings.narratorMode && room.narrator) {
      setTimer(room, 30, 'Hasil voting — Narator lanjut ronde berikutnya', () => nextRound(room));
      pushState(room);
      return;
    }
    room.tallyTimeout = setTimeout(() => nextRound(room), 4000);
    return;
  }
  const out = room.players.get(po.id);
  if (!out || !out.alive) { nextRound(room); return; }
  addHistory(room, 'veto', 'Veto Wali Kota', `Wali Kota menyetujui hukuman ${po.name} (${po.votes} suara).`, `Wali Kota menyetujui hukuman — ${po.name} digantung.`);
  finishTally(room, out, [[po.id, po.votes]], po.detail, po.totals, po.abstains);
}
function finishTally(room, out, entries, dayVoteDetail, dayTotalsStr, abstains) {
  room.saveCooldown = false; // eksekusi berakhir dengan gantungan: cooldown Selamatkan selesai
  if (out.role === 'tanner') { endGame(room, { winner: 'tanner', text: `Badut (${out.name}) menang! Dia berhasil dikeluarkan lewat voting.` }); return; }
  const deaths = killPlayer(room, out, 'dikeluarkan lewat voting'); // murka Cub (kalau out Cub) sudah dicatat killPlayer
  if (out.role === 'hunter') hunterAutoShot(room, out, deaths);
  room.morning = { deaths: deaths.map(p => ({ id: p.id, name: p.name, role: p.role, roleName: ROLES[p.role].name })) };
  log(room, `${out.name} dikeluarkan lewat voting (${entries[0][1]} suara).`);
  addHistory(room, 'voting', 'Voting siang', `${dayVoteDetail} — Rekap: ${dayTotalsStr}.${abstains ? ` Skip: ${abstains}.` : ''}${room.tieBrokenNote || ''} ${out.name} dikeluarkan (${entries[0][1]} suara).`, `Siang harinya, desa mengeluarkan ${out.name} dengan ${entries[0][1]} suara.`);
  room.tieBrokenNote = null;
  room.phase = 'tally';
  pushState(room);
  const win = checkWin(room);
  if (win) { endGame(room, win); return; }
  if (room.settings.narratorMode && room.narrator) {
    setTimer(room, 30, 'Hasil voting — Narator lanjut ronde berikutnya', () => nextRound(room));
    pushState(room);
    return;
  }
  room.tallyTimeout = setTimeout(() => nextRound(room), 4000);
}
function nextRound(room) { if (room.tallyTimeout) { clearTimeout(room.tallyTimeout); room.tallyTimeout = null; } room.round++; startNight(room, false); }
// ---- Kontrol Narator: tombol Lanjut memajukan fase ----
// Event -> malam, malam -> langkah berikut, pagi -> diskusi,
// diskusi -> voting, voting -> tally, tally -> ronde berikut,
// reveal -> mulai Ronde 1. Timer tetap jadi pengaman kalau Narator AFK.
function narratorNext(room) {
  if (room.phase === 'event') { clearTimer(room); rollEvent(room); proceedNightSteps(room, !!room._nightFirst); return { ok: true }; }
  if (room.phase === 'reveal') { startNight(room, true); return { ok: true }; }
  if (room.phase === 'night') { advanceNightStep(room); return { ok: true }; }
  if (room.phase === 'morning') { startDiscussion(room); return { ok: true }; }
  if (room.phase === 'discussion') { startVoting(room); return { ok: true }; }
  if (room.phase === 'voting') { tallyVotes(room); return { ok: true }; }
  if (room.phase === 'runoff') { tallyRunoff(room); return { ok: true }; }
  if (room.phase === 'defense') { startExecution(room); return { ok: true }; }
  if (room.phase === 'execution') { tallyExecution(room); return { ok: true }; }
  if (room.phase === 'veto') { return { error: 'Veto adalah hak Wali Kota, bukan Narator.' }; }
  if (room.phase === 'tally') { nextRound(room); return { ok: true }; }
  return { error: 'Tidak ada fase yang bisa dilanjutkan sekarang.' };
}
function checkWin(room) {
  const alive = alivePlayers(room);
  if (!alive.length) return { winner: 'village', text: 'Tidak ada yang tersisa.' };
  // Blight menang kalau >=90% pemain hidup selain Blight terinfeksi (nerf 2026-12-06: dulu 75% dari semua yang hidup; penyebut dikecualikan Blight sendiri).
  const blight = alive.find(p => p.role === 'blight');
  if (blight && alive.length > 0) {
    const infectedAlive = alive.filter(p => p.infected).length;
    if (infectedAlive >= Math.ceil((alive.length - 1) * 0.90)) return { winner: 'blight', text: `Wabah (${blight.name}) menang! ${infectedAlive} dari ${alive.length} pemain hidup sudah terinfeksi wabah.` };
  }
  // Serial Killer sendirian.
  if (alive.length === 1 && alive[0].role === 'serial') return { winner: 'serial', text: `Pembunuh Berantai (${alive[0].name}) menang sendirian.` };
  // Lone Wolf sendirian.
  if (alive.length === 1 && alive[0].role === 'lone') return { winner: 'lone', text: `Serigala Tunggal (${alive[0].name}) menang sendirian.` };
  // Peran netral soliter sendirian (Doppelgänger / Survivor).
  if (alive.length === 1 && (alive[0].role === 'doppel' || alive[0].role === 'survivor')) return { winner: alive[0].role, text: `${ROLES[alive[0].role].name} (${alive[0].name}) menang sendirian — yang tersisa hanya dia.` };
  // Sepasang kekasih tersisa berdua.
  if (alive.length === 2 && alive[0].loverId === alive[1].id) return { winner: 'lovers', text: `Sepasang kekasih (${alive[0].name} & ${alive[1].name}) menang bersama.` };
  const wolves = alive.filter(p => effectiveTeam(room, p) === 'wolf');
  const villagers = alive.filter(p => effectiveTeam(room, p) === 'village');
  const survivorAlive = alive.find(p => p.role === 'survivor');
  const survNote = survivorAlive ? ` Penyintas (${survivorAlive.name}) juga menang karena masih hidup.` : '';
  if (!wolves.length) return { winner: 'village', text: 'Semua tim Serigala sudah habis. Warga menang!' + survNote };
  if (room.settings && room.settings.badWinMode === 'habisi') {
    const goodAlive = alive.filter(p => { const f = factionOf(room, p); return f === 'good' || f === 'Mayor'; });
    if (!goodAlive.length) return { winner: 'wolf', text: 'Semua Pihak Baik sudah habis. Serigala menang!' + survNote };
  } else if (wolves.length >= villagers.length && villagers.length > 0) return { winner: 'wolf', text: 'Jumlah Serigala sudah sama dengan Warga. Serigala menang!' + survNote };
  if (wolves.length === 0 && villagers.length === 0) return { winner: 'neutral', text: 'Hanya peran netral yang tersisa.' };
  return null;
}
function endGame(room, win) {
  clearTimer(room); clearSpeakerTimer(room); room.phase = 'ended'; room.winner = win.winner; room.winText = win.text;
  log(room, win.text);
  addHistory(room, 'game', 'Game selesai', win.text, win.text);
  pushState(room);
}

// ---- Anti-bot ringan: rate limit join gagal per IP ----
function joinAllowed(ip) {
  const rec = failedJoins.get(ip);
  if (rec && rec.until > now()) return false;
  return true;
}
function recordFailedJoin(ip) {
  const rec = failedJoins.get(ip) || { count: 0, until: 0 };
  rec.count++;
  if (rec.count >= 5) { rec.until = now() + 60 * 1000; rec.count = 0; } // cooldown 1 menit
  failedJoins.set(ip, rec);
}
setInterval(() => { // bersih-bersih room kedaluwarsa tiap menit
  const cutoff = now() - ROOM_TTL_MIN * 60 * 1000;
  for (const [code, room] of rooms) if (room.lastActivity < cutoff) { clearTimer(room); rooms.delete(code); }
}, 60 * 1000);

// ---- HTTP + WebSocket ----
const server = http.createServer((req, res) => {
  if (req.url === '/health') { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ ok: true, rooms: rooms.size })); return; }
  res.writeHead(200, { 'Content-Type': 'text/plain' }); res.end('werewolf-server ok');
});
const wss = new WebSocketServer({ server });
wss.on('connection', (ws, req) => {
  const ip = req.headers['x-forwarded-for']?.split(',')[0]?.trim() || req.socket.remoteAddress || 'unknown';
  ws._ip = ip; ws._msgCount = 0; ws._msgReset = now();
  ws.on('message', raw => {
    // Rate limit pesan: maks 30 pesan / 10 detik per koneksi.
    if (now() - ws._msgReset > 10 * 1000) { ws._msgCount = 0; ws._msgReset = now(); }
    if (++ws._msgCount > 30) { send(ws, { type: 'error', message: 'Terlalu banyak pesan, pelan-pelan.' }); return; }
    let msg; try { msg = JSON.parse(raw.toString()); } catch (_) { return; }
    handle(ws, msg, ip);
  });
  ws.on('close', () => {
    const room = ws._room;
    // Narator terputus: pertahankan slot + namanya, dia bisa reconnect
    // dengan nama + kode yang sama. Game tidak mati — timer tetap jalan.
    if (room && ws._narrator && room.narrator && room.narrator.id === ws._narratorId) {
      room.narrator.ws = null;
      log(room, `Narator ${room.narrator.name} terputus (bisa reconnect).`);
      pushState(room);
      return;
    }
    const p = room && room.players.get(ws._playerId);
    if (!p) return;
    p.ws = null; // tetap di room untuk reconnect; peran & status hidup dipertahankan
    log(room, `${p.name} terputus (bisa reconnect).`);
    if (p.isHost) { // migrasi host ke pemain hidup tertua yang masih terhubung
      const next = [...room.players.values()].find(x => x.alive && x.ws && x.id !== p.id);
      if (next) { p.isHost = false; next.isHost = true; log(room, `${next.name} jadi Room Master baru.`); }
    }
    pushState(room);
  });
});
function handle(ws, msg, ip) {
  if (msg.type === 'create_room') {
    if (!msg.name) return send(ws, { type: 'error', message: 'Nama wajib diisi.' });
    const r = createRoom(ws, msg.name, msg.settings);
    if (r.error) return send(ws, { type: 'error', message: r.error });
    if (r.narrator) return send(ws, stateFor(r.room, null, r.narrator));
    return send(ws, stateFor(r.room, r.player));
  }
  if (msg.type === 'join_room') {
    if (!joinAllowed(ip)) return send(ws, { type: 'error', message: 'Terlalu banyak percobaan gagal. Tunggu 1 menit.' });
    const room = rooms.get(String(msg.code || '').toUpperCase());
    if (!room) { recordFailedJoin(ip); return send(ws, { type: 'error', message: 'Kode room tidak ditemukan.' }); }
    // Reconnect Narator: nama sama dengan Narator room itu dan slot-nya
    // sedang terputus — tidak perlu centang apa pun, cukup nama + kode.
    if (room.narrator && room.narrator.name === msg.name && !room.narrator.ws) {
      room.narrator.ws = ws; ws._room = room; ws._narrator = true; ws._narratorId = room.narrator.id;
      log(room, `Narator ${room.narrator.name} reconnect.`);
      return send(ws, stateFor(room, null, room.narrator));
    }
    if (room.narrator && room.narrator.name === msg.name) return send(ws, { type: 'error', message: 'Nama itu dipakai Narator room ini.' });
    if (msg.asNarrator) return send(ws, { type: 'error', message: 'Slot Narator sudah terisi atau namanya tidak cocok.' });
    // Reconnect HARUS dicek SEBELUM cek fase: pemain yang putus di tengah
    // game harus bisa kembali ke tempatnya (peran, fase, ronde yang sama)
    // tanpa refresh dan tanpa peran baru — reconnect tidak pernah bagi ulang.
    const existing = [...room.players.values()].find(p => p.name === msg.name && !p.ws);
    if (existing) { existing.ws = ws; ws._room = room; ws._playerId = existing.id; log(room, `${existing.name} reconnect.`); return pushState(room); }
    if (room.phase !== 'lobby' && room.phase !== 'room') return send(ws, { type: 'error', message: 'Game sudah dimulai.' });
    if (room.players.size >= MAX_PLAYERS) return send(ws, { type: 'error', message: 'Room penuh.' });
    if ([...room.players.values()].some(p => p.name === msg.name)) return send(ws, { type: 'error', message: 'Nama sudah dipakai di room ini.' });
    const p = addPlayer(room, ws, msg.name, false);
    log(room, `${p.name} bergabung.`);
    return pushState(room);
  }
  // ---- Pesan dari Narator (koneksi terpisah, bukan pemain) ----
  const roomN = ws._room;
  if (roomN && ws._narrator && roomN.narrator && roomN.narrator.id === ws._narratorId) {
    const narr = roomN.narrator;
    roomN.lastActivity = now();
    if (msg.type === 'update_settings' && roomN.phase === 'lobby') {
      // update_settings tidak boleh mengubah Mode Narator — itu hanya
      // lewat set_narrator (toggle di Pengaturan Room Master).
      const prevNarr = roomN.settings.narratorMode;
      roomN.settings = sanitizeSettings(msg.settings);
      roomN.settings.narratorMode = prevNarr;
      return pushState(roomN);
    }
    if (msg.type === 'set_narrator' && roomN.phase === 'lobby') {
      if (msg.on === false) { convertToPlayer(roomN, narr); return pushState(roomN); }
      return send(ws, { type: 'error', message: 'Kamu sudah jadi Narator.' });
    }
    if (msg.type === 'to_room' && roomN.phase === 'lobby') {
      roomN.phase = 'room'; return pushState(roomN);
    }
    if (msg.type === 'start_game') {
      const r = startGame(roomN); if (r.error) return send(ws, { type: 'error', message: r.error });
      return pushState(roomN);
    }
    if (msg.type === 'begin_play') {
      if (roomN.phase !== 'reveal') return send(ws, { type: 'error', message: 'Belum waktunya mulai.' });
      startNight(roomN, true);
      return pushState(roomN);
    }
    if (msg.type === 'speaker_skip') { const r = speakerDone(roomN, null, true); if (r.error) return send(ws, { type: 'error', message: r.error }); return pushState(roomN); }
    if (msg.type === 'defense_done') { if (roomN.phase !== 'defense') return send(ws, { type: 'error', message: 'Bukan fase pembelaan.' }); startExecution(roomN); return pushState(roomN); }
    if (msg.type === 'narrator_next') {
      const r = narratorNext(roomN); if (r.error) return send(ws, { type: 'error', message: r.error });
      return pushState(roomN);
    }
    if (msg.type === 'narrator_pick_event') {
      if (roomN.phase !== 'event') return send(ws, { type: 'error', message: 'Bukan waktunya memilih event.' });
      if (msg.event !== 'none' && !EVENTS[msg.event]) return send(ws, { type: 'error', message: 'Event tidak dikenal.' });
      clearTimer(roomN);
      rollEvent(roomN, msg.event, 'manual');
      proceedNightSteps(roomN, !!roomN._nightFirst);
      return pushState(roomN);
    }
    if (msg.type === 'chat') {
      if (typeof msg.text !== 'string' || !msg.text.trim()) return;
      // Narator memantau chat Serigala dan boleh mengumumkan di sana
      // (badge emas, sama seperti di Mode Demo) — tapi TIDAK PERNAH
      // mengirim sebagai Serigala: pesannya selalu bertanda Narator.
      const m = { name: narr.name, text: msg.text.slice(0, 200), narrator: true };
      if (msg.channel === 'wolf') roomN.wolfChat.push(m); else roomN.chat.push(m);
      return pushState(roomN);
    }
    if (msg.type === 'play_again' && roomN.phase === 'ended') {
      for (const p of roomN.players.values()) { p.role = null; p.alive = true; p.loverId = null; p.voted = false; p.ready = false; p.infected = false; p.bullets = 0; p.shields = 0; p.deathRound = null; p.pendingCopy = null; p.blightLastRound = 0; p.doctorLastRound = 0; p.guardianLastTarget = null; }
      roomN.phase = 'lobby'; roomN.winner = null; roomN.winText = null; roomN.round = 0; roomN.infected = new Set(); roomN.enraged = false; roomN.cubDiedTonight = false; roomN.pendingOut = null; roomN.quakeIds = null; roomN.mayorVetoUsed = false; roomN.pendingLovers = null; roomN.skipCooldown = false; roomN.saveCooldown = false; roomN.discussion = null; roomN.executionVotes = {}; roomN.runoff = null; roomN.lastEvent = null; roomN.pasarBonusUsed = false;
      return pushState(roomN);
    }
    if (msg.type === 'leave') {
      roomN.narrator = null;
      log(roomN, 'Narator keluar dari room.');
      return pushState(roomN);
    }
    return send(ws, { type: 'error', message: 'Perintah tidak dikenal untuk Narator.' });
  }
  const room = ws._room; const player = room && room.players.get(ws._playerId);
  if (!room || !player) return send(ws, { type: 'error', message: 'Kamu belum masuk room.' });
  room.lastActivity = now();
  if (msg.type === 'update_settings' && player.isHost && room.phase === 'lobby') {
    // update_settings tidak boleh mengubah Mode Narator — itu hanya
    // lewat set_narrator (toggle di Pengaturan Room Master).
    const prevNarr = room.settings.narratorMode;
    room.settings = sanitizeSettings(msg.settings);
    room.settings.narratorMode = prevNarr;
    return pushState(room);
  }
  if (msg.type === 'set_narrator' && room.phase === 'lobby') {
    if (!player.isHost) return send(ws, { type: 'error', message: 'Hanya Room Master yang bisa mengubah Mode Narator.' });
    if (msg.on === true) {
      if (room.narrator) return send(ws, { type: 'error', message: 'Slot Narator sudah terisi.' });
      convertToNarrator(room, player);
      return pushState(room);
    }
    return; // sudah pemain, tidak ada yang diubah
  }
  if (msg.type === 'to_room' && player.isHost && room.phase === 'lobby') {
    // Host selesai atur setting: pindah semua pemain ke Room (ruang tunggu).
    room.phase = 'room'; return pushState(room);
  }
  if (msg.type === 'ready' && room.phase === 'room') {
    player.ready = msg.ready === true;
    return pushState(room);
  }
  if (msg.type === 'start_game' && player.isHost) {
    const r = startGame(room); if (r.error) return send(ws, { type: 'error', message: r.error });
    return pushState(room);
  }
  if (msg.type === 'begin_play' && player.isHost) {
    // Host menekan Main setelah semua pemain melihat perannya di Room:
    // baru sekarang Ronde 1 (malam pertama) dimulai.
    if (room.phase !== 'reveal') return send(ws, { type: 'error', message: 'Belum waktunya mulai.' });
    startNight(room, true);
    return pushState(room);
  }
  if (msg.type === 'night_action') { const r = nightAction(room, player, msg); if (r.error) return send(ws, { type: 'error', message: r.error }); return; }
  if (msg.type === 'mayor_veto') {
    if (room.phase !== 'veto') return send(ws, { type: 'error', message: 'Bukan waktunya veto.' });
    if (player.role !== 'mayor' || !player.alive) return send(ws, { type: 'error', message: 'Hanya Wali Kota yang bisa veto.' });
    resolveMayorVeto(room, msg.approve !== false);
    return;
  }
  if (msg.type === 'sheriff_shot') { const r = sheriffShot(room, player, msg.targetId); if (r.error) return send(ws, { type: 'error', message: r.error }); return; }
  if (msg.type === 'vote' || msg.type === 'runoff_vote') { const r = room.phase === 'runoff' ? castRunoffVote(room, player, msg.targetId) : castVote(room, player, msg.targetId); if (r.error) return send(ws, { type: 'error', message: r.error }); return; }
  if (msg.type === 'host_next') { if (!player.isHost) return send(ws, { type: 'error', message: 'Hanya Room Master.' }); if (room.phase === 'discussion') { startVoting(room); return pushState(room); } if (room.phase === 'defense') { startExecution(room); return pushState(room); } if (room.phase === 'runoff') { tallyRunoff(room); return pushState(room); } if (room.phase === 'voting') { tallyVotes(room); return pushState(room); } if (room.phase === 'execution') { tallyExecution(room); return pushState(room); } return send(ws, { type: 'error', message: 'Tidak bisa lanjut sekarang.' }); }
  if (msg.type === 'speaker_done') { const r = speakerDone(room, player, false); if (r.error) return send(ws, { type: 'error', message: r.error }); return pushState(room); }
  if (msg.type === 'raise_hand') { const r = raiseHand(room, player); if (r.error) return send(ws, { type: 'error', message: r.error }); return; }
  if (msg.type === 'defense_done') { if (room.phase !== 'defense' || !room.pendingOut) return send(ws, { type: 'error', message: 'Bukan fase pembelaan.' }); if (player.id !== room.pendingOut.id && !player.isHost) return send(ws, { type: 'error', message: 'Hanya kandidat atau Room Master yang bisa mengakhiri pembelaan.' }); startExecution(room); return pushState(room); }
  if (msg.type === 'execution_vote') { const r = castExecutionVote(room, player, msg.choice); if (r.error) return send(ws, { type: 'error', message: r.error }); return; }
  if (msg.type === 'chat') {
    if (typeof msg.text !== 'string' || !msg.text.trim()) return;
    // Dua kanal: 'village' untuk semua, 'wolf' hanya untuk tim Werewolf.
    // Chat Werewolf tidak pernah dikirim ke warga — stateFor memfilternya.
    if (msg.channel === 'wolf') {
      if (!isWolfTeam(player)) return send(ws, { type: 'error', message: 'Chat Werewolf hanya untuk tim Werewolf.' });
      room.wolfChat.push({ name: player.name, text: msg.text.slice(0, 200) });
    } else {
      room.chat.push({ name: player.name, text: msg.text.slice(0, 200) });
    }
    return pushState(room);
  }
  if (msg.type === 'hunter_shot') { // Hunter yang mati memilih target tembakan
    const r = hunterShot(room, player, msg.targetId); if (r.length) pushState(room); return;
  }
  if (msg.type === 'play_again' && player.isHost && room.phase === 'ended') {
    for (const p of room.players.values()) { p.role = null; p.alive = true; p.loverId = null; p.voted = false; p.ready = false; p.infected = false; p.bullets = 0; p.shields = 0; p.deathRound = null; p.pendingCopy = null; p.blightLastRound = 0; p.doctorLastRound = 0; p.guardianLastTarget = null; }
    room.phase = 'lobby'; room.winner = null; room.winText = null; room.round = 0; room.infected = new Set(); room.enraged = false; room.cubDiedTonight = false; room.pendingOut = null; room.quakeIds = null; room.mayorVetoUsed = false; room.pendingLovers = null; room.skipCooldown = false; room.saveCooldown = false; room.discussion = null; room.executionVotes = {}; room.runoff = null; room.lastEvent = null; room.pasarBonusUsed = false;
    return pushState(room);
  }
  if (msg.type === 'leave') {
    room.players.delete(player.id);
    if (player.isHost) { const next = [...room.players.values()][0]; if (next) next.isHost = true; }
    if (!room.players.size) { clearTimer(room); rooms.delete(room.code); return; }
    return pushState(room);
  }
}
server.listen(PORT, () => console.log(`werewolf-server listening on ${PORT}`));
