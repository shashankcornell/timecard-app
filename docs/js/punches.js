// Finds each punch on the straightened punch column and cuts it out twice:
// once with the printed green lines removed and once untouched.
import { LEFT, COL, PAD, ROW } from './card.js';

function removeLines({ data, width: W, height: H }) {
  const n = W * H, ch = new Float32Array(n), max = new Uint8Array(n), out = new Uint8ClampedArray(data);
  const blur = c => {
    const t = new Float32Array(n), r = new Float32Array(n);
    for (let y = 0; y < H; y++) for (let x = 1; x < W - 1; x++) { const i = y * W + x; t[i] = (data[i * 4 - 4 + c] + 2 * data[i * 4 + c] + data[i * 4 + 4 + c]) / 4; }
    for (let i = W; i < n - W; i++) r[i] = (t[i - W] + 2 * t[i] + t[i + W]) / 4;
    return r;
  };
  const r = blur(0), g = blur(1), mask = new Uint8Array(n);
  // Trace each printed row line near where it should be: greenest path between two free ends and a slight bow.
  const N = 20, x0 = LEFT + 6, step = (W - x0 - 4) / N, D = 9;
  for (let row = 0; row <= 28; row++) {
    const base = PAD + row * ROW, green = [];
    for (let k = 0; k < N; k++) {
      const c = new Float32Array(2 * D + 1), dark = new Float32Array(2 * D + 1);
      for (let d = -D; d <= D; d++) {
        const y = base + d; let s = 0, m = 0, k0 = 0;
        if (y < 1 || y >= H - 1) continue;
        for (let x = x0 + k * step | 0; x < x0 + (k + 1) * step; x += 2, m++) { s += g[y * W + x] - r[y * W + x]; k0 += r[y * W + x]; }
        c[d + D] = s / m; dark[d + D] = -k0 / m;
      }
      const lo = [...c].sort((p, q) => p - q)[D]; // compare with the paper's own tint
      const dl = [...dark].sort((p, q) => p - q)[D];
      green.push(c.map((v, i) => Math.min(20, v - lo) + Math.min(40, dark[i] - dl) * 0.5));
    }
    let best = -1, path = null;
    for (let a = -7; a <= 7; a++) for (let b = -7; b <= 7; b++) for (const bow of [-1.5, 0, 1.5]) {
      let s = 0;
      const f = t => a + (b - a) * t + bow * 4 * t * (1 - t);
      for (let k = 0; k < N; k++) s += green[k][Math.round(f((k + 0.5) / N)) + D] || 0;
      if (s > best) { best = s; path = f; }
    }
    if (best / N < 3) continue;
    for (let x = LEFT - 30; x < W; x++) {
      const y = base + Math.round(path(Math.max(0, (x - x0) / (W - x0))));
      for (let d = -4; d <= 4; d++) if (y + d >= 0 && y + d < H) mask[(y + d) * W + x] = 1;
    }
  }
  // Bridge each removed line from the clean pixels just above and below it.
  for (let x = 0; x < W; x++) for (let y = 0; y < H; y++) if (mask[y * W + x]) {
    let e = y; while (e < H && mask[e * W + x]) e++;
    const a = Math.max(0, y - 1), b = Math.min(H - 1, e);
    for (let k = y; k < e; k++) for (let c = 0; c < 3; c++) {
      const t = (k - a) / (b - a || 1);
      out[(k * W + x) * 4 + c] = data[(a * W + x) * 4 + c] * (1 - t) + data[(b * W + x) * 4 + c] * t;
    }
    y = e;
  }
  return { data: out, width: W, height: H };
}

