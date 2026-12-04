// Werewolf — client ringan (tanpa framework, tanpa aset eksternal).
// Mode multiplayer: konek ke server WebSocket lewat window.WS_URL (config.js).
// Mode demo: lawan bot, semua jalan lokal di browser.
'use strict';
const $ = id => document.getElementById(id);
const ROLES = {
  werewolf: 'Werewolf', villager: 'Warga', seer: 'Peramal', doctor: 'Dokter', witch: 'Witch',
  hunter: 'Pemburu', cupid: 'Cupid', mayor: 'Wali Kota', apprentice: 'Murid Peramal',
  mason: 'Mason', minion: 'Pengkhianat', alpha: 'Serigala Alpha', lone: 'Lone Wolf',
  lycan: 'Lycan', tanner: 'Tanner',
};
const TIMER_DEFS = [
  ['werewolf', 'Werewolf pilih korban', 30], ['seer', 'Peramal cek', 20],
  ['doctor', 'Dokter lindungi', 20], ['witch', 'Witch pakai ramuan', 20],
  ['voting', 'Voting', 30], ['discussion', 'Diskusi (detik)', 120],
];
const EVENTS = {
  bulan_purnama: 'Bulan Purnama — Werewolf pilih 2 korban.',
  kabut: 'Kabut Tebal — voting anonim.', gerhana: 'Gerhana Bulan — Werewolf & Peramal tidak beraksi.',
  anjing: 'Anjing Menggonggong — tim 1 pemain terungkap pagi ini.',
  badai: 'Badai Petir — semua aksi malam gagal.', wabah: 'Wabah — 1 pemain tidak bisa voting.',
  pasar: 'Pasar Gelap — Witch dapat ramuan ekstra (kalau tidak ada Witch, Dokter lindungi 2).',
  sunyi: 'Malam Sunyi — Werewolf istirahat.',
};
let ws = null, state = null, myName = '', demo = null;
let settings = { preset: 'klasik', manual: false, roleCounts: {}, timers: { werewolf: 30, seer: 20, doctor: 20, witch: 20, voting: 30, discussion: 120 } };

function show(id) { for (const v of ['view-home', 'view-lobby', 'view-game']) $(v).classList.toggle('hidden', v !== id); }
function err(msg) { const e = $('home-err'); if (e) e.textContent = msg || ''; const g = $('game-err'); if (g) g.textContent = msg || ''; }
function connect() {
  const url = window.WS_URL || '';
  if (!url) { err('Server belum diisi: buka config.js dan isi window.WS_URL dengan alamat wss:// Railway kamu. Mode Demo tetap bisa dimainkan.'); return null; }
  const s = new WebSocket(url);
  s.onmessage = ev => { try { onServer(JSON.parse(ev.data)); } catch (_) {} };
  s.onclose = () => err('Koneksi ke server terputus. Coba reconnect / refresh.');
  s.onerror = () => err('Tidak bisa terhubung ke server. Periksa window.WS_URL di config.js.');
  return s;
}
function send(obj) { if (ws && ws.readyState === 1) ws.send(JSON.stringify(obj)); }

$('ws-hint').textContent = window.WS_URL ? 'Server terhubung: ' + window.WS_URL : 'Mode multiplayer belum aktif (WS_URL kosong). Isi config.js setelah deploy Railway, atau main Mode Demo dulu.';
$('btn-create').onclick = () => {
  myName = $('name').value.trim(); if (!myName) return err('Isi namamu dulu.');
  ws = connect(); if (!ws) return;
  ws.onopen = () => send({ type: 'create_room', name: myName, settings });
};
$('btn-join').onclick = () => {
  myName = $('name').value.trim(); const code = $('code').value.trim().toUpperCase();
  if (!myName || !code) return err('Isi nama dan kode room.');
  ws = connect(); if (!ws) return;
  ws.onopen = () => send({ type: 'join_room', name: myName, code });
};
$('btn-demo').onclick = () => { myName = $('name').value.trim() || 'Kamu'; startDemo(); };

