// Finds the time card in a photo and straightens the punch column.
// Images are {data: Uint8 RGBA, width, height}. A "quad" is the four corners of
// the punch column: top-left, top-right, bottom-right, bottom-left.

export const ROWS = 28, ROW = 72, COL = 640, LEFT = 60, PAD = 26;
export const OUT_W = LEFT + COL + 20, OUT_H = ROWS * ROW + 2 * PAD;
const UPRIGHTS = [0, -0.352, -0.53, -0.712, -0.902]; // the card's printed vertical lines, same units
const CARD_LEFT = -1.16; // card's left edge, measured in punch-column widths

// Solve the 3x3 perspective transform that maps four points onto four others.
export function homography(from, to) {
  const m = [];
  for (let i = 0; i < 4; i++) {
    const [x, y] = from[i], [u, v] = to[i];
    m.push([x, y, 1, 0, 0, 0, -u * x, -u * y, u], [0, 0, 0, x, y, 1, -v * x, -v * y, v]);
  }
  for (let c = 0; c < 8; c++) {
    let p = c;
    for (let r = c + 1; r < 8; r++) if (Math.abs(m[r][c]) > Math.abs(m[p][c])) p = r;
    [m[c], m[p]] = [m[p], m[c]];
    if (Math.abs(m[c][c]) < 1e-12) return null;
    for (let r = 0; r < 8; r++) if (r !== c) {
      const f = m[r][c] / m[c][c];
      for (let k = c; k < 9; k++) m[r][k] -= f * m[c][k];
    }
  }
  return [...m.map((r, i) => r[8] / r[i]), 1];
}
const apply = (h, x, y) => {
  const w = h[6] * x + h[7] * y + 1;
  return [(h[0] * x + h[1] * y + h[2]) / w, (h[3] * x + h[4] * y + h[5]) / w];
};
const UNIT = [[0, 0], [1, 0], [1, ROWS], [0, ROWS]];

export function straighten(img, quad) {
  const h = homography([[LEFT, PAD], [LEFT + COL, PAD], [LEFT + COL, OUT_H - PAD], [LEFT, OUT_H - PAD]], quad);
  const out = new Uint8ClampedArray(OUT_W * OUT_H * 4), { data, width: W, height: H } = img;
  let o = 0;
  for (let y = 0; y < OUT_H; y++) for (let x = 0; x < OUT_W; x++, o += 4) {
    const [sx, sy] = apply(h, x, y);
    out[o + 3] = 255;
    if (!(sx >= 0 && sy >= 0 && sx < W - 1 && sy < H - 1)) continue;
    const x0 = sx | 0, y0 = sy | 0, fx = sx - x0, fy = sy - y0, i = (y0 * W + x0) * 4;
    for (let c = 0; c < 3; c++)
      out[o + c] = (data[i + c] * (1 - fx) + data[i + 4 + c] * fx) * (1 - fy) +
        (data[i + W * 4 + c] * (1 - fx) + data[i + W * 4 + 4 + c] * fx) * fy;
  }
  return { data: out, width: OUT_W, height: OUT_H };
}

function shrink(img, f) { // average f x f blocks
  const W = (img.width / f) | 0, H = (img.height / f) | 0, rgb = new Float32Array(W * H * 3);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) for (let c = 0; c < 3; c++) {
    let s = 0;
    for (let j = 0; j < f; j++) for (let i = 0; i < f; i++) s += img.data[((y * f + j) * img.width + x * f + i) * 4 + c];
    rgb[(y * W + x) * 3 + c] = s / (f * f);
  }
  return { rgb, W, H };
}

// Straight line x = a + b*y through noisy edge points, ignoring outliers.
function fitLine(pts, tol) {
  let best = null, n = 0;
  if (pts.length < 20) return null;
  const step = Math.max(1, Math.floor(pts.length / 70)), s = pts.filter((_, i) => i % step === 0);
  for (let i = 0; i < s.length; i++) for (let j = i + 12; j < s.length; j++) {
    const b = (s[j][0] - s[i][0]) / (s[j][1] - s[i][1]), a = s[i][0] - b * s[i][1];
    if (Math.abs(b) > 0.35) continue;
    let k = 0;
    for (const p of s) if (Math.abs(a + b * p[1] - p[0]) < tol) k++;
    if (k > n) { n = k; best = [a, b]; }
  }
  return best && n / s.length > 0.25 ? best : null;
}

// The two long sides of the card: bright, nearly colourless paper.
function sides(s) {
  const { rgb, W, H } = s, lum = [], v = new Float32Array(W * H), sat = new Float32Array(W * H);
  // Cancel the colour of the room's light: the brighter half of the middle of the photo is paper.
  const mid = [], gain = [1, 1, 1];
  for (let y = H * 0.35 | 0; y < H * 0.65; y += 4) for (let x = W * 0.4 | 0; x < W * 0.7; x += 4) { const i = (y * W + x) * 3; mid.push([rgb[i], rgb[i + 1], rgb[i + 2]]); }
  mid.sort((a, b) => b[1] - a[1]); mid.length = mid.length * 0.4 | 0;
  const mean = c => mid.reduce((t, p) => t + p[c], 0) / mid.length + 1;
  for (const c of [0, 2]) gain[c] = mean(1) / mean(c) * (c ? 0.88 : 1.05); // a cream card is slightly warm
  for (let i = 0; i < W * H; i++) {
    const r = rgb[i * 3] * gain[0], g = rgb[i * 3 + 1], b = rgb[i * 3 + 2] * gain[2];
    v[i] = Math.max(r, g, b); sat[i] = v[i] ? 1 - Math.min(r, g, b) / v[i] : 1;
  }
  for (let y = H * 0.35 | 0; y < H * 0.65; y += 3) for (let x = W * 0.35 | 0; x < W * 0.65; x += 3) lum.push(v[y * W + x]);
  lum.sort((a, b) => a - b);
  const paper = lum[lum.length * 0.6 | 0], tries = [];
  for (const cut of [0.72, 0.82, 0.62]) for (const smax of [0.3, 0.22]) {
    const L = [], R = [];
    for (let y = 0; y < H; y += 2) {
      // longest run of paper in this row, stepping over thin printed lines
      let best = [0, 0], start = -1, last = -99;
      for (let x = 0; x <= W; x++) {
        const on = x < W && v[y * W + x] > paper * cut && sat[y * W + x] < smax;
        if (on) { if (x - last > W * 0.02) start = x; last = x; if (x - start > best[1] - best[0]) best = [start, x]; }
      }
      if (best[1] - best[0] > W * 0.25) { L.push([best[0], y]); R.push([best[1], y]); }
    }
    const l = fitLine(L, W * 0.006), r = fitLine(R, W * 0.006);
    if (l && r) tries.push([l, r]);
  }
  return tries;
}

// How well do the printed lines of the card sit under this quad? (0 = not at all, 1 = fully)
function scorer(s) {
  const { rgb, W, H } = s, g = new Float32Array(W * H);
  for (let i = 0; i < W * H; i++) g[i] = rgb[i * 3]; // green ink is darkest in the red channel
  const at = (x, y) => {
    if (!(x >= 1 && y >= 1 && x < W - 2 && y < H - 2)) return NaN;
    const a = x | 0, b = y | 0, u = x - a, w = y - b, i = b * W + a;
    return (g[i] * (1 - u) + g[i + 1] * u) * (1 - w) + (g[i + W] * (1 - u) + g[i + W + 1] * u) * w;
  };
  const XS = [0.12, 0.27, 0.42, 0.57, 0.72, 0.87], XB = [-0.27, -0.18, -0.09];
  const VS = Array.from({ length: 28 }, (_, i) => i + 0.5);
  return (quad, wide = 0) => {
    const h = homography(UNIT, quad);
    if (!h) return -1;
    const dip = (x, y, dx, dy) => { // is there a thin dark line here?
      const p = apply(h, x, y), q = apply(h, x + dx, y + dy), r = apply(h, x - dx, y - dy);
      let c = at(p[0], p[1]);
      if (wide) for (const t of [-0.5, 0.5]) { const m = apply(h, x + dx * t * wide, y + dy * t * wide); c = Math.min(c, at(m[0], m[1])); }
      const e = (at(q[0], q[1]) + at(r[0], r[1])) / 2, d = (e - c) / (e + 1);
      return isNaN(d) ? 0 : Math.max(-0.1, Math.min(0.3, d)) / 0.3;
    };
    let a = 0, b = 0, c = 0, d = 0;
    for (let r = 0; r <= ROWS; r++) {
      for (const x of XS) a += dip(x, r, 0, 0.22);
      for (const x of XB) if (r % 4 === 0) b += dip(x, r, 0, 0.22); else c += dip(x, r, 0, 0.22);
    }
    for (const x of UPRIGHTS) for (const y of VS) d += dip(x, y, 0.035, 0);
    let out = 0;
    for (const x of XS) out += dip(x, -1, 0, 0.22);
    return (a / 174) * 0.4 + (b / 24) * 0.3 + (d / 140) * 0.3 - (c / 63) * 0.4 - (out / 6) * 0.1;
  };
}

function refine(quad, score, steps) {
  let q = quad.map(p => [...p]), best = score(q);
  for (const st of steps) for (let again = 0; again < 12; again++) {
    let moved = false;
    // slide or stretch whole edges first, then single corners
    for (const set of [[0, 1, 2, 3], [0, 1], [2, 3], [0, 3], [1, 2], [0], [1], [2], [3]]) for (const ax of [0, 1]) for (const dir of [-st, st]) {
      const t = q.map((p, i) => set.includes(i) ? (ax ? [p[0], p[1] + dir] : [p[0] + dir, p[1]]) : p), v = score(t);
      if (v > best + 1e-6) { best = v; q = t; moved = true; }
    }
    if (!moved) break;
  }
  return { quad: q, score: best };
}

export function findCard(img) {
  const f = Math.max(1, Math.round(Math.max(img.width, img.height) / 1100)), s = shrink(img, f), { W, H } = s;
  const score = scorer(s), coarse = q => score(q, 0.8);
  let cands = [];
  const X = (l, y) => l[0] + l[1] * y;
  for (const [l, r] of sides(s)) {
    const slope = -(l[1] + r[1]) / 2; // rows run square to the card's sides
    for (let top = 0; top < H * 0.45; top += 5) {
      const w = X(r, top) - X(l, top), col = w / (1 - CARD_LEFT);
      for (let len = 4.0; len <= 4.8; len += 0.04) for (const tilt of [-0.012, 0, 0.012]) {
        const bot = top + len * col;
        if (bot > H * 1.02) break;
        const edge = y => { const xr = X(r, y), xl = X(l, y), x0 = xl + (xr - xl) * (-CARD_LEFT / (1 - CARD_LEFT)), k = slope + tilt; return [[x0, y + k * (x0 - W / 2)], [xr, y + k * (xr - W / 2)]]; };
        const [a, b] = edge(top), [d, c] = edge(bot), q = [a, b, c, d];
        cands.push([coarse(q), q]);
      }
    }
  }
  cands.sort((a, b) => b[0] - a[0]);
  const picked = [];
  for (const c of cands) {
    if (picked.length >= 6) break;
    if (picked.every(p => p[1].some((k, i) => Math.hypot(k[0] - c[1][i][0], k[1] - c[1][i][1]) > 9))) picked.push(c);
  }
  let best = { score: -1, quad: null };
  for (const [, q] of picked) {
    const m = refine(refine(q, coarse, [6, 3, 1.5]).quad, score, [2, 1, 0.5, 0.25]);
    if (m.score > best.score) best = m;
  }
  // The days all look alike, so make sure the grid has not locked on one or two days off.
  if (best.quad) { const h = homography(UNIT, best.quad); for (const k of [-8, -4, -1, 1, 4, 8]) {
    const q = UNIT.map(([x, y]) => apply(h, x, y + k)), m = refine(q, score, [2, 1, 0.5]);
    if (m.score > best.score) best = m;
  } }
  const found = best.quad && best.score > 0.42;
  const quad = best.quad && best.score > 0.25 ? best.quad.map(p => p.map(v => (v + 0.5) * f - 0.5))
    : [[0.57, 0.17], [0.8, 0.17], [0.8, 0.9], [0.57, 0.9]].map(([x, y]) => [x * img.width, y * img.height]);
  return { quad, score: best.score, found: !!found };
}
