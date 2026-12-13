// Camera, pose detection, body geometry, hit testing and shirt colour sampling.
import { CONFIG } from './config.js';
import { robustColor } from './color.js';

/* ---------------- Camera ---------------- */

export class Camera {
  constructor() {
    this.stream = null;
    this.facing = 'environment';
    this.views = new Set();
  }

  get active() { return !!this.stream; }

  async start(facing = this.facing) {
    if (this.stream && facing === this.facing) return this.stream;
    this.stop(false);
    this.facing = facing;
    if (!window.isSecureContext || !navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      const e = new Error('insecure');
      e.name = 'InsecureContext';
      throw e;
    }
    const attempts = [
      { audio: false, video: { facingMode: { ideal: facing }, width: { ideal: 1280 }, height: { ideal: 720 } } },
      { audio: false, video: { facingMode: { ideal: facing } } },
      { audio: false, video: true },
    ];
    let lastErr = null;
    for (const constraints of attempts) {
      try {
        this.stream = await navigator.mediaDevices.getUserMedia(constraints);
        break;
      } catch (err) {
        lastErr = err;
        // Permission problems won't be fixed by asking differently.
        if (err && (err.name === 'NotAllowedError' || err.name === 'SecurityError')) break;
      }
    }
    if (!this.stream) throw lastErr || new Error('Camera unavailable');
    for (const v of this.views) this._bind(v);
    return this.stream;
  }

  async flip() {
    return this.start(this.facing === 'environment' ? 'user' : 'environment');
  }

  attach(video) {
    this.views.add(video);
    if (this.stream) this._bind(video);
  }

  _bind(video) {
    video.muted = true;
    video.setAttribute('playsinline', '');
    video.srcObject = this.stream;
    video.classList.toggle('mirrored', this.facing === 'user');
    const p = video.play();
    if (p && p.catch) p.catch(() => {});
  }

  stop(clearViews = true) {
    if (this.stream) this.stream.getTracks().forEach(t => t.stop());
    this.stream = null;
    if (clearViews) for (const v of this.views) v.srcObject = null;
  }
}

// A clear explanation of why the camera could not start, with what to do.
export function cameraErrorMessage(err) {
  const name = err && err.name;
  const ua = navigator.userAgent || '';
  const inApp = /FBAN|FBAV|FB_IAB|Messenger|Instagram|Line\/|Telegram|WhatsApp|imo|; wv\)/i.test(ua);
  if (inApp) {
    return 'This app\'s built-in browser blocks the camera. Tap ⋮ (menu) and choose "Open in Chrome", or copy the link into Chrome.';
  }
  if (name === 'InsecureContext') {
    return 'The camera only works on the https:// link. Open https://nuhanhabib.github.io/clashroom/ in Chrome.';
  }
  if (name === 'NotAllowedError' || name === 'SecurityError') {
    return 'Camera is blocked for this website. Tap the icon left of the web address → Permissions (or Site settings) → Camera → Allow, then reload the page.';
  }
  if (name === 'NotFoundError' || name === 'OverconstrainedError') {
    return 'No usable camera was found on this device.';
  }
  if (name === 'NotReadableError' || name === 'AbortError') {
    return 'The camera is being used by another app. Close other camera apps (or restart Chrome) and try again.';
  }
  return `Could not start the camera (${name || 'unknown error'}). Reload the page and try again.`;
}

/* ---------------- Detectors ---------------- */
// Two models work together:
//  - the pose model finds body points (head, shoulders, arms, hips, legs)
//  - the person detector double-checks that it really is a person (not a chair)

let detectorPromise = null;
let visionPromise = null;

function loadVision() {
  if (!visionPromise) {
    visionPromise = (async () => {
      const mp = await import(CONFIG.MEDIAPIPE_URL);
      const fileset = await mp.FilesetResolver.forVisionTasks(CONFIG.MEDIAPIPE_WASM);
      return { mp, fileset };
    })();
    visionPromise.catch(() => { visionPromise = null; });
  }
  return visionPromise;
}

async function loadPose({ mp, fileset }) {
  const make = (model, delegate) => mp.PoseLandmarker.createFromOptions(fileset, {
    baseOptions: { modelAssetPath: model, delegate },
    runningMode: 'VIDEO',
    numPoses: CONFIG.MAX_POSES,
    minPoseDetectionConfidence: CONFIG.POSE_CONFIDENCE,
    minPosePresenceConfidence: CONFIG.POSE_CONFIDENCE,
    minTrackingConfidence: CONFIG.POSE_CONFIDENCE,
  });
  const options = [
    [CONFIG.POSE_MODEL_FULL, 'GPU', 'full'],
    [CONFIG.POSE_MODEL_LITE, 'GPU', 'lite'],
    [CONFIG.POSE_MODEL_LITE, 'CPU', 'lite-cpu'],
  ];
  let lastErr;
  for (const [model, delegate, label] of options) {
    try { return { landmarker: await make(model, delegate), label }; }
    catch (e) { lastErr = e; }
  }
  throw lastErr;
}

async function loadPerson({ mp, fileset }) {
  const make = delegate => mp.ObjectDetector.createFromOptions(fileset, {
    baseOptions: { modelAssetPath: CONFIG.PERSON_MODEL, delegate },
    runningMode: 'VIDEO',
    scoreThreshold: CONFIG.PERSON_SCORE,
    categoryAllowlist: ['person'],
    maxResults: CONFIG.MAX_POSES + 2,
  });
  try { return await make('GPU'); }
  catch (e) {
    try { return await make('CPU'); } catch (e2) { console.warn('Person detector unavailable', e2); return null; }
  }
}

export function loadPoseDetector() {
  if (!detectorPromise) {
    detectorPromise = (async () => {
      const vision = await loadVision();
      const [pose, person] = await Promise.all([loadPose(vision), loadPerson(vision)]);
      return new PoseDetector(pose.landmarker, person, pose.label + (person ? ' + person check' : ''));
    })();
    detectorPromise.catch(() => { detectorPromise = null; });
  }
  return detectorPromise;
}

function stamp(prev) {
  const ts = performance.now();
  return ts <= prev ? prev + 1 : ts;
}

export class PoseDetector {
  constructor(landmarker, personDetector, label) {
    this.landmarker = landmarker;
    this.person = personDetector;
    this.label = label;
    this.lastTs = 0;
    this.lastPersonTs = 0;
  }

  get hasPersonCheck() { return !!this.person; }

  // Returns an array of poses (each 33 normalised landmarks) or null if no frame.
  detect(video) {
    if (!video || video.readyState < 2 || !video.videoWidth) return null;
    this.lastTs = stamp(this.lastTs);
    const result = this.landmarker.detectForVideo(video, this.lastTs);
    return result && result.landmarks ? result.landmarks : [];
  }

  // Returns person boxes in video pixels [{ x, y, w, h, score }], or null if unavailable.
  detectPeople(video) {
    if (!this.person || !video || video.readyState < 2 || !video.videoWidth) return null;
    this.lastPersonTs = stamp(this.lastPersonTs);
    const result = this.person.detectForVideo(video, this.lastPersonTs);
    return (result && result.detections ? result.detections : []).map(d => ({
      x: d.boundingBox.originX, y: d.boundingBox.originY,
      w: d.boundingBox.width, h: d.boundingBox.height,
      score: d.categories && d.categories[0] ? d.categories[0].score : 0,
    }));
  }
}

/* ---------------- Frame sampling ---------------- */

export class FrameSampler {
  constructor(width = 160) {
    this.width = width;
    this.canvas = document.createElement('canvas');
    this.ctx = this.canvas.getContext('2d', { willReadFrequently: true });
  }

  grab(video) {
    const vw = video.videoWidth, vh = video.videoHeight;
    if (!vw || !vh) return null;
    const w = this.width, h = Math.max(1, Math.round(this.width * vh / vw));
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
    this.ctx.drawImage(video, 0, 0, w, h);
    return { data: this.ctx.getImageData(0, 0, w, h).data, w, h };
  }
}

function pixelAt(frame, nx, ny) {
  const x = Math.min(frame.w - 1, Math.max(0, Math.round(nx * (frame.w - 1))));
  const y = Math.min(frame.h - 1, Math.max(0, Math.round(ny * (frame.h - 1))));
  const i = (y * frame.w + x) * 4;
  return [frame.data[i], frame.data[i + 1], frame.data[i + 2]];
}

// Colour of the centre box of the frame (used when scanning a shirt).
export function centerColor(frame, boxFraction = 0.3) {
  const samples = [];
  const n = 15;
  const start = 0.5 - boxFraction / 2;
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      samples.push(pixelAt(frame, start + boxFraction * (i / (n - 1)), start + boxFraction * (j / (n - 1))));
    }
  }
  return robustColor(samples);
}

/* ---------------- Body geometry ---------------- */

const LM = {
  NOSE: 0, LEYE: 2, REYE: 5, LEAR: 7, REAR: 8,
  LSH: 11, RSH: 12, LEL: 13, REL: 14, LWR: 15, RWR: 16,
  LHIP: 23, RHIP: 24, LKN: 25, RKN: 26, LAN: 27, RAN: 28,
};

const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
const lerp = (a, b, t) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });

// Convert one pose into simple shapes in video pixel space.
// Returns null when the points don't look like a real, clearly visible person.
export function bodyGeometry(lm, vw, vh, visMin = CONFIG.VISIBILITY_MIN) {
  const P = i => ({ x: lm[i].x * vw, y: lm[i].y * vh, v: lm[i].visibility ?? 1 });
  const ok = p => p.v >= visMin;

  const ls = P(LM.LSH), rs = P(LM.RSH);
  // One shoulder must be clear; the other may be partly hidden (someone standing side-on).
  if (!(ok(ls) || ok(rs)) || Math.min(ls.v, rs.v) < visMin * 0.5) return null;

  const facePts = [LM.NOSE, LM.LEYE, LM.REYE, LM.LEAR, LM.REAR].map(P).filter(p => p.v >= visMin * 0.8);
  let lh = P(LM.LHIP), rh = P(LM.RHIP);
  const hipsOk = ok(lh) && ok(rh);
  if (!facePts.length && !hipsOk) return null;      // need a head or hips as well

  const shMid = mid(ls, rs);
  const sw = dist(ls, rs);
  const torsoLen = hipsOk ? dist(shMid, mid(lh, rh)) : 0;
  const scale = Math.max(sw, torsoLen * 0.7);
  if (scale < vw * 0.025) return null;               // too small / far to judge
  if (hipsOk && sw > 4 && (torsoLen / sw < 0.5 || torsoLen / sw > 5)) return null; // not body-shaped

  // "Down" direction of the body (perpendicular to the shoulder line).
  let down = hipsOk
    ? { x: mid(lh, rh).x - shMid.x, y: mid(lh, rh).y - shMid.y }
    : { x: -(rs.y - ls.y), y: rs.x - ls.x };
  const dl = Math.hypot(down.x, down.y) || 1;
  down = { x: down.x / dl, y: down.y / dl };
  if (!hipsOk && down.y < 0) down = { x: -down.x, y: -down.y };

  let synthetic = false;
  if (!hipsOk) {
    synthetic = true;
    lh = { x: ls.x + down.x * scale * 1.3, y: ls.y + down.y * scale * 1.3, v: 1 };
    rh = { x: rs.x + down.x * scale * 1.3, y: rs.y + down.y * scale * 1.3, v: 1 };
  }

  // When someone stands side-on the shoulders overlap; give the torso a minimum width.
  let A = ls, B = rs, C = rh, D = lh;
  const minHalf = scale * 0.22;
  if (sw < minHalf * 2) {
    const side = { x: down.y, y: -down.x };
    const hm = mid(lh, rh);
    A = { x: shMid.x - side.x * minHalf, y: shMid.y - side.y * minHalf };
    B = { x: shMid.x + side.x * minHalf, y: shMid.y + side.y * minHalf };
    C = { x: hm.x + side.x * minHalf, y: hm.y + side.y * minHalf };
    D = { x: hm.x - side.x * minHalf, y: hm.y - side.y * minHalf };
  }
  const colorQuad = [A, B, C, D];
  const centroid = { x: (A.x + B.x + C.x + D.x) / 4, y: (A.y + B.y + C.y + D.y) / 4 };
  const torso = colorQuad.map(p => lerp(centroid, p, 1.04));

  // Head: a circle around the face points, sized from the ears/eyes, kept above the shoulders.
  let head;
  if (facePts.length) {
    const c = facePts.reduce((s2, p) => ({ x: s2.x + p.x / facePts.length, y: s2.y + p.y / facePts.length }), { x: 0, y: 0 });
    const le = P(LM.LEAR), re = P(LM.REAR), ley = P(LM.LEYE), rey = P(LM.REYE);
    let r = scale * 0.26;
    if (le.v >= visMin * 0.8 && re.v >= visMin * 0.8) r = Math.max(r * 0.7, dist(le, re) * 0.62);
    else if (ley.v >= visMin * 0.8 && rey.v >= visMin * 0.8) r = Math.max(r * 0.7, dist(ley, rey) * 1.5);
    head = { c, r: Math.min(r, scale * 0.42) };
  } else {
    head = { c: { x: shMid.x - down.x * scale * 0.62, y: shMid.y - down.y * scale * 0.62 }, r: scale * 0.24 };
  }

  const seg = (i, j, thick) => {
    const a = P(i), b = P(j);
    return ok(a) && ok(b) ? { a, b, r: thick } : null;
  };
  const arms = [
    seg(LM.LSH, LM.LEL, scale * 0.14), seg(LM.LEL, LM.LWR, scale * 0.11),
    seg(LM.RSH, LM.REL, scale * 0.14), seg(LM.REL, LM.RWR, scale * 0.11),
  ].filter(Boolean);
  const legs = synthetic ? [] : [
    seg(LM.LHIP, LM.LKN, scale * 0.19), seg(LM.LKN, LM.LAN, scale * 0.15),
    seg(LM.RHIP, LM.RKN, scale * 0.19), seg(LM.RKN, LM.RAN, scale * 0.15),
  ].filter(Boolean);

  return { head, torso, colorQuad, arms, legs, centroid, scale, synthetic, shMid, down };
}

function pointInPolygon(pt, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if ((a.y > pt.y) !== (b.y > pt.y) &&
        pt.x < (b.x - a.x) * (pt.y - a.y) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

function distToSegment(p, a, b) {
  const dx = b.x - a.x, dy = b.y - a.y;
  const len2 = dx * dx + dy * dy || 1;
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2));
  return Math.hypot(p.x - (a.x + dx * t), p.y - (a.y + dy * t));
}

function distToPolygon(p, poly) {
  if (pointInPolygon(p, poly)) return 0;
  let d = Infinity;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) d = Math.min(d, distToSegment(p, poly[j], poly[i]));
  return d;
}

// How far point (x, y) is outside each body part (0 or less = directly on it).
function partExcess(geom, p) {
  // A point at or below the shoulder line is never the head.
  const along = (p.x - geom.shMid.x) * geom.down.x + (p.y - geom.shMid.y) * geom.down.y;
  const headE = along > -geom.scale * 0.05
    ? Infinity
    : Math.hypot(p.x - geom.head.c.x, p.y - geom.head.c.y) - geom.head.r;
  const out = [
    ['head', headE],
    ['torso', distToPolygon(p, geom.torso)],
  ];
  for (const s of geom.arms) out.push(['arm', distToSegment(p, s.a, s.b) - s.r]);
  for (const s of geom.legs) out.push(['leg', distToSegment(p, s.a, s.b) - s.r]);
  return out;
}

const PRIORITY = { head: 0, torso: 1, arm: 2, leg: 3 };

// Which body part is at point (x, y)? With aim help, a near miss still counts.
// Returns { part, excess } or null. Direct hits win over near misses; among
// direct hits the head counts first.
export function hitTest(geom, x, y, assist = 0, headAssist = 0) {
  const p = { x, y };
  let direct = null, near = null;
  for (const [part, e] of partExcess(geom, p)) {
    if (e <= 0) {
      if (!direct || PRIORITY[part] < PRIORITY[direct.part]) direct = { part, excess: e };
    } else {
      const tol = (part === 'head' ? headAssist : assist) * geom.scale;
      if (e <= tol && (!near || e < near.excess)) near = { part, excess: e };
    }
  }
  return direct || near;
}

// Strict version: which body part is exactly at (x, y)?
export function hitPart(geom, x, y) {
  const r = hitTest(geom, x, y, 0, 0);
  return r ? r.part : null;
}

// Median shirt colour from the upper chest area of a body.
export function torsoColor(geom, frame, vw, vh) {
  const [A, B, C, D] = geom.colorQuad;
  const samples = [];
  const n = 7;
  for (let i = 0; i < n; i++) {
    const s = 0.25 + 0.5 * (i / (n - 1));
    const top = lerp(A, B, s), bottom = lerp(D, C, s);
    for (let j = 0; j < n; j++) {
      const t = 0.15 + 0.5 * (j / (n - 1));
      const q = lerp(top, bottom, t);
      if (q.x < 0 || q.y < 0 || q.x > vw || q.y > vh) continue;
      samples.push(pixelAt(frame, q.x / vw, q.y / vh));
    }
  }
  return samples.length >= 8 ? robustColor(samples) : null;
}