// ---- Lobby ----
function renderTimers() {
  $('timers').innerHTML = TIMER_DEFS.map(([k, label, def]) => {
    const v = settings.timers[k];
    const max = k === 'discussion' ? 180 : 60, min = k === 'discussion' ? 60 : 5;
    return `<div class="timer-row"><span>${label}</span><input type="range" min="${min}" max="${max}" step="5" value="${v}" data-timer="${k}"><b>${v} dtk</b></div>`;
  }).join('');
  document.querySelectorAll('[data-timer]').forEach(el => el.oninput = () => {
    settings.timers[el.dataset.timer] = Number(el.value);
    el.parentElement.querySelector('b').textContent = el.value + ' dtk';
    if (ws) send({ type: 'update_settings', settings });
  });
}
function renderRoleManual() {
  const box = $('role-manual');
  box.classList.toggle('hidden', !settings.manual);
  if (!settings.manual) return;
  box.innerHTML = Object.keys(ROLES).map(r => {
    const c = settings.roleCounts[r] || 0;
    return `<div class="timer-row"><span>${ROLES[r]}</span><span><button data-role="${r}" data-d="-1">−</button> <b>${c}</b> <button data-role="${r}" data-d="1">+</button></span></div>`;
  }).join('') + '<p class="hint">Warga mengisi sisa. Minimal 1 Werewolf.</p>';
  box.querySelectorAll('button').forEach(b => b.onclick = () => {
    const r = b.dataset.role;
    settings.roleCounts[r] = Math.max(0, (settings.roleCounts[r] || 0) + Number(b.dataset.d));
    renderRoleManual(); if (ws) send({ type: 'update_settings', settings });
  });
}
$('preset').onchange = e => { settings.preset = e.target.value; if (ws) send({ type: 'update_settings', settings }); };
$('manual').onchange = e => { settings.manual = e.target.checked; renderRoleManual(); if (ws) send({ type: 'update_settings', settings }); };
$('btn-start').onclick = () => send({ type: 'start_game' });
$('btn-leave').onclick = () => { send({ type: 'leave' }); show('view-home'); state = null; };
$('btn-copy').onclick = () => { if (state) navigator.clipboard?.writeText(state.code); };

function onServer(s) {
  if (s.type === 'error') return err(s.message);
  if (s.type === 'seer_result') { alert(`Hasil cek Peramal: ${s.result.name} — ${s.result.isWolf ? 'WEREWOLF' : 'bukan Werewolf'}`); return; }
  if (s.type !== 'state') return;
  state = s; err('');
  if (s.phase === 'lobby') {
    show('view-lobby'); $('room-code').textContent = s.code;
    $('player-list').innerHTML = s.players.map(p => `<li><span>${p.name}${p.isHost ? ' 👑' : ''}</span><span>${p.connected ? 'online' : 'offline'}</span></li>`).join('');
    const isHost = s.me && s.me.isHost;
    $('host-controls').classList.toggle('hidden', !isHost);
    $('lobby-note').textContent = isHost ? 'Kamu Room Master. Atur peran & timer, lalu mulai.' : 'Menunggu host memulai…';
    if (isHost) { renderTimers(); renderRoleManual(); }
    return;
  }
  show('view-game'); renderGame(s);
}

