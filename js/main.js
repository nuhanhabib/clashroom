// App flow: safety -> profile (name + shirt scan) -> home -> lobby -> match.
import { CONFIG } from './config.js';
import { Camera, loadPoseDetector, FrameSampler, centerColor, cameraErrorMessage } from './vision.js';
import { rgbCss } from './color.js';
import { HostSession, ClientSession } from './net.js';
import { Match } from './game.js';
import { sound } from './sound.js';

const $ = sel => document.querySelector(sel);

const store = {
  get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* storage unavailable */ } },
};

function randomKey() {
  const a = new Uint8Array(12);
  crypto.getRandomValues(a);
  return Array.from(a, b => b.toString(16).padStart(2, '0')).join('');
}

const app = {
  profile: null,
  draft: null,
  session: null,
  me: null,
  code: null,
  roster: [],
  similar: [],
  match: null,
  detector: null,
  detectorState: 'loading',
  camera: new Camera(),
  sampler: new FrameSampler(240),
  wakeLock: null,
  scanResult: null,
  afterScan: null,
};

/* ---------------- helpers ---------------- */

function show(id) {
  document.querySelectorAll('.screen').forEach(s => { s.hidden = s.id !== id; });
}

let toastTimer = null;
function toast(msg, ms = 3500) {
  const t = $('#toast');
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, ms);
}

function esc(s) {
  return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function setThumb(el, dataUrl, emptyText) {
  if (dataUrl) {
    el.style.backgroundImage = `url("${dataUrl}")`;
    el.classList.remove('empty');
    el.textContent = '';
  } else {
    el.style.backgroundImage = '';
    if (emptyText) { el.classList.add('empty'); el.textContent = emptyText; }
  }
}

function setSwatch(el, rgb) {
  el.style.background = rgb ? rgbCss(rgb) : '';
}

async function goFullscreenLandscape() {
  try {
    const el = document.documentElement;
    if (!document.fullscreenElement && el.requestFullscreen) await el.requestFullscreen({ navigationUI: 'hide' });
  } catch (e) { /* not supported (e.g. iPhone) */ }
  try { if (screen.orientation && screen.orientation.lock) await screen.orientation.lock('landscape'); } catch (e) { /* not supported */ }
}

async function keepAwake(on) {
  try {
    if (on && 'wakeLock' in navigator && !app.wakeLock) {
      app.wakeLock = await navigator.wakeLock.request('screen');
      app.wakeLock.addEventListener('release', () => { app.wakeLock = null; });
    } else if (!on && app.wakeLock) {
      await app.wakeLock.release();
      app.wakeLock = null;
    }
  } catch (e) { /* not supported */ }
}

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && app.match) keepAwake(true);
});

/* ---------------- body detector ---------------- */

function detectorText() {
  if (app.detectorState === 'ready') return 'Body detector ready ✓';
  if (app.detectorState === 'failed') return 'Body detector failed to load — check your internet and reload the page.';
  return 'Loading body detector…';
}

function refreshDetectorStatus() {
  $('#detector-status').textContent = detectorText();
  $('#lobby-detector').textContent = detectorText();
}

function startDetector() {
  app.detectorState = 'loading';
  refreshDetectorStatus();
  loadPoseDetector().then(d => {
    app.detector = d;
    app.detectorState = 'ready';
    if (app.match) app.match.detector = d;
    refreshDetectorStatus();
  }).catch(err => {
    console.error(err);
    app.detectorState = 'failed';
    refreshDetectorStatus();
  });
}

/* ---------------- safety ---------------- */

$('#safety-agree').addEventListener('change', e => { $('#safety-continue').disabled = !e.target.checked; });
$('#safety-continue').addEventListener('click', () => {
  store.set('cs-agreed', true);
  sound.unlock();
  routeStart();
});

/* ---------------- profile ---------------- */

function openProfile() {
  app.draft = { ...(app.profile || {}) };
  $('#profile-name').value = app.draft.name || '';
  renderProfile();
  show('screen-profile');
}

function renderProfile() {
  setThumb($('#profile-thumb'), app.draft.thumb, 'No shirt yet');
  setSwatch($('#profile-swatch'), app.draft.rgb);
  $('#profile-save').disabled = !($('#profile-name').value.trim() && app.draft.lab);
}

$('#profile-name').addEventListener('input', renderProfile);
$('#profile-scan').addEventListener('click', () => {
  app.draft.name = $('#profile-name').value;
  openScanner();
});
$('#profile-save').addEventListener('click', () => {
  const name = $('#profile-name').value.trim().slice(0, 16);
  if (!name || !app.draft.lab) return;
  app.profile = {
    key: (app.profile && app.profile.key) || randomKey(),
    name, rgb: app.draft.rgb, lab: app.draft.lab, thumb: app.draft.thumb,
  };
  store.set('cs-profile', app.profile);
  openHome();
});

