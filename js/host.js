// Authoritative match logic. Runs only on the host's phone.
// It does not know about the network: it is given send() and broadcast().
import { CONFIG } from './config.js';
import { similarPairs } from './color.js';

export class HostGame {
  constructor({ send, broadcast, now = () => Date.now() }) {
    this.send = send;
    this.broadcast = broadcast;
    this.now = now;
    this.players = new Map();
    this.order = [];          // join order
    this.phase = 'lobby';     // lobby | countdown | playing | ended
    this.startAt = 0;
    this.endAt = 0;
    this.dirty = false;
    this.lastStateAt = 0;
    this.eliminations = 0;
  }

  /* ---------- lobby ---------- */

  canJoin(key) {
    if (this.players.has(key)) return { ok: true };
    if (this.phase !== 'lobby') return { ok: false, reason: 'The match has already started.' };
    if (this.players.size >= CONFIG.MAX_PLAYERS) return { ok: false, reason: 'This room is full.' };
    return { ok: true };
  }

  join(key, profile, isHost = false) {
    const existing = this.players.get(key);
    if (existing) {
      existing.connected = true;
      existing.droppedAt = 0;
      existing.lastSeen = this.now();
      this._applyProfile(existing, profile);
      this.broadcastRoster();
      if (this.phase !== 'lobby') this._sendMatchSnapshot(key);
      return { ok: true };
    }
    if (this.phase !== 'lobby') return { ok: false, reason: 'The match has already started.' };
    if (this.players.size >= CONFIG.MAX_PLAYERS) return { ok: false, reason: 'This room is full.' };
    const p = {
      id: key, isHost, connected: true, droppedAt: 0, lastSeen: this.now(),
      name: '', rgb: null, lab: null, thumb: null,
    };
    this._resetStats(p);
    this._applyProfile(p, profile);
    this.players.set(key, p);
    this.order.push(key);
    this.broadcastRoster();
    return { ok: true };
  }

  _resetStats(p) {
    Object.assign(p, {
      hp: CONFIG.MAX_HP, alive: true, kills: 0, damage: 0, headshots: 0, hits: 0, booms: 0,
      lastHitAt: 0, lastHurtAt: 0, lastBoomAt: 0, killedBy: null, outOrder: 0,
      grenades: CONFIG.GRENADES, grenadeAt: 0,
    });
  }

  _applyProfile(p, profile) {
    if (!profile) return;
    p.name = String(profile.name || 'Player').slice(0, 16);
    p.rgb = Array.isArray(profile.rgb) ? profile.rgb.slice(0, 3).map(Number) : null;
    p.lab = Array.isArray(profile.lab) ? profile.lab.slice(0, 3).map(Number) : null;
    p.thumb = typeof profile.thumb === 'string' && profile.thumb.length < 40000 &&
      /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(profile.thumb) ? profile.thumb : null;
  }

  roster() {
    const list = this.order.map(k => this.players.get(k)).filter(Boolean);
    return {
      t: 'roster',
      phase: this.phase,
      players: list.map(p => ({
        id: p.id, name: p.name, rgb: p.rgb, lab: p.lab, thumb: p.thumb,
        isHost: p.isHost, connected: p.connected,
      })),
      similar: similarPairs(list, CONFIG.COLOR_TOO_CLOSE),
    };
  }

  broadcastRoster() { this.broadcast(this.roster()); }

  disconnect(key) {
    const p = this.players.get(key);
    if (!p || !p.connected) return;
    if (this.phase === 'lobby' || this.phase === 'ended') {
      this._remove(key);
    } else {
      p.connected = false;
      p.droppedAt = this.now();
      this.dirty = true;
    }
    this.broadcastRoster();
  }

  _remove(key) {
    this.players.delete(key);
    this.order = this.order.filter(k => k !== key);
  }

  /* ---------- messages from players ---------- */

