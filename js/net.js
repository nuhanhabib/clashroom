// Networking over WebRTC using PeerJS (free public signalling server).
// The host phone runs HostGame; every other phone sends its actions to the host.
import { CONFIG } from './config.js';
import { HostGame } from './host.js';

function makeCode() {
  let s = '';
  const a = CONFIG.CODE_ALPHABET;
  const rnd = new Uint32Array(CONFIG.CODE_LENGTH);
  crypto.getRandomValues(rnd);
  for (let i = 0; i < CONFIG.CODE_LENGTH; i++) s += a[rnd[i] % a.length];
  return s;
}

function peerLib() {
  if (!window.Peer) throw new Error('Could not load the network library. Check your internet connection.');
  return window.Peer;
}

function profileMsg(profile) {
  return { name: profile.name, rgb: profile.rgb, lab: profile.lab, thumb: profile.thumb };
}

/* ---------------- Host ---------------- */

export class HostSession {
  constructor(profile, onMessage) {
    this.profile = profile;
    this.key = profile.key;
    this.onMessage = onMessage;
    this.isHost = true;
    this.conns = new Map();   // player key -> DataConnection
    this.peer = null;
    this.code = null;
    this.timer = null;
    this.game = new HostGame({
      send: (id, msg) => this._sendTo(id, msg),
      broadcast: msg => { for (const id of this.game.players.keys()) this._sendTo(id, msg); },
    });
  }

  async open() {
    const Peer = peerLib();
    for (let attempt = 0; attempt < 5; attempt++) {
      const code = makeCode();
      try {
        this.peer = await new Promise((resolve, reject) => {
          const peer = new Peer(CONFIG.PEER_PREFIX + code);
          const fail = err => { peer.destroy(); reject(err); };
          peer.once('open', () => { peer.off('error', fail); resolve(peer); });
          peer.once('error', fail);
        });
        this.code = code;
        break;
      } catch (err) {
        if (err && err.type === 'unavailable-id') continue;
        throw new Error('Could not create a room. Check your internet connection.');
      }
    }
    if (!this.peer) throw new Error('Could not create a room. Please try again.');

    this.peer.on('connection', conn => this._accept(conn));
    this.peer.on('disconnected', () => { try { this.peer.reconnect(); } catch (e) { /* ignore */ } });

    this.onMessage({ t: 'welcome', you: this.key, code: this.code, isHost: true });
    this.game.join(this.key, profileMsg(this.profile), true);

    this.timer = setInterval(() => this._tick(), 100);
    return this.code;
  }

  _accept(conn) {
    let key = null;
    conn.on('data', msg => {
      if (!msg || typeof msg !== 'object') return;
      if (!key) {
        if (msg.t !== 'hello' || typeof msg.key !== 'string' || msg.key === this.key) return;
        const check = this.game.canJoin(msg.key);
        if (!check.ok) {
          conn.send({ t: 'reject', reason: check.reason });
          setTimeout(() => conn.close(), 500);
          return;
        }
        key = msg.key;
        const old = this.conns.get(key);
        this.conns.set(key, conn);
        if (old && old !== conn) { try { old.close(); } catch (e) { /* ignore */ } }
        // Register the connection first, so a player rejoining mid-match gets the match state.
        conn.send({ t: 'welcome', you: key, code: this.code, isHost: false });
        this.game.join(key, msg, false);
        return;
      }
      if (msg.t === 'ping') { try { conn.send({ t: 'pong' }); } catch (e) { /* ignore */ } }
      this.game.handle(key, msg);
    });
    conn.on('close', () => {
      if (key && this.conns.get(key) === conn) {
        this.conns.delete(key);
        this.game.disconnect(key);
      }
    });
    conn.on('error', () => {});
  }

  _sendTo(id, msg) {
    if (id === this.key) {
      queueMicrotask(() => this.onMessage(msg));
      return;
    }
    const c = this.conns.get(id);
    if (c && c.open) { try { c.send(msg); } catch (e) { /* ignore */ } }
  }

  _tick() {
    const now = Date.now();
    for (const [key, p] of this.game.players) {
      if (key !== this.key && p.connected && now - p.lastSeen > 7000) {
        const c = this.conns.get(key);
        this.conns.delete(key);
        if (c) { try { c.close(); } catch (e) { /* ignore */ } }
        this.game.disconnect(key);
      }
    }
    this.game.handle(this.key, { t: 'ping' });
    this.game.tick();
  }

  send(msg) { this.game.handle(this.key, msg); }

  updateProfile(profile) {
    this.profile = profile;
    this.send({ t: 'profile', ...profileMsg(profile) });
  }

  close() {
    clearInterval(this.timer);
    for (const c of this.conns.values()) { try { c.close(); } catch (e) { /* ignore */ } }
    this.conns.clear();
    if (this.peer) this.peer.destroy();
    this.peer = null;
  }
}

/* ---------------- Client ---------------- */

export class ClientSession {
  constructor(profile, code, onMessage) {
    this.profile = profile;
    this.key = profile.key;
    this.code = code;
    this.onMessage = onMessage;
    this.isHost = false;
    this.peer = null;
    this.conn = null;
    this.closed = false;
    this.lastHeard = 0;
    this.pingTimer = null;
  }

  open() {
    const Peer = peerLib();
    return new Promise((resolve, reject) => {
      let settled = false;
      const done = (err) => {
        if (settled) return;
        settled = true;
        clearTimeout(timeout);
        if (err) { this.close(); reject(err); } else resolve();
      };
      const timeout = setTimeout(() => done(new Error('Could not reach that room. Check the code and try again.')), 15000);

      this.peer = new Peer();
      this.peer.on('error', err => {
        if (err && err.type === 'peer-unavailable') done(new Error('Room not found. Check the code.'));
        else if (!settled) done(new Error('Network error. Check your internet connection.'));
      });
      this.peer.on('open', () => {
        this.conn = this.peer.connect(CONFIG.PEER_PREFIX + this.code, { reliable: true });
        this.conn.on('open', () => {
          this.conn.send({ t: 'hello', key: this.key, ...profileMsg(this.profile) });
        });
        this.conn.on('data', msg => {
          if (!msg || typeof msg !== 'object') return;
          this.lastHeard = Date.now();
          if (msg.t === 'reject') { done(new Error(msg.reason || 'Could not join.')); return; }
          if (msg.t === 'welcome') done(null);
          this.onMessage(msg);
        });
        this.conn.on('close', () => this._lost());
        this.conn.on('error', () => {});
      });

      this.lastHeard = Date.now();
      this.pingTimer = setInterval(() => {
        if (this.conn && this.conn.open) { try { this.conn.send({ t: 'ping' }); } catch (e) { /* ignore */ } }
        if (settled && Date.now() - this.lastHeard > 10000) this._lost();
      }, 2000);
    });
  }

  _lost() {
    if (this.closed) return;
    this.close();
    this.onMessage({ t: 'closed', reason: 'Lost connection to the host.' });
  }

  send(msg) {
    if (this.conn && this.conn.open) { try { this.conn.send(msg); } catch (e) { /* ignore */ } }
  }

  updateProfile(profile) {
    this.profile = profile;
    this.send({ t: 'profile', ...profileMsg(profile) });
  }

  close() {
    this.closed = true;
    clearInterval(this.pingTimer);
    if (this.conn) { try { this.conn.close(); } catch (e) { /* ignore */ } }
    if (this.peer) this.peer.destroy();
    this.peer = null;
    this.conn = null;
  }
}
