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
const MAX_PLAYERS = Number(process.env.MAX_PLAYERS_PER_ROOM || 20);
const CODE_LEN = 4;
const CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // tanpa I, O, 0, 1, L

// ---- Peran (15) ----
// team: 'wolf' | 'village' | 'solo' | 'lovers'
// night: urutan aksi malam. null = tidak ada aksi malam.
const ROLES = {
  werewolf:     { name: 'Werewolf',        team: 'wolf',    night: 'werewolf', max: 6,  desc: 'Tiap malam pilih 1 korban bersama pack.' },
  villager:     { name: 'Warga',           team: 'village', night: null,       max: 20, desc: 'Tanpa kekuatan. Menang lewat diskusi dan voting.' },
  seer:         { name: 'Peramal',         team: 'village', night: 'seer',     max: 1,  desc: 'Tiap malam cek 1 pemain: Werewolf atau bukan. Lycan terlihat seperti Werewolf.' },
  doctor:       { name: 'Dokter',          team: 'village', night: 'doctor',   max: 1,  desc: 'Tiap malam lindungi 1 pemain dari serangan Werewolf.' },
  witch:        { name: 'Witch',           team: 'village', night: 'witch',    max: 1,  desc: 'Punya 1 ramuan penyembuh dan 1 racun, masing-masing sekali pakai.' },
  hunter:       { name: 'Pemburu',         team: 'village', night: null,       max: 1,  desc: 'Saat mati, langsung menembak 1 pemain lain.' },
  cupid:        { name: 'Cupid',           team: 'village', night: 'cupid',    max: 1,  desc: 'Malam pertama: jodohkan 2 pemain jadi sepasang kekasih.' },
  mayor:        { name: 'Wali Kota',       team: 'village', night: null,       max: 1,  desc: 'Suara voting dihitung dua.' },
  apprentice:   { name: 'Murid Peramal',   team: 'village', night: null,       max: 1,  desc: 'Jadi Peramal kalau Peramal mati.' },
  mason:        { name: 'Mason',           team: 'village', night: null,       max: 3,  desc: 'Saling tahu sesama Mason sejak awal.' },
  minion:       { name: 'Pengkhianat',     team: 'wolf',    night: null,       max: 1,  desc: 'Tahu siapa Werewolf-nya, menang bersama mereka, tapi bukan Werewolf.' },
  alpha:        { name: 'Serigala Alpha',  team: 'wolf',    night: 'alpha',    max: 1,  desc: 'Sekali sepanjang game: ubah 1 warga jadi Werewolf.' },
  lone:         { name: 'Lone Wolf',       team: 'solo',    night: 'werewolf', max: 1,  desc: 'Berburu bersama pack, tapi menang hanya kalau tersisa sendirian.' },
  lycan:        { name: 'Lycan',           team: 'village', night: null,       max: 1,  desc: 'Warga biasa, tapi di mata Peramal terlihat seperti Werewolf.' },
  tanner:       { name: 'Tanner',          team: 'solo',    night: null,       max: 1,  desc: 'Menang sendirian kalau dikeluarkan lewat voting.' },
};
const WOLF_ROLES = ['werewolf', 'alpha', 'lone']; // peran yang ikut memilih korban
const NIGHT_ORDER = ['cupid', 'werewolf', 'alpha', 'witch', 'seer', 'doctor'];

// ---- Event acak tiap malam (8) ----
const EVENTS = {
  bulan_purnama: { name: 'Bulan Purnama', desc: 'Werewolf bisa pilih 2 korban malam ini.' },
  kabut:         { name: 'Kabut Tebal',   desc: 'Voting besok anonim: rekap hanya total suara.' },
  gerhana:       { name: 'Gerhana Bulan', desc: 'Werewolf dan Peramal tidak beraksi malam ini.' },
  anjing:        { name: 'Anjing Desa Menggonggong', desc: 'Tim 1 pemain acak terungkap besok pagi.' },
  badai:         { name: 'Badai Petir',   desc: 'Semua aksi malam gagal malam ini.' },
  wabah:         { name: 'Wabah',         desc: '1 pemain acak tidak bisa voting besok.' },
  pasar:         { name: 'Pasar Gelap',   desc: 'Witch dapat 1 ramuan ekstra. Kalau tidak ada Witch, Dokter bisa lindungi 2 pemain.' },
  sunyi:         { name: 'Malam Sunyi',   desc: 'Werewolf istirahat: tidak ada serangan malam ini.' },
};
// ---- Naskah Narator: dibacakan tiap fase (WA / Discord call) ----
const NARRATION = {
  lobby: 'Selamat datang di desa! Semua pemain sudah berkumpul — Narator akan membagikan peran.',
  room: 'Peran akan segera dibagikan. Semua pemain tekan Siap, lalu balik kartumu sendiri.',
  reveal: 'Peran sudah dibagikan. Hafalkan peranmu, jangan sampai ketahuan tetanggamu.',
  event: 'Malam ini ada event spesial. Narator memilih event malam ini.',
  night_cupid: 'Malam telah tiba. Cupid, bangunlah dan jodohkan dua hati dalam gelap.',
  night_werewolf: 'Malam telah tiba, para Werewolf bangunlah dan pilih mangsamu. Voting pack — suara terbanyak yang menang.',
  night_alpha: 'Serigala Alpha mengintai dalam gelap. Sekali sepanjang game, dia bisa mengubah seorang warga.',
  night_witch: 'Witch meracik ramuannya dalam diam. Heal untuk menyelamatkan, racun untuk membunuh.',
  night_seer: 'Peramal menerawang dalam gelap. Satu nama dibisikkan — Werewolf, atau bukan?',
  night_doctor: 'Dokter berjaga malam ini. Satu nyawa bisa dia lindungi dari serangan.',
  morning: 'Fajar menyingsing… ada yang tidak bangun pagi ini. Desa berkumpul dan mendengarkan kabar semalam.',
  discussion: 'Siang hari. Desa berdiskusi — siapa yang mencurigakan semalam? Bicaralah sebelum voting.',
  voting: 'Waktunya voting. Tunjuk siapa yang kalian curigai sebagai Werewolf — atau abstain kalau ragu.',
  tally: 'Suara sedang dihitung. Siapa yang akan dikeluarkan desa hari ini?',
  ended: 'Game selesai. Narator mengumumkan pemenangnya.',
};
const EVENT_KEYS = Object.keys(EVENTS);