function inkMap({ data, width: W, height: H }) {
  const S = 24, gw = Math.ceil(W / S), gh = Math.ceil(H / S), bg = new Float32Array(gw * gh);
  const v = i => Math.max(data[i * 4], data[i * 4 + 1], data[i * 4 + 2]);
  for (let j = 0; j < gh; j++) for (let i = 0; i < gw; i++) { // paper brightness around each tile
    const a = [];
    for (let y = Math.max(0, (j - 1) * S); y < Math.min(H, (j + 2) * S); y += 4) for (let x = Math.max(0, (i - 1) * S); x < Math.min(W, (i + 2) * S); x += 4) a.push(v(y * W + x));
    a.sort((p, q) => p - q); bg[j * gw + i] = a[a.length * 0.6 | 0];
  }
  const ink = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) for (let x = LEFT + 8; x < LEFT + COL - 45; x++) {
    const u = Math.min(gw - 1.001, Math.max(0, x / S - 0.5)), w = Math.min(gh - 1.001, Math.max(0, y / S - 0.5)), a = u | 0, b = w | 0, p = u - a, q = w - b, k = b * gw + a;
    const paper = (bg[k] * (1 - p) + bg[k + 1] * p) * (1 - q) + (bg[k + gw] * (1 - p) + bg[k + gw + 1] * p) * q;
    if (paper - v(y * W + x) > Math.max(9, paper * 0.095)) ink[y * W + x] = 1;
  }
  // Leftovers of the printed lines run longer than any stroke of a stamp: not ink.
  for (let y = 0; y < H; y++) for (let x = 0, s = 0; x <= W; x++) if (x === W || !ink[y * W + x]) {
    if (x - s > 34) ink.fill(0, y * W + s, y * W + x);
    s = x + 1;
  }
  return ink;
}

function findPunches(sheet) {
  const clean = removeLines(sheet), ink = inkMap(clean), W = sheet.width, H = sheet.height;
  const solid = (x, y) => ink[y * W + x] && ((ink[y * W + x + 1] && (ink[(y + 1) * W + x] || ink[(y - 1) * W + x])) || (ink[y * W + x - 1] && (ink[(y + 1) * W + x] || ink[(y - 1) * W + x])));
  const X0 = LEFT + 8, X1 = LEFT + COL - 45, XC = (X0 + X1) / 2;
  // Ink per row between y0 and y1, following lines that slope by k.
  const profile = (y0, y1, k) => {
    const raw = new Float32Array(y1 - y0), p = new Float32Array(y1 - y0);
    for (let x = X0; x < X1; x++) {
      const d = Math.round(k * (x - XC));
      for (let y = y0; y < y1; y++) { const v = y + d; if (v > 0 && v < H - 1 && solid(x, v)) raw[y - y0]++; }
    }
    for (let y = 2; y < p.length - 2; y++) p[y] = (raw[y - 2] + raw[y - 1] + raw[y] + raw[y + 1] + raw[y + 2]) / 5;
    return p;
  };
  const runs = (p, y0) => {
    const out = []; let s = -1;
    for (let i = 0; i <= p.length; i++) {
      const on = i < p.length && p[i] > 14;
      if (on && s < 0) s = i;
      if (!on && s >= 0) { if (i - s >= 22) out.push([s + y0, i + y0]); s = -1; }
    }
    return out;
  };
  // Stamps lying in one stretch of ink, if its rows slope by k.
  const split = (a, z, y0, k, p) => {
    const bands = [];
    for (const [b, e] of runs(p, y0)) {
      if (e < a + 8 || b > z - 8) continue; // a neighbour, handled in its own turn
      const n = e - b > 85 ? Math.round((e - b) / 55) : 1, cuts = [b]; // stamps that touch
      for (let j = 1; j < n; j++) {
        const m = b + (e - b) * j / n; let c = m | 0;
        for (let y = m - 12 | 0; y < m + 12; y++) if (p[y - y0] < p[c - y0]) c = y;
        cuts.push(c);
      }
      cuts.forEach((c, j) => bands.push({ a: c, z: j + 1 < n ? cuts[j + 1] : e, k }));
    }
    return bands.map(cut).filter(Boolean);
  };
  const cut = ({ a, z, k }) => {
    let x0 = W, x1 = 0;
    for (let x = 0; x < W; x++) {
      const d = Math.round(k * (x - XC)); let n = 0;
      for (let y = a; y < z; y++) { const v = y + d; if (v > 0 && v < H - 1 && solid(x, v)) n++; }
      if (n > 1) { x0 = Math.min(x0, x); x1 = x; }
    }
    x1 = Math.min(W, x1 + 11); x0 = Math.max(0, x0 - 20, x1 - 565);
    if (x0 < LEFT + 14 + 8) x0 = Math.max(0, x1 - 565); // stamp began on or left of the ruled line
    if (x1 - x0 <= 60) return null;
    return {
      a, z, slot: Math.max(0, Math.min(27, Math.round(((a + z) / 2 - PAD) / ROW - 0.5))),
      crops: [level(clean, x0, a - 4, x1, z + 4, k, XC), level(sheet, x0, a - 9, x1, z + 9, k, XC)],
    };
  };
  return runs(profile(0, H, 0), 0).map(([a, z]) => {
    // Cards go into the clock crooked: find the slope that makes this stamp's rows sharpest.
    const y0 = Math.max(0, a - 50), y1 = Math.min(H, z + 50), seen = [];
    let k = 0, top = 0;
    for (let t = -0.16; t <= 0.1601; t += 0.01) {
      const v = profile(y0, y1, t).reduce((n, c) => n + Math.min(c, 150) ** 2, 0) * (1 - Math.abs(t) * 0.5);
      if (v > top) { top = v; k = t; }
    }
    // The best guess first, then others to try if that does not read as a complete stamp.
    return [k, 0, k / 2, k - 0.03, k + 0.03, 0.09, -0.09, 0.06, -0.06].filter(t => !seen.some(u => Math.abs(u - t) < 0.008) && seen.push(t))
      .map(t => () => split(a, z, y0, t, profile(y0, y1, t)));
  });
}