// ---- Render game ----
let timerInt = null;
function renderGame(s) {
  $('phase-label').textContent = `Ronde ${s.round} — ${{ lobby: 'Lobby', night: '🌙 Malam', morning: '🌅 Pagi', discussion: '💬 Diskusi', voting: '🗳️ Voting', tally: 'Hasil voting', ended: 'Selesai' }[s.phase] || s.phase}`;
  const eb = $('event-banner');
  if (s.event && s.phase !== 'lobby') { eb.classList.remove('hidden'); eb.textContent = '🎲 Event: ' + (EVENTS[s.event] || s.eventName || s.event); } else eb.classList.add('hidden');
  // Timer hitung mundur (dari server).
  clearInterval(timerInt);
  const tick = () => { const left = s.timerEndsAt ? Math.max(0, Math.ceil((s.timerEndsAt - Date.now()) / 1000)) : 0; $('timer').textContent = s.timerEndsAt ? `${s.timerLabel || ''} ${left} dtk` : ''; };
  tick(); timerInt = setInterval(tick, 500);
  // Kartu peran.
  const me = s.me;
  $('role-card').classList.toggle('hidden', !me || !me.role);
  if (me && me.role) {
    const info = $('role-info');
    info.innerHTML = `<b>${me.roleName}</b><p>${me.roleDesc || ''}</p>` +
      (me.wolves && me.wolves.length ? `<p>🐺 Pack: ${me.wolves.map(w => w.name).join(', ')}</p>` : '') +
      (me.masons && me.masons.length ? `<p>🧱 Mason lain: ${me.masons.join(', ')}</p>` : '') +
      (me.lovers && me.lovers.length ? `<p>❤️ Kekasihmu ada di game ini.</p>` : '') +
      (me.witchPotions ? `<p>🧪 Ramuan: heal ${me.witchPotions.heal}×, racun ${me.witchPotions.poison}×</p>` : '');
  }
  // Aksi malam: hanya kalau giliran peranmu.
  const nb = $('night-box'); const myTurn = s.phase === 'night' && me && me.alive && (
    (s.nightStep === 'werewolf' && ['werewolf', 'alpha', 'lone'].includes(me.role)) ||
    (s.nightStep === 'seer' && me.role === 'seer') ||
    (s.nightStep === 'doctor' && me.role === 'doctor') ||
    (s.nightStep === 'witch' && me.role === 'witch') ||
    (s.nightStep === 'cupid' && me.role === 'cupid') ||
    (s.nightStep === 'alpha' && me.role === 'alpha'));
  nb.classList.toggle('hidden', !myTurn);
  if (myTurn) {
    const labels = { werewolf: ['Pilih korban', 'Pilih 1 pemain untuk diserang malam ini.'], seer: ['Cek 1 pemain', 'Pilih pemain yang mau dicek.'], doctor: ['Lindungi 1 pemain', 'Pilih pemain yang dilindungi malam ini.'], witch: ['Pakai ramuan?', 'Centang heal untuk selamatkan korban, atau pilih target racun.'], cupid: ['Jodohkan 2 pemain', 'Pilih 2 pemain jadi sepasang kekasih.'], alpha: ['Ubah 1 warga?', 'Sekali saja: pilih warga untuk diubah jadi Werewolf, atau lewati.'] };
    $('night-title').textContent = labels[s.nightStep][0]; $('night-desc').textContent = labels[s.nightStep][1];
    const alive = s.players.filter(p => p.alive && p.id !== me.id);
    $('night-targets').innerHTML = alive.map(p => `<button data-id="${p.id}">${p.name}</button>`).join('') + `<button data-id="">Lewati</button>`;
    $('night-targets').querySelectorAll('button').forEach(b => b.onclick = () => {
      if (s.nightStep === 'werewolf') send({ type: 'night_action', targetId: b.dataset.id || undefined, targetIds: b.dataset.id ? [b.dataset.id] : [] });
      else if (s.nightStep === 'witch') send({ type: 'night_action', heal: true });
      else send({ type: 'night_action', targetId: b.dataset.id || undefined });
      nb.classList.add('hidden');
    });
  }
  // Pagi.
  const mb = $('morning-box');
  if (s.morning && (s.phase === 'morning' || s.phase === 'discussion')) {
    mb.classList.remove('hidden');
    $('morning-text').innerHTML = s.morning.deaths && s.morning.deaths.length
      ? 'Mati semalam: ' + s.morning.deaths.map(d => `${d.name} (${d.roleName})`).join(', ')
      : 'Tidak ada yang mati semalam.' +
      (s.morning.dogReveal ? `<br>🐕 Anjing menggonggong: ${s.morning.dogReveal.name} ternyata ${s.morning.dogReveal.isWolf ? 'tim Werewolf' : 'bukan Werewolf'}.` : '');
  } else mb.classList.add('hidden');
  // Voting.
  const vb = $('vote-box');
  vb.classList.toggle('hidden', s.phase !== 'voting');
  if (s.phase === 'voting' && me && me.alive) {
    $('vote-targets').innerHTML = s.players.filter(p => p.alive && p.id !== me.id).map(p => `<button data-id="${p.id}">${p.name}</button>`).join('');
    $('vote-targets').querySelectorAll('button').forEach(b => b.onclick = () => send({ type: 'vote', targetId: b.dataset.id }));
  }
  if (s.voteTotals) $('vote-totals').textContent = s.event === 'kabut' ? 'Voting anonim (Kabut Tebal): hanya total suara.' : 'Suara: ' + Object.entries(s.voteTotals).map(([id, n]) => `${(s.players.find(p => p.id === id) || {}).name || id}: ${n}`).join(', ');
  // Daftar pemain, chat, akhir.
  $('game-players').innerHTML = s.players.map(p => `<li class="${p.alive ? '' : 'dead'}"><span>${p.name}${p.id === (me && me.id) ? ' (kamu)' : ''}${p.isHost ? ' 👑' : ''}</span><span>${p.alive ? 'hidup' : 'mati'}</span></li>`).join('');
  $('chat-log').innerHTML = (s.chat || []).map(c => `<div><b>${c.name}:</b> ${c.text}</div>`).join('');
  const end = $('end-box');
  end.classList.toggle('hidden', s.phase !== 'ended');
  if (s.phase === 'ended') {
    $('win-title').textContent = s.winText || 'Game selesai';
    $('all-roles').innerHTML = s.players.map(p => `<li><span>${p.name}</span><span>${ROLES[p.role] || p.role || '?'}</span></li>`).join('');
    $('btn-again').classList.toggle('hidden', !(me && me.isHost));
  }
}
$('btn-role').onclick = () => { $('role-info').classList.toggle('hidden'); $('btn-role').textContent = $('role-info').classList.contains('hidden') ? '🔒 Ketuk untuk lihat peranmu' : '🙈 Sembunyikan peranmu'; };
$('btn-chat').onclick = () => { const t = $('chat-in').value.trim(); if (!t) return; if (demo) demoChat(t); else send({ type: 'chat', text: t }); $('chat-in').value = ''; };
$('btn-again').onclick = () => send({ type: 'play_again' });

