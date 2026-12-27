import { deflateSync } from "node:zlib";
import { mkdirSync, writeFileSync, chmodSync, readFileSync } from "node:fs";

const W = 1024;
const H = 1024;
const SS = 2;
const IW = W * SS;
const IH = H * SS;
const buf = new Uint8ClampedArray(IW * IH * 4);
let seed = 20261213;

function rnd() {
  seed |= 0;
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

function clamp(v, a, b) {
  return v < a ? a : v > b ? b : v;
}

function col(r, g, b, a) {
  return [clamp(r, 0, 255), clamp(g, 0, 255), clamp(b, 0, 255), a === undefined ? 255 : clamp(a, 0, 255)];
}

function mix(a, b, t) {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t, a[3] + (b[3] - a[3]) * t];
}

function blend(x, y, c) {
  x |= 0;
  y |= 0;
  if (x < 0 || y < 0 || x >= IW || y >= IH) return;
  const i = (y * IW + x) * 4;
  const sa = c[3] / 255;
  if (sa >= 1) {
    buf[i] = c[0];
    buf[i + 1] = c[1];
    buf[i + 2] = c[2];
    buf[i + 3] = 255;
    return;
  }
  const ia = 1 - sa;
  buf[i] = Math.round(buf[i] * ia + c[0] * sa);
  buf[i + 1] = Math.round(buf[i + 1] * ia + c[1] * sa);
  buf[i + 2] = Math.round(buf[i + 2] * ia + c[2] * sa);
  buf[i + 3] = 255;
}

function addGlow(x, y, c, amount) {
  x |= 0;
  y |= 0;
  if (x < 0 || y < 0 || x >= IW || y >= IH) return;
  const i = (y * IW + x) * 4;
  buf[i] = Math.min(255, buf[i] + c[0] * amount);
  buf[i + 1] = Math.min(255, buf[i + 1] + c[1] * amount);
  buf[i + 2] = Math.min(255, buf[i + 2] + c[2] * amount);
}

function poly(pts, c) {
  const sp = pts.map(function (p) {
    return [p[0] * SS, p[1] * SS];
  });
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of sp) {
    if (p[0] < minX) minX = p[0];
    if (p[0] > maxX) maxX = p[0];
    if (p[1] < minY) minY = p[1];
    if (p[1] > maxY) maxY = p[1];
  }
  const x0 = Math.max(0, Math.floor(minX));
  const x1 = Math.min(IW - 1, Math.ceil(maxX));
  const y0 = Math.max(0, Math.floor(minY));
  const y1 = Math.min(IH - 1, Math.ceil(maxY));
  for (let y = y0; y <= y1; y++) {
    const yc = y + 0.5;
    const xs = [];
    for (let i = 0; i < sp.length; i++) {
      const a = sp[i];
      const b = sp[(i + 1) % sp.length];
      if ((a[1] > yc) !== (b[1] > yc)) xs.push(a[0] + ((yc - a[1]) * (b[0] - a[0])) / (b[1] - a[1]));
    }
    xs.sort(function (u, v) {
      return u - v;
    });
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const xa = Math.max(x0, Math.ceil(xs[k] - 0.5));
      const xb = Math.min(x1, Math.floor(xs[k + 1] - 0.5));
      for (let x = xa; x <= xb; x++) blend(x, y, c);
    }
  }
}

function ell(cx, cy, rx, ry, c) {
  const x0 = Math.max(0, Math.floor((cx - rx) * SS));
  const x1 = Math.min(IW - 1, Math.ceil((cx + rx) * SS));
  const y0 = Math.max(0, Math.floor((cy - ry) * SS));
  const y1 = Math.min(IH - 1, Math.ceil((cy + ry) * SS));
  for (let y = y0; y <= y1; y++) {
    const fy = y / SS;
    for (let x = x0; x <= x1; x++) {
      const fx = x / SS;
      const dx = (fx - cx) / rx;
      const dy = (fy - cy) / ry;
      if (dx * dx + dy * dy <= 1) blend(x, y, c);
    }
  }
}