  handle(key, msg) {
    const p = this.players.get(key);
    if (!p || !msg || typeof msg !== 'object') return;
    p.lastSeen = this.now();
    switch (msg.t) {
      case 'ping': break;
      case 'profile':
        if (this.phase === 'lobby') { this._applyProfile(p, msg); this.broadcastRoster(); }
        break;
      case 'start':
        if (p.isHost) this.start();
        break;
      case 'lobby':
        if (p.isHost) this.backToLobby();
        break;
      case 'hit':
        this.hit(key, msg.target, msg.part);
        break;
      case 'boom':
        this.boom(key, msg.hits);
        break;
      case 'leave':
        if (this.phase === 'playing' || this.phase === 'countdown') this._eliminate(p, null, 'left');
        this.disconnect(key);
        break;
    }
  }

  /* ---------- match ---------- */

  canStart() {
    return this.phase === 'lobby' && this.players.size >= CONFIG.MIN_PLAYERS;
  }

  start() {
    if (!this.canStart()) return false;
    const now = this.now();
    this.phase = 'countdown';
    this.startAt = now + CONFIG.COUNTDOWN_SECONDS * 1000;
    this.endAt = this.startAt + CONFIG.MATCH_SECONDS * 1000;
    this.eliminations = 0;
    for (const p of this.players.values()) {
      this._resetStats(p);
      p.grenadeAt = this.startAt;
    }
    this.lastTick = now;
    this.broadcastRoster();
    this.broadcast({
      t: 'start',
      countdownMs: this.startAt - now,
      durationMs: CONFIG.MATCH_SECONDS * 1000,
    });
    this._broadcastState();
    return true;
  }

  hit(shooterKey, targetKey, part) {
    if (this.phase !== 'playing') return;
    const now = this.now();
    const shooter = this.players.get(shooterKey);
    const target = this.players.get(targetKey);
    if (!shooter || !target || shooter === target) return;
    if (!shooter.alive || !target.alive) return;
    const dmg = CONFIG.DAMAGE[part];
    if (!dmg) return;
    if (now - shooter.lastHitAt < CONFIG.FIRE_INTERVAL_MS * 0.6) return;
    shooter.lastHitAt = now;

    shooter.hits += 1;
    if (part === 'head') shooter.headshots += 1;
    this._damage(shooter, target, part, dmg, part === 'head' ? 'headshot' : 'down');
  }

  _damage(shooter, target, part, dmg, killKind) {
    const now = this.now();
    const dealt = Math.min(dmg, target.hp);
    target.hp -= dealt;
    target.lastHurtAt = now;
    shooter.damage += Math.round(dealt);
    const killed = target.hp <= 0;
    const hp = Math.max(0, Math.round(target.hp));
    this.send(target.id, { t: 'hurt', by: shooter.id, part, dmg, hp });
    this.send(shooter.id, { t: 'hitok', target: target.id, part, dmg, hp, kill: killed });
    if (killed) {
      shooter.kills += 1;
      this._eliminate(target, shooter, killKind);
    }
    this.dirty = true;
  }

  // Grenade: hits = [{ target, dmg }]. A throw with no hits still uses a grenade.
  boom(shooterKey, hits) {
    if (this.phase !== 'playing') return;
    const now = this.now();
    const shooter = this.players.get(shooterKey);
    if (!shooter || !shooter.alive || shooter.grenades <= 0) return;
    if (now - shooter.lastBoomAt < CONFIG.GRENADE_FUSE_MS * 0.8) return;
    shooter.lastBoomAt = now;
    if (shooter.grenades === CONFIG.GRENADES) shooter.grenadeAt = now;
    shooter.grenades -= 1;
    shooter.booms += 1;
    const seen = new Set();
    for (const h of Array.isArray(hits) ? hits.slice(0, CONFIG.MAX_PLAYERS) : []) {
      const target = this.players.get(h && h.target);
      if (!target || target === shooter || !target.alive || seen.has(target.id)) continue;
      seen.add(target.id);
      const dmg = Math.max(0, Math.min(CONFIG.GRENADE_MAX_DMG, Math.round(Number(h.dmg) || 0)));
      if (dmg > 0) this._damage(shooter, target, 'boom', dmg, 'boom');
    }
    this.dirty = true;
  }

  _eliminate(p, by, kind) {
    if (!p.alive) return;
    p.alive = false;
    p.hp = 0;
    p.killedBy = by ? by.id : null;
    p.outOrder = ++this.eliminations;
    this.broadcast({ t: 'feed', kind, by: by ? by.id : null, victim: p.id });
    this.dirty = true;
    this._checkEnd();
  }

