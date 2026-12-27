// Sculpts the people and goats of Poza Street and bakes them to lib/street/models/people.bin.
//   node scripts/street-people.mjs
// Shapes are signed distance fields, blended like clay, then turned into meshes. Each part
// (skin, blouse, wrapper, hair...) is its own surface, so the seams between them stay crisp.
import { writeFileSync } from "node:fs";

/* Distance fields */

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const mix = (a, b, t) => a + (b - a) * t;
const step = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
/** Smooth union. */
const blend = (k, ...ds) => ds.reduce((a, b) => { const h = clamp(0.5 + (0.5 * (b - a)) / k, 0, 1); return mix(b, a, h) - k * h * (1 - h); });
const carve = (k, a, b) => -blend(k, -a, b);
/** Smooth intersection: cuts cloth with a soft, hemmed edge. */
const cut = (k, a, b) => -blend(k, -a, -b);
const HEM = 0.03;
/** Opening for the neck. */
const neckline = (d, p, r = 0.128, y = 1.58) => carve(0.02, d, Math.max(Math.hypot(p[0], p[2] + 0.02) - r, y - p[1]));
const ball = (p, x, y, z, rx, ry = rx, rz = rx) => {
  const [a, b, c] = [(p[0] - x) / rx, (p[1] - y) / ry, (p[2] - z) / rz];
  const k0 = Math.hypot(a, b, c);
  const k1 = Math.hypot(a / rx, b / ry, c / rz);
  return k1 < 1e-9 ? -Math.min(rx, ry, rz) : (k0 * (k0 - 1)) / k1;
};
/** Tapered limb between two points. */
const limb = (p, a, b, ra, rb) => {
  const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const q = [p[0] - a[0], p[1] - a[1], p[2] - a[2]];
  const t = clamp((q[0] * d[0] + q[1] * d[1] + q[2] * d[2]) / (d[0] ** 2 + d[1] ** 2 + d[2] ** 2), 0, 1);
  return Math.hypot(q[0] - d[0] * t, q[1] - d[1] * t, q[2] - d[2] * t) - mix(ra, rb, t);
};
/** Ring lying flat, tilted about x and z. */
const ring = (p, x, y, z, R, r, tx = 0, tz = 0, flat = 1) => {
  let [a, b, c] = [p[0] - x, p[1] - y, p[2] - z];
  [b, c] = [b * Math.cos(tx) - c * Math.sin(tx), b * Math.sin(tx) + c * Math.cos(tx)];
  [a, b] = [a * Math.cos(tz) - b * Math.sin(tz), a * Math.sin(tz) + b * Math.cos(tz)];
  return Math.hypot(Math.hypot(a, c) - R, b / flat) - r;
};
/** Cloth tube: an oval that changes with height, given as [y, rx, rz, dz] rows from top to bottom. */
const tube = (p, rows) => {
  const y = p[1];
  let i = 0;
  while (i < rows.length - 2 && y < rows[i + 1][0]) i++;
  const [a, b] = [rows[i], rows[i + 1]];
  const t = step(a[0], b[0], clamp(y, b[0], a[0]));
  const rx = mix(a[1], b[1], t), rz = mix(a[2], b[2], t), dz = mix(a[3] ?? 0, b[3] ?? 0, t);
  const k = Math.hypot(p[0] / rx, (p[2] - dz) / rz);
  const side = (k - 1) * Math.min(rx, rz);
  const cap = Math.max(y - rows[0][0], rows[rows.length - 1][0] - y);
  return cut(HEM, side, cap);
};
const folds = (p, count, depth, from, to) => Math.sin(Math.atan2(p[0], p[2]) * count + p[1] * 1.5) * depth * step(from, to, p[1]);
const mirror = (p) => [Math.abs(p[0]), p[1], p[2]];

/* Surface nets, snapped back onto the field */

function gradient(f, p, e = 0.002) {
  const g = [0, 1, 2].map((i) => {
    const a = [...p], b = [...p];
    a[i] += e; b[i] -= e;
    return f(a) - f(b);
  });
  const l = Math.hypot(...g) || 1;
  return g.map((v) => v / l);
}

function sculpt(f, [lo, hi], cell) {
  const n = [0, 1, 2].map((i) => Math.ceil((hi[i] - lo[i]) / cell) + 3);
  const at = (i, j, k) => i + n[0] * (j + n[1] * k);
  const pos = (i, j, k) => [lo[0] + (i - 1) * cell, lo[1] + (j - 1) * cell, lo[2] + (k - 1) * cell];
  const field = new Float32Array(n[0] * n[1] * n[2]);
  for (let k = 0; k < n[2]; k++) for (let j = 0; j < n[1]; j++) for (let i = 0; i < n[0]; i++) field[at(i, j, k)] = f(pos(i, j, k));
  const ids = new Int32Array(field.length).fill(-1);
  const vertices = [], normals = [], index = [];
  for (let k = 0; k < n[2] - 1; k++) for (let j = 0; j < n[1] - 1; j++) for (let i = 0; i < n[0] - 1; i++) {
    const sum = [0, 0, 0];
    let hits = 0;
    for (let axis = 0; axis < 3; axis++) for (let u = 0; u < 2; u++) for (let v = 0; v < 2; v++) {
      const a = [i, j, k];
      a[(axis + 1) % 3] += u; a[(axis + 2) % 3] += v;
      const b = [...a];
      b[axis] += 1;
      const da = field[at(...a)], db = field[at(...b)];
      if (da < 0 === db < 0) continue;
      const p = pos(...a);
      p[axis] += (da / (da - db)) * cell;
      for (let c = 0; c < 3; c++) sum[c] += p[c];
      hits++;
    }
    if (!hits) continue;
    let p = sum.map((s) => s / hits);
    const start = [...p];
    for (let pass = 0; pass < 4; pass++) {
      const d = f(p), g = gradient(f, p);
      p = p.map((v, c) => clamp(v - d * g[c] * 0.8, start[c] - cell * 0.6, start[c] + cell * 0.6));
    }
    ids[at(i, j, k)] = vertices.length;
    vertices.push(p);
    normals.push(gradient(f, p, cell * 0.35));
  }
  for (let k = 1; k < n[2] - 1; k++) for (let j = 1; j < n[1] - 1; j++) for (let i = 1; i < n[0] - 1; i++) for (let axis = 0; axis < 3; axis++) {
    const b = [i, j, k];
    b[axis] += 1;
    const inside = field[at(i, j, k)] < 0;
    if (inside === field[at(...b)] < 0) continue;
    const q = [[0, 0], [1, 0], [1, 1], [0, 1]].map(([u, v]) => {
      const c = [i, j, k];
      c[(axis + 1) % 3] -= u; c[(axis + 2) % 3] -= v;
      return ids[at(...c)];
    });
    if (q.includes(-1)) continue;
    index.push(...(inside ? [q[0], q[1], q[2], q[0], q[2], q[3]] : [q[0], q[2], q[1], q[0], q[3], q[2]]));
  }
  return { vertices, normals, index };
}