function line(x0, y0, x1, y1, w, c) {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const len = Math.hypot(dx, dy);
  const pad = w / 2;
  const xa = Math.max(0, Math.floor(Math.min(x0, x1) - pad));
  const xb = Math.min(IW - 1, Math.ceil(Math.max(x0, x1) + pad));
  const ya = Math.max(0, Math.floor(Math.min(y0, y1) - pad));
  const yb = Math.min(IH - 1, Math.ceil(Math.max(y0, y1) + pad));
  const ll = len * len || 1;
  for (let y = ya; y <= yb; y++) {
    const py = y / SS;
    for (let x = xa; x <= xb; x++) {
      const px = x / SS;
      const t = clamp(((px - x0) * dx + (py - y0) * dy) / ll, 0, 1);
      const qx = x0 + dx * t;
      const qy = y0 + dy * t;
      if (Math.hypot(px - qx, py - qy) <= pad) blend(x, y, c);
    }
  }
}

function glow(cx, cy, r, c, strength, power) {
  const p = power === undefined ? 2 : power;
  const x0 = Math.max(0, Math.floor((cx - r) * SS));
  const x1 = Math.min(IW - 1, Math.ceil((cx + r) * SS));
  const y0 = Math.max(0, Math.floor((cy - r) * SS));
  const y1 = Math.min(IH - 1, Math.ceil((cy + r) * SS));
  for (let y = y0; y <= y1; y++) {
    const fy = y / SS;
    for (let x = x0; x <= x1; x++) {
      const fx = x / SS;
      const d = Math.hypot(fx - cx, fy - cy);
      if (d < r) addGlow(x, y, c, strength * Math.pow(1 - d / r, p));
    }
  }
}

function radial(cx, cy, r, inner, outer) {
  const x0 = Math.max(0, Math.floor((cx - r) * SS));
  const x1 = Math.min(IW - 1, Math.ceil((cx + r) * SS));
  const y0 = Math.max(0, Math.floor((cy - r) * SS));
  const y1 = Math.min(IH - 1, Math.ceil((cy + r) * SS));
  for (let y = y0; y <= y1; y++) {
    const fy = y / SS;
    for (let x = x0; x <= x1; x++) {
      const fx = x / SS;
      const d = clamp(Math.hypot(fx - cx, fy - cy) / r, 0, 1);
      const c = mix(inner, outer, d * d * (3 - 2 * d));
      blend(x, y, col(c[0], c[1], c[2], 255));
    }
  }
}

const SKY = [
  [0.0, col(6, 20, 34)],
  [0.34, col(10, 42, 60)],
  [0.6, col(15, 70, 86)],
  [0.7, col(24, 104, 112)],
  [1.0, col(16, 78, 90)]
];

function sample(stops, t) {
  if (t <= stops[0][0]) return stops[0][1];
  for (let i = 1; i < stops.length; i++) {
    if (t <= stops[i][0]) {
      const a = stops[i - 1][1];
      const b = stops[i][1];
      const k = (t - stops[i - 1][0]) / (stops[i][0] - stops[i - 1][0]);
      return mix(a, b, k);
    }
  }
  return stops[stops.length - 1][1];
}

function crescent(cx, cy, r, ox, oy, c) {
  const ra = r;
  const rb = r * 0.92;
  const dx = ox;
  const dy = oy;
  const d = Math.hypot(dx, dy);
  const base = Math.atan2(dy, dx);
  const aa = Math.acos(clamp((ra * ra + d * d - rb * rb) / (2 * ra * d), -1, 1));
  const a1 = base + aa;
  const a2 = base - aa;
  const p1 = [cx + ra * Math.cos(a1), cy + ra * Math.sin(a1)];
  const p2 = [cx + ra * Math.cos(a2), cy + ra * Math.sin(a2)];
  const b1 = Math.atan2(p1[1] - (cy + dy), p1[0] - (cx + dx));
  const b2 = Math.atan2(p2[1] - (cy + dy), p2[0] - (cx + dx));
  const pts = [];
  const n = 70;
  let da = a2 - a1;
  while (da > Math.PI) da -= Math.PI * 2;
  while (da < -Math.PI) da += Math.PI * 2;
  const longA = -Math.sign(da || 1) * (Math.PI * 2 - Math.abs(da));
  for (let i = 0; i <= n; i++) {
    const a = a1 + longA * i / n;
    pts.push([cx + ra * Math.cos(a), cy + ra * Math.sin(a)]);
  }
  let db = b1 - b2;
  while (db > Math.PI) db -= Math.PI * 2;
  while (db < -Math.PI) db += Math.PI * 2;
  for (let i = 1; i <= n; i++) {
    const a = b2 + db * i / n;
    pts.push([cx + dx + rb * Math.cos(a), cy + dy + rb * Math.sin(a)]);
  }
  poly(pts, c);
}

