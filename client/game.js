// Werewolf — client ringan (tanpa framework, tanpa aset eksternal).
// Mode multiplayer: konek ke server WebSocket lewat window.WS_URL (config.js).
// Mode demo: lawan bot, semua jalan lokal di browser.
'use strict';
const $ = id => document.getElementById(id);
const ROLES = {
  werewolf: 'Serigala', villager: 'Warga', seer: 'Peramal', doctor: 'Dokter', witch: 'Penyihir',
  hunter: 'Pemburu', cupid: 'Cupid', mayor: 'Wali Kota', apprentice: 'Murid Peramal',
  mason: 'Saudara Rahasia', traitor: 'Pengkhianat', alpha: 'Alpha', lone: 'Serigala Tunggal',
  lycan: 'Lycan', tanner: 'Badut', guardian: 'Penjaga', sheriff: 'Polisi',
  investigator: 'Penyelidik', castor: 'Castor', pollux: 'Pollux', mirage: 'Fatamorgana',
  sorcerer: 'Penyihir Jahat', doppel: 'Peniru', serial: 'Pembunuh Berantai',
  blight: 'Wabah', survivor: 'Penyintas', lover: 'Kekasih', cub: 'Serigala Murka',
};
const ROLE_FACTION = {
  werewolf: 'bad', villager: 'good', seer: 'good', doctor: 'good', guardian: 'good',
  witch: 'good', hunter: 'good', cupid: 'good', lover: 'neutral', mayor: 'Mayor',
  apprentice: 'good', mason: 'good', traitor: 'bad', alpha: 'bad', lone: 'bad',
  cub: 'bad', lycan: 'good', tanner: 'neutral', sheriff: 'good', investigator: 'good',
  castor: 'good', pollux: 'bad', mirage: 'bad', sorcerer: 'bad', doppel: 'neutral',
  serial: 'neutral', blight: 'neutral', survivor: 'neutral',
};
const TIMER_DEFS = [
  ['doppel', 'Peniru pilih yang ditiru', 20], ['cupid', 'Cupid jodohkan', 20],
  ['lover', 'Kekasih pilih pasangan', 20], ['werewolf', 'Serigala pilih korban', 30],
  ['alpha', 'Alpha ubah warga', 20], ['mirage', 'Fatamorgana aktifkan', 20],
  ['sorcerer', 'Penyihir Jahat cari Peramal', 20], ['seer', 'Peramal cek', 20],
  ['investigator', 'Penyelidik kunjungi rumah', 20], ['blight', 'Wabah tulari', 20],
  ['serial', 'Pembunuh Berantai pilih mangsa', 20], ['guardian', 'Penjaga lindungi', 20],
  ['doctor', 'Dokter selamatkan korban', 20], ['witch', 'Penyihir pakai ramuan', 20],
  ['voting', 'Voting', 30], ['discussion', 'Diskusi (detik)', 120], ['defense', 'Pembelaan kandidat', 60],
];
// Kunci timer langkah malam (semua TIMER_DEFS kecuali Voting & Diskusi).
const NIGHT_TIMER_KEYS = TIMER_DEFS.filter(([k]) => !['voting', 'discussion', 'defense'].includes(k)).map(([k]) => k);
const EVENTS = {
  bulan_purnama: 'Bulan Purnama — Serigala pilih 2 korban.',
  kabut: 'Kabut Tebal — voting anonim.', gerhana: 'Gerhana Bulan — Serigala & Peramal tidak beraksi.',
  anjing: 'Anjing Menggonggong — tim 1 pemain terungkap pagi ini.',
  badai: 'Badai Petir — semua aksi malam gagal.', wabah: 'Wabah — 1 pemain tidak bisa voting.',
  pasar: 'Pasar Gelap — Pasar Gelap pertama: Penyihir dapat ramuan ke-3 (tukar nyawa) + 1 revive + 1 racun (tidak menumpuk berikutnya). Kalau tidak ada Penyihir, Dokter bisa selamatkan 2.',
  sunyi: 'Malam Sunyi — Serigala istirahat.',
  darah: 'Bulan Darah — hasil terawangan Peramal tidak jelas malam ini (❓ Tidak jelas).',
  festival: 'Festival Desa — besok diskusi & voting tetap jalan dan hasilnya diumumkan, tapi tidak ada yang digantung.',
  bintang: 'Malam Bertabur Bintang — Peramal & Penyihir Jahat bisa cek 2 pemain malam ini.',
  racun: 'Kabut Racun — Penyihir tidak bisa beraksi malam ini. Dokter tetap bisa menyelamatkan.',
  gempa: 'Gempa Bumi — 2 pemain acak tidak bisa voting besok.',
};
let ws = null, state = null, myName = '', demo = null;
let chatSeen = 0, chatOpen = false;

// ---- SFX (2026-12-06, base64 2026-12-06) ----
// Suara pendek per peran/fase, volume pelan. Suara di-embed sebagai data URI
// base64 di client/sfx-data.js (var SFX_DATA) — file MP3 asli ada di
// client/sfx/ (Mixkit License, daftar + lisensi di client/SFX_SOURCES.md).
// Base64 dipakai supaya bisa di-push lewat connector GitHub yang hanya
// menerima file teks UTF-8 (file biner .mp3 ditolak). Kalau SFX_DATA tidak
// ada (misal file tidak ter-load), fallback ke file sfx/*.mp3. Preload hanya
// setelah interaksi pertama user (browser memblokir autoplay); bunyi 1x per
// fase/langkah, tidak pernah looping, tidak pernah barengan. Total ±320 KB.
const SFX_FILES = { night: 'night.mp3', howl: 'howl.mp3', attack: 'attack.mp3', heartbeat: 'heartbeat.mp3', potion: 'potion.mp3', chime: 'chime.mp3', gunshot: 'gunshot.mp3', bellVote: 'bell-vote.mp3', bellDiscuss: 'bell-discuss.mp3', win: 'win.mp3', lose: 'lose.mp3', shimmer: 'shimmer.mp3' };
const SFX_VOL = { night: 0.15, howl: 0.25, attack: 0.25, heartbeat: 0.25, potion: 0.25, chime: 0.25, gunshot: 0.25, bellVote: 0.25, bellDiscuss: 0.25, win: 0.25, lose: 0.25, shimmer: 0.20 };
let sfxMuted = false; try { sfxMuted = localStorage.getItem('ww_sfx_muted') === '1'; } catch (e) {}
let sfxAudio = {}; // key -> HTMLAudioElement (dibuat saat preload)
let sfxUnlocked = false;
let sfxPlayedLog = []; // kunci bunyi yang sudah dimainkan (dipakai tes)
function sfxPreload() {
  if (sfxUnlocked || typeof Audio === 'undefined') return;
  sfxUnlocked = true;
  const data = (typeof SFX_DATA !== 'undefined' && SFX_DATA) ? SFX_DATA : null;
  for (const k in SFX_FILES) {
    try { const a = new Audio(data && data[k] ? data[k] : 'sfx/' + SFX_FILES[k]); a.preload = 'auto'; a.volume = SFX_VOL[k] || 0.25; sfxAudio[k] = a; } catch (e) {}
  }
}
function sfxPlay(key) {
  if (sfxMuted || !SFX_FILES[key]) return;
  if (!sfxUnlocked) sfxPreload();
  const a = sfxAudio[key];
  if (!a) return;
  sfxPlayedLog.push(key);
  try { a.currentTime = 0; const p = a.play(); if (p && p.catch) p.catch(() => {}); } catch (e) {}
}
function sfxSetMuted(m) {
  sfxMuted = !!m;
  try { localStorage.setItem('ww_sfx_muted', sfxMuted ? '1' : '0'); } catch (e) {}
  const b = $('btn-sfx'); if (b) { b.textContent = sfxMuted ? '🔇' : '🔊'; b.setAttribute('aria-label', sfxMuted ? 'Suara: nonaktif' : 'Suara: aktif'); }
}
// Preload di interaksi pertama (klik/ketuk) — bukan saat halaman dimuat,
// supaya tidak dianggap autoplay oleh browser.
['pointerdown', 'keydown'].forEach(ev => document.addEventListener(ev, sfxPreload, { once: true }));
// Tombol mute 🔊/🔇 di kanan atas (di samping tombol bantuan).
const _sfxBtn = $('btn-sfx'); if (_sfxBtn) { _sfxBtn.onclick = () => sfxSetMuted(!sfxMuted); sfxSetMuted(sfxMuted); }
// Bunyi 1x per fase/langkah: dipanggil dari renderGame (multiplayer & demo).
// Tanda fase masuk (phase|ronde) memicu bunyi fase; tanda langkah malam
// (ronde|nightStep) memicu bunyi peran. Render ulang fase/langkah yang sama
// tidak memutar ulang.
let sfxLastPhaseSig = '', sfxLastStepSig = '';
function sfxDidIWin(s) {
  const me = s.me || (demo && demo.me) || null;
  if (!me) return true;
  if (me.isNarrator) return true; // Narator tidak punya kubu — bunyi menang
  const fac = ROLE_FACTION[me.role] || 'neutral';
  if (s.winner === 'village') return fac === 'good';
  if (s.winner === 'wolf') return fac === 'bad';
  if (s.winner === 'lovers') return me.role === 'lover' || !!me.loverId;
  if (s.winner === 'tanner') return me.role === 'tanner';
  if (s.winner === 'lone') return me.role === 'lone';
  if (s.winner === 'blight') return me.role === 'blight';
  if (s.winner === 'serial') return me.role === 'serial';
  if (s.winner === 'doppel') return me.role === 'doppel';
  if (s.winner === 'survivor') return me.role === 'survivor';
  return false;
}
function sfxTick(s) {
  if (!s || s.phase === 'lobby' || s.phase === 'room' || s.phase === 'reveal') return;
  const me = s.me || (demo && demo.me) || null;
  const deaths = (s.morning && s.morning.deaths && s.morning.deaths.length) || 0;
  const phaseSig = [s.phase, s.round, deaths, s.winner || ''].join('|');
  if (phaseSig !== sfxLastPhaseSig) {
    sfxLastPhaseSig = phaseSig;
    if (s.phase === 'night') sfxPlay('night'); // masuk fase malam — jangkrik, sangat pelan
    else if (s.phase === 'morning' && deaths > 0) sfxPlay('attack'); // pagi ada korban
    else if (s.phase === 'discussion') sfxPlay('bellDiscuss');
    else if (s.phase === 'defense' || s.phase === 'execution') sfxPlay('bellVote');
    else if (s.phase === 'voting' || s.phase === 'runoff') sfxPlay('bellVote');
    else if (s.phase === 'ended' && s.winner) sfxPlay(sfxDidIWin(s) ? 'win' : 'lose');
  }
  if (s.phase === 'night' && s.nightStep) {
    const stepSig = [s.round, s.nightStep].join('|');
    if (stepSig === sfxLastStepSig) return;
    sfxLastStepSig = stepSig;
    // Fatamorgana TIDAK berbunyi di sini: shimmer hanya diputar saat
    // Fatamorgana mengaktifkan pembalikan, dan hanya ia yang mendengarnya
    // (misterius — pemain lain tidak tahu ia memakai skill atau tidak).
    const stepSfx = { werewolf: 'howl', alpha: 'howl', doctor: 'heartbeat', guardian: 'heartbeat', witch: 'potion', seer: 'chime', sorcerer: 'chime' };
    if (stepSfx[s.nightStep]) sfxPlay(stepSfx[s.nightStep]);
  }
}
let seerChecks = {}; // id pemain -> {name, faction, isWolf, isMayor, roleName} — hanya Peramal yang melihat ini
let sorcererChecks = {}; // id -> {name, isSeer} — hanya Sorcerer
let investigatorChecks = {}; // id -> {name, clue} — hanya Investigator
let seerFlipped = new Set();
let chatTab = 'village'; // 'village' = Chat Desa (semua pemain), 'wolf' = Chat Werewolf (hanya tim Werewolf)

// ---- Two-step target confirm (2026-12-05) ----
// Klik pemain hanya MENANDAI pilihan (highlight); pilihan baru dikirim
// setelah tombol ✅ Konfirmasi diklik — mencegah salah klik di semua
// picker malam (Werewolf, Doctor, Witch racun, Seer, Cupid, Alpha, Hunter).
let nightSel = { step: null, ids: [], max: 1, skipped: false, kind: 'pick', skipLabel: '⏭ Lewati — tidak pilih siapa-siapa', onConfirm: null };
function nightPickNames() {
  if (nightSel.skipped) return 'Lewati — tidak pilih siapa-siapa';
  return nightSel.ids.map(id => {
    const el = document.querySelector('#night-targets button[data-id="' + id + '"]');
    return el ? el.textContent : id;
  }).join(', ');
}
function updateNightConfirm() {
  const box = $('night-confirm'); if (!box) return;
  const show = nightSel.ids.length > 0 || nightSel.skipped;
  box.classList.toggle('hidden', !show);
  if (show) {
    const ready = nightSel.skipped || nightSel.ids.length >= nightSel.max;
    $('night-picked-text').textContent = 'Kamu memilih: ' + nightPickNames()
      + (nightSel.skipped || nightSel.ids.length >= nightSel.max ? ' — klik Konfirmasi.' : ' (' + nightSel.ids.length + '/' + nightSel.max + ')');
    const cf = $('btn-night-confirm'); if (cf) cf.disabled = !ready;
  }
  document.querySelectorAll('#night-targets button').forEach(b => b.classList.toggle('picked', nightSel.ids.includes(b.dataset.id)));
}
function nightPickToggle(id) {
  if (nightSel.ids.includes(id)) nightSel.ids = nightSel.ids.filter(x => x !== id);
  else {
    nightSel.skipped = false;
    if (nightSel.ids.length < nightSel.max) nightSel.ids.push(id);
    else nightSel.ids[nightSel.ids.length - 1] = id; // sudah penuh: ganti pilihan terakhir
  }
  updateNightConfirm();
}
function nightPickSkip() { nightSel.ids = []; nightSel.skipped = true; updateNightConfirm(); }
function setupNightPicker(step, players, opts) {
  opts = opts || {};
  const max = opts.max || 1;
  const kind = opts.kind || 'pick';
  // Pertahankan pilihan kalau renderGame dipanggil ulang untuk giliran yang sama.
  if (nightSel.step !== step || nightSel.max !== max || nightSel.kind !== kind) {
    nightSel = { step, ids: [], max, skipped: false, kind, skipLabel: opts.skipLabel || '⏭ Lewati — tidak pilih siapa-siapa', onConfirm: opts.onConfirm || null };
  } else {
    nightSel.onConfirm = opts.onConfirm || nightSel.onConfirm;
    nightSel.skipLabel = opts.skipLabel || nightSel.skipLabel;
  }
  const box = $('night-targets');
  box.innerHTML = players.map(p => '<button data-id="' + p.id + '">' + p.name + '</button>').join('');
  box.querySelectorAll('button').forEach(b => { b.onclick = () => nightPickToggle(b.dataset.id); });
  const skipBtn = $('btn-night-skip');
  if (skipBtn) {
    skipBtn.textContent = nightSel.skipLabel;
    skipBtn.onclick = nightPickSkip;
    const row = skipBtn.closest('.pick-skip-row'); if (row) row.classList.remove('hidden');
  }
  updateNightConfirm();
}
function hideNightPickerExtras() {
  const row = document.querySelector('.pick-skip-row'); if (row) row.classList.add('hidden');
  const cf = $('night-confirm'); if (cf) cf.classList.add('hidden');
}
function nightConfirm() {
  if (!nightSel.onConfirm) return;
  const ready = nightSel.skipped || nightSel.ids.length >= nightSel.max;
  if (!ready) return;
  const ids = nightSel.skipped ? [] : [...nightSel.ids];
  const skipped = nightSel.skipped;
  const fn = nightSel.onConfirm;
  nightSel = { step: null, ids: [], max: 1, skipped: false, kind: 'pick', skipLabel: '⏭ Lewati — tidak pilih siapa-siapa', onConfirm: null };
  hideNightPickerExtras();
  fn(ids, skipped);
}
// Menerapkan pilihan yang sudah dikonfirmasi (demo). Mirror demoPickNight.
function demoApplyNightPick(step, ids, skipped) {
  if (!demo || demo.phase !== 'night') return;
  const n = demo.night;
  if (skipped) ids = [];
  if (step === 'werewolf') {
    if (demo.wolfRunoff) {
      // Vote voting ulang user: hanya target yang seri.
      const valid = ids.filter(id => demo.wolfRunoff.candidates.includes(id));
      if (ids.length && !valid.length) { err('Voting ulang hanya boleh memilih target yang seri.'); return; }
      demo.wolfRunoff.votes['me'] = valid.slice(0, 1);
      demoFinalizeWolfRunoff();
    } else {
      // Vote user dicatat di demo.wolfVotes (bot sudah vote duluan).
      const valid = ids.filter(id => {
        const p = demo.players.find(x => x.id === id);
        return p && p.alive && !DEMO_WOLF_ROLES.includes(p.role) && !DEMO_WOLF_TEAM.includes(p.role);
      });
      if (ids.length && !valid.length) { err('Tidak bisa menyerang sesama tim Serigala.'); return; }
      demo.wolfVotes = demo.wolfVotes || {};
      demo.wolfVotes['me'] = valid;
      demoUpdateWolfTally();
      const total = demo.players.filter(p => p.alive && DEMO_WOLF_ROLES.includes(p.role)).length;
      if (Object.keys(demo.wolfVotes).length < total) { err(''); renderDemo(); return; }
      const r = demoFinalizeWolfVote();
      if (r === 'runoff') { err(''); demo.awaiting = 'werewolf'; renderDemo(); return; }
    }
  } else if (step === 'cupid') {
    n.cupidChoice = ids.slice(0, 2);
    if (n.cupidChoice.length === 2) {
      const cn = n.cupidChoice.map(id => (demo.players.find(p => p.id === id) || {}).name || id).join(' & ');
      demoAddHistory('cupid', 'Cupid menjodohkan', `${cn} jadi sepasang kekasih.`, `Cupid diam-diam menjodohkan ${cn} — dua hati kini terikat.`);
    }
  } else if (step === 'seer') {
    if (ids.length) {
      const t = demo.players.find(p => p.id === ids[0]);
      if (t && t.alive) {
        n.seerChoice = t.id;
        let f = demoFactionOf(t);
        if (demo.event === 'darah') f = 'unclear'; // Bulan Darah: tidak jelas (patch #3)
        else if (n.mirageActive && (f === 'good' || f === 'bad')) f = f === 'good' ? 'bad' : 'good';
        n.seerResult = { id: t.id, name: t.name, faction: f, isWolf: f === 'bad', isMayor: f === 'Mayor' };
        demo.seerChecks = demo.seerChecks || {};
        demo.seerChecks[t.id] = { name: t.name, faction: f, isWolf: f === 'bad', isMayor: f === 'Mayor', role: t.role, roleName: ROLES[t.role] };
        seerChecks[t.id] = { name: t.name, faction: f, isWolf: f === 'bad', isMayor: f === 'Mayor', role: t.role, roleName: ROLES[t.role] };
        demoSay('Sistem', `Hasil cek Peramal: ${t.name} — ${FACTION_LABEL[f]}.`);
        demoAddHistory('seer', 'Peramal menerawang', `${t.name} — ${FACTION_LABEL[f]}.`, `Peramal menerawang ${t.name} — ternyata ${FACTION_LABEL[f]}!`);
      }
    }
  } else if (step === 'doctor') {
    n.doctorChoice = ids.slice(0, demo.doctorSaveMax || 1); n.doctorSave = n.doctorChoice.slice();
    const docVictims = [...new Set([...(n.wolfChoice || []), ...(n.serialChoice || [])])].filter(id => id !== n.guardianChoice);
    if (n.doctorChoice.length || docVictims.length) demo.me.doctorLastRound = demo.round; // daftar kosong = cooldown tidak terpakai
    if (n.doctorChoice.length) {
      const dn = n.doctorChoice.map(id => (demo.players.find(p => p.id === id) || {}).name || id).join(', ');
      demoAddHistory('doctor', 'Dokter melindungi', dn, `Dokter berjaga dan melindungi ${dn} malam ini.`);
    }
  } else if (step === 'alpha') {
    if (ids.length) {
      const t = demo.players.find(p => p.id === ids[0]);
      if (t && t.alive) {
        if (demo.round < 2) { err('Alpha baru bisa mengubah mulai Malam 2.'); return; }
        if (DEMO_WOLF_ROLES.includes(t.role)) { err('Alpha hanya bisa mengubah warga.'); return; }
        n.alphaChoice = t.id; demo.me.alphaUsed = true;
        demoAddHistory('alpha', 'Alpha mengubah warga', `${t.name} diubah jadi Serigala.`, `Alpha mengubah ${t.name} menjadi Serigala dalam gelap.`);
      }
    }
  } else if (step === 'witch') {
    if (ids.length && demo.me.potions && demo.me.potions.poison > 0) {
      n.witchPoison = ids[0]; demo.me.potions.poison--;
      const tn = (demo.players.find(p => p.id === ids[0]) || {}).name || ids[0];
      demoAddHistory('witch', 'Penyihir meracik ramuan', `Racun ke ${tn}.`, `Penyihir meracuni ${tn} dalam diam.`);
    }
  }
  err('');
  demo.awaiting = null; demo.nightStepIndex++; demoNextNightStep();
}
let settings = { preset: 'klasik', manual: false, roleCounts: {}, timers: { doppel: 20, cupid: 20, lover: 20, werewolf: 30, alpha: 20, mirage: 20, sorcerer: 20, seer: 20, investigator: 20, serial: 20, doctor: 20, guardian: 20, witch: 20, blight: 20, voting: 30, discussion: 120, defense: 60 }, narratorMode: false, eventMode: 'random', discussionMode: 'bergiliran', badWinMode: 'paritas' };
let isNarrator = false; // true kalau koneksi ini adalah Narator (bukan pemain)
let narrTab = 'script'; // tab aktif Panel Narator: 'script' | 'history' | 'roles'

function setTopPhase(t) { const el = $('tb-phase'); if (el) el.textContent = t || ''; }
// Warna background mengikuti fase, transisi halus 1 detik di CSS:
// malam = biru gelap, pagi/diskusi/voting/akhir = oranye hangat.
function setPhaseBg(phase) {
  const day = ['morning', 'discussion', 'voting', 'runoff', 'defense', 'execution', 'veto', 'tally', 'ended'].includes(phase);
  document.body.classList.toggle('phase-day', day);
  document.body.classList.toggle('phase-night', !day);
}
// Anime.js (di-vendor lokal di client/vendor/anime.min.js, MIT, tanpa CDN).
// Semua pemakaian dibungkus guard — kalau library gagal dimuat, animasi
// CSS yang sudah ada tetap jalan dan game tidak rusak.
function hasAnime() { return typeof window !== 'undefined' && typeof window.anime === 'function'; }
function animateIn(el, opts) {
  if (!el || !hasAnime()) return false;
  try {
    window.anime(Object.assign({ targets: el, opacity: [0, 1], translateY: [10, 0], duration: 450, easing: 'easeOutQuad' }, opts || {}));
    return true;
  } catch (_) { return false; }
}
// Stagger masuk kartu saat bagi peran di Room. Menggantikan class CSS
// 'dealing' kalau Anime.js ada; kalau tidak ada, CSS yang dipakai.
function animateDealStagger() {
  if (!hasAnime()) return false;
  try {
    const cards = document.querySelectorAll('#room-grid .room-card');
    if (!cards.length) return false;
    window.anime({ targets: cards, opacity: [0, 1], translateY: [-14, 0], rotate: [-6, 0], scale: [0.85, 1], duration: 450, delay: window.anime.stagger(120), easing: 'easeOutQuad' });
    return true;
  } catch (_) { return false; }
}
// Chat punya dua kanal: 'village' (Chat Desa, semua pemain) dan 'wolf'
// (Chat Werewolf — hanya tim Werewolf; server tidak pernah mengirim
// isi kanal wolf ke warga). Tema drawer berubah mengikuti tab aktif.
function demoIsWolf() { return !!(demo && demo.me && DEMO_WOLF_TEAM.includes(demo.me.role)); }
function userIsWolf() {
  if (demo) return demoIsWolf();
  return !!(state && state.me && DEMO_WOLF_TEAM.includes(state.me.role));
}
function chatTotalCount() {
  if (demo) return demo.chat.length + (demo.wolfChat || []).length;
  if (state) return (state.chat || []).length + (state.wolfChat || []).length;
  return 0;
}
function renderChatLog() {
  const logEl = $('chat-log'); if (!logEl) return;
  let msgs = [];
  if (demo) msgs = chatTab === 'wolf' ? (demo.wolfChat || []) : demo.chat;
  else if (state) msgs = chatTab === 'wolf' ? (state.wolfChat || []) : (state.chat || []);
  logEl.innerHTML = msgs.map(c => c.narrator
    ? `<div class="narr-msg"><b>🎙️ Narator ${c.name}:</b> ${c.text}</div>`
    : `<div><b>${c.name}:</b> ${c.text}</div>`).join('') || '<div class="hint">Belum ada chat.</div>';
  logEl.scrollTop = logEl.scrollHeight;
}
function updateChatTabs() {
  // Narator (multiplayer maupun demo) juga membaca chat pack — dia moderator
  // dan harus memantau percakapan tim Serigala. Warga tetap tidak melihat tab ini.
  const canSeeWolf = userIsWolf() || isNarrator || !!(demo && demo.narrator);
  const wolfBtn = $('chat-tab-wolf'), villageBtn = $('chat-tab-village');
  if (wolfBtn) { wolfBtn.classList.toggle('hidden', !canSeeWolf); wolfBtn.classList.toggle('wolf-tab', true); wolfBtn.classList.toggle('active', chatTab === 'wolf'); }
  if (villageBtn) villageBtn.classList.toggle('active', chatTab === 'village');
  if (!canSeeWolf && chatTab === 'wolf') chatTab = 'village';
  const title = $('chat-title');
  if (title) title.textContent = chatTab === 'wolf' ? ((isNarrator || (demo && demo.narrator)) ? '🐺 Chat Serigala — Narator memantau' : '🐺 Chat Serigala — hanya tim Serigala') : '🏡 Chat Desa (semua pemain)';
  const drawer = $('chat-drawer');
  if (drawer) drawer.classList.toggle('ww', chatTab === 'wolf');
  const fab = $('btn-chat-fab');
  if (fab) fab.classList.toggle('ww', userIsWolf());
  // Placeholder input: Narator di tab Serigala mengirim pengumuman (badge emas),
  // bukan sebagai Serigala.
  const inp = $('chat-in');
  if (inp) inp.placeholder = chatTab === 'wolf' ? ((isNarrator || (demo && demo.narrator)) ? 'Umumkan ke tim Serigala…' : 'Tulis pesan ke pack…') : 'Tulis pesan…';
  renderChatLog();
}
function updateChatBadge() {
  const b = $('chat-badge'); if (!b) return;
  const total = chatTotalCount();
  if (chatOpen) { chatSeen = total; b.classList.add('hidden'); return; }
  const un = total - chatSeen;
  b.textContent = un > 99 ? '99+' : String(un);
  b.classList.toggle('hidden', un <= 0);
}
function openChatDrawer() {
  chatOpen = true;
  const d = $('chat-drawer'); if (d) d.classList.remove('hidden');
  const b = $('chat-badge'); if (b) b.classList.add('hidden');
  chatSeen = chatTotalCount();
  updateChatTabs();
  const inp = $('chat-in'); if (inp) inp.focus();
}
function closeChatDrawer() {
  chatOpen = false;
  const d = $('chat-drawer'); if (d) d.classList.add('hidden');
  updateChatBadge();
}
const chatFab = $('btn-chat-fab');
if (chatFab) chatFab.onclick = () => { chatOpen ? closeChatDrawer() : openChatDrawer(); };
const chatCloseBtn = $('btn-chat-close');
if (chatCloseBtn) chatCloseBtn.onclick = closeChatDrawer;
const chatTabVillageBtn = $('chat-tab-village');
if (chatTabVillageBtn) chatTabVillageBtn.onclick = () => { chatTab = 'village'; updateChatTabs(); };
const chatTabWolfBtn = $('chat-tab-wolf');
if (chatTabWolfBtn) chatTabWolfBtn.onclick = () => { chatTab = 'wolf'; updateChatTabs(); };
// Tombol Konfirmasi / Batalkan untuk picker target dua langkah.
const btnNightConfirm = $('btn-night-confirm');
if (btnNightConfirm) btnNightConfirm.onclick = nightConfirm;
const btnNightCancel = $('btn-night-cancel');
if (btnNightCancel) btnNightCancel.onclick = () => { nightSel.ids = []; nightSel.skipped = false; updateNightConfirm(); };
document.addEventListener('keydown', e => { if (e.key === 'Escape' && chatOpen) closeChatDrawer(); });
// Hasil terawangan Peramal (persisten, hanya Peramal yang melihat).
const FACTION_LABEL = { good: 'Pihak Baik', bad: 'Pihak Jahat', neutral: 'Netral', Mayor: '👑 Mayor', unclear: '❓ Tidak jelas' };
function renderSeerBox() {
  const box = $('seer-box'); if (!box) return;
  const parts = [];
  for (const e of Object.values(seerChecks)) parts.push(`<div class="seer-line">🔮 <b>${e.name}</b> — ${e.faction ? (FACTION_LABEL[e.faction] || e.faction) : (e.isWolf ? 'Pihak Jahat' : 'Pihak Baik')}</div>`);
  for (const e of Object.values(sorcererChecks)) parts.push(`<div class="seer-line">🧙 <b>${e.name}</b> — ${e.isSeer ? 'Peramal!' : 'bukan Peramal'}</div>`);
  for (const e of Object.values(investigatorChecks)) parts.push(`<div class="seer-line">🕵️ <b>${e.name}</b> — ${e.clue}</div>`);
  if (!parts.length) { box.classList.add('hidden'); return; }
  box.classList.remove('hidden');
  $('seer-results').innerHTML = parts.join('');
}
function show(id) {
  for (const v of ['view-home', 'view-lobby', 'view-room', 'view-game']) $(v).classList.toggle('hidden', v !== id);
  // Header besar + bulan hanya menonjol di homepage. Begitu masuk Lobby /
  // Room / Game, tampil bar atas ramping yang tetap di tengah atas
  // (bukan di pojok kiri saja) supaya bagian atas tidak terasa sepi.
  document.body.classList.toggle('compact', id !== 'view-home');
  setPhaseBg('night');
  const fab = $('btn-chat-fab'); if (fab) fab.classList.toggle('hidden', id !== 'view-game');
  closeChatDrawer();
  setTopPhase(id === 'view-lobby' ? '🏠 Lobby' : id === 'view-room' ? '🚪 Room' : '');
}
function err(msg) { const e = $('home-err'); if (e) e.textContent = msg || ''; const g = $('game-err'); if (g) g.textContent = msg || ''; }
// ---- Auto-reconnect: kalau koneksi putus di tengah game, client
// menyambung lagi sendiri (tanpa refresh) dan gabung lagi ke room yang
// sama dengan nama yang sama — server mengembalikan peran, fase, dan
// timer yang sedang berjalan, TIDAK pernah membagikan peran baru.
let wsJoinInfo = null; // pesan join pertama: {type:'create_room'|'join_room', ...}
let wsReconnectTimer = null;
let wsReconnectDelay = 1000; // mulai 1 dtk, naik 2x tiap gagal, maks 10 dtk
let wsIntentionalClose = false; // true kalau user sengaja Keluar
let wsReconnecting = false;
function showReconnectBanner(text, sticky) {
  const b = $('reconnect-banner'); if (!b) return;
  b.textContent = text;
  b.classList.remove('hidden');
  if (b._hideT) clearTimeout(b._hideT);
  if (!sticky) b._hideT = setTimeout(() => b.classList.add('hidden'), 2500);
}
function hideReconnectBanner() { const b = $('reconnect-banner'); if (!b) return; if (b._hideT) clearTimeout(b._hideT); b.classList.add('hidden'); }
function stopReconnect() {
  wsReconnecting = false;
  if (wsReconnectTimer) { clearTimeout(wsReconnectTimer); wsReconnectTimer = null; }
  wsReconnectDelay = 1000;
  hideReconnectBanner();
}
function scheduleReconnect() {
  if (wsIntentionalClose || !state || !lobbyCode) return;
  wsReconnecting = true;
  showReconnectBanner('Kamu terputus, menyambung lagi…', true);
  wsReconnectTimer = setTimeout(() => {
    wsReconnectTimer = null;
    if (wsIntentionalClose) return;
    ws = connect();
  }, wsReconnectDelay);
  wsReconnectDelay = Math.min(10000, wsReconnectDelay * 2);
}
// Titik hijau = terhubung, merah = terputus. URL server TIDAK PERNAH
// ditampilkan di halaman — hanya statusnya saja.
function updateWsHint() {
  const dot = $('ws-dot'), hint = $('ws-hint');
  if (!hint) return;
  const up = !!(ws && ws.readyState === 1);
  if (dot) dot.classList.toggle('off', !up);
  if (!window.WS_URL) hint.textContent = 'Mode multiplayer belum aktif — isi config.js, atau main Mode Demo dulu.';
  else hint.textContent = up ? 'Server terhubung' : (wsReconnecting ? 'Server terputus — menyambung lagi…' : 'Server terputus.');
}
function connect() {
  const url = window.WS_URL || '';
  if (!url) { err('Server belum diisi: buka config.js dan isi window.WS_URL dengan alamat wss:// Railway kamu. Mode Demo tetap bisa dimainkan.'); return null; }
  if (wsReconnectTimer) { clearTimeout(wsReconnectTimer); wsReconnectTimer = null; }
  wsIntentionalClose = false;
  const s = new WebSocket(url);
  s.onopen = () => {
    wsReconnectDelay = 1000;
    updateWsHint();
    if (state && lobbyCode) {
      // Reconnect: gabung lagi ke room yang sama, nama yang sama.
      // JANGAN create_room lagi — itu akan membuat room baru.
      // Banner dulu, baru kirim — supaya jawaban server yang datang
      // cepat tidak tertimpa teks "Menyambung lagi…".
      showReconnectBanner('Menyambung lagi…', true);
      send({ type: 'join_room', name: myName, code: lobbyCode });
    } else if (wsJoinInfo) {
      send(wsJoinInfo); // koneksi pertama: buat / gabung room
    }
  };
  s.onmessage = ev => { try { onServer(JSON.parse(ev.data)); } catch (_) {} };
  s.onclose = () => {
    updateWsHint();
    if (wsIntentionalClose) return;
    if (!state || !lobbyCode) { err('Tidak bisa terhubung ke server. Periksa window.WS_URL di config.js.'); return; }
    scheduleReconnect();
  };
  s.onerror = () => { /* onclose yang menangani — jangan spam pesan error */ };
  return s;
}
function send(obj) { if (ws && ws.readyState === 1) ws.send(JSON.stringify(obj)); }

updateWsHint();

// ---- Panduan Role & Event (modal popup, bukan daftar panjang) ----
// Semua 28 peran + 13 event, deskripsi persis seperti sebelumnya —
// hanya cara tampilnya yang berubah: ringkas di halaman, detail di popup.
const guideModal = $('guide-modal');
let guideFilter = 'all'; // all | good | bad | neutral | event | how
let guideQuery = '';
let guideDetailKey = null; // { kind:'role'|'event', key } atau null
const GUIDE_FACTION_LABEL = { good: 'Pihak Baik', bad: 'Pihak Jahat', neutral: 'Netral' };
function guideItems() {
  const roles = Object.keys(ROLES).map(r => {
    let f = 'neutral';
    try { f = demoFactionOf({ role: r }); } catch (_) {}
    const fac = f === 'Mayor' ? 'good' : f;
    return { kind: 'role', key: r, emoji: ROLE_EMOJI[r] || '•', name: ROLES[r],
      faction: fac, factionLabel: f === 'Mayor' ? 'Pihak Baik • Mayor' : GUIDE_FACTION_LABEL[fac],
      desc: demoRoleDesc(r) };
  });
  const events = Object.keys(EVENTS).map(k => {
    const t = EVENTS[k]; const i = t.indexOf(' — ');
    return { kind: 'event', key: k, emoji: '🎲', name: i > 0 ? t.slice(0, i) : t,
      faction: 'event', factionLabel: 'Event Malam', desc: i > 0 ? t.slice(i + 3) : t };
  });
  return roles.concat(events);
}
function guideFilteredItems() {
  const q = guideQuery.trim().toLowerCase();
  return guideItems().filter(it => {
    if (guideFilter !== 'all' && it.faction !== guideFilter) return false;
    if (q && !(it.name.toLowerCase().includes(q) || it.desc.toLowerCase().includes(q))) return false;
    return true;
  });
}
function renderGuide() {
  if (!guideModal) return;
  const grid = $('guide-grid'), detail = $('guide-detail'), how = $('guide-how'), cnt = $('guide-count');
  if (!grid || !detail) return;
  document.querySelectorAll('#guide-filters .guide-pill').forEach(b => b.classList.toggle('active', b.dataset.filter === guideFilter));
  if (guideFilter === 'how') { grid.classList.add('hidden'); detail.classList.add('hidden'); if (how) how.classList.remove('hidden'); if (cnt) cnt.textContent = ''; return; }
  if (how) how.classList.add('hidden');
  if (guideDetailKey) {
    const it = guideItems().find(x => x.kind === guideDetailKey.kind && x.key === guideDetailKey.key);
    grid.classList.add('hidden'); detail.classList.remove('hidden');
    if (cnt) cnt.textContent = '';
    if (it) detail.innerHTML = '<button id="guide-back" class="ghost" type="button">← Kembali ke daftar</button>'
      + '<h3>' + it.emoji + ' ' + it.name + '</h3>'
      + '<p><span class="guide-faction">' + it.factionLabel + '</span></p>'
      + '<p>' + it.desc + '</p>';
    const back = $('guide-back'); if (back) back.onclick = () => { guideDetailKey = null; renderGuide(); };
    return;
  }
  detail.classList.add('hidden'); grid.classList.remove('hidden');
  const items = guideFilteredItems();
  if (cnt) cnt.textContent = items.length + ' dari ' + guideItems().length + ' entri ditampilkan.';
  grid.innerHTML = items.map(it => '<button class="guide-card-item" type="button" data-kind="' + it.kind + '" data-key="' + it.key + '"><span class="guide-card-emoji">' + it.emoji + '</span><span class="guide-card-name">' + it.name + '</span><span class="guide-card-fac">' + it.factionLabel + '</span></button>').join('')
    || '<p class="hint">Tidak ada yang cocok dengan pencarianmu.</p>';
  grid.querySelectorAll('.guide-card-item').forEach(b => b.onclick = () => { guideDetailKey = { kind: b.dataset.kind, key: b.dataset.key }; renderGuide(); });
}
function openGuide(filter) {
  if (!guideModal) return;
  if (filter) guideFilter = filter;
  guideDetailKey = null;
  guideModal.classList.remove('hidden');
  document.body.style.overflow = 'hidden';
  renderGuide();
  const sq = $('guide-search'); if (sq) sq.focus();
}
function closeGuide() { if (!guideModal) return; guideModal.classList.add('hidden'); document.body.style.overflow = ''; }
const guideBtnHome = $('btn-guide-home');
if (guideBtnHome) guideBtnHome.onclick = () => openGuide('all');
const guideBtnRoom = $('btn-guide-room');
if (guideBtnRoom) guideBtnRoom.onclick = () => openGuide('all');
const helpBtn = $('btn-help');
if (helpBtn) helpBtn.onclick = () => openGuide('all');
const guideClose = $('btn-guide-close');
if (guideClose) guideClose.onclick = closeGuide;
if (guideModal) guideModal.addEventListener('click', e => { if (e.target === guideModal) closeGuide(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape' && guideModal && !guideModal.classList.contains('hidden')) closeGuide(); });
const guideSearch = $('guide-search');
if (guideSearch) guideSearch.addEventListener('input', () => { guideQuery = guideSearch.value; guideDetailKey = null; renderGuide(); });
document.querySelectorAll('#guide-filters .guide-pill').forEach(b => b.onclick = () => { guideFilter = b.dataset.filter; guideDetailKey = null; renderGuide(); });
// Hook test: modal panduan.
window.__werewolfGuide = {
  open: f => openGuide(f || 'all'),
  close: closeGuide,
  isOpen: () => !!guideModal && !guideModal.classList.contains('hidden'),
  setQuery: q => { const s = $('guide-search'); if (s) s.value = q; guideQuery = q; guideDetailKey = null; renderGuide(); },
  setFilter: f => { guideFilter = f; guideDetailKey = null; renderGuide(); },
  count: () => document.querySelectorAll('#guide-grid .guide-card-item').length,
  clickCard: key => { const b = document.querySelector('#guide-grid .guide-card-item[data-key="' + key + '"]'); if (b) b.click(); },
  detailVisible: () => !!$('guide-detail') && !$('guide-detail').classList.contains('hidden'),
  detailText: () => ($('guide-detail') || { textContent: '' }).textContent,
  clickBack: () => { const b = $('guide-back'); if (b) b.click(); },
  bodyLocked: () => document.body.style.overflow === 'hidden',
  totalItems: () => guideItems().length,
};
let lobbyMode = null; // 'multi' | 'multi-offline' | 'demo'
let demoPlayerCount = 8;
let expectedPlayers = 8; // rencana jumlah pemain multiplayer — validasi peran memakai angka ini, bukan jumlah yang sudah join
let lobbyCode = '';
function makeLobbyCode() { const chars = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; let c = ''; for (let i = 0; i < 4; i++) c += chars[Math.floor(Math.random() * chars.length)]; return c; }
function wolfCountFor(n) { return n >= 37 ? 8 : n >= 33 ? 7 : n >= 27 ? 6 : n >= 21 ? 5 : n >= 17 ? 4 : n >= 13 ? 3 : 2; }
// Distribusi preset yang diskalakan ke jumlah pemain (6–40).
// Prinsip: peran khusus ikut bertambah seiring pemain bertambah, Warga hanya
// pengisi sisa dan tidak pernah mendominasi. Target Warga: Klasik ~30-40%,
// Lengkap ~20-35%, Chaos ~12-25% (selalu minimal 2 Warga).
// Klasik: peran inti desa saja. Lengkap: Klasik + Cupid, peran masuk lebih
// cepat. Chaos: peran solo & tim serigala (Tanner, Traitor, Lycan,
// Alpha, Lone Wolf); Alpha menggantikan 1 Werewolf biasa, Lone Wolf tambahan.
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
    // Pangkas peran utilitas desa dulu (Mason, Sheriff, …) supaya peran
    // eksotis khas tiap preset (Lone, Cub, Mirage, Blight, Doppel, …)
    // tetap ada walau pemain 40 — Warga minimal 2 selalu dijaga.
    const trim = ['mason', 'sheriff', 'apprentice', 'guardian', 'mayor', 'cupid', 'hunter', 'tanner', 'lycan', 'traitor', 'witch', 'investigator', 'survivor', 'lover', 'doppel', 'blight', 'sorcerer', 'mirage', 'cub', 'lone', 'serial'];
    let over = specials - (n - 2);
    for (const r of trim) { while (over > 0 && (c[r] || 0) > 0) { c[r]--; over--; } if (over <= 0) break; }
  }
  return c;
}
function countsMatchPreset(counts, preset, n) {
  const want = presetCounts(preset, n);
  // Warga diabaikan saat membandingkan: di mode manual Warga adalah
  // pengisi sisa (total - peran khusus), bukan bagian dari preset.
  const keys = new Set([...Object.keys(counts).filter(k => k !== 'villager'), ...Object.keys(want)]);
  for (const k of keys) if ((counts[k] || 0) !== (want[k] || 0)) return false;
  return true;
}
// Maksimum tiap peran — sama dengan server/server.js.
const CLIENT_ROLE_MAX = { werewolf: 8, villager: 40, seer: 1, doctor: 1, witch: 1, hunter: 1, cupid: 1, mayor: 1, apprentice: 1, mason: 3, traitor: 1, alpha: 1, lone: 1, lycan: 1, tanner: 1, guardian: 1, sheriff: 1, investigator: 1, castor: 1, pollux: 1, mirage: 1, sorcerer: 1, doppel: 1, serial: 1, blight: 1, survivor: 1, lover: 1, cub: 1 };
function manualSpecialsSum(counts) { return Object.entries(counts || {}).filter(([k]) => k !== 'villager').reduce((a, [, v]) => a + (v || 0), 0); }
function manualTotal(counts) { return Object.values(counts || {}).reduce((a, b) => a + (b || 0), 0); }
// Peran yang paling tidak penting dipangkas dulu saat hitungan manual
// harus mengecil (mis. jumlah pemain diturunkan).
const MANUAL_TRIM_ORDER = ['mason', 'sheriff', 'apprentice', 'guardian', 'mayor', 'cupid', 'hunter', 'tanner', 'lycan', 'traitor', 'witch', 'investigator', 'survivor', 'lover', 'doppel', 'blight', 'sorcerer', 'mirage', 'cub', 'lone', 'serial', 'doctor', 'seer', 'werewolf'];
// Rapikan hitungan manual agar totalnya selalu = jumlah pemain:
// peran khusus dipertahankan sebisa mungkin, Warga mengisi sisa,
// minimal 2 Warga kalau memungkinkan, dan Werewolf tidak pernah 0.
function normalizeManualCounts(n) {
  n = Math.min(40, Math.max(6, Number(n) || 8));
  const counts = settings.roleCounts;
  for (const k of Object.keys(counts)) if (!ROLES[k]) delete counts[k];
  const trimOne = () => {
    for (const r of MANUAL_TRIM_ORDER) {
      if (r === 'werewolf' && (counts.werewolf || 0) <= 1) continue; // Werewolf jangan sampai 0
      if ((counts[r] || 0) > 0) { counts[r]--; return true; }
    }
    return false;
  };
  while (manualSpecialsSum(counts) > n) { if (!trimOne()) break; }
  while (n - manualSpecialsSum(counts) < 2) { if (!trimOne()) break; }
  counts.villager = Math.max(0, n - manualSpecialsSum(counts));
  if ((counts.werewolf || 0) < 1) { counts.werewolf = 1; counts.villager = Math.max(0, n - manualSpecialsSum(counts)); }
}
// Isi hitungan manual dari preset, lalu samakan totalnya dengan jumlah pemain.
function applyPresetToManual(preset, n) {
  settings.roleCounts = presetCounts(preset === 'custom' ? 'klasik' : preset, n);
  normalizeManualCounts(n);
}
// Dipanggil setelah user mengubah +/- manual: kalau hitungan manual sudah
// tidak cocok dengan preset yang sedang dipilih, preset otomatis jadi Custom.
// Tidak pernah mengembalikan Custom ke preset lain secara otomatis.
function syncPresetFromManual() {
  if (!settings.manual || settings.preset === 'custom') return;
  const n = lobbyPlayerCount();
  if (countsMatchPreset(settings.roleCounts, settings.preset, n)) return;
  settings.preset = 'custom';
  const sel = $('preset');
  if (sel) sel.value = 'custom';
}
const TIMER_PRESETS = {
  kilat: { doppel: 10, cupid: 10, lover: 10, werewolf: 10, alpha: 10, mirage: 10, sorcerer: 10, seer: 10, investigator: 10, serial: 10, doctor: 10, guardian: 10, witch: 10, blight: 10, voting: 15, discussion: 60, defense: 30 },
  normal: { doppel: 20, cupid: 20, lover: 20, werewolf: 30, alpha: 20, mirage: 20, sorcerer: 20, seer: 20, investigator: 20, serial: 20, doctor: 20, guardian: 20, witch: 20, blight: 20, voting: 30, discussion: 120, defense: 60 },
  santai: { doppel: 30, cupid: 30, lover: 30, werewolf: 45, alpha: 30, mirage: 30, sorcerer: 30, seer: 30, investigator: 30, serial: 30, doctor: 30, guardian: 30, witch: 30, blight: 30, voting: 60, discussion: 180, defense: 90 },
};
function effectiveRoleCounts() {
  const n = lobbyPlayerCount();
  if (settings.manual) return { ...settings.roleCounts };
  if (settings.preset === 'custom') return Object.keys(settings.roleCounts).length ? { ...settings.roleCounts } : presetCounts('klasik', n);
  return presetCounts(settings.preset, n);
}
let isCustomCount = false;
function getPlannedPlayerCount() {
  const sel = $('lobby-count');
  if (!sel) return lobbyMode === 'demo' ? demoPlayerCount : expectedPlayers;
  if (sel.value === 'custom') {
    const inp = $('lobby-count-custom');
    const v = Number(inp ? inp.value : 0);
    return v >= 6 && v <= 40 ? v : (lobbyMode === 'demo' ? demoPlayerCount : expectedPlayers);
  }
  const v = Number(sel.value);
  return v >= 6 && v <= 40 ? v : 8;
}
function setLobbyCountUI(n) {
  const sel = $('lobby-count'); if (!sel) return;
  const inp = $('lobby-count-custom');
  if (isCustomCount) {
    sel.value = 'custom';
    if (inp) { inp.classList.remove('hidden'); inp.value = String(n); }
  } else {
    sel.value = String(n);
    if (inp) inp.classList.add('hidden');
  }
}
function lobbyPlayerCount() {
  if (lobbyMode === 'demo') return demoPlayerCount;
  const actual = state && state.players ? state.players.length : 0;
  return Math.max(getPlannedPlayerCount(), actual, 1);
}
// Tampilkan lobby lokal — selalu dipanggil dulu sebelum game dimulai,
// baik multiplayer (server ada / tidak ada) maupun Mode Demo.
function showLocalLobby(mode, code, isHost) {
  lobbyMode = mode;
  lobbyCode = code || makeLobbyCode();
  state = null;
  show('view-lobby');
  $('room-code').textContent = lobbyCode;
  $('lobby-mode').textContent = mode === 'demo' ? 'Lobby — Mode Demo (lawan bot)' : mode === 'multi-offline' ? 'Lobby — Multiplayer (server belum aktif)' : 'Lobby — Multiplayer';
  $('lobby-warning').classList.toggle('hidden', mode !== 'multi-offline');
  setLobbyCountUI(mode === 'demo' ? demoPlayerCount : expectedPlayers);
  const presetSel = $('preset'); if (presetSel) presetSel.value = settings.preset;
  const manualBox = $('manual'); if (manualBox) manualBox.checked = !!settings.manual;
  const dmSel = $('discussion-mode'); if (dmSel) dmSel.value = settings.discussionMode || 'bergiliran';
  const bwSel = $('bad-win-mode'); if (bwSel) bwSel.value = settings.badWinMode || 'paritas';
  $('host-controls').classList.toggle('hidden', isHost === false);
  $('btn-start').textContent = mode === 'demo' ? '▶️ Mulai Demo' : '▶️ Mulai Game';
  renderLobbyPlayers([{ name: myName, isHost: !!isHost, connected: true }]);
  updateNarratorSettingsUI();
  updateLobbyNarratorCard(null);
  // Mode Narator ADA di demo juga — Narator menguji sendiri lawan bot.
  // Toggle + teks keterangannya selalu tampil bersama (dibungkus
  // #narrator-toggle-wrap) supaya tidak pernah ada teks tanpa checkbox.
  // Kalau manual sudah aktif dari lobby sebelumnya, samakan dulu totalnya
  // dengan jumlah pemain lobby ini (Warga mengisi sisa).
  if (settings.manual) normalizeManualCounts(mode === 'demo' ? demoPlayerCount : expectedPlayers);
  renderTimers(); renderRoleManual(); updateLobbyMeta();
  $('lobby-note').textContent = mode === 'demo' ? 'Kamu Room Master demo. Atur peran & timer, lalu mulai.' : isHost === false ? 'Menunggu host memulai…' : mode === 'multi-offline' ? 'Server belum aktif — atur setting dulu, atau main Mode Demo.' : 'Menghubungkan ke server…';
}
function renderLobbyPlayers(players) {
  $('player-list').innerHTML = players.map(p => `<li><span>${p.name}${p.isHost ? ' 👑' : ''}</span><span>${p.connected === false ? 'offline' : 'online'}</span></li>`).join('');
  $('lobby-count-line').textContent = lobbyMode === 'demo'
    ? (settings.narratorMode ? `🎙️ Narator: ${myName || 'Kamu'} — demo: ${demoPlayerCount} pemain, semua bot` : `${players.length} pemain di lobby (demo: ${demoPlayerCount} pemain, bot mengisi sisanya)`)
    : `${players.length} pemain di lobby (rencana ${expectedPlayers} pemain)`;
}
// Cek validasi peran untuk jumlah pemain n (dipakai lobby setting dan Room).
function lobbyRolesCheck(nOverride) {
  const n = nOverride || lobbyPlayerCount();
  const counts = effectiveRoleCounts();
  const total = manualTotal(counts);
  const specials = manualSpecialsSum(counts);
  const villagers = counts.villager || 0;
  // Di luar mode manual, Warga mengisi sisa (tidak ada di roleCounts).
  const filler = settings.manual ? 0 : Math.max(0, n - total);
  // Peringatan tim serigala terlalu besar hanya menghitung yang benar-benar membunuh
  // (Werewolf/Alpha/Lone/Cub) — Traitor, Pollux, Mirage, Sorcerer tidak ikut membunuh.
  const wolves = (counts.werewolf || 0) + (counts.alpha || 0) + (counts.lone || 0) + (counts.cub || 0);
  let msg = '', bad = false;
  if (settings.manual) {
    if (total !== n) { msg = `⛔ Total peran (${total}) belum sama dengan jumlah pemain (${n}).`; bad = true; }
    else if (!(counts.werewolf > 0)) { msg = '⚠️ Minimal 1 Serigala. Tambah Serigala dulu.'; bad = true; }
    else if (villagers < 2) { msg = `⚠️ Minimal 2 Warga (sekarang ${villagers}). Kurangi 1 peran khusus (tombol −) untuk menambah Warga.`; bad = true; }
    else msg = `✅ Total peran: ${total} / ${n} pemain — siap main.`;
  } else if (total > n) {
    // Sisa hitungan Custom lama (manual pernah aktif lalu dimatikan).
    msg = `⛔ Total peran (${total}) melebihi jumlah pemain (${n}). Pilih preset lain atau aktifkan manual.`; bad = true;
  } else {
    msg = `Preset ${settings.preset}: ${specials} peran khusus + ${villagers + filler} Warga = ${n} pemain.`;
  }
  if (!bad && wolves > Math.ceil(n / 3)) { msg += ' Hati-hati: tim Serigala terlalu besar.'; bad = true; }
  return { bad, msg, n, counts, total, villagers, wolves };
}
function updateLobbyMeta() {
  const check = lobbyRolesCheck();
  const n = check.n, total = check.total;
  const v = $('lobby-validation'); const est = $('lobby-estimate'); const tot = $('role-total');
  if (v) { v.textContent = check.msg; v.classList.toggle('bad', check.bad); }
  if (tot) { tot.textContent = settings.manual ? `Total peran: ${total} / ${n}` : ''; tot.classList.toggle('hidden', !settings.manual); tot.classList.toggle('bad', check.bad); }
  const t = settings.timers;
  let round = t.discussion + t.voting + (t.defense || 60);
  // Estimasi ronde: jumlahkan timer tiap langkah malam yang perannya ada.
  for (const [k] of TIMER_DEFS) {
    if (['voting', 'discussion', 'defense'].includes(k)) continue;
    if (check.counts[k]) round += t[k] || 0;
  }
  const fmt = s => `${Math.floor(s / 60)} mnt ${s % 60} dtk`;
  if (est) est.textContent = `⏱️ Estimasi: ±${fmt(round)} / ronde, ±${fmt(round * 4)} / game (sekitar 4 ronde).`;
  const startBtn = $('btn-start');
  if (startBtn) {
    if (lobbyMode === 'multi-offline') startBtn.disabled = true;
    else if (lobbyMode === 'demo') startBtn.disabled = check.bad;
    else if (lobbyMode === 'multi') startBtn.disabled = check.bad || !(state && state.players && state.players.length >= 6);
  }
}
$('btn-create').onclick = () => {
  myName = $('name').value.trim(); if (!myName) return err('Isi namamu dulu.');
  err('');
  // Selalu mulai sebagai pemain; Mode Narator dipilih nanti di Lobby
  // (Pengaturan Room Master), bukan di homepage.
  settings.narratorMode = false;
  // Selalu ke lobby dulu — jangan langsung mulai game.
  if (!window.WS_URL) { showLocalLobby('multi-offline', null, true); return; }
  showLocalLobby('multi', null, true);
  wsJoinInfo = { type: 'create_room', name: myName, settings };
  ws = connect();
};
$('btn-join').onclick = () => {
  myName = $('name').value.trim(); const code = $('code').value.trim().toUpperCase();
  if (!myName || !code) return err('Isi nama dan kode room.');
  err('');
  // Gabung selalu sebagai pemain. Narator yang terputus reconnect otomatis
  // di server kalau namanya sama dengan Narator room itu (tanpa centang).
  if (!window.WS_URL) { showLocalLobby('multi-offline', code, false); return; }
  showLocalLobby('multi', code, false);
  wsJoinInfo = { type: 'join_room', name: myName, code };
  ws = connect();
};
$('btn-demo').onclick = () => { myName = $('name').value.trim() || 'Kamu'; err(''); settings.narratorMode = false; showLocalLobby('demo', null, true); };

// ---- Lobby ----
function renderTimers() {
  $('timers').innerHTML = TIMER_DEFS.map(([k, label, def]) => {
    const v = settings.timers[k] != null ? settings.timers[k] : def;
    const max = k === 'discussion' ? 300 : k === 'defense' ? 90 : 60, min = k === 'discussion' ? 60 : k === 'defense' ? 30 : 5;
    return `<div class="timer-row timer-setting"><span class="timer-label">${label}</span><input type="range" min="${min}" max="${max}" step="5" value="${v}" data-timer="${k}"><b class="timer-value">${v} dtk</b></div>`;
  }).join('');
  document.querySelectorAll('[data-timer]').forEach(el => el.oninput = () => {
    settings.timers[el.dataset.timer] = Number(el.value);
    el.parentElement.querySelector('b').textContent = el.value + ' dtk';
    syncTimerPresetSelect(); syncSimpleTimers();
    updateLobbyMeta();
    if (ws) send({ type: 'update_settings', settings });
  });
  syncSimpleTimers(); syncTimerPresetSelect();
}
// Tampilan timer sederhana: preset + 3 slider (Malam, Voting, Diskusi).
// Slider Malam menyamakan semua timer langkah malam; detail per peran ada
// di balik tombol "Detail per peran". Mengubah satu slider detail membuat
// preset jadi Custom (pola yang sama dengan preset peran).
let timerDetailOpen = false;
function nightTimerValue() {
  const vals = NIGHT_TIMER_KEYS.map(k => settings.timers[k] || 20);
  const first = vals[0];
  return vals.every(v => v === first) ? first : Math.round(vals.reduce((a, b) => a + b, 0) / vals.length / 5) * 5;
}
function nightTimersUniform() {
  const vals = NIGHT_TIMER_KEYS.map(k => settings.timers[k] || 20);
  return vals.every(v => v === vals[0]);
}
function syncSimpleTimers() {
  const set = (key, v) => { const el = document.querySelector(`[data-timer-simple="${key}"]`); if (!el) return; el.value = String(v); const b = el.parentElement.querySelector('b'); if (b) b.textContent = v + ' dtk'; };
  set('night', nightTimerValue());
  set('voting', settings.timers.voting || 30);
  set('discussion', settings.timers.discussion || 120);
  const hint = $('timer-night-hint');
  if (hint) hint.classList.toggle('hidden', nightTimersUniform());
}
function syncTimerPresetSelect() {
  const sel = $('timer-preset'); if (!sel) return;
  const match = Object.entries(TIMER_PRESETS).find(([, p]) => TIMER_DEFS.every(([k]) => (settings.timers[k] || 0) === p[k]));
  sel.value = match ? match[0] : 'custom';
}
function applySimpleTimer(key, v) {
  if (key === 'night') for (const k of NIGHT_TIMER_KEYS) settings.timers[k] = v;
  else settings.timers[key] = v;
  // Samakan tampilan slider detail dengan nilai baru.
  document.querySelectorAll('[data-timer]').forEach(el => {
    const k = el.dataset.timer;
    if (settings.timers[k] != null) { el.value = String(settings.timers[k]); const b = el.parentElement.querySelector('b'); if (b) b.textContent = settings.timers[k] + ' dtk'; }
  });
  syncTimerPresetSelect(); syncSimpleTimers(); updateLobbyMeta();
  if (ws) send({ type: 'update_settings', settings });
}
// Setting peran manual: dikelompokkan per faksi dalam 3 grup lipat
// (Good Side / Bad Side / Neutral) + grid ringkas 2 kolom, supaya halaman
// lobby tidak memanjang. Good Side terbuka default, 2 grup lain tertutup.
// Tiap baris hanya: nama peran + [-] jumlah [+] — deskripsi lengkap ada
// di popup Panduan. Logika +/- dan validasi sama seperti sebelumnya.
const MANUAL_GROUPS = [
  { key: 'good', label: 'Pihak Baik', team: 'village' },
  { key: 'bad', label: 'Pihak Jahat', team: 'wolf' },
  { key: 'neutral', label: 'Netral', team: 'neutral' },
];
let manualGroupsCollapsed = { good: false, bad: true, neutral: true };
let manualHint = ''; // pesan singkat saat +/- manual ditolak (mis. peran sudah 0)
function manualGroupOf(role) {
  const t = demoRoleTeam(role);
  return t === 'village' ? 'good' : t === 'wolf' ? 'bad' : 'neutral';
}
function renderRoleManual() {
  const box = $('role-manual');
  box.classList.toggle('hidden', !settings.manual);
  if (!settings.manual) return;
  const counts = settings.roleCounts;
  let html = '';
  for (const g of MANUAL_GROUPS) {
    const roles = Object.keys(ROLES).filter(r => manualGroupOf(r) === g.key);
    const sum = roles.reduce((a, r) => a + (counts[r] || 0), 0);
    const collapsed = manualGroupsCollapsed[g.key];
    html += `<div class="manual-group"><button type="button" class="manual-group-head" data-group="${g.key}"><span>${collapsed ? '▶' : '▼'} ${g.label}</span><span class="badge">${g.label} • ${sum}</span></button>`;
    if (!collapsed) {
      html += '<div class="manual-grid">' + roles.map(r => {
        const c = counts[r] || 0;
        return `<div class="manual-row"><span>${ROLES[r]}</span><span class="pill"><button type="button" data-role="${r}" data-d="-1">−</button> <b>${c}</b> <button type="button" data-role="${r}" data-d="1">+</button></span></div>`;
      }).join('') + '</div>';
    }
    html += '</div>';
  }
  html += '<p class="hint">Warga mengisi sisa otomatis — total peran selalu sama dengan jumlah pemain. Minimal 1 Serigala &amp; 2 Warga.</p>' + (manualHint ? `<p class="hint bad">${manualHint}</p>` : '');
  box.innerHTML = html;
  box.querySelectorAll('.manual-group-head').forEach(b => b.onclick = () => {
    manualGroupsCollapsed[b.dataset.group] = !manualGroupsCollapsed[b.dataset.group];
    renderRoleManual();
  });
  box.querySelectorAll('button[data-role]').forEach(b => b.onclick = () => {
    const r = b.dataset.role, d = Number(b.dataset.d);
    const n = lobbyPlayerCount();
    manualHint = '';
    if (r === 'villager') {
      // Warga adalah pengisi sisa: mengubahnya langsung akan merusak total.
      manualHint = `Warga mengisi sisa agar total tetap ${n} — tekan + pada peran khusus untuk mengurangi Warga, atau − pada peran khusus untuk menambah Warga.`;
    } else if (d > 0) {
      if ((counts[r] || 0) >= (CLIENT_ROLE_MAX[r] || 1)) manualHint = `${ROLES[r]} sudah maksimal (${CLIENT_ROLE_MAX[r]}).`;
      else if (manualTotal(counts) < n) counts[r] = (counts[r] || 0) + 1; // total masih kurang: tambah bebas
      else if ((counts.villager || 0) > 0) { counts[r] = (counts[r] || 0) + 1; counts.villager = (counts.villager || 0) - 1; } // Warga berkurang 1, total tetap n
      else manualHint = 'Sudah tidak ada Warga lagi untuk diganti — kurangi peran khusus dulu.';
    } else {
      if ((counts[r] || 0) <= 0) manualHint = `${ROLES[r]} sudah 0.`;
      else { counts[r]--; counts.villager = (counts.villager || 0) + 1; } // Warga bertambah 1, total tetap n
    }
    syncPresetFromManual();
    renderRoleManual(); updateLobbyMeta(); if (ws) send({ type: 'update_settings', settings });
  });
}
$('preset').onchange = e => {
  const prev = settings.preset;
  const val = e.target.value;
  if (val === 'custom') {
    // User memilih Custom langsung: aktifkan mode manual dari hitungan preset sebelumnya.
    settings.preset = 'custom';
    if (!settings.manual) {
      settings.manual = true;
      const mb = $('manual'); if (mb) mb.checked = true;
      if (!Object.keys(settings.roleCounts).length) applyPresetToManual(prev === 'custom' ? 'klasik' : prev, lobbyPlayerCount());
      else normalizeManualCounts(lobbyPlayerCount());
    }
  } else {
    settings.preset = val;
    // Preset berubah saat manual aktif: hitungan manual ikut preset baru,
    // totalnya langsung disamakan dengan jumlah pemain (Warga mengisi sisa).
    if (settings.manual) applyPresetToManual(val, lobbyPlayerCount());
  }
  renderRoleManual(); updateLobbyMeta(); if (ws) send({ type: 'update_settings', settings });
};
$('manual').onchange = e => {
  settings.manual = e.target.checked;
  // Saat manual dicentang, hitungan manual mengikuti preset yang sedang dipilih,
  // totalnya langsung = jumlah pemain (Warga mengisi sisa).
  if (settings.manual) applyPresetToManual(settings.preset, lobbyPlayerCount());
  renderRoleManual(); updateLobbyMeta(); if (ws) send({ type: 'update_settings', settings });
};
// Event tiap ronde (hanya kalau Mode Narator aktif): Random = diundi
// otomatis, Manual = Narator memilih 1 dari 13 event sebelum malam dimulai.
const eventModeSel = $('event-mode');
if (eventModeSel) eventModeSel.onchange = e => {
  settings.eventMode = e.target.value === 'manual' ? 'manual' : 'random';
  updateLobbyMeta();
  if (ws) send({ type: 'update_settings', settings });
};
const discussionModeSel = $('discussion-mode');
if (discussionModeSel) discussionModeSel.onchange = e => {
  settings.discussionMode = e.target.value === 'bebas' ? 'bebas' : 'bergiliran';
  updateLobbyMeta();
  if (ws) send({ type: 'update_settings', settings });
};
const badWinModeSel = $('bad-win-mode');
if (badWinModeSel) badWinModeSel.onchange = e => {
  settings.badWinMode = e.target.value === 'habisi' ? 'habisi' : 'paritas';
  updateLobbyMeta();
  if (ws) send({ type: 'update_settings', settings });
};
function updateNarratorSettingsUI() {
  const box = $('narrator-settings');
  if (box) box.classList.toggle('hidden', !settings.narratorMode);
  const sel = $('event-mode');
  if (sel) sel.value = settings.eventMode || 'random';
  const t = $('narrator-toggle');
  if (t) t.checked = !!settings.narratorMode;
}
// Kartu Narator di Lobby (di bawah daftar pemain): tampil kalau ada
// Narator di room ini — dari state server, atau dari setting lokal saat
// server belum aktif (multi-offline).
function updateLobbyNarratorCard(s) {
  const card = $('lobby-narrator-card'); if (!card) return;
  const narr = s ? s.narrator : (settings.narratorMode ? { name: myName } : null);
  if (narr) {
    card.classList.remove('hidden');
    card.innerHTML = `🎙️ <b>Narator: ${narr.name}</b> — tidak ikut main, dia yang klik Lanjut &amp; pilih event.`;
  } else card.classList.add('hidden');
}
// Toggle "Berperan sebagai Narator" di Pengaturan Room Master.
// Multiplayer: kirim set_narrator ke server — server yang mengubah host
// jadi Narator (slot terpisah) atau sebaliknya, lalu state baru dikirim
// balik ke semua pemain. Offline: hanya ubah setting lokal.
function onNarratorToggle(on) {
  on = !!on;
  if (lobbyMode === 'multi') {
    if (ws && ws.readyState === 1) { send({ type: 'set_narrator', on }); return; }
    // Belum terhubung ke server: kembalikan checkbox ke state terakhir.
    const t = $('narrator-toggle'); if (t) t.checked = !!settings.narratorMode;
    err('Menghubungkan ke server… coba lagi sebentar lagi.');
    return;
  }
  settings.narratorMode = on;
  updateNarratorSettingsUI();
  updateLobbyNarratorCard(null);
  if (lobbyMode === 'multi-offline') renderLobbyPlayers(on ? [] : [{ name: myName, isHost: true, connected: true }]);
  else if (lobbyMode === 'demo') {
    // Demo: Narator slot terpisah, semua slot pemain diisi bot.
    renderLobbyPlayers(on ? [] : [{ name: myName, isHost: true, connected: true }]);
    $('lobby-note').textContent = on ? 'Kamu Narator demo. Atur peran & timer, lalu mulai — bot mengisi semua pemain.' : 'Kamu Room Master demo. Atur peran & timer, lalu mulai.';
  }
  updateLobbyMeta();
}
const narrToggle = $('narrator-toggle');
if (narrToggle) narrToggle.onchange = () => onNarratorToggle(narrToggle.checked);
$('timer-preset').onchange = e => {
  const p = TIMER_PRESETS[e.target.value]; if (!p) return;
  settings.timers = { ...p }; renderTimers(); updateLobbyMeta();
  if (ws && lobbyMode === 'multi') send({ type: 'update_settings', settings });
};
// Slider timer sederhana (Malam / Voting / Diskusi) + tombol detail per peran.
document.querySelectorAll('[data-timer-simple]').forEach(el => el.oninput = () => {
  const v = Number(el.value);
  el.parentElement.querySelector('b').textContent = v + ' dtk';
  applySimpleTimer(el.dataset.timerSimple, v);
});
const timerDetailBtn = $('timer-detail-toggle');
if (timerDetailBtn) timerDetailBtn.onclick = () => {
  timerDetailOpen = !timerDetailOpen;
  const box = $('timers'); if (box) box.classList.toggle('hidden', !timerDetailOpen);
  timerDetailBtn.innerHTML = (timerDetailOpen ? '▼' : '▶') + ' Detail per peran';
};
$('lobby-count').onchange = e => {
  const inp = $('lobby-count-custom');
  if (e.target.value === 'custom') {
    isCustomCount = true;
    if (inp) { inp.classList.remove('hidden'); if (!inp.value) inp.value = String(expectedPlayers || demoPlayerCount || 12); inp.focus(); }
  } else {
    isCustomCount = false;
    if (inp) inp.classList.add('hidden');
  }
  demoPlayerCount = getPlannedPlayerCount(); expectedPlayers = demoPlayerCount;
  // Jumlah pemain berubah: hitungan manual ikut disesuaikan agar totalnya
  // tetap = jumlah pemain baru (Warga membesar / mengecil mengisi sisa).
  if (settings.manual) normalizeManualCounts(demoPlayerCount);
  renderRoleManual();
  renderLobbyPlayers(state && state.players ? state.players : [{ name: myName, isHost: true, connected: true }]); updateLobbyMeta(); if (ws && lobbyMode === 'multi') send({ type: 'update_settings', settings });
};
const customCountInput = $('lobby-count-custom');
if (customCountInput) customCountInput.onchange = () => {
  const v = Math.min(40, Math.max(6, Number(customCountInput.value) || 12));
  customCountInput.value = String(v);
  demoPlayerCount = v; expectedPlayers = v;
  if (settings.manual) normalizeManualCounts(v);
  renderRoleManual();
  renderLobbyPlayers(state && state.players ? state.players : [{ name: myName, isHost: true, connected: true }]); updateLobbyMeta(); if (ws && lobbyMode === 'multi') send({ type: 'update_settings', settings });
};
$('btn-start').onclick = () => {
  // Dari lobby setting, masuk Room dulu — jangan langsung mulai game.
  // Di Room semua pemain harus Siap, lalu host membagikan peran.
  if (lobbyMode === 'demo') { showDemoRoom(); return; }
  if (lobbyMode === 'multi-offline') return; // tidak ada server — tombol sudah nonaktif
  send({ type: 'to_room' });
};
$('btn-leave').onclick = () => {
  if (lobbyMode === 'demo' || lobbyMode === 'multi-offline') { lobbyMode = null; demo = null; show('view-home'); return; }
  wsIntentionalClose = true; stopReconnect();
  if (ws) { send({ type: 'leave' }); try { ws.close(); } catch (_) {} ws = null; }
  wsJoinInfo = null; lobbyMode = null; show('view-home'); state = null;
};
$('btn-copy').onclick = () => { if (state) navigator.clipboard?.writeText(state.code); };

// ---- Room (ruang tunggu) ----
// Alur: Homepage -> Lobby setting (atur peran + timer) -> Room (semua
// pemain Siap, baca info peran/event) -> animasi bagi peran -> Ronde 1.
let roomMode = null; // 'demo' | 'multi'
let roomPlayers = []; // {id, name, isHost, bot, ready}
let roomIsHost = false;
let roomMyId = 'me';
let roomGen = 0;
let roomDealt = false;
let roomRevealed = false; // user sudah membalik kartunya sendiri di Room
let roomFlipped = false; // kartu user sedang menampilkan peran (bukan "?")
let roomDemoPlayers = null; // roster demo (nama + peran) yang sudah dibuat di Room
const ROLE_EMOJI = { werewolf: '🐺', villager: '🧑', seer: '🔮', doctor: '🩺', witch: '🧪', hunter: '🏹', cupid: '💘', mayor: '👑', apprentice: '🎓', mason: '🤝', traitor: '😈', alpha: '🌕', lone: '🐺', lycan: '🌑', tanner: '🎭', guardian: '🛡️', sheriff: '🔫', investigator: '🕵️', castor: '👬', pollux: '👬', mirage: '🪞', sorcerer: '🧙', doppel: '🎭', serial: '🔪', blight: '🦠', survivor: '🛡️', lover: '💕', cub: '🐺' };

// Panduan peran/event di Room kini lewat popup yang sama (tombol
// "📖 Lihat Panduan" di Room) — daftar panjang inline sudah dihapus.
function buildRoomExplainer() { /* tidak lagi membangun daftar panjang */ }
// Peran user sendiri untuk dibalik di Room — TIDAK PERNAH peran pemain lain.
// Demo: dari roomDemoPlayers. Multiplayer: dari state.me (server hanya
// mengirim peranmu sendiri; daftar pemain tidak berisi peran siapa pun).
function roomMyRoleInfo() {
  if (roomMode === 'demo' && roomDemoPlayers) {
    const me = roomDemoPlayers.find(p => p.id === 'me');
    if (me && me.role) return { role: me.role, name: ROLES[me.role], desc: demoRoleDesc(me.role) };
    return null;
  }
  if (state && state.me && state.me.role) return { role: state.me.role, name: state.me.roleName, desc: state.me.roleDesc };
  return null;
}
function renderRoomPlayers() {
  const grid = $('room-grid');
  if (!grid) return;
  const info = roomDealt ? roomMyRoleInfo() : null;
  grid.innerHTML = roomPlayers.map((p, i) => {
    const isMe = p.id === roomMyId;
    const cls = ['room-card', p.ready ? 'ready' : '', isMe ? 'me' : '', roomDealt ? 'dealt' : ''].join(' ');
    const initial = p.name ? p.name.charAt(0).toUpperCase() : '?';
    if (!roomDealt) {
      return `<div class="${cls}" data-idx="${i}"><div class="avatar">${initial}</div><div class="rname">${p.name}${p.isHost ? ' 👑' : ''}</div><div class="rstatus">${p.ready ? '✅ Siap' : '⏳ Belum siap'}</div></div>`;
    }
    // Peran sudah dibagikan: tiap kartu menampilkan "?" di depan.
    const front = `<div class="flip-front"><div class="avatar">❓</div><div class="rname">${p.name}${p.isHost ? ' 👑' : ''}</div><div class="rstatus">${isMe ? '👆 Ketuk kartumu' : '🔒 Rahasia'}</div></div>`;
    const back = isMe && info
      ? `<div class="flip-back"><div class="role-emoji">${ROLE_EMOJI[info.role] || '❓'}</div><div class="rname">${info.name}</div><div class="rdesc">${info.desc}</div></div>`
      : `<div class="flip-back"><div class="avatar">❓</div><div class="rname">${p.name}</div><div class="rstatus">🔒 Rahasia</div></div>`;
    const flipCls = (isMe && roomFlipped) ? ' flipped' : '';
    const lockCls = isMe ? ' flippable' : ' locked';
    return `<div class="${cls}${flipCls}${lockCls}" data-idx="${i}"><div class="flip-inner">${front}${back}</div></div>`;
  }).join('');
  // Hanya kartu user sendiri yang bisa dibalik. Kartu pemain lain terkunci
  // dan tidak pernah menampilkan peran mereka ke client ini.
  const mine = grid.querySelector('.room-card.me.flippable');
  if (mine) mine.onclick = () => {
    roomFlipped = !roomFlipped;
    mine.classList.toggle('flipped', roomFlipped);
    if (roomFlipped && !roomRevealed) { roomRevealed = true; updateRoomPlayBtn(); }
  };
}
// Setelah animasi bagi peran: masuk tahap reveal di Room (belum mulai game).
// Tombol Siap / Bagi disembunyikan, user membalik kartunya sendiri dulu.
function enterRoomReveal() {
  roomDealt = true;
  renderRoomPlayers();
  $('btn-deal').classList.add('hidden');
  $('btn-ready').classList.add('hidden');
  const ds = $('deal-status');
  ds.classList.remove('hidden');
  ds.textContent = isNarrator ? '🎙️ Kamu Narator — klik Main untuk memulai Ronde 1.' : '🎴 Peran dibagikan! Klik kartumu sendiri untuk melihat peranmu.';
  updateRoomPlayBtn();
}
function updateRoomPlayBtn() {
  const play = $('btn-play');
  if (!play) return;
  // Narator tidak punya kartu peran untuk dibalik — dia langsung bisa Main.
  if (roomIsHost && (roomRevealed || isNarrator)) { play.classList.remove('hidden'); play.disabled = false; }
  else play.classList.add('hidden');
  if (!roomIsHost) $('room-hint').textContent = 'Klik kartumu untuk melihat peranmu, lalu tunggu host menekan Main.';
}
function roomReadyCount() { return roomPlayers.filter(p => p.ready).length; }
function updateRoomMeta() {
  // Setelah peran dibagikan, tahap reveal yang mengatur UI Room.
  if (roomDealt) return;
  const total = roomPlayers.length, ready = roomReadyCount();
  const rl = $('room-ready-line');
  if (rl) rl.textContent = `Siap ${ready} / ${total} pemain`;
  const dealBtn = $('btn-deal'), hint = $('room-hint');
  if (!dealBtn || !hint) return;
  const check = lobbyRolesCheck(total);
  const allReady = total > 0 && ready === total;
  if (!roomIsHost) {
    dealBtn.disabled = true;
    dealBtn.textContent = '🎴 Menunggu host membagikan peran…';
    hint.textContent = allReady ? 'Semua pemain siap. Menunggu host membagikan peran.' : 'Tunggu semua pemain menekan Siap, lalu host membagikan peran.';
    return;
  }
  dealBtn.textContent = '🎴 Bagi Peran & Mulai';
  if (check.bad) { dealBtn.disabled = true; hint.textContent = check.msg; }
  else if (!allReady) { dealBtn.disabled = true; hint.textContent = `Belum semua siap (${ready}/${total}). Tunggu pemain lain menekan Siap.`; }
  else { dealBtn.disabled = false; hint.textContent = '✅ Semua siap — klik Bagi Peran & Mulai.'; }
}
function showRoom(mode, code, players, isHost, myId) {
  roomMode = mode; roomIsHost = !!isHost; roomMyId = myId || 'me';
  roomGen++; const gen = roomGen; roomDealt = false;
  roomRevealed = false; roomFlipped = false;
  $('btn-deal').classList.remove('hidden');
  $('btn-ready').classList.remove('hidden');
  $('btn-play').classList.add('hidden');
  roomPlayers = players.map(p => ({ ...p, ready: !!p.ready }));
  $('room-code-2').textContent = code || lobbyCode;
  $('room-mode').textContent = mode === 'demo' ? 'Room — Mode Demo (lawan bot)' : 'Room — Multiplayer';
  show('view-room');
  buildRoomExplainer();
  renderRoomPlayers();
  // Demo: kartu Narator di Room (multiplayer diurus updateNarratorCard).
  if (mode === 'demo') {
    const nc = $('narrator-card');
    if (nc) {
      if (settings.narratorMode) { nc.classList.remove('hidden'); nc.innerHTML = `🎙️ <b>Narator: ${myName}</b> — tidak ikut main, dia yang klik Lanjut &amp; pilih event.`; }
      else nc.classList.add('hidden');
    }
  }
  const me = roomPlayers.find(p => p.id === roomMyId);
  const readyBtn = $('btn-ready');
  readyBtn.disabled = false;
  readyBtn.textContent = me && me.ready ? '❌ Batal Siap' : '✅ Siap';
  // Narator tidak ikut main: tidak perlu Siap.
  if (isNarrator) readyBtn.classList.add('hidden');
  $('deal-status').classList.add('hidden');
  updateRoomMeta();
  if (mode === 'demo') {
    // Bot auto-ready satu per satu dengan jeda, supaya terasa hidup.
    roomPlayers.forEach((p, i) => {
      if (!p.bot) return;
      setTimeout(() => {
        if (roomGen !== gen || roomMode !== 'demo') return;
        p.ready = true; renderRoomPlayers(); updateRoomMeta();
      }, 600 + i * 450 + Math.random() * 300);
    });
  }
}
function showDemoRoom() {
  const total = demoPlayerCount || 8;
  // Mode Narator demo: host jadi Narator (slot terpisah) SEBELUM showRoom,
  // supaya tombol Siap disembunyikan dan Main langsung bisa diklik.
  isNarrator = !!settings.narratorMode;
  roomDemoPlayers = buildDemoPlayers(total, isNarrator);
  const players = roomDemoPlayers.map(p => ({ id: p.id, name: p.name, isHost: p.isHost, bot: p.bot, ready: false }));
  showRoom('demo', lobbyCode, players, true, 'me');
}
// Animasi bagi peran: tiap kartu berubah jadi "?" satu per satu, lalu lanjut.
function playDealAnimation(done) {
  const gen = roomGen;
  $('btn-deal').disabled = true; $('btn-ready').disabled = true;
  const ds = $('deal-status');
  ds.classList.remove('hidden'); ds.textContent = '🎴 Membagikan peran…';
  const grid = $('room-grid');
  // Anime.js (lokal): stagger masuk kartu. Kalau library tidak ada,
  // pakai class CSS 'dealing' seperti sebelumnya.
  const useAnime = animateDealStagger();
  roomPlayers.forEach((p, i) => {
    setTimeout(() => {
      if (roomGen !== gen) return;
      const card = grid.querySelector(`[data-idx="${i}"]`);
      if (!card) return;
      const av = card.querySelector('.avatar');
      if (av) av.textContent = '❓';
      if (!useAnime) card.classList.add('dealing');
    }, i * 120);
  });
  setTimeout(() => {
    if (roomGen !== gen) return;
    ds.textContent = 'Peran dibagikan!';
    roomDealt = true;
    done();
  }, 1200 + roomPlayers.length * 120);
}
$('btn-ready').onclick = () => {
  const me = roomPlayers.find(p => p.id === roomMyId);
  if (!me) return;
  me.ready = !me.ready;
  $('btn-ready').textContent = me.ready ? '❌ Batal Siap' : '✅ Siap';
  renderRoomPlayers(); updateRoomMeta();
  if (roomMode === 'multi') send({ type: 'ready', ready: me.ready });
};
$('btn-deal').onclick = () => {
  if (!roomIsHost) return;
  if (roomReadyCount() !== roomPlayers.length || !roomPlayers.length) return;
  // Bagi peran dulu (animasi kartu), lalu masuk tahap reveal di Room:
  // tiap pemain membalik kartunya sendiri, baru host menekan Main.
  playDealAnimation(() => {
    enterRoomReveal();
    if (roomMode === 'demo') return; // peran demo sudah ada di roomDemoPlayers
    send({ type: 'start_game' }); // server membagikan peran (hanya peranmu sendiri yang dikirim balik)
  });
};
$('btn-play').onclick = () => {
  if (!roomIsHost || (!roomRevealed && !isNarrator)) return;
  if (roomMode === 'demo') { startDemoWithPlayers(roomDemoPlayers, true); return; }
  send({ type: 'begin_play' });
};
$('btn-room-leave').onclick = () => {
  roomMode = null; roomDemoPlayers = null;
  if (ws) { send({ type: 'leave' }); wsIntentionalClose = true; stopReconnect(); try { ws.close(); } catch (_) {} ws = null; }
  wsJoinInfo = null;
  lobbyMode = null; demo = null; show('view-home'); state = null;
};
$('btn-copy-2').onclick = () => { navigator.clipboard?.writeText($('room-code-2').textContent || lobbyCode); };

function updateNarratorCard(s) {
  const card = $('narrator-card'); if (!card) return;
  if (s && s.narrator) {
    card.classList.remove('hidden');
    card.innerHTML = `🎙️ <b>Narator: ${s.narrator.name}</b> — tidak ikut main, dia yang klik Lanjut &amp; pilih event.`;
  } else card.classList.add('hidden');
}

function onServer(s) {
  if (s.type === 'error') {
    // Room sudah tidak ada / nama sudah dipakai orang lain: berhenti
    // mencoba reconnect, supaya tidak looping selamanya.
    if (/tidak ditemukan|Room penuh|Nama sudah dipakai/i.test(s.message || '')) { stopReconnect(); wsJoinInfo = null; }
    return err(s.message);
  }
  if (s.type === 'seer_result') {
    // Multiplayer: server mengirim kubu (faction), bukan peran persis.
    // Bulan Darah (patch #3): faction 'unclear' = ❓ Tidak jelas.
    const list = Array.isArray(s.result) ? s.result : [s.result || {}];
    for (const r of list) {
      if (!r || !r.id) continue;
      seerChecks[r.id] = { name: r.name, faction: r.faction || (r.isWolf ? 'bad' : 'good'), isWolf: !!r.isWolf, isMayor: !!r.isMayor, roleName: r.faction === 'unclear' ? '❓ Tidak jelas' : r.isWolf ? 'Serigala' : 'Bukan Serigala' };
    }
    renderSeerBox(); if (state) renderGame(state);
    return;
  }
  if (s.type !== 'state') return;
  state = s; err('');
  // State baru masuk saat sedang reconnect: kita sudah kembali ke game.
  if (wsReconnecting) { wsReconnecting = false; showReconnectBanner('✅ Kembali ke game'); updateWsHint(); }
  isNarrator = !!(s.me && s.me.isNarrator);
  if (s.settings) {
    if (typeof s.settings.narratorMode === 'boolean') settings.narratorMode = s.settings.narratorMode;
    if (s.settings.eventMode) settings.eventMode = s.settings.eventMode;
    if (s.settings.discussionMode) settings.discussionMode = s.settings.discussionMode;
    if (s.settings.badWinMode) settings.badWinMode = s.settings.badWinMode;
    if (s.settings.timers) settings.timers = { ...settings.timers, ...s.settings.timers };
  }
  if (s.phase === 'lobby') {
    lobbyMode = 'multi'; roomMode = null;
    show('view-lobby'); $('room-code').textContent = s.code; lobbyCode = s.code;
    $('lobby-mode').textContent = 'Lobby — Multiplayer' + (s.narrator ? ` • 🎙️ Narator: ${s.narrator.name}` : '');
    $('lobby-warning').classList.add('hidden');
    $('btn-start').textContent = '▶️ Mulai Game';
    renderLobbyPlayers(s.players);
    const isHost = s.me && s.me.isHost;
    $('host-controls').classList.toggle('hidden', !isHost);
    $('lobby-note').textContent = isHost ? (isNarrator ? 'Kamu Narator. Atur peran, timer & event, lalu mulai.' : 'Kamu Room Master. Atur peran & timer, lalu mulai.') : 'Menunggu host memulai…';
    if (isHost) { renderTimers(); renderRoleManual(); updateNarratorSettingsUI(); }
    updateLobbyNarratorCard(s);
    updateLobbyMeta();
    return;
  }
  if (s.phase === 'room') {
    // Ruang tunggu multiplayer: semua pemain pindah ke Room, klik Siap.
    lobbyMode = 'multi';
    const isHost = !!(s.me && s.me.isHost);
    const players = s.players.map(p => ({ id: p.id, name: p.name, isHost: p.isHost, bot: false, ready: !!p.ready }));
    if ($('view-room').classList.contains('hidden') || roomMode !== 'multi') {
      showRoom('multi', s.code, players, isHost, s.me ? s.me.id : 'me');
    } else {
      // Sudah di Room: update grid saja, jangan reset animasi bagi peran
      // yang mungkin sedang berjalan (gen guard di playDealAnimation).
      roomPlayers = players;
      roomIsHost = isHost;
      renderRoomPlayers();
      const me = roomPlayers.find(p => p.id === roomMyId);
      $('btn-ready').textContent = me && me.ready ? '❌ Batal Siap' : '✅ Siap';
      updateRoomMeta();
    }
    updateNarratorCard(s);
    return;
  }
  // Peran sudah dibagikan server (fase 'reveal'): tetap di Room, tiap
  // pemain membalik kartunya sendiri. Server hanya mengirim peranmu
  // sendiri (s.me.role); peran pemain lain tidak ada di state ini.
  if (s.phase === 'reveal') {
    lobbyMode = 'multi';
    const isHost = !!(s.me && s.me.isHost);
    const players = s.players.map(p => ({ id: p.id, name: p.name, isHost: p.isHost, bot: false, ready: !!p.ready }));
    if ($('view-room').classList.contains('hidden') || roomMode !== 'multi') {
      showRoom('multi', s.code, players, isHost, s.me ? s.me.id : 'me');
    } else {
      roomPlayers = players;
      roomIsHost = isHost;
    }
    roomDealt = true;
    renderRoomPlayers();
    const ds = $('deal-status');
    ds.classList.remove('hidden');
    ds.textContent = '🎴 Peran dibagikan! Klik kartumu sendiri untuk melihat peranmu.';
    $('btn-deal').classList.add('hidden');
    $('btn-ready').classList.add('hidden');
    updateRoomPlayBtn();
    updateNarratorCard(s);
    return;
  }
  // Game dimulai dari Room: mainkan dulu animasi bagi peran, baru tampilkan game.
  if (roomMode === 'multi' && !$('view-room').classList.contains('hidden') && !roomDealt) {
    roomDealt = true;
    playDealAnimation(() => { show('view-game'); renderGame(s); });
    return;
  }
  show('view-game'); renderGame(s);
}

// ---- Kartu giliran malam: tiap peran tampil satu per satu dengan
// judul + kalimat suasana + progress bar (bukan layar tunggu statis).
// Giliran user selalu menunggu pilihan user; giliran bot maju sendiri.
const NIGHT_TURN_INFO = {
  doppel: { emoji: '🎭', title: 'Peniru sedang memilih…', desc: 'Malam pertama — seseorang diam-diam memilih siapa yang akan ditirunya.' },
  cupid: { emoji: '💘', title: 'Cupid sedang menjodohkan…', desc: 'Dua hati dipertemukan dalam gelap. Siapa yang akan saling menjaga?' },
  lover: { emoji: '💕', title: 'Kekasih sedang memilih pasangan…', desc: 'Malam pertama — seseorang memilih pasangan hidupnya.' },
  werewolf: { emoji: '🐺', title: 'Serigala sedang memilih korban…', desc: 'Desa tertidur… tapi ada yang mengintai dalam gelap.' },
  alpha: { emoji: '🌕', title: 'Alpha sedang mengintai…', desc: 'Pemimpin kawanan sedang mempertimbangkan mangsanya.' },
  // Fatamorgana itu RAHASIA: kartu giliran ini TIDAK BOLEH menyebut
  // Fatamorgana atau cermin — pemain lain hanya merasakan malam yang
  // aneh, tanpa tahu apakah skillnya dipakai atau tidak. Hanya pemain
  // Fatamorgana yang melihat picker "Aktifkan pembalikan malam ini?",
  // dan hanya History Narator yang mencatat apakah dia mengaktifkan.
  mirage: { emoji: '🌫️', title: 'Malam terasa aneh…', desc: 'Sesuatu bergerak dalam gelap…' },
  sorcerer: { emoji: '🧙', title: 'Penyihir Jahat sedang mencari…', desc: 'Peramal kubu jahat mencari siapa Peramal yang sebenarnya.' },
  witch: { emoji: '🧪', title: 'Penyihir sedang meracik ramuan…', desc: 'Ramuan bangkit dan racun disiapkan dalam diam.' },
  seer: { emoji: '🔮', title: 'Peramal sedang menerawang…', desc: 'Seseorang membisikkan sebuah nama dalam gelap — kubunya Pihak Baik, Pihak Jahat, atau Netral?' },
  investigator: { emoji: '🕵️', title: 'Penyelidik sedang mengunjungi rumah…', desc: 'Seseorang mengendap ke sebuah rumah, mencari petunjuk.' },
  serial: { emoji: '🔪', title: 'Seseorang bergerak dalam gelap…', desc: 'Pembunuh Berantai memilih mangsanya malam ini.' },
  doctor: { emoji: '🩺', title: 'Dokter sedang berjaga…', desc: 'Dokter menerima bisikan daftar korban — satu nama bisa diselamatkan.' },
  guardian: { emoji: '🛡️', title: 'Penjaga sedang berjaga…', desc: 'Seseorang melindungi sebuah rumah dari serangan malam ini.' },
  blight: { emoji: '🦠', title: 'Wabah sedang menyebar…', desc: 'Wabah merayap dalam diam — satu lagi terinfeksi.' },
  hunter: { emoji: '🏹', title: 'Pemburu sedang membidik…', desc: 'Satu tembakan terakhir sebelum fajar.' },
};
let lastTurnStep = null, turnTotalMs = 0;
function renderNightTurn(s, myTurn) {
  const card = $('night-turn');
  if (!card) return;
  const step = s.phase === 'night' ? (s.nightStep || null) : null;
  if (!step || !NIGHT_TURN_INFO[step]) { card.classList.add('hidden'); lastTurnStep = null; return; }
  const info = NIGHT_TURN_INFO[step];
  card.classList.remove('hidden');
  $('turn-emoji').textContent = info.emoji;
  $('turn-title').textContent = info.title;
  $('turn-desc').textContent = info.desc;
  const bar = $('turn-bar');
  const status = $('turn-status');
  const ttimer = $('turn-timer');
  const skipBtn = $('btn-turn-skip');
  if (skipBtn) skipBtn.classList.add('hidden');
  if (myTurn) {
    // Giliran user: bar berdenyut, TIDAK ada hitung mundur otomatis.
    // Tampilkan timer setting-nya supaya jujur, tapi game tetap menunggu.
    // Fatamorgana tidak memilih pemain — statusnya beda (Aktifkan/Lewati).
    const cfg = demo ? demoTimerSecsForStep(step) : null;
    bar.style.transition = 'none'; bar.style.width = '100%'; bar.classList.add('pulse');
    status.textContent = step === 'mirage'
      ? '✋ Giliranmu — pilih Aktifkan atau Lewati di bawah. Tidak ada batas waktu otomatis.'
      : '✋ Giliranmu — klik pemain untuk memilih, lalu ✅ Konfirmasi. Tidak ada batas waktu otomatis.';
    if (ttimer) ttimer.textContent = cfg ? `⏱ Timer setting: ${cfg} dtk — giliranmu, tidak ada batas waktu otomatis.` : '';
  } else {
    bar.classList.remove('pulse');
    // JANGAN PERNAH menampilkan nama pemain yang sedang beraksi: nama
    // itu langsung membocorkan siapa pemegang peran rahasia itu
    // (Werewolf, Witch, Peramal, Dokter, Cupid, Alpha). Tampilan selalu
    // anonim — judul kartu di atas sudah menyebut perannya, tanpa nama.
    // Yang beraksi hanya tahu gilirannya sendiri lewat "Giliranmu".
    status.textContent = '⏳ Seseorang sedang beraksi dalam gelap…';
    if (demo) {
      // Demo: giliran bot memakai durasi jujur (min(setting, 6 dtk),
      // minimal 3 dtk) — bukan 0,9 detik. Bar menyusut selama durasi itu,
      // dan ada tombol Lanjut / Skip kalau user tidak mau menunggu.
      const durMs = (demo.turnDurSec || 3) * 1000;
      bar.style.transition = 'none'; bar.style.width = '100%';
      void bar.offsetWidth; // reflow supaya transisi jalan
      bar.style.transition = `width ${durMs / 1000}s linear`; bar.style.width = '0%';
      if (ttimer && demo.turnCfgSec) ttimer.textContent = `⏱ Timer setting: ${demo.turnCfgSec} dtk • Bot beraksi setelah ±${demo.turnDurSec} dtk di demo — klik Lewati ⏭ kalau sudah siap.`;
      if (skipBtn) { skipBtn.classList.remove('hidden'); skipBtn.onclick = () => demoSkipBotTurn(); }
    } else if (s.timerEndsAt) {
      // Multiplayer: bar mengikuti timer server untuk giliran ini.
      if (step !== lastTurnStep) { lastTurnStep = step; turnTotalMs = Math.max(1000, s.timerEndsAt - Date.now()); }
      bar.style.transition = 'none';
      bar.style.width = Math.max(0, Math.min(100, (s.timerEndsAt - Date.now()) / turnTotalMs * 100)) + '%';
    }
  }
}

// Baris info ATAS yang konsisten di semua fase: kiri Pesan terakhir,
// kanan Event — selalu bersebelahan di #info-pair, tidak pernah menumpuk
// atas-bawah. Kartu Event SELALU tampil (bukan cuma di fase event):
// kalau ada event malam ini, isinya event itu; kalau tidak ada, isinya
// "Tidak ada event malam ini." — supaya pasangan tetap seimbang.
// Tombol Lanjut di kartu Event hanya tampil di fase event demo, di
// sanalah user harus klik untuk mulai malam.
function renderInfoPair(s) {
  const pair = $('info-pair'); if (!pair) return;
  const evBox = $('event-box'); if (!evBox) return;
  const ev = s.event || s.eventName || (demo && demo.event) || null;
  if (ev && EVENTS[ev]) {
    $('event-title').textContent = '🎲 Event Malam Ini: ' + EVENTS[ev].split(' — ')[0];
    $('event-text').textContent = EVENTS[ev];
  } else if (ev) {
    $('event-title').textContent = '🎲 Event Malam Ini';
    $('event-text').textContent = String(ev);
  } else {
    $('event-title').textContent = '🎲 Event Malam Ini';
    $('event-text').textContent = 'Tidak ada event malam ini.';
  }
  evBox.classList.remove('hidden');
  const evBtn = $('btn-event-next');
  if (evBtn) evBtn.classList.toggle('hidden', !(demo && demo.phase === 'event'));
}
// Kartu pesan fase saat ini (multiplayer): satu kartu di bawah info-pair
// yang menjelaskan apa yang sedang dimulai — isinya berubah tiap fase.
// Di demo, kartu ini adalah kartu tunggu (demoShowWait) dengan tombol
// Lanjut; di multiplayer hanya status, tanpa tombol.
function renderPhaseMsgMulti(s, me, myTurn) {
  const pm = $('phase-msg'); if (!pm) return;
  const pmt = $('demo-wait-title'), pmd = $('demo-wait-desc'), pmb = $('btn-demo-wait-next');
  const setPM = (title, desc) => {
    if (!title) { pm.classList.add('hidden'); return; }
    pm.classList.remove('hidden');
    if (pmt) pmt.textContent = title;
    if (pmd) pmd.textContent = desc;
    if (pmb) pmb.classList.add('hidden');
  };
  if (s.phase === 'ended') setPM(null);
  else if (s.phase === 'night') {
    if (me && !me.alive) setPM('Kamu sudah mati — mode penonton', 'Kamu sekarang penonton. Pemain lain sedang beraksi malam ini.');
    else if (myTurn) setPM('🌙 Malam — giliranmu', 'Pilih aksimu di kartu giliran di bawah.');
    else setPM('🌙 Malam — tunggu giliranmu', 'Peran lain sedang beraksi dalam gelap…');
  }
  else if (s.phase === 'morning') setPM(`🌅 Pagi Hari — Ronde ${s.round}`, 'Lihat hasil semalam di Pesan terakhir.');
  else if (s.phase === 'discussion') setPM(`💬 Diskusi — Ronde ${s.round}`, s.discussion && s.discussion.stage === 'statements' ? `Pernyataan bergiliran — sekarang giliran ${s.discussion.currentName || '...'}. Yang lain mute dulu di voice.` : s.discussion && s.discussion.stage === 'debate' ? 'Debat terbuka — angkat tangan untuk minta giliran.' : 'Diskusi bebas — bicaralah sebelum voting.');
  else if (s.phase === 'voting') setPM(`🗳️ Voting — Ronde ${s.round}`, s.skipCooldown ? 'Skip lagi cooldown — wajib memilih pemain.' : 'Pilih 1 pemain atau Skip, lalu kunci votemu.');
  else if (s.phase === 'runoff') setPM('🗳️ Voting Ulang — seri!', `Pilih di antara kandidat yang seri: ${s.runoff ? s.runoff.candidates.map(c => c.name).join(', ') : ''}. Kandidat seri tidak ikut memilih, Skip tidak tersedia.`);
  else if (s.phase === 'defense') setPM('🛡️ Pembelaan', `${s.pendingOut ? s.pendingOut.name : 'Kandidat'} membela diri. Dengarkan dulu.`);
  else if (s.phase === 'execution') setPM('⚖️ Keputusan Eksekusi', s.saveCooldown ? 'Selamatkan lagi cooldown — hanya bisa Gantung.' : 'Gantung atau Selamatkan?');
  else if (s.phase === 'tally') setPM('📊 Hasil voting', 'Suara sedang dihitung.');
  else if (s.phase === 'veto') setPM('👑 Veto Wali Kota', (me && me.role === 'mayor' && me.alive) ? 'Kamu Wali Kota — putuskan di kotak veto di bawah.' : 'Menunggu Wali Kota memutuskan veto…');
  else if (s.phase === 'event') setPM('🎲 Event malam ini', 'Baca kartu Event di atas. Narator memilih event.');
  else setPM(null);
}

// ---- Panel Narator (hanya tampil kalau koneksi ini Narator) ----
function renderWolfTally(s) {
  const el = $('wolf-tally'); if (!el) return;
  const t = s.wolfTally;
  const show = !!t && (userIsWolf() || (s.me && s.me.isNarrator));
  if (!show) { el.classList.add('hidden'); return; }
  const parts = Object.entries(t.counts || {}).map(([id, n]) => {
    const p = (s.players || []).find(x => x.id === id);
    return `${p ? p.name : id}: ${n}`;
  });
  el.classList.remove('hidden');
  el.innerHTML = `🐺 <b>${t.runoff ? 'Voting ulang pack (seri):' : 'Voting pack:'}</b> ${parts.length ? parts.join(' • ') : 'belum ada vote'} — sudah vote ${t.votedCount}/${t.total} serigala`;
}
// ---- History Narator (demo + multiplayer) ----
// Entri: {round, kind, title, detail, story}. Hanya Narator yang
// melihatnya — pemain biasa tidak pernah menerima field history dari
// server (stateFor) dan demo tidak menampilkannya kalau bukan Narator.
function demoAddHistory(kind, title, detail, story) {
  if (!demo) return;
  if (!demo.history) demo.history = [];
  demo.history.push({ round: demo.round, kind, title, detail, story: story || '' });
  if (demo.history.length > 120) demo.history = demo.history.slice(-120);
}
// Kalimat cerita satu ronde: gabungan kalimat siap-baca tiap entri.
function narrStoryForRound(entries) {
  return entries.map(e => e.story).filter(Boolean).join(' ');
}
function narrCopyFallback(text, done) {
  try {
    const ta = document.createElement('textarea');
    ta.value = text; document.body.appendChild(ta); ta.select();
    document.execCommand('copy'); ta.remove(); done();
  } catch (_) { /* clipboard tidak tersedia */ }
}
// Render tab History: timeline per ronde, terbaru di atas, ronde terbaru
// terbuka. Tiap ronde ada kotak cerita + tombol Salin / Umumkan ke desa.
function renderNarratorHistory(s) {
  const el = $('narr-history'); if (!el) return;
  const hist = demo ? (demo.history || []) : (s.history || []);
  if (!hist.length) { el.innerHTML = '<p class="narr-hist-empty">Belum ada history — aksi malam dan voting akan tercatat di sini tiap ronde.</p>'; return; }
  const rounds = [...new Set(hist.map(h => h.round))].sort((a, b) => b - a);
  el.innerHTML = rounds.map((r, ri) => {
    const entries = hist.filter(h => h.round === r);
    const story = narrStoryForRound(entries);
    const lines = entries.map(e => `<div class="hist-line"><b>${e.title}</b> — ${e.detail}</div>`).join('');
    return `<details class="hist-round" ${ri === 0 ? 'open' : ''}><summary>Ronde ${r} — ${entries.length} catatan</summary>${lines}` +
      (story ? `<div class="story-box"><div class="story-text">💡 ${story}</div><div class="row"><button type="button" data-narr-act="copy" data-round="${r}">📋 Salin naskah</button><button type="button" data-narr-act="announce" data-round="${r}">📢 Umumkan ke desa</button></div></div>` : '') +
      `</details>`;
  }).join('');
  el.querySelectorAll('button[data-narr-act]').forEach(b => b.onclick = () => {
    const story = narrStoryForRound(hist.filter(h => h.round === Number(b.dataset.round)));
    if (!story) return;
    if (b.dataset.narrAct === 'copy') {
      const done = () => { b.textContent = '✅ Disalin'; setTimeout(() => { b.textContent = '📋 Salin naskah'; }, 1500); };
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(story).then(done, () => narrCopyFallback(story, done));
      else narrCopyFallback(story, done);
    } else {
      // Umumkan ke desa sebagai pengumuman Narator (badge emas).
      // Demo: langsung ke chat desa. Multiplayer: handler chat server
      // untuk koneksi Narator menandai pesan sebagai pengumuman.
      if (demo) { demo.chat.push({ name: myName, text: story, narrator: true }); renderChatLog(); updateChatBadge(); }
      else send({ type: 'chat', text: story });
      b.textContent = '✅ Diumumkan'; setTimeout(() => { b.textContent = '📢 Umumkan ke desa'; }, 1500);
    }
  });
}
// Patch #3: Lanjut saat voting/voting ulang belum semua vote harus
// konfirmasi dulu — suara yang belum masuk akan hangus.
function confirmAdvanceIfVoting(s) {
  if (!s || (s.phase !== 'voting' && s.phase !== 'runoff')) return true;
  const vp = s.voteProgress;
  if (!vp || vp.voted >= vp.total) return true;
  return window.confirm(`Baru ${vp.voted}/${vp.total} yang vote. Lanjutkan dan hanguskan suara sisanya?`);
}
function renderNarratorPanel(s) {
  const panel = $('narrator-panel'); if (!panel) return;
  const show = !!(s.me && s.me.isNarrator);
  panel.classList.toggle('hidden', !show);
  if (!show) return;
  const script = $('narr-script');
  if (script) script.textContent = '📜 ' + (s.narrScript || 'Narator memandu game.');
  // Pilihan event manual — hanya di fase 'event'. Di demo hanya kalau
  // Narator memang sedang menunggu pilihan (mode manual, ronde > 1);
  // kalau event sudah diundi otomatis, grid tidak tampil.
  const ep = $('narr-event-pick');
  if (ep) {
    const showPick = s.phase === 'event' && (!demo || demo.eventAwaitingPick);
    ep.classList.toggle('hidden', !showPick);
    if (showPick) {
      const grid = $('narr-event-grid');
      grid.innerHTML = Object.keys(EVENTS).map(k => `<button data-ev="${k}" type="button">${EVENTS[k]}</button>`).join('') + `<button data-ev="none" type="button">🌙 Tanpa Event</button>`;
      grid.querySelectorAll('button').forEach(b => b.onclick = () => {
        if (demo && demo.narrator) demoNarratorPickEvent(b.dataset.ev);
        else send({ type: 'narrator_pick_event', event: b.dataset.ev });
      });
    }
  }
  // Tombol panel: di demo panggil fungsi lokal, di multiplayer kirim
  // ke server. Di-rebind di sini setiap render supaya tidak tertinggal
  // handler demo setelah pindah ke multiplayer (atau sebaliknya).
  // SATU-SATUNYA tombol maju di Panel Narator adalah Lanjut di bawah.
  // Tombol "Lewati Timer" dihapus (2026-12-05): di server ia memanggil
  // callback timer yang sama persis dengan Lanjut, jadi keduanya melakukan
  // hal yang sama — tombol dobel itu yang membingungkan. Timer kini hanya
  // pengaman: kalau Narator tidak klik Lanjut, fase lanjut sendiri saat
  // timer habis.
  if (btnNarrNext) btnNarrNext.onclick = () => { if (!confirmAdvanceIfVoting(s)) return; if (demo && demo.narrator) demoNarratorNext(); else send({ type: 'narrator_next' }); };
  // 3 tab: Naskah / History / Peran — hanya SATU isi yang kebuka supaya
  // panel tetap pendek dan tidak menuhin layar. Lanjut tetap di bawah,
  // tidak ikut ganti pas pindah tab.
  const tabs = [['script', 'narr-tab-script', 'narr-body-script'], ['history', 'narr-tab-history', 'narr-body-history'], ['roles', 'narr-tab-roles', 'narr-body-roles']];
  for (const [key, tabId, bodyId] of tabs) {
    const tb = $(tabId), bd = $(bodyId);
    if (tb) { tb.classList.toggle('active', narrTab === key); tb.onclick = () => { narrTab = key; renderNarratorPanel(s); }; }
    if (bd) bd.classList.toggle('hidden', narrTab !== key);
  }
  // Tab Peran: dashboard semua peran + tally voting siang.
  const rolesEl = $('narr-roles');
  if (rolesEl) {
    rolesEl.innerHTML = (s.allRoles || []).map(p => `<div class="narr-role-line"><span>${p.alive ? '🟢' : '🔴'} ${p.name}</span><span>${p.roleName || '?'}</span></div>`).join('') || '<p class="hint">Belum ada peran.</p>';
  }
  const tallyEl = $('narr-tally');
  if (tallyEl) {
    tallyEl.innerHTML = s.voteTotals ? ('<p>🗳️ Voting: ' + Object.entries(s.voteTotals).map(([id, n]) => `${((s.players || []).find(p => p.id === id) || {}).name || id}: ${n}`).join(', ') + '</p>') : '';
  }
  // Tab History: timeline aksi tiap ronde (hanya Narator yang melihat).
  renderNarratorHistory(s);
}
const btnNarrNext = $('btn-narr-next');
if (btnNarrNext) btnNarrNext.onclick = () => { if (!confirmAdvanceIfVoting(state)) return; send({ type: 'narrator_next' }); };

// ---- Render game ----
let timerInt = null;
let myCardFlipped = false; // kotak pemain sendiri sedang menampilkan peran (bukan nama)
function renderGame(s) {
  // Pill Ronde sudah ada di slim-header atas (setTopPhase) — pill kedua di
  // dalam kartu game dihapus supaya tidak double.
  setPhaseBg(s.phase);
  // Baris info ATAS yang konsisten di semua fase: kiri Pesan terakhir,
  // kanan Event — selalu bersebelahan (info-pair). Banner oranye Event
  // terpisah di atas sudah dihapus (duplikat), jadi tidak ada lagi
  // tampilan yang balik menumpuk atas-bawah di fase malam.
  renderInfoPair(s);
  // Panel Narator + tally vote pack Werewolf (hanya serigala & Narator).
  renderNarratorPanel(s);
  renderWolfTally(s);
  // Timer hitung mundur (dari server) + progress bar kartu giliran malam.
  clearInterval(timerInt);
  const tick = () => {
    const left = s.timerEndsAt ? Math.max(0, Math.ceil((s.timerEndsAt - Date.now()) / 1000)) : 0;
    $('timer').textContent = s.timerEndsAt ? `${s.timerLabel || ''} ${left} dtk` : '';
    const bar = $('turn-bar');
    if (bar && !$('night-turn').classList.contains('hidden') && s.phase === 'night' && s.nightStep && turnTotalMs > 0) {
      bar.style.width = Math.max(0, Math.min(100, (s.timerEndsAt - Date.now()) / turnTotalMs * 100)) + '%';
    }
  };
  tick(); timerInt = setInterval(tick, 500);
  // Peranmu TIDAK lagi tampil sebagai kartu besar — perannya menempel di
  // kotak pemainmu sendiri di grid bawah (ketuk untuk membalik kartu).
  const me = s.me;
  let myRoleHTML = '';
  if (me && me.role) {
    myRoleHTML = `<div class="role-emoji">${ROLE_EMOJI[me.role] || '❓'}</div><b>${me.roleName}</b><p>${me.roleDesc || ''}</p>` +
      (me.wolves && me.wolves.length ? `<p>🐺 Pack: ${me.wolves.map(w => w.name).join(', ')}</p>` : '') +
      (me.masons && me.masons.length ? `<p>🤝 Saudara Rahasia lain: ${me.masons.join(', ')}</p>` : '') +
      (me.lovers && me.lovers.length ? `<p>❤️ Kekasihmu ada di game ini.</p>` : '') +
      (me.witchPotions ? `<p>🧪 Ramuan: bangkit ${me.witchPotions.revive}×, racun ${me.witchPotions.poison}×${me.witchPotions.sacrifice ? ', tukar nyawa ' + me.witchPotions.sacrifice + '×' : ''}</p>` : '') +
      (me.guardianMayor ? `<p>🛡️ Malam 1: Mayor adalah ${me.guardianMayor}.</p>` : '') +
      (me.sibling ? `<p>👬 Saudaramu: ${me.sibling}.</p>` : '') +
      (me.bullets != null ? `<p>🔫 Peluru: ${me.bullets}×</p>` : '') +
      (me.shields != null ? `<p>🛡️ Perisai: ${me.shields}×</p>` : '');
  }
  // Aksi malam: hanya kalau giliran peranmu.
  const nb = $('night-box'); const myTurn = s.phase === 'night' && me && me.alive && (
    (s.nightStep === 'werewolf' && ['werewolf', 'alpha', 'lone', 'cub'].includes(me.role)) ||
    (s.nightStep === 'seer' && me.role === 'seer') ||
    (s.nightStep === 'doctor' && me.role === 'doctor') ||
    (s.nightStep === 'witch' && me.role === 'witch') ||
    (s.nightStep === 'cupid' && me.role === 'cupid') ||
    (s.nightStep === 'lover' && me.role === 'lover') ||
    (s.nightStep === 'doppel' && me.role === 'doppel') ||
    (s.nightStep === 'alpha' && me.role === 'alpha') ||
    (s.nightStep === 'mirage' && me.role === 'mirage') ||
    (s.nightStep === 'sorcerer' && me.role === 'sorcerer') ||
    (s.nightStep === 'investigator' && me.role === 'investigator') ||
    (s.nightStep === 'serial' && me.role === 'serial') ||
    (s.nightStep === 'guardian' && me.role === 'guardian') ||
    (s.nightStep === 'blight' && me.role === 'blight'));
  nb.classList.toggle('hidden', !myTurn);
  // Kartu giliran malam tampil untuk setiap giliran — giliran user
  // (dengan picker di bawah) maupun giliran bot/pemain lain.
  renderNightTurn(s, myTurn);
  setTopPhase(`Ronde ${s.round} • ${{ lobby: 'Lobby', night: '🌙 Malam', morning: '🌅 Pagi', discussion: '💬 Diskusi', voting: '🗳️ Voting', runoff: '🗳️ Voting Ulang', defense: '🛡️ Pembelaan', execution: '⚖️ Eksekusi', veto: '👑 Veto', tally: 'Hasil voting', ended: 'Selesai' }[s.phase] || s.phase}`);
  if (myTurn) {
    // Penyihir multiplayer: dua kotak terpisah (Heal / Racun) — lihat renderWitchMulti.
    if (s.nightStep === 'witch' && !demo) { renderWitchMulti(s, me); }
    else if (s.nightStep === 'witch' && demo) { hideNightPickerExtras(); demoRenderWitchUI(); }
    // Fatamorgana: BUKAN picker target — hanya tombol Aktifkan / Lewati.
    // Kalau diaktifkan, SEMUA terawangan Peramal malam ini terbalik.
    else if (s.nightStep === 'mirage' && !demo) { renderMirageMulti(s, me); }
    else if (s.nightStep === 'mirage' && demo) { hideNightPickerExtras(); demoRenderMirageUI(); }
    else {
    const labels = { werewolf: ['Pilih korban — voting pack', 'Pilih 1 pemain untuk diserang malam ini. Suara terbanyak di pack yang menang.'], seer: ['Cek pemain', 'Pilih pemain yang mau dicek — hasilnya kubu: Pihak Baik / Pihak Jahat / Netral (Mayor teridentifikasi langsung).'], doctor: ['Selamatkan 1 korban', 'Moderator membisikkan daftar korban malam ini — pilih 1 nama dari daftar untuk diselamatkan. (Hanya 1x per 2 malam)'], witch: ['Pakai ramuan?', 'Bangkitkan ATAU racun 1 pemain — pilih salah satu. Bangkit max 3 ronde lalu, tidak bisa bangkitkan Peramal.'], cupid: ['Jodohkan 2 pemain', 'Pilih 2 pemain jadi sepasang kekasih. Ikatan aktif mulai Malam 2.'], alpha: ['Ubah 1 warga?', 'Sekali saja, mulai Malam 2: pilih warga untuk diubah jadi Serigala, atau lewati.'], doppel: ['Pilih yang ditiru', 'Malam 1: pilih 1 pemain untuk ditiru. Kalau dia mati, kamu berubah jadi perannya setelah hidup 1 malam lagi.'], lover: ['Pilih pasanganmu', 'Malam 1: pilih 1 pemain jadi pasangan. Kalau pasangan mati, kamu ikut mati.'], sorcerer: ['Cari Peramal', 'Pilih 1 pemain — hasilnya hanya "Peramal" atau "Bukan Peramal".'], investigator: ['Kunjungi 1 rumah', 'Pilih rumah pemain untuk dikunjungi — kamu dapat petunjuk barang samar (rumah Serigala/Alpha/Pembunuh Berantai: tidak ada barang).'], serial: ['Pilih mangsa', 'Pilih 1 pemain untuk dibunuh malam ini (cooldown 1 malam). Kebal serangan Serigala, tapi bisa diracun Penyihir.'], guardian: ['Lindungi 1 pemain', 'Pilih 1 pemain yang dilindungi dari serangan malam ini. Tidak boleh yang sama 2 malam berturut-turut.'], blight: ['Tulari 1 pemain', 'Pilih 1 pemain untuk diinfeksi wabah malam ini (tiap 2 malam).'] };
    const wolfRunoff = s.nightStep === 'werewolf' && s.wolfTally && s.wolfTally.runoff ? s.wolfTally.runoffCandidates : null;
    if (wolfRunoff) {
      $('night-title').textContent = '🐺 Voting ulang pack — seri!';
      $('night-desc').textContent = 'Vote pack seri. Pilih 1 di antara target yang seri saja, lalu ✅ Konfirmasi.';
    } else if (s.nightStep === 'doctor' && me.doctorVictims && !me.doctorVictims.length) {
      $('night-title').textContent = labels[s.nightStep][0];
      $('night-desc').textContent = 'Tidak ada korban yang perlu diselamatkan malam ini (sudah aman / dilindungi). Klik Lewati — cooldown Dokter tidak terpakai.';
    } else {
      $('night-title').textContent = labels[s.nightStep][0]; $('night-desc').textContent = labels[s.nightStep][1] + ' Klik pemain untuk memilih, lalu ✅ Konfirmasi.';
    }
    // Werewolf tidak melihat sesama tim di picker (server juga menolaknya).
    // Voting ulang pack: hanya target yang seri. Dokter hanya melihat
    // daftar korban malam ini (dari server/demo, sudah tanpa yang
    // dilindungi Penjaga).
    const alive = wolfRunoff
      ? wolfRunoff.map(v => ({ id: v.id, name: v.name, alive: true }))
      : s.nightStep === 'doctor' && me.doctorVictims
      ? me.doctorVictims.map(v => ({ id: v.id, name: v.name, alive: true }))
      : s.players.filter(p => p.alive && p.id !== me.id && !(s.nightStep === 'werewolf' && me.wolves && me.wolves.some(w => w.id === p.id)));
    // Dua langkah: klik pemain = tandai pilihan, klik Konfirmasi = kirim.
    const max = wolfRunoff ? 1
      : s.nightStep === 'cupid' ? 2
      : s.nightStep === 'werewolf' && (s.event === 'bulan_purnama' || s.enraged) ? 2
      : s.nightStep === 'seer' && s.event === 'bintang' ? 2
      : s.nightStep === 'sorcerer' && s.event === 'bintang' ? 2
      : s.nightStep === 'serial' && demo && demoFinalRampage() ? 2
      : s.nightStep === 'doctor' ? (demo ? (demo.doctorSaveMax || 1) : (me.doctorSaveMax || 1)) : 1;
    setupNightPicker(s.nightStep, alive, { max, kind: wolfRunoff ? 'wolf-runoff' : 'pick', skipLabel: '⏭ Lewati — tidak pilih siapa-siapa', onConfirm: (ids, skipped) => {
      if (demo) { demoApplyNightPick(s.nightStep, ids, skipped); return; }
      send({ type: 'night_action', targetId: ids[0] || undefined, targetIds: ids, skip: skipped });
      nb.classList.add('hidden');
    }});
    }
  }
// Witch multiplayer: TIGA kotak terpisah dengan pemisah — Bangkitkan
// (Revive) untuk pemain mati, Racun untuk 1 pemain hidup, Tukar Nyawa
// (ramuan ke-3 dari Pasar Gelap). Masing-masing sekali pakai per game;
// bangkitkan + racun boleh dipakai di malam yang sama.
function renderWitchMulti(s, me) {
  const nb = $('night-box');
  $('night-title').textContent = 'Penyihir — pakai ramuan?';
  $('night-desc').textContent = 'Pilih SATU per malam: Bangkitkan ATAU Racun. Bangkit hanya untuk yang mati max 3 ronde lalu, tidak bisa bangkitkan Peramal. Tukar Nyawa dihitung sebagai Bangkit.';
  const pots = me.witchPotions || { revive: 0, poison: 0, sacrifice: 0 };
  const box = $('night-targets');
  box.classList.add('witch-mode');
  let witchPending = { reviveId: null, poisonId: null, sacrificeId: null };
  const alive = s.players.filter(p => p.alive && p.id !== me.id);
  const dead = s.players.filter(p => !p.alive);
  box.innerHTML = `
    <div class="witch-section"><h4>💚 Bangkitkan — Revive <span class="witch-count">${pots.revive > 0 ? 'tersisa ' + pots.revive + '×' : 'habis'}</span></h4>
    <p class="hint">Bangkitkan 1 pemain yang mati max 3 ronde lalu (tidak bisa Peramal).</p>
    <div class="witch-poison-grid">${dead.length ? dead.map(p => `<button data-witch-revive="${p.id}" ${pots.revive <= 0 ? 'disabled' : ''}>${p.name}</button>`).join('') : '<p class="hint">Belum ada yang mati.</p>'}</div>
    <p class="witch-state" id="witch-revive-state">${pots.revive <= 0 ? 'Ramuan bangkit sudah habis.' : 'Belum dipakai.'}</p></div>
    <hr class="witch-sep">
    <div class="witch-section"><h4>☠️ Racun <span class="witch-count">${pots.poison > 0 ? 'tersisa ' + pots.poison + '×' : 'habis'}</span></h4>
    <p class="hint">Bunuh 1 pemain lain malam ini.</p>
    <div class="witch-poison-grid">${alive.map(p => `<button data-witch-poison="${p.id}" ${pots.poison <= 0 ? 'disabled' : ''}>${p.name}</button>`).join('')}</div>
    <p class="witch-state" id="witch-poison-state">${pots.poison <= 0 ? 'Ramuan racun sudah habis.' : 'Belum dipakai.'}</p></div>
    ${pots.sacrifice > 0 ? `<hr class="witch-sep">
    <div class="witch-section"><h4>🕯️ Tukar Nyawa <span class="witch-count">tersisa 1×</span></h4>
    <p class="hint">Ramuan ke-3 dari Pasar Gelap: bangkitkan 1 pemain mati, tapi Penyihir ikut mati.</p>
    <div class="witch-poison-grid">${dead.length ? dead.map(p => `<button data-witch-sacrifice="${p.id}">${p.name}</button>`).join('') : '<p class="hint">Belum ada yang mati.</p>'}</div>
    <p class="witch-state" id="witch-sacrifice-state">Belum dipakai.</p></div>` : ''}
    <div class="row"><button id="btn-witch-done" class="primary full">✅ Selesai — lanjut</button><button id="btn-witch-skip" class="skip-btn full">Lewati — tidak pakai ramuan</button></div>`;
  box.querySelectorAll('[data-witch-revive]').forEach(b => b.onclick = () => {
    witchPending.reviveId = b.dataset.witchRevive; witchPending.sacrificeId = null; witchPending.poisonId = null; // pilih SATU per malam (nerf 2026-12-06)
    box.querySelectorAll('[data-witch-revive]').forEach(x => x.classList.toggle('picked', x === b));
    box.querySelectorAll('[data-witch-sacrifice]').forEach(x => x.classList.remove('picked'));
    box.querySelectorAll('[data-witch-poison]').forEach(x => x.classList.remove('picked'));
    const st = $('witch-revive-state'); if (st) st.textContent = `✅ Bangkitkan: ${b.textContent}.`;
    const st2 = $('witch-sacrifice-state'); if (st2) st2.textContent = 'Belum dipakai.';
    const st3 = $('witch-poison-state'); if (st3) st3.textContent = 'Belum dipakai.';
  });
  box.querySelectorAll('[data-witch-poison]').forEach(b => b.onclick = () => {
    witchPending.poisonId = b.dataset.witchPoison; witchPending.reviveId = null; witchPending.sacrificeId = null; // pilih SATU per malam (nerf 2026-12-06)
    box.querySelectorAll('[data-witch-poison]').forEach(x => x.classList.toggle('picked', x === b));
    box.querySelectorAll('[data-witch-revive]').forEach(x => x.classList.remove('picked'));
    box.querySelectorAll('[data-witch-sacrifice]').forEach(x => x.classList.remove('picked'));
    const st = $('witch-poison-state'); if (st) st.textContent = `✅ Racun dipilih: ${b.textContent}.`;
    const st2 = $('witch-revive-state'); if (st2) st2.textContent = 'Belum dipakai.';
    const st3 = $('witch-sacrifice-state'); if (st3) st3.textContent = 'Belum dipakai.';
  });
  box.querySelectorAll('[data-witch-sacrifice]').forEach(b => b.onclick = () => {
    witchPending.sacrificeId = b.dataset.witchSacrifice; witchPending.reviveId = null; witchPending.poisonId = null; // pilih SATU per malam (nerf 2026-12-06)
    box.querySelectorAll('[data-witch-sacrifice]').forEach(x => x.classList.toggle('picked', x === b));
    box.querySelectorAll('[data-witch-revive]').forEach(x => x.classList.remove('picked'));
    box.querySelectorAll('[data-witch-poison]').forEach(x => x.classList.remove('picked'));
    const st = $('witch-sacrifice-state'); if (st) st.textContent = `✅ Tukar nyawa: ${b.textContent} bangkit, kamu mati.`;
    const st2 = $('witch-revive-state'); if (st2) st2.textContent = 'Belum dipakai.';
    const st3 = $('witch-poison-state'); if (st3) st3.textContent = 'Belum dipakai.';
  });
  const done = $('btn-witch-done');
  if (done) done.onclick = () => { send({ type: 'night_action', reviveId: witchPending.reviveId || undefined, poisonId: witchPending.poisonId || undefined, sacrificeId: witchPending.sacrificeId || undefined }); nb.classList.add('hidden'); };
  const skip = $('btn-witch-skip');
  if (skip) skip.onclick = () => { send({ type: 'night_action' }); nb.classList.add('hidden'); };
}
// Fatamorgana multiplayer: BUKAN picker target — hanya dua tombol.
// Aktifkan = balik SEMUA hasil terawangan Peramal malam ini (global).
// Lewati = Peramal membaca normal. Pilihan ini HANYA dilihat pemain
// Fatamorgana; pemain lain hanya melihat kartu giliran yang misterius.
function renderMirageMulti(s, me) {
  hideNightPickerExtras();
  const box = $('night-targets');
  box.classList.remove('witch-mode');
  $('night-title').textContent = 'Fatamorgana — aktifkan pembalikan?';
  $('night-desc').textContent = 'Aktifkan untuk membalik SEMUA hasil terawangan Peramal malam ini. Tiap 2 malam, tanpa batas pemakaian. Hanya kamu yang melihat pilihan ini.';
  box.innerHTML = `<div class="mirage-box"><div class="row"><button id="btn-mirage-on" class="primary full" type="button">✅ Aktifkan pembalikan malam ini</button><button id="btn-mirage-skip" class="skip-btn full" type="button">⏭ Lewati — jangan aktifkan</button></div></div>`;
  const on = $('btn-mirage-on');
  if (on) on.onclick = () => { sfxPlay('shimmer'); send({ type: 'night_action', activate: true }); $('night-box').classList.add('hidden'); };
  const sk = $('btn-mirage-skip');
  if (sk) sk.onclick = () => { send({ type: 'night_action', skip: true }); $('night-box').classList.add('hidden'); };
}
  // Pagi: TIDAK ada lagi kotak "Pagi hari" kedua — satu-satunya sumber
  // adalah kotak "Pesan terakhir" di atas, supaya tidak double.
  if (s.morning && (s.phase === 'morning' || s.phase === 'discussion')) {
    const deathsTxt = s.morning.deaths && s.morning.deaths.length
      ? 'Mati semalam: ' + s.morning.deaths.map(d => `${d.name} (${d.roleName})`).join(', ')
      : 'Tidak ada yang mati semalam.';
    const dogTxt = s.morning.dogReveal ? ` 🐕 Anjing menggonggong: ${s.morning.dogReveal.name} ternyata ${s.morning.dogReveal.isWolf ? 'tim Serigala' : 'bukan Serigala'}.` : '';
    const lm = $('last-msg-text'); if (lm) lm.textContent = `🌅 Pagi Ronde ${s.round}: ${deathsTxt}${dogTxt}`;
  }
  // Multiplayer: kartu #phase-msg di bawah info-pair. Di demo, kartu ini
  // diisi oleh demoShowWait (dan tidak disentuh di sini).
  if (!demo) renderPhaseMsgMulti(s, me, myTurn);
  // Diskusi siang: Bebas / Pernyataan bergiliran / Debat terbuka antri.
  const dbx = $('discuss-box');
  if (dbx) {
    const showDiscuss = s.phase === 'discussion';
    dbx.classList.toggle('hidden', !showDiscuss);
    if (showDiscuss) {
      const d = s.discussion || { stage: 'bebas', queue: [] };
      const title = $('discuss-title'), text = $('discuss-text'), queueEl = $('discuss-queue');
      const doneBtn = $('btn-speaker-done'), raiseBtn = $('btn-raise-hand'), nextBtn = $('btn-discuss-next');
      const isCurrent = !!(me && d.currentId === me.id);
      const canSkipSpeaker = !!(me && (isCurrent || me.isHost || me.isNarrator));
      if (d.stage === 'statements') {
        if (title) title.textContent = '🎤 Pernyataan bergiliran';
        if (text) text.textContent = `🎤 Giliran ${d.currentName || '...'} bicara${d.nextName ? ` — berikutnya ${d.nextName}` : ''}. Yang lain mute dulu di voice.`;
        if (queueEl) queueEl.textContent = `Urutan: ${(d.order || []).map((o, i) => (i === d.index ? '▶ ' : '') + o.name).join(' → ')}`;
      } else if (d.stage === 'debate') {
        if (title) title.textContent = '💬 Debat terbuka';
        if (text) text.textContent = d.currentName ? `🎤 Giliran ${d.currentName} bicara (maks 45 dtk). Yang lain mute dulu di voice.` : 'Belum ada yang bicara — klik ✋ Minta giliran untuk mulai.';
        if (queueEl) queueEl.textContent = d.queue && d.queue.length ? `Antrian: ${d.queue.map(q => q.name).join(' → ')}` : 'Antrian kosong.';
      } else {
        if (title) title.textContent = '💬 Diskusi bebas';
        if (text) text.textContent = demo ? 'Baca chat bot, lalu lanjut ke voting kalau sudah siap.' : 'Diskusi bebas — bicaralah sebelum voting.';
        if (queueEl) queueEl.textContent = '';
      }
      if (doneBtn) {
        doneBtn.classList.toggle('hidden', !(d.stage !== 'bebas' && d.currentId && canSkipSpeaker));
        doneBtn.textContent = isCurrent ? '✅ Selesai bicara' : '⏭ Lewati pembicara';
        doneBtn.onclick = () => { if (demo) demoSpeakerDone(); else if (me && me.isNarrator) send({ type: 'speaker_skip' }); else send({ type: 'speaker_done' }); };
      }
      if (raiseBtn) {
        const inQueue = !!(me && (d.queue || []).some(q => q.id === me.id));
        raiseBtn.classList.toggle('hidden', !(d.stage === 'debate' && me && me.alive && !me.isNarrator));
        raiseBtn.disabled = isCurrent || inQueue;
        raiseBtn.textContent = isCurrent ? '🎤 Kamu sedang bicara' : inQueue ? '✋ Sudah antri' : '✋ Minta giliran';
        raiseBtn.onclick = () => { if (demo) demoRaiseHand(); else send({ type: 'raise_hand' }); };
      }
      if (nextBtn) {
        // Multiplayer: hanya host yang bisa mengakhiri diskusi lebih awal
        // (Narator pakai Lanjut di panel). Demo: user/Narator lewat panel.
        const canNext = demo ? !demo.narrator : !!(me && me.isHost && !me.isNarrator);
        nextBtn.classList.toggle('hidden', !canNext);
        nextBtn.onclick = () => { if (demo) demoStartVoting(); else send({ type: 'narrator_next' }); };
        // Host multiplayer memakai narrator_next? Server hanya menerima itu
        // dari Narator — host memakai pesan khusus di bawah.
        if (!demo) nextBtn.onclick = () => send({ type: 'host_next' });
      }
    }
  }
  // Pembelaan kandidat.
  const defBox = $('defense-box');
  if (defBox) {
    defBox.classList.toggle('hidden', s.phase !== 'defense');
    if (s.phase === 'defense' && s.pendingOut) {
      $('defense-text').textContent = `🛡️ ${s.pendingOut.name} terpilih dengan ${s.pendingOut.votes} suara dan sedang membela diri.`;
      const db = $('btn-defense-done');
      const canDone = !!(me && (me.id === s.pendingOut.id || me.isHost || me.isNarrator));
      if (db) { db.classList.toggle('hidden', !canDone); db.textContent = me && me.id === s.pendingOut.id ? '✅ Selesai membela diri' : '⏭ Akhiri pembelaan'; db.onclick = () => { if (demo) demoDefenseDone(); else send({ type: 'defense_done' }); }; }
    }
  }
  // Keputusan eksekusi Gantung vs Selamatkan.
  const execBox = $('execution-box');
  if (execBox) {
    execBox.classList.toggle('hidden', s.phase !== 'execution');
    if (s.phase === 'execution' && s.pendingOut) {
      $('execution-text').textContent = `⚖️ ${s.pendingOut.name} sudah membela diri. Desa memutuskan: Gantung atau Selamatkan?${s.saveCooldown ? ' Selamatkan lagi cooldown hari ini.' : ''}`;
      const myExec = demo ? (demo.executionVotes || {})[me && me.id] : (s.executionVotes || {})[me && me.id];
      const isExecCandidate = !!(me && s.pendingOut && me.id === s.pendingOut.id);
      const canExec = !!(me && me.alive && !me.isNarrator && !myExec && !isExecCandidate);
      const hb = $('btn-exec-hang'), sb = $('btn-exec-save'), es = $('execution-status');
      if (hb) { hb.disabled = !canExec; hb.onclick = () => { if (demo) demoCastExecution('gantung'); else send({ type: 'execution_vote', choice: 'gantung' }); }; }
      if (sb) { sb.disabled = !canExec || !!s.saveCooldown; sb.textContent = s.saveCooldown ? '🕊️ Selamatkan (cooldown)' : '🕊️ Selamatkan'; sb.onclick = () => { if (demo) demoCastExecution('selamatkan'); else send({ type: 'execution_vote', choice: 'selamatkan' }); }; }
      if (es) es.textContent = isExecCandidate ? 'Kamu kandidatnya — kandidat tidak ikut memilih Gantung/Selamatkan. Desa yang memutuskan.' : myExec ? `✅ Kamu memilih ${myExec === 'selamatkan' ? 'Selamatkan' : 'Gantung'}.` : (me && me.isNarrator ? 'Narator memantau keputusan desa.' : '');
    }
  }
  // Voting satu klik (patch #3): klik nama (atau Skip) LANGSUNG
  // mengirim vote — tidak ada langkah Kunci Vote lagi, yang dulu bikin
  // suara hangus. Klik nama lain sebelum tally untuk mengganti vote.
  const vb = $('vote-box');
  const isRunoff = s.phase === 'runoff';
  vb.classList.toggle('hidden', !(s.phase === 'voting' || isRunoff) || !!(me && me.isNarrator));
  if (s.phase !== 'voting' && !isRunoff) votePick = null;
  const voteTitle = vb.querySelector('h3');
  if (voteTitle) voteTitle.textContent = isRunoff ? '🗳️ Voting Ulang — kandidat yang seri' : '🗳️ Voting — siapa Serigala-nya?';
  const vpEl = $('vote-progress');
  if (vpEl) vpEl.textContent = (s.phase === 'voting' || isRunoff) && s.voteProgress ? `Sudah vote: ${s.voteProgress.voted}/${s.voteProgress.total} pemain` : '';
  if ((s.phase === 'voting' || isRunoff) && me && me.alive && !me.isNarrator && !(demo && demo.plagueId === me.id)) {
    const runoffCands = isRunoff && s.runoff ? s.runoff.candidates : null;
    const iAmRunoffCandidate = !!(runoffCands && runoffCands.some(c => c.id === me.id));
    const myVote = demo
      ? (() => { const v = isRunoff ? (demo.runoff && demo.runoff.votes ? demo.runoff.votes[me.id] : null) : (demo.votes ? demo.votes[me.id] : null); return v ? (v.skip || v.abstain ? 'skip' : v.targetId) : null; })()
      : (me.myVote || votePick || null);
    const vt = $('vote-targets');
    vt.innerHTML = iAmRunoffCandidate ? '' : (runoffCands
      ? runoffCands.filter(c => c.id !== me.id).map(c => `<button data-id="${c.id}" class="${myVote === c.id ? 'picked' : ''}">${c.name}</button>`).join('')
      : s.players.filter(p => p.alive && p.id !== me.id).map(p => `<button data-id="${p.id}" class="${myVote === p.id ? 'picked' : ''}">${p.name}</button>`).join(''));
    const vs = $('vote-status');
    vt.querySelectorAll('button').forEach(b => b.onclick = () => {
      votePick = b.dataset.id;
      if (demo) demoCastVote(votePick);
      else send({ type: 'vote', targetId: votePick });
      if (demo) renderDemo(); else if (state) renderGame(state);
    });
    const ab = $('btn-abstain');
    const skipHint = $('skip-hint');
    if (skipHint) skipHint.textContent = isRunoff ? (iAmRunoffCandidate ? 'Kamu kandidat yang seri — kandidat tidak ikut memilih di voting ulang. Desa yang menentukan.' : 'Voting ulang: Skip tidak tersedia, kandidat seri tidak ikut memilih. Tidak milih = suara hangus.') : s.skipCooldown ? '⏭️ Skip lagi cooldown hari ini — wajib memilih pemain. Tidak milih = suara hangus.' : 'Skip menang hanya kalau suaranya melebihi kandidat teratas. Kalau Skip menang, besok Skip dikunci.';
    if (ab) {
      ab.classList.toggle('hidden', isRunoff);
      ab.disabled = !!s.skipCooldown || isRunoff;
      ab.classList.toggle('picked', myVote === 'skip');
      ab.textContent = s.skipCooldown ? '⏭️ Skip (cooldown — wajib milih orang)' : '⏭️ Skip — nggak gantung siapa-siapa';
      ab.onclick = () => {
        votePick = 'skip';
        if (demo) demoCastSkip();
        else send({ type: 'vote', targetId: 'skip' });
        if (demo) renderDemo(); else if (state) renderGame(state);
      };
    }
    if (vs) {
      if (iAmRunoffCandidate) vs.textContent = 'Kamu kandidat yang seri — tidak ikut memilih.';
      else if (myVote) {
        const pickedName = myVote === 'skip' ? 'Skip' : ((s.players.find(p => p.id === myVote) || {}).name || myVote);
        vs.textContent = `✅ Vote-mu terkirim: ${pickedName} (klik nama lain untuk ganti)`;
      } else vs.textContent = 'Klik nama untuk langsung vote';
    }
  }
  // Veto Wali Kota — fase 'veto' setelah tally: Wali Kota menyetujui
  // atau membatalkan hukuman gantung. Pemain lain hanya menunggu.
  const vtb = $('veto-box');
  const isMayor = !!(me && me.role === 'mayor' && me.alive);
  vtb.classList.toggle('hidden', s.phase !== 'veto');
  if (s.phase === 'veto' && s.pendingOut) {
    $('veto-text').textContent = `${s.pendingOut.name} terpilih dengan ${s.pendingOut.votes} suara. Wali Kota memutuskan nasibnya.`;
    $('btn-veto-approve').classList.toggle('hidden', !isMayor);
    $('btn-veto-cancel').classList.toggle('hidden', !isMayor);
    $('veto-wait').classList.toggle('hidden', isMayor);
    $('btn-veto-approve').onclick = () => { if (demo) demoMayorVeto(true); else send({ type: 'mayor_veto', approve: true }); };
    $('btn-veto-cancel').onclick = () => { if (demo) demoMayorVeto(false); else send({ type: 'mayor_veto', approve: false }); };
  }
  // Sheriff — tembak kapan saja saat game berjalan (2 peluru).
  const shb = $('sheriff-box');
  const canShoot = !!(me && me.role === 'sheriff' && me.alive && (me.bullets || 0) > 0 && ['night', 'morning', 'discussion', 'voting', 'runoff', 'defense', 'execution'].includes(s.phase) && !me.isNarrator && s.round !== 1); // Polisi bisa menembak siang juga, termasuk eksekusi (patch #2); tidak bisa Ronde 1
  shb.classList.toggle('hidden', !canShoot);
  shb.classList.toggle('sheriff-day', canShoot && s.phase !== 'night');
  if (canShoot) {
    const shTitle = shb.querySelector('h3');
    if (shTitle) shTitle.textContent = s.phase === 'night' ? '🔫 Tembakan Polisi' : '🔫 Polisi — kamu bisa menembak sekarang!';
    $('sheriff-text').textContent = `🔫 Polisi — peluru tersisa ${me.bullets}×. ${s.phase !== 'night' ? 'Siang hari pun boleh menembak. ' : ''}Pilih target, lalu Konfirmasi. Kalau salah menembak Pihak Baik, kamu ikut mati.`;
    const st = $('sheriff-targets');
    st.innerHTML = s.players.filter(p => p.alive && p.id !== me.id).map(p => `<button data-id="${p.id}" class="${sheriffPick === p.id ? 'picked' : ''}">${p.name}</button>`).join('');
    st.querySelectorAll('button').forEach(b => b.onclick = () => { sheriffPick = b.dataset.id; st.querySelectorAll('button').forEach(x => x.classList.toggle('picked', x === b)); const cf = $('btn-sheriff-confirm'); if (cf) cf.classList.remove('hidden'); });
    const cf = $('btn-sheriff-confirm');
    if (cf) { cf.classList.toggle('hidden', !sheriffPick); cf.onclick = () => { if (!sheriffPick) return; const id = sheriffPick; sheriffPick = null; if (demo) demoSheriffShot(id); else { sfxPlay('gunshot'); send({ type: 'sheriff_shot', targetId: id }); } }; }
  }
  if (s.voteTotals) $('vote-totals').textContent = (s.event === 'kabut' ? 'Voting anonim (Kabut Tebal): hanya total suara.' : 'Suara: ' + Object.entries(s.voteTotals).map(([id, n]) => `${(s.players.find(p => p.id === id) || {}).name || id}: ${n}`).join(', ')) + ((s.skipCount || s.abstainCount) ? ` • Skip: ${s.skipCount || s.abstainCount} suara.` : '');
  // Grid pemain yang ringkas (bukan daftar memanjang). Hijau = hidup,
  // merah = mati. Hanya kotakmu sendiri yang bisa dibalik untuk melihat
  // peranmu; kotak pemain lain tidak bisa dibalik (pilih target tetap
  // lewat tombol picker malam / voting, bukan lewat grid ini).
  const gp = $('game-players');
  const iAmSeer = !!(me && me.role === 'seer');
  gp.innerHTML = s.players.map(p => {
    const isMe = !!(me && p.id === me.id);
    const initial = p.name ? p.name.charAt(0).toUpperCase() : '?';
    const front = `<div class="gfront"><div class="avatar">${initial}</div><div class="gname">${p.name}${isMe ? ' (kamu)' : ''}${p.isHost ? ' 👑' : ''}</div><div class="gstatus">${p.alive ? '🟢 Hidup' : '🔴 Mati'}</div></div>`;
    const checked = iAmSeer ? seerChecks[p.id] : null;
    const back = isMe ? `<div class="gback">${myRoleHTML || '<b>Peranmu</b>'}</div>`
      : checked ? `<div class="gback"><div class="role-emoji">🔮</div><b>${checked.name}</b><p>${checked.faction ? (checked.faction === 'Mayor' ? '👑 Mayor' : ({ good: 'Pihak Baik', bad: 'Pihak Jahat', neutral: 'Netral' })[checked.faction] || checked.faction) : (checked.isWolf ? 'Pihak Jahat' : 'Pihak Baik')}</p></div>` : '';
    const cls = ['gcard', p.alive ? 'alive' : 'dead', isMe ? 'me' : '', checked ? 'seer-checked' : '', (isMe && myCardFlipped) || (checked && seerFlipped.has(p.id)) ? 'flipped' : ''].join(' ');
    return `<div class="${cls}" data-id="${p.id}"><div class="flip-inner">${front}${back}</div></div>`;
  }).join('');
  const mine = gp.querySelector('.gcard.me');
  if (mine) mine.onclick = () => { myCardFlipped = !myCardFlipped; mine.classList.toggle('flipped', myCardFlipped); };
  // Hanya Peramal yang bisa membalik kotak pemain yang sudah dicek —
  // pemain lain tidak punya data itu (seerChecks hanya ada di client Peramal).
  gp.querySelectorAll('.gcard.seer-checked').forEach(c => {
    c.onclick = () => {
      const id = c.dataset.id;
      if (seerFlipped.has(id)) seerFlipped.delete(id); else seerFlipped.add(id);
      c.classList.toggle('flipped', seerFlipped.has(id));
    };
  });
  renderChatLog(); updateChatTabs();
  updateChatBadge(); renderSeerBox();
  const end = $('end-box');
  end.classList.toggle('hidden', s.phase !== 'ended');
  if (s.phase === 'ended') {
    // Banner hasil PALING ATAS (end-box sudah dipindah ke atas view-game),
    // dengan warna + ikon + judul yang beda per jenis kemenangan.
    const banner = {
      village: { cls: 'end-village', icon: '☀️', title: 'DESA MENANG!' },
      wolf: { cls: 'end-wolf', icon: '🌕', title: 'SERIGALA MENANG!' },
      tanner: { cls: 'end-tanner', icon: '🤡', title: 'BADUT MENANG!' },
      lone: { cls: 'end-lone', icon: '🐺', title: 'SERIGALA TUNGGAL MENANG!' },
      lovers: { cls: 'end-lovers', icon: '💘', title: 'KEKASIH MENANG!' },
      blight: { cls: 'end-tanner', icon: '🦠', title: 'WABAH MENANG!' },
      serial: { cls: 'end-wolf', icon: '🔪', title: 'PEMBUNUH BERANTAI MENANG!' },
      doppel: { cls: 'end-tanner', icon: '🎭', title: 'PENIRU MENANG!' },
      survivor: { cls: 'end-village', icon: '🛡️', title: 'PENYINTAS MENANG!' },
      neutral: { cls: 'end-tanner', icon: '🎭', title: 'NETRAL MENANG!' },
    }[s.winner] || { cls: 'end-village', icon: '🏁', title: 'GAME SELESAI' };
    end.className = 'end-banner ' + banner.cls;
    $('win-title').textContent = `${banner.icon} ${banner.title}`;
    $('win-text').textContent = s.winText || 'Game selesai';
    // Layar akhir: UNGKAP SEMUA PERAN. Server mengirim allRoles ke semua
    // pemain hanya saat game selesai (phase 'ended'); selama game berjalan
    // allRoles = null dan daftar ini tidak tampil — peran tetap rahasia.
    // JANGAN baca s.players di sini: daftar publik itu tidak pernah berisi
    // role (bug 2026-12-06: semua baris menampilkan '?' saat game selesai).
    const reveal = (s.allRoles && s.allRoles.length ? s.allRoles : s.players);
    $('all-roles').innerHTML = reveal.map(p => {
      const roleName = p.roleName || ROLES[p.role] || p.role || '?';
      const fac = p.faction || ROLE_FACTION[p.role] || 'neutral';
      const facCls = fac === 'Mayor' ? 'fac-mayor' : 'fac-' + fac;
      return `<li><span>${p.name}${p.alive === false ? ' 🔴' : ''}</span><span class="reveal-role"><b>${roleName}</b> <em class="fac-badge ${facCls}">${FACTION_LABEL[fac] || 'Netral'}</em></span></li>`;
    }).join('');
    $('btn-again').classList.toggle('hidden', !(me && me.isHost));
    animateIn(end, { duration: 600, scale: [0.96, 1] });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }
  sfxTick(s); // SFX 1x per fase/langkah (multiplayer & demo)
}
$('btn-chat').onclick = () => { const t = $('chat-in').value.trim(); if (!t) return; if (demo) demoChat(t); else send({ type: 'chat', text: t, channel: chatTab }); $('chat-in').value = ''; };
$('btn-again').onclick = () => { if (demo) { showLocalLobby('demo', null, true); return; } send({ type: 'play_again' }); };

// ---- Mode Demo (lawan bot, lokal) ----
// DEMO BERHENTI DAN MENUNGGU USER. Tidak ada lagi setTimeout yang
// memajukan fase sendiri: reveal, event, aksi malam, diskusi, dan voting
// semuanya menunggu klik user. Bot hanya jalan di gilirannya sendiri.
const BOT_NAMES = ['Raka', 'Sari', 'Budi', 'Maya', 'Dimas', 'Lina', 'Joko', 'Putri', 'Andi', 'Nina', 'Fajar', 'Rudi', 'Sinta', 'Bambang', 'Dewi', 'Agus', 'Tono', 'Rina', 'Eko', 'Wulan', 'Yoga', 'Rizky', 'Ayu', 'Bimo', 'Citra', 'Doni', 'Eka', 'Fitri', 'Gilang', 'Hana', 'Irfan', 'Kirana', 'Lukman', 'Nadia', 'Rangga', 'Salsa', 'Tari', 'Umar', 'Vina', 'Wahyu', 'Yuni', 'Zaki', 'Arif', 'Bella', 'Dedi', 'Ratna', 'Bagas'];
const DEMO_WOLF_ROLES = ['werewolf', 'alpha', 'lone', 'cub']; // yang ikut voting pack
const DEMO_WOLF_TEAM = ['werewolf', 'alpha', 'lone', 'cub', 'traitor', 'pollux', 'mirage', 'sorcerer']; // semua tim Werewolf (Bad Side)
const DEMO_ROLE_TEAM = { werewolf: 'wolf', villager: 'village', seer: 'village', doctor: 'village', guardian: 'village', witch: 'village', hunter: 'village', cupid: 'village', lover: 'neutral', mayor: 'village', apprentice: 'village', mason: 'village', traitor: 'wolf', alpha: 'wolf', lone: 'solo', cub: 'wolf', lycan: 'village', tanner: 'solo', sheriff: 'village', investigator: 'village', castor: 'village', pollux: 'wolf', mirage: 'wolf', sorcerer: 'wolf', doppel: 'neutral', serial: 'neutral', blight: 'neutral', survivor: 'neutral' };
function demoRoleTeam(role) { return DEMO_ROLE_TEAM[role] || 'village'; }
function demoEffectiveTeam(p) { if (!p || !p.role) return null; if (p.role === 'lover' && p.loverId) { const q = demo.players.find(x => x.id === p.loverId); if (q) return demoRoleTeam(q.role); } return demoRoleTeam(p.role); }
// Kubu yang dibaca Peramal (mirror server, revisi 2026-12-05):
// Alpha, Traitor & Lone Wolf terbaca Bad; Lycan terbaca Good;
// Serial Killer & Doppelgänger (sebelum berubah) Neutral;
// Mayor teridentifikasi langsung, Lover mengikuti kubu pasangan.
function demoFactionOf(p) {
  if (!p || !p.role) return 'neutral';
  if (p.role === 'mayor') return 'Mayor';
  if (p.role === 'lone') return 'bad'; // tim solo, tapi terbaca Bad Side
  if (p.role === 'lycan') return 'good';
  if (p.role === 'serial') return 'neutral';
  if (p.role === 'doppel') return p.copied ? demoFactionOf({ role: p.copiedRole }) : 'neutral';
  if (p.role === 'lover' && p.loverId) { const q = demo.players.find(x => x.id === p.loverId); if (q) { const f = demoFactionOf(q); return f === 'Mayor' ? 'good' : f; } return 'neutral'; }
  const t = demoRoleTeam(p.role);
  return t === 'village' ? 'good' : t === 'wolf' ? 'bad' : 'neutral';
}
function demoFinalRampage() { return false; } // Final Rampage dihapus (nerf 2026-12-06): Serial Killer selalu bunuh 1.
const DEMO_NIGHT_ORDER = ['doppel', 'cupid', 'lover', 'werewolf', 'alpha', 'mirage', 'sorcerer', 'seer', 'investigator', 'blight', 'serial', 'guardian', 'doctor', 'witch']; // patch #2, sama dengan server
function buildDemoRoles(total) {
  const counts = effectiveRoleCounts();
  let list = [];
  for (const [role, c] of Object.entries(counts)) for (let i = 0; i < (c || 0); i++) list.push(role);
  if (!list.includes('werewolf')) list.push('werewolf');
  while (list.length < total) list.push('villager');
  if (list.length > total) list = list.slice(0, total);
  // Jangan sampai Werewolf terpotong saat pemotongan di atas.
  if (!list.includes('werewolf')) list[0] = 'werewolf';
  return list;
}
function buildDemoPlayers(total, asNarrator) {
  if (asNarrator) {
    // Narator bukan pemain: semua slot diisi bot (tidak ada 'me').
    const names = shuffle([...BOT_NAMES]).slice(0, total);
    const players = names.map((n, i) => ({ id: 'bot' + i, name: n, alive: true, bot: true }));
    const roles = shuffle(buildDemoRoles(total));
    players.forEach((p, i) => { p.role = roles[i]; demoInitPlayer(p); });
    demoLinkSiblings(players);
    return players;
  }
  const names = shuffle([...BOT_NAMES]).slice(0, total - 1);
  const players = [{ id: 'me', name: myName, alive: true, isHost: true, bot: false }, ...names.map((n, i) => ({ id: 'bot' + i, name: n, alive: true, bot: true }))];
  const roles = shuffle(buildDemoRoles(total));
  players.forEach((p, i) => { p.role = roles[i]; demoInitPlayer(p); });
  demoLinkSiblings(players);
  return players;
}
function demoInitPlayer(p) {
  p.loverId = null; p.potions = p.role === 'witch' ? { revive: 1, poison: 1, sacrifice: 0 } : null;
  p.bullets = p.role === 'sheriff' ? 2 : 0; p.shields = p.role === 'survivor' ? 2 : 0;
  p.copied = false; p.copiedRole = null; p.copyTargetId = null; p.siblingId = null;
  p.mirageLastRound = 0; p.skLastRound = 0; p.infected = false; p.blightLastRound = 0; p.doctorLastRound = 0; p.guardianLastTarget = null; p.deathRound = null; p.pendingCopy = null;
  p.alphaUsed = false; p.voted = false; p._hunterShot = false;
}
function demoLinkSiblings(players) {
  const c = players.find(p => p.role === 'castor');
  const q = players.find(p => p.role === 'pollux');
  if (c && q) { c.siblingId = q.id; q.siblingId = c.id; }
}
function startDemo() {
  startDemoWithPlayers(buildDemoPlayers(demoPlayerCount || 8));
}
function startDemoWithPlayers(players, fromRoom) {
  seerChecks = {}; seerFlipped = new Set();
  const asNarrator = !!settings.narratorMode;
  demo = { players, round: 1, chat: [], history: [], phase: 'night', me: players[0], morning: null, voteTotals: null, winText: null, winner: null, event: null, night: null, nightSteps: [], nightStepIndex: 0, nightStep: null, awaiting: null, plagueId: null, quakeIds: null, dogReveal: null, votes: {}, userVoted: false, wolfPicks: [], doctorPicks: [], cupidPicks: [], narrator: asNarrator, eventAwaitingPick: false, _botsVoted: false, enraged: false, cubDiedTonight: false, doctorSaveMax: 1, pendingLovers: null, mayorVetoUsed: false, tieBrokenNote: null, skipCooldown: false, saveCooldown: false, skipCount: 0, discussion: null, executionVotes: {}, pendingOut: null, runoff: null, wolfRunoff: null, lastEvent: null, pasarBonusUsed: false, _gen: (demo ? demo._gen + 1 : 1) };
  const mayorP = players.find(p => p.role === 'mayor');
  demo.mayorName = mayorP ? mayorP.name : null;
  demoAddHistory('game', 'Game dimulai', `${players.length} pemain, ${players.filter(p => DEMO_WOLF_ROLES.includes(p.role)).length} Serigala.`, `Game dimulai — ${players.length} pemain berkumpul di desa, ${players.filter(p => DEMO_WOLF_ROLES.includes(p.role)).length} di antaranya adalah Serigala.`);
  if (asNarrator) {
    // Narator BUKAN pemain: demo.me adalah pseudo-player Narator (tidak
    // ada di demo.players, tidak punya peran, tidak bisa mati/vote).
    demo.me = { id: 'narr', name: myName, role: null, roleName: 'Narator', roleDesc: 'Pengendali game — klik Lanjut, pilih event, dan bacakan naskah.', alive: true, isNarrator: true, isHost: true, bot: false };
    isNarrator = true;
  }
  myCardFlipped = false;
  show('view-game');
  // Peran sudah dilihat di Room (tombol Main hanya muncul setelah reveal),
  // jadi Ronde 1 langsung dimulai — tidak ada lagi gerbang reveal di game.
  demo.chat.push({ name: 'Sistem', text: fromRoom ? 'Mode Demo: peran sudah kamu lihat di Room. Ronde 1 dimulai.' : 'Mode Demo: game dimulai.' });
  if (asNarrator) demo.chat.push({ name: 'Sistem', text: '🎙️ Mode Narator (Demo): kamu tidak ikut main. Lihat dashboard semua peran di Panel Narator.' });
  // Chat pack Werewolf (demo): hanya kalau user adalah tim Werewolf.
  demo.wolfChat = [];
  if (!asNarrator && DEMO_WOLF_TEAM.includes(demo.me.role)) {
    const pack = demo.players.filter(p => DEMO_WOLF_TEAM.includes(p.role)).map(p => p.name).join(', ');
    demo.wolfChat.push({ name: 'Sistem', text: '🐺 Chat pack — hanya tim Serigala (' + pack + ') yang bisa membaca ini.' });
  }
  chatTab = 'village';
  renderDemo();
  demoStartRound();
}
function shuffle(a) { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
// demoSay hanya menambah chat — TIDAK me-render ulang seluruh UI, supaya
// kotak picker / Lanjut yang sedang tampil tidak hilang saat bot ngobrol.
function demoSay(name, text, channel) { if (!demo) return; const ch = channel === 'wolf' ? 'wolf' : 'village'; if (ch === 'wolf') { demo.wolfChat = demo.wolfChat || []; demo.wolfChat.push({ name, text }); } else demo.chat.push({ name, text }); renderChatLog(); updateChatBadge(); }
function demoChat(text) {
  const wolfTab = chatTab === 'wolf' && (demoIsWolf() || demo.narrator);
  if (demo.narrator) {
    // Pengumuman Narator (badge emas) — di kanal yang sedang dibuka.
    if (wolfTab) { demo.wolfChat = demo.wolfChat || []; demo.wolfChat.push({ name: myName, text, narrator: true }); }
    else demo.chat.push({ name: myName, text, narrator: true });
    renderChatLog(); updateChatBadge();
  }
  else if (wolfTab) { demo.wolfChat = demo.wolfChat || []; demo.wolfChat.push({ name: myName, text }); renderChatLog(); updateChatBadge(); }
  else demoSay(myName, text);
  // Balasan bot: satu teman membalas secara acak (di kanal yang sama).
  // Gen-guard: balasan yang dijadwalkan sebelum game di-restart tidak boleh
  // mendarat di game baru (pesan pack basi bisa muncul di game berikutnya).
  const bots = demo.players.filter(p => p.bot && p.alive && (wolfTab ? DEMO_WOLF_TEAM.includes(p.role) : true));
  const b = bots.length ? bots[Math.floor(Math.random() * bots.length)] : null;
  if (b) { const gen = demo._gen; setTimeout(() => { if (!demo || demo._gen !== gen) return; demoSay(b.name, (wolfTab ? ['Setuju, serang dia malam ini.', 'Jangan kelihatan ya.', 'Aku ikut vote dia besok.', 'Siap, pack!'] : ['Aku curiga sama ' + bots[0].name + '...', 'Bukan aku, sumpah!', 'Tenang, kita voting yang paling mencurigakan aja.', 'Hmm, semalam siapa yang diam saja?'])[Math.floor(Math.random() * 4)], wolfTab ? 'wolf' : 'village'); }, 900); }
}
function demoRoleDesc(role) {
  return { werewolf: 'Tiap malam pilih 1 korban bersama pack. Malam 1 belum saling tahu.', villager: 'Tanpa kekuatan. Menang lewat diskusi dan voting.', seer: 'Tiap malam cek 1 pemain: kubunya Pihak Baik / Pihak Jahat / Netral. Mayor teridentifikasi langsung.', doctor: 'Moderator membisikkan daftar korban malam ini — pilih 1 nama untuk diselamatkan. Hanya bisa menyelamatkan 1 orang per 2 malam.', guardian: 'Lindungi 1 pemain dari serangan malam. Tidak boleh melindungi pemain yang sama 2 malam berturut-turut. Malam 1 diberi tahu siapa Mayor.', witch: 'Pilih salah satu per malam: 1 racun ATAU 1 ramuan bangkit (max 3 ronde lalu, tidak bisa bangkitkan Peramal). Pasar Gelap: ramuan ke-3 tukar nyawa.', hunter: 'Saat mati, langsung menembak 1 pemain lain.', cupid: 'Malam pertama: jodohkan 2 pemain jadi sepasang kekasih. Ikatan aktif mulai Malam 2.', lover: 'Malam pertama: pilih 1 pemain jadi pasangan. Kalau pasangan mati, ikut mati.', mayor: 'Suara dihitung dua hanya saat voting seri. Veto hukuman gantung 1x sepanjang game.', apprentice: 'Murid Peramal — jadi Peramal kalau Peramal mati.', mason: 'Saling tahu sesama Saudara Rahasia sejak awal.', traitor: 'Terbaca Pihak Jahat saat diterawang. Tahu 1 Serigala mulai Malam 2.', alpha: 'Sekali sepanjang game, mulai Malam 2: ubah 1 warga jadi Serigala. Terbaca Pihak Jahat saat diterawang.', lone: 'Berburu bersama pack, tapi menang hanya kalau tersisa sendirian. Terbaca Pihak Jahat saat diterawang.', cub: 'Ikut membunuh bersama Serigala. Kalau digantung atau ditembak Polisi, pack murka: malam berikut bunuh 2.', lycan: 'Warga biasa, tapi di mata Peramal selalu terbaca Pihak Baik.', tanner: 'Menang sendirian kalau dikeluarkan lewat voting. Dia memang pengen digantung — jangan kasih dia menang.', sheriff: 'Bisa menembak siang maupun malam (2 peluru), termasuk saat voting, pembelaan, dan keputusan eksekusi. Tidak bisa menembak di Ronde 1. Kalau salah menembak Pihak Baik, ikut mati.', investigator: 'Kunjungi 1 rumah tiap malam, dapat petunjuk barang samar.', castor: 'Saudara baik Divided Sibling. Tahu siapa Pollux, kebal serangan Serigala.', pollux: 'Saudara jahat Divided Sibling. Tahu siapa Castor.', mirage: 'Aktifkan untuk membalik SEMUA hasil terawangan Peramal malam ini. Tiap 2 malam, tanpa batas pemakaian.', sorcerer: 'Peramal kubu jahat: mencari Peramal. Hasil hanya "Peramal" atau "Bukan Peramal".', doppel: 'Malam 1 pilih 1 pemain untuk ditiru. Kalau target mati, berubah jadi perannya setelah hidup 1 malam lagi.', serial: 'Bunuh 1 pemain tiap 2 malam (cooldown 1 malam). Kebal serangan Serigala, tapi bisa diracun Penyihir. Terbaca Netral.', blight: 'Tulari 1 pemain tiap 2 malam. Menang kalau 90% pemain hidup selain Wabah terinfeksi.', survivor: 'Punya 2 lapis perisai otomatis. Menang bersama Pihak Baik/Pihak Jahat selama masih hidup.' }[role] || '';
}
function demoSyncMe() {
  if (!demo) return;
  const me = demo.me;
  if (demo.narrator) {
    me.roleName = 'Narator'; me.roleDesc = 'Pengendali game — klik Lanjut, pilih event, dan bacakan naskah.';
    me.witchPotions = null; me.wolves = []; me.masons = []; me.lovers = [];
    return;
  }
  me.roleName = ROLES[me.role]; me.roleDesc = demoRoleDesc(me.role);
  me.witchPotions = me.role === 'witch' ? me.potions : null;
  const alive = demo.players.filter(p => p.alive);
  // Malam 1 serigala belum saling tahu (buta) — daftar pack disembunyikan.
  me.wolves = DEMO_WOLF_TEAM.includes(me.role) ? (demo.round === 1 ? [] : me.role === 'traitor' ? alive.filter(p => DEMO_WOLF_ROLES.includes(p.role)).slice(0, 1).map(p => ({ id: p.id, name: p.name, role: p.role })) : alive.filter(p => DEMO_WOLF_ROLES.includes(p.role)).map(p => ({ id: p.id, name: p.name, role: p.role }))) : []; // Traitor hanya tahu 1 Werewolf (nerf 2026-12-06)
  me.masons = me.role === 'mason' ? alive.filter(p => p.role === 'mason' && p.id !== me.id).map(p => p.name) : [];
  me.lovers = me.loverId ? [me.loverId] : [];
  me.guardianMayor = me.role === 'guardian' ? ((demo.players.find(p => p.role === 'mayor') || {}).name || null) : null;
  me.sibling = (me.role === 'castor' || me.role === 'pollux') && me.siblingId ? (demo.players.find(p => p.id === me.siblingId) || {}).name || null : null;
  me.bullets = me.role === 'sheriff' ? (me.bullets || 0) : null;
  me.shields = me.role === 'survivor' ? (me.shields || 0) : null;
  // Dokter demo: daftar korban = korban Werewolf + Serial Killer malam ini.
  if (me.role === 'doctor' && demo.nightStep === 'doctor' && demo.night) {
    const ids = [...new Set([...(demo.night.wolfChoice || []), ...(demo.night.serialChoice || [])])].filter(id => { const pl = demo.players.find(p => p.id === id); return pl && pl.alive && id !== demo.night.guardianChoice; });
    me.doctorVictims = ids.map(id => { const pl = demo.players.find(p => p.id === id); return { id: pl.id, name: pl.name }; });
  } else me.doctorVictims = null;
}
function demoVoteProgress() {
  if (!demo) return null;
  if (demo.phase === 'voting') {
    const eligible = demo.players.filter(p => p.alive && !demoBlockedVoter(p));
    return { voted: eligible.filter(p => demo.votes && demo.votes[p.id]).length, total: eligible.length };
  }
  if (demo.phase === 'runoff' && demo.runoff) {
    const eligible = demo.players.filter(p => p.alive && !demoBlockedVoter(p) && !demo.runoff.candidates.includes(p.id));
    return { voted: eligible.filter(p => demo.runoff.votes && demo.runoff.votes[p.id]).length, total: eligible.length };
  }
  return null;
}
function renderDemo() {
  if (!demo) return;
  demoSyncMe();
  const s = { phase: demo.phase, round: demo.round, code: 'DEMO', timerEndsAt: 0, timerLabel: '', event: demo.event || null, nightStep: demo.nightStep || null, me: demo.me, players: demo.players, morning: demo.morning || null, votes: null, voteTotals: demo.voteTotals || null, abstainCount: demo.abstainCount || 0, chat: demo.chat, wolfChat: demo.wolfChat || [], winner: demo.winner || null, winText: demo.winText || null, settings, wolfTally: demo.wolfTally || null, history: demo.narrator ? (demo.history || []) : null, narrator: demo.narrator ? { name: myName, connected: true } : null, narrScript: demo.narrator ? demoNarrScript() : '', allRoles: (demo.narrator || demo.phase === 'ended') ? demo.players.map(p => ({ id: p.id, name: p.name, role: p.role, roleName: ROLES[p.role], alive: p.alive, faction: demoFactionOf(p) })) : null, pendingOut: demo.pendingOut || null, enraged: !!demo.enraged, discussion: demo.discussion || null, skipCooldown: !!demo.skipCooldown, saveCooldown: !!demo.saveCooldown, skipCount: demo.skipCount || 0, executionVotes: demo.executionVotes || {}, voteProgress: demoVoteProgress(), runoff: demo.phase === 'runoff' && demo.runoff ? { candidates: demo.runoff.candidates.map(id => ({ id, name: (demo.players.find(p => p.id === id) || {}).name || id })), votes: demo.runoff.votes || {} } : null };
  renderGame(s);
  // Demo: timer TIDAK PERNAH auto-lanjut. Matikan interval hitung mundur.
  clearInterval(timerInt);
  if (demo.turnInt) clearInterval(demo.turnInt);
  updateLastMsg();
  const t = $('timer');
  if (t) t.textContent = demo.phase === 'discussion' ? (demo.discussion && demo.discussion.stage === 'statements' ? `Pernyataan bergiliran — ${demo.discussion.currentName || ''}` : 'Diskusi — klik Lanjut ke Voting') : demo.phase === 'voting' ? 'Voting — pilih 1 pemain atau Skip' : demo.phase === 'runoff' ? 'Voting Ulang — kandidat yang seri' : demo.phase === 'defense' ? 'Pembelaan kandidat' : demo.phase === 'execution' ? 'Keputusan Eksekusi' : demo.phase === 'night' ? 'Malam — tunggu giliranmu' : '';
  if (demo.phase === 'event') setTopPhase(`Ronde ${demo.round} • 🎲 Event`);
  renderSeerBox(); updateChatBadge();
  // Sembunyikan kotak demo; fungsi alur menampilkannya lagi setelah renderDemo.
  // Kartu Event TIDAK disembunyikan di sini — renderInfoPair menjaganya
  // tetap tampil di pasangan kanan (info-pair) di semua fase.
  for (const id of ['phase-msg', 'dawn-box']) { const el = $(id); if (el) el.classList.add('hidden'); }
  if (demo.phase === 'night' && demo.nightStep === 'witch' && demo.me.alive && demo.me.role === 'witch') demoRenderWitchUI();
  if (demo.phase === 'night' && demo.nightStep === 'werewolf' && demo.me.alive && DEMO_WOLF_ROLES.includes(demo.me.role)) demoFilterWolfButtons();
  if (demo.phase === 'night' && demo.nightStep === 'cupid' && demo.me.alive && demo.me.role === 'cupid') demoMarkCupidPicks();
}
// Kartu pesan fase saat ini (#phase-msg): satu kartu di bawah info-pair
// yang menjelaskan apa yang sedang dimulai — giliran malam, hasil pagi,
// mode penonton, mulai diskusi, dst. Di demo, kartu ini menunggu klik
// Lanjut; isinya berubah otomatis tiap ronde/fase.
function demoShowWait(title, desc, onNext, btnLabel) {
  $('demo-wait-title').textContent = title;
  $('demo-wait-desc').textContent = desc;
  const pm = $('phase-msg');
  pm.classList.remove('hidden');
  const btn = $('btn-demo-wait-next');
  // Mode Narator: kartu ini hanya menampilkan status — tombol majunya
  // disembunyikan, karena Lanjut di Panel Narator sudah memajukan fase
  // yang sama. Tanpa ini ada dua tombol Lanjut untuk satu langkah
  // ("Mulai Diskusi" di kartu + Lanjut di panel).
  btn.classList.toggle('hidden', !!(demo && demo.narrator));
  btn.textContent = btnLabel || 'Lanjut';
  btn.onclick = () => { if (!demo) return; onNext(); };
  animateIn(pm);
}
// Pesan terakhir (event + hasil pagi + hasil voting) tetap terlihat di
// layar game, supaya user bisa baca ulang kalau tadi terlewat.
function updateLastMsg() {
  const el = $('last-msg-text');
  if (el && demo) el.textContent = demo.lastMsg || 'Belum ada pesan.';
}
// Timer malam yang jujur: tiap giliran memakai timer setting dari Room
// (Werewolf 45 dtk di preset Santai, dst). Giliran bot di demo tidak
// boleh melesat 0,9 detik — durasinya min(setting, 6 dtk), minimal 3 dtk
// supaya sempat dibaca, plus tombol Lanjut / Skip kalau user bosan nunggu.
function demoTimerSecsForStep(step) {
  const t = settings.timers || {};
  if (step === 'alpha') return t.werewolf || 30; // Alpha ikut timer Serigala
  return t[step] || 30; // tiap langkah malam punya timer sendiri di Room
}
function demoBotTurnDuration(step) {
  const cfg = demoTimerSecsForStep(step);
  const dur = Math.max(3, Math.min(cfg, 6));
  return { cfg, dur };
}
function demoStartTurnCountdown() {
  clearInterval(demo.turnInt);
  demo.turnInt = setInterval(() => {
    if (!demo || demo.phase !== 'night') { clearInterval(demo.turnInt); return; }
    const left = Math.max(0, Math.ceil(((demo.turnEndsAt || 0) - Date.now()) / 1000));
    const t = $('turn-timer');
    if (t && demo.turnCfgSec) t.textContent = `⏱ ${left} dtk lagi • Timer setting: ${demo.turnCfgSec} dtk — klik Lewati ⏭ kalau sudah siap.`;
    if (left <= 0) clearInterval(demo.turnInt);
  }, 250);
}
// Vote terakhir user (target pemain atau 'skip') — patch #3 voting
// satu klik: klik nama langsung mengirim vote, klik nama lain mengganti.
let votePick = null, voteDoneRound = 0, voteDoneKey = '';
let sheriffPick = null; // target tembakan Sheriff yang sedang ditandai
// Efek samping event (Pasar Gelap / Wabah / Anjing) — dipakai demoRollEvent
// maupun pilihan manual Narator, supaya hasilnya selalu sama.
function demoApplyEventEffects() {
  if (demo.event === 'pasar') {
    const witch = demo.players.find(p => p.alive && p.role === 'witch');
    // Patch #3: bonus ramuan hanya Pasar Gelap pertama, tidak menumpuk.
    if (witch && witch.potions && !demo.pasarBonusUsed) { witch.potions.revive++; witch.potions.poison++; witch.potions.sacrifice = 1; demo.pasarBonusUsed = true; }
    demo.doctorSaveMax = witch ? 1 : 2;
  } else demo.doctorSaveMax = 1;
  if (demo.event === 'gempa') {
    const alive = demo.players.filter(p => p.alive);
    demo.quakeIds = shuffle([...alive]).slice(0, 2).map(p => p.id);
  } else demo.quakeIds = null;
  if (demo.event === 'wabah') {
    const alive = demo.players.filter(p => p.alive);
    if (alive.length) demo.plagueId = alive[Math.floor(Math.random() * alive.length)].id;
  }
  if (demo.event === 'anjing') {
    const alive = demo.players.filter(p => p.alive);
    if (alive.length) { const t = alive[Math.floor(Math.random() * alive.length)]; demo.dogReveal = { id: t.id, name: t.name, isWolf: DEMO_WOLF_TEAM.includes(t.role) }; }
  }
}
function demoRollEvent() {
  demo.event = null; demo.plagueId = null; demo.quakeIds = null; demo.dogReveal = null;
  if (demo.round === 1) { demo.lastEvent = null; return; } // malam pertama tanpa event
  // Patch #3: mode acak 50% tanpa event, event sama tidak beruntun.
  if (Math.random() < 0.5) { demo.event = null; demo.lastEvent = null; demo.doctorSaveMax = 1; return; }
  const keys = Object.keys(EVENTS).filter(k => k !== demo.lastEvent);
  demo.event = keys[Math.floor(Math.random() * keys.length)];
  demo.lastEvent = demo.event;
  demoApplyEventEffects();
}
function demoStartRound() {
  if (!demo) return;
  // Cupid: ikatan kekasih baru aktif mulai Malam 2 (nerf 2026-12-06).
  if (demo.round >= 2 && demo.pendingLovers) {
    const [a, b] = demo.pendingLovers.map(id => demo.players.find(p => p.id === id));
    if (a && b && a.alive && b.alive) { a.loverId = b.id; b.loverId = a.id; demoAddHistory('cupid', 'Ikatan kekasih aktif', `${a.name} & ${b.name} kini resmi sepasang kekasih.`, `${a.name} dan ${b.name} kini terikat — kalau salah satu mati, yang lain ikut mati.`); }
    demo.pendingLovers = null;
  }
  demo.morning = null; demo.voteTotals = null; demo.votes = {}; demo.userVoted = false; demo.nightStep = null; demo.awaiting = null;
  demo._botsVoted = false; demo.eventAwaitingPick = false;
  // Mode Narator + event manual (ronde > 1): Narator memilih event dulu —
  // mirror server (fase 'event' menunggu pilihan; Lanjut = acak).
  if (demo.narrator && settings.eventMode === 'manual' && demo.round > 1) {
    demo.event = null; demo.plagueId = null; demo.quakeIds = null; demo.dogReveal = null;
    demo.eventAwaitingPick = true;
    demo.phase = 'event'; renderDemo();
    $('event-title').textContent = '🎲 Event Malam Ini';
    $('event-text').textContent = 'Narator memilih event malam ini.';
    $('event-box').classList.remove('hidden');
    demo.lastMsg = '🎲 Narator memilih event malam ini.';
    updateLastMsg();
    const eb = $('btn-event-next');
    if (eb) { eb.classList.remove('hidden'); eb.textContent = '🎲 Acak Event & Lanjut'; eb.onclick = () => { if (!demo) return; demo.eventAwaitingPick = false; demoRollEvent(); demoAddHistory('event', demo.event ? `Event: ${(EVENTS[demo.event] || '').split(' — ')[0]}` : 'Tanpa event', demo.event ? `${EVENTS[demo.event]}` : 'Tidak ada event malam ini.', demo.event ? `Malam ini event ${(EVENTS[demo.event] || '').split(' — ')[0]} diundi acak.` : 'Malam ini tanpa event.'); demo.lastMsg = demo.event ? `🎲 Event malam ini: ${EVENTS[demo.event]}` : `🌙 Malam ${demo.round} — tanpa event.`; demoBeginNightSteps(); }; }
    return;
  }
  demoRollEvent();
  demoAddHistory('event', demo.event ? `Event: ${(EVENTS[demo.event] || '').split(' — ')[0]}` : 'Tanpa event', demo.event ? `${EVENTS[demo.event]}` : (demo.round === 1 ? 'Malam pertama — tanpa event.' : 'Tidak ada event malam ini.'), demo.event ? `Malam ini event ${(EVENTS[demo.event] || '').split(' — ')[0]} diundi acak.` : 'Malam ini tanpa event.');
  demo.lastMsg = demo.event ? `🎲 Event malam ini: ${EVENTS[demo.event]}` : `🌙 Malam ${demo.round} — tanpa event.`;
  if (demo.event) {
    demo.phase = 'event'; renderDemo();
    $('event-title').textContent = '🎲 Event Malam Ini: ' + (EVENTS[demo.event] || '').split(' — ')[0];
    $('event-text').textContent = EVENTS[demo.event] || demo.event;
    $('event-box').classList.remove('hidden');
    $('btn-event-next').textContent = 'Lanjut';
    $('btn-event-next').onclick = () => { if (!demo) return; demoBeginNightSteps(); };
  } else demoBeginNightSteps();
}
function demoBuildNightSteps() {
  const alive = demo.players.filter(p => p.alive);
  const blocked = demo.event === 'badai';
  const steps = [];
  if (demo.round === 1 && alive.some(p => p.role === 'doppel')) steps.push('doppel');
  if (demo.round === 1 && alive.some(p => p.role === 'cupid')) steps.push('cupid');
  if (demo.round === 1 && alive.some(p => p.role === 'lover')) steps.push('lover');
  if (!blocked && demo.event !== 'sunyi' && demo.event !== 'gerhana' && alive.some(p => DEMO_WOLF_ROLES.includes(p.role))) steps.push('werewolf'); // Gerhana: Serigala tidak beraksi (patch #3)
  if (!blocked && demo.event !== 'sunyi' && demo.event !== 'gerhana' && demo.round >= 2 && alive.some(p => p.role === 'alpha' && !p.alphaUsed)) steps.push('alpha'); // Gerhana: Alpha convert diblokir // Alpha baru aktif Malam 2 (nerf 2026-12-06)
  if (!blocked && alive.some(p => p.role === 'mirage' && (demo.round - (p.mirageLastRound || 0) >= 2 || !p.mirageLastRound))) steps.push('mirage'); // Fatamorgana: tiap 2 malam, TANPA batas pemakaian (koreksi user 2026-12-06 — max 2x dihapus)
  if (!blocked && alive.some(p => p.role === 'sorcerer')) steps.push('sorcerer');
  if (!blocked && demo.event !== 'gerhana' && alive.some(p => p.role === 'seer')) steps.push('seer');
  if (!blocked && alive.some(p => p.role === 'investigator')) steps.push('investigator');
  if (!blocked && alive.some(p => p.role === 'blight' && (demo.round - (p.blightLastRound || 0) >= 2 || !p.blightLastRound))) steps.push('blight'); // Wabah tulari tiap 2 malam (nerf 2026-12-06)
  if (!blocked && demo.event !== 'sunyi' && alive.some(p => p.role === 'serial' && (demo.round - (p.skLastRound || 0) >= 2 || !p.skLastRound))) steps.push('serial');
  if (!blocked && alive.some(p => p.role === 'guardian')) steps.push('guardian');
  if (!blocked && alive.some(p => p.role === 'doctor' && (demo.round - (p.doctorLastRound || 0) >= 2 || !p.doctorLastRound))) steps.push('doctor'); // Dokter 1x per 2 malam (nerf 2026-12-06)
  if (!blocked && demo.event !== 'racun' && alive.some(p => p.role === 'witch')) steps.push('witch');
  return steps;
}
function demoUserHasNightStep(steps) {
  if (!demo.me.alive) return false;
  // Werewolf: SEMUA serigala hidup ikut voting pack, bukan cuma serigala pertama.
  return steps.some(s => s === 'werewolf' ? DEMO_WOLF_ROLES.includes(demo.me.role) : demoStepActor(s) === demo.me);
}
function demoStepActor(step) {
  const alive = demo.players.filter(p => p.alive);
  if (step === 'werewolf') return alive.find(p => DEMO_WOLF_ROLES.includes(p.role)) || null;
  if (step === 'alpha') return alive.find(p => p.role === 'alpha' && !p.alphaUsed) || null;
  return alive.find(p => p.role === step) || null;
}
function demoStepActorId(step) { const a = demoStepActor(step); return a ? a.id : null; }
function demoBeginNightSteps() {
  if (!demo) return;
  demo.phase = 'night';
  demo.night = { wolfChoice: [], doctorChoice: [], doctorSave: [], doctorVictims: [], guardianChoice: null, witchHeal: false, witchRevive: null, witchSacrifice: null, witchPoison: null, alphaChoice: null, cupidChoice: [], loverChoice: [], doppelChoice: null, mirageActive: false, sorcererChoice: null, investigatorChoice: null, serialChoice: [], blightInfect: null, seerChoice: null };
  demo.nightSteps = demoBuildNightSteps(); demo.nightStepIndex = 0; demo.nightStep = null; demo.awaiting = null;
  demo.wolfPicks = []; demo.doctorPicks = []; demo.cupidPicks = [];
  demo.wolfVotes = {}; demo.wolfTally = null; demo.wolfRunoff = null;
  // Narator tidak punya aksi malam: bot langsung jalan, Narator mengawasi
  // dari Panel Narator (bukan dari kartu tunggu "tidak ada aksi").
  if (demo.narrator) { demoNextNightStep(); return; }
  if (!demoUserHasNightStep(demo.nightSteps)) {
    renderDemo();
    demoShowWait(demo.me.alive ? 'Kamu tidak ada aksi malam ini' : 'Kamu sudah mati — mode penonton', demo.me.alive ? 'Peranmu tidak punya aksi malam. Bot akan beraksi malam ini, tekan Lanjut kalau sudah siap.' : 'Kamu sekarang penonton. Bot akan beraksi malam ini, tekan Lanjut untuk melihat hasilnya.', () => demoNextNightStep());
    return;
  }
  demoNextNightStep();
}
// Skip giliran bot yang SEDANG tampil — STATELESS, tidak memakai closure
// idx/gen dari giliran lama. Tombol Skip di kartu giliran memakai fungsi
// ini, supaya selalu bisa memajukan giliran bot yang tampil, walau
// kartunya di-render ulang atau gilirannya berubah (mis. peran user
// berganti di tengah malam). Kalau giliran yang tampil adalah giliran
// user sendiri, jangan skip — user harus memilih.
function demoSkipBotTurn() {
  if (!demo || demo.phase !== 'night' || !demo.nightStep) return false;
  const actor = demoStepActor(demo.nightStep);
  if (actor && actor.id === 'me') return false;
  clearTimeout(demo.botTurnTimeout); clearInterval(demo.turnInt);
  demo.awaiting = null;
  demoBotStep(demo.nightStep);
  return true;
}
function demoNextNightStep() {
  if (!demo || demo.phase !== 'night') return;
  if (demo.nightStepIndex >= demo.nightSteps.length) { demoResolveNight(); return; }
  const step = demo.nightSteps[demo.nightStepIndex];
  const actor = demoStepActor(step);
  if (!actor) { demo.nightStepIndex++; demoNextNightStep(); return; }
  demo.nightStep = step;
  // Langkah Werewolf di demo: kalau user adalah serigala hidup, ini
  // giliran user — bot serigala sudah memberi vote duluan (tally tampil
  // di panel pack), user tinggal vote lalu Konfirmasi.
  if (step === 'werewolf' && demo.me.alive && DEMO_WOLF_ROLES.includes(demo.me.role)) {
    demo.awaiting = step;
    demo.wolfPicks = [];
    demoBotWolfVotes();
    renderDemo();
    return;
  }
  if (actor.id === 'me') {
    demo.awaiting = step;
    if (step === 'werewolf') demo.wolfPicks = [];
    if (step === 'doctor') demo.doctorPicks = [];
    if (step === 'cupid') demo.cupidPicks = [];
    renderDemo();
    return;
  }
  // Giliran bot: durasi JUJUR mengikuti timer setting Room
  // (min(setting, 6 dtk), minimal 3 dtk) supaya user sempat membaca
  // giliran yang sedang berjalan — bukan melesat 0,9 detik. Ada tombol
  // Lanjut / Skip di kartu giliran kalau user tidak mau menunggu.
  const { cfg, dur } = demoBotTurnDuration(step);
  demo.turnCfgSec = cfg; demo.turnDurSec = dur; demo.turnEndsAt = Date.now() + dur * 1000;
  demo.awaiting = null;
  renderDemo();
  demoStartTurnCountdown();
  const gen = demo._gen, idx = demo.nightStepIndex;
  demo.botTurnTimeout = setTimeout(() => { if (!demo || demo._gen !== gen || demo.phase !== 'night' || demo.nightStepIndex !== idx) return; demoBotStep(step); }, dur * 1000);
  const skip = $('btn-turn-skip');
  if (skip) skip.onclick = () => demoSkipBotTurn();
}
// ---- Voting pack Werewolf (demo): mayoritas menang ----
// Bot serigala memberi vote acak saat langkah Werewolf dimulai; vote user
// dicatat lewat demoApplyNightPick. Tally hanya terlihat oleh tim Werewolf.
function demoBotWolfVotes() {
  const alive = demo.players.filter(p => p.alive);
  const nonWolf = alive.filter(p => !DEMO_WOLF_ROLES.includes(p.role) && !DEMO_WOLF_TEAM.includes(p.role));
  const need = (demo.event === 'bulan_purnama' || demo.enraged) ? 2 : 1;
  demo.wolfVotes = demo.wolfVotes || {};
  for (const w of alive.filter(p => DEMO_WOLF_ROLES.includes(p.role) && p.bot)) {
    demo.wolfVotes[w.id] = shuffle([...nonWolf]).slice(0, need).map(p => p.id);
  }
  demoUpdateWolfTally();
}
function demoUpdateWolfTally() {
  const ro = demo.wolfRunoff || null;
  const votes = ro ? (ro.votes || {}) : (demo.wolfVotes || {});
  const counts = {};
  for (const ids of Object.values(votes)) for (const id of ids) counts[id] = (counts[id] || 0) + 1;
  const total = demo.players.filter(p => p.alive && DEMO_WOLF_ROLES.includes(p.role)).length;
  demo.wolfTally = { counts, votedCount: Object.keys(votes).length, total, need: ro ? 1 : (demo.event === 'bulan_purnama' || demo.enraged) ? 2 : 1,
    runoff: !!ro, runoffCandidates: ro ? ro.candidates.map(id => ({ id, name: (demo.players.find(p => p.id === id) || {}).name || id })) : null };
}

// ---- Kontrol Narator di Demo (lokal, mirror server/server.js) ----
// Naskah tiap fase — teks sama dengan NARRATION di server.
const DEMO_NARRATION = {
  lobby: 'Selamat datang di desa! Semua pemain sudah berkumpul — Narator akan membagikan peran.',
  room: 'Peran akan segera dibagikan. Semua pemain tekan Siap, lalu balik kartumu sendiri.',
  reveal: 'Peran sudah dibagikan. Hafalkan peranmu, jangan sampai ketahuan tetanggamu.',
  event: 'Malam ini ada event spesial. Narator memilih event malam ini.',
  night_cupid: 'Malam telah tiba. Cupid, bangunlah dan jodohkan dua hati dalam gelap.',
  night_werewolf: 'Malam telah tiba, para Serigala bangunlah dan pilih mangsamu. Voting pack — suara terbanyak yang menang.',
  night_alpha: 'Alpha mengintai dalam gelap. Sekali sepanjang game, dia bisa mengubah seorang warga.',
  night_doppel: 'Malam pertama. Peniru memilih seseorang untuk ditiru dalam gelap.',
  night_lover: 'Malam pertama. Kekasih memilih seseorang untuk dijadikan pasangan.',
  night_witch: 'Penyihir meracik ramuannya dalam diam. Ramuan bangkit untuk yang mati, racun untuk membunuh.',
  night_seer: 'Peramal menerawang dalam gelap. Satu nama dibisikkan — kubunya Pihak Baik, Pihak Jahat, atau Netral?',
  night_doctor: 'Dokter menerima bisikan daftar korban malam ini. Satu nama bisa dia selamatkan.',
  night_guardian: 'Penjaga berjaga malam ini. Satu nyawa bisa dia lindungi dari serangan.',
  night_mirage: 'Malam terasa aneh… sesuatu bergerak dalam gelap.',
  night_sorcerer: 'Penyihir Jahat mencari dalam gelap — siapa di antara kalian yang Peramal?',
  night_investigator: 'Penyelidik mengunjungi sebuah rumah malam ini, mencari petunjuk.',
  night_serial: 'Seseorang bergerak dalam gelap… Pembunuh Berantai memilih mangsanya.',
  night_blight: 'Wabah merayap dalam diam — satu lagi terinfeksi malam ini.',
  morning: 'Fajar menyingsing… ada yang tidak bangun pagi ini. Desa berkumpul dan mendengarkan kabar semalam.',
  discussion: 'Siang hari. Desa berdiskusi — siapa yang mencurigakan semalam? Bicaralah sebelum voting.',
  voting: 'Waktunya voting. Tunjuk siapa yang kalian curigai sebagai Serigala — atau pilih Skip kalau desa belum yakin.',
  defense: 'Kandidat terpilih diberi kesempatan membela diri. Dengarkan baik-baik sebelum desa memutuskan.',
  execution: 'Desa memutuskan: Gantung atau Selamatkan? Suara terbanyak yang menentukan.',
  runoff: 'Voting seri! Desa voting ulang — pilih di antara kandidat yang seri. Kandidat yang seri tidak ikut memilih.',
  tally: 'Suara sedang dihitung. Siapa yang akan dikeluarkan desa hari ini?',
  ended: 'Game selesai. Narator mengumumkan pemenangnya.',
};
function demoNarrScript() {
  if (!demo) return '';
  if (demo.phase === 'night' && demo.nightStep) return DEMO_NARRATION['night_' + demo.nightStep] || DEMO_NARRATION.night_werewolf;
  return DEMO_NARRATION[demo.phase] || 'Narator memandu game.';
}
// Narator memilih event (mode manual): terapkan efeknya lalu mulai malam.
function demoNarratorPickEvent(key) {
  if (!demo || !demo.narrator || demo.phase !== 'event' || !demo.eventAwaitingPick) return;
  demo.eventAwaitingPick = false;
  if (key && key !== 'none' && EVENTS[key]) { demo.event = key; demoApplyEventEffects(); }
  else demo.event = null;
  demo.lastEvent = demo.event; // manual boleh mengulang; lastEvent hanya untuk undian acak berikutnya
  demoAddHistory('event', demo.event ? `Event: ${(EVENTS[demo.event] || '').split(' — ')[0]}` : 'Tanpa event', demo.event ? `${EVENTS[demo.event]} (dipilih Narator).` : 'Narator memilih tanpa event.', demo.event ? `Malam ini Narator memilih event ${(EVENTS[demo.event] || '').split(' — ')[0]}.` : 'Malam ini Narator memilih tanpa event.');
  demo.lastMsg = demo.event ? `🎲 Event malam ini: ${EVENTS[demo.event]}` : `🌙 Malam ${demo.round} — tanpa event (Narator memilih tanpa event).`;
  renderDemo();
  demoBeginNightSteps();
}
// Tombol Lanjut di Panel Narator (demo): memajukan fase yang sedang
// berjalan dengan memanggil aksi demo-nya LANGSUNG — bukan dengan mengklik
// tombol Lanjut lain yang tampil di kartu (tombol-tombol itu disembunyikan
// di mode Narator, lihat demoShowWait / demoAfterNightDeaths /
// demoStartDiscussion), supaya selalu ada SATU tombol maju per langkah.
function demoNarratorNext() {
  if (!demo || !demo.narrator || demo.phase === 'ended') return;
  if (demo.phase === 'event') {
    if (demo.eventAwaitingPick) { demo.eventAwaitingPick = false; demoRollEvent(); demoAddHistory('event', demo.event ? `Event: ${(EVENTS[demo.event] || '').split(' — ')[0]}` : 'Tanpa event', demo.event ? `${EVENTS[demo.event]}` : 'Tidak ada event malam ini.', demo.event ? `Malam ini event ${(EVENTS[demo.event] || '').split(' — ')[0]} diundi acak.` : 'Malam ini tanpa event.'); demo.lastMsg = demo.event ? `🎲 Event malam ini: ${EVENTS[demo.event]}` : `🌙 Malam ${demo.round} — tanpa event.`; demoBeginNightSteps(); return; }
    demoBeginNightSteps(); return;
  }
  if (demo.phase === 'night') { demoSkipBotTurn(); return; }
  if (demo.phase === 'morning') {
    if (!$('dawn-box').classList.contains('hidden')) { if (demo._finishDawn) demo._finishDawn(); return; }
    demoStartDiscussion(); return;
  }
  if (demo.phase === 'discussion') { demoStartVoting(); return; }
  if (demo.phase === 'voting') { demoNarratorForceVoteTally(); return; }
  if (demo.phase === 'runoff') { demoBotsRunoffAndTally(); return; }
  if (demo.phase === 'defense') { demoStartExecution(); return; }
  if (demo.phase === 'execution') { demoBotsExecutionAndTally(); return; }
  if (demo.phase === 'veto') { demoMayorVeto(Math.random() < 0.7); return; }
  if (demo.phase === 'tally') { demoNextRound(); return; }
}
// Voting di demo Narator: Narator tidak vote — bot langsung voting + tally.
function demoNarratorForceVoteTally() {
  if (!demo || !demo.narrator) return;
  if (demo.phase === 'runoff') { demoBotsRunoffAndTally(); return; }
  if (demo.phase !== 'voting') return;
  demoBotsVoteAndTally();
}
// Hitung pemenang mayoritas dari demo.wolfVotes. Patch #2: seri dan
// pack > 2 -> voting ulang pack di antara target seri; masih seri ->
// diundi acak. Pack <= 2 langsung diundi. Narator TIDAK memutuskan.
function demoPackVoterCount() { return demo.players.filter(p => p.alive && DEMO_WOLF_ROLES.includes(p.role)).length; }
function demoWolfName(id) { const pl = demo.players.find(x => x.id === id); return pl ? pl.name : id; }
function demoFinishWolfChoice(winners, detail, tallyDetail, note) {
  demo.night.wolfChoice = winners; demo.wolfRunoff = null;
  demoAddHistory('wolf', 'Vote Serigala', `${detail} — Tally: ${tallyDetail} — korban: ${winners.map(demoWolfName).join(', ')}.${note ? ' ' + note : ''}`, `Para serigala sepakat memangsa ${winners.map(demoWolfName).join(' dan ')}.`);
  demoUpdateWolfTally();
  return 'done';
}
function demoBotWolfRunoffVotes() {
  const ro = demo.wolfRunoff; if (!ro) return;
  for (const w of demo.players.filter(p => p.alive && p.bot && DEMO_WOLF_ROLES.includes(p.role))) {
    if (!ro.votes[w.id]) ro.votes[w.id] = [ro.candidates[Math.floor(Math.random() * ro.candidates.length)]];
  }
  demoUpdateWolfTally();
}
function demoStartWolfRunoff(candidates, pick, fixedWinners, detail, tallyDetail) {
  demo.wolfRunoff = { candidates: candidates.slice(), votes: {}, pick: pick || 1, fixedWinners: (fixedWinners || []).slice() };
  const names = candidates.map(demoWolfName).join(', ');
  demoSay('Sistem', 'Malam terasa tegang — sesuatu bergerak dalam gelap…'); // nama target hanya untuk pack + History Narator
  demoAddHistory('wolf', 'Vote Serigala seri — voting ulang', `${detail} — Tally: ${tallyDetail} — seri antara ${names}, pack voting ulang.`, `Vote pack seri antara ${names} — para serigala voting ulang.`);
  demoBotWolfRunoffVotes();
  // User serigala yang hidup: tunggu vote voting ulangnya. Selain itu
  // bot sudah semua vote, langsung hitung — tidak menggantung.
  const userIsVotingWolf = !demo.narrator && demo.me.alive && DEMO_WOLF_ROLES.includes(demo.me.role);
  if (!userIsVotingWolf) return demoFinalizeWolfRunoff();
  demoUpdateWolfTally();
  return 'runoff';
}
function demoFinalizeWolfRunoff() {
  const ro = demo.wolfRunoff;
  if (!ro) return demoFinalizeWolfVote();
  const counts = {};
  for (const ids of Object.values(ro.votes || {})) for (const id of ids) if (ro.candidates.includes(id)) counts[id] = (counts[id] || 0) + 1;
  const entries = ro.candidates.map(id => [id, counts[id] || 0]).sort((a, b) => b[1] - a[1]);
  const voteDetail = Object.entries(ro.votes || {}).map(([voter, ids]) => `${demoWolfName(voter)} → ${ids.map(demoWolfName).join(', ') || 'lewati'}`).join(' • ') || 'tidak ada vote voting ulang';
  const tallyDetail = entries.map(([id, c]) => `${demoWolfName(id)} ${c}`).join(' • ');
  const pick = ro.pick || 1;
  const chosen = [];
  let i = 0;
  while (chosen.length < pick && i < entries.length) {
    const score = entries[i][1];
    const group = entries.filter(([, c]) => c === score).map(([id]) => id).filter(id => !chosen.includes(id));
    const slots = pick - chosen.length;
    if (group.length <= slots) { chosen.push(...group); i += group.length; }
    else {
      const drawn = shuffle(group.slice()).slice(0, slots);
      chosen.push(...drawn);
      return demoFinishWolfChoice((ro.fixedWinners || []).concat(chosen), `Voting ulang: ${voteDetail}`, tallyDetail, `Voting ulang masih seri antara ${group.map(demoWolfName).join(', ')} — diundi: ${drawn.map(demoWolfName).join(', ')}.`);
    }
  }
  return demoFinishWolfChoice((ro.fixedWinners || []).concat(chosen), `Voting ulang: ${voteDetail}`, tallyDetail, 'Hasil voting ulang pack.');
}
function demoFinalizeWolfVote() {
  if (demo.wolfRunoff) return demoFinalizeWolfRunoff();
  const n = demo.night;
  const need = (demo.event === 'bulan_purnama' || demo.enraged) ? 2 : 1;
  const counts = {};
  for (const ids of Object.values(demo.wolfVotes || {})) for (const id of ids) counts[id] = (counts[id] || 0) + 1;
  const entries = Object.entries(counts).sort((a, b) => b[1] - a[1]);
  if (!entries.length) { n.wolfChoice = []; demoAddHistory('wolf', 'Vote Serigala', 'Pack tidak memilih korban malam ini.', 'Para serigala tidak memilih mangsa malam ini.'); return 'done'; }
  const voteDetail = Object.entries(demo.wolfVotes || {}).map(([voter, ids]) => `${demoWolfName(voter)} → ${ids.map(demoWolfName).join(', ') || 'lewati'}`).join(' • ');
  const tallyDetail = entries.map(([id, c]) => `${demoWolfName(id)} ${c}`).join(' • ');
  const canRunoff = demoPackVoterCount() > 2;
  const top = entries[0][1];
  const tiedTop = entries.filter(([, c]) => c === top).map(([id]) => id);
  if (need === 1) {
    if (tiedTop.length === 1) return demoFinishWolfChoice([tiedTop[0]], voteDetail, tallyDetail);
    if (canRunoff) return demoStartWolfRunoff(tiedTop, 1, [], voteDetail, tallyDetail);
    const picked = tiedTop[Math.floor(Math.random() * tiedTop.length)];
    return demoFinishWolfChoice([picked], voteDetail, tallyDetail, `Seri diundi (pack <= 2), yang dimakan: ${demoWolfName(picked)}.`);
  }
  if (tiedTop.length === 2) return demoFinishWolfChoice(tiedTop.slice(), voteDetail, tallyDetail);
  if (tiedTop.length > 2) {
    if (canRunoff) return demoStartWolfRunoff(tiedTop, 2, [], voteDetail, tallyDetail);
    return demoFinishWolfChoice(shuffle(tiedTop.slice()).slice(0, 2), voteDetail, tallyDetail, 'Seri diundi (pack <= 2).');
  }
  const first = tiedTop[0];
  const rest = entries.filter(([id]) => id !== first);
  if (!rest.length) return demoFinishWolfChoice([first], voteDetail, tallyDetail);
  const second = rest[0][1];
  const tiedSecond = rest.filter(([, c]) => c === second).map(([id]) => id);
  if (tiedSecond.length === 1) return demoFinishWolfChoice([first, tiedSecond[0]], voteDetail, tallyDetail);
  if (canRunoff) return demoStartWolfRunoff(tiedSecond, 1, [first], voteDetail, tallyDetail);
  const picked = tiedSecond[Math.floor(Math.random() * tiedSecond.length)];
  return demoFinishWolfChoice([first, picked], voteDetail, tallyDetail, `Seri korban kedua diundi (pack <= 2): ${demoWolfName(picked)}.`);
}
function demoBotStep(step) {
  if (!demo) return;
  const n = demo.night;
  const alive = demo.players.filter(p => p.alive);
  const nonWolf = alive.filter(p => !DEMO_WOLF_TEAM.includes(p.role));
  const pname = id => (demo.players.find(p => p.id === id) || {}).name || id;
  const need = (demo.event === 'bulan_purnama' || demo.enraged) ? 2 : 1;
  if (step === 'doppel') {
    const actor = alive.find(p => p.role === 'doppel');
    if (actor) { const cands = alive.filter(p => p.id !== actor.id); const t = cands[Math.floor(Math.random() * cands.length)]; if (t) { n.doppelChoice = t.id; actor.copyTargetId = t.id; demoAddHistory('doppel', 'Peniru memilih target', `${actor.name} memilih meniru ${t.name}. Kalau ${t.name} mati, ${actor.name} berubah jadi perannya setelah hidup 1 malam lagi.`, `Peniru diam-diam memilih ${t.name} untuk ditiru.`); } }
  } else if (step === 'lover') {
    const actor = alive.find(p => p.role === 'lover');
    if (actor) { const cands = alive.filter(p => p.id !== actor.id); const t = cands[Math.floor(Math.random() * cands.length)]; if (t) { n.loverChoice = [actor.id, t.id]; demoAddHistory('lover', 'Lover memilih pasangan', `${actor.name} memilih ${t.name} sebagai pasangan. Kalau salah satu mati, yang lain ikut mati.`, `${actor.name} memilih ${t.name} sebagai pasangan hidupnya.`); } }
  } else if (step === 'werewolf') {
    demo.wolfVotes = {};
    for (const w of alive.filter(p => DEMO_WOLF_ROLES.includes(p.role))) {
      demo.wolfVotes[w.id] = shuffle([...nonWolf]).slice(0, need).map(p => p.id);
    }
    demoUpdateWolfTally();
    demoFinalizeWolfVote();
  } else if (step === 'alpha') {
    const actor = alive.find(p => p.role === 'alpha');
    if (actor && Math.random() < 0.5 && nonWolf.length) { n.alphaChoice = nonWolf[Math.floor(Math.random() * nonWolf.length)].id; actor.alphaUsed = true; const tn = pname(n.alphaChoice); demoAddHistory('alpha', 'Alpha mengubah warga', `${tn} diubah jadi Serigala.`, `Alpha mengubah ${tn} menjadi Serigala dalam gelap.`); }
  } else if (step === 'mirage') {
    // Fatamorgana global: bot kadang mengaktifkan pembalikan SEMUA terawangan malam ini.
    const actor = alive.find(p => p.role === 'mirage');
    if (actor && Math.random() < 0.5) { n.mirageActive = true; actor.mirageLastRound = demo.round; demoAddHistory('mirage', 'Fatamorgana mengaktifkan pembalikan', 'Fatamorgana membalik SEMUA hasil terawangan Peramal malam ini.', 'Fatamorgana membalik cermin malam — semua terawangan Peramal malam ini terbalik.'); }
  } else if (step === 'sorcerer') {
    const actor = alive.find(p => p.role === 'sorcerer');
    if (actor) { const cands = alive.filter(p => p.id !== actor.id); const t = cands[Math.floor(Math.random() * cands.length)]; if (t) { n.sorcererChoice = t.id; demoAddHistory('sorcerer', 'Penyihir Jahat mencari Peramal', `${t.name} — ${t.role === 'seer' ? 'Peramal!' : 'bukan Peramal'}.`, `Penyihir Jahat memeriksa ${t.name} — ${t.role === 'seer' ? 'dia Peramal!' : 'bukan dia Peramal-nya.'}`); } }
  } else if (step === 'seer') {
    const seer = alive.find(p => p.role === 'seer');
    if (seer) { const cands = alive.filter(p => p.id !== seer.id); const max = demo.event === 'bintang' ? 2 : 1; const picks = shuffle([...cands]).slice(0, max); if (picks.length) { n.seerChoice = picks[0].id; const res = picks.map(t => { let f = demoFactionOf(t); if (demo.event === 'darah') f = 'unclear'; else if (n.mirageActive && (f === 'good' || f === 'bad')) f = f === 'good' ? 'bad' : 'good'; return `${t.name} — ${FACTION_LABEL[f]}${f === 'unclear' ? ' (Bulan Darah)' : ''}`; }).join(' • '); demoAddHistory('seer', 'Peramal menerawang', res, `Peramal menerawang ${picks.map(t => t.name).join(' dan ')}.`); } }
  } else if (step === 'investigator') {
    const actor = alive.find(p => p.role === 'investigator');
    if (actor) { const cands = alive.filter(p => p.id !== actor.id); const t = cands[Math.floor(Math.random() * cands.length)]; if (t) { n.investigatorChoice = t.id; let clue; if (t.role === 'werewolf' || t.role === 'alpha' || t.role === 'serial') clue = 'tidak menemukan apa-apa'; else { const f = demoFactionOf(t); clue = f === 'good' ? '🕯️ Lilin desa — pemilik rumah dari kubu Pihak Baik' : f === 'bad' ? '🗡️ Belati hitam — pemilik rumah dari kubu Pihak Jahat' : '🎭 Topeng — pemilik rumah dari kubu Netral'; } demoAddHistory('investigator', 'Penyelidik mengunjungi rumah', `${t.name}: ${clue}.`, `Penyelidik mengunjungi rumah ${t.name} — ${clue}.`); } }
  } else if (step === 'serial') {
    const actor = alive.find(p => p.role === 'serial');
    if (actor) { const needSk = demoFinalRampage() ? 2 : 1; const cands = alive.filter(p => p.id !== actor.id); const picks = shuffle([...cands]).slice(0, needSk); if (picks.length) { n.serialChoice = picks.map(p => p.id); actor.skLastRound = demo.round; demoAddHistory('serial', 'Pembunuh Berantai membunuh', `Pembunuh Berantai membunuh ${picks.map(p => p.name).join(' dan ')}.${needSk === 2 ? ' (Final Rampage)' : ''}`, `Pembunuh Berantai bergerak dalam gelap — ${picks.map(p => p.name).join(' dan ')} jadi mangsa.`); } }
  } else if (step === 'doctor') {
    const docActor = alive.find(p => p.role === 'doctor');
    const victims = [...new Set([...(n.wolfChoice || []), ...(n.serialChoice || [])])].filter(id => { const pl = demo.players.find(p => p.id === id); return pl && pl.alive && id !== n.guardianChoice; });
    if (docActor && victims.length) docActor.doctorLastRound = demo.round; // daftar kosong = cooldown tidak terpakai
    const max = demo.doctorSaveMax || 1;
    n.doctorSave = shuffle([...victims]).slice(0, max);
    n.doctorChoice = n.doctorSave;
    const dn = n.doctorSave.map(id => pname(id)).join(', ');
    demoAddHistory('doctor', 'Dokter menyelamatkan', dn || 'Tidak menyelamatkan siapa-siapa.', dn ? `Dokter menyelamatkan ${dn} dari daftar korban.` : 'Dokter tidak menyelamatkan siapa pun malam ini.');
  } else if (step === 'guardian') {
    const actor = alive.find(p => p.role === 'guardian');
    if (actor) { const cands = alive.filter(p => p.id !== actor.guardianLastTarget); const pool = cands.length ? cands : alive; const t = pool[Math.floor(Math.random() * pool.length)]; if (t) { n.guardianChoice = t.id; actor.guardianLastTarget = t.id; demoAddHistory('guardian', 'Penjaga melindungi', `Penjaga melindungi ${t.name} malam ini.`, `Penjaga berjaga di depan rumah ${t.name} malam ini.`); } }
  } else if (step === 'witch') {
    const witch = alive.find(p => p.role === 'witch');
    if (witch && witch.potions) {
      const dead = demo.players.filter(p => !p.alive && p.role !== 'seer' && (demo.round - (p.deathRound == null ? demo.round : p.deathRound)) <= 3); // Witch tidak bisa bangkitkan Peramal / yang mati >3 ronde lalu (nerf 2026-12-06)
      if (dead.length && witch.potions.revive > 0 && Math.random() < 0.5) { const t = dead[Math.floor(Math.random() * dead.length)]; n.witchRevive = t.id; witch.potions.revive--; demoAddHistory('witch', 'Penyihir membangkitkan', `Bangkitkan ${t.name}.`, `Penyihir membangkitkan ${t.name} dari kematian.`); }
      else if (witch.potions.sacrifice > 0 && dead.length && Math.random() < 0.3) { const t = dead[Math.floor(Math.random() * dead.length)]; n.witchSacrifice = t.id; witch.potions.sacrifice--; demoAddHistory('witch', 'Penyihir tukar nyawa', `Tukar nyawa: ${t.name} bangkit, Penyihir mati.`, `Penyihir mengorbankan nyawanya untuk membangkitkan ${t.name}.`); }
      else if (witch.potions.poison > 0 && Math.random() < 0.2 && nonWolf.length) { n.witchPoison = nonWolf[Math.floor(Math.random() * nonWolf.length)].id; witch.potions.poison--; const tn = pname(n.witchPoison); demoAddHistory('witch', 'Penyihir meracik ramuan', `Racun ke ${tn}.`, `Penyihir meracuni ${tn} dalam diam.`); }
    }
  } else if (step === 'blight') {
    const actor = alive.find(p => p.role === 'blight');
    if (actor) { const cands = alive.filter(p => p.id !== actor.id); const t = cands[Math.floor(Math.random() * cands.length)]; if (t) { n.blightInfect = t.id; actor.blightLastRound = demo.round; demoAddHistory('blight', 'Wabah menulari', `Wabah menulari ${t.name}.`, `Wabah menulari ${t.name} dalam diam.`); } }
  } else if (step === 'cupid') {
    n.cupidChoice = shuffle([...alive]).slice(0, 2).map(p => p.id);
    const cn = n.cupidChoice.map(id => pname(id)).join(' & ');
    demoAddHistory('cupid', 'Cupid menjodohkan', `${cn} jadi sepasang kekasih.`, `Cupid diam-diam menjodohkan ${cn} — dua hati kini terikat.`);
  }
  demo.nightStepIndex++;
  demoNextNightStep();
}
function demoPickNight(targetId, step) {
  if (!demo || demo.phase !== 'night' || demo.awaiting !== step) return;
  const n = demo.night;
  const target = targetId ? demo.players.find(p => p.id === targetId) : null;
  if (step === 'doppel') {
    if (!targetId) { n.doppelChoice = null; }
    else {
      if (!target || !target.alive || target.id === 'me') return;
      n.doppelChoice = targetId; demo.me.copyTargetId = targetId;
      demoAddHistory('doppel', 'Peniru memilih target', `Kamu memilih meniru ${target.name}. Kalau ${target.name} mati, kamu berubah jadi perannya setelah hidup 1 malam lagi.`, `Peniru diam-diam memilih ${target.name} untuk ditiru.`);
    }
  } else if (step === 'lover') {
    if (!targetId) { n.loverChoice = []; }
    else {
      if (!target || !target.alive || target.id === 'me') return;
      n.loverChoice = ['me', targetId];
      demoAddHistory('lover', 'Lover memilih pasangan', `Kamu memilih ${target.name} sebagai pasangan. Kalau salah satu mati, yang lain ikut mati.`, `Kamu memilih ${target.name} sebagai pasangan hidupmu.`);
    }
  } else if (step === 'werewolf') {
    if (demo.wolfRunoff) {
      if (!targetId) { demo.wolfRunoff.votes['me'] = []; demoFinalizeWolfRunoff(); }
      else {
        if (!demo.wolfRunoff.candidates.includes(targetId)) { err('Voting ulang hanya boleh memilih target yang seri.'); return; }
        demo.wolfRunoff.votes['me'] = [targetId];
        demoFinalizeWolfRunoff();
      }
    } else if (!targetId) { demo.wolfVotes = demo.wolfVotes || {}; demo.wolfVotes['me'] = []; demoBotWolfVotes(); const r = demoFinalizeWolfVote(); if (r === 'runoff') { err(''); renderDemo(); return; } }
    else {
      if (!target || !target.alive) return;
      if (DEMO_WOLF_TEAM.includes(target.role)) { err('Tidak bisa menyerang sesama tim Serigala.'); return; }
      demo.wolfVotes = demo.wolfVotes || {};
      demo.wolfVotes['me'] = [targetId];
      demoBotWolfVotes();
      const r = demoFinalizeWolfVote();
      if (r === 'runoff') { err(''); renderDemo(); return; }
    }
  } else if (step === 'mirage') {
    // Global: aktifkan pembalikan untuk SEMUA terawangan Peramal malam ini.
    // Tanpa target, tanpa batas pemakaian — hanya cooldown tiap 2 malam.
    if (!targetId) { n.mirageActive = false; }
    else {
      n.mirageActive = true; demo.me.mirageLastRound = demo.round;
      demoAddHistory('mirage', 'Fatamorgana mengaktifkan pembalikan', 'Kamu membalik SEMUA hasil terawangan Peramal malam ini.', 'Fatamorgana membalik cermin malam — semua terawangan Peramal malam ini terbalik.');
    }
  } else if (step === 'sorcerer') {
    if (!targetId) { n.sorcererChoice = null; }
    else {
      if (!target || !target.alive) return;
      n.sorcererChoice = targetId;
      // Peran SAAT INI: Apseer yang belum naik pangkat = Non-Seer;
      // yang sudah jadi Peramal = Seer.
      const isSeer = target.role === 'seer';
      sorcererChecks[targetId] = { name: target.name, isSeer };
      demoSay('Sistem', `Hasil cek Penyihir Jahat: ${target.name} — ${isSeer ? 'PERAMAL!' : 'bukan Peramal'}.`);
      demoAddHistory('sorcerer', 'Penyihir Jahat mencari Peramal', `${target.name} — ${isSeer ? 'Peramal!' : 'bukan Peramal'}.`, `Penyihir Jahat memeriksa ${target.name} — ${isSeer ? 'dia Peramal!' : 'bukan dia Peramal-nya.'}`);
    }
  } else if (step === 'seer') {
    if (!targetId) { n.seerChoice = null; }
    else {
      if (!target || !target.alive) return;
      n.seerChoice = targetId;
      let f = demoFactionOf(target);
      if (demo.event === 'darah') f = 'unclear'; // Bulan Darah: tidak jelas (patch #3)
      else if (n.mirageActive && (f === 'good' || f === 'bad')) f = f === 'good' ? 'bad' : 'good';
      demo.seerChecks = demo.seerChecks || {};
      demo.seerChecks[targetId] = { name: target.name, faction: f, isWolf: f === 'bad', isMayor: f === 'Mayor', role: target.role, roleName: ROLES[target.role] };
      seerChecks[targetId] = { name: target.name, faction: f, isWolf: f === 'bad', isMayor: f === 'Mayor', role: target.role, roleName: ROLES[target.role] };
      demoSay('Sistem', `Hasil cek Peramal: ${target.name} — ${FACTION_LABEL[f]}.`);
      demoAddHistory('seer', 'Peramal menerawang', `${target.name} — ${FACTION_LABEL[f]}.`, `Peramal menerawang ${target.name} — ternyata ${FACTION_LABEL[f]}!`);
    }
  } else if (step === 'investigator') {
    if (!targetId) { n.investigatorChoice = null; }
    else {
      if (!target || !target.alive || target.id === 'me') return;
      n.investigatorChoice = targetId;
      let clue;
      if (target.role === 'werewolf' || target.role === 'alpha' || target.role === 'serial') clue = 'tidak menemukan apa-apa';
      else { const f = demoFactionOf(target); clue = f === 'good' ? '🕯️ Lilin desa — pemilik rumah dari kubu Pihak Baik' : f === 'bad' ? '🗡️ Belati hitam — pemilik rumah dari kubu Pihak Jahat' : '🎭 Topeng — pemilik rumah dari kubu Netral'; }
      investigatorChecks[targetId] = { name: target.name, clue };
      demoSay('Sistem', `Penyelidik mengunjungi rumah ${target.name}: ${clue}.`);
      demoAddHistory('investigator', 'Penyelidik mengunjungi rumah', `${target.name}: ${clue}.`, `Penyelidik mengunjungi rumah ${target.name} — ${clue}.`);
    }
  } else if (step === 'serial') {
    if (!targetId) { n.serialChoice = []; }
    else {
      if (!target || !target.alive || target.id === 'me') return;
      n.serialChoice = [targetId]; demo.me.skLastRound = demo.round;
      demoAddHistory('serial', 'Pembunuh Berantai membunuh', `Kamu membunuh ${target.name}.${demoFinalRampage() ? ' (Final Rampage)' : ''}`, `Pembunuh Berantai bergerak dalam gelap — ${target.name} jadi mangsa.`);
    }
  } else if (step === 'doctor') {
    if (!targetId) { n.doctorSave = []; n.doctorChoice = []; const dv = [...new Set([...(n.wolfChoice || []), ...(n.serialChoice || [])])].filter(id => id !== n.guardianChoice); if (dv.length) demo.me.doctorLastRound = demo.round; }
    else {
      if (!target || !target.alive) return;
      const victims = [...new Set([...(n.wolfChoice || []), ...(n.serialChoice || [])])].filter(id => id !== n.guardianChoice);
      if (victims.length && !victims.includes(targetId)) { err('Hanya bisa menyelamatkan nama dari daftar korban malam ini.'); return; }
      const maxPick = demo.doctorSaveMax || 1;
      if (demo.doctorPicks.includes(targetId)) return;
      demo.doctorPicks.push(targetId);
      if (demo.doctorPicks.length < maxPick) {
        const b = document.querySelector(`#night-targets button[data-id="${targetId}"]`);
        if (b) { b.classList.add('picked'); b.disabled = true; }
        $('night-desc').textContent = 'Pasar Gelap: selamatkan 1 korban lagi dari daftar.';
        return;
      }
      n.doctorSave = [...demo.doctorPicks]; n.doctorChoice = [...demo.doctorPicks]; demo.me.doctorLastRound = demo.round;
      demoAddHistory('doctor', 'Dokter menyelamatkan', demo.doctorPicks.map(id => (demo.players.find(p => p.id === id) || {}).name || id).join(', '), `Dokter menyelamatkan ${demo.doctorPicks.map(id => (demo.players.find(p => p.id === id) || {}).name || id).join(' dan ')} dari daftar korban.`);
    }
  } else if (step === 'guardian') {
    if (!targetId) { n.guardianChoice = null; }
    else {
      if (!target || !target.alive) return;
      if (demo.me.guardianLastTarget === targetId) { err('Penjaga tidak boleh melindungi pemain yang sama 2 malam berturut-turut.'); return; }
      n.guardianChoice = targetId; demo.me.guardianLastTarget = targetId;
      demoAddHistory('guardian', 'Penjaga melindungi', `Kamu melindungi ${target.name} malam ini.`, `Penjaga berjaga di depan rumah ${target.name} malam ini.`);
    }
  } else if (step === 'blight') {
    if (!targetId) { n.blightInfect = null; }
    else {
      if (!target || !target.alive || target.id === 'me') return;
      n.blightInfect = targetId; demo.me.blightLastRound = demo.round;
      demoAddHistory('blight', 'Wabah menulari', `Kamu menulari ${target.name}.`, `Wabah menulari ${target.name} dalam diam.`);
    }
  } else if (step === 'cupid') {
    if (!targetId) { n.cupidChoice = []; }
    else {
      if (!target || !target.alive) return;
      if (demo.cupidPicks.includes(targetId)) return;
      demo.cupidPicks.push(targetId);
      if (demo.cupidPicks.length < 2) {
        const b = document.querySelector(`#night-targets button[data-id="${targetId}"]`);
        if (b) { b.classList.add('picked'); b.disabled = true; }
        $('night-desc').textContent = `Kekasih 1: ${target.name} — pilih 1 pemain lagi.`;
        return;
      }
      n.cupidChoice = [...demo.cupidPicks];
    }
  } else if (step === 'alpha') {
    if (!targetId) { n.alphaChoice = null; }
    else {
      if (!target || !target.alive) return;
      if (demo.round < 2) { err('Alpha baru bisa mengubah mulai Malam 2.'); return; }
      if (demoRoleTeam(target.role) !== 'village') { err('Alpha hanya bisa mengubah warga.'); return; }
      n.alphaChoice = targetId; demo.me.alphaUsed = true;
    }
  } else if (step === 'witch') {
    if (!targetId) { /* Lewati */ }
    else if (demo.night.witchRevive || demo.night.witchSacrifice) { err('Malam ini Penyihir sudah memakai ramuan bangkit — pilih salah satu.'); return; }
    else if (demo.me.potions && demo.me.potions.poison > 0) { n.witchPoison = targetId; demo.me.potions.poison--; }
  }
  err('');
  demo.awaiting = null; demo.nightStepIndex++; demoNextNightStep();
}
function demoRenderWitchUI() {
  const box = $('night-targets'); if (!box) return;
  box.classList.add('witch-mode');
  const pots = demo.me.potions || { revive: 0, poison: 0, sacrifice: 0 };
  const reviveUsed = !!demo.night.witchRevive;
  const sacrificeUsed = !!demo.night.witchSacrifice;
  const poisonUsed = !!demo.night.witchPoison;
  const poisonName = poisonUsed ? (demo.players.find(p => p.id === demo.night.witchPoison) || {}).name : null;
  const dead = demo.players.filter(p => !p.alive);
  const canRevive = p => p.role !== 'seer' && (demo.round - (p.deathRound == null ? demo.round : p.deathRound)) <= 3; // Witch tidak bisa bangkitkan Peramal / yang mati >3 ronde lalu (nerf 2026-12-06)
  const reviveName = reviveUsed ? (demo.players.find(p => p.id === demo.night.witchRevive) || {}).name : null;
  const sacrificeName = sacrificeUsed ? (demo.players.find(p => p.id === demo.night.witchSacrifice) || {}).name : null;
  let html = '';
  // Kotak 1 — Bangkitkan (Revive): membangkitkan pemain yang sudah mati.
  html += `<div class="witch-section"><h4>💚 Bangkitkan — Revive <span class="witch-count">${pots.revive > 0 ? 'tersisa ' + pots.revive + '×' : 'habis'}</span></h4>`;
  html += dead.length ? `<p>Pilih pemain mati untuk dibangkitkan:</p><div class="witch-poison-grid">` + dead.map(p => `<button data-witch-revive="${p.id}" ${pots.revive <= 0 || reviveUsed || sacrificeUsed || poisonUsed || !canRevive(p) ? 'disabled' : ''} class="${demo.night.witchRevive === p.id ? 'picked' : ''}">${p.name}</button>`).join('') + `</div>` : `<p>Belum ada yang mati.</p>`;
  html += `<p class="witch-state">${reviveUsed ? '✅ Bangkitkan dipakai ke ' + (reviveName || 'seseorang') + '.' : pots.revive <= 0 ? 'Ramuan bangkit sudah habis.' : 'Belum dipakai.'}</p></div>`;
  html += `<hr class="witch-sep">`;
  // Kotak 2 — Racun.
  html += `<div class="witch-section"><h4>☠️ Racun <span class="witch-count">${pots.poison > 0 ? 'tersisa ' + pots.poison + '×' : 'habis'}</span></h4>`;
  html += `<p>Pilih target racun:</p><div class="witch-poison-grid">`;
  html += demo.players.filter(p => p.alive && p.id !== demo.me.id).map(p => `<button data-witch-poison="${p.id}" ${pots.poison <= 0 || poisonUsed || reviveUsed || sacrificeUsed ? 'disabled' : ''} class="${demo.night.witchPoison === p.id ? 'picked' : ''}">${p.name}</button>`).join('');
  html += `</div><p class="witch-state">${poisonUsed ? '✅ Racun dipakai ke ' + (poisonName || 'seseorang') + '.' : pots.poison <= 0 ? 'Ramuan racun sudah habis.' : 'Belum dipakai.'}</p></div>`;
  // Kotak 3 — Tukar Nyawa (ramuan ke-3 dari Pasar Gelap).
  if (pots.sacrifice > 0) {
    html += `<hr class="witch-sep"><div class="witch-section"><h4>🕯️ Tukar Nyawa <span class="witch-count">tersisa 1×</span></h4>`;
    html += `<p>Ramuan ke-3 dari Pasar Gelap: bangkitkan 1 pemain mati, tapi Penyihir ikut mati.</p>`;
    html += dead.length ? `<div class="witch-poison-grid">` + dead.map(p => `<button data-witch-sacrifice="${p.id}" ${sacrificeUsed || reviveUsed || poisonUsed || !canRevive(p) ? 'disabled' : ''} class="${demo.night.witchSacrifice === p.id ? 'picked' : ''}">${p.name}</button>`).join('') + `</div>` : `<p>Belum ada yang mati.</p>`;
    html += `<p class="witch-state">${sacrificeUsed ? '✅ Tukar nyawa dipakai: ' + (sacrificeName || 'seseorang') + ' bangkit, kamu mati.' : 'Belum dipakai.'}</p></div>`;
  }
  html += `<div class="row"><button data-witch="done" class="primary full">✅ Selesai — lanjut</button><button data-witch="skip" class="skip-btn full">Lewati — tidak pakai ramuan</button></div>`;
  box.innerHTML = html;
  box.querySelectorAll('button').forEach(b => {
    if (b.dataset.witchRevive) b.onclick = () => demoWitchRevive(b.dataset.witchRevive);
    else if (b.dataset.witchSacrifice) b.onclick = () => demoWitchSacrifice(b.dataset.witchSacrifice);
    else if (b.dataset.witch === 'done') b.onclick = () => demoWitchDone();
    else if (b.dataset.witch === 'skip') b.onclick = () => demoWitchSkip();
    else if (b.dataset.witchPoison) b.onclick = () => demoWitchPoison(b.dataset.witchPoison);
  });
  $('night-title').textContent = 'Penyihir — pakai ramuan?';
  $('night-desc').textContent = 'Pilih SATU per malam: Bangkitkan ATAU Racun. Bangkit hanya untuk yang mati max 3 ronde lalu, tidak bisa bangkitkan Peramal. Tukar Nyawa (Pasar Gelap) dihitung sebagai Bangkit.';
}
function demoWitchRevive(targetId) {
  // Bangkitkan TIDAK langsung lanjut — tapi Witch TIDAK boleh pakai racun
  // di malam yang sama (nerf 2026-12-06: pilih salah satu per malam).
  if (!demo || demo.phase !== 'night' || demo.awaiting !== 'witch') return;
  if (!demo.me.potions || demo.me.potions.revive <= 0 || demo.night.witchRevive || demo.night.witchSacrifice) return;
  if (demo.night.witchPoison) { err('Malam ini Penyihir sudah memakai racun — pilih salah satu.'); return; }
  const t = demo.players.find(p => p.id === targetId);
  if (!t || t.alive) return;
  if (t.role === 'seer') { err('Penyihir tidak bisa membangkitkan Peramal.'); return; }
  if ((demo.round - (t.deathRound == null ? demo.round : t.deathRound)) > 3) { err('Penyihir hanya bisa membangkitkan pemain yang mati max 3 ronde lalu.'); return; }
  demo.me.potions.revive--; demo.night.witchRevive = targetId;
  demoAddHistory('witch', 'Penyihir membangkitkan', `Bangkitkan ${t.name}.`, `Penyihir membangkitkan ${t.name} dari kematian.`);
  renderDemo();
}
function demoWitchSacrifice(targetId) {
  if (!demo || demo.phase !== 'night' || demo.awaiting !== 'witch') return;
  if (!demo.me.potions || demo.me.potions.sacrifice <= 0 || demo.night.witchSacrifice || demo.night.witchRevive) return;
  if (demo.night.witchPoison) { err('Malam ini Penyihir sudah memakai racun — pilih salah satu.'); return; }
  const t = demo.players.find(p => p.id === targetId);
  if (!t || t.alive) return;
  if (t.role === 'seer') { err('Penyihir tidak bisa membangkitkan Peramal.'); return; }
  if ((demo.round - (t.deathRound == null ? demo.round : t.deathRound)) > 3) { err('Penyihir hanya bisa membangkitkan pemain yang mati max 3 ronde lalu.'); return; }
  demo.me.potions.sacrifice--; demo.night.witchSacrifice = targetId;
  demoAddHistory('witch', 'Penyihir tukar nyawa', `Tukar nyawa: ${t.name} bangkit, Penyihir mati.`, `Penyihir mengorbankan nyawanya untuk membangkitkan ${t.name}.`);
  renderDemo();
}
// Hook lama: demoWitchHeal() kini = revive pemain mati pertama (kalau ada).
function demoWitchHeal() {
  if (!demo || demo.phase !== 'night' || demo.awaiting !== 'witch') return;
  const dead = demo.players.find(p => !p.alive);
  if (dead) demoWitchRevive(dead.id);
}
function demoWitchPoison(targetId) {
  // Racun TIDAK langsung lanjut — tapi Witch TIDAK boleh bangkitkan di
  // malam yang sama (nerf 2026-12-06: pilih salah satu per malam).
  if (!demo || demo.phase !== 'night' || demo.awaiting !== 'witch') return;
  if (!demo.me.potions || demo.me.potions.poison <= 0 || demo.night.witchPoison) return;
  if (demo.night.witchRevive || demo.night.witchSacrifice) { err('Malam ini Penyihir sudah memakai ramuan bangkit — pilih salah satu.'); return; }
  const t = demo.players.find(p => p.id === targetId);
  if (!t || !t.alive) return;
  demo.me.potions.poison--; demo.night.witchPoison = targetId;
  demoAddHistory('witch', 'Penyihir meracik ramuan', `Racun ke ${t.name}.`, `Penyihir meracuni ${t.name} dalam diam.`);
  renderDemo();
}
function demoWitchDone() {
  // Baru lanjut setelah Witch menekan Selesai (atau Lewati).
  if (!demo || demo.phase !== 'night' || demo.awaiting !== 'witch') return;
  if (!demo.night.witchRevive && !demo.night.witchSacrifice && !demo.night.witchPoison) demoAddHistory('witch', 'Penyihir', 'Penyihir tidak memakai ramuan malam ini.', 'Penyihir diam saja malam ini.');
  demo.awaiting = null; demo.nightStepIndex++; demoNextNightStep();
}
function demoWitchSkip() {
  if (!demo || demo.phase !== 'night' || demo.awaiting !== 'witch') return;
  if (!demo.night.witchRevive && !demo.night.witchSacrifice && !demo.night.witchPoison) demoAddHistory('witch', 'Penyihir', 'Penyihir tidak memakai ramuan malam ini.', 'Penyihir diam saja malam ini.');
  demo.awaiting = null; demo.nightStepIndex++; demoNextNightStep();
}
// Fatamorgana demo: sama seperti multiplayer — Aktifkan / Lewati, tanpa
// target. Diaktifkan = SEMUA terawangan Peramal malam ini terbalik.
function demoMirageActivate() {
  if (!demo || demo.phase !== 'night' || demo.awaiting !== 'mirage') return;
  demo.night.mirageActive = true; demo.me.mirageLastRound = demo.round;
  sfxPlay('shimmer'); // hanya Fatamorgana yang mendengar — pemain lain tidak tahu
  demoAddHistory('mirage', 'Fatamorgana mengaktifkan pembalikan', 'Kamu membalik SEMUA hasil terawangan Peramal malam ini.', 'Fatamorgana membalik cermin malam — semua terawangan Peramal malam ini terbalik.');
  demo.awaiting = null; demo.nightStepIndex++; demoNextNightStep();
}
function demoMirageSkip() {
  if (!demo || demo.phase !== 'night' || demo.awaiting !== 'mirage') return;
  demo.awaiting = null; demo.nightStepIndex++; demoNextNightStep();
}
function demoRenderMirageUI() {
  const box = $('night-targets'); if (!box) return;
  box.classList.remove('witch-mode');
  box.innerHTML = `<div class="mirage-box"><p>🌫️ Aktifkan untuk membalik SEMUA hasil terawangan Peramal malam ini. Tiap 2 malam, tanpa batas pemakaian.</p><div class="row"><button id="btn-mirage-on" class="primary full" type="button">✅ Aktifkan pembalikan malam ini</button><button id="btn-mirage-skip" class="skip-btn full" type="button">⏭ Lewati — jangan aktifkan</button></div></div>`;
  const on = $('btn-mirage-on'); if (on) on.onclick = demoMirageActivate;
  const sk = $('btn-mirage-skip'); if (sk) sk.onclick = demoMirageSkip;
  $('night-title').textContent = 'Fatamorgana — aktifkan pembalikan?';
  $('night-desc').textContent = 'Hanya kamu yang melihat pilihan ini. Pemain lain hanya merasakan malam yang aneh.';
}
function demoFilterWolfButtons() {
  const wolfIds = new Set(demo.players.filter(p => DEMO_WOLF_TEAM.includes(p.role)).map(p => p.id));
  document.querySelectorAll('#night-targets button[data-id]').forEach(b => { if (wolfIds.has(b.dataset.id)) b.remove(); });
  const d = $('night-desc');
  if (d) d.textContent = (demo.event === 'bulan_purnama' ? 'Bulan Purnama: pilih 2 korban. ' : '') + 'Pilih 1 pemain untuk diserang malam ini. Sesama tim Serigala tidak bisa dipilih.';
}
function demoMarkCupidPicks() {
  const picked = new Set(demo.cupidPicks || []);
  document.querySelectorAll('#night-targets button[data-id]').forEach(b => { if (picked.has(b.dataset.id)) { b.classList.add('picked'); b.disabled = true; } });
  if (demo.cupidPicks.length === 1) { const d = $('night-desc'); if (d) d.textContent = `Kekasih 1: ${demo.players.find(p => p.id === demo.cupidPicks[0]).name} — pilih 1 pemain lagi.`; }
}
// ---- Penyelesaian malam demo ----
// Doppelgänger: jalankan perubahan tertunda — target mati 1 ronde lalu,
// Doppel masih hidup, target belum bangkit lagi. Dipanggil di akhir malam.
function demoProcessPendingDoppels() {
  if (!demo) return;
  for (const d of demo.players.filter(x => x.alive && x.role === 'doppel' && x.pendingCopy)) {
    const pc = d.pendingCopy;
    const t = demo.players.find(x => x.id === pc.targetId);
    if (t && t.alive) { d.pendingCopy = null; continue; } // target bangkit lagi -> batal
    if (demo.round - (pc.diedRound == null ? demo.round : pc.diedRound) < 1) continue; // belum 1 malam
    d.role = pc.role; d.copied = true; d.copiedRole = pc.role; d.pendingCopy = null;
    d.potions = d.role === 'witch' ? { revive: 1, poison: 1, sacrifice: 0 } : null;
    d.bullets = d.role === 'sheriff' ? 2 : 0; d.shields = d.role === 'survivor' ? 2 : 0;
    d.alphaUsed = false; d.mirageLastRound = 0; d.skLastRound = 0; d.blightLastRound = 0; d.doctorLastRound = 0; d.guardianLastTarget = null;
    demoAddHistory('doppel', `${d.name} mengambil alih peran`, `${d.name} berubah menjadi ${ROLES[pc.role]} setelah hidup 1 malam lagi.`, `${d.name} berubah — kini dia ${ROLES[pc.role]}!`);
  }
}

function demoKill(p, cause) {
  if (!p || !p.alive) return [];
  p.alive = false; p.deathRound = demo.round;
  // Wolf Cub (aturan lama, nerf 2026-12-06): pack murka HANYA kalau Cub
  // digantung ('dikeluarkan lewat voting') atau ditembak Sheriff —
  // bukan mati diserang/diracun malam, ditembak Pemburu, atau patah hati.
  if (p.role === 'cub' && (cause === 'dikeluarkan lewat voting' || cause === 'ditembak Sheriff')) { demo.enraged = true; demo.cubDiedTonight = true; }
  const out = [p];
  if (p.loverId) {
    const lover = demo.players.find(x => x.id === p.loverId);
    if (lover && lover.alive) { out.push(...demoKill(lover, 'patah hati')); demoAddHistory('death', `${lover.name} patah hati`, `${lover.name} ikut mati karena kekasihnya ${p.name} mati.`, `${lover.name} tidak sanggup hidup tanpa ${p.name} — ikut mati patah hati.`); }
  }
  // Doppelgänger: TIDAK langsung berubah (nerf 2026-12-06) — harus hidup
  // 1 malam lagi dulu; perubahan terjadi di akhir malam berikut.
  const dops = demo.players.filter(x => x.alive && x.role === 'doppel' && !x.copied && x.copyTargetId === p.id);
  for (const d of dops) {
    d.pendingCopy = { targetId: p.id, role: p.role, diedRound: demo.round };
    demoAddHistory('doppel', `${d.name} akan berubah`, `${d.name} meniru ${p.name} (${ROLES[p.role]}) yang baru mati — berubah setelah hidup 1 malam lagi.`, `${d.name} akan berubah menjadi ${ROLES[p.role]} setelah 1 malam lagi.`);
  }
  if (p.role === 'seer') {
    const app = demo.players.find(x => x.alive && x.role === 'apprentice');
    // Naik pangkat itu RAHASIA: jangan diumumkan ke chat publik — kalau
    // diumumkan, semua orang langsung tahu siapa Peramal yang baru.
    // Yang bersangkutan tahu dari kartu perannya sendiri; Narator tahu
    // dari History. Chat publik tidak mendapat apa-apa.
    if (app) { app.role = 'seer'; demoAddHistory('role', `${app.name} naik pangkat`, `${app.name} jadi Peramal menggantikan ${p.name}.`, `${app.name} kini mewarisi mata Peramal.`); }
  }
  return out;
}
function demoResolveNight() {
  if (!demo) return;
  const n = demo.night;
  demo.cubDiedTonight = false; // reset penanda kematian Cub malam ini (diisi demoKill selama resolusi)
  // Cupid & Lover malam pertama (pasangan itu rahasia).
  if (demo.round === 1 && n.cupidChoice.length === 2) {
    // Ikatan TIDAK langsung aktif (nerf 2026-12-06) — baru mulai Malam 2.
    demo.pendingLovers = n.cupidChoice.slice(0, 2);
  }
  if (demo.round === 1 && n.loverChoice.length === 2) {
    const [a, b] = n.loverChoice.map(id => demo.players.find(p => p.id === id)).filter(Boolean);
    if (a && b) { a.loverId = b.id; b.loverId = a.id; }
  }
  // Alpha convert (rahasia).
  if (n.alphaChoice) {
    const t = demo.players.find(p => p.id === n.alphaChoice);
    if (t && t.alive) { t.role = 'werewolf'; demoAddHistory('alpha', 'Alpha mengubah warga', `${t.name} diubah jadi Serigala.`, `Alpha mengubah ${t.name} menjadi Serigala dalam gelap.`); }
  }
  // Korban serangan malam: Werewolf + Serial Killer.
  const wolfVictims = (n.wolfChoice || []).map(id => demo.players.find(p => p.id === id)).filter(pl => pl && pl.alive && pl.role !== 'serial' && pl.role !== 'castor');
  const skVictims = (n.serialChoice || []).map(id => demo.players.find(p => p.id === id)).filter(pl => pl && pl.alive && pl.role !== 'serial');
  let victims = [...new Set([...wolfVictims, ...skVictims])];
  if (n.guardianChoice) victims = victims.filter(v => v.id !== n.guardianChoice);
  const savedIds = new Set(n.doctorSave || []);
  const savedByDoctor = victims.filter(v => savedIds.has(v.id));
  victims = victims.filter(v => !savedIds.has(v.id));
  const shielded = [];
  victims = victims.filter(v => {
    if (v.role === 'survivor' && (v.shields || 0) > 0) { v.shields--; shielded.push(v); return false; }
    return true;
  });
  demo._doctorSaved = savedByDoctor.length ? savedByDoctor.map(v => v.name).join(', ') : null;
  demo._shielded = shielded.length ? shielded.map(v => v.name).join(', ') : null;
  let deaths = [];
  for (const v of victims) deaths.push(...demoKill(v, 'diserang malam ini'));
  if (n.witchPoison) {
    const t = demo.players.find(p => p.id === n.witchPoison);
    if (t && t.alive) deaths.push(...demoKill(t, 'diracun Witch')); // Serial Killer BISA diracun (nerf 2026-12-06)
  }
  const revived = [];
  for (const rid of [n.witchRevive, n.witchSacrifice]) {
    if (!rid) continue;
    const t = demo.players.find(p => p.id === rid);
    if (t && !t.alive) { t.alive = true; t.deathRound = null; revived.push(t); }
  }
  if (n.witchSacrifice) {
    const witch = demo.players.find(pl => pl.alive && pl.role === 'witch');
    if (witch) deaths.push(...demoKill(witch, 'tukar nyawa'));
  }
  demo._revived = revived.length ? revived.map(v => v.name).join(', ') : null;
  if (n.blightInfect) {
    const t = demo.players.find(p => p.id === n.blightInfect);
    if (t && t.alive) { t.infected = true; demoAddHistory('blight', `${t.name} terinfeksi`, `${t.name} terinfeksi wabah.`, `${t.name} kini membawa wabah.`); }
  }
  // Murka malam ini habis dipakai — kecuali Cub baru mati malam ini,
  // maka murka berlaku malam berikut. (Tembakan Pemburu setelah baris
  // ini yang membunuh Cub tetap menyalakan enraged lewat demoKill.)
  demo.enraged = !!demo.cubDiedTonight; demo.cubDiedTonight = false;
  demo._pendingDeaths = deaths;
  demoHunterCheck(deaths, () => demoAfterNightDeaths(deaths));
}
function demoHunterCheck(deaths, done) {
  const hunter = deaths.find(p => p.role === 'hunter' && !p._hunterShot);
  if (!hunter) { done(); return; }
  hunter._hunterShot = true;
  if (hunter.id === 'me') {
    // Pemburu user mati: TUNGGU user memilih target tembakan.
    demo.phase = 'night'; demo.nightStep = 'hunter'; renderDemo();
    const nb = $('night-box'); nb.classList.remove('hidden');
    $('night-title').textContent = 'Pemburu mati — tembak 1 pemain';
    $('night-desc').textContent = 'Kamu mati sebagai Pemburu. Pilih 1 pemain untuk dibawa bersamamu.';
    const alive = demo.players.filter(p => p.alive && p.id !== hunter.id);
    // Dua langkah: klik pemain = tandai, klik Konfirmasi = tembak.
    const shot = (ids, skipped) => {
      if (skipped) { demoSay('Sistem', `${hunter.name} memilih tidak menembak.`); }
      else if (ids.length) {
        const t = demo.players.find(p => p.id === ids[0]);
        if (t && t.alive) {
          sfxPlay('gunshot'); // Pemburu user menembak sebelum mati
          const extra = demoKill(t, 'ditembak Pemburu');
          demo._pendingDeaths.push(...extra);
          demoSay('Sistem', `${hunter.name} menembak ${t.name} sebelum mati.`);
          demoAddHistory('hunter', `${hunter.name} menembak ${t.name}`, `Pemburu ${hunter.name} mati dan menembak ${t.name}.`, `${hunter.name} tidak mati sendirian — dia membawa ${t.name} bersamanya.`);
        }
      }
      demoHunterCheck(demo._pendingDeaths, done);
    };
    setupNightPicker('hunter', alive, { max: 1, kind: 'hunter', skipLabel: '🚫 Tidak Menembak', onConfirm: shot });
    return;
  }
  const gen = demo._gen;
  setTimeout(() => {
    if (!demo || demo._gen !== gen) return;
    const cands = demo.players.filter(p => p.alive && p.id !== hunter.id);
    if (cands.length) {
      const t = cands[Math.floor(Math.random() * cands.length)];
      sfxPlay('gunshot'); // Pemburu bot menembak sebelum mati
      const extra = demoKill(t, 'ditembak Pemburu');
      demo._pendingDeaths.push(...extra);
      demoSay('Sistem', `${hunter.name} menembak ${t.name} sebelum mati.`);
      demoAddHistory('hunter', `${hunter.name} menembak ${t.name}`, `Pemburu ${hunter.name} mati dan sempat menembak ${t.name} (acak).`, `${hunter.name} tidak mati sendirian — dia membawa ${t.name} bersamanya.`);
    }
    demoHunterCheck(demo._pendingDeaths, done);
  }, 900);
}
function demoAfterNightDeaths(deaths) {
  if (!demo) return;
  demo.morning = { deaths: deaths.map(p => ({ id: p.id, name: p.name, role: p.role, roleName: ROLES[p.role] })), dogReveal: demo.dogReveal || null };
  // Doppelgänger: perubahan tertunda dieksekusi di akhir malam ini.
  demoProcessPendingDoppels();
  const win = demoCheckWin();
  if (win) { demoEndGame(win.text, win.winner); return; }
  const mtext = deaths.length ? `${deaths.map(p => p.name).join(', ')} mati semalam.` : 'Tidak ada yang mati semalam.';
  let extra = '';
  if (demo.dogReveal) extra += ` 🐕 Anjing menggonggong: ${demo.dogReveal.name} ternyata ${demo.dogReveal.isWolf ? 'tim Serigala' : 'bukan Serigala'}.`;
  if (demo.plagueId) { const pl = demo.players.find(p => p.id === demo.plagueId); if (pl) extra += ` 🦠 Wabah: ${pl.name} tidak bisa voting hari ini.`; }
  if (demo.quakeIds && demo.quakeIds.length) extra += ` 🌋 Gempa: ${demo.quakeIds.map(id => (demo.players.find(p => p.id === id) || {}).name || id).join(', ')} tidak bisa voting hari ini.`;
  if (demo.event) extra += ` 🎲 Event semalam: ${EVENTS[demo.event]}`;
  let mDetail = deaths.length ? `Mati: ${deaths.map(p => `${p.name} (${ROLES[p.role]})`).join(', ')}.` : 'Tidak ada yang mati semalam.';
  if (demo._doctorSaved) mDetail += ` Dokter menyelamatkan ${demo._doctorSaved}.`;
  if (demo._shielded) mDetail += ` Perisai Penyintas menahan serangan ke ${demo._shielded}.`;
  if (demo._revived) mDetail += ` Penyihir membangkitkan ${demo._revived}.`;
  if (demo._witchSaved) mDetail += ` Penyihir menyelamatkan ${demo._witchSaved}.`;
  if (demo.dogReveal) mDetail += ` Anjing: ${demo.dogReveal.name} ternyata ${demo.dogReveal.isWolf ? 'tim Serigala' : 'bukan Serigala'}.`;
  if (demo.plagueId) { const pl = demo.players.find(p => p.id === demo.plagueId); if (pl) mDetail += ` Wabah: ${pl.name} tidak bisa voting.`; }
  demoAddHistory('morning', 'Pagi — korban', mDetail, deaths.length ? `Pagi harinya, desa menemukan ${deaths.map(p => p.name).join(', ')} sudah tidak bernyawa.` : 'Tidak ada yang mati semalam — desa bernapas lega.');
  demo.lastMsg = `🌅 Pagi Ronde ${demo.round}: ${mtext}${extra}`;
  // Transisi fajar: 10 DETIK dengan hitung mundur + tombol Lanjut,
  // supaya user sempat membaca siapa yang mati semalam. Tidak ada lagi
  // auto-lanjut 2,5 detik. Setelah 10 detik (atau klik Lanjut), baru
  // pengumuman pagi, yang MENUNGGU klik "Mulai Diskusi".
  demo.phase = 'morning';
  renderDemo();
  const db = $('dawn-box');
  db.classList.remove('hidden');
  $('dawn-title').textContent = `🌅 Fajar menyingsing — Ronde ${demo.round}`;
  $('dawn-text').textContent = deaths.length ? `${deaths.map(p => p.name).join(', ')} tidak bangun pagi ini.` : 'Tidak ada yang mati semalam. Desa bernapas lega.';
  const dbar = $('dawn-bar');
  if (dbar) { dbar.style.transition = 'none'; dbar.style.width = '100%'; void dbar.offsetWidth; dbar.style.transition = 'width 10s linear'; dbar.style.width = '0%'; }
  const dc = $('dawn-count');
  let dawnLeft = 10;
  const showDawnLeft = () => { if (dc) dc.textContent = `⏱ Lanjut otomatis dalam ${dawnLeft} dtk — klik Lanjut kalau sudah selesai membaca.`; };
  showDawnLeft();
  clearInterval(demo.dawnInt); clearTimeout(demo.dawnTimeout);
  demo.dawnInt = setInterval(() => {
    if (!demo || demo.phase !== 'morning') { clearInterval(demo.dawnInt); return; }
    dawnLeft--;
    if (dawnLeft <= 0) { clearInterval(demo.dawnInt); return; }
    showDawnLeft();
  }, 1000);
  const gen = demo._gen;
  const finishDawn = () => {
    clearTimeout(demo.dawnTimeout); clearInterval(demo.dawnInt);
    if (!demo || demo._gen !== gen || demo.phase !== 'morning') return;
    db.classList.add('hidden');
    demoShowWait(`🌅 Pagi Hari — Ronde ${demo.round}`, `${mtext}${extra}`, () => demoStartDiscussion(), 'Mulai Diskusi');
  };
  demo.dawnTimeout = setTimeout(finishDawn, 10000);
  const dn = $('btn-dawn-next');
  if (dn) dn.onclick = () => finishDawn();
  // Mode Narator: tombol Lanjut di kartu fajar disembunyikan — Lanjut di
  // Panel Narator yang memajukan (via demo._finishDawn di bawah).
  if (dn) dn.classList.toggle('hidden', !!demo.narrator);
  demo._finishDawn = finishDawn;
}
function demoSpeakerSecs(count) { return count <= 10 ? 45 : count <= 20 ? 30 : 20; }
function demoDiscussionPublic() {
  const d = demo.discussion; if (!d) return null;
  const nameOf = id => { const p = demo.players.find(x => x.id === id); return p ? p.name : id; };
  return { mode: d.mode, stage: d.stage, order: (d.order || []).map(id => ({ id, name: nameOf(id) })), index: d.index || 0,
    currentId: d.currentId || null, currentName: d.currentId ? nameOf(d.currentId) : null,
    nextId: d.nextId || null, nextName: d.nextId ? nameOf(d.nextId) : null,
    queue: (d.queue || []).map(id => ({ id, name: nameOf(id) })), speakEndsAt: d.speakEndsAt || 0, perSpeaker: d.perSpeaker || 0 };
}
function demoStartDiscussion() {
  if (!demo) return;
  demo.phase = 'discussion';
  const deaths = (demo.morning && demo.morning.deaths) || [];
  if (demo.dogReveal) demoSay('Sistem', `🐕 Anjing menggonggong: ${demo.dogReveal.name} ternyata ${demo.dogReveal.isWolf ? 'tim Serigala' : 'bukan Serigala'}.`);
  if (demo.plagueId) { const pl = demo.players.find(p => p.id === demo.plagueId); if (pl) demoSay('Sistem', `🦠 Wabah: ${pl.name} tidak bisa voting hari ini.`); }
  demoSay('Sistem', deaths.length ? `${deaths.map(p => p.name).join(', ')} mati semalam.` : 'Tidak ada yang mati semalam.');
  const mode = settings.discussionMode === 'bebas' ? 'bebas' : 'bergiliran';
  if (mode === 'bebas') {
    demo.discussion = { mode, stage: 'bebas', order: [], index: 0, currentId: null, nextId: null, queue: [], perSpeaker: 0 };
    demo.discussion = demoDiscussionPublic();
    renderDemo();
    demoBotDiscuss();
    return;
  }
  const alive = demo.players.filter(p => p.alive);
  const rot = alive.length ? (demo.round - 1) % alive.length : 0;
  const order = alive.slice(rot).concat(alive.slice(0, rot)).map(p => p.id);
  demo._discussionRaw = { mode, stage: 'statements', order, index: 0, currentId: null, nextId: null, queue: [], perSpeaker: demoSpeakerSecs(alive.length) };
  demoAddHistory('discussion', 'Pernyataan bergiliran', `Semua pemain hidup bicara bergiliran (${demo._discussionRaw.perSpeaker} dtk/orang).`, 'Desa berkumpul — tiap orang bicara bergiliran, tidak ada yang mendominasi.');
  demoRunSpeaker();
}
function demoSyncDiscussion() { demo.discussion = demo._discussionRaw ? demoDiscussionPublicFromRaw() : null; }
function demoDiscussionPublicFromRaw() {
  const d = demo._discussionRaw; if (!d) return null;
  const nameOf = id => { const p = demo.players.find(x => x.id === id); return p ? p.name : id; };
  return { mode: d.mode, stage: d.stage, order: (d.order || []).map(id => ({ id, name: nameOf(id) })), index: d.index || 0,
    currentId: d.currentId || null, currentName: d.currentId ? nameOf(d.currentId) : null,
    nextId: d.nextId || null, nextName: d.nextId ? nameOf(d.nextId) : null,
    queue: (d.queue || []).map(id => ({ id, name: nameOf(id) })), speakEndsAt: d.speakEndsAt || 0, perSpeaker: d.perSpeaker || 0 };
}
function demoBotStatement(p) {
  const alive = demo.players.filter(x => x.alive && x.id !== p.id);
  const suspect = alive.length ? alive[Math.floor(Math.random() * alive.length)].name : 'seseorang';
  const lines = [`Aku curiga sama ${suspect}, semalam dia diam saja.`, 'Bukan aku, sumpah. Aku warga biasa.', `Menurutku ${suspect} mencurigakan, tapi aku belum yakin.`, 'Aku belum punya bukti, dengarkan yang lain dulu.'];
  demoSay(p.name, lines[Math.floor(Math.random() * lines.length)]);
}
function demoRunSpeaker() {
  const d = demo._discussionRaw;
  if (!demo || !d || demo.phase !== 'discussion') return;
  clearTimeout(demo.speakerTimeout);
  if (d.stage === 'statements') {
    while (d.index < d.order.length) { const p = demo.players.find(x => x.id === d.order[d.index]); if (p && p.alive) break; d.index++; }
    if (d.index >= d.order.length) { demoStartDebate(); return; }
    d.currentId = d.order[d.index];
    let ni = d.index + 1;
    while (ni < d.order.length) { const p = demo.players.find(x => x.id === d.order[ni]); if (p && p.alive) break; ni++; }
    d.nextId = ni < d.order.length ? d.order[ni] : null;
    demoSyncDiscussion(); renderDemo();
    const cur = demo.players.find(x => x.id === d.currentId);
    if (cur && cur.bot) {
      const gen = demo._gen, idx = d.index;
      demo.speakerTimeout = setTimeout(() => {
        if (!demo || demo._gen !== gen || demo.phase !== 'discussion' || !demo._discussionRaw || demo._discussionRaw.index !== idx) return;
        demoBotStatement(cur);
        demoAdvanceSpeaker();
      }, 1200);
    }
    return;
  }
  if (d.stage === 'debate') {
    d.queue = (d.queue || []).filter(id => { const p = demo.players.find(x => x.id === id); return p && p.alive && id !== d.currentId; });
    if (!d.currentId && d.queue.length) d.currentId = d.queue.shift();
    d.nextId = d.queue.length ? d.queue[0] : null;
    demoSyncDiscussion(); renderDemo();
    const cur = demo.players.find(x => x.id === d.currentId);
    if (cur && cur.bot) {
      const gen = demo._gen, cid = d.currentId;
      demo.speakerTimeout = setTimeout(() => {
        if (!demo || demo._gen !== gen || demo.phase !== 'discussion' || !demo._discussionRaw || demo._discussionRaw.currentId !== cid) return;
        demoBotStatement(cur);
        demoAdvanceSpeaker();
      }, 1200);
    }
  }
}
function demoStartDebate() {
  const d = demo._discussionRaw; if (!d) return;
  d.stage = 'debate'; d.currentId = null; d.nextId = null; d.queue = [];
  demoAddHistory('discussion', 'Debat terbuka', 'Pernyataan selesai — debat terbuka pakai antrian angkat tangan.', 'Semua sudah bicara — sekarang debat terbuka, angkat tangan untuk minta giliran.');
  demoSyncDiscussion(); renderDemo();
  // Bot sesekali angkat tangan supaya antrian terasa hidup.
  const bots = demo.players.filter(p => p.bot && p.alive);
  if (bots.length && Math.random() < 0.8) {
    const gen = demo._gen;
    setTimeout(() => {
      if (!demo || demo._gen !== gen || demo.phase !== 'discussion' || !demo._discussionRaw || demo._discussionRaw.stage !== 'debate') return;
      const b = bots[Math.floor(Math.random() * bots.length)];
      if (b && demo._discussionRaw.currentId !== b.id && !demo._discussionRaw.queue.includes(b.id)) { demo._discussionRaw.queue.push(b.id); demoRunSpeaker(); }
    }, 1500);
  }
}
function demoAdvanceSpeaker() {
  const d = demo._discussionRaw;
  if (!demo || !d || demo.phase !== 'discussion') return;
  clearTimeout(demo.speakerTimeout);
  if (d.stage === 'statements') { d.index++; demoRunSpeaker(); }
  else if (d.stage === 'debate') { d.currentId = null; demoRunSpeaker(); }
}
function demoSpeakerDone() { demoAdvanceSpeaker(); }
function demoRaiseHand() {
  const d = demo._discussionRaw;
  if (!demo || !d || d.stage !== 'debate' || !demo.me.alive || demo.narrator) return;
  if (d.currentId === demo.me.id || d.queue.includes(demo.me.id)) return;
  d.queue.push(demo.me.id);
  if (!d.currentId) demoRunSpeaker(); else { demoSyncDiscussion(); renderDemo(); }
}
function demoShowTyping(name) {
  const log = $('chat-log'); if (!log) return null;
  const d = document.createElement('div');
  d.className = 'typing'; d.textContent = `${name} sedang mengetik…`;
  log.appendChild(d); log.scrollTop = log.scrollHeight;
  return d;
}
function demoBotDiscuss() {
  if (!demo) return;
  const gen = demo._gen;
  const bots = demo.players.filter(p => p.bot && p.alive);
  if (!bots.length) return;
  const lines = ['Aku curiga sama ' + bots[0].name + '...', 'Bukan aku, sumpah!', 'Tenang, kita voting yang paling mencurigakan aja.', 'Hmm, semalam siapa yang diam saja?'];
  [900, 1800].forEach((delay, i) => {
    setTimeout(() => {
      if (!demo || demo._gen !== gen || demo.phase !== 'discussion') return;
      const b = bots[Math.floor(Math.random() * bots.length)];
      if (!b) return;
      const line = lines[(i + Math.floor(Math.random() * lines.length)) % lines.length];
      const tip = demoShowTyping(b.name);
      setTimeout(() => {
        if (!demo || demo._gen !== gen || demo.phase !== 'discussion') return;
        if (tip) tip.remove();
        demoSay(b.name, line);
      }, 900);
    }, delay);
  });
}
function demoStartVoting() {
  if (!demo) return;
  // Festival Desa (patch #3): diskusi & voting tetap jalan, hasil
  // diumumkan, tapi kandidat terpilih tidak digantung (demoFestivalNoHang).
  clearTimeout(demo.speakerTimeout); demo.discussion = null; demo._discussionRaw = null;
  demo.phase = 'voting'; demo.votes = {}; demo.userVoted = false; demo._botsVoted = false; demo.voteTotals = null; demo.abstainCount = 0; demo.skipCount = 0; demo.runoff = null;
  votePick = null; voteDoneRound = 0; voteDoneKey = '';
  renderDemo();
  if (demo.narrator) {
    // Narator tidak vote: bot langsung voting, lalu tally.
    demo._botsVoted = false;
    demoNarratorForceVoteTally();
    return;
  }
  const me = demo.me;
  if (!me.alive) {
    $('vote-box').classList.add('hidden');
    demoShowWait('Kamu sudah mati — mode penonton', 'Kamu sekarang penonton. Bot akan voting, tekan Lanjut untuk melihat hasilnya.', () => demoBotsVoteAndTally());
    return;
  }
  if (demo.plagueId === me.id) {
    $('vote-box').classList.add('hidden');
    demoShowWait('Kamu kena Wabah', 'Kamu tidak bisa voting ronde ini. Bot akan voting, tekan Lanjut untuk melihat hasilnya.', () => demoBotsVoteAndTally());
    return;
  }
  if ((demo.quakeIds || []).includes(me.id)) {
    $('vote-box').classList.add('hidden');
    demoShowWait('Kamu kena Gempa Bumi', 'Kamu tidak bisa voting ronde ini. Bot akan voting, tekan Lanjut untuk melihat hasilnya.', () => demoBotsVoteAndTally());
    return;
  }
  // TUNGGU user vote. Tidak ada timer otomatis, tidak ada auto-vote.
}
function demoCastVote(targetId) {
  if (demo && demo.phase === 'runoff') {
    if (!demo.runoff) return;
    const me2 = demo.me;
    if (!me2.alive || demoBlockedVoter(me2)) return;
    if (demo.runoff.candidates.includes(me2.id)) { err('Kandidat yang seri tidak ikut memilih di voting ulang.'); return; }
    if (!demo.runoff.candidates.includes(targetId)) { err('Voting ulang hanya boleh memilih kandidat yang seri.'); return; }
    demo.runoff.votes[me2.id] = { targetId, weight: 1 };
    demo.userVoted = true;
    renderDemo();
    demoBotsRunoffAndTally();
    return;
  }
  if (!demo || demo.phase !== 'voting') return;
  const me = demo.me;
  if (!me.alive || demo.plagueId === me.id) return;
  const target = demo.players.find(p => p.id === targetId && p.alive);
  if (!target) return;
  demo.votes[me.id] = { targetId, weight: 1 }; // Suara Wali Kota hanya dihitung dua saat voting seri (nerf 2026-12-06)
  demo.userVoted = true;
  renderDemo();
  demoBotsVoteAndTally();
}
// Skip menggantikan Abstain. Saat Skip cooldown, Skip ditolak.
function demoCastSkip() {
  if (!demo || demo.phase !== 'voting') return;
  const me = demo.me;
  if (!me.alive || demo.plagueId === me.id || (demo.quakeIds || []).includes(me.id)) return;
  if (demo.skipCooldown) { err('Skip lagi cooldown — wajib memilih pemain.'); return; }
  demo.votes[me.id] = { skip: true };
  demo.userVoted = true;
  renderDemo();
  demoBotsVoteAndTally();
}
function demoCastAbstain() { demoCastSkip(); } // alias hook tes lama
function demoBotsVoteAndTally() {
  if (!demo || demo._botsVoted) return;
  demo._botsVoted = true;
  for (const p of demo.players.filter(p => p.alive && p.bot)) {
    if (demo.votes[p.id]) continue;
    if (demo.plagueId === p.id) continue;
    if ((demo.quakeIds || []).includes(p.id)) continue;
    if (!demo.skipCooldown && Math.random() < 0.15) { demo.votes[p.id] = { skip: true }; continue; } // bot kadang Skip (tidak saat cooldown)
    const cands = demo.players.filter(x => x.alive && x.id !== p.id);
    if (!cands.length) continue;
    const t = cands[Math.floor(Math.random() * cands.length)];
    demo.votes[p.id] = { targetId: t.id, weight: 1 }; // Suara Wali Kota hanya dihitung dua saat voting seri (nerf 2026-12-06)
  }
  const gen = demo._gen;
  setTimeout(() => { if (!demo || demo._gen !== gen || demo.phase !== 'voting') return; demoTallyVotes(); }, 900);
}
function demoBlockedVoter(p) { return demo.plagueId === p.id || (demo.quakeIds || []).includes(p.id); }
function demoFestivalNoHang(out, detail, totalsStr) {
  demo.phase = 'tally'; demo.pendingOut = null;
  demoAddHistory('event', 'Festival Desa melindungi kandidat', `${detail} — Rekap: ${totalsStr}. ${out.name} terpilih, tapi Festival Desa melindunginya: tidak ada yang digantung, tanpa Pembelaan/Eksekusi. Cooldown Skip/Selamatkan lanjut apa adanya.`, `Desa memilih ${out.name}, tapi Festival Desa melindunginya — hari ini tidak ada yang digantung.`);
  renderDemo();
  demoShowWait('🎉 Festival Desa', `${out.name} terpilih voting, tapi dilindungi festival — tidak ada yang digantung hari ini. Rekap: ${totalsStr}.`, () => demoNextRound(), 'Lanjut ke Malam ' + (demo.round + 1));
}
function demoTallyVotes() {
  if (!demo) return;
  const wasCooldown = !!demo.skipCooldown;
  const totals = {};
  let skipVotes = 0;
  const nameOf = id => { const p = demo.players.find(x => x.id === id); return p ? p.name : id; };
  const detailParts = [];
  for (const p of demo.players.filter(x => x.alive && !demoBlockedVoter(x))) {
    const v = demo.votes[p.id];
    if (!v) {
      if (!wasCooldown) { skipVotes++; detailParts.push(`${p.name} tidak milih → Skip`); }
      else detailParts.push(`${p.name} tidak milih (suara hangus)`);
      continue;
    }
    if (v.skip || v.abstain) { skipVotes++; detailParts.push(`${p.name} → Skip`); continue; }
    totals[v.targetId] = (totals[v.targetId] || 0) + (v.weight || 1);
    detailParts.push(`${p.name} → ${nameOf(v.targetId)}${p.role === 'mayor' ? ' (Wali Kota)' : ''}`);
  }
  demo.voteTotals = totals;
  demo.skipCount = skipVotes;
  demo.abstainCount = skipVotes;
  let entries = Object.entries(totals).sort((a, b) => b[1] - a[1]);
  const dayVoteDetail = detailParts.join(' • ');
  const totalsStr = () => (entries.map(([id, n]) => `${nameOf(id)}: ${n}`).join(', ') || 'tidak ada suara kandidat') + ` • Skip: ${skipVotes}`;
  let dayTotalsStr = totalsStr();
  const topVotes = entries.length ? entries[0][1] : 0;
  if (!wasCooldown && skipVotes > topVotes) {
    if (demo.event === 'festival') {
      demo.phase = 'tally';
      demoAddHistory('voting', 'Skip menang (Festival)', `${dayVoteDetail} — Rekap: ${dayTotalsStr}. Tidak ada yang digantung; Festival Desa membuat cooldown Skip tidak dimulai.`, 'Desa memilih Skip di hari festival — tidak ada yang digantung.');
      renderDemo();
      demoShowWait('🎉 Festival Desa', `Skip menang ${skipVotes} suara — tidak ada yang digantung, cooldown Skip tidak dimulai.`, () => demoNextRound(), 'Lanjut ke Malam ' + (demo.round + 1));
      return;
    }
    demo.skipCooldown = true;
    demo.phase = 'tally';
    demoAddHistory('voting', 'Skip menang', `${dayVoteDetail} — Rekap: ${dayTotalsStr}. Tidak ada yang digantung; besok Skip dikunci.`, 'Desa memilih Skip — tidak ada yang digantung hari ini. Besok desa wajib memilih.');
    renderDemo();
    demoShowWait('⏭️ Skip menang', `Skip menang ${skipVotes} suara — tidak ada yang digantung hari ini. Besok Skip cooldown, wajib memilih orang.`, () => demoNextRound(), 'Lanjut ke Malam ' + (demo.round + 1));
    return;
  }
  if (!entries.length || (entries.length > 1 && entries[0][1] === entries[1][1])) {
    const mayor = demo.players.find(p => p.alive && p.role === 'mayor');
    let broken = false;
    if (entries.length > 1 && mayor) {
      const mv = demo.votes[mayor.id];
      if (mv && mv.targetId && totals[mv.targetId] === entries[0][1]) {
        totals[mv.targetId] += 1;
        entries = Object.entries(totals).sort((a, b) => b[1] - a[1]);
        dayTotalsStr = totalsStr();
        broken = true;
      }
    }
    if (!broken) {
      if (entries.length > 1) {
        const tied = entries.filter(([, c]) => c === entries[0][1]).map(([id]) => id);
        demoStartRunoff(tied, { wasCooldown, detail: dayVoteDetail, totals: dayTotalsStr, skipVotes });
        return;
      }
      demo.phase = 'tally';
      demoAddHistory('voting', 'Voting siang seri', `${dayVoteDetail} — Rekap: ${dayTotalsStr}. Tidak ada kandidat.${wasCooldown ? ' Cooldown Skip lanjut.' : ''}`, 'Voting siang tidak menghasilkan kandidat — tidak ada yang dikeluarkan desa hari ini.');
      renderDemo();
      demoShowWait('Voting seri', `Tidak ada kandidat.${wasCooldown ? ' Cooldown Skip lanjut ke besok.' : ''} Rekap: ${dayTotalsStr}.`, () => demoNextRound(), 'Lanjut ke Malam ' + (demo.round + 1));
      return;
    }
    demo.tieBrokenNote = ' Wali Kota memecah seri — suaranya dihitung dua.';
  }
  const out = demo.players.find(p => p.id === entries[0][0]);
  if (demo.event === 'festival') { demoFestivalNoHang(out, dayVoteDetail, dayTotalsStr); return; }
  demo.skipCooldown = false;
  demo.pendingOut = { id: out.id, name: out.name, votes: entries[0][1], totals, entries, detail: dayVoteDetail, totalsStr: dayTotalsStr, skipVotes };
  demoAddHistory('voting', 'Voting siang', `${dayVoteDetail} — Rekap: ${dayTotalsStr}${demo.tieBrokenNote || ''} — ${out.name} terpilih (${entries[0][1]} suara), masuk fase pembelaan.`, `Siang harinya, desa memilih ${out.name} dengan ${entries[0][1]} suara — sekarang dia membela diri.`);
  demo.tieBrokenNote = null;
  demoStartDefense();
}
// ---- Voting ulang siang demo (runoff, patch #2) ----
function demoStartRunoff(tiedIds, ctx) {
  demo.runoff = { candidates: tiedIds.slice(), votes: {}, wasCooldown: !!ctx.wasCooldown, detail: ctx.detail, totals: ctx.totals, skipVotes: ctx.skipVotes || 0 };
  demo.phase = 'runoff'; demo.userVoted = false; demo._botsVoted = false;
  votePick = null; voteDoneKey = '';
  const nameOf = id => { const p = demo.players.find(x => x.id === id); return p ? p.name : id; };
  const names = tiedIds.map(nameOf).join(', ');
  demoAddHistory('voting', 'Voting seri — voting ulang', `${ctx.detail} — Rekap: ${ctx.totals}. Seri antara ${names} — desa voting ulang, kandidat seri tidak ikut memilih.`, `Voting desa seri antara ${names} — desa voting ulang untuk menentukan kandidat.`);
  demoSay('Sistem', `Voting seri antara ${names} — voting ulang! Kandidat seri tidak ikut memilih.`);
  renderDemo();
  if (demo.narrator) { demoBotsRunoffAndTally(); return; }
  const me = demo.me;
  if (!me.alive || demoBlockedVoter(me) || tiedIds.includes(me.id)) {
    $('vote-box').classList.add('hidden');
    demoShowWait('🗳️ Voting Ulang', tiedIds.includes(me.id) ? `Kamu kandidat yang seri (${names}) — kandidat tidak ikut memilih. Desa yang menentukan.` : `Voting seri antara ${names}. Kamu tidak bisa voting, bot akan menentukan.`, () => demoBotsRunoffAndTally(), 'Lihat hasil voting ulang');
  }
}
function demoRunoffBotChoice(p, candidates) {
  // Patch #3: bot voting ulang KONSISTEN, bukan random murni.
  // 1) Bot yang voting awalnya kandidat seri -> tetap kandidat itu.
  const initial = demo.votes && demo.votes[p.id] ? demo.votes[p.id].targetId : null;
  if (initial && candidates.includes(initial)) return initial;
  const candPlayers = candidates.map(id => demo.players.find(x => x.id === id)).filter(Boolean);
  let preferred;
  if (DEMO_WOLF_TEAM.includes(p.role)) {
    // Bot tim Serigala: hindari menggantung sesama tim Serigala.
    preferred = candPlayers.filter(c => !DEMO_WOLF_TEAM.includes(c.role));
  } else {
    // Bot desa: curiga ke kandidat tim Serigala (tidak selalu tepat —
    // 70% mengikuti kecurigaan, sisanya ragu).
    const suspected = candPlayers.filter(c => DEMO_WOLF_TEAM.includes(c.role));
    preferred = (suspected.length && suspected.length < candPlayers.length && Math.random() < 0.7) ? suspected : candPlayers;
  }
  if (!preferred.length) preferred = candPlayers;
  return preferred[Math.floor(Math.random() * preferred.length)].id;
}
function demoBotsRunoffAndTally() {
  if (!demo || demo.phase !== 'runoff' || !demo.runoff || demo._botsVoted) return;
  demo._botsVoted = true;
  for (const p of demo.players.filter(x => x.alive && x.bot && !demoBlockedVoter(x) && !demo.runoff.candidates.includes(x.id))) {
    if (demo.runoff.votes[p.id]) continue;
    demo.runoff.votes[p.id] = { targetId: demoRunoffBotChoice(p, demo.runoff.candidates), weight: 1 };
  }
  const gen = demo._gen;
  setTimeout(() => { if (!demo || demo._gen !== gen || demo.phase !== 'runoff') return; demoTallyRunoff(); }, 700);
}
function demoTallyRunoff() {
  if (!demo || !demo.runoff) return;
  const ro = demo.runoff; demo.runoff = null;
  const nameOf = id => { const p = demo.players.find(x => x.id === id); return p ? p.name : id; };
  const totals = {}; const detailParts = [];
  for (const p of demo.players.filter(x => x.alive && !demoBlockedVoter(x) && !ro.candidates.includes(x.id))) {
    const v = ro.votes[p.id];
    if (!v) { detailParts.push(`${p.name} tidak milih (suara hangus)`); continue; }
    totals[v.targetId] = (totals[v.targetId] || 0) + (v.weight || 1);
    detailParts.push(`${p.name} → ${nameOf(v.targetId)}${p.role === 'mayor' ? ' (Wali Kota)' : ''}`);
  }
  for (const id of ro.candidates) if (totals[id] == null) totals[id] = 0;
  let entries = Object.entries(totals).sort((a, b) => b[1] - a[1]);
  const runoffDetail = detailParts.join(' • ') || 'tidak ada suara voting ulang';
  const runoffTotalsStr = entries.map(([id, n]) => `${nameOf(id)}: ${n}`).join(', ');
  demo.voteTotals = totals; demo.skipCount = 0; demo.abstainCount = 0;
  let broken = false;
  if (entries.length > 1 && entries[0][1] === entries[1][1] && entries[0][1] > 0) {
    const mayor = demo.players.find(p => p.alive && p.role === 'mayor');
    if (mayor && !ro.candidates.includes(mayor.id) && !demoBlockedVoter(mayor)) {
      const mv = ro.votes[mayor.id];
      if (mv && mv.targetId && totals[mv.targetId] === entries[0][1]) {
        totals[mv.targetId] += 1;
        entries = Object.entries(totals).sort((a, b) => b[1] - a[1]);
        broken = true;
        demo.tieBrokenNote = ' Wali Kota memecah seri voting ulang — suaranya dihitung dua.';
      }
    }
  }
  const top = entries.length ? entries[0][1] : 0;
  if (!entries.length || top === 0 || (entries.length > 1 && entries[0][1] === entries[1][1])) {
    demo.phase = 'tally';
    demoAddHistory('voting', 'Voting ulang seri', `Voting ulang: ${runoffDetail} — Rekap voting ulang: ${runoffTotalsStr}. Masih seri.${ro.wasCooldown ? ' Cooldown Skip lanjut.' : ''}`, 'Voting ulang desa masih seri — tidak ada yang dikeluarkan hari ini.');
    renderDemo();
    demoShowWait('Voting ulang seri', `Masih seri — tidak ada kandidat.${ro.wasCooldown ? ' Cooldown Skip lanjut ke besok.' : ''} Rekap voting ulang: ${runoffTotalsStr}.`, () => demoNextRound(), 'Lanjut ke Malam ' + (demo.round + 1));
    return;
  }
  const out = demo.players.find(p => p.id === entries[0][0]);
  if (demo.event === 'festival') { demoFestivalNoHang(out, `${ro.detail} • Voting ulang: ${runoffDetail}`, `${ro.totals} • Voting ulang: ${runoffTotalsStr}`); return; }
  demo.skipCooldown = false;
  demo.pendingOut = { id: out.id, name: out.name, votes: entries[0][1], totals, entries, detail: `${ro.detail} • Voting ulang: ${runoffDetail}`, totalsStr: `${ro.totals} • Voting ulang: ${runoffTotalsStr}`, skipVotes: ro.skipVotes || 0 };
  demoAddHistory('voting', 'Voting ulang', `Voting ulang: ${runoffDetail} — Rekap voting ulang: ${runoffTotalsStr}.${broken ? ' Wali Kota memecah seri.' : ''} ${out.name} terpilih, masuk fase pembelaan.`, `Voting ulang desa memilih ${out.name} — sekarang dia membela diri.`);
  demo.tieBrokenNote = null;
  demoStartDefense();
}
function demoStartDefense() {
  if (!demo || !demo.pendingOut) return;
  demo.phase = 'defense';
  demoAddHistory('defense', `Pembelaan ${demo.pendingOut.name}`, `${demo.pendingOut.name} membela diri. Chat tetap terbuka.`, `${demo.pendingOut.name} diberi kesempatan membela diri sebelum desa memutuskan.`);
  renderDemo();
  const cand = demo.players.find(p => p.id === demo.pendingOut.id);
  if (cand && cand.bot) {
    const gen = demo._gen;
    demoSay(cand.name, 'Tunggu, bukan aku! Aku warga biasa, jangan gantung aku.');
    setTimeout(() => { if (!demo || demo._gen !== gen || demo.phase !== 'defense') return; demoStartExecution(); }, 1600);
  } else if (cand && cand.id === 'me') {
    demoSay('Sistem', 'Kamu kandidatnya — bela dirimu di chat, lalu klik Selesai membela diri.');
  }
}
function demoDefenseDone() { if (demo && demo.phase === 'defense') demoStartExecution(); }
function demoStartExecution() {
  if (!demo || !demo.pendingOut) return;
  const cand = demo.players.find(p => p.id === demo.pendingOut.id);
  if (!cand || !cand.alive) { demo.pendingOut = null; demo.phase = 'tally'; renderDemo(); demoShowWait('Kandidat sudah mati', 'Tidak ada eksekusi hari ini.', () => demoNextRound(), 'Lanjut ke Malam ' + (demo.round + 1)); return; }
  demo.phase = 'execution';
  demo.executionVotes = {};
  renderDemo();
  if (demo.narrator) { demoBotsExecutionAndTally(); return; }
  if (demo.pendingOut && demo.me.id === demo.pendingOut.id) {
    demoShowWait('⚖️ Keputusan Eksekusi', 'Kamu kandidatnya — kandidat tidak ikut memilih Gantung/Selamatkan. Desa yang memutuskan.', () => demoBotsExecutionAndTally(), 'Lihat hasil');
    return;
  }
  if (!demo.me.alive || demoBlockedVoter(demo.me)) {
    demoShowWait('⚖️ Keputusan Eksekusi', 'Kamu tidak bisa voting eksekusi. Bot akan memutuskan.', () => demoBotsExecutionAndTally(), 'Lihat hasil');
  }
}
function demoCastExecution(choice) {
  if (!demo || demo.phase !== 'execution' || !demo.me.alive || demo.narrator) return;
  if (demo.pendingOut && demo.me.id === demo.pendingOut.id) { err('Kandidat eksekusi tidak ikut memilih.'); return; }
  if (choice === 'selamatkan' && demo.saveCooldown) { err('Selamatkan lagi cooldown.'); return; }
  demo.executionVotes[demo.me.id] = choice;
  renderDemo();
  demoBotsExecutionAndTally();
}
function demoBotsExecutionAndTally() {
  if (!demo || demo.phase !== 'execution') return;
  for (const p of demo.players.filter(x => x.alive && x.bot && !demoBlockedVoter(x) && !(demo.pendingOut && x.id === demo.pendingOut.id))) {
    if (demo.executionVotes[p.id]) continue;
    demo.executionVotes[p.id] = (!demo.saveCooldown && Math.random() < 0.35) ? 'selamatkan' : 'gantung';
  }
  const gen = demo._gen;
  setTimeout(() => { if (!demo || demo._gen !== gen || demo.phase !== 'execution') return; demoTallyExecution(); }, 700);
}
function demoTallyExecution() {
  if (!demo || !demo.pendingOut) return;
  const po = demo.pendingOut;
  let hang = 0, save = 0;
  const detailParts = [];
  for (const p of demo.players.filter(x => x.alive)) {
    if (p.id === po.id) { detailParts.push(`${p.name} kandidat — tidak ikut memilih`); continue; }
    if (demoBlockedVoter(p)) { detailParts.push(`${p.name} tidak bisa voting`); continue; }
    const c = demo.executionVotes[p.id];
    if (!c) { detailParts.push(`${p.name} tidak milih (suara hangus)`); continue; }
    if (c === 'selamatkan') save++; else hang++;
    detailParts.push(`${p.name} → ${c === 'selamatkan' ? 'Selamatkan' : 'Gantung'}`);
  }
  const detail = detailParts.join(' • ');
  if (!demo.saveCooldown && save > hang) {
    demo.saveCooldown = true;
    demo.pendingOut = null;
    demo.phase = 'tally';
    demoAddHistory('execution', 'Selamatkan menang', `${detail} — Gantung ${hang} vs Selamatkan ${save}. ${po.name} batal digantung; Selamatkan cooldown berikutnya. Veto Wali Kota tidak terpakai.`, `Desa memilih menyelamatkan ${po.name} — dia batal digantung hari ini.`);
    renderDemo();
    demoShowWait('🕊️ Selamatkan menang', `${po.name} diselamatkan desa (${save}–${hang}). Eksekusi berikutnya Selamatkan cooldown.`, () => demoNextRound(), 'Lanjut ke Malam ' + (demo.round + 1));
    return;
  }
  demoAddHistory('execution', 'Gantung menang', `${detail} — Gantung ${hang} vs Selamatkan ${save}${demo.saveCooldown ? ' (Selamatkan cooldown)' : ''}.`, `Desa memutuskan menggantung ${po.name}.`);
  const out = demo.players.find(p => p.id === po.id);
  if (!out || !out.alive) { demo.pendingOut = null; demoNextRound(); return; }
  const mayor = demo.players.find(p => p.alive && p.role === 'mayor');
  if (mayor && mayor.id !== out.id && !demo.mayorVetoUsed) {
    demo.phase = 'veto';
    renderDemo();
    if (demo.me.id === mayor.id && demo.me.alive && !demo.narrator) {
      demoShowWait('👑 Veto Wali Kota', `Gantung menang. Kamu Wali Kota — putuskan: setujui hukuman ${po.name} atau batalkan?`, () => {}, 'Pilih di bawah');
      return;
    }
    const approve = Math.random() < 0.7;
    demo.mayorVetoUsed = true;
    demoSay('Sistem', approve ? `Wali Kota menyetujui hukuman ${po.name}.` : `Wali Kota membatalkan hukuman ${po.name}.`);
    if (!approve) {
      demo.pendingOut = null;
      demo.phase = 'tally';
      demoAddHistory('veto', 'Veto Wali Kota', `Wali Kota membatalkan hukuman ${po.name}. Tidak ada yang dikeluarkan hari ini.${demo.saveCooldown ? ' Cooldown Selamatkan lanjut.' : ''}`, `Wali Kota membatalkan hukuman ${po.name} — desa tidak jadi menggantung siapa pun hari ini.`);
      renderDemo();
      demoShowWait('👑 Veto Wali Kota', `Wali Kota membatalkan hukuman ${po.name}. Tidak ada yang dikeluarkan hari ini.`, () => demoNextRound(), 'Lanjut ke Malam ' + (demo.round + 1));
      return;
    }
    demoAddHistory('veto', 'Veto Wali Kota', `Wali Kota menyetujui hukuman ${po.name}.`, `Wali Kota menyetujui hukuman — ${po.name} digantung.`);
    demo.pendingOut = null;
    demoFinishTally(out, po.totals, po.entries);
    return;
  }
  demo.pendingOut = null;
  demoFinishTally(out, po.totals, po.entries);
}
function demoMayorVeto(approve) {
  if (!demo || demo.phase !== 'veto' || !demo.pendingOut) return;
  demo.mayorVetoUsed = true;
  const po = demo.pendingOut; demo.pendingOut = null;
  const out = demo.players.find(p => p.id === po.id);
  if (!approve) {
    demo.phase = 'tally';
    demoAddHistory('veto', 'Veto Wali Kota', `Wali Kota membatalkan hukuman ${po.name}. Tidak ada yang dikeluarkan hari ini.${demo.saveCooldown ? ' Cooldown Selamatkan lanjut.' : ''}`, `Wali Kota membatalkan hukuman ${po.name} — desa tidak jadi menggantung siapa pun hari ini.`);
    renderDemo();
    demoShowWait('👑 Veto Wali Kota', `Kamu membatalkan hukuman ${po.name}. Tidak ada yang dikeluarkan hari ini.`, () => demoNextRound(), 'Lanjut ke Malam ' + (demo.round + 1));
    return;
  }
  demoAddHistory('veto', 'Veto Wali Kota', `Wali Kota menyetujui hukuman ${po.name}.`, `Wali Kota menyetujui hukuman — ${po.name} digantung.`);
  if (!out || !out.alive) { demoNextRound(); return; }
  demoFinishTally(out, po.totals, po.entries);
}
function demoFinishTally(out, totals, entries) {
  demo.saveCooldown = false;
  if (out.role === 'tanner') { demoEndGame(`Badut (${out.name}) menang! Dia berhasil dikeluarkan lewat voting.`, 'tanner'); return; }
  const deaths = demoKill(out, 'dikeluarkan lewat voting');
  demo._pendingDeaths = deaths;
  demoHunterCheck(deaths, () => demoAfterTally(out, deaths, totals, entries));
}
function demoAfterTally(out, deaths, totals, entries) {
  if (!demo) return;
  demo.phase = 'tally';
  const nameOf = id => { const p = demo.players.find(x => x.id === id); return p ? p.name : id; };
  const recap = `Rekap suara: ${entries.map(([id, n]) => `${nameOf(id)}: ${n}`).join(', ')}.${demo.skipCount ? ` Skip: ${demo.skipCount} suara.` : ''} ${out.name} (${ROLES[out.role]}) dikeluarkan.` + (deaths.length > 1 ? ` Ikut mati: ${deaths.slice(1).map(p => p.name).join(', ')}.` : '');
  const win = demoCheckWin();
  if (win) { demoEndGame(win.text, win.winner); return; }
  renderDemo();
  demoShowWait('Hasil voting', recap, () => demoNextRound(), 'Lanjut ke Malam ' + (demo.round + 1));
}
// Sheriff demo: menembak kapan saja mulai Ronde 2 (2 peluru). Salah menembak Good Side
// -> Sheriff ikut mati. Wolf Cub yang ditembak membuat pack murka.
function demoSheriffShot(targetId) {
  if (!demo || !demo.me || demo.me.role !== 'sheriff' || !demo.me.alive) return false;
  if ((demo.me.bullets || 0) <= 0) return false;
  if (demo.round === 1) return false; // Sheriff tidak bisa menembak di Ronde 1 (nerf 2026-12-06)
  if (!['night', 'morning', 'discussion', 'voting', 'runoff', 'defense', 'execution'].includes(demo.phase)) return false;
  const target = demo.players.find(p => p.id === targetId);
  if (!target || !target.alive || target.id === 'me') return false;
  demo.me.bullets--;
  sfxPlay('gunshot'); // Polisi menembak (juga kalau dipanggil langsung, bukan lewat tombol)
  const targetGood = demoEffectiveTeam(target) === 'village';
  const deaths = demoKill(target, 'ditembak Sheriff'); // murka Cub (kalau target Cub) sudah dicatat demoKill
  if (target.role === 'hunter') {
    const cands = demo.players.filter(p => p.alive && p.id !== target.id);
    if (cands.length) { const t2 = cands[Math.floor(Math.random() * cands.length)]; deaths.push(...demoKill(t2, 'ditembak Pemburu')); demoAddHistory('hunter', `${target.name} menembak ${t2.name}`, `Pemburu ${target.name} mati dan sempat menembak ${t2.name} (acak).`, `${target.name} tidak mati sendirian — dia membawa ${t2.name} bersamanya.`); }
  }
  if (targetGood) {
    deaths.push(...demoKill(demo.me, 'salah menembak Good Side'));
    demoSay('Sistem', `Polisi ${demo.me.name} salah menembak ${target.name} (Pihak Baik) dan ikut mati.`);
  } else {
    demoSay('Sistem', `Polisi ${demo.me.name} menembak ${target.name} (${ROLES[target.role]}).`);
  }
  demoAddHistory('sheriff', `Polisi menembak ${target.name}`, `${demo.me.name} menembak ${target.name} (${ROLES[target.role]}).${targetGood ? ` Salah sasaran — ${demo.me.name} ikut mati.` : ''} Sisa peluru: ${demo.me.bullets}.`, `${demo.me.name} menarik pelatuk — ${target.name} tumbang.${targetGood ? ' Tapi dia salah sasaran, dan Polisi ikut tumbang.' : ''}`);
  const win = demoCheckWin();
  if (win) { demoEndGame(win.text, win.winner); return true; }
  if (demo.phase === 'execution' && demo.pendingOut) {
    const cand = demo.players.find(p => p.id === demo.pendingOut.id);
    if (!cand || !cand.alive) {
      const nm = demo.pendingOut.name; demo.pendingOut = null; demo.phase = 'tally';
      demoAddHistory('execution', 'Eksekusi batal', `Polisi menembak ${nm} sebelum keputusan eksekusi — eksekusi batal.`, `${nm} ditembak Polisi — desa tidak jadi memutuskan.`);
      renderDemo();
      demoShowWait('Eksekusi batal', `Kandidat ${nm} ditembak Polisi — eksekusi batal.`, () => demoNextRound(), 'Lanjut ke Malam ' + (demo.round + 1));
      return true;
    }
  }
  if (demo.phase === 'defense' && demo.pendingOut) {
    const cand = demo.players.find(p => p.id === demo.pendingOut.id);
    if (!cand || !cand.alive) {
      demo.pendingOut = null; demo.phase = 'tally';
      renderDemo();
      demoShowWait('Pembelaan batal', 'Kandidat sudah mati sebelum eksekusi.', () => demoNextRound(), 'Lanjut ke Malam ' + (demo.round + 1));
      return true;
    }
  }
  if (demo.phase === 'runoff' && demo.runoff) {
    demo.runoff.candidates = demo.runoff.candidates.filter(id => { const c = demo.players.find(p => p.id === id); return c && c.alive; });
    for (const vid of Object.keys(demo.runoff.votes)) {
      const voter = demo.players.find(p => p.id === vid);
      if (!voter || !voter.alive || !demo.runoff.candidates.includes(demo.runoff.votes[vid].targetId)) delete demo.runoff.votes[vid];
    }
    if (demo.runoff.candidates.length === 1) {
      const out = demo.players.find(p => p.id === demo.runoff.candidates[0]);
      const ctx = demo.runoff; demo.runoff = null; demo.skipCooldown = false;
      demo.pendingOut = { id: out.id, name: out.name, votes: 0, totals: {}, entries: [[out.id, 0]], detail: ctx.detail, totalsStr: ctx.totals, skipVotes: ctx.skipVotes || 0 };
      demoStartDefense();
      return true;
    }
    if (!demo.runoff.candidates.length) {
      demo.runoff = null; demo.phase = 'tally';
      renderDemo();
      demoShowWait('Voting ulang batal', 'Semua kandidat voting ulang sudah mati — tidak ada yang digantung.', () => demoNextRound(), 'Lanjut ke Malam ' + (demo.round + 1));
      return true;
    }
  }
  renderDemo();
  return true;
}
function demoNextRound() {
  if (!demo) return;
  demo.round++; demoStartRound();
}
function demoCheckWin() {
  const alive = demo.players.filter(p => p.alive);
  if (!alive.length) return { winner: 'village', text: 'Tidak ada yang tersisa.' };
  const blight = alive.find(p => p.role === 'blight');
  if (blight && alive.length > 0) {
    const infectedAlive = alive.filter(p => p.infected).length;
    if (infectedAlive >= Math.ceil((alive.length - 1) * 0.90)) return { winner: 'blight', text: `Wabah (${blight.name}) menang! ${infectedAlive} dari ${alive.length} pemain hidup sudah terinfeksi wabah.` }; // Ambang 75% -> 90% dari pemain hidup selain Blight (nerf 2026-12-06)
  }
  if (alive.length === 1 && alive[0].role === 'serial') return { winner: 'serial', text: `Pembunuh Berantai (${alive[0].name}) menang sendirian.` };
  if (alive.length === 1 && alive[0].role === 'lone') return { winner: 'lone', text: `Serigala Tunggal (${alive[0].name}) menang sendirian.` };
  if (alive.length === 1 && (alive[0].role === 'doppel' || alive[0].role === 'survivor')) return { winner: alive[0].role, text: `${ROLES[alive[0].role]} (${alive[0].name}) menang sendirian — yang tersisa hanya dia.` };
  if (alive.length === 2 && alive[0].loverId === alive[1].id) return { winner: 'lovers', text: `Sepasang kekasih (${alive[0].name} & ${alive[1].name}) menang bersama.` };
  const wolves = alive.filter(p => demoEffectiveTeam(p) === 'wolf');
  const villagers = alive.filter(p => demoEffectiveTeam(p) === 'village');
  const survivorAlive = alive.find(p => p.role === 'survivor');
  const survNote = survivorAlive ? ` Penyintas (${survivorAlive.name}) juga menang karena masih hidup.` : '';
  if (!wolves.length) return { winner: 'village', text: 'Semua tim Serigala sudah habis. Warga menang!' + survNote };
  if (settings.badWinMode === 'habisi') {
    const goodAlive = alive.filter(p => { const f = demoFactionOf(p); return f === 'good' || f === 'Mayor'; });
    if (!goodAlive.length) return { winner: 'wolf', text: 'Semua Pihak Baik sudah habis. Serigala menang!' + survNote };
  } else if (wolves.length >= villagers.length && villagers.length > 0) return { winner: 'wolf', text: 'Jumlah Serigala sudah sama dengan Warga. Serigala menang!' + survNote };
  if (wolves.length === 0 && villagers.length === 0) return { winner: 'neutral', text: 'Hanya peran netral yang tersisa.' };
  return null;
}
function demoEndGame(text, winner) {
  if (!demo) return;
  demoAddHistory('game', 'Game selesai', text, text);
  demo.phase = 'ended'; demo.winText = text; demo.winner = winner || null; demo.nightStep = null; demo.awaiting = null;
  renderDemo();
  demoSay('Sistem', text);
}

// Hook untuk pengujian otomatis (tidak memengaruhi permainan normal).
window.__werewolfRoom = {
  showDemoRoom,
  getRoom: () => ({ mode: roomMode, dealt: roomDealt, isHost: roomIsHost, readyCount: roomReadyCount(), total: roomPlayers.length, players: roomPlayers.map(p => ({ id: p.id, name: p.name, ready: p.ready, bot: !!p.bot })) }),
  clickReady: () => $('btn-ready').click(),
  clickDeal: () => $('btn-deal').click(),
  dealDisabled: () => $('btn-deal').disabled,
  roomVisible: () => !$('view-room').classList.contains('hidden'),
  gameVisible: () => !$('view-game').classList.contains('hidden'),
  explainerBuilt: () => !!($('btn-guide-room') || $('btn-guide-home')),
  clickOwnRoomCard: () => { const c = document.querySelector('.room-card.me.flippable'); if (c) { c.click(); return true; } return false; },
  clickOtherRoomCard: () => { const c = document.querySelector('.room-card:not(.me)'); if (c) { c.click(); return true; } return false; },
  ownRoomRevealed: () => roomRevealed,
  ownRoomFlipped: () => roomFlipped,
  playVisible: () => !$('btn-play').classList.contains('hidden'),
  clickPlay: () => $('btn-play').click(),
  ownRoomRoleText: () => { const b = document.querySelector('.room-card.me .flip-back'); return b ? b.textContent : ''; },
};
window.__werewolfDemo = {
  getDemo: () => demo,
  startDemo,
  startRound: () => demoStartRound(),
  render: () => renderDemo(),
  myCardFlipped: () => myCardFlipped,
  turnVisible: () => !$('night-turn').classList.contains('hidden'),
  turnTitle: () => $('turn-title').textContent,
  turnStatus: () => $('turn-status').textContent,
  turnBarClass: () => $('turn-bar').className,
  dawnVisible: () => !$('dawn-box').classList.contains('hidden'),
  dawnText: () => $('dawn-text').textContent,
  dawnCountdownText: () => $('dawn-count').textContent,
  clickDawnNext: () => $('btn-dawn-next').click(),
  dawnNextVisible: () => !$('dawn-box').classList.contains('hidden'),
  skipBtnClass: () => $('btn-turn-skip').className,
  skipBtnText: () => $('btn-turn-skip').textContent,
  endVisible: () => !$('end-box').classList.contains('hidden'),
  endBannerClass: () => $('end-box').className,
  endTitle: () => $('win-title').textContent,
  endIsFirstInGame: () => { const vg = $('view-game'); return vg.children[1] === $('end-box'); },
  endGame: (text, winner) => demoEndGame(text, winner),
  typingVisible: () => !!document.querySelector('#chat-log .typing'),
  topbarText: () => $('tb-phase').textContent,
  topbarVisible: () => getComputedStyle($('mini-header')).display !== 'none',
  demoPickNight: (id, step) => demoPickNight(id, step || (demo && demo.nightStep)),
  demoCastVote,
  demoCastAbstain,
  demoCastSkip,
  demoSpeakerDone,
  demoRaiseHand,
  demoDefenseDone,
  demoCastExecution,
  demoTallyExecution,
  demoDiscussion: () => demo && demo.discussion,
  demoSkipCooldown: () => !!(demo && demo.skipCooldown),
  demoSaveCooldown: () => !!(demo && demo.saveCooldown),
  setDiscussionMode: v => { settings.discussionMode = v; const el = $('discussion-mode'); if (el) el.value = v; return settings.discussionMode; },
  setBadWinMode: v => { settings.badWinMode = v; const el = $('bad-win-mode'); if (el) el.value = v; return settings.badWinMode; },
  turnCfg: () => demo && demo.turnCfgSec,
  turnDur: () => demo && demo.turnDurSec,
  skipBotTurn: () => demoSkipBotTurn(),
  turnTimerText: () => $('turn-timer').textContent,
  skipTurnVisible: () => !$('btn-turn-skip').classList.contains('hidden'),
  skipTurn: () => { const b = $('btn-turn-skip'); if (b && !b.classList.contains('hidden')) { b.click(); return true; } return false; },
  lastMsg: () => demo && demo.lastMsg,
  lastMsgText: () => $('last-msg-text').textContent,
  morningWaitVisible: () => !$('phase-msg').classList.contains('hidden'),
  testShowWait: (t, d) => demoShowWait(t, d, () => {}),
  waitBtnText: () => $('btn-demo-wait-next').textContent,
  abstainVisible: () => !$('btn-abstain').closest('#vote-box').classList.contains('hidden'),
  clickAbstain: () => $('btn-abstain').click(),
  clickVoteLock: () => { const b = $('btn-vote-lock'); if (b) b.click(); return !!b; },
  clickVoteCancel: () => { const b = $('btn-vote-cancel'); if (b) b.click(); return !!b; },
  votePick: () => votePick,
  voteConfirmVisible: () => { const el = $('vote-confirm'); return !!el && !el.classList.contains('hidden'); },
  votePickedText: () => { const el = $('vote-picked-text'); return el ? el.textContent : ''; },
  voteStatusText: () => $('vote-status').textContent,
  voteProgressText: () => { const el = $('vote-progress'); return el ? el.textContent : ''; },
  demoVoteProgress: () => demoVoteProgress(),
  confirmAdvanceIfVoting: st => confirmAdvanceIfVoting(st),
  demoRunoffBotChoice: (pid, cands) => { const pl = demo.players.find(x => x.id === pid); return pl ? demoRunoffBotChoice(pl, cands) : null; },
  demoLastEvent: () => demo && demo.lastEvent,
  demoPasarBonusUsed: () => !!(demo && demo.pasarBonusUsed),
  abstainCount: () => demo && demo.abstainCount,
  userVoted: () => demo && demo.userVoted,
  demoWitchHeal, demoWitchPoison, demoWitchSkip, demoWitchDone,
  // ---- Hook peran teman + 5 event baru (2026-12-05) ----
  roleGalleryCount: () => Object.keys(ROLES).length,
  roleGalleryNames: () => Object.keys(ROLES).map(k => ROLES[k]),
  eventCount: () => Object.keys(EVENTS).length,
  demoFactionOf: role => demoFactionOf({ role }),
  demoFactionOfPlayer: id => { const pl = demo.players.find(p => p.id === id); return pl ? demoFactionOf(pl) : null; },
  demoNightSteps: () => demo ? [...demo.nightSteps] : [],
  demoNightStep: () => demo && demo.nightStep,
  demoAwaiting: () => demo && demo.awaiting,
  demoSheriffShot: id => demoSheriffShot(id),
  demoMayorVeto: a => demoMayorVeto(a),
  demoPendingOut: () => demo && demo.pendingOut,
  demoPhaseRaw: () => demo && demo.phase,
  vetoBoxVisible: () => !$('veto-box').classList.contains('hidden'),
  vetoText: () => $('veto-text').textContent,
  vetoApproveVisible: () => !$('btn-veto-approve').classList.contains('hidden'),
  clickVetoApprove: () => $('btn-veto-approve').click(),
  clickVetoCancel: () => $('btn-veto-cancel').click(),
  sheriffBoxVisible: () => !$('sheriff-box').classList.contains('hidden'),
  sheriffText: () => $('sheriff-text').textContent,
  clickSheriffTarget: id => { const b = document.querySelector(`#sheriff-targets button[data-id="${id}"]`); if (b) { b.click(); return true; } return false; },
  clickSheriffConfirm: () => { const b = $('btn-sheriff-confirm'); if (b) { b.click(); return true; } return false; },
  demoBullets: () => demo && demo.me && demo.me.bullets,
  demoShields: () => demo && demo.me && demo.me.shields,
  demoMeRole: () => demo && demo.me && demo.me.role,
  demoMeWolves: () => demo && demo.me && demo.me.wolves,
  demoMeGuardianMayor: () => demo && demo.me && demo.me.guardianMayor,
  demoMeSibling: () => demo && demo.me && demo.me.sibling,
  demoPlayer: id => { const pl = demo.players.find(p => p.id === id); return pl ? { ...pl } : null; },
  demoSetPlayerRole: (id, role) => { const pl = demo.players.find(p => p.id === id); if (!pl) return false; pl.role = role; demoInitPlayer(pl); demoLinkSiblings(demo.players); demo.mayorName = (demo.players.find(p => p.role === 'mayor') || {}).name || null; renderDemo(); return true; },
  demoSetEvent: ev => { demo.event = ev; demoApplyEventEffects(); renderDemo(); return demo.event; },
  demoQuakeIds: () => demo && demo.quakeIds,
  demoPlagueId: () => demo && demo.plagueId,
  demoEnraged: () => demo && demo.enraged,
  demoSetEnraged: v => { demo.enraged = !!v; return demo.enraged; },
  demoInfectedCount: () => demo ? demo.players.filter(p => p.infected).length : 0,
  demoCheckWin: () => demoCheckWin(),
  demoKillPlayer: id => { const pl = demo.players.find(p => p.id === id); if (!pl) return null; return demoKill(pl, 'test'); },
  demoResolveNight: () => demoResolveNight(),
  demoBeginNightSteps: () => demoBeginNightSteps(),
  demoNextNightStep: () => demoNextNightStep(),
  demoBotStep: step => demoBotStep(step),
  demoWitchRevive, demoWitchSacrifice,
  presetCounts: (preset, n) => presetCounts(preset, n),
  demoTallyVotes: () => demoTallyVotes(),
  demoTallyRunoff: () => demoTallyRunoff(),
  demoRunoff: () => demo && demo.runoff,
  demoWolfRunoff: () => demo && demo.wolfRunoff,
  demoFinalizeWolfVote: () => demoFinalizeWolfVote(),
  demoFinalizeWolfRunoff: () => demoFinalizeWolfRunoff(),
  demoStartVoting: () => demoStartVoting(),
  demoStartDiscussion: () => demoStartDiscussion(),
  demoStartDefense: () => demoStartDefense(),
  demoStartExecution: () => demoStartExecution(),
  demoSetExecutionVotes: v => { demo.executionVotes = v; return demo.executionVotes; },
  demoSetSkipCooldown: v => { demo.skipCooldown = !!v; return demo.skipCooldown; },
  demoSetSaveCooldown: v => { demo.saveCooldown = !!v; return demo.saveCooldown; },
  demoFinishTally: (out, totals, entries) => demoFinishTally(out, totals, entries),
  demoMeDoctorVictims: () => demo && demo.me && demo.me.doctorVictims,
  demoNight: () => demo && demo.night,
  demoSetNight: o => { Object.assign(demo.night, o); return demo.night; },
  demoSetSteps: steps => { demo.nightSteps = steps; demo.nightStepIndex = 0; demoNextNightStep(); return demo.nightSteps; },
  demoClearBotTimeout: () => { clearTimeout(demo.botTurnTimeout); clearInterval(demo.turnInt); clearTimeout(demo.dawnTimeout); clearInterval(demo.dawnInt); return true; },
  demoSetRound: r => { demo.round = r; renderDemo(); return demo.round; },
  demoStartRound: () => { demoStartRound(); return demo.round; },
  demoSetPhase: ph => { demo.phase = ph; renderDemo(); return demo.phase; },
  demoSetVotes: v => { demo.votes = v; return demo.votes; },
  sorcererChecks: () => ({ ...sorcererChecks }),
  investigatorChecks: () => ({ ...investigatorChecks }),
  chatFabVisible: () => !$('btn-chat-fab').classList.contains('hidden'),
  chatDrawerOpen: () => !$('chat-drawer').classList.contains('hidden'),
  openChat: () => openChatDrawer(),
  closeChat: () => closeChatDrawer(),
  clickChatClose: () => { const b = $('btn-chat-close'); if (b) { b.click(); return true; } return false; },
  clickChatFab: () => { const b = $('btn-chat-fab'); if (b) { b.click(); return true; } return false; },
  infoPairChildren: () => [...document.querySelectorAll('#info-pair > *')].map(e => e.id),
  infoPairDisplay: () => getComputedStyle($('info-pair')).display,
  infoPairDirection: () => getComputedStyle($('info-pair')).display === 'flex' ? getComputedStyle($('info-pair')).flexDirection : '',
  eventBoxHidden: () => $('event-box').classList.contains('hidden'),
  eventBannerHidden: () => !document.getElementById('event-banner'), // banner oranye terpisah sudah dihapus — tidak ada lagi elemennya
  phaseMsgVisible: () => !$('phase-msg').classList.contains('hidden'),
  phaseMsgTitle: () => $('demo-wait-title').textContent,
  phaseMsgText: () => $('demo-wait-desc').textContent,
  phaseMsgAfterInfoPair: () => { const vg = $('view-game'); const kids = [...vg.children]; return kids.indexOf($('phase-msg')) === kids.indexOf($('info-pair')) + 1; },
  // Sejak Lanjut event pindah ke bawah info-pair: info-pair -> Lanjut -> phase-msg.
  phaseMsgAfterEventNext: () => { const vg = $('view-game'); const kids = [...vg.children]; return kids.indexOf($('btn-event-next')) === kids.indexOf($('info-pair')) + 1 && kids.indexOf($('phase-msg')) === kids.indexOf($('btn-event-next')) + 1; },
  eventBoxTitle: () => $('event-title').textContent,
  eventBoxText: () => $('event-text').textContent,
  // ---- Hook Narator Demo (2026-12-05) ----
  demoNarratorOn: () => !!(demo && demo.narrator),
  demoNarratorPanelVisible: () => !$('narrator-panel').classList.contains('hidden'),
  demoNarratorNext: () => demoNarratorNext(),
  demoNarratorPickEvent: k => demoNarratorPickEvent(k),
  demoEventAwaitingPick: () => !!(demo && demo.eventAwaitingPick),
  demoMeIsNarrator: () => !!(demo && demo.me && demo.me.isNarrator),
  demoPlayersAllBots: () => !!(demo && demo.players.length && demo.players.every(p => p.bot)),
  demoPlayersCount: () => demo ? demo.players.length : 0,
  demoPlayers: () => demo ? demo.players.map(p => ({ id: p.id, name: p.name, role: p.role, bot: !!p.bot })) : [],
  demoNarrScript: () => $('narr-script').textContent,
  lobbyNarratorWrapHidden: () => { const w = $('narrator-toggle-wrap'); return !!(w && w.classList.contains('hidden')); },
  lobbyNarratorHintHidden: () => { const h = $('narrator-toggle-hint'); return !!(h && h.classList.contains('hidden')); },
  lobbyNarratorHintText: () => { const h = $('narrator-toggle-hint'); return h ? h.textContent : ''; },
  lobbyCountLine: () => $('lobby-count-line').textContent,
  roomNarratorCardVisible: () => { const c = $('narrator-card'); return !!(c && !c.classList.contains('hidden')); },
  roomNarratorCardText: () => { const c = $('narrator-card'); return c ? c.textContent : ''; },
  openDemoLobby: () => { myName = myName || 'Kamu'; showLocalLobby('demo', null, true); },
  narrEventPickVisible: () => !$('narr-event-pick').classList.contains('hidden'),
  narrTiebreakExists: () => !!$('narr-tiebreak'),
  narrSkipTimerExists: () => !!$('btn-narr-skip-timer'),
  narrNextLabel: () => $('btn-narr-next').textContent,
  narrNextHint: () => { const h = $('narr-next-hint'); return h ? h.textContent : ''; },
  phaseMsgBtnVisible: () => !$('btn-demo-wait-next').classList.contains('hidden'),
  discussNextVisible: () => !$('btn-discuss-next').classList.contains('hidden'),
  dawnNextVisible: () => !$('btn-dawn-next').classList.contains('hidden'),
  narrDashboardText: () => $('narr-roles').textContent,
  // ---- Hook History Narator (2026-12-05) ----
  narrTabActive: () => narrTab,
  narrTabCount: () => document.querySelectorAll('.narr-tab').length,
  setNarrTab: t => { narrTab = t; if (state) renderNarratorPanel(state); else if (demo) renderDemo(); return narrTab; },
  narrHistoryText: () => $('narr-history').textContent,
  narrHistoryRoundCount: () => document.querySelectorAll('#narr-history .hist-round').length,
  narrStoryText: () => { const el = document.querySelector('#narr-history .story-text'); return el ? el.textContent : ''; },
  narrHistoryVisible: () => !$('narr-body-history').classList.contains('hidden'),
  narrNextVisibleInPanel: () => { const p = $('narrator-panel'); return !!p && !p.classList.contains('hidden') && !$('btn-narr-next').classList.contains('hidden'); },
  clickNarrAnnounce: () => { const b = document.querySelector('#narr-history button[data-narr-act="announce"]'); if (b) { b.click(); return true; } return false; },
  clickNarrCopy: () => { const b = document.querySelector('#narr-history button[data-narr-act="copy"]'); if (b) { b.click(); return true; } return false; },
  demoHistory: () => demo ? (demo.history || []) : [],
  demoHistoryCount: () => demo ? (demo.history || []).length : 0,
  demoPhase: () => demo && demo.phase,
  demoRound: () => demo && demo.round,
  clickNarratorNext: () => { const b = $('btn-narr-next'); if (b && !$('narrator-panel').classList.contains('hidden')) { b.click(); return true; } return false; },
  clickNarratorEventPick: ev => { const b = document.querySelector(`#narr-event-grid button[data-ev="${ev}"]`); if (b) { b.click(); return true; } return false; },
  demoChatAsNarrator: text => demoChat(text),
  chatLogText: () => $('chat-log').textContent,
  // ---- Hook WW voting + Narator (2026-12-05) ----
  wolfTallyText: () => $('wolf-tally').textContent,
  wolfTallyVisible: () => !$('wolf-tally').classList.contains('hidden'),
  wolfVotes: () => demo && demo.wolfVotes,
  wolfChoice: () => demo && demo.night && demo.night.wolfChoice,
  forceWolfVotes: votes => { if (!demo || !demo.night) return null; demo.wolfVotes = votes; demoUpdateWolfTally(); demoFinalizeWolfVote(); renderDemo(); return demo.night.wolfChoice; },
  clickNightConfirm: () => { const b = $('btn-night-confirm'); if (b) { b.click(); return true; } return false; },
  nightConfirmVisible: () => !$('night-confirm').classList.contains('hidden'),
  nightPickedText: () => $('night-picked-text').textContent,
  clickNightTarget: id => { const b = document.querySelector(`#night-targets button[data-id="${id}"]`); if (b) { b.click(); return true; } return false; },
  narratorCheckboxExists: () => !!$('narrator-mode'), // checkbox homepage sudah dihapus — harus false
  lobbyNarratorToggleExists: () => !!$('narrator-toggle'),
  lobbyNarratorToggleLabel: () => { const r = $('narrator-toggle-row'); return r ? r.textContent : ''; },
  lobbyNarratorToggleChecked: () => { const t = $('narrator-toggle'); return !!(t && t.checked); },
  lobbyNarratorToggleRowHidden: () => { const r = $('narrator-toggle-row'); return !!(r && r.classList.contains('hidden')); },
  lobbyNarratorCardVisible: () => { const c = $('lobby-narrator-card'); return !!(c && !c.classList.contains('hidden')); },
  lobbyNarratorCardText: () => { const c = $('lobby-narrator-card'); return c ? c.textContent : ''; },
  lobbyPlayersCount: () => document.querySelectorAll('#player-list li').length,
  setNarratorMode: v => { const t = $('narrator-toggle'); if (!t) return false; t.checked = !!v; t.dispatchEvent(new window.Event('change')); return settings.narratorMode; },
  narratorSettingsVisible: () => !$('narrator-settings').classList.contains('hidden'),
  eventModeValue: () => $('event-mode') && $('event-mode').value,
  setEventMode: v => { settings.eventMode = v; const s = $('event-mode'); if (s) s.value = v; return settings.eventMode; },
  narratorPanelVisible: () => !$('narrator-panel').classList.contains('hidden'),
  narrScriptText: () => $('narr-script').textContent,
  simulateNarratorState: () => {
    if (!demo) return false;
    const s = { phase: demo.phase, round: demo.round, code: 'DEMO', timerEndsAt: 0, timerLabel: '', event: demo.event || null, nightStep: demo.nightStep || null, me: { id: 'narr1', name: 'Nanda', role: null, roleName: 'Narator', roleDesc: 'Pengendali game.', isNarrator: true, alive: true, isHost: true, lovers: [], masons: [], wolves: [], witchPotions: null }, players: demo.players, morning: demo.morning || null, votes: null, voteTotals: null, abstainCount: 0, chat: demo.chat, wolfChat: [], winner: null, winText: null, settings, narrator: { name: 'Nanda', connected: true }, narrScript: 'Malam telah tiba, para Serigala bangunlah.', allRoles: demo.players.map(p => ({ id: p.id, name: p.name, role: p.role, roleName: ROLES[p.role], alive: p.alive })), wolfTally: null, history: demo.history || [] };
    renderGame(s);
    return true;
  },
  animeLoaded: () => typeof window.anime === 'function',
  animeVersion: () => (window.anime && window.anime.version) || '',
  chatBadgeText: () => $('chat-badge').textContent,
  chatBadgeHidden: () => $('chat-badge').classList.contains('hidden'),
  phaseBgClass: () => document.body.className,
  hasPhaseLabel: () => !!document.getElementById('phase-label'),
  hasMorningBox: () => !!document.getElementById('morning-box'),
  lastMsgBoxCount: () => document.querySelectorAll('#last-msg-box').length,
  witchHealUsed: () => !!(demo && demo.night && demo.night.witchRevive),
  witchReviveTarget: () => demo && demo.night && demo.night.witchRevive,
  witchSacrificeTarget: () => demo && demo.night && demo.night.witchSacrifice,
  witchPoisonTarget: () => demo && demo.night && demo.night.witchPoison,
  witchPotions: () => demo && demo.me && demo.me.potions,
  witchAwaiting: () => demo && demo.awaiting,
  seerChecks: () => ({ ...seerChecks }),
  seerBoxVisible: () => !$('seer-box').classList.contains('hidden'),
  seerBoxText: () => $('seer-results').textContent,
  clickSeerCard: id => { const c = document.querySelector(`.gcard.seer-checked[data-id="${id}"]`); if (c) { c.click(); return true; } return false; },
  seerCardFlipped: id => { const c = document.querySelector(`.gcard.seer-checked[data-id="${id}"]`); return !!(c && c.classList.contains('flipped')); },
  forceUserRole: role => {
    if (!demo || !ROLES[role]) return false;
    demo.me.role = role; demo.players[0].role = role;
    if (role === 'witch' && !demo.me.potions) demo.me.potions = { revive: 1, poison: 1, sacrifice: 0 };
    if (role === 'sheriff') demo.me.bullets = 2;
    if (role === 'survivor') demo.me.shields = 2;
    demoSyncMe(); renderDemo(); return true;
  },
  // ---- Hook 7 perbaikan (2026-12-06) ----
  manualGroupCollapsed: key => !!manualGroupsCollapsed[key],
  clickManualGroup: key => { const b = document.querySelector('.manual-group-head[data-group="' + key + '"]'); if (b) { b.click(); return true; } return false; },
  manualRowCount: () => document.querySelectorAll('#role-manual .manual-row').length,
  manualGroupBadge: key => { const b = document.querySelector('.manual-group-head[data-group="' + key + '"] .badge'); return b ? b.textContent : ''; },
  manualGroupCount: () => document.querySelectorAll('#role-manual .manual-group').length,
  setManualMode: v => { settings.manual = !!v; const mb = $('manual'); if (mb) mb.checked = !!v; if (v) applyPresetToManual(settings.preset, lobbyPlayerCount()); renderRoleManual(); updateLobbyMeta(); return settings.manual; },
  clickManualRole: (role, d) => { const b = document.querySelector('#role-manual button[data-role="' + role + '"][data-d="' + d + '"]'); if (b) { b.click(); return true; } return false; },
  timerSliderKeys: () => [...document.querySelectorAll('#timers [data-timer]')].map(e => e.dataset.timer),
  timerSliderValue: k => { const el = document.querySelector('#timers [data-timer="' + k + '"]'); return el ? Number(el.value) : null; },
  setTimerSlider: (k, v) => { const el = document.querySelector('#timers [data-timer="' + k + '"]'); if (!el) return false; el.value = String(v); el.dispatchEvent(new window.Event('input')); return settings.timers[k]; },
  timerSimpleKeys: () => [...document.querySelectorAll('#timers-simple [data-timer-simple]')].map(e => e.dataset.timerSimple),
  timerSimpleValue: k => { const el = document.querySelector('#timers-simple [data-timer-simple="' + k + '"]'); return el ? Number(el.value) : null; },
  setTimerSimple: (k, v) => { const el = document.querySelector('#timers-simple [data-timer-simple="' + k + '"]'); if (!el) return false; el.value = String(v); el.dispatchEvent(new window.Event('input')); return settings.timers[k === 'night' ? 'werewolf' : k]; },
  timerDetailHidden: () => $('timers').classList.contains('hidden'),
  clickTimerDetail: () => { const b = $('timer-detail-toggle'); if (b) { b.click(); return true; } return false; },
  timerDetailToggleText: () => $('timer-detail-toggle').textContent,
  timerPresetValue: () => $('timer-preset').value,
  timerNightHintVisible: () => !$('timer-night-hint').classList.contains('hidden'),
  chatWolfTabVisible: () => !$('chat-tab-wolf').classList.contains('hidden'),
  chatTab: () => chatTab,
  clickChatTab: t => { const b = $(t === 'wolf' ? 'chat-tab-wolf' : 'chat-tab-village'); if (b) { b.click(); return true; } return false; },
  chatLogText: () => $('chat-log').textContent,
  chatTitleText: () => $('chat-title').textContent,
  chatInputPlaceholder: () => $('chat-in').placeholder,
  chatBadgeCount: () => { const b = $('chat-badge'); return b && !b.classList.contains('hidden') ? b.textContent : '0'; },
  demoMirageActivate: () => demoMirageActivate(),
  demoMirageSkip: () => demoMirageSkip(),
  demoNightMirageActive: () => !!(demo && demo.night && demo.night.mirageActive),
  mirageOnVisible: () => !!document.getElementById('btn-mirage-on'),
  clickMirageOn: () => { const b = $('btn-mirage-on'); if (b) { b.click(); return true; } return false; },
  clickMirageSkip: () => { const b = $('btn-mirage-skip'); if (b) { b.click(); return true; } return false; },
  turnDesc: () => $('turn-desc').textContent,
  wsHintText: () => $('ws-hint').textContent,
  wsDotOff: () => { const d = $('ws-dot'); return !!(d && d.classList.contains('off')); },
  reconnectBannerVisible: () => !$('reconnect-banner').classList.contains('hidden'),
  reconnectBannerText: () => $('reconnect-banner').textContent,
  homeNamePlaceholder: () => $('name').placeholder,
  lobbyValidationText: () => $('lobby-validation').textContent,
  roleTotalText: () => $('role-total').textContent,
  sfxPlayed: () => [...sfxPlayedLog],
  sfxClearLog: () => { sfxPlayedLog = []; },
  sfxMuted: () => sfxMuted,
  sfxBtnText: () => $('btn-sfx') ? $('btn-sfx').textContent : '',
  clickSfxToggle: () => { const b = $('btn-sfx'); if (b) { b.click(); return true; } return false; },
  sfxUnlock: () => sfxPreload(),
  sfxVolumes: () => ({ ...SFX_VOL }),
  sfxFiles: () => ({ ...SFX_FILES }),
  sfxEmbedded: () => (typeof SFX_DATA !== 'undefined' && !!SFX_DATA) ? Object.keys(SFX_DATA) : [],
};
