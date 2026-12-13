// One match (or practice session) on this phone: camera, aiming, shooting and HUD.
import { CONFIG } from './config.js';
import { FrameSampler, bodyGeometry, hitTest, torsoColor } from './vision.js';
import { labDistance, rgbCss } from './color.js';
import { sound, vibrate } from './sound.js';

const PART_LABEL = { head: 'HEAD', torso: 'BODY', arm: 'ARM', leg: 'LEG', boom: 'BOOM' };
const $ = (root, sel) => root.querySelector(sel);

export class Match {
  constructor({ root, camera, detector, session, me, roster, practice = false, onLeave, onPlayAgain }) {
    this.root = root;
    this.camera = camera;
    this.detector = detector;
    this.session = session;
    this.me = me;
    this.practice = practice;
    this.onLeave = onLeave;
    this.onPlayAgain = onPlayAgain;

    this.video = $(root, '#game-video');
    this.debugCanvas = $(root, '#debug-canvas');
    this.sampler = new FrameSampler(160);

    this.players = new Map();
    this.learned = new Map();   // per-phone adapted shirt colours
    this.setRoster(roster || []);

    this.hp = CONFIG.MAX_HP;
    this.alive = true;
    this.ammo = CONFIG.MAG_SIZE;
    this.reloading = false;
    this.reloadTimer = null;
    this.firing = false;
    this.fireStart = 0;
    this.lastShot = 0;
    this.lastOnTarget = 0;
    this.aiming = false;
    this.debug = false;
    this.grenades = CONFIG.GRENADES;
    this.throwing = false;
    this.boomSentUntil = 0;
    this.detectInterval = CONFIG.DETECT_INTERVAL_MS;
    this.grenadeTimer = null;

    this.phase = practice ? 'playing' : 'countdown';
    this.startLocal = 0;
    this.endLocal = 0;
    this.countdownShown = -1;

    this.bodies = [];
    this.tracks = new Map();
    this.lastDetect = 0;
    this.lastPeople = 0;
    this.people = [];          // person boxes from the person detector
    this.peopleAt = 0;
    this.seen = [];            // recent bodies, to require a body to be seen a few times
    this.target = null;
    this.sticky = null;
    this.streak = { n: 0, t: 0 };
    this.gun = null;
    this.leaveArmed = 0;
    this.hintAt = 0;
    this.ended = false;

    this._bind();
    this.camera.attach(this.video);
    this._resetHud();
    import('./gun3d.js')
      .then(m => m.getGun($(root, '#gun-canvas')))
      .then(g => {
        if (this.destroyed) return;
        this.gun = g;
        g.setAiming(false);
        g.setDown(!this.alive);
        g.setVisible(true);
        g.start();
      })
      .catch(e => console.warn('3D gun unavailable', e));
    this.raf = requestAnimationFrame(() => this._loop());
  }

  /* ---------- setup ---------- */

  _bind() {
    const r = this.root;
    this._handlers = [];
    const on = (el, ev, fn, opts) => { el.addEventListener(ev, fn, opts); this._handlers.push([el, ev, fn, opts]); };

    const fire = $(r, '#fire-btn');
    on(fire, 'pointerdown', e => {
      e.preventDefault();
      sound.unlock();
      this.firing = true;
      this.fireStart = performance.now();
      fire.classList.add('pressed');
    });
    const stop = () => { this.firing = false; fire.classList.remove('pressed'); };
    on(fire, 'pointerup', stop);
    on(fire, 'pointercancel', stop);
    on(fire, 'pointerleave', stop);

    on($(r, '#aim-btn'), 'click', () => this.setAiming(!this.aiming));
    on($(r, '#reload-btn'), 'click', () => this.startReload());
    on($(r, '#grenade-btn'), 'click', () => this.throwGrenade());
    on($(r, '#leave-btn'), 'click', () => this._leaveTap());
    on($(r, '#debug-btn'), 'click', () => { this.debug = !this.debug; this.debugCanvas.hidden = !this.debug; });
    on($(r, '#spectate-btn'), 'click', () => { $(r, '#down-overlay').hidden = true; this.root.classList.add('spectating'); });
    on($(r, '#down-leave-btn'), 'click', () => this.leave());
    on($(r, '#end-leave-btn'), 'click', () => this.leave());
    on($(r, '#play-again-btn'), 'click', () => this.onPlayAgain && this.onPlayAgain());
    on(r, 'contextmenu', e => e.preventDefault());
  }