function drawSky() {
  for (let y = 0; y < IH; y++) {
    const c = sample(SKY, (y / SS) / H);
    for (let x = 0; x < IW; x++) {
      const i = (y * IW + x) * 4;
      buf[i] = c[0];
      buf[i + 1] = c[1];
      buf[i + 2] = c[2];
      buf[i + 3] = 255;
    }
  }
}

function drawStars() {
  for (let i = 0; i < 210; i++) {
    const x = rnd() * W;
    const y = rnd() * 690;
    const r = 0.6 + rnd() * 1.9;
    const a = 100 + rnd() * 155;
    const c = rnd() < 0.18 ? col(255, 236, 190, a) : col(220, 236, 255, a);
    ell(x, y, r, r, c);
    if (rnd() < 0.07) {
      const s = 3 + rnd() * 4;
      line(x - s, y, x + s, y, 1, col(255, 250, 230, 120));
      line(x, y - s, x, y + s, 1, col(255, 250, 230, 120));
    }
  }
  for (let i = 0; i < 12; i++) glow(rnd() * W, rnd() * 620, 26 + rnd() * 30, col(190, 220, 255), 0.1, 2.4);
}

function drawMoon() {
  glow(205, 150, 215, col(255, 236, 190), 0.26, 2.2);
  crescent(205, 150, 74, 46, 24, col(255, 243, 211));
  glow(205, 150, 115, col(255, 240, 205), 0.16, 3);
}

const SEA = [
  [0.0, col(24, 104, 112)],
  [0.35, col(12, 70, 86)],
  [0.75, col(8, 46, 62)],
  [1.0, col(5, 24, 36)]
];

function drawSea() {
  const horizon = 700;
  for (let y = horizon * SS; y < IH; y++) {
    const c = sample(SEA, (y / SS - horizon) / (H - horizon));
    for (let x = 0; x < IW; x++) {
      const i = (y * IW + x) * 4;
      buf[i] = c[0];
      buf[i + 1] = c[1];
      buf[i + 2] = c[2];
      buf[i + 3] = 255;
    }
  }
  for (let i = 0; i < 140; i++) {
    const y = horizon + 8 + rnd() * (H - horizon - 30);
    const x = -40 + rnd() * (W + 80);
    const len = 18 + rnd() * 110;
    const a = 18 + rnd() * 46;
    const c = rnd() < 0.22 ? col(255, 206, 140, a) : col(150, 210, 210, a);
    line(x, y, x + len, y + (rnd() - 0.5) * 3, 1.4, c);
  }
  for (let i = 0; i < 46; i++) {
    const y = 720 + rnd() * 240;
    const x = 205 + (rnd() - 0.5) * 90;
    line(x - 26 - rnd() * 26, y, x + 26 + rnd() * 26, y, 2, col(210, 235, 235, 22 + rnd() * 38));
  }
  for (let i = 0; i < 40; i++) {
    const y = 730 + rnd() * 280;
    const x = 812 + (rnd() - 0.5) * 120;
    line(x - 20 - rnd() * 30, y, x + 20 + rnd() * 30, y, 2.2, col(255, 205, 130, 18 + rnd() * 40));
  }
}

