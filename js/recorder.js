// Records a gameplay clip (camera + HUD + game sounds) into a video file.
import { CONFIG } from './config.js';
import { sound } from './sound.js';

function pickMime() {
  const types = ['video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'];
  if (!window.MediaRecorder) return null;
  return types.find(t => MediaRecorder.isTypeSupported(t)) || '';
}

export class ClipRecorder {
  constructor(match) {
    this.match = match;
    this.rec = null;
    this.canvas = null;
    this.ctx = null;
    this.chunks = [];
    this.gunImg = null;
    this.startedAt = 0;
  }

  get supported() { return pickMime() !== null && !!HTMLCanvasElement.prototype.captureStream; }

  toggle() {
    if (this.rec) this.stop(true);
    else this.start();
  }

  start() {
    const m = this.match;
    if (!this.supported) { m._banner('CLIP RECORDING IS NOT SUPPORTED ON THIS BROWSER', 2500); return; }
    const W = 1280;
    const H = Math.round(W * (window.innerHeight / window.innerWidth));
    this.canvas = document.createElement('canvas');
    this.canvas.width = W;
    this.canvas.height = H;
    this.ctx = this.canvas.getContext('2d');
    this._prepareGun();

    const stream = this.canvas.captureStream(30);
    sound.unlock();
    const audio = sound.recordStream();
    if (audio) audio.getAudioTracks().forEach(t => stream.addTrack(t));

    const mime = pickMime();
    try {
      this.rec = new MediaRecorder(stream, mime ? { mimeType: mime, videoBitsPerSecond: 4_000_000 } : undefined);
    } catch (e) {
      this.rec = new MediaRecorder(stream);
    }
    this.chunks = [];
    this.rec.ondataavailable = e => { if (e.data && e.data.size) this.chunks.push(e.data); };
    this.rec.start(1000);
    this.startedAt = performance.now();
    m.root.classList.add('recording');
  }

  stop(save = false) {
    if (!this.rec) return;
    const rec = this.rec;
    this.rec = null;
    this.match.root.classList.remove('recording');
    rec.onstop = () => { if (save) this._save(rec.mimeType); };
    try { rec.stop(); } catch (e) { /* ignore */ }
  }

  async _save(mimeType) {
    const type = (mimeType || 'video/webm').split(';')[0];
    const blob = new Blob(this.chunks, { type });
    this.chunks = [];
    const ext = type.includes('mp4') ? 'mp4' : 'webm';
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    const name = `${CONFIG.GAME_NAME}-clip-${stamp}.${ext}`;
    try {
      const file = new File([blob], name, { type });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], title: `${CONFIG.GAME_NAME} clip` });
        return;
      }
    } catch (e) { /* fall back to download */ }
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  }

  _prepareGun() {
    const svg = this.match.root.querySelector('#gun');
    if (!svg) return;
    const xml = new XMLSerializer().serializeToString(svg);
    const img = new Image();
    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(xml);
    this.gunImg = img;
  }

  frame(now) {
    if (!this.rec) return;
    const m = this.match, ctx = this.ctx, W = this.canvas.width, H = this.canvas.height;
    const v = m.video;
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, W, H);
    if (v.videoWidth) {
      const s = Math.max(W / v.videoWidth, H / v.videoHeight) * (m.aiming ? CONFIG.AIM_ZOOM : 1);
      const dw = v.videoWidth * s, dh = v.videoHeight * s;
      ctx.drawImage(v, (W - dw) / 2, (H - dh) / 2, dw, dh);
    }

    // Hurt flash
    const since = now - m.hurtAt;
    if (since < 500) {
      const g = ctx.createRadialGradient(W / 2, H / 2, H * 0.3, W / 2, H / 2, W * 0.7);
      g.addColorStop(0, 'rgba(200,0,0,0)');
      g.addColorStop(1, `rgba(200,0,0,${0.6 * (1 - since / 500)})`);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
    }

    // Gun
    if (this.gunImg && this.gunImg.complete && !m.aiming && m.alive) {
      const gw = W * 0.36, gh = gw * 0.75;
      const kick = now - m.lastShot < 80 ? 8 : 0;
      ctx.drawImage(this.gunImg, W - gw - W * 0.04 + kick, H - gh + H * 0.02 + kick, gw, gh);
    }

    // Crosshair / red dot
    const cx = W / 2, cy = H / 2;
    ctx.strokeStyle = m.target && m.target.part ? '#ff3b3b' : '#fff';
    ctx.lineWidth = 2;
    if (m.aiming) {
      ctx.fillStyle = '#ff2a2a';
      ctx.beginPath(); ctx.arc(cx, cy, 4, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = 'rgba(20,20,20,0.9)';
      ctx.lineWidth = 18;
      ctx.strokeRect(cx - H * 0.22, cy - H * 0.18, H * 0.44, H * 0.36);
    } else {
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        ctx.beginPath();
        ctx.moveTo(cx + dx * 6, cy + dy * 6);
        ctx.lineTo(cx + dx * 16, cy + dy * 16);
        ctx.stroke();
      }
    }

    // Damage numbers
    ctx.textAlign = 'left';
    for (const f of m.floaters) {
      const age = now - f.t;
      if (age > 900) continue;
      ctx.globalAlpha = 1 - age / 900;
      ctx.fillStyle = f.head ? '#ffd23f' : '#fff';
      ctx.font = `bold ${f.head ? 40 : 30}px system-ui, sans-serif`;
      ctx.fillText(f.text, cx + f.dx, cy + f.dy - age * 0.04);
    }
    ctx.globalAlpha = 1;

    // Health and ammo
    ctx.font = 'bold 26px system-ui, sans-serif';
    ctx.fillStyle = '#fff';
    ctx.fillText(`HP ${Math.max(0, m.hp)}`, 30, 50);
    ctx.fillStyle = 'rgba(255,255,255,0.25)';
    ctx.fillRect(30, 62, 200, 10);
    ctx.fillStyle = m.hp / CONFIG.MAX_HP <= 0.3 ? '#ff4d4d' : '#f3e7a1';
    ctx.fillRect(30, 62, 200 * Math.max(0, m.hp) / CONFIG.MAX_HP, 10);
    ctx.textAlign = 'right';
    ctx.fillStyle = m.ammo <= 5 ? '#ffb020' : '#fff';
    ctx.fillText(`${m.ammo} / ${CONFIG.MAG_SIZE}`, W - 30, 50);
    ctx.fillStyle = '#fff';
    ctx.textAlign = 'center';
    ctx.font = 'bold 22px system-ui, sans-serif';
    ctx.fillText(m.root.querySelector('#timer').textContent, W / 2, 40);

    // Kill feed
    ctx.font = '600 18px system-ui, sans-serif';
    m.feedItems.forEach((f, i) => {
      if (now - f.t > 5000) return;
      ctx.fillText(f.text, W / 2, 72 + i * 24);
    });

    // REC dot
    ctx.fillStyle = Math.floor((now - this.startedAt) / 500) % 2 ? '#ff2a2a' : 'rgba(255,42,42,0.4)';
    ctx.beginPath(); ctx.arc(W - 30, H - 30, 8, 0, Math.PI * 2); ctx.fill();
    ctx.textAlign = 'left';
  }
}