function wolfCountFor(n) { return n >= 17 ? 4 : n >= 13 ? 3 : 2; }
// Distribusi preset yang diskalakan ke jumlah pemain (6–20).
// Harus sama dengan presetCounts() di client/game.js.
// Prinsip: peran khusus ikut bertambah seiring pemain bertambah, Warga hanya
// pengisi sisa dan tidak pernah mendominasi (Klasik ~30-40%, Lengkap
// ~20-35%, Chaos ~12-25%; selalu minimal 2 Warga).
function presetCounts(preset, n) {
  n = Math.min(20, Math.max(6, Number(n) || 8));
  if (preset === 'lengkap') {
    const c = { werewolf: wolfCountFor(n), seer: 1, doctor: 1 };
    if (n >= 7) c.witch = 1;
    if (n >= 8) c.hunter = 1;
    if (n >= 9) c.cupid = 1;
    if (n >= 10) c.mayor = 1;
    if (n >= 12) c.apprentice = 1;
    if (n >= 14) c.mason = 1;
    if (n >= 15) c.mason = 2;
    return c;
  }
  if (preset === 'chaos') {
    const c = { werewolf: wolfCountFor(n), seer: 1, doctor: 1 };
    if (n >= 7) c.witch = 1;
    if (n >= 8) c.tanner = 1;
    if (n >= 9) c.hunter = 1;
    if (n >= 10) c.cupid = 1;
    if (n >= 11) c.minion = 1;
    if (n >= 12) c.lycan = 1;
    if (n >= 13) c.apprentice = 1;
    if (n >= 14) { c.alpha = 1; c.werewolf = Math.max(1, c.werewolf - 1); }
    if (n >= 15) c.mason = 1;
    if (n >= 16) c.lone = 1;
    if (n >= 17) c.mason = 2;
    if (n >= 18) c.mayor = 1;
    return c;
  }
  // Klasik: hanya peran inti desa, tapi tetap bertambah seiring pemain.
  const c = { werewolf: wolfCountFor(n), seer: 1, doctor: 1 };
  if (n >= 7) c.witch = 1;
  if (n >= 8) c.hunter = 1;
  if (n >= 10) c.mayor = 1;
  if (n >= 14) c.apprentice = 1;
  if (n >= 15) c.mason = 1;
  if (n >= 17) c.mason = 2;
  return c;
}
const DEFAULT_TIMERS = { werewolf: 30, seer: 20, doctor: 20, witch: 20, voting: 30, discussion: 120 };
const TIMER_MIN = 5, TIMER_MAX = 60; // voting & aksi malam: 5 detik - 1 menit
const DISCUSS_MIN = 60, DISCUSS_MAX = 180;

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
function isWolfTeam(p) { return p && (WOLF_ROLES.includes(p.role) || p.role === 'minion'); }
function isWolfVoter(p) { return p && WOLF_ROLES.includes(p.role); }
// Tally vote pack Werewolf: hanya untuk tim Werewolf + Narator.
function wolfTallyFor(room) {
  const n = room.night;
  if (!n || !n.wolfVotes) return null;
  const counts = {};
  for (const ids of Object.values(n.wolfVotes)) for (const id of ids) counts[id] = (counts[id] || 0) + 1;
  const aliveWolves = alivePlayers(room).filter(isWolfVoter);
  const votedNames = Object.keys(n.wolfVotes).map(id => { const p = room.players.get(id); return p ? p.name : id; });
  return { counts, voted: votedNames, votedCount: Object.keys(n.wolfVotes).length, total: aliveWolves.length, need: room.event === 'bulan_purnama' ? 2 : 1 };
}
function narrScriptFor(room) {
  if (room.phase === 'night' && room.nightStep) return NARRATION['night_' + room.nightStep] || NARRATION.night_werewolf;
  return NARRATION[room.phase] || '';
}
// State yang boleh dilihat tiap pemain: perannya sendiri disembunyikan dari orang lain.
// Narator (me.isNarrator) melihat SEMUA peran lewat allRoles, tapi dia
// bukan pemain: tidak masuk daftar players, tidak bisa vote / beraksi.
function stateFor(room, me, narr) {
  const isNarr = !!narr;
  const canSeeWolf = isNarr || isWolfTeam(me);
  return {
    type: 'state', code: room.code, phase: room.phase, round: room.round,
    event: room.event, eventName: room.event ? EVENTS[room.event].name : null,
    timerEndsAt: room.timerEndsAt, timerLabel: room.timerLabel,
    narrator: room.narrator ? { name: room.narrator.name, connected: !!room.narrator.ws } : null,
    narrScript: narrScriptFor(room),
    players: [...room.players.values()].map(publicPlayer),
    me: isNarr ? { id: narr.id, name: narr.name, role: null, roleName: 'Narator', roleDesc: 'Pengendali game — klik Lanjut, pilih event, dan bacakan naskah.', alive: true, isHost: true, isNarrator: true, lovers: [], masons: [], wolves: [], witchPotions: null }
      : me ? { id: me.id, name: me.name, role: me.role, roleName: me.role ? ROLES[me.role].name : null, roleDesc: me.role ? ROLES[me.role].desc : null, alive: me.alive, isHost: !!me.isHost, isNarrator: false, lovers: me.loverId ? [me.loverId] : [], masons: me.role === 'mason' ? alivePlayers(room).filter(x => x.role === 'mason' && x.id !== me.id).map(x => x.name) : [], wolves: (me.role && WOLF_ROLES.includes(me.role)) || me.role === 'minion' ? alivePlayers(room).filter(x => WOLF_ROLES.includes(x.role)).map(x => ({ id: x.id, name: x.name, role: x.role })) : [], witchPotions: me.role === 'witch' ? me.potions : null } : null,
    allRoles: isNarr ? [...room.players.values()].map(p => ({ id: p.id, name: p.name, role: p.role, roleName: p.role ? ROLES[p.role].name : null, alive: p.alive })) : null,
    wolfTally: canSeeWolf ? wolfTallyFor(room) : null,
    history: isNarr ? (room.history || []).slice(-80) : null,
    nightStep: room.nightStep, morning: room.morning, votes: room.phase === 'voting' && room.event === 'kabut' ? null : room.votes, // Kabut Tebal: voting anonim
    voteTotals: room.voteTotals, abstainCount: room.abstainCount || 0, log: room.log.slice(-30), settings: room.settings,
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
    winner: null, winText: null, lastActivity: now(), night: null,
    settings: sanitizeSettings(settings),
  };
  rooms.set(code, room);
  // Mode Narator: pembuat room jadi Narator — BUKAN pemain. Dia tidak
  // dihitung di slot 6–20, tidak dapat peran, tidak bisa mati / vote.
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
    werewolf: clamp(t.werewolf, TIMER_MIN, TIMER_MAX),
    seer: clamp(t.seer, TIMER_MIN, TIMER_MAX),
    doctor: clamp(t.doctor, TIMER_MIN, TIMER_MAX),
    witch: clamp(t.witch, TIMER_MIN, TIMER_MAX),
    voting: clamp(t.voting, TIMER_MIN, TIMER_MAX),
    discussion: clamp(t.discussion, DISCUSS_MIN, DISCUSS_MAX),
  };
  // roleCounts manual dari host; kalau kosong, pakai preset + auto.
  const roleCounts = {};
  if (s.roleCounts) for (const [k, v] of Object.entries(s.roleCounts)) if (ROLES[k]) roleCounts[k] = clamp(v, 0, ROLES[k].max);
  const preset = ['klasik', 'lengkap', 'chaos', 'custom'].includes(s.preset) ? s.preset : 'klasik';
  // Mode Narator: pembuat room jadi Narator (slot terpisah, bukan pemain).
  // eventMode 'random' = event diundi otomatis tiap malam (seperti biasa);
  // 'manual' = Narator memilih 1 dari 8 event sebelum malam dimulai.
  const narratorMode = !!s.narratorMode;
  const eventMode = s.eventMode === 'manual' ? 'manual' : 'random';
  return { timers, roleCounts, preset, manual: !!s.manual, narratorMode, eventMode };
}
function addPlayer(room, ws, name, isHost) {
  const p = { id: uid(), name: String(name || 'Pemain').slice(0, 20), ws, isHost: !!isHost, alive: true, role: null, loverId: null, potions: null, voted: false, protectedBy: null, alphaUsed: false, ready: false };
  room.players.set(p.id, p);
  if (ws) { ws._room = room; ws._playerId = p.id; }
  return p;
}
// Berperan sebagai Narator di Lobby (hanya di fase lobby): host yang
// tadinya pemain jadi Narator — slot terpisah, bukan pemain, tidak
// dihitung di slot 6–20, tidak dapat peran — atau sebaliknya, Narator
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
  // Preset: distribusi diskalakan ke jumlah pemain (6–20).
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
    if ((counts.werewolf || 0) < 1) return { error: 'Minimal 1 Werewolf.' };
    const villagers = counts.villager != null ? counts.villager : n - Object.entries(counts).filter(([k]) => k !== 'villager').reduce((a, [, v]) => a + (v || 0), 0);
    if (villagers < 2) return { error: 'Minimal 2 Warga.' };
  }
  const roles = buildRoleList(room);
  const players = [...room.players.values()];
  players.forEach((p, i) => {
    p.role = roles[i]; p.alive = true; p.loverId = null; p.voted = false; p.alphaUsed = false;
    p.potions = p.role === 'witch' ? { heal: 1, poison: 1 } : null;
  });
  room.round = 1; room.winner = null; room.winText = null; room.log = []; room.history = []; room.chat = []; room.wolfChat = [];
  log(room, `Game dimulai. ${players.length} pemain, ${roles.filter(r => WOLF_ROLES.includes(r)).length} Werewolf.`);
  addHistory(room, 'game', 'Game dimulai', `${players.length} pemain, ${roles.filter(r => WOLF_ROLES.includes(r)).length} Werewolf.`, `Game dimulai — ${players.length} pemain berkumpul di desa, ${roles.filter(r => WOLF_ROLES.includes(r)).length} di antaranya adalah Werewolf.`);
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
// ---- Event malam ----
// forced: undefined = acak; 'none' = tanpa event; kunci event = event itu.
// source: 'manual' kalau dipilih Narator, 'random' kalau diundi.
function rollEvent(room, forced, source) {
  // Malam pertama selalu tanpa event supaya Cupid dan pengenalan peran tenang.
  if (room.round === 1) { room.event = null; addHistory(room, 'event', 'Tanpa event', 'Malam pertama — tanpa event supaya Cupid dan pengenalan peran tenang.', 'Malam pertama yang tenang — belum ada event.'); return; }
  if (forced === 'none') room.event = null;
  else if (forced && EVENTS[forced]) room.event = forced;
  else room.event = EVENT_KEYS[Math.floor(Math.random() * EVENT_KEYS.length)];
  if (!room.event) { room.plagueId = null; room.dogReveal = null; addHistory(room, 'event', 'Tanpa event', source === 'manual' ? 'Narator memilih tanpa event.' : 'Tidak ada event malam ini.', 'Malam ini tanpa event — desa tidur tanpa kejutan.'); return; }
  log(room, `Event malam ini: ${EVENTS[room.event].name} — ${EVENTS[room.event].desc}`);
  addHistory(room, 'event', `Event: ${EVENTS[room.event].name}`, `${EVENTS[room.event].name} — ${EVENTS[room.event].desc}${source === 'manual' ? ' (dipilih Narator).' : ' (diundi acak).'}`, source === 'manual' ? `Malam ini Narator memilih event ${EVENTS[room.event].name}.` : `Malam ini event ${EVENTS[room.event].name} diundi acak.`);
  if (room.event === 'pasar') {
    const witch = alivePlayers(room).find(p => p.role === 'witch');
    if (witch && witch.potions) { witch.potions.heal++; witch.potions.poison++; }
    // Fallback Dokter lindungi 2 ditangani di langkah Dokter (lihat resolveNight / doctorStep).
  }
  if (room.event === 'wabah') {
    const alive = alivePlayers(room);
    room.plagueId = alive[Math.floor(Math.random() * alive.length)].id;
  } else room.plagueId = null;
  if (room.event === 'anjing') {
    const alive = alivePlayers(room);
    const target = alive[Math.floor(Math.random() * alive.length)];
    room.dogReveal = { id: target.id, name: target.name, isWolf: ROLES[target.role].team === 'wolf' };
  } else room.dogReveal = null;
}