  _resetHud() {
    const r = this.root;
    r.classList.remove('aiming', 'spectating', 'dead', 'practice', 'reloading', 'shake');
    if (this.practice) r.classList.add('practice');
    $(r, '#down-overlay').hidden = true;
    $(r, '#end-overlay').hidden = true;
    $(r, '#countdown').hidden = true;
    $(r, '#feed').innerHTML = '';
    $(r, '#dmg-layer').innerHTML = '';
    $(r, '#streak').style.opacity = 0;
    this.debugCanvas.hidden = true;
    this._updateHp();
    this._updateAmmo();
    this._updateGrenades();
    this._renderPlayers();
    this._setTimer(this.practice ? null : CONFIG.MATCH_SECONDS * 1000);
    this._banner(this.practice ? 'PRACTICE — POINT AT A PERSON' : '', this.practice ? 3000 : 0);
  }

  setRoster(list) {
    for (const p of list) {
      const prev = this.players.get(p.id) || { hp: CONFIG.MAX_HP, alive: true, kills: 0, connected: true };
      this.players.set(p.id, { ...prev, ...p });
      const l = this.learned.get(p.id);
      if (p.lab && (!l || labDistance(l.base, p.lab) > 0.01)) this.learned.set(p.id, { base: p.lab.slice(), lab: p.lab.slice() });
    }
    for (const id of [...this.players.keys()]) {
      if (!list.find(p => p.id === id)) { this.players.delete(id); this.learned.delete(id); }
    }
    if (this.root) this._renderPlayers();
  }

  name(id) {
    const p = this.players.get(id);
    return p ? p.name : 'Someone';
  }

  /* ---------- network messages ---------- */

  handle(msg) {
    switch (msg.t) {
      case 'roster': this.setRoster(msg.players); break;
      case 'start': this._onStart(msg); break;
      case 'state': this._onState(msg); break;
      case 'hurt': this._onHurt(msg); break;
      case 'hitok': this._onHitOk(msg); break;
      case 'feed': this._onFeed(msg); break;
      case 'end': this._onEnd(msg); break;
    }
  }

  _onStart(msg) {
    const now = performance.now();
    this.startLocal = now + msg.countdownMs;
    this.endLocal = this.startLocal + msg.durationMs;
    this.phase = msg.countdownMs > 0 ? 'countdown' : 'playing';
  }

  _onState(msg) {
    for (const s of msg.players) {
      const p = this.players.get(s.id);
      if (p) Object.assign(p, s);
    }
    const mine = this.players.get(this.me);
    if (mine) {
      this.hp = mine.hp;
      if (typeof mine.grenades === 'number' && !this.throwing && now0() > this.boomSentUntil) this.grenades = mine.grenades;
      if (!mine.alive && this.alive) this._goDown(null);
    }
    const now = performance.now();
    if (msg.phase === 'playing' || msg.phase === 'countdown') {
      this.endLocal = now + msg.untilStartMs + msg.remainingMs;
      this.startLocal = now + msg.untilStartMs;
    }
    this._updateHp();
    this._updateGrenades();
    this._renderPlayers();
  }

  _onHurt(msg) {
    this.hp = msg.hp;
    const v = $(this.root, '#vignette');
    v.classList.remove('flash');
    void v.offsetWidth;
    v.classList.add('flash');
    if (msg.part === 'boom') {
      sound.boom();
      this._shake();
      vibrate([250, 60, 150]);
    } else {
      sound.hurt();
      vibrate(msg.part === 'head' ? [120, 40, 120] : 70);
    }
    this._banner(`HIT BY ${this.name(msg.by).toUpperCase()} · ${PART_LABEL[msg.part] || ''} −${msg.dmg}`, 1200);
    this._updateHp();
    if (msg.hp <= 0) this._goDown(msg.by);
  }

  _onHitOk(msg) {
    this._floater(msg.dmg, msg.part === 'head');
    this._streakHit(msg.kill);
    if (msg.part === 'head') sound.headshot();
    else if (msg.part !== 'boom') sound.hit();
    if (msg.kill) {
      this._banner(`YOU DOWNED ${this.name(msg.target).toUpperCase()}`, 2000);
      vibrate([40, 30, 40]);
    }
    const p = this.players.get(msg.target);
    if (p) { p.hp = msg.hp; if (msg.kill) p.alive = false; this._renderPlayers(); }
  }