function cone(lx, ly, ang, half, length, hwEnd, c, strength, power) {
  const dx = Math.cos(ang);
  const dy = Math.sin(ang);
  const p = power === undefined ? 1.7 : power;
  const x0 = Math.max(0, Math.floor((lx - length - hwEnd) * SS));
  const x1 = Math.min(IW - 1, Math.ceil((lx + length + hwEnd) * SS));
  const y0 = Math.max(0, Math.floor((ly - length - hwEnd) * SS));
  const y1 = Math.min(IH - 1, Math.ceil((ly + length + hwEnd) * SS));
  for (let y = y0; y <= y1; y++) {
    const py = y / SS;
    for (let x = x0; x <= x1; x++) {
      const px = x / SS;
      const vx = px - lx;
      const vy = py - ly;
      const t = vx * dx + vy * dy;
      if (t < 0 || t > length) continue;
      const lat = Math.abs(vx * -dy + vy * dx);
      const hw = (t / length) * hwEnd;
      if (lat > hw) continue;
      const edge = 1 - lat / hw;
      addGlow(x, y, c, strength * Math.pow(edge, p) * (0.55 + 0.45 * (1 - t / length)));
    }
  }
}

function drawCone() {
  cone(812, 332, 2.5, 0.58, 1350, 850, col(255, 190, 110), 0.24, 1.4);
  cone(812, 332, 2.5, 0.3, 1150, 470, col(255, 224, 160), 0.36, 1.8);
  cone(812, 332, 2.5, 0.18, 850, 250, col(255, 240, 200), 0.26, 2.1);
}

const LCX = 812;
const LTOP = 430;
const LBASE = 1024;
const LHW_TOP = 150;
const LHW_BASE = 235;

function towerHw(y) {
  return LHW_TOP + (LHW_BASE - LHW_TOP) * clamp((y - LTOP) / (LBASE - LTOP), 0, 1);
}

function towerBand(y0, y1, c) {
  const h0 = towerHw(y0);
  const h1 = towerHw(y1);
  const hm = (h0 + h1) / 2;
  poly([[LCX - h0, y0], [LCX + h0, y0], [LCX + h1, y1], [LCX - h1, y1]], c);
  poly([[LCX - hm * 0.62, y0], [LCX + hm * 0.62, y0], [LCX + hm, y1], [LCX - hm, y1]], col(12, 24, 40, 22));
  poly([[LCX - hm, y0], [LCX - hm * 0.55, y0], [LCX - hm * 0.55, y1], [LCX - hm, y1]], col(255, 214, 170, 14));
}

function window(x, y, w, h) {
  poly([[x - w / 2, y + h / 2], [x + w / 2, y + h / 2], [x + w / 2, y - h / 2], [x, y - h / 2 - w / 2], [x - w / 2, y - h / 2]], col(36, 28, 44));
  poly([[x - w / 2 + 4, y + h / 2 - 4], [x + w / 2 - 4, y + h / 2 - 4], [x + w / 2 - 4, y - h / 2 + 4], [x, y - h / 2 - w / 2 + 4], [x - w / 2 + 4, y - h / 2 + 4]], col(255, 206, 130, 190));
  line(x - w / 2 - 3, y, x + w / 2 + 3, y, 3, col(120, 44, 46));
}

function door() {
  const x = LCX;
  const y = 1024;
  const w = 92;
  const h = 132;
  poly([[x - w / 2, y], [x + w / 2, y], [x + w / 2, y - h + w / 2], [x, y - h], [x - w / 2, y - h + w / 2]], col(88, 54, 38));
  poly([[x - w / 2 + 8, y - 6], [x + w / 2 - 8, y - 6], [x + w / 2 - 8, y - h + w / 2 - 4], [x, y - h + 6], [x - w / 2 + 8, y - h + w / 2 - 4]], col(255, 190, 110, 220));
  line(x - 18, y - h + 34, x + 18, y - h + 34, 3, col(120, 80, 50));
  line(x - 14, y - 44, x + 14, y - 44, 3, col(120, 80, 50));
}

function cap(cx, baseY, rx, ry, c) {
  const pts = [];
  for (let i = 0; i <= 40; i++) {
    const a = Math.PI + (Math.PI * i) / 40;
    pts.push([cx + rx * Math.cos(a), baseY + ry * Math.sin(a)]);
  }
  poly(pts, c);
}