// ---- Mode Demo (lawan bot, lokal) ----
const BOT_NAMES = ['Raka', 'Sari', 'Budi', 'Maya', 'Dimas', 'Lina', 'Joko', 'Putri', 'Andi', 'Nina', 'Fajar'];
function startDemo() {
  const names = shuffle([...BOT_NAMES]).slice(0, 7);
  const players = [{ id: 'me', name: myName, alive: true, isHost: true, bot: false }, ...names.map((n, i) => ({ id: 'bot' + i, name: n, alive: true, bot: true }))];
  const roles = shuffle(['werewolf', 'werewolf', 'seer', 'doctor', 'witch', 'hunter', 'villager', 'villager']);
  players.forEach((p, i) => p.role = roles[i]);
  demo = { players, round: 1, log: [], chat: [], phase: 'night', me: players[0] };
  show('view-game');
  demoSay('Sistem', `Mode Demo: kamu ${ROLES[demo.me.role]}. Bot akan beraksi otomatis.`);
  renderDemo();
  setTimeout(demoNight, 1200);
}
function shuffle(a) { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
function demoSay(name, text) { demo.chat.push({ name, text }); renderDemo(); }
function demoChat(text) { demoSay(myName, text); const bots = demo.players.filter(p => p.bot && p.alive); const b = bots[Math.floor(Math.random() * bots.length)]; if (b) setTimeout(() => demoSay(b.name, ['Aku curiga sama ' + bots[0].name + '...', 'Bukan aku, sumpah!', 'Tenang, kita voting yang paling mencurigakan aja.', 'Hmm, semalam siapa yang diam saja?'][Math.floor(Math.random() * 4)]), 900); }
function renderDemo() {
  const s = { phase: demo.phase, round: demo.round, code: 'DEMO', timerEndsAt: 0, timerLabel: '', event: null, nightStep: null, me: demo.me, players: demo.players, morning: demo.morning || null, votes: null, voteTotals: demo.voteTotals || null, chat: demo.chat, winner: null, winText: null, settings };
  renderGame(s);
}
function demoNight() {
  if (!demo) return;
  const alive = demo.players.filter(p => p.alive);
  const wolves = alive.filter(p => ['werewolf', 'alpha', 'lone'].includes(p.role));
  const victim = alive.filter(p => !wolves.includes(p))[Math.floor(Math.random() * Math.max(1, alive.filter(p => !wolves.includes(p)).length))];
  const doc = alive.find(p => p.role === 'doctor');
  const saved = doc && Math.random() < 0.5 ? victim : null;
  demo.morning = { deaths: [], note: '' };
  if (victim && victim !== saved) { victim.alive = false; demo.morning.deaths.push({ id: victim.id, name: victim.name, role: victim.role, roleName: ROLES[victim.role] }); }
  demo.phase = 'discussion';
  demoSay('Sistem', demo.morning.deaths.length ? `${demo.morning.deaths[0].name} mati semalam.` : 'Tidak ada yang mati semalam.');
  renderDemo();
  setTimeout(demoVote, 2500);
}
function demoVote() {
  if (!demo) return;
  demo.phase = 'voting'; renderDemo();
  const alive = demo.players.filter(p => p.alive);
  const target = alive.filter(p => p.id !== 'me')[Math.floor(Math.random() * Math.max(1, alive.length - 1))];
  if (target) { target.alive = false; demoSay('Sistem', `${target.name} dikeluarkan lewat voting (${ROLES[target.role]}).`); }
  const wolves = demo.players.filter(p => p.alive && ['werewolf', 'alpha', 'lone', 'minion'].includes(p.role));
  const villagers = demo.players.filter(p => p.alive && !['werewolf', 'alpha', 'lone', 'minion', 'tanner'].includes(p.role));
  if (!wolves.length) { demo.phase = 'ended'; demoSay('Sistem', 'Warga menang!'); }
  else if (wolves.length >= villagers.length) { demo.phase = 'ended'; demoSay('Sistem', 'Werewolf menang!'); }
  else { demo.round++; demo.phase = 'night'; setTimeout(demoNight, 2000); }
  renderDemo();
}