  _onFeed(msg) {
    let text;
    if (msg.kind === 'left') text = `<b>${esc(this.name(msg.victim))}</b> left the match`;
    else {
      const verb = { headshot: 'HEADSHOT', boom: 'BLEW UP' }[msg.kind] || 'DOWNED';
      text = `<b>${esc(this.name(msg.by))}</b> ${verb} <b>${esc(this.name(msg.victim))}</b>`;
    }
    const feed = $(this.root, '#feed');
    const item = document.createElement('div');
    item.className = 'feed-item';
    item.innerHTML = text;
    feed.prepend(item);
    while (feed.children.length > 4) feed.lastChild.remove();
    setTimeout(() => item.classList.add('fade'), 5000);
    setTimeout(() => item.remove(), 6000);
  }

  _goDown(by) {
    if (!this.alive) return;
    this.alive = false;
    this.firing = false;
    this.setAiming(false);
    sound.down();
    vibrate([200, 80, 300]);
    this.root.classList.add('dead');
    if (this.gun) this.gun.setDown(true);
    const o = $(this.root, '#down-overlay');
    $(o, '#down-by').textContent = by ? `Tagged by ${this.name(by)}` : 'You are out';
    o.hidden = false;
  }

  _onEnd(msg) {
    this.ended = true;
    this.phase = 'ended';
    this.firing = false;
    this.setAiming(false);
    $(this.root, '#down-overlay').hidden = true;
    const iWon = msg.winners.includes(this.me);
    if (iWon) sound.win();
    const o = $(this.root, '#end-overlay');
    let title;
    if (msg.winners.length === 1) title = iWon ? 'YOU WIN!' : `${this.name(msg.winners[0]).toUpperCase()} WINS`;
    else if (msg.winners.length > 1) title = iWon ? "IT'S A DRAW — YOU SHARE THE WIN" : 'DRAW';
    else title = 'NO WINNER';
    $(o, '#end-title').textContent = title;
    $(o, '#end-reason').textContent = msg.reason === 'time' ? 'Time is up — highest health wins' : 'Last player standing';
    $(o, '#end-table tbody').innerHTML = msg.standings.map((s, i) => `
      <tr class="${s.id === this.me ? 'me' : ''}">
        <td>${i + 1}</td>
        <td><span class="dot" style="background:${this._color(s.id)}"></span>${esc(s.name)}</td>
        <td>${s.hp}</td><td>${s.kills}</td><td>${s.damage}</td><td>${s.headshots}</td>
      </tr>`).join('');
    const host = this.session && this.session.isHost;
    $(o, '#play-again-btn').hidden = !host;
    $(o, '#end-wait').hidden = !!host;
    o.hidden = false;
  }

  _color(id) {
    const p = this.players.get(id);
    return p && p.rgb ? rgbCss(p.rgb) : '#888';
  }

  /* ---------- rifle ---------- */

  setAiming(on) {
    this.aiming = !!on && this.alive && !this.ended;
    this.root.classList.toggle('aiming', this.aiming);
    this.video.style.transform = this.aiming ? `scale(${CONFIG.AIM_ZOOM})` : '';
    if (this.gun) this.gun.setAiming(this.aiming);
  }

  canShoot() {
    return this.alive && !this.ended && this.phase === 'playing';
  }

  shoot(now) {
    if (!this.canShoot() || this.reloading) return;
    if (this.ammo <= 0) { this.startReload(); return; }
    this.lastShot = now;
    this.ammo--;
    sound.shot();
    this._kick();
    this._updateAmmo();

    let t = this.target;
    if ((!t || !t.part) && this.sticky && now - this.sticky.t < CONFIG.STICKY_TARGET_MS) t = this.sticky;
    if (t && t.part) {
      this._hitmarker(t.part === 'head');
      if (this.practice) {
        this._floater(CONFIG.DAMAGE[t.part], t.part === 'head');
        this._streakHit(false);
        if (t.part === 'head') sound.headshot(); else sound.hit();
      } else if (t.id) {
        this.session.send({ t: 'hit', target: t.id, part: t.part });
      } else if (now - this.hintAt > 1500) {
        this.hintAt = now;
        this._banner('SHIRT NOT RECOGNISED — AIM AT THEIR CHEST', 1500);
      }
    } else if (now - this.fireStart > 800 && now - this.lastOnTarget > 800 && now - this.hintAt > 2500) {
      this.hintAt = now;
      this._banner('KEEP THE PLAYER IN VIEW', 1500);
    }
    if (this.ammo === 0) this.startReload();
  }