/* ---------------- shirt scanner ---------------- */

async function openScanner() {
  app.scanResult = null;
  scanMode(false);
  show('screen-scan');
  app.camera.attach($('#scan-video'));
  try {
    await app.camera.start(app.camera.facing);
  } catch (e) {
    console.error(e);
    closeScanner();
    toast(cameraErrorMessage(e), 10000);
  }
}

function scanMode(result) {
  $('#scan-result').hidden = !result;
  $('#scan-capture').hidden = result;
  $('#scan-flip').hidden = result;
  $('#scan-retake').hidden = !result;
  $('#scan-use').hidden = !result;
  document.querySelector('.scan-box').hidden = result;
}

function closeScanner() {
  app.camera.views.delete($('#scan-video'));
  app.camera.stop();
  $('#profile-name').value = app.draft.name || '';
  renderProfile();
  show('screen-profile');
}

function makeThumb(video) {
  const c = document.createElement('canvas');
  c.width = c.height = 96;
  const vw = video.videoWidth, vh = video.videoHeight;
  const side = Math.min(vw, vh) * 0.6;
  c.getContext('2d').drawImage(video, (vw - side) / 2, (vh - side) / 2, side, side, 0, 0, 96, 96);
  return c.toDataURL('image/jpeg', 0.7);
}

$('#scan-capture').addEventListener('click', () => {
  const v = $('#scan-video');
  const frame = app.sampler.grab(v);
  if (!frame) { toast('Camera is not ready yet.'); return; }
  const color = centerColor(frame, 0.2);
  const thumb = makeThumb(v);
  app.scanResult = { ...color, thumb };
  $('#scan-photo').src = thumb;
  setSwatch($('#scan-swatch'), color.rgb);
  scanMode(true);
});
$('#scan-retake').addEventListener('click', () => { app.scanResult = null; scanMode(false); });
$('#scan-flip').addEventListener('click', () => app.camera.flip().catch(() => toast('Could not switch camera.')));
$('#scan-cancel').addEventListener('click', closeScanner);
$('#scan-use').addEventListener('click', () => {
  if (app.scanResult) {
    app.draft.rgb = app.scanResult.rgb;
    app.draft.lab = app.scanResult.lab;
    app.draft.thumb = app.scanResult.thumb;
  }
  closeScanner();
});

/* ---------------- home ---------------- */

function openHome() {
  const p = app.profile;
  $('#home-name').textContent = p.name;
  setSwatch($('#home-swatch'), p.rgb);
  setThumb($('#home-thumb'), p.thumb);
  refreshDetectorStatus();
  show('screen-home');
}

$('#home-edit').addEventListener('click', openProfile);
$('#home-code').addEventListener('input', e => {
  e.target.value = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, CONFIG.CODE_LENGTH);
});

async function withBusy(btn, fn) {
  const label = btn.textContent;
  btn.disabled = true;
  btn.textContent = '…';
  try { await fn(); } finally { btn.disabled = false; btn.textContent = label; }
}

$('#home-create').addEventListener('click', e => withBusy(e.currentTarget, async () => {
  sound.unlock();
  goFullscreenLandscape();
  const s = new HostSession(app.profile, onMessage);
  try {
    await s.open();
    app.session = s;
  } catch (err) {
    s.close();
    toast(err.message);
  }
}));

$('#home-join').addEventListener('click', e => withBusy(e.currentTarget, async () => {
  const code = $('#home-code').value.trim().toUpperCase();
  if (code.length !== CONFIG.CODE_LENGTH) { toast(`Enter the ${CONFIG.CODE_LENGTH}-letter room code.`); return; }
  sound.unlock();
  goFullscreenLandscape();
  const s = new ClientSession(app.profile, code, onMessage);
  app.session = s;
  try {
    await s.open();
  } catch (err) {
    if (app.session === s) app.session = null;
    toast(err.message);
  }
}));

$('#home-practice').addEventListener('click', async () => {
  sound.unlock();
  goFullscreenLandscape();
  if (app.detectorState === 'failed') startDetector();
  if (app.detectorState !== 'ready') toast('Body detector is still loading — targets appear once it is ready.');
  startMatch({ practice: true });
});

/* ---------------- lobby ---------------- */

