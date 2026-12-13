// Colour helpers: sRGB -> CIELAB, distances, robust averaging.

function srgbToLinear(c) {
  c /= 255;
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

function labF(t) {
  return t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116;
}

export function rgbToLab(r, g, b) {
  const R = srgbToLinear(r), G = srgbToLinear(g), B = srgbToLinear(b);
  const X = (R * 0.4124 + G * 0.3576 + B * 0.1805) / 0.95047;
  const Y = (R * 0.2126 + G * 0.7152 + B * 0.0722);
  const Z = (R * 0.0193 + G * 0.1192 + B * 0.9505) / 1.08883;
  const fx = labF(X), fy = labF(Y), fz = labF(Z);
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
}

// Lightness counts half as much as hue/chroma, so the same shirt in
// brighter or darker light still matches.
export function labDistance(a, b) {
  const dL = (a[0] - b[0]) * 0.5;
  const da = a[1] - b[1];
  const db = a[2] - b[2];
  return Math.sqrt(dL * dL + da * da + db * db);
}

function median(values) {
  const s = values.slice().sort((x, y) => x - y);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

// samples: array of [r,g,b]. Returns { lab, rgb } using per-channel medians.
export function robustColor(samples) {
  if (!samples.length) return null;
  const r = median(samples.map(s => s[0]));
  const g = median(samples.map(s => s[1]));
  const b = median(samples.map(s => s[2]));
  return { rgb: [Math.round(r), Math.round(g), Math.round(b)], lab: rgbToLab(r, g, b) };
}

export function rgbCss(rgb) {
  return `rgb(${rgb[0]},${rgb[1]},${rgb[2]})`;
}

// Find the closest registered player colour.
// players: [{ id, lab }]. Returns { id, dist } or null if nothing is close enough.
export function matchColor(lab, players, maxDist) {
  let best = null;
  for (const p of players) {
    if (!p.lab) continue;
    const d = labDistance(lab, p.lab);
    if (d <= maxDist && (!best || d < best.dist)) best = { id: p.id, dist: d };
  }
  return best;
}

// Pairs of players whose shirts are too similar to tell apart.
export function similarPairs(players, minDist) {
  const out = [];
  for (let i = 0; i < players.length; i++) {
    for (let j = i + 1; j < players.length; j++) {
      const a = players[i], b = players[j];
      if (a.lab && b.lab && labDistance(a.lab, b.lab) < minDist) out.push([a.id, b.id]);
    }
  }
  return out;
}