// ---- Fase malam ----
function startNight(room, first) {
  room.phase = 'night'; room.night = { victims: [], wolfChoice: null, seerChoice: null, seerResult: null, doctorChoice: [], witchHeal: false, witchPoison: null, alphaChoice: null, cupidChoice: [], wolfVotes: {}, wolfResolved: false };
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
  // Urutan langkah malam: cupid (malam 1 saja) -> werewolf -> alpha -> witch -> seer -> doctor
  const steps = [];
  if (first && alivePlayers(room).some(p => p.role === 'cupid')) steps.push('cupid');
  if (!['gerhana', 'badai', 'sunyi'].includes(room.event)) {
    if (alivePlayers(room).some(p => WOLF_ROLES.includes(p.role))) steps.push('werewolf');
    if (alivePlayers(room).some(p => p.role === 'alpha' && !p.alphaUsed)) steps.push('alpha');
    if (alivePlayers(room).some(p => p.role === 'witch')) steps.push('witch');
    if (alivePlayers(room).some(p => p.role === 'seer')) steps.push('seer');
    if (alivePlayers(room).some(p => p.role === 'doctor')) steps.push('doctor');
  }
  room.nightSteps = steps; room.nightStepIndex = 0;
  if (!steps.length) { resolveNight(room); return; }
  runNightStep(room);
}
function runNightStep(room) {
  const step = room.nightSteps[room.nightStepIndex];
  if (!step) { resolveNight(room); return; }
  room.nightStep = step;
  const t = room.settings.timers;
  const secs = step === 'werewolf' ? t.werewolf : step === 'seer' ? t.seer : step === 'doctor' ? t.doctor : step === 'witch' ? t.witch : 30;
  setTimer(room, secs, `Malam: ${ROLES[step] ? ROLES[step].name : step}`, () => advanceNightStep(room));
  pushState(room);
}
// Dipakai saat timer langkah malam habis DAN saat Narator menekan Lanjut
// di tengah langkah: langkah Werewolf menally vote dulu sebelum lanjut.
function advanceNightStep(room) {
  // Langkah Werewolf menally vote dulu sebelum lanjut (mayoritas menang,
  // seri diundi acak di tallyWolfVotes) — lalu lanjut ke langkah berikut.
  if (room.nightStep === 'werewolf' && room.night && !room.night.wolfResolved) tallyWolfVotes(room);
  nextNightStep(room);
}
function nextNightStep(room) { room.nightStepIndex++; runNightStep(room); }