  startReload() {
    if (this.reloading || this.ammo === CONFIG.MAG_SIZE || !this.alive || this.ended) return;
    this.reloading = true;
    this.root.classList.add('reloading');
    sound.reload();
    const fill = $(this.root, '#ammo-fill');
    fill.style.transition = 'none';
    fill.style.height = `${(this.ammo / CONFIG.MAG_SIZE) * 100}%`;
    void fill.offsetWidth;
    fill.style.transition = `height ${CONFIG.RELOAD_MS}ms linear`;
    fill.style.height = '100%';
    $(this.root, '#reload-btn').style.setProperty('--reload-ms', `${CONFIG.RELOAD_MS}ms`);
    if (this.gun) this.gun.reload(CONFIG.RELOAD_MS);
    $(this.root, '#low-ammo').hidden = true;
    this.reloadTimer = setTimeout(() => {
      this.reloading = false;
      this.ammo = CONFIG.MAG_SIZE;
      this.root.classList.remove('reloading');
      fill.style.transition = '';
      this._updateAmmo();
    }, CONFIG.RELOAD_MS);
  }

  _kick() {
    if (this.gun) this.gun.fire();
  }

  /* ---------- grenade ---------- */

  throwGrenade() {
    if (!this.canShoot() || this.throwing || this.grenades <= 0) return;
    sound.unlock();
    this.throwing = true;
    this.grenades -= 1;
    this._updateGrenades();
    sound.throw();
    const g = $(this.root, '#grenade-fly');
    g.style.setProperty('--fuse', `${CONFIG.GRENADE_FUSE_MS}ms`);
    g.classList.remove('fly');
    void g.offsetWidth;
    g.classList.add('fly');
    this.grenadeTimer = setTimeout(() => this._explode(), CONFIG.GRENADE_FUSE_MS);
    if (this.practice) {
      setTimeout(() => {
        if (this.destroyed) return;
        this.grenades = Math.min(CONFIG.GRENADES, this.grenades + 1);
        this._updateGrenades();
      }, CONFIG.GRENADE_RECHARGE_MS);
    }
  }

  // Damage everyone identified near the centre of the screen at the moment of the blast.
  _explode() {
    this.throwing = false;
    const g = $(this.root, '#grenade-fly');
    g.classList.remove('fly');
    const fx = $(this.root, '#boom-fx');
    fx.classList.remove('go');
    void fx.offsetWidth;
    fx.classList.add('go');
    sound.boom();
    this._shake();
    vibrate([60, 30, 120]);
    if (this.ended) return;

    const hits = [];
    if (this.vw) {
      const cx = this.vw / 2, cy = this.vh / 2;
      const shown = this.vw / (this.aiming ? CONFIG.AIM_ZOOM : 1);
      const radius = CONFIG.GRENADE_RADIUS * shown;
      const seen = new Set();
      for (const b of this.bodies) {
        if (!b.id || !b.confirmed || seen.has(b.id)) continue;
        const c = b.geom.centroid;
        const d = Math.max(0, Math.hypot(c.x - cx, c.y - cy) - b.geom.scale * 0.5);
        if (d > radius) continue;
        seen.add(b.id);
        const k = 1 - d / radius;
        const dmg = Math.round(CONFIG.GRENADE_MIN_DMG + (CONFIG.GRENADE_MAX_DMG - CONFIG.GRENADE_MIN_DMG) * k);
        hits.push({ target: b.id, dmg });
      }
    }
    if (this.practice) {
      for (const h of hits) this._floater(h.dmg, false);
    } else if (this.session) {
      this.boomSentUntil = performance.now() + 800;
      this.session.send({ t: 'boom', hits });
    }
  }

  _updateGrenades() {
    const btn = $(this.root, '#grenade-btn');
    $(this.root, '#grenade-count').textContent = this.grenades;
    btn.classList.toggle('empty', this.grenades <= 0);
  }

  _shake() {
    this.root.classList.remove('shake');
    void this.root.offsetWidth;
    this.root.classList.add('shake');
  }

  /* ---------- detection ---------- */

  _opponents() {
    const out = [];
    for (const p of this.players.values()) {
      if (p.id === this.me || p.alive === false) continue;
      const l = this.learned.get(p.id);
      if (l) out.push({ id: p.id, base: l.base, lab: l.lab });
    }
    return out;
  }