function renderLobby() {
  $('#lobby-code').textContent = app.code || '';
  const host = app.session && app.session.isHost;
  const names = new Map(app.roster.map(p => [p.id, p.name]));
  $('#lobby-players').innerHTML = app.roster.map(p => `
    <div class="lp ${p.connected === false ? 'offline' : ''}">
      <div class="thumb" style="${p.thumb ? `background-image:url('${p.thumb}')` : ''}"></div>
      <div style="min-width:0;flex:1">
        <div class="lp-name">${esc(p.name)}</div>
        <div class="lp-sub">${p.id === app.me ? 'You' : ''}${p.isHost ? (p.id === app.me ? ' · Host' : 'Host') : ''}</div>
        <div class="bar" style="background:${p.rgb ? rgbCss(p.rgb) : '#555'}"></div>
      </div>
    </div>`).join('');

  if (app.similar.length) {
    $('#lobby-warning').hidden = false;
    $('#lobby-warning').innerHTML = app.similar.map(([a, b]) =>
      `⚠ <b>${esc(names.get(a) || '?')}</b> and <b>${esc(names.get(b) || '?')}</b> have very similar shirts — the game may mix them up. One of them should change shirt and scan again.`).join('<br>');
  } else {
    $('#lobby-warning').hidden = true;
  }

  const n = app.roster.length;
  const need = Math.max(0, CONFIG.MIN_PLAYERS - n);
  $('#lobby-status').textContent = `${n}/${CONFIG.MAX_PLAYERS} players` +
    (need ? ` · waiting for ${need} more` : host ? ' · ready to start' : ' · waiting for the host to start');
  $('#lobby-start').hidden = !host;
  $('#lobby-start').disabled = need > 0;
  refreshDetectorStatus();
}

$('#lobby-code').addEventListener('click', () => {
  if (navigator.clipboard && app.code) navigator.clipboard.writeText(app.code).then(() => toast('Code copied')).catch(() => {});
});
$('#lobby-start').addEventListener('click', () => {
  sound.unlock();
  if (app.session && app.session.isHost) app.session.send({ t: 'start' });
});
$('#lobby-leave').addEventListener('click', () => leaveSession());

function leaveSession(message) {
  endMatch();
  if (app.session) app.session.close();
  app.session = null;
  app.roster = [];
  app.similar = [];
  app.code = null;
  if (message) toast(message);
  openHome();
}

/* ---------------- match ---------------- */

function startMatch({ practice = false } = {}) {
  endMatch();
  app.match = new Match({
    root: $('#screen-game'),
    camera: app.camera,
    detector: app.detector,
    session: practice ? null : app.session,
    me: practice ? 'me' : app.me,
    roster: practice ? [] : app.roster,
    practice,
    onLeave: () => {
      if (practice) { endMatch(); openHome(); }
      else leaveSession();
    },
    onPlayAgain: () => { if (app.session && app.session.isHost) app.session.send({ t: 'lobby' }); },
  });
  show('screen-game');
  keepAwake(true);
  app.camera.start('environment').catch(e => {
    console.error(e);
    toast(cameraErrorMessage(e), 10000);
  });
  return app.match;
}

function endMatch() {
  if (app.match) {
    app.match.destroy();
    app.match = null;
  }
  app.camera.stop();
  keepAwake(false);
}

/* ---------------- network messages ---------------- */

function onMessage(msg) {
  switch (msg.t) {
    case 'welcome':
      app.me = msg.you;
      app.code = msg.code;
      renderLobby();
      show('screen-lobby');
      break;
    case 'roster':
      app.roster = msg.players;
      app.similar = msg.similar || [];
      if (app.match) app.match.setRoster(app.roster);
      else renderLobby();
      break;
    case 'start': {
      const m = app.match && !app.match.practice ? app.match : startMatch();
      m.handle(msg);
      break;
    }
    case 'lobby':
      endMatch();
      renderLobby();
      show('screen-lobby');
      break;
    case 'closed':
      leaveSession(msg.reason || 'Disconnected.');
      break;
    case 'state': case 'hurt': case 'hitok': case 'feed': case 'end':
      if (app.match) app.match.handle(msg);
      break;
  }
}

/* ---------------- start ---------------- */

function routeStart() {
  if (!store.get('cs-agreed')) { show('screen-safety'); return; }
  if (!app.profile || !app.profile.lab || !app.profile.name) { openProfile(); return; }
  openHome();
}

function init() {
  const saved = store.get('cs-profile');
  if (saved && saved.key) app.profile = saved;
  if (!window.isSecureContext || !navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    const e = new Error('insecure');
    e.name = 'InsecureContext';
    toast(cameraErrorMessage(e), 10000);
  }
  startDetector();
  routeStart();
}

init();