// ---- Voting pack Werewolf (mayoritas) ----
// Tiap serigala hidup (Werewolf, Alpha, Lone Wolf — Minion TIDAK ikut)
// memberi 1 vote (atau 2 saat Bulan Purnama). Suara terbanyak menang.
// Seri = DIUNDI ACAK di antara yang seri — Narator TIDAK memutuskan
// siapa yang dimakan (permintaan user 2026-12-05).
function tallyWolfVotes(room) {
  const n = room.night;
  if (!n || n.wolfResolved) return 'done';
  const need = room.event === 'bulan_purnama' ? 2 : 1;
  const counts = {};
  for (const ids of Object.values(n.wolfVotes || {})) for (const id of ids) counts[id] = (counts[id] || 0) + 1;
  const entries = Object.entries(counts).sort((a, b) => b[1] - a[1]);
  // Detail vote per serigala (hanya Narator + pack yang melihatnya).
  const voteDetail = Object.entries(n.wolfVotes || {}).map(([voter, ids]) => `${pname(room, voter)} → ${ids.map(id => pname(room, id)).join(', ') || 'lewati'}`).join(' • ');
  const tallyDetail = entries.map(([id, c]) => `${pname(room, id)} ${c}`).join(' • ');
  if (!entries.length) { n.wolfChoice = []; n.wolfResolved = true; log(room, 'Pack Werewolf tidak memilih korban malam ini.'); addHistory(room, 'wolf', 'Vote Werewolf', 'Pack tidak memilih korban malam ini.', 'Para serigala tidak memilih mangsa malam ini.'); return 'done'; }
  const top = entries[0][1];
  const tiedTop = entries.filter(([, c]) => c === top).map(([id]) => id);
  // Seri di posisi pemenang — DIUNDI ACAK di antara yang seri.
  if (tiedTop.length > 1 && need === 1) {
    const picked = tiedTop[Math.floor(Math.random() * tiedTop.length)];
    n.wolfChoice = [picked]; n.wolfResolved = true;
    const tiedNames = tiedTop.map(id => { const pl = room.players.get(id); return pl ? pl.name : id; }).join(', ');
    const pickedName = (room.players.get(picked) || {}).name || picked;
    log(room, `Vote Werewolf seri (${top} suara) antara ${tiedNames} — diundi, yang dimakan: ${pickedName}.`);
    addHistory(room, 'wolf', 'Vote Werewolf seri', `${voteDetail} — Tally: ${tallyDetail} — seri, diundi, yang dimakan: ${pickedName}.`, `Vote pack seri antara ${tiedNames} — diundi, ${pickedName} yang dimakan.`);
    return 'done';
  }
  if (need === 2) {
    const winners = [entries[0][0]];
    if (entries.length > 1) {
      const second = entries[1][1];
      const tiedSecond = entries.filter(([, c]) => c === second).map(([id]) => id);
      if (tiedSecond.length > 1) {
        // Seri untuk korban kedua — DIUNDI ACAK di antara yang seri.
        const picked = tiedSecond[Math.floor(Math.random() * tiedSecond.length)];
        winners.push(picked);
        const tiedNames = tiedSecond.map(id => { const pl = room.players.get(id); return pl ? pl.name : id; }).join(', ');
        const pickedName = (room.players.get(picked) || {}).name || picked;
        log(room, `Vote Werewolf seri untuk korban kedua (${second} suara) antara ${tiedNames} — diundi, korban kedua: ${pickedName}.`);
      } else winners.push(entries[1][0]);
    }
    n.wolfChoice = winners; n.wolfResolved = true;
  } else {
    n.wolfChoice = [entries[0][0]];
    n.wolfResolved = true;
  }
  const names = n.wolfChoice.map(id => { const p = room.players.get(id); return p ? p.name : id; }).join(', ');
  log(room, `Pack Werewolf memilih ${names} (${top} suara).`);
  addHistory(room, 'wolf', 'Vote Werewolf', `${voteDetail} — Tally: ${tallyDetail} — korban: ${names}.`, `Para serigala sepakat memangsa ${names}.`);
  return 'done';
}
function nightAction(room, player, data) {
  if (room.phase !== 'night') return { error: 'Bukan fase malam.' };
  const step = room.nightStep; const n = room.night;
  // Lewati: hanya aktor giliran ini yang boleh melewati, lalu lanjut ke langkah berikut.
  const actor = step === 'cupid' ? player.role === 'cupid'
    : step === 'werewolf' ? WOLF_ROLES.includes(player.role)
    : step === 'alpha' ? player.role === 'alpha'
    : step === 'witch' ? player.role === 'witch'
    : step === 'seer' ? player.role === 'seer'
    : step === 'doctor' ? player.role === 'doctor' : false;
  if (!actor) return { error: 'Bukan giliranmu.' };
  if (data && data.skip) {
    // Lewati di langkah Werewolf = abstain: tercatat sebagai sudah vote
    // tapi tidak memilih siapa-siapa. Langkah lain: langsung lanjut.
    if (step === 'werewolf' && WOLF_ROLES.includes(player.role)) {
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
  if (step === 'cupid' && player.role === 'cupid' && Array.isArray(data.targetIds) && data.targetIds.length === 2) {
    n.cupidChoice = data.targetIds;
    const cn = data.targetIds.map(id => pname(room, id)).join(' & ');
    addHistory(room, 'cupid', 'Cupid menjodohkan', `${player.name} menjodohkan ${cn} jadi sepasang kekasih.`, `Cupid diam-diam menjodohkan ${cn} — dua hati kini terikat.`);
    nextNightStep(room); return { ok: true };
  }
  if (step === 'werewolf' && WOLF_ROLES.includes(player.role)) {
    // Voting pack: tiap serigala memberi vote, suara terbanyak menang.
    // Pilihan bisa diubah selama belum semua serigala vote. Langkah baru
    // lanjut kalau semua serigala sudah vote ATAU timer habis.
    const need = room.event === 'bulan_purnama' ? 2 : 1;
    const ids = (data.targetIds || (target ? [target.id] : [])).slice(0, need);
    for (const id of ids) {
      const t = room.players.get(id);
      if (!t || !t.alive) return { error: 'Target tidak valid.' };
      if (ROLES[t.role].team === 'wolf') return { error: 'Tidak bisa menyerang sesama tim Werewolf.' };
    }
    if (!ids.length) return { error: 'Pilih target dulu.' };
    n.wolfVotes[player.id] = ids;
    pushState(room);
    const aliveWolves = alivePlayers(room).filter(isWolfVoter);
    if (Object.keys(n.wolfVotes).length >= aliveWolves.length) {
      const r = tallyWolfVotes(room);
      if (r === 'done') nextNightStep(room); // seri sudah diundi acak di dalam tally
    }
    return { ok: true };
  }
  if (step === 'alpha' && player.role === 'alpha') {
    if (target && target.alive && ROLES[target.role].team === 'village') { n.alphaChoice = target.id; player.alphaUsed = true; addHistory(room, 'alpha', 'Alpha mengubah warga', `${target.name} diubah jadi Werewolf.`, `Serigala Alpha mengubah ${target.name} menjadi Werewolf dalam gelap.`); }
    nextNightStep(room); return { ok: true };
  }
  if (step === 'witch' && player.role === 'witch') {
    if (data.heal && player.potions.heal > 0) { n.witchHeal = true; player.potions.heal--; }
    if (data.poisonId && player.potions.poison > 0) { n.witchPoison = data.poisonId; player.potions.poison--; }
    const wd = [];
    if (n.witchHeal) wd.push('Heal dipakai (menyelamatkan 1 korban)');
    if (n.witchPoison) wd.push(`Racun ke ${pname(room, n.witchPoison)}`);
    addHistory(room, 'witch', 'Witch meracik ramuan', wd.length ? wd.join(' • ') + ` (sisa: heal ${player.potions.heal}×, racun ${player.potions.poison}×).` : 'Witch tidak memakai ramuan malam ini.', n.witchPoison ? `Witch meracuni ${pname(room, n.witchPoison)} dalam diam.` : (n.witchHeal ? 'Witch mencoba menyelamatkan korban malam ini.' : 'Witch diam saja malam ini.'));
    nextNightStep(room); return { ok: true };
  }
  if (step === 'seer' && player.role === 'seer') {
    if (!target || !target.alive) return { error: 'Target tidak valid.' };
    n.seerChoice = target.id;
    n.seerResult = { id: target.id, name: target.name, isWolf: ROLES[target.role].team === 'wolf' || target.role === 'lycan' };
    send(player.ws, { type: 'seer_result', result: n.seerResult });
    addHistory(room, 'seer', 'Peramal menerawang', `${target.name} — ${n.seerResult.isWolf ? 'Werewolf' : 'Bukan Werewolf'}.`, `Peramal menerawang ${target.name} — ternyata ${n.seerResult.isWolf ? 'dia Werewolf!' : 'dia bukan Werewolf.'}`);
    nextNightStep(room); return { ok: true };
  }
  if (step === 'doctor' && player.role === 'doctor') {
    const ids = (data.targetIds || (target ? [target.id] : [])).slice(0, room.event === 'pasar' && !alivePlayers(room).some(p => p.role === 'witch') ? 2 : 1);
    n.doctorChoice = ids;
    addHistory(room, 'doctor', 'Dokter melindungi', ids.length ? ids.map(id => pname(room, id)).join(', ') : 'Tidak melindungi siapa-siapa.', ids.length ? `Dokter berjaga dan melindungi ${ids.map(id => pname(room, id)).join(' dan ')} malam ini.` : 'Dokter tidak melindungi siapa pun malam ini.');
    nextNightStep(room); return { ok: true };
  }
  return { error: 'Bukan giliranmu.' };
}

// ---- Penyelesaian malam ----
function killPlayer(room, player, cause) {
  if (!player.alive) return [];
  player.alive = false;
  const deaths = [player];
  log(room, `${player.name} (${ROLES[player.role].name}) mati — ${cause}.`);
  // Kekasih patah hati.
  if (player.loverId) {
    const lover = room.players.get(player.loverId);
    if (lover && lover.alive) { lover.alive = false; deaths.push(lover); log(room, `${lover.name} ikut mati patah hati.`); addHistory(room, 'death', `${lover.name} patah hati`, `${lover.name} ikut mati karena kekasihnya ${player.name} mati.`, `${lover.name} tidak sanggup hidup tanpa ${player.name} — ikut mati patah hati.`); }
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
function resolveNight(room) {
  clearTimer(room);
  const n = room.night;
  const deaths = [];
  // Cupid malam pertama.
  if (room.round === 1 && n.cupidChoice.length === 2) {
    const [a, b] = n.cupidChoice.map(id => room.players.get(id)).filter(Boolean);
    // Pasangan kekasih itu RAHASIA: jangan masuk log publik (log dikirim
    // ke semua pemain) — hanya kedua kekasih yang boleh tahu. History
    // (Narator saja) sudah mencatatnya saat Cupid beraksi.
    if (a && b) { a.loverId = b.id; b.loverId = a.id; }
  }
  // Alpha convert (berlaku sebelum korban Werewolf dihitung).
  if (n.alphaChoice) {
    const t = room.players.get(n.alphaChoice);
    // Perubahan peran ini RAHASIA: jangan masuk log publik (log dikirim
    // ke semua pemain) — kalau diumumkan, semua orang langsung tahu
    // siapa Werewolf yang baru. History (Narator saja) sudah mencatatnya
    // saat Alpha beraksi.
    if (t && t.alive) { t.role = 'werewolf'; }
  }
  // Korban Werewolf, kecuali Gerhana / Badai / Sunyi (sudah tidak ada langkah),
  // kecuali dilindungi Dokter, kecuali disembuhkan Witch.
  let victims = (n.wolfChoice || []).map(id => room.players.get(id)).filter(p => p && p.alive);
  const protectedIds = new Set(n.doctorChoice || []);
  victims = victims.filter(v => !protectedIds.has(v.id));
  const savedByWitch = (n.witchHeal && victims.length) ? victims[0] : null;
  if (savedByWitch) victims = victims.slice(1); // sembuhkan 1 korban pertama
  for (const v of victims) deaths.push(...killPlayer(room, v, 'diserang Werewolf'));
  if (n.witchPoison) {
    const t = room.players.get(n.witchPoison);
    if (t && t.alive) deaths.push(...killPlayer(room, t, 'diracun Witch'));
  }
  // Hunter yang mati malam ini menembak (bot/server pilih acak di mode multiplayer:
  // pemain Hunter yang hidup diminta memilih lewat pesan hunter_shot; kalau timeout, acak).
  for (const d of [...deaths]) if (d.role === 'hunter') {
    const candidates = alivePlayers(room).filter(p => p.id !== d.id);
    if (candidates.length) {
      const shot = candidates[Math.floor(Math.random() * candidates.length)];
      deaths.push(...killPlayer(room, shot, 'ditembak Pemburu'));
      addHistory(room, 'hunter', `${d.name} menembak ${shot.name}`, `Pemburu ${d.name} mati dan sempat menembak ${shot.name} (acak).`, `${d.name} tidak mati sendirian — dia membawa ${shot.name} bersamanya.`);
    }
  }
  room.morning = { deaths: deaths.map(p => ({ id: p.id, name: p.name, role: p.role, roleName: ROLES[p.role].name })), dogReveal: room.dogReveal || null, event: room.event, eventName: room.event ? EVENTS[room.event].name : null };
  room.phase = 'morning';
  log(room, deaths.length ? `Pagi: ${deaths.map(p => p.name).join(', ')} mati.` : 'Pagi: tidak ada yang mati semalam.');
  let mDetail = deaths.length ? `Mati: ${deaths.map(p => `${p.name} (${ROLES[p.role].name})`).join(', ')}.` : 'Tidak ada yang mati semalam.';
  if (savedByWitch) mDetail += ` Witch menyelamatkan ${savedByWitch.name}.`;
  if (room.dogReveal) mDetail += ` Anjing: ${room.dogReveal.name} ternyata ${room.dogReveal.isWolf ? 'tim Werewolf' : 'bukan Werewolf'}.`;
  if (room.plagueId) mDetail += ` Wabah: ${pname(room, room.plagueId)} tidak bisa voting.`;
  addHistory(room, 'morning', 'Pagi — korban', mDetail, deaths.length ? `Pagi harinya, desa menemukan ${deaths.map(p => p.name).join(', ')} sudah tidak bernyawa.` : 'Tidak ada yang mati semalam — desa bernapas lega.');
  const win = checkWin(room);
  if (win) { endGame(room, win); return; }
  // Mode Narator: berhenti di fase 'morning' — Narator yang klik Lanjut
  // untuk mulai diskusi. Timer 60 dtk = pengaman kalau Narator AFK.
  if (room.settings.narratorMode && room.narrator) {
    setTimer(room, 60, 'Pagi — Narator lanjut ke diskusi', () => startDiscussion(room));
    pushState(room);
    return;
  }
  startDiscussion(room);
}
function startDiscussion(room) {
  clearTimer(room);
  room.phase = 'discussion';
  setTimer(room, room.settings.timers.discussion, 'Diskusi siang', () => startVoting(room));
  pushState(room);
}
function startVoting(room) {
  clearTimer(room);
  if (checkWin(room)) { const w = checkWin(room); endGame(room, w); return; }
  room.phase = 'voting'; room.votes = {}; room.voteTotals = null; room.abstainCount = 0;
  for (const p of room.players.values()) p.voted = false;
  setTimer(room, room.settings.timers.voting, 'Voting', () => tallyVotes(room));
  pushState(room);
}
function castVote(room, player, targetId) {
  if (room.phase !== 'voting') return { error: 'Bukan fase voting.' };
  if (!player.alive) return { error: 'Kamu sudah mati.' };
  if (room.plagueId === player.id) return { error: 'Kamu kena Wabah, tidak bisa voting.' };
  // Voting tidak wajib: targetId kosong = abstain. Abstain tetap dihitung
  // sebagai "sudah vote" untuk kuorum, tapi tidak mengarah ke siapa pun.
  if (targetId == null || targetId === '') {
    room.votes[player.id] = { abstain: true };
    player.voted = true;
    log(room, `${player.name} memilih tidak vote.`);
    const alive = alivePlayers(room).filter(p => room.plagueId !== p.id);
    if (Object.keys(room.votes).length >= alive.length) tallyVotes(room);
    else pushState(room);
    return { ok: true };
  }
  const target = room.players.get(targetId);
  if (!target || !target.alive) return { error: 'Target tidak valid.' };
  const weight = player.role === 'mayor' ? 2 : 1;
  room.votes[player.id] = { targetId, weight };
  player.voted = true;
  const alive = alivePlayers(room).filter(p => room.plagueId !== p.id);
  if (Object.keys(room.votes).length >= alive.length) tallyVotes(room);
  else pushState(room);
  return { ok: true };
}
function tallyVotes(room) {
  clearTimer(room);
  const totals = {};
  let abstains = 0;
  for (const v of Object.values(room.votes)) {
    if (v.abstain) { abstains++; continue; }
    totals[v.targetId] = (totals[v.targetId] || 0) + v.weight;
  }
  room.voteTotals = totals;
  room.abstainCount = abstains;
  const entries = Object.entries(totals).sort((a, b) => b[1] - a[1]);
  // Detail vote siang per pemain (hanya Narator yang melihat siapa vote siapa).
  const dayVoteDetail = Object.entries(room.votes).map(([voter, v]) => v.abstain ? `${pname(room, voter)} abstain` : `${pname(room, voter)} → ${pname(room, v.targetId)}${v.weight > 1 ? ' (×2 Wali Kota)' : ''}`).join(' • ');
  const dayTotalsStr = entries.map(([id, n]) => `${pname(room, id)} ${n}`).join(' • ') || 'tidak ada suara';
  room.phase = 'tally';
  if (!entries.length || (entries.length > 1 && entries[0][1] === entries[1][1])) {
    log(room, 'Voting seri: tidak ada yang dikeluarkan.');
    addHistory(room, 'voting', 'Voting siang seri', `${dayVoteDetail} — Rekap: ${dayTotalsStr}.${abstains ? ` Abstain: ${abstains}.` : ''} Tidak ada yang dikeluarkan.`, 'Voting siang seri — tidak ada yang dikeluarkan desa hari ini.');
    room.morning = { deaths: [], note: 'Voting seri.' };
    pushState(room);
    if (room.settings.narratorMode && room.narrator) {
      setTimer(room, 30, 'Hasil voting — Narator lanjut ronde berikutnya', () => nextRound(room));
      pushState(room);
      return;
    }
    room.tallyTimeout = setTimeout(() => nextRound(room), 3000);
    return;
  }
  const outId = entries[0][0];
  const out = room.players.get(outId);
  // Tanner menang sendirian kalau dikeluarkan lewat voting.
  if (out.role === 'tanner') { endGame(room, { winner: 'tanner', text: `Tanner (${out.name}) menang! Dia berhasil dikeluarkan lewat voting.` }); return; }
  const deaths = killPlayer(room, out, 'dikeluarkan lewat voting');
  if (out.role === 'hunter') {
    const candidates = alivePlayers(room).filter(p => p.id !== out.id);
    if (candidates.length) {
      const shot = candidates[Math.floor(Math.random() * candidates.length)];
      deaths.push(...killPlayer(room, shot, 'ditembak Pemburu'));
      addHistory(room, 'hunter', `${out.name} menembak ${shot.name}`, `Pemburu ${out.name} dikeluarkan dan sempat menembak ${shot.name} (acak).`, `${out.name} tidak pergi sendirian — dia membawa ${shot.name} bersamanya.`);
    }
  }
  room.morning = { deaths: deaths.map(p => ({ id: p.id, name: p.name, role: p.role, roleName: ROLES[p.role].name })) };
  log(room, `${out.name} dikeluarkan lewat voting (${entries[0][1]} suara).`);
  addHistory(room, 'voting', 'Voting siang', `${dayVoteDetail} — Rekap: ${dayTotalsStr}.${abstains ? ` Abstain: ${abstains}.` : ''} ${out.name} dikeluarkan (${entries[0][1]} suara).`, `Siang harinya, desa mengeluarkan ${out.name} dengan ${entries[0][1]} suara.`);
  pushState(room);
  const win = checkWin(room);
  if (win) { endGame(room, win); return; }
  // Mode Narator: berhenti di fase 'tally' — Narator klik Lanjut untuk
  // ronde berikutnya (timer 30 dtk = pengaman). Tanpa Narator: lanjut
  // otomatis setelah 4 detik seperti sebelumnya.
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
  if (room.phase === 'tally') { nextRound(room); return { ok: true }; }
  return { error: 'Tidak ada fase yang bisa dilanjutkan sekarang.' };
}
function checkWin(room) {
  const alive = alivePlayers(room);
  if (!alive.length) return { winner: 'village', text: 'Tidak ada yang tersisa.' };
  // Lone Wolf sendirian.
  if (alive.length === 1 && alive[0].role === 'lone') return { winner: 'lone', text: `Lone Wolf (${alive[0].name}) menang sendirian.` };
  // Sepasang kekasih tersisa berdua.
  if (alive.length === 2 && alive[0].loverId === alive[1].id) return { winner: 'lovers', text: `Sepasang kekasih (${alive[0].name} & ${alive[1].name}) menang bersama.` };
  const wolves = wolfSide(room);
  const villagers = alive.filter(p => ROLES[p.role].team !== 'wolf' && ROLES[p.role].team !== 'solo');
  if (!wolves.length) return { winner: 'village', text: 'Semua tim Werewolf sudah habis. Warga menang!' };
  if (wolves.length >= villagers.length) return { winner: 'wolf', text: 'Jumlah Werewolf sudah sama dengan Warga. Werewolf menang!' };
  return null;
}
function endGame(room, win) {
  clearTimer(room); room.phase = 'ended'; room.winner = win.winner; room.winText = win.text;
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
    if (room.phase !== 'lobby' && room.phase !== 'room') return send(ws, { type: 'error', message: 'Game sudah dimulai.' });
    if (room.players.size >= MAX_PLAYERS) return send(ws, { type: 'error', message: 'Room penuh.' });
    // Reconnect: nama sama, pemain sudah ada tapi terputus.
    const existing = [...room.players.values()].find(p => p.name === msg.name && !p.ws);
    if (existing) { existing.ws = ws; ws._room = room; ws._playerId = existing.id; log(room, `${existing.name} reconnect.`); return pushState(room); }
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
      roomN.chat.push({ name: narr.name, text: msg.text.slice(0, 200), narrator: true });
      return pushState(roomN);
    }
    if (msg.type === 'play_again' && roomN.phase === 'ended') {
      for (const p of roomN.players.values()) { p.role = null; p.alive = true; p.loverId = null; p.voted = false; p.ready = false; }
      roomN.phase = 'lobby'; roomN.winner = null; roomN.winText = null; roomN.round = 0;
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
  if (msg.type === 'vote') { const r = castVote(room, player, msg.targetId); if (r.error) return send(ws, { type: 'error', message: r.error }); return; }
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
    for (const p of room.players.values()) { p.role = null; p.alive = true; p.loverId = null; p.voted = false; p.ready = false; }
    room.phase = 'lobby'; room.winner = null; room.winText = null; room.round = 0;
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