  // Best colour match: compares with both the scanned colour and the colour this
  // phone has learned for that shirt, and requires a clear winner.
  _matchColor(lab, cands) {
    let best = null, second = Infinity;
    for (const c of cands) {
      const d = Math.min(labDistance(lab, c.lab), labDistance(lab, c.base));
      if (!best || d < best.dist) { if (best) second = Math.min(second, best.dist); best = { id: c.id, dist: d }; }
      else second = Math.min(second, d);
    }
    if (!best || best.dist > CONFIG.COLOR_MATCH_MAX) return null;
    if (second - best.dist < CONFIG.COLOR_MARGIN) return null;
    return best;
  }

  _learn(id, lab) {
    const l = this.learned.get(id);
    if (!l) return;
    const k = CONFIG.COLOR_LEARN;
    const next = l.lab.map((v, i) => v + (lab[i] - v) * k);
    if (labDistance(next, l.base) < CONFIG.COLOR_MATCH_MAX) l.lab = next;
  }

  // Person boxes from the second detector; null when it isn't available.
  _peopleBoxes(now) {
    if (!this.detector || !this.detector.hasPersonCheck) return null;
    if (now - this.lastPeople >= CONFIG.PERSON_INTERVAL_MS) {
      this.lastPeople = now;
      const boxes = this.detector.detectPeople(this.video);
      if (boxes) { this.people = boxes; this.peopleAt = now; }
    }
    return now - this.peopleAt <= CONFIG.PERSON_KEEP_MS ? this.people : [];
  }

  _boxFor(geom, boxes) {
    if (!boxes) return { x: -1e9, y: -1e9, w: 2e9, h: 2e9 };
    let best = null;
    for (const b of boxes) {
      const padX = b.w * 0.12, padY = b.h * 0.08;
      const inside = pt => pt.x >= b.x - padX && pt.x <= b.x + b.w + padX && pt.y >= b.y - padY && pt.y <= b.y + b.h + padY;
      if (inside(geom.shMid) && inside(geom.centroid) && (!best || b.score > best.score)) best = b;
    }
    return best;
  }

  _detect(now) {
    if (!this.detector) return;
    const poses = this.detector.detect(this.video);
    if (!poses) return;
    const vw = this.video.videoWidth, vh = this.video.videoHeight;
    const boxes = this._peopleBoxes(now);
    const frame = poses.length ? this.sampler.grab(this.video) : null;

    const bodies = [];
    for (const lm of poses) {
      const geom = bodyGeometry(lm, vw, vh);
      if (!geom) continue;
      // Must also be found by the person detector (rules out chairs, PCs, etc.)
      const box = this._boxFor(geom, boxes);
      if (!box) continue;
      const color = frame ? torsoColor(geom, frame, vw, vh) : null;
      bodies.push({ geom, box, color, id: null, dist: null, confirmed: false });
    }

    // A body must be seen in a few detections in a row before it can be hit.
    const nextSeen = [];
    for (const b of bodies) {
      let prev = null;
      for (const s of this.seen) {
        const d = Math.hypot(s.x - b.geom.centroid.x, s.y - b.geom.centroid.y);
        if (d < Math.max(s.scale, b.geom.scale) * 0.9 && (!prev || d < prev.d)) prev = { ...s, d };
      }
      const count = prev ? prev.count + 1 : 1;
      b.confirmed = count >= CONFIG.CONFIRM_FRAMES;
      nextSeen.push({ x: b.geom.centroid.x, y: b.geom.centroid.y, scale: b.geom.scale, count });
    }
    this.seen = nextSeen;

    if (this.practice) {
      for (const b of bodies) b.id = 'practice';
    } else {
      const cands = this._opponents();
      const claims = [];
      bodies.forEach((b, i) => {
        if (!b.color) return;
        const m = this._matchColor(b.color.lab, cands);
        if (m) claims.push({ i, id: m.id, dist: m.dist });
      });
      claims.sort((a, b) => a.dist - b.dist);
      const used = new Set();
      for (const c of claims) {
        if (used.has(c.id) || bodies[c.i].id) continue;
        bodies[c.i].id = c.id;
        bodies[c.i].dist = c.dist;
        used.add(c.id);
        if (c.dist < CONFIG.COLOR_MATCH_MAX * 0.6) this._learn(c.id, bodies[c.i].color.lab);
      }
      // Keep identity for a moment when the shirt can't be read (turning, shadows).
      for (const b of bodies) {
        if (b.id) continue;
        let best = null;
        const aliveIds = new Set(cands.map(c => c.id));
        for (const [id, tr] of this.tracks) {
          if (used.has(id) || !aliveIds.has(id) || now - tr.t > CONFIG.TRACK_KEEP_MS) continue;
          const d = Math.hypot(tr.x - b.geom.centroid.x, tr.y - b.geom.centroid.y);
          if (d < Math.max(tr.scale, b.geom.scale) * 1.5 && (!best || d < best.d)) best = { id, d };
        }
        if (best) { b.id = best.id; used.add(best.id); }
      }
      // 1-vs-1 match: anyone in view must be the opponent.
      if (cands.length === 1 && this.players.size === 2) {
        const only = cands[0].id;
        if (!used.has(only)) {
          const b = bodies.filter(x => !x.id).sort((a, c) => c.geom.scale - a.geom.scale)[0];
          if (b) b.id = only;
        }
      }
      for (const b of bodies) {
        if (b.id) this.tracks.set(b.id, { x: b.geom.centroid.x, y: b.geom.centroid.y, scale: b.geom.scale, t: now });
      }
    }
    this.bodies = bodies;
    this.vw = vw;
    this.vh = vh;
  }