/* Figures: about 2.3 m tall with a large head, to match Poza. +z is forward. */

const REGION = { skin: 0, top: 1, bottom: 2, hair: 3, shoe: 4, white: 5, dark: 6, lips: 7, gold: 8, wrap: 9,
  denim: 10, jeans: 11, frame: 12, olive: 13, wool: 14, yellow: 15, ginger: 16, inked: 17, jersey: 18, tee: 19, greyDenim: 20, silver: 21, braids: 22, sneaker: 23, trim: 24, sole: 25 };
const BONE = { torso: 0, head: 1, armR: 2, foreR: 3, armL: 4, foreL: 5, thighR: 6, shinR: 7, thighL: 8, shinL: 9 };
const SHOULDER = [0.3, 1.5, 0], ELBOW = [0.42, 1.17, -0.01], WRIST = [0.47, 0.86, 0.05];
const HIP = [0.13, 1.0, 0], KNEE = [0.145, 0.55, 0.015], ANKLE = [0.15, 0.14, -0.01];

// Which two bones hold a point, and how much the second one does
const on = (bone) => () => [bone, bone, 0];
const armed = (p) => {
  const [arm, fore] = p[0] > 0 ? [BONE.armR, BONE.foreR] : [BONE.armL, BONE.foreL];
  const x = Math.abs(p[0]), y = p[1];
  const middle = y > ELBOW[1] ? mix(ELBOW[0], SHOULDER[0], (y - ELBOW[1]) / (SHOULDER[1] - ELBOW[1])) : mix(ELBOW[0], WRIST[0], (ELBOW[1] - y) / (ELBOW[1] - WRIST[1]));
  // Below the armpit only the sleeve follows the arm. The side of the shirt stays on the body, or a punch stretches it like a sail
  const sleeve = step(middle - 0.15, middle - 0.085, x);
  const share = mix(sleeve, step(0.2, 0.33, x), step(1.3, 1.44, y));
  if (y > ELBOW[1] + 0.1 || share < 0.5) return [BONE.torso, arm, share];
  return [arm, fore, step(ELBOW[1] + 0.07, ELBOW[1] - 0.07, y)];
};
const legged = (p) => {
  const [thigh, shin] = p[0] > 0 ? [BONE.thighR, BONE.shinR] : [BONE.thighL, BONE.shinL];
  // Trousers hang as one piece at the crotch, not as threads between two legs
  if (p[1] > 0.78 || (p[1] > 0.62 && Math.abs(p[0]) < 0.05)) return [BONE.torso, thigh, step(1.08, 0.84, p[1]) * step(0, 0.07, Math.abs(p[0]))];
  return [thigh, shin, step(KNEE[1] + 0.09, KNEE[1] - 0.09, p[1])];
};
/** Skirts: pushed out by whichever leg is behind them. */
const skirted = (amount) => (p) => [BONE.torso, p[0] > 0 ? BONE.thighR : BONE.thighL, step(1.0, 0.3, p[1]) * amount * step(0, 0.16, Math.abs(p[0]))];

const HEAD_BOX = [[-0.42, 1.5, -0.42], [0.42, 2.5, 0.46]];
const BODY_BOX = [[-0.66, 0.7, -0.4], [0.66, 1.75, 0.42]];
const LEG_BOX = [[-0.42, 0, -0.34], [0.42, 1.25, 0.4]];

const head = (w = 1, jaw = 1) => (p0) => {
  const p = mirror(p0);
  const skull = blend(0.09, ball(p, 0, 2.06, -0.02, 0.265 * w, 0.27, 0.275), ball(p, 0, 1.9, 0.045, 0.2 * w * jaw, 0.19, 0.205), ball(p, 0.13, 1.93, 0.13, 0.085, 0.08, 0.08));
  let d = carve(0.05, skull, ball(p, 0.105, 2.035, 0.3, 0.07, 0.05, 0.06)); // eye sockets
  d = blend(0.03, d, limb(p, [0, 2.05, 0.235], [0, 1.955, 0.292], 0.022, 0.034), ball(p, 0.036, 1.945, 0.272, 0.026, 0.022, 0.026)); // nose
  d = blend(0.025, d, limb(p, [0.045, 2.095, 0.243], [0.165, 2.088, 0.195], 0.017, 0.012)); // brow bone
  d = blend(0.02, d, ball(p, 0.27 * w, 2.0, -0.02, 0.03, 0.068, 0.046)); // ears
  d = blend(0.04, d, ball(p, 0, 1.79, 0.18, 0.06, 0.045, 0.05)); // chin
  return blend(0.05, d, limb(p, [0, 1.82, -0.03], [0, 1.52, -0.035], 0.1 * w, 0.12 * w));
};
const lips = (p0) => {
  const p = mirror(p0);
  return blend(0.008, limb(p, [0, 1.873, 0.257], [0.062, 1.872, 0.228], 0.017, 0.006), limb(p, [0, 1.85, 0.252], [0.055, 1.862, 0.228], 0.019, 0.006));
};
const arms = (p0) => {
  const p = mirror(p0);
  return blend(0.03, limb(p, SHOULDER, ELBOW, 0.088, 0.066), limb(p, ELBOW, WRIST, 0.068, 0.045));
};
const hands = (p0) => {
  const p = mirror(p0);
  const [x, y, z] = WRIST;
  const palm = blend(0.02, limb(p, [x, y + 0.05, z - 0.01], [x + 0.004, y - 0.03, z], 0.043, 0.04), ball(p, x + 0.006, y - 0.06, z + 0.004, 0.03, 0.06, 0.052));
  // Fingers hang half curled
  const fingers = [0, 1, 2, 3].map((i) => {
    const fz = z + 0.045 - i * 0.028, drop = [0.082, 0.095, 0.09, 0.072][i];
    return blend(0.008, limb(p, [x + 0.012, y - 0.1, fz], [x + 0.006, y - 0.1 - drop * 0.6, fz + 0.004], 0.0165, 0.0155), limb(p, [x + 0.006, y - 0.1 - drop * 0.6, fz + 0.004], [x - 0.016, y - 0.1 - drop, fz + 0.008], 0.0155, 0.013));
  });
  const thumb = limb(p, [x - 0.005, y - 0.035, z + 0.05], [x - 0.02, y - 0.115, z + 0.082], 0.02, 0.0155);
  return blend(0.012, palm, thumb, ...fingers);
};
/** Only what shows below an agbada. */
const forearms = (p0) => limb(mirror(p0), ELBOW, WRIST, 0.06, 0.045);
const calves = (p0) => {
  const p = mirror(p0);
  return blend(0.04, limb(p, [KNEE[0], 0.72, 0.01], KNEE, 0.1, 0.078), limb(p, KNEE, ANKLE, 0.076, 0.052), ball(p, KNEE[0], 0.43, -0.03, 0.075, 0.12, 0.07));
};
const feet = (p0) => {
  const p = mirror(p0);
  return Math.max(blend(0.04, limb(p, ANKLE, [0.155, 0.07, 0], 0.052, 0.06), ball(p, 0.16, 0.055, 0.09, 0.066, 0.05, 0.13)), 0.035 - p[1]);
};
const sandals = (p0) => {
  const p = mirror(p0);
  const sole = Math.max(ball(p, 0.16, 0.03, 0.055, 0.092, 0.2, 0.205), Math.abs(p[1] - 0.026) - 0.021);
  return Math.min(sole, Math.max(ball(p, 0.16, 0.06, 0.1, 0.078, 0.062, 0.14), Math.abs(p[2] - 0.1) - 0.034, 0.03 - p[1]));
};
const shoes = (p0) => {
  const p = mirror(p0);
  const upper = blend(0.05, ball(p, 0.158, 0.085, 0.1, 0.088, 0.068, 0.15), ball(p, 0.152, 0.11, -0.03, 0.078, 0.09, 0.095));
  const sole = Math.max(ball(p, 0.157, 0.03, 0.05, 0.1, 0.3, 0.225), Math.abs(p[1] - 0.035) - 0.03);
  return blend(0.012, Math.max(upper, 0.03 - p[1]), sole);
};
const trousers = (width) => (p0) => {
  const p = mirror(p0);
  const seat = blend(0.08, ball(p, 0, 1.02, -0.015, 0.235, 0.16, 0.175), ball(p, 0.1, 0.95, -0.05, 0.13, 0.13, 0.13));
  const leg = blend(0.05, limb(p, HIP, KNEE, 0.135, 0.1 * width), limb(p, KNEE, [ANKLE[0], 0.12, -0.005], 0.1 * width, 0.088 * width));
  const creases = Math.sin(p[1] * 46 + p[2] * 12) * 0.005 * (step(0.4, 0.14, p[1]) + step(0.12, 0, Math.abs(p[1] - 0.56)));
  // Stops under the shirt, so it cannot show through
  return cut(0.02, Math.max(blend(0.06, seat, leg) + creases, 0.105 - p[1]), p[1] - 0.93);
};
const sleeve = (p, to, r0, r1) => limb(p, SHOULDER, [mix(SHOULDER[0], ELBOW[0], to), mix(SHOULDER[1], ELBOW[1], to), 0], r0, r1);