// Read every stamp on the sheet. read(crop) gives text; judge(texts) gives 1 for a clean, complete stamp, less otherwise.
export async function readPunches(sheet, read, judge, progress = () => {}) {
  const groups = findPunches(sheet), all = [];
  for (const [i, guesses] of groups.entries()) {
    let best = null;
    for (const guess of guesses) {
      await progress(i, groups.length);
      const found = guess();
      if (!found.length) continue;
      let score = 0;
      for (const p of found) { p.texts = [await read(p.crops[0]), await read(p.crops[1])]; p.score = judge(p.texts); score += p.score - 0.6; }
      if (!best || score > best.score + 0.01) best = { score, found };
      if (found.every(p => p.score >= 0.8)) break;
    }
    if (best) all.push(...best.found);
  }
  // Two stretches of ink can turn out to be the same stamp: keep the better reading.
  all.sort((p, q) => q.score - p.score);
  const keep = all.filter((b, i) => !all.slice(0, i).some(o => Math.min(o.z, b.z) - Math.max(o.a, b.a) > 0.5 * Math.min(o.z - o.a, b.z - b.a)));
  return keep.sort((p, q) => p.a - q.a).map(p => ({ slot: p.slot, texts: p.texts, crop: p.crops[1] }));
}

// Cut out a stamp, straightening its slope.
function level({ data, width: W, height: H }, x0, y0, x1, y1, k, xc) {
  const w = x1 - x0, h = y1 - y0, out = new Uint8ClampedArray(w * h * 4);
  for (let x = 0; x < w; x++) {
    const d = k * (x + x0 - xc);
    for (let y = 0; y < h; y++) {
      const v = Math.max(0, Math.min(H - 1.001, y + y0 + d)), r = v | 0, f = v - r, i = (r * W + x + x0) * 4, o = (y * w + x) * 4;
      for (let c = 0; c < 3; c++) out[o + c] = data[i + c] * (1 - f) + data[i + W * 4 + c] * f;
      out[o + 3] = 255;
    }
  }
  return { data: out, width: w, height: h };
}