  _updateTarget(now) {
    const cx = (this.vw || 0) / 2, cy = (this.vh || 0) / 2;
    let found = null;
    for (const b of this.bodies) {
      if (!b.confirmed) continue;
      const bx = b.box;
      if (cx < bx.x || cx > bx.x + bx.w || cy < bx.y || cy > bx.y + bx.h) continue;
      const h = hitTest(b.geom, cx, cy, CONFIG.AIM_ASSIST, CONFIG.HEAD_ASSIST);
      if (!h) continue;
      const better = !found ||
        (h.excess <= 0 && found.excess > 0) ||
        ((h.excess <= 0) === (found.excess <= 0) && (h.excess <= 0 ? b.geom.scale > found.body.geom.scale : h.excess < found.excess));
      if (better) found = { body: b, part: h.part, excess: h.excess };
    }
    this.target = found ? { id: found.body.id, part: found.part, body: found.body } : null;
    if (found && (found.body.id || this.practice)) {
      this.lastOnTarget = now;
      this.sticky = { id: found.body.id, part: found.part, t: now };
    }

    const label = $(this.root, '#target-label');
    const cross = $(this.root, '#crosshair');
    if (!found || !this.alive) {
      label.hidden = true;
      cross.classList.remove('on-target', 'on-unknown');
      return;
    }
    label.hidden = false;
    if (this.practice) {
      const sw = found.body.color ? `<span class="dot" style="background:${rgbCss(found.body.color.rgb)}"></span>` : '';
      label.innerHTML = `${sw}PERSON · ${PART_LABEL[found.part]}`;
      cross.classList.add('on-target');
      cross.classList.remove('on-unknown');
    } else if (found.body.id) {
      label.innerHTML = `<span class="dot" style="background:${this._color(found.body.id)}"></span>${esc(this.name(found.body.id))} · ${PART_LABEL[found.part]}`;
      cross.classList.add('on-target');
      cross.classList.remove('on-unknown');
    } else {
      label.innerHTML = '? UNKNOWN SHIRT';
      cross.classList.add('on-unknown');
      cross.classList.remove('on-target');
    }
  }

  /* ---------- main loop ---------- */

  _loop() {
    if (this.destroyed) return;
    const now = performance.now();

    if (this.detector && now - this.lastDetect >= this.detectInterval) {
      this.lastDetect = now;
      const t0 = performance.now();
      try { this._detect(now); } catch (e) { console.warn(e); }
      // On slower phones, detect less often so the screen and buttons stay smooth.
      const took = performance.now() - t0;
      this.detectInterval = Math.max(CONFIG.DETECT_INTERVAL_MS, Math.min(120, this.detectInterval * 0.9 + took * 1.6 * 0.1));
    }
    this._updateTarget(now);

    if (!this.practice && !this.ended) this._tickClock(now);
    if (this.firing && now - this.lastShot >= CONFIG.FIRE_INTERVAL_MS) this.shoot(now);
    if (this.streak.n && now - this.streak.t > 1200) {
      this.streak.n = 0;
      $(this.root, '#streak').style.opacity = 0;
    }
    if (this.debug) this._drawDebug();

    this.raf = requestAnimationFrame(() => this._loop());
  }