const shirt = (p0) => {
  const p = mirror(p0);
  const trunk = blend(0.09, ball(p, 0, 1.4, 0, 0.285, 0.23, 0.2), tube(p, [[1.42, 0.24, 0.17], [1.14, 0.25, 0.192], [0.83, 0.272, 0.212]]), limb(p, [0.05, 1.58, -0.02], [0.27, 1.515, 0], 0.09, 0.1));
  let d = blend(0.05, trunk, sleeve(p, 0.86, 0.112, 0.122));
  // Cut the sleeve end square across the arm
  const along = ((p[0] - ELBOW[0]) * (ELBOW[0] - SHOULDER[0]) + (p[1] - ELBOW[1]) * (ELBOW[1] - SHOULDER[1])) / 0.351;
  if (p[0] > 0.27) d = cut(HEM, d, along + 0.03);
  d = blend(0.02, neckline(d, p), ring(p, 0, 1.605, -0.01, 0.142, 0.026, 0.22)); // collar
  d = blend(0.008, d, Math.max(Math.abs(p[0]) - 0.02, -p[2], d - 0.007)); // button strip
  return d + folds(p, 7, 0.007, 1.35, 0.95);
};
const blouse = (p0) => {
  const p = mirror(p0);
  const trunk = blend(0.09, ball(p, 0, 1.42, 0, 0.27, 0.22, 0.185), ball(p, 0.1, 1.36, 0.1, 0.125, 0.12, 0.11), ball(p, 0, 1.12, 0, 0.275, 0.26, 0.215), limb(p, [0.05, 1.57, -0.02], [0.25, 1.51, 0], 0.085, 0.1));
  // Wide buba sleeves
  let d = blend(0.05, trunk, limb(p, SHOULDER, [0.43, 1.08, 0], 0.11, 0.165));
  if (p[0] > 0.29) d = cut(HEM, d, 1.03 - p[1]);
  d = blend(0.02, neckline(d, p, 0.14, 1.55), ring(p, 0, 1.585, -0.005, 0.155, 0.019, 0.24));
  return cut(HEM, d + folds(p, 9, 0.011, 1.4, 0.92), 0.9 - p[1]);
};
const wrapper = (p) => {
  const body = tube(p, [[1.12, 0.24, 0.19], [0.92, 0.285, 0.235], [0.55, 0.262, 0.215], [0.17, 0.285, 0.235]]) - 0.012;
  // The tucked edge crossing the front, and a rolled waist
  const edge = Math.max(limb(p, [0.05, 1.05, 0.215], [0.15, 0.17, 0.2], 0.035, 0.05), body - 0.02);
  return blend(0.02, body + folds(p, 11, 0.009, 1.05, 0.2), edge, ring(p, 0, 1.03, 0, 0.255, 0.024, 0, 0));
};
const dress = (p0) => {
  const p = mirror(p0);
  const top = blend(0.08, ball(p, 0, 1.42, 0, 0.255, 0.2, 0.175), ball(p, 0.095, 1.37, 0.095, 0.115, 0.11, 0.1), limb(p, [0.06, 1.56, -0.02], [0.24, 1.51, 0], 0.08, 0.085));
  const skirt = tube(p, [[1.2, 0.195, 0.155], [1.0, 0.27, 0.22], [0.6, 0.37, 0.33]]) - 0.012 + folds(p, 10, 0.026, 1.05, 0.62);
  let d = blend(0.06, top, sleeve(p, 0.36, 0.112, 0.128), ball(p, 0, 1.2, 0, 0.21, 0.16, 0.165));
  if (p[0] > 0.29) d = cut(HEM, d, 1.35 - p[1]);
  d = carve(0.025, neckline(d, p, 0.14, 1.56), ball(p, 0, 1.62, 0.11, 0.13, 0.13, 0.14));
  return blend(0.04, d, skirt, ring(p, 0, 1.19, 0, 0.19, 0.02));
};
const agbada = (p0) => {
  const p = mirror(p0);
  // One wide cloth over the shoulders, open at the sides and heavy with folds
  const drape = tube(p, [[1.56, 0.25, 0.165], [1.44, 0.4, 0.2], [1.1, 0.52, 0.245], [0.42, 0.5, 0.285]]) - 0.02;
  const fold = Math.sin(p[0] * 34 + Math.sin(p[1] * 5) * 0.9) * 0.013 * step(1.5, 1.05, p[1]);
  const gather = limb(p, [0.2, 1.57, 0.02], [0.37, 1.45, 0.02], 0.09, 0.09); // sleeves folded up on the shoulder
  let d = blend(0.05, drape + fold, gather, limb(p, [0, 1.58, -0.02], [0.22, 1.53, 0], 0.1, 0.09));
  d = carve(0.04, neckline(d, p), ball(p, 0.58, 0.72, 0.03, 0.13, 0.4, 0.13)); // arm opening
  return blend(0.012, d, ring(p, 0, 1.6, -0.005, 0.145, 0.022, 0.24), Math.max(limb(p, [0, 1.5, 0.18], [0, 1.18, 0.25], 0.06, 0.075), Math.abs(d) - 0.012));
};