function drawLighthouse() {
  const bandH = (LBASE - LTOP) / 8;
  const colors = [col(210, 64, 58), col(244, 238, 226), col(206, 60, 54), col(244, 238, 226), col(210, 64, 58), col(244, 238, 226), col(206, 60, 54), col(244, 238, 226)];
  for (let i = 0; i < 8; i++) towerBand(LTOP + i * bandH, LTOP + (i + 1) * bandH, colors[i]);
  ell(LCX, 424, 205, 20, col(136, 42, 46));
  ell(LCX, 418, 196, 14, col(178, 62, 58));
  poly([[742, 300], [882, 300], [882, 406], [742, 406]], col(255, 236, 190, 150));
  radial(812, 352, 62, col(255, 255, 242), col(255, 188, 88));
  glow(812, 352, 230, col(255, 214, 140), 0.5, 2);
  line(752, 300, 752, 406, 9, col(122, 42, 46));
  line(812, 300, 812, 406, 9, col(122, 42, 46));
  line(872, 300, 872, 406, 9, col(122, 42, 46));
  line(738, 306, 886, 306, 11, col(122, 42, 46));
  line(738, 398, 886, 398, 11, col(122, 42, 46));
  cap(812, 302, 94, 64, col(206, 60, 54));
  line(812, 240, 812, 208, 6, col(120, 42, 46));
  ell(812, 204, 11, 11, col(240, 190, 92));
  for (let x = 690; x <= 934; x += 22) line(x, 390, x, 410, 4, col(96, 34, 40));
  line(686, 402, 938, 402, 6, col(96, 34, 40));
  window(756, 646, 34, 52);
  window(868, 646, 34, 52);
  window(812, 812, 40, 60);
  door();
  glow(812, 360, 280, col(255, 200, 130), 0.16, 2.6);
}

function boat(cx, cy, s) {
  const hull = col(96, 62, 44);
  const hull2 = col(142, 94, 64);
  const mast = col(64, 46, 40);
  const sail1 = col(246, 232, 206);
  const sail2 = col(228, 210, 186);
  poly([[cx - 72 * s, cy], [cx + 72 * s, cy], [cx + 56 * s, cy + 24 * s], [cx, cy + 36 * s], [cx - 56 * s, cy + 24 * s]], hull);
  poly([[cx - 72 * s, cy - 4 * s], [cx + 72 * s, cy - 4 * s], [cx + 72 * s, cy + 2 * s], [cx - 72 * s, cy + 2 * s]], hull2);
  line(cx, cy - 4 * s, cx, cy - 168 * s, 6 * s + 2, mast);
  poly([[cx, cy - 168 * s], [cx, cy - 46 * s], [cx + 58 * s, cy - 34 * s], [cx + 92 * s, cy - 66 * s], [cx + 66 * s, cy - 18 * s], [cx, cy + 8 * s]], sail1);
  poly([[cx, cy - 168 * s], [cx, cy - 46 * s], [cx - 58 * s, cy - 34 * s], [cx - 92 * s, cy - 66 * s], [cx - 66 * s, cy - 18 * s], [cx, cy + 8 * s]], sail2);
  line(cx, cy - 160 * s, cx + 84 * s, cy - 62 * s, 3 * s, col(200, 182, 158, 180));
  line(cx, cy - 160 * s, cx - 84 * s, cy - 62 * s, 3 * s, col(200, 182, 158, 180));
  line(cx - 70 * s, cy + 2 * s, cx + 70 * s, cy + 2 * s, 3 * s, col(70, 46, 36, 200));
}

function drawForeground() {
  poly([[0, 1024], [0, 942], [90, 928], [220, 948], [360, 932], [520, 952], [680, 930], [840, 952], [1024, 934], [1024, 1024]], col(7, 30, 42));
  poly([[0, 1024], [0, 966], [120, 952], [260, 972], [420, 954], [600, 976], [760, 952], [900, 974], [1024, 958], [1024, 1024]], col(12, 46, 60));
  line(0, 944, 1024, 938, 3, col(80, 140, 150, 120));
  for (let i = 0; i < 22; i++) {
    const x = rnd() * W;
    const y = 950 + rnd() * 60;
    line(x, y, x + 30 + rnd() * 60, y + (rnd() - 0.5) * 4, 2, col(120, 190, 190, 40));
  }
  ell(452, 1010, 170, 30, col(3, 16, 26, 180));
  ell(150, 960, 46, 18, col(190, 220, 226, 220));
  ell(150, 952, 34, 12, col(220, 240, 240, 220));
  ell(860, 968, 58, 22, col(180, 210, 220, 220));
  ell(860, 960, 40, 14, col(215, 235, 236, 220));
  ell(700, 1000, 70, 26, col(20, 44, 58, 200));
}