  _tickClock(now) {
    const cd = $(this.root, '#countdown');
    if (now < this.startLocal) {
      const left = Math.ceil((this.startLocal - now) / 1000);
      cd.hidden = false;
      if (left !== this.countdownShown) {
        this.countdownShown = left;
        cd.textContent = left;
        sound.beep(false);
      }
      this._setTimer(this.endLocal - this.startLocal);
      return;
    }
    if (this.countdownShown !== 0) {
      this.countdownShown = 0;
      cd.textContent = 'GO!';
      cd.hidden = false;
      sound.beep(true);
      setTimeout(() => { cd.hidden = true; }, 700);
    }
    this.phase = 'playing';
    this._setTimer(Math.max(0, this.endLocal - now));
  }

  /* ---------- HUD ---------- */

  _setTimer(ms) {
    const el = $(this.root, '#timer');
    if (ms === null) { el.textContent = 'PRACTICE'; return; }
    const s = Math.ceil(ms / 1000);
    el.textContent = `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
    el.classList.toggle('low', s <= 30);
  }

  _updateHp() {
    const r = this.root;
    const frac = Math.max(0, this.hp) / CONFIG.MAX_HP;
    $(r, '#hp-fill').style.height = `${frac * 100}%`;
    $(r, '#hp-fill').classList.toggle('low', frac <= 0.3);
    $(r, '#hp-num').textContent = Math.max(0, Math.round(this.hp));
  }

  _updateAmmo() {
    const r = this.root;
    $(r, '#ammo-num').textContent = this.ammo;
    if (!this.reloading) $(r, '#ammo-fill').style.height = `${(this.ammo / CONFIG.MAG_SIZE) * 100}%`;
    const low = this.ammo <= 5;
    $(r, '#ammo-box').classList.toggle('low', low);
    $(r, '#low-ammo').hidden = !(low && this.ammo > 0 && !this.reloading);
  }

  _renderPlayers() {
    const bar = $(this.root, '#players-bar');
    if (this.practice) { bar.innerHTML = ''; return; }
    bar.innerHTML = [...this.players.values()].map(p => {
      const frac = Math.max(0, p.hp ?? CONFIG.MAX_HP) / CONFIG.MAX_HP;
      const cls = ['chip', p.id === this.me ? 'me' : '', p.alive === false ? 'out' : '', p.connected === false ? 'offline' : ''].join(' ');
      return `<div class="${cls}">
        <span class="dot" style="background:${p.rgb ? rgbCss(p.rgb) : '#888'}"></span>
        <span class="chip-name">${p.id === this.me ? 'YOU' : esc(p.name)}</span>
        <span class="chip-hp"><i style="width:${frac * 100}%"></i></span>
      </div>`;
    }).join('');
  }

  _banner(text, ms) {
    const b = $(this.root, '#banner');
    clearTimeout(this._bannerTimer);
    if (!text) { b.hidden = true; return; }
    b.textContent = text;
    b.hidden = false;
    this._bannerTimer = setTimeout(() => { b.hidden = true; }, ms);
  }

  _hitmarker(head) {
    const h = $(this.root, '#hitmarker');
    h.classList.remove('show', 'head');
    void h.offsetWidth;
    h.classList.add('show');
    if (head) h.classList.add('head');
  }

  // The damage of each hit, shown next to the crosshair.
  _floater(dmg, head) {
    const layer = $(this.root, '#dmg-layer');
    const el = document.createElement('div');
    el.className = 'dmg' + (head ? ' head' : '');
    el.textContent = dmg;
    el.style.left = `calc(50% + ${28 + Math.random() * 40}px)`;
    el.style.top = `calc(50% - ${30 + Math.random() * 35}px)`;
    layer.appendChild(el);
    while (layer.children.length > 8) layer.firstChild.remove();
    setTimeout(() => el.remove(), 800);
  }

  // Several hits in a row turn the screen edges red, stronger with each hit.
  _streakHit(kill) {
    const now = performance.now();
    this.streak.n = now - this.streak.t < 1200 ? this.streak.n + 1 : 1;
    this.streak.t = now;
    const el = $(this.root, '#streak');
    if (this.streak.n >= CONFIG.HIT_STREAK) {
      el.style.opacity = Math.min(1, 0.35 + (this.streak.n - CONFIG.HIT_STREAK) * 0.12);
    }
    if (kill) {
      el.classList.remove('kill');
      void el.offsetWidth;
      el.classList.add('kill');
    }
  }

  _drawDebug() {
    const c = this.debugCanvas;
    const W = c.clientWidth, H = c.clientHeight;
    if (c.width !== W || c.height !== H) { c.width = W; c.height = H; }
    const ctx = c.getContext('2d');
    ctx.clearRect(0, 0, W, H);
    if (!this.vw) return;
    const s = Math.max(W / this.vw, H / this.vh) * (this.aiming ? CONFIG.AIM_ZOOM : 1);
    const X = x => (x - this.vw / 2) * s + W / 2;
    const Y = y => (y - this.vh / 2) * s + H / 2;
    for (const b of this.bodies) {
      const g = b.geom;
      const col = b.id && !this.practice ? this._color(b.id) : '#0f0';
      ctx.strokeStyle = col;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(X(g.head.c.x), Y(g.head.c.y), g.head.r * s, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      g.torso.forEach((p, i) => (i ? ctx.lineTo(X(p.x), Y(p.y)) : ctx.moveTo(X(p.x), Y(p.y))));
      ctx.closePath();
      ctx.stroke();
      for (const sg of [...g.arms, ...g.legs]) {
        ctx.lineWidth = Math.max(2, sg.r * 2 * s);
        ctx.globalAlpha = 0.35;
        ctx.beginPath();
        ctx.moveTo(X(sg.a.x), Y(sg.a.y));
        ctx.lineTo(X(sg.b.x), Y(sg.b.y));
        ctx.stroke();
        ctx.globalAlpha = 1;
      }
      if (b.color) {
        ctx.fillStyle = rgbCss(b.color.rgb);
        ctx.fillRect(X(g.centroid.x) - 12, Y(g.centroid.y) - 12, 24, 24);
        ctx.strokeStyle = '#fff';
        ctx.lineWidth = 1;
        ctx.strokeRect(X(g.centroid.x) - 12, Y(g.centroid.y) - 12, 24, 24);
      }
      ctx.fillStyle = '#fff';
      ctx.font = 'bold 14px system-ui, sans-serif';
      const label = this.practice ? 'person' : (b.id ? `${this.name(b.id)}${b.dist != null ? ' (' + b.dist.toFixed(0) + ')' : ''}` : 'unknown');
      ctx.fillText(label, X(g.head.c.x) - 30, Y(g.head.c.y) - g.head.r * s - 6);
    }
    ctx.setLineDash([6, 4]);
    ctx.strokeStyle = 'rgba(255,255,0,0.8)';
    ctx.lineWidth = 1.5;
    for (const b of this.people) ctx.strokeRect(X(b.x), Y(b.y), b.w * s, b.h * s);
    ctx.setLineDash([]);
    if (this.detector && this.detector.label) {
      ctx.fillStyle = 'rgba(255,255,255,0.7)';
      ctx.font = '12px system-ui, sans-serif';
      ctx.fillText(`model: ${this.detector.label}`, 12, H - 12);
    }
  }

  /* ---------- leaving ---------- */

  _leaveTap() {
    const now = performance.now();
    if (this.practice || this.ended || !this.alive || now - this.leaveArmed < 2500) { this.leave(); return; }
    this.leaveArmed = now;
    this._banner('TAP AGAIN TO LEAVE THE MATCH', 2500);
  }

  leave() {
    if (this.session && !this.ended && this.alive) this.session.send({ t: 'leave' });
    this.onLeave && this.onLeave();
  }

  destroy() {
    this.destroyed = true;
    cancelAnimationFrame(this.raf);
    clearTimeout(this.reloadTimer);
    clearTimeout(this.grenadeTimer);
    clearTimeout(this._bannerTimer);
    for (const [el, ev, fn, opts] of this._handlers) el.removeEventListener(ev, fn, opts);
    this.root.classList.remove('reloading', 'shake');
    if (this.gun) { this.gun.setAiming(false); this.gun.setDown(false); this.gun.stop(); }
    $(this.root, '#ammo-fill').style.transition = '';
    this.camera.views.delete(this.video);
    this.video.srcObject = null;
    this.video.style.transform = '';
  }
}

function now0() { return performance.now(); }

function esc(s) {
  return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