const lowCut = (p0) => {
  const p = mirror(p0);
  const cap = ball(p, 0, 2.075, -0.035, 0.283, 0.29, 0.29);
  const line = 2.1 + step(0.02, 0.26, p[2]) * 0.115 - step(0.02, -0.22, p[2]) * 0.2 - step(0.2, 0.28, p[0]) * step(0.14, 0.02, Math.abs(p[2] - 0.09)) * 0.1;
  return cut(0.02, cap, line - p[1]);
};
const braids = (p0) => {
  const p = mirror(p0);
  const scalp = Math.max(ball(p, 0, 2.08, -0.04, 0.288, 0.292, 0.292) + Math.sin(Math.atan2(p[0], p[1] - 1.95) * 26) * 0.006, 2.02 + step(-0.05, 0.27, p[2]) * 0.19 - step(0.08, -0.12, p[2]) * 0.2 - p[1]);
  const ropes = [0, 1, 2, 3, 4].map((i) => {
    const a = 0.16 + i * 0.36;
    const x = Math.sin(a) * 0.275, z = -Math.cos(a) * 0.27 - 0.02;
    const low = [x * 1.12 + 0.01, 1.5 - (i < 3 ? 0.16 : 0.06), z * 1.12 - 0.02];
    return limb(p, [x, 2.07, z], low, 0.052, 0.036) + Math.sin(p[1] * 95) * 0.004;
  });
  return blend(0.02, scalp, ball(p, 0.05, 2.36, -0.09, 0.11, 0.085, 0.1), ...ropes);
};
const nape = (p) => Math.max(ball(p, 0, 2.07, -0.045, 0.284, 0.285, 0.286), p[1] - 2.16, 1.9 + step(-0.12, 0.12, p[2]) * 0.4 - p[1]);
const gele = (p) => {
  // Stiff cloth wound in rising, tilted bands, fanned out at the side
  const band = ball(p, 0, 2.2, -0.04, 0.33, 0.2, 0.33);
  const winds = [
    ring(p, 0, 2.17, -0.02, 0.275, 0.066, 0.3, 0.05, 1.25), ring(p, 0.02, 2.27, -0.045, 0.275, 0.064, 0.22, -0.16, 1.3),
    ring(p, -0.02, 2.36, -0.075, 0.245, 0.062, 0.12, 0.2, 1.35), ring(p, 0.03, 2.44, -0.1, 0.18, 0.06, 0.02, -0.24, 1.4),
  ];
  const fan = [0, 1, 2, 3, 4].map((i) => {
    const a = 0.25 + i * 0.3;
    return ball(p, 0.17 + Math.sin(a) * 0.2, 2.35 + Math.cos(a) * 0.17, -0.12 + i * 0.012, 0.1, 0.1, 0.034);
  });
  const face = Math.max(ball(p, 0, 1.98, 0.22, 0.3, 0.17, 0.3), -1);
  return Math.max(blend(0.022, band, ...winds, ...fan) + Math.sin(Math.atan2(p[0], p[2]) * 16 + p[1] * 22) * 0.004, -face, 2.02 + step(-0.25, 0.2, p[2]) * 0.07 - p[1]);
};
const fila = (p) => {
  const side = [p[0] - (p[1] - 2.2) * 0.25, p[1], p[2]];
  const cap = tube(side, [[2.47, 0.2, 0.215, -0.045], [2.34, 0.275, 0.285, -0.04], [2.15, 0.286, 0.292, -0.03]]) - 0.012;
  const flop = ball(p, 0.16, 2.44, -0.05, 0.16, 0.055, 0.19);
  return blend(0.05, cap, flop) + (Math.abs(p[1] - 2.2) < 0.012 ? 0.006 : 0);
};
const beard = (p0) => {
  const p = mirror(p0);
  const shell = head(1.03, 1.08)(p0) - 0.014;
  const area = cut(0.03, p[1] - (1.86 + step(0.1, 0.25, p[0]) * 0.13), -0.02 - p[2]);
  return cut(0.02, carve(0.02, cut(0.025, shell, area), ball(p, 0, 1.862, 0.27, 0.085, 0.04, 0.09)), 1.73 - p[1]);
};

const eyes = {
  white: (p0) => { const p = mirror(p0); return ball(p, 0.105, 2.03, 0.206, 0.054, 0.04, 0.04); },
  dark: (p0) => { const p = mirror(p0); return ball(p, 0.1, 2.03, 0.232, 0.025, 0.028, 0.02); },
  brows: (p0) => { const p = mirror(p0); return limb(p, [0.05, 2.114, 0.254], [0.165, 2.11, 0.206], 0.016, 0.011); },
};
const EYE_BOX = [[-0.2, 1.95, 0.1], [0.2, 2.16, 0.3]];

const FACE = [
  [REGION.white, eyes.white, EYE_BOX, 0.016, on(BONE.head)],
  [REGION.dark, eyes.dark, EYE_BOX, 0.012, on(BONE.head)],
  [REGION.dark, eyes.brows, EYE_BOX, 0.014, on(BONE.head)],
  [REGION.lips, lips, [[-0.1, 1.81, 0.18], [0.1, 1.91, 0.3]], 0.012, on(BONE.head)],
];
const HANDS = [REGION.skin, hands, [[-0.58, 0.68, -0.06], [0.58, 0.94, 0.16]], 0.017, armed];
const ARMS = [REGION.skin, arms, [[-0.58, 0.84, -0.12], [0.58, 1.6, 0.12]], 0.036, armed];
const earrings = [REGION.gold, (p0) => { const p = mirror(p0); return Math.min(ball(p, 0.29, 1.915, -0.01, 0.02), ball(p, 0.29, 1.875, -0.01, 0.026)); }, [[-0.34, 1.83, -0.06], [0.34, 1.95, 0.05]], 0.016, on(BONE.head)];
const beads = [REGION.gold, (p) => ring(p, 0, 1.53, 0.04, 0.165, 0.021, 0.42) + Math.sin(Math.atan2(p[0], p[2]) * 26) * 0.005, [[-0.24, 1.38, -0.2], [0.24, 1.66, 0.28]], 0.02, on(BONE.torso)];