function eye(x, y) {
  ell(x, y, 27, 27, col(250, 246, 236));
  ell(x + 2, y + 4, 16, 16, col(24, 32, 50));
  ell(x - 7, y - 8, 6, 6, col(255, 255, 255));
  ell(x + 7, y + 7, 3, 3, col(255, 255, 255, 220));
  line(x - 24, y - 2, x - 2, y - 11, 13, col(27, 39, 58));
  line(x - 2, y - 11, x + 24, y - 5, 13, col(27, 39, 58));
  line(x - 27, y + 4, x + 27, y + 6, 2, col(255, 255, 255, 90));
}

function drawPenguin() {
  const dark = col(27, 39, 58);
  const white = col(247, 242, 231);
  const white2 = col(252, 247, 237);
  ell(452, 700, 222, 272, dark);
  ell(452, 455, 152, 152, dark);
  ell(452, 790, 210, 210, col(12, 24, 42, 70));
  ell(410, 560, 160, 220, col(140, 170, 200, 18));
  ell(452, 746, 158, 220, white);
  ell(452, 498, 110, 96, white2);
  ell(452, 905, 190, 120, col(20, 34, 54, 60));
  ell(400, 620, 150, 110, col(255, 226, 180, 22));
  eye(412, 486);
  eye(492, 486);
  line(378, 452, 434, 442, 6, dark);
  line(526, 452, 470, 442, 6, dark);
  poly([[424, 528], [480, 528], [452, 566]], col(240, 150, 62));
  poly([[432, 566], [472, 566], [452, 594]], col(224, 132, 54));
  line(438, 546, 466, 546, 3, col(190, 110, 44));
  ell(370, 552, 30, 22, col(238, 120, 120, 80));
  ell(534, 552, 30, 22, col(238, 120, 120, 80));
  line(350, 530, 238, 505, 2.4, col(242, 236, 220, 150));
  line(344, 548, 228, 548, 2.4, col(242, 236, 220, 150));
  line(350, 566, 242, 592, 2.4, col(242, 236, 220, 150));
  line(554, 530, 666, 505, 2.4, col(242, 236, 220, 150));
  line(560, 548, 676, 548, 2.4, col(242, 236, 220, 150));
  line(554, 566, 662, 592, 2.4, col(242, 236, 220, 150));
  ell(462, 332, 190, 120, col(214, 70, 62));
  ell(462, 332, 190, 120, col(120, 34, 44, 55));
  ell(390, 292, 104, 66, col(244, 116, 104, 70));
  ell(452, 414, 196, 40, col(246, 240, 228));
  ell(574, 228, 34, 34, col(248, 244, 234));
  ell(574, 228, 24, 24, col(255, 252, 244, 220));
  poly([[298, 636], [606, 636], [618, 694], [286, 694]], col(214, 74, 66));
  poly([[340, 690], [360, 820], [392, 832], [420, 712]], col(196, 62, 58));
  poly([[600, 690], [650, 830], [682, 842], [710, 712]], col(226, 92, 82));
  ell(452, 692, 20, 16, col(180, 56, 52));
  line(300, 690, 318, 700, 4, col(160, 48, 50));
  line(588, 686, 604, 700, 4, col(160, 48, 50));
  poly([[578, 660], [628, 596], [706, 506], [742, 532], [664, 632], [612, 714]], dark);
  line(622, 658, 700, 552, 4, col(46, 64, 90));
  line(650, 682, 724, 574, 4, col(46, 64, 90));
  line(356, 650, 238, 690, 42, dark);
  line(356, 650, 238, 690, 8, col(46, 64, 90));
  line(330, 672, 286, 690, 3, col(18, 28, 46));
  line(342, 664, 300, 684, 3, col(18, 28, 46));
  ell(392, 1002, 64, 36, col(240, 150, 70));
  ell(524, 1002, 64, 36, col(240, 150, 70));
  ell(372, 990, 20, 14, col(250, 172, 96));
  ell(412, 990, 20, 14, col(250, 172, 96));
  ell(504, 990, 20, 14, col(250, 172, 96));
  ell(544, 990, 20, 14, col(250, 172, 96));
  line(360, 1014, 424, 1014, 3, col(196, 112, 52));
  line(504, 1014, 568, 1014, 3, col(196, 112, 52));
}