  _checkEnd() {
    if (this.phase !== 'playing' && this.phase !== 'countdown') return;
    const alive = [...this.players.values()].filter(p => p.alive);
    if (alive.length <= 1) this._end(alive.map(p => p.id), 'last');
  }

  tick() {
    const now = this.now();
    if (this.phase === 'countdown' && now >= this.startAt) {
      this.phase = 'playing';
      this.dirty = true;
    }
    if (this.phase === 'playing' || this.phase === 'countdown') {
      for (const p of this.players.values()) {
        if (!p.connected && p.alive && p.droppedAt && now - p.droppedAt > CONFIG.DISCONNECT_GRACE_MS) {
          this._eliminate(p, null, 'left');
        }
      }
    }
    if (this.phase === 'playing') {
      const dt = Math.max(0, Math.min(1000, now - (this.lastTick || now))) / 1000;
      for (const p of this.players.values()) {
        if (!p.alive) continue;
        if (CONFIG.REGEN_PER_SEC > 0 && p.hp < CONFIG.MAX_HP && now - p.lastHurtAt > CONFIG.REGEN_DELAY_MS) {
          p.hp = Math.min(CONFIG.MAX_HP, p.hp + CONFIG.REGEN_PER_SEC * dt);
        }
        if (p.grenades < CONFIG.GRENADES && now - p.grenadeAt >= CONFIG.GRENADE_RECHARGE_MS) {
          p.grenades += 1;
          p.grenadeAt = now;
          this.dirty = true;
        }
      }
    }
    this.lastTick = now;
    if (this.phase === 'playing' && now >= this.endAt) {
      const alive = [...this.players.values()].filter(p => p.alive);
      const top = Math.max(0, ...alive.map(p => p.hp));
      this._end(alive.filter(p => p.hp === top).map(p => p.id), 'time');
    }
    if (this.phase === 'countdown' || this.phase === 'playing') {
      if (this.dirty || now - this.lastStateAt > 500) this._broadcastState();
    }
  }

  _stateMsg() {
    const now = this.now();
    return {
      t: 'state',
      phase: this.phase,
      remainingMs: Math.max(0, this.endAt - Math.max(now, this.startAt)),
      untilStartMs: Math.max(0, this.startAt - now),
      players: this.order.map(k => this.players.get(k)).filter(Boolean).map(p => ({
        id: p.id, hp: Math.max(0, Math.round(p.hp)), alive: p.alive, kills: p.kills,
        connected: p.connected, grenades: p.grenades,
      })),
    };
  }

  _broadcastState() {
    this.lastStateAt = this.now();
    this.dirty = false;
    this.broadcast(this._stateMsg());
  }

  _sendMatchSnapshot(key) {
    this.send(key, this.roster());
    if (this.phase === 'countdown' || this.phase === 'playing') {
      const now = this.now();
      this.send(key, {
        t: 'start',
        countdownMs: Math.max(0, this.startAt - now),
        durationMs: Math.max(0, this.endAt - Math.max(now, this.startAt)),
        rejoin: true,
      });
      this.send(key, this._stateMsg());
    } else if (this.phase === 'ended' && this.lastEnd) {
      this.send(key, this.lastEnd);
    }
  }

  _end(winners, reason) {
    this.phase = 'ended';
    this._broadcastState();
    const standings = [...this.players.values()]
      .sort((a, b) =>
        (b.alive - a.alive) || (b.hp - a.hp) || (b.outOrder - a.outOrder) || (b.kills - a.kills))
      .map(p => ({
        id: p.id, name: p.name, hp: Math.max(0, Math.round(p.hp)), alive: p.alive, kills: p.kills,
        damage: p.damage, headshots: p.headshots, hits: p.hits,
      }));
    this.lastEnd = { t: 'end', reason, winners, standings };
    this.broadcast(this.lastEnd);
  }

  backToLobby() {
    if (this.phase === 'lobby') return;
    this.phase = 'lobby';
    for (const p of [...this.players.values()]) if (!p.connected) this._remove(p.id);
    this.broadcast({ t: 'lobby' });
    this.broadcastRoster();
  }
}