const neckOn = (p) => [BONE.torso, BONE.head, step(1.56, 1.72, p[1])];
const FIGURES = {
  man: [
    [REGION.skin, head(1, 1.06), HEAD_BOX, 0.031, neckOn], ...FACE, HANDS, ARMS,
    [REGION.hair, lowCut, HEAD_BOX, 0.034, on(BONE.head)],
    [REGION.top, shirt, BODY_BOX, 0.036, armed],
    [REGION.bottom, trousers(1.02), LEG_BOX, 0.038, legged],
    [REGION.shoe, shoes, [[-0.3, 0, -0.2], [0.3, 0.25, 0.3]], 0.03, legged],
  ],
  mama: [
    [REGION.skin, head(1.02, 1), HEAD_BOX, 0.031, neckOn], ...FACE, HANDS, ARMS, earrings, beads,
    [REGION.hair, nape, HEAD_BOX, 0.045, on(BONE.head)],
    [REGION.wrap, gele, [[-0.46, 1.95, -0.46], [0.56, 2.72, 0.42]], 0.033, on(BONE.head)],
    [REGION.top, blouse, BODY_BOX, 0.036, armed],
    [REGION.bottom, wrapper, [[-0.38, 0.1, -0.36], [0.38, 1.2, 0.38]], 0.038, skirted(0.42)],
    [REGION.skin, feet, [[-0.28, 0, -0.1], [0.28, 0.24, 0.26]], 0.032, legged],
    [REGION.shoe, sandals, [[-0.3, 0, -0.2], [0.3, 0.14, 0.3]], 0.026, legged],
  ],
  elder: [
    [REGION.skin, head(1.03, 1.08), HEAD_BOX, 0.031, neckOn], ...FACE, HANDS, [REGION.skin, forearms, ARMS[2], 0.036, armed],
    [REGION.hair, nape, HEAD_BOX, 0.045, on(BONE.head)],
    [REGION.hair, beard, HEAD_BOX, 0.03, on(BONE.head)],
    [REGION.wrap, fila, [[-0.42, 2.05, -0.42], [0.5, 2.6, 0.36]], 0.035, on(BONE.head)],
    [REGION.top, agbada, [[-0.64, 0.36, -0.42], [0.64, 1.75, 0.46]], 0.036, (p) => (Math.abs(p[0]) > 0.2 && p[1] > 1.3 ? [BONE.torso, p[0] > 0 ? BONE.armR : BONE.armL, 0.25 * step(0.2, 0.4, Math.abs(p[0]))] : skirted(0.3)(p))],
    [REGION.bottom, trousers(1.12), LEG_BOX, 0.042, legged],
    [REGION.shoe, shoes, [[-0.3, 0, -0.2], [0.3, 0.25, 0.3]], 0.03, legged],
  ],
  lady: [
    [REGION.skin, head(0.96, 0.93), HEAD_BOX, 0.031, neckOn], ...FACE, HANDS, ARMS, earrings,
    [REGION.hair, braids, [[-0.4, 1.3, -0.42], [0.4, 2.5, 0.36]], 0.03, (p) => [BONE.head, BONE.torso, step(1.75, 1.4, p[1])]],
    [REGION.top, dress, [[-0.5, 0.52, -0.44], [0.5, 1.75, 0.44]], 0.036, (p) => (p[1] > 1.1 ? armed(p) : skirted(0.6)(p))],
    [REGION.skin, calves, [[-0.3, 0.1, -0.14], [0.3, 0.84, 0.14]], 0.036, legged],
    [REGION.skin, feet, [[-0.28, 0, -0.1], [0.28, 0.24, 0.26]], 0.032, legged],
    [REGION.shoe, sandals, [[-0.3, 0, -0.2], [0.3, 0.14, 0.3]], 0.026, legged],
  ],
};

/* The friends. Built from the same bones, so they walk, fight and fall like everyone else. */

/** Rectangular glasses, bent round the face. */
const glasses = (hw, hh, t) => (p0) => {
  const p = mirror(p0);
  const z = 0.292 - p[0] * p[0] * 2.3;
  const qx = Math.abs(p[0] - 0.108) - hw + 0.02, qy = Math.abs(p[1] - 2.03) - hh + 0.02;
  const edge = Math.abs(Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - 0.02) - t;
  const rims = Math.max(edge, Math.abs(p[2] - z) - 0.011);
  const bridge = limb(p, [0, 2.045, 0.292], [0.03, 2.045, 0.29], t, t);
  const temple = limb(p, [0.108 + hw, 2.045, 0.292 - (0.108 + hw) ** 2 * 2.3], [0.278, 2.035, -0.02], t, t);
  return Math.min(rims, bridge, temple);
};
const GLASSES_BOX = [[-0.31, 1.92, -0.05], [0.31, 2.13, 0.32]];
/** Arms and torsos in other builds: `w` is width. */
const skinnyArms = (from) => (p0) => {
  const p = mirror(p0);
  const d = blend(0.025, limb(p, SHOULDER, ELBOW, 0.066, 0.05), limb(p, ELBOW, WRIST, 0.05, 0.036));
  return Math.max(d, p[1] - from);
};
const slimLegs = (p0) => {
  const p = mirror(p0);
  return Math.max(blend(0.035, limb(p, HIP, KNEE, 0.098, 0.062), limb(p, KNEE, ANKLE, 0.062, 0.04), ball(p, KNEE[0], 0.42, -0.022, 0.056, 0.12, 0.054)), p[1] - 0.8);
};
const trunk = (p, w, hem, d = 1) => blend(0.09,
  ball(p, 0, 1.4, 0, 0.275 * w, 0.225, 0.19 * d), tube(p, [[1.42, 0.235 * w, 0.168 * d], [1.14, 0.235 * w, 0.18 * d], [hem, 0.265 * w, 0.205 * d]]),
  limb(p, [0.05, 1.57, -0.02], [0.26, 1.51, 0], 0.08, 0.088));
const tee = (w, hem, d = 1) => (p0) => { const p = mirror(p0); return neckline(trunk(p, w, hem, d), p, 0.135, 1.56) + folds(p, 7, 0.005, 1.3, 0.9); };
const jersey = (p0) => {
  const p = mirror(p0);
  let d = blend(0.045, trunk(p, 0.86, 0.9, 0.88), limb(p, SHOULDER, [mix(SHOULDER[0], ELBOW[0], 0.8), mix(SHOULDER[1], ELBOW[1], 0.8), 0], 0.092, 0.108));
  const along = ((p[0] - ELBOW[0]) * (ELBOW[0] - SHOULDER[0]) + (p[1] - ELBOW[1]) * (ELBOW[1] - SHOULDER[1])) / 0.351;
  if (p[0] > 0.25) d = cut(HEM, d, along + 0.06);
  return blend(0.015, neckline(d, p, 0.125), ring(p, 0, 1.6, -0.01, 0.132, 0.02, 0.22)) + folds(p, 7, 0.006, 1.3, 0.95);
};
/** Worn open: `gap` is half the opening at the chest, wider towards the hem. */
const jacket = (w, hem, gap) => (p0) => {
  const p = mirror(p0);
  const [x, y, z] = WRIST;
  const sleeves = blend(0.03, limb(p, SHOULDER, ELBOW, 0.112, 0.094), limb(p, ELBOW, [x, y + 0.045, z - 0.005], 0.094, 0.078));
  const creases = Math.sin(p[1] * 40 + p[2] * 14) * 0.005 * step(0.3, 0.36, p[0]) * step(0.2, 0.04, Math.abs(p[1] - ELBOW[1]));
  let d = blend(0.05, trunk(p, w, hem, 1.1), sleeves) + creases;
  d = carve(0.016, neckline(d, p, 0.14, 1.55), Math.max(p[0] - gap - (1.5 - p[1]) * 0.07, 0.03 - p[2]));
  return cut(0.015, blend(0.01, d, ring(p, x - 0.004, y + 0.075, z - 0.01, 0.07, 0.017)), y + 0.035 - p[1] - (p[0] < 0.36 ? 9 : 0));
};
const collar = (p0) => {
  const p = mirror(p0);
  const band = Math.max(ring(p, 0, 1.605, -0.02, 0.165, 0.032, 0.3, 0, 1.5), p[2] - 0.12);
  return blend(0.02, band, limb(p, [0.115, 1.585, 0.12], [0.17, 1.49, 0.185], 0.034, 0.022));
};
const shorts = (p0) => {
  const p = mirror(p0);
  const seat = blend(0.08, ball(p, 0, 1.02, -0.015, 0.205, 0.15, 0.155), ball(p, 0.09, 0.96, -0.045, 0.115, 0.12, 0.115));
  const leg = limb(p, HIP, [0.146, 0.6, 0.01], 0.125, 0.135);
  return cut(0.02, blend(0.012, Math.max(blend(0.05, seat, leg), 0.665 - p[1]), ring(p, 0.145, 0.685, 0.008, 0.124, 0.014)), p[1] - 0.95);
};
const baggy = (p0) => {
  const p = mirror(p0);
  const seat = blend(0.08, ball(p, 0, 1.02, -0.015, 0.24, 0.16, 0.18), ball(p, 0.1, 0.95, -0.05, 0.135, 0.13, 0.135));
  const leg = blend(0.05, limb(p, HIP, KNEE, 0.14, 0.128), limb(p, KNEE, [ANKLE[0] + 0.008, 0.12, 0.01], 0.128, 0.13));
  const creases = Math.sin(p[1] * 42 + p[2] * 12) * 0.008 * step(0.42, 0.12, p[1]);
  return cut(0.02, Math.max(blend(0.06, seat, leg) + creases, 0.09 - p[1]), p[1] - 0.93);
};
const cuffs = (p0) => { const p = mirror(p0); return Math.max(limb(p, [0.149, 0.3, 0], [0.15, 0.1, 0], 0.108, 0.106), Math.abs(p[1] - 0.2) - 0.042); };
const soles = (p0) => { const p = mirror(p0); return Math.max(ball(p, 0.157, 0.03, 0.05, 0.106, 0.3, 0.232), Math.abs(p[1] - 0.03) - 0.028); };
const toes = (p0) => { const p = mirror(p0); return Math.max(shoes(p0) - 0.006, Math.min(Math.abs(p[2] - 0.05) - 0.045, 0.19 - p[2]), 0.075 - p[1]); };
/** Goes round the wrist at each height given. */
const bangles = (heights) => (p0) => {
  const p = mirror(p0);
  return Math.min(...heights.map((y) => { const t = (y - WRIST[1]) / (ELBOW[1] - WRIST[1]); return ring(p, mix(WRIST[0], ELBOW[0], t), y, mix(WRIST[2], ELBOW[2], t), 0.05 + t * 0.006, 0.0085, -0.18); }));
};
const longBraids = (p0) => {
  const p = mirror(p0);
  const part = Math.max(0, 0.012 - p[0]) * step(2.1, 2.3, p[1]);
  const scalp = Math.max(ball(p, 0, 2.075, -0.035, 0.287, 0.294, 0.29) + Math.sin(Math.atan2(p[0], p[1] - 1.95) * 26) * 0.006 + part, 2.03 + step(-0.02, 0.27, p[2]) * 0.185 - step(0.06, -0.12, p[2]) * 0.2 - p[1]);
  const twist = Math.sin(p[1] * 88) * 0.0045;
  const back = [0, 1, 2, 3, 4].map((i) => {
    const a = 0.12 + i * 0.36, x = Math.sin(a) * 0.272, z = -Math.cos(a) * 0.262 - 0.02;
    return limb(p, [x, 2.06, z], [x * 1.12 + 0.012, 1.18 + i * 0.035, z * 0.98 - 0.05], 0.05, 0.034) + twist;
  });
  // Two on each side fall forward over the shoulder
  const front = [0, 1].map((i) => Math.min(limb(p, [0.262 - i * 0.012, 2.1, 0.035 + i * 0.05], [0.288, 1.72, 0.075 + i * 0.05], 0.046, 0.042), limb(p, [0.288, 1.72, 0.075 + i * 0.05], [0.215 - i * 0.06, 1.24 + i * 0.05, 0.195 + i * 0.01], 0.042, 0.032)) + twist);
  return blend(0.018, scalp, ...back, ...front);
};
const piercings = (p0) => {
  const p = mirror(p0);
  const [x] = p0;
  const loops = [[0.294, 1.93, 0.03], [0.302, 1.965, 0.024], [0.304, 2.0, 0.02]].map(([a, b, R]) => { const q = [p[0] - a, p[1] - b, p[2] + 0.005]; return Math.hypot(Math.hypot(q[1], q[2]) - R, q[0]) - 0.0075; });
  const septum = Math.max(Math.hypot(Math.hypot(p[0], p[1] - 1.922) - 0.021, p[2] - 0.297) - 0.0065, p[1] - 1.935);
  const one = (at, r) => ball([x, p0[1], p0[2]], ...at, r); // on one side only
  return Math.min(...loops, septum, one([0.047, 1.95, 0.292], 0.0095), one([-0.15, 2.135, 0.222], 0.0095), one([-0.168, 2.108, 0.214], 0.0095), one([0.0, 1.822, 0.262], 0.0095));
};
const cheekStuds = (p0) => ball(mirror(p0), 0.296, 1.925, -0.005, 0.024);
const anklet = (p0) => Math.min(ring(p0, 0.149, 0.225, -0.006, 0.05, 0.008, 0.1, 0.12), ball(p0, 0.2, 0.2, 0.01, 0.013), ball(p0, 0.17, 0.205, 0.05, 0.013));
const slicked = (p0) => {
  const p = mirror(p0);
  const cap = ball(p, 0, 2.075, -0.035, 0.28, 0.288, 0.288) + Math.sin(Math.atan2(p[0], p[2] + 0.4) * 40) * 0.003;
  const line = 2.085 + step(0.0, 0.27, p[2]) * 0.125 - step(0.02, -0.22, p[2]) * 0.17;
  return blend(0.03, cut(0.02, cap, line - p[1]), ring(p, 0, 2.12, -0.32, 0.075, 0.03, Math.PI / 2));
};
const puff = (p) => ball(p, 0, 2.06, -0.5, 0.31, 0.3, 0.235) + (Math.sin(p[0] * 58) * Math.sin(p[1] * 61 + 1) * Math.sin(p[2] * 55)) * 0.018;
const goatee = (p0) => {
  const p = mirror(p0);
  const shell = head(1, 1.04)(p0) - 0.013;
  const chin = Math.max(shell, Math.hypot(p[0] / 0.115, (p[1] - 1.82) / 0.09) * 0.1 - 0.1, 0.05 - p[2]);
  const strap = Math.max(shell + 0.004, p[1] - (1.82 + step(0.08, 0.25, p[0]) * 0.17), 1.74 + step(0.1, 0.25, p[0]) * 0.14 - p[1], -0.02 - p[2]);
  const moustache = limb(p, [0.008, 1.905, 0.276], [0.082, 1.875, 0.238], 0.016, 0.009);
  return Math.min(carve(0.015, Math.min(chin, strap), ball(p, 0, 1.862, 0.27, 0.08, 0.034, 0.09)), moustache);
};
/** The bobble hat: a wool roll, and a long cone that flops to one side. */
const floppy = (p) => {
  const cone = blend(0.09, ball(p, 0, 2.27, -0.04, 0.285, 0.18, 0.285), limb(p, [0.0, 2.36, -0.05], [-0.09, 2.6, -0.08], 0.22, 0.13), limb(p, [-0.09, 2.6, -0.08], [-0.33, 2.5, -0.1], 0.13, 0.065));
  return Math.max(cone + Math.sin(p[1] * 26 + p[0] * 14) * 0.006, 2.2 - p[1]);
};
const fluff = (p) => Math.min(ring(p, 0, 2.225, -0.035, 0.272, 0.062, 0.1, 0, 1.15), ball(p, -0.41, 2.44, -0.1, 0.088)) + Math.sin(p[0] * 70) * Math.sin(p[1] * 64) * Math.sin(p[2] * 67) * 0.007;

const HEAD_ON = on(BONE.head);
const SHOES_BOX = [[-0.3, 0, -0.22], [0.3, 0.26, 0.32]];
const sneakers = [[REGION.sneaker, shoes, SHOES_BOX, 0.027, legged], [REGION.trim, toes, SHOES_BOX, 0.022, legged], [REGION.sole, soles, SHOES_BOX, 0.024, legged]];
const ARM_BOX = [[-0.6, 0.7, -0.16], [0.6, 1.62, 0.18]];
const FRIENDS = {
  naomi: [
    [REGION.skin, head(0.95, 0.9), HEAD_BOX, 0.028, neckOn], ...FACE,
    [REGION.frame, glasses(0.082, 0.052, 0.0105), GLASSES_BOX, 0.012, HEAD_ON],
    [REGION.gold, piercings, [[-0.34, 1.8, -0.06], [0.34, 2.16, 0.33]], 0.0095, HEAD_ON],
    [REGION.braids, longBraids, [[-0.42, 1.08, -0.44], [0.42, 2.45, 0.34]], 0.024, (p) => [BONE.head, BONE.torso, step(1.75, 1.45, p[1])]],
    [REGION.inked, skinnyArms(1.4), ARM_BOX, 0.026, armed],
    [REGION.skin, hands, HANDS[2], 0.016, armed],
    [REGION.gold, bangles([0.905, 0.935, 0.965, 1.0]), [[-0.56, 0.87, -0.05], [0.56, 1.04, 0.12]], 0.0115, armed],
    [REGION.jersey, jersey, BODY_BOX, 0.03, armed],
    [REGION.greyDenim, shorts, LEG_BOX, 0.03, legged],
    [REGION.inked, slimLegs, [[-0.3, 0.08, -0.16], [0.3, 0.84, 0.16]], 0.028, legged],
    [REGION.gold, anklet, [[0.07, 0.16, -0.08], [0.24, 0.26, 0.09]], 0.0115, legged],
    ...sneakers,
  ],
  chioma: [
    [REGION.skin, head(0.97, 0.94), HEAD_BOX, 0.028, neckOn], ...FACE,
    [REGION.silver, cheekStuds, [[-0.34, 1.88, -0.05], [0.34, 1.97, 0.04]], 0.012, HEAD_ON],
    [REGION.hair, slicked, HEAD_BOX, 0.027, HEAD_ON],
    [REGION.hair, puff, [[-0.4, 1.68, -0.82], [0.4, 2.44, -0.2]], 0.03, HEAD_ON],
    [REGION.skin, hands, HANDS[2], 0.016, armed],
    [REGION.tee, tee(0.84, 0.93, 0.92), BODY_BOX, 0.034, armed],
    [REGION.denim, jacket(0.94, 0.9, 0.055), BODY_BOX, 0.028, armed],
    [REGION.denim, collar, [[-0.26, 1.42, -0.26], [0.26, 1.72, 0.26]], 0.022, on(BONE.torso)],
    [REGION.jeans, trousers(0.92), LEG_BOX, 0.032, legged],
    [REGION.trim, cuffs, [[-0.3, 0.1, -0.16], [0.3, 0.3, 0.16]], 0.024, legged],
    ...sneakers,
  ],
  victor: [
    [REGION.skin, head(1, 1.04), HEAD_BOX, 0.028, neckOn], ...FACE,
    [REGION.gold, glasses(0.08, 0.05, 0.0085), GLASSES_BOX, 0.011, HEAD_ON],
    [REGION.ginger, nape, HEAD_BOX, 0.034, HEAD_ON],
    [REGION.ginger, goatee, [[-0.3, 1.68, -0.06], [0.3, 2.04, 0.33]], 0.0185, HEAD_ON],
    [REGION.yellow, floppy, [[-0.5, 2.12, -0.42], [0.4, 2.84, 0.34]], 0.03, HEAD_ON],
    [REGION.wool, fluff, [[-0.54, 2.1, -0.42], [0.4, 2.58, 0.36]], 0.023, HEAD_ON],
    [REGION.skin, hands, HANDS[2], 0.016, armed],
    [REGION.tee, tee(1, 0.76), BODY_BOX.map((v, i) => (i ? v : [v[0], 0.66, v[2]])), 0.034, armed],
    [REGION.olive, jacket(1.06, 0.9, 0.085), BODY_BOX, 0.028, armed],
    [REGION.frame, collar, [[-0.26, 1.42, -0.26], [0.26, 1.72, 0.26]], 0.022, on(BONE.torso)],
    [REGION.greyDenim, baggy, LEG_BOX, 0.034, legged],
    ...sneakers,
  ],
};

/* Goats. Bones: 0 body, 2 to 9 front and back legs in pairs of upper only */

const goatBody = (p0) => {
  const p = mirror(p0);
  const trunk = blend(0.12, ball(p, 0, 0.74, 0.2, 0.19, 0.215, 0.26), ball(p, 0, 0.72, -0.08, 0.2, 0.195, 0.3), ball(p, 0, 0.76, -0.33, 0.175, 0.19, 0.18));
  const neck = limb(p, [0, 0.82, 0.36], [0, 1.1, 0.56], 0.13, 0.085);
  const skull = blend(0.05, ball(p, 0, 1.15, 0.6, 0.095, 0.1, 0.13), limb(p, [0, 1.12, 0.68], [0, 1.04, 0.84], 0.075, 0.052));
  const ears = ball(p, 0.155, 1.15, 0.54, 0.09, 0.042, 0.055);
  const tail = limb(p, [0, 0.86, -0.48], [0, 1.0, -0.57], 0.045, 0.022);
  return blend(0.05, trunk, neck, blend(0.02, skull, ears), tail) + Math.sin(p[1] * 60 + p[2] * 25) * 0.0025;
};
const goatLeg = (p) => blend(0.03, limb(p, [0, 0.62, 0], [0, 0.34, 0.01], 0.085, 0.05), limb(p, [0, 0.34, 0.01], [0, 0.09, -0.01], 0.043, 0.034));
const GOATS = {
  goat: [
    [REGION.skin, goatBody, [[-0.3, 0.42, -0.64], [0.3, 1.32, 0.94]], 0.045, on(0)],
    [REGION.dark, (p0) => { const p = mirror(p0); return Math.min(ball(p, 0.088, 1.175, 0.66, 0.02, 0.024, 0.026), ball(p, 0.022, 1.045, 0.89, 0.01)); }, [[-0.14, 1.0, 0.58], [0.14, 1.24, 0.93]], 0.016, on(0)],
    [REGION.hair, (p0) => { const p = mirror(p0); return Math.min(blend(0.02, limb(p, [0.045, 1.22, 0.54], [0.065, 1.4, 0.44], 0.036, 0.03), limb(p, [0.065, 1.4, 0.44], [0.1, 1.44, 0.3], 0.03, 0.018)), limb(p, [0, 0.99, 0.79], [0, 0.88, 0.76], 0.034, 0.02)); }, [[-0.16, 0.84, 0.24], [0.16, 1.5, 0.86]], 0.026, on(0)],
  ],
  goatLeg: [
    [REGION.skin, goatLeg, [[-0.12, 0.05, -0.12], [0.12, 0.74, 0.12]], 0.036, on(0)],
    [REGION.hair, (p) => Math.max(limb(p, [0, 0.1, 0], [0, 0, 0.012], 0.042, 0.055), -p[1]), [[-0.08, 0, -0.08], [0.08, 0.16, 0.1]], 0.03, on(0)],
  ],
};

/* Pack: a JSON header, then each model's numbers. Every value is stored as the step from the one before,
   low bytes apart from high bytes, which makes the file compress to less than half. figures.ts undoes it. */

/** `stride` values per vertex, `bytes` wide each. */
const packed = (values, stride, bytes) => {
  const count = values.length / stride;
  const out = new Uint8Array(values.length * bytes);
  const spare = 32 - bytes * 8;
  for (let part = 0; part < stride; part++) {
    let last = 0;
    for (let i = 0; i < count; i++) {
      const value = values[i * stride + part];
      const change = ((value - last) << spare) >> spare;
      const folded = (change << 1) ^ (change >> 31); // small steps either way become small numbers
      last = value;
      for (let b = 0; b < bytes; b++) out[b * values.length + part * count + i] = folded >> (8 * b);
    }
  }
  return out;
};
/** Triangles mostly use the newest vertices, so each index is stored as how far back it is. */
const packedIndex = (index) => {
  const out = new Uint8Array(index.length * 2);
  let next = 0;
  index.forEach((value, i) => {
    const back = next - value;
    out[i] = back;
    out[index.length + i] = back >> 8;
    if (value >= next) next = value + 1;
  });
  return out;
};

const models = [];
const chunks = [];
let offset = 0;
const push = (typed) => {
  const bytes = Buffer.from(typed.buffer, typed.byteOffset, typed.byteLength);
  const pad = (4 - (bytes.length % 4)) % 4;
  chunks.push(bytes, Buffer.alloc(pad));
  const at = offset;
  offset += bytes.length + pad;
  return at;
};
for (const [name, parts] of Object.entries({ ...FIGURES, ...FRIENDS, ...GOATS })) {
  // The friends are seen closest and played, so they get finer models
  for (const detail of name in FRIENDS ? [1.3, 2.6] : [1.45, 2.6]) {
    if (name.startsWith("goat") && detail > 2) continue;
    const position = [], normal = [], region = [], bones = [], index = [];
    for (const [kind, field, box, cell, rig] of parts) {
      // Tiny features vanish at a distance, so the far model keeps their fine cells
      const size = cell < 0.02 ? cell * (detail > 2 ? 2 : 1.25) : cell * detail;
      const mesh = sculpt(field, box, size);
      const base = position.length / 3;
      mesh.vertices.forEach((v, i) => {
        position.push(...v);
        normal.push(...mesh.normals[i]);
        region.push(kind);
        // Parent first: the shader turns the second bone's joint by the share
        let [a, b, w] = rig(v);
        if (b === BONE.torso && a !== b) [a, b, w] = [b, a, 1 - w];
        bones.push(a, b, Math.round(clamp(w, 0, 1) * 255));
      });
      index.push(...mesh.index.map((i) => i + base));
    }
    const count = position.length / 3;
    if (count > 65535) throw new Error(`${name} has too many vertices`);
    models.push({
      name, lod: detail > 2 ? 1 : 0, vertices: count, indices: index.length,
      position: push(packed(position.map((v) => Math.round(clamp(v / 3, -1, 1) * 32767)), 3, 2)),
      normal: push(packed(normal.map((v) => Math.round(v * 127)), 3, 1)),
      rig: push(packed(Array.from({ length: count }, (_, i) => [region[i], bones[i * 3], bones[i * 3 + 1], bones[i * 3 + 2]]).flat(), 4, 1)),
      index: push(packedIndex(index)),
    });
    console.log(name, `lod${detail > 2 ? 1 : 0}`, count, "vertices", index.length / 3, "triangles");
  }
}
let header = Buffer.from(JSON.stringify(models));
header = Buffer.concat([header, Buffer.alloc((4 - (header.length % 4)) % 4, 32)]);
const size = Buffer.alloc(4);
size.writeUInt32LE(header.length);
const file = Buffer.concat([size, header, ...chunks]);
writeFileSync(new URL("../lib/street/models/people.bin", import.meta.url), file);
console.log("people.bin", Math.round(file.length / 1024), "KB");
