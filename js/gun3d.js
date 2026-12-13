// First-person 3D rifle with gloved hands, drawn over the camera with three.js.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

const HIP = { x: 0.13, y: -0.125, z: -0.36, rx: 0.06, ry: 0.10, rz: -0.03 };
const ADS = { x: 0, y: -0.112, z: -0.30, rx: 0, ry: 0, rz: 0 };

function box(w, h, d, mat, r = 0.006) {
  return new THREE.Mesh(new RoundedBoxGeometry(w, h, d, 2, Math.min(r, w / 2.2, h / 2.2, d / 2.2)), mat);
}

function cyl(r, len, mat, seg = 16) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, seg), mat);
  m.rotation.x = Math.PI / 2;
  return m;
}

function flashTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grad.addColorStop(0, 'rgba(255,255,230,1)');
  grad.addColorStop(0.25, 'rgba(255,200,90,0.95)');
  grad.addColorStop(0.6, 'rgba(255,120,20,0.35)');
  grad.addColorStop(1, 'rgba(255,80,0,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  // spikes
  g.globalCompositeOperation = 'lighter';
  g.strokeStyle = 'rgba(255,220,140,0.8)';
  g.lineWidth = 6;
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    g.beginPath();
    g.moveTo(64, 64);
    g.lineTo(64 + Math.cos(a) * 60, 64 + Math.sin(a) * 60);
    g.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function buildRifle() {
  const black = new THREE.MeshStandardMaterial({ color: 0x24262a, metalness: 0.55, roughness: 0.45 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x1a1b1e, metalness: 0.4, roughness: 0.6 });
  const steel = new THREE.MeshStandardMaterial({ color: 0x3b3e44, metalness: 0.8, roughness: 0.35 });
  const wood = new THREE.MeshStandardMaterial({ color: 0xb56f2c, metalness: 0.05, roughness: 0.65 });
  const glove = new THREE.MeshStandardMaterial({ color: 0x1d1f22, metalness: 0.0, roughness: 0.95 });
  const knuckle = new THREE.MeshStandardMaterial({ color: 0x2b2e33, metalness: 0.0, roughness: 0.9 });
  const sleeve = new THREE.MeshStandardMaterial({ color: 0x2f3329, metalness: 0.0, roughness: 1.0 });

  const rifle = new THREE.Group();

  // Receiver, rail, stock
  const receiver = box(0.068, 0.088, 0.34, black, 0.01);
  rifle.add(receiver);
  const ejection = box(0.004, 0.03, 0.09, steel, 0.002);
  ejection.position.set(0.035, 0.012, 0.0);
  rifle.add(ejection);
  const rail = box(0.032, 0.016, 0.36, dark, 0.003);
  rail.position.set(0, 0.052, -0.04);
  rifle.add(rail);
  for (let i = 0; i < 14; i++) {
    const notch = box(0.036, 0.006, 0.008, steel, 0.001);
    notch.position.set(0, 0.062, -0.2 + i * 0.024);
    rifle.add(notch);
  }
  const stock = box(0.058, 0.1, 0.24, black, 0.012);
  stock.position.set(0, -0.012, 0.28);
  rifle.add(stock);
  const stockWood = box(0.062, 0.05, 0.16, wood, 0.01);
  stockWood.position.set(0, -0.035, 0.3);
  rifle.add(stockWood);

  // Handguard with wood panels, barrel, muzzle
  const guard = box(0.074, 0.078, 0.3, black, 0.012);
  guard.position.set(0, -0.004, -0.32);
  rifle.add(guard);
  const panelL = box(0.008, 0.042, 0.22, wood, 0.003);
  panelL.position.set(-0.039, -0.01, -0.32);
  const panelR = panelL.clone();
  panelR.position.x = 0.039;
  rifle.add(panelL, panelR);
  const barrel = cyl(0.012, 0.2, steel);
  barrel.position.set(0, 0.006, -0.56);
  rifle.add(barrel);
  const muzzle = cyl(0.019, 0.06, dark);
  muzzle.position.set(0, 0.006, -0.67);
  rifle.add(muzzle);
  const frontSight = box(0.012, 0.03, 0.012, dark, 0.002);
  frontSight.position.set(0, 0.062, -0.46);
  rifle.add(frontSight);

  // Magazine
  const mag = new THREE.Group();
  const magBody = box(0.048, 0.17, 0.085, dark, 0.008);
  magBody.position.set(0, -0.085, 0);
  mag.add(magBody);
  mag.position.set(0, -0.04, -0.08);
  mag.rotation.x = 0.22;
  rifle.add(mag);

  // Pistol grip
  const grip = box(0.044, 0.13, 0.055, wood, 0.012);
  grip.position.set(0, -0.1, 0.11);
  grip.rotation.x = -0.32;
  rifle.add(grip);
  const trigGuard = box(0.01, 0.01, 0.07, dark, 0.003);
  trigGuard.position.set(0, -0.06, 0.04);
  rifle.add(trigGuard);

  // Red dot sight (centre of the glass is at y = 0.112)
  const sight = new THREE.Group();
  const base = box(0.046, 0.022, 0.07, dark, 0.004);
  base.position.set(0, 0.07, 0);
  sight.add(base);
  const fw = 0.074, fh = 0.062, t = 0.009, fd = 0.05;
  const top = box(fw, t, fd, black, 0.003); top.position.set(0, 0.112 + fh / 2, 0);
  const left = box(t, fh, fd, black, 0.003); left.position.set(-fw / 2, 0.112, 0);
  const right = left.clone(); right.position.x = fw / 2;
  const bottom = box(fw, t, fd, black, 0.003); bottom.position.set(0, 0.112 - fh / 2, 0);
  sight.add(top, left, right, bottom);
  const glass = new THREE.Mesh(
    new THREE.PlaneGeometry(fw - t, fh - t),
    new THREE.MeshBasicMaterial({ color: 0x8fd8ff, transparent: true, opacity: 0.12, depthWrite: false }),
  );
  glass.position.set(0, 0.112, -0.01);
  sight.add(glass);
  const dot = new THREE.Mesh(new THREE.SphereGeometry(0.0016, 12, 12), new THREE.MeshBasicMaterial({ color: 0xff2020 }));
  dot.position.set(0, 0.112, -0.012);
  sight.add(dot);
  const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: flashTexture(), color: 0xff3030, transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending }));
  glow.scale.set(0.008, 0.008, 1);
  glow.position.copy(dot.position);
  sight.add(glow);
  sight.position.set(0, 0, -0.04);
  rifle.add(sight);

  // Right hand on the grip
  const rHand = new THREE.Group();
  const rPalm = box(0.062, 0.085, 0.07, glove, 0.02);
  rHand.add(rPalm);
  for (let i = 0; i < 4; i++) {
    const f = box(0.016, 0.02, 0.05, knuckle, 0.007);
    f.position.set(-0.03, 0.03 - i * 0.021, -0.035);
    f.rotation.y = 0.35;
    rHand.add(f);
  }
  const rThumb = box(0.018, 0.018, 0.06, glove, 0.008);
  rThumb.position.set(-0.03, 0.045, -0.01);
  rThumb.rotation.y = 0.3;
  rHand.add(rThumb);
  const rWrist = box(0.06, 0.07, 0.08, sleeve, 0.02);
  rWrist.position.set(0.015, -0.02, 0.07);
  rHand.add(rWrist);
  const rArm = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.046, 0.42, 14), sleeve);
  rArm.rotation.set(1.15, 0, 0.45);
  rArm.position.set(0.09, -0.13, 0.23);
  rHand.add(rArm);
  rHand.position.set(0.012, -0.1, 0.12);
  rHand.rotation.x = -0.3;
  rifle.add(rHand);

  // Left hand gripping the handguard from the visible side (C-grip)
  const lHand = new THREE.Group();
  const lPalm = box(0.03, 0.085, 0.11, glove, 0.014);
  lHand.add(lPalm);
  for (let i = 0; i < 4; i++) {
    const f = box(0.05, 0.02, 0.022, knuckle, 0.008);
    f.position.set(0.024, 0.05, -0.04 + i * 0.026);
    f.rotation.z = -0.35;
    lHand.add(f);
    const tip = box(0.02, 0.03, 0.02, glove, 0.007);
    tip.position.set(0.05, 0.035, -0.04 + i * 0.026);
    lHand.add(tip);
  }
  const lThumb = box(0.02, 0.022, 0.07, knuckle, 0.008);
  lThumb.position.set(-0.004, -0.045, -0.02);
  lHand.add(lThumb);
  const lCuff = box(0.05, 0.08, 0.06, sleeve, 0.02);
  lCuff.position.set(-0.03, -0.05, 0.05);
  lCuff.rotation.z = 0.5;
  lHand.add(lCuff);
  const lArm = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.046, 0.5, 14), sleeve);
  lArm.rotation.set(0.85, 0, -0.95);
  lArm.position.set(-0.17, -0.2, 0.17);
  lHand.add(lArm);
  lHand.position.set(-0.05, 0.0, -0.31);
  rifle.add(lHand);

  // Right thumb wrapped over the back of the receiver (visible above the grip)
  const rTopThumb = box(0.02, 0.02, 0.075, knuckle, 0.008);
  rTopThumb.position.set(-0.04, 0.012, 0.13);
  rTopThumb.rotation.y = -0.15;
  rifle.add(rTopThumb);
  const rBack = box(0.07, 0.06, 0.08, glove, 0.02);
  rBack.position.set(-0.01, -0.045, 0.15);
  rifle.add(rBack);

  // Muzzle flash
  const flash = new THREE.Sprite(new THREE.SpriteMaterial({ map: flashTexture(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
  flash.scale.set(0.16, 0.16, 1);
  flash.position.set(0, 0.006, -0.73);
  flash.visible = false;
  rifle.add(flash);
  const flashLight = new THREE.PointLight(0xffb050, 0, 1.2);
  flashLight.position.set(0, 0.02, -0.7);
  rifle.add(flashLight);

  return { rifle, mag, flash, flashLight };
}

export class Gun3D {
  constructor(canvas) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(50, 1, 0.01, 10);

    this.scene.add(new THREE.HemisphereLight(0xdfe8ff, 0x3a3226, 1.6));
    const key = new THREE.DirectionalLight(0xffffff, 2.2);
    key.position.set(0.6, 1.2, 0.8);
    this.scene.add(key);
    const rim = new THREE.DirectionalLight(0x9fc4ff, 0.8);
    rim.position.set(-1, 0.4, -1);
    this.scene.add(rim);

    const parts = buildRifle();
    Object.assign(this, parts);
    this.holder = new THREE.Group();
    this.holder.add(this.rifle);
    this.scene.add(this.holder);

    this.aim = 0;          // 0 = hip, 1 = aiming down the sight
    this.aimTarget = 0;
    this.recoil = 0;
    this.reloadStart = 0;
    this.reloadMs = 0;
    this.dip = 0;
    this.dipTarget = 0;
    this.flashUntil = 0;
    this.visible = true;
    this.running = false;
    this._loop = this._loop.bind(this);
    this._resize = this._resize.bind(this);
    window.addEventListener('resize', this._resize);
    this._resize();
  }

  _resize() {
    const w = this.canvas.clientWidth || window.innerWidth;
    const h = this.canvas.clientHeight || window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    // Keep the gun a sensible size in portrait too.
    this.camera.fov = w >= h ? 50 : 75;
    this.camera.updateProjectionMatrix();
    this.portrait = w < h;
  }

  start() {
    if (this.running) return;
    this.running = true;
    this.last = performance.now();
    this._resize();
    if (!this.rafId) this.rafId = requestAnimationFrame(this._loop);
  }

  stop() { this.running = false; }

  setAiming(on) { this.aimTarget = on ? 1 : 0; }
  setVisible(on) { this.visible = on; this.holder.visible = on; }
  setDown(on) { this.dipTarget = on ? 1 : 0; }

  fire() {
    this.recoil = Math.min(1.4, this.recoil + 1);
    this.flashUntil = performance.now() + 50;
    this.flash.material.rotation = Math.random() * Math.PI;
  }

  reload(ms) {
    this.reloadStart = performance.now();
    this.reloadMs = ms;
  }

  _loop(now) {
    this.rafId = 0;
    if (!this.running) return;
    const dt = Math.min(0.05, (now - this.last) / 1000);
    this.last = now;

    this.aim += (this.aimTarget - this.aim) * Math.min(1, dt * 14);
    this.dip += (this.dipTarget - this.dip) * Math.min(1, dt * 6);
    this.recoil *= Math.pow(0.0008, dt);

    const a = this.aim;
    const hipX = this.portrait ? HIP.x * 0.7 : HIP.x;
    const p = {
      x: hipX + (ADS.x - hipX) * a,
      y: HIP.y + (ADS.y - HIP.y) * a,
      z: HIP.z + (ADS.z - HIP.z) * a,
      rx: HIP.rx + (ADS.rx - HIP.rx) * a,
      ry: HIP.ry + (ADS.ry - HIP.ry) * a,
      rz: HIP.rz + (ADS.rz - HIP.rz) * a,
    };

    // Idle sway (less when aiming)
    const t = now / 1000;
    const sway = 1 - a * 0.85;
    p.x += Math.sin(t * 1.3) * 0.003 * sway;
    p.y += Math.sin(t * 2.1) * 0.002 * sway;

    // Recoil: kick back and up
    p.z += this.recoil * 0.035;
    p.rx += this.recoil * 0.06;
    p.y += this.recoil * 0.006;

    // Reload: tilt the gun, drop and reinsert the magazine
    let magDrop = 0;
    if (this.reloadMs && now - this.reloadStart < this.reloadMs) {
      const k = (now - this.reloadStart) / this.reloadMs;
      const tilt = Math.sin(Math.PI * k);
      p.rz += tilt * 0.55;
      p.rx += tilt * 0.25;
      p.y -= tilt * 0.05;
      magDrop = k < 0.5 ? (k / 0.5) : (1 - (k - 0.5) / 0.5);
    }
    this.mag.position.y = -0.04 - magDrop * 0.09;

    // Lower the gun when down / spectating
    p.y -= this.dip * 0.25;

    this.holder.position.set(p.x, p.y, p.z);
    this.holder.rotation.set(p.rx, p.ry, p.rz);

    const flashing = now < this.flashUntil;
    this.flash.visible = flashing;
    this.flashLight.intensity = flashing ? 3 : 0;

    if (this.visible) this.renderer.render(this.scene, this.camera);
    else this.renderer.clear();
    this.rafId = requestAnimationFrame(this._loop);
  }

  dispose() {
    this.stop();
    window.removeEventListener('resize', this._resize);
    this.renderer.dispose();
  }
}

let gunPromise = null;
// Load once and reuse across matches.
export function getGun(canvas) {
  if (!gunPromise) gunPromise = Promise.resolve(new Gun3D(canvas));
  return gunPromise;
}