function drawLantern() {
  const metal = col(92, 60, 48);
  line(236, 690, 236, 646, 8, metal);
  line(288, 690, 288, 646, 8, metal);
  line(236, 646, 288, 646, 8, metal);
  ell(262, 686, 64, 18, metal);
  ell(262, 868, 64, 18, metal);
  ell(262, 776, 64, 92, metal);
  ell(262, 776, 54, 76, col(255, 238, 198));
  radial(262, 770, 56, col(255, 255, 245), col(255, 196, 110));
  line(206, 742, 318, 742, 9, metal);
  line(206, 812, 318, 812, 9, metal);
  ell(244, 750, 14, 22, col(255, 255, 250, 170));
}

function drawLanternGlow() {
  glow(262, 776, 240, col(255, 210, 140), 0.24, 2.1);
  glow(262, 776, 140, col(255, 240, 200), 0.3, 2.6);
}

const CRC_TABLE = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  CRC_TABLE[n] = c >>> 0;
}

function crc32(data) {
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i++) c = CRC_TABLE[(c ^ data[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const t = Buffer.from(type, "ascii");
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([t, data])));
  return Buffer.concat([len, t, data, crc]);
}

function encodePNG() {
  const out = new Uint8Array(W * H * 3);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = ((y * SS) * IW + x * SS) * 4;
      const r = (buf[i] + buf[i + 4] + buf[i + IW * 4] + buf[i + IW * 4 + 4]) / 4;
      const g = (buf[i + 1] + buf[i + 5] + buf[i + IW * 4 + 1] + buf[i + IW * 4 + 5]) / 4;
      const b = (buf[i + 2] + buf[i + 6] + buf[i + IW * 4 + 2] + buf[i + IW * 4 + 6]) / 4;
      const o = (y * W + x) * 3;
      out[o] = Math.round(r);
      out[o + 1] = Math.round(g);
      out[o + 2] = Math.round(b);
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(W, 0);
  ihdr.writeUInt32BE(H, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  const raw = Buffer.alloc(H * (1 + W * 3));
  for (let y = 0; y < H; y++) {
    const off = y * (1 + W * 3);
    raw[off] = 0;
    for (let x = 0; x < W; x++) {
      const o = (y * W + x) * 3;
      raw[off + 1 + x * 3] = out[o];
      raw[off + 2 + x * 3] = out[o + 1];
      raw[off + 3 + x * 3] = out[o + 2];
    }
  }
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw, { level: 9 })),
    chunk("IEND", Buffer.alloc(0))
  ]);
}

drawSky();
drawStars();
drawMoon();
drawSea();
drawCone();
drawLighthouse();
boat(120, 760, 0.82);
boat(75, 838, 0.68);
drawForeground();
drawPenguin();
drawLantern();
drawLanternGlow();

const png = encodePNG();
mkdirSync("/output", { recursive: true });
writeFileSync("/output/entry.png", png);
chmodSync("/output/entry.png", 0o644);
const back = readFileSync("/output/entry.png");
if (back.readUInt32BE(0) !== 0x89504e47) throw new Error("bad png signature");
if (back.readUInt32BE(16) !== W || back.readUInt32BE(20) !== H) throw new Error("bad png size");
if (back.length > 1024 * 1024) throw new Error("png too large");
console.log(`entry.png ${W}x${H} ${back.length} bytes`);