// Bakes the tiling textures for Poza Street into public/street/tex.
// Usage: node scripts/street-textures.mjs [name ...]   (no names: all of them)
// Everything is generated here, so there is no third-party licence to track.
import { mkdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const OUT = path.join(path.dirname(fileURLToPath(import.meta.url)), "../public/street/tex");
const SIZE = 512;

/* Periodic noise: every function repeats over u, v in [0, 1) */
const hash = (x, y, s) => {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(s, 2147483647 / 7);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
const mod = (a, n) => ((a % n) + n) % n;
const smooth = (t) => t * t * (3 - 2 * t);
const mix = (a, b, t) => a + (b - a) * t;
const clamp = (v, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
const step = (a, b, x) => smooth(clamp((x - a) / (b - a)));

function noise(u, v, fx, fy, s) {
  const x = u * fx, y = v * fy, xi = Math.floor(x), yi = Math.floor(y);
  const tx = smooth(x - xi), ty = smooth(y - yi);
  const at = (i, j) => hash(mod(xi + i, fx), mod(yi + j, fy), s);
  return mix(mix(at(0, 0), at(1, 0), tx), mix(at(0, 1), at(1, 1), tx), ty);
}
function fbm(u, v, f, s, octaves = 5, fy = f) {
  let sum = 0, amp = 0.5, total = 0;
  for (let o = 0; o < octaves; o++) {
    sum += amp * noise(u, v, f << o, fy << o, s + o);
    total += amp;
    amp *= 0.5;
  }
  return sum / total;
}
/** Distances to the nearest and second nearest cell points, plus the cell id. */
function cells(u, v, f, s) {
  const x = u * f, y = v * f, xi = Math.floor(x), yi = Math.floor(y);
  let a = 9, b = 9, id = 0;
  for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
    const cx = mod(xi + i, f), cy = mod(yi + j, f);
    const d = Math.hypot(xi + i + hash(cx, cy, s) - x, yi + j + hash(cx, cy, s + 1) - y);
    if (d < a) { b = a; a = d; id = hash(cx, cy, s + 2); } else if (d < b) b = d;
  }
  return { a, b, id };
}
const cracks = (u, v, f, s, width) => {
  const wu = u + (fbm(u, v, 6, s + 9, 3) - 0.5) * 0.09, wv = v + (fbm(u, v, 6, s + 19, 3) - 0.5) * 0.09;
  const c = cells(mod(wu, 1), mod(wv, 1), f, s);
  return 1 - step(0, width, c.b - c.a);
};
const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
const blend = (a, b, t) => a.map((c, i) => mix(c, b[i], clamp(t)));
const scale = (c, k) => c.map((v) => v * k);

/* Each surface returns its colour and height for one texel. `bump` scales the normal map. */
const SURFACES = {
  laterite: { bump: 5, at(u, v) {
    const big = fbm(u, v, 3, 1), fine = fbm(u, v, 24, 7, 4);
    const stone = cells(u, v, 26, 3), pebble = stone.id > 0.8 ? 1 - step(0.06, 0.1 + stone.id * 0.2, stone.a) : 0;
    let c = blend(rgb("#a5502b"), rgb("#cd7d4b"), big * 0.75 + fine * 0.35);
    c = blend(c, rgb("#7d3a20"), step(0.58, 0.8, fbm(u, v, 5, 21)) * 0.6);
    c = blend(c, blend(rgb("#8c5a41"), rgb("#d9b494"), stone.id), pebble * 0.5);
    return { c: scale(c, 0.86 + fine * 0.28), h: big * 0.3 + fine * 0.35 + pebble * 0.4 };
  } },
  asphalt: { bump: 3.4, at(u, v) {
    const grit = hash(Math.floor(u * SIZE), Math.floor(v * SIZE), 5), stone = cells(u, v, 70, 2);
    const patch = step(0.56, 0.6, fbm(u, v, 2, 31, 3)), crack = cracks(u, v, 3, 11, 0.02) * step(0.42, 0.6, fbm(u, v, 3, 51));
    const dust = step(0.45, 0.85, fbm(u, v, 3, 41));
    let c = scale(rgb("#565254"), 0.78 + stone.id * 0.3 + grit * 0.12);
    c = blend(c, rgb("#39363a"), patch * 0.55);
    c = blend(c, rgb("#a4765a"), dust * 0.28);
    c = blend(c, rgb("#1f1c1d"), crack * 0.6);
    return { c, h: 0.5 + (0.5 - stone.a) * 0.35 + patch * 0.12 - crack * 0.6 };
  } },
  pavers: { bump: 6, at(u, v) {
    // Interlocking blocks, laid in a basket weave
    const n = 8, x = u * n, y = v * n, bx = Math.floor(x / 2), by = Math.floor(y / 2);
    const upright = (bx + by) % 2 === 0, lx = mod(x, 2), ly = mod(y, 2);
    const px = upright ? mod(lx, 1) : lx / 2, py = upright ? ly / 2 : mod(ly, 1);
    const id = hash(bx * 2 + (upright ? Math.floor(lx) : 0), by * 2 + (upright ? 0 : Math.floor(ly)), 4);
    const ex = Math.min(px, 1 - px) * (upright ? 1 : 2), ey = Math.min(py, 1 - py) * (upright ? 2 : 1);
    const edge = step(0.02, 0.11, Math.min(ex, ey)), fine = fbm(u, v, 32, 8, 3);
    let c = blend(rgb("#a89c8d"), id > 0.7 ? rgb("#b1705a") : rgb("#8f8578"), id);
    c = blend(rgb("#5a4334"), scale(c, 0.8 + fine * 0.35), edge);
    return { c, h: edge * 0.7 + fine * 0.2 };
  } },
  plaster: { bump: 2.6, at(u, v) {
    const soft = fbm(u, v, 4, 3), fine = fbm(u, v, 40, 13, 3);
    const drip = step(0.55, 0.85, fbm(u, v, 14, 23, 3, 1)) * step(0.35, 0.7, fbm(u, v, 3, 25, 3));
    const chip = step(0.7, 0.73, fbm(u, v, 5, 33, 5)), crack = cracks(u, v, 3, 43, 0.018);
    let c = scale([1, 0.985, 0.955], 0.84 + soft * 0.2 + fine * 0.06);
    c = blend(c, rgb("#7d7264"), drip * 0.5);
    c = blend(c, rgb("#9b9084"), chip * 0.85);
    c = blend(c, rgb("#6c6257"), crack * 0.6);
    return { c, h: 0.6 + fine * 0.22 - chip * 0.35 - crack * 0.4 };
  } },
  blocks: { bump: 6, at(u, v) {
    // Sandcrete blocks in running bond
    const rows = 8, y = v * rows, row = Math.floor(y), x = u * 4 + (row % 2) * 0.5;
    const px = mod(x, 1), py = mod(y, 1), id = hash(mod(Math.floor(x), 4), row, 6);
    const joint = step(0.015, 0.05, Math.min(px * 2, (1 - px) * 2, py, 1 - py)), fine = fbm(u, v, 48, 15, 3);
    const c = blend(rgb("#b9ae9f"), scale(blend(rgb("#a69a8a"), rgb("#8f8475"), id), 0.8 + fine * 0.4), joint);
    return { c, h: joint * 0.55 + fine * 0.35 };
  } },
  zinc: { bump: 9, at(u, v) {
    // Corrugated roofing sheets, tinted by the roof colour
    const wave = Math.sin(u * Math.PI * 2 * 14), sheet = mod(v * 2, 1), lap = 1 - step(0, 0.02, sheet);
    const rust = step(0.5, 0.74, fbm(u, v, 5, 17, 5) + (wave < -0.3 ? 0.05 : 0) + (1 - sheet) * 0.06);
    let c = scale([0.9, 0.92, 0.92], 0.74 + wave * 0.12 + fbm(u, v, 20, 27, 3) * 0.22);
    c = blend(c, blend(rgb("#a0522d"), rgb("#6d3219"), fbm(u, v, 22, 37, 3)), rust * 0.88);
    return { c: scale(c, 1 - lap * 0.45), h: wave * 0.5 + 0.5 - lap * 0.2 };
  } },
  wood: { bump: 5, at(u, v) {
    const n = 6, plank = Math.floor(u * n), px = mod(u * n, 1), id = hash(plank, 1, 3);
    const gap = step(0.01, 0.05, Math.min(px, 1 - px));
    const grain = fbm(mod(u + id, 1), mod(v + id * 0.7, 1), 48, 5 + plank, 3, 3);
    const c = scale(blend(rgb("#9c6a3d"), rgb("#6e4526"), id * 0.7 + grain * 0.4), 0.7 + grain * 0.5);
    return { c: blend(rgb("#2b1a10"), c, gap), h: gap * 0.6 + grain * 0.35 };
  } },
  grass: { bump: 5, at(u, v) {
    const blades = fbm(u, v, 64, 5, 2, 24), patch = fbm(u, v, 4, 15), dry = step(0.52, 0.75, fbm(u, v, 6, 25));
    let c = blend(rgb("#48662a"), rgb("#86a04a"), blades * 0.8 + patch * 0.3);
    c = blend(c, rgb("#b79a5c"), dry * 0.55);
    return { c: scale(c, 0.72 + blades * 0.5), h: blades };
  } },
  sand: { bump: 3, at(u, v) {
    const warp = fbm(u, v, 3, 5) * 5, ripple = Math.sin((v * 16 + warp) * Math.PI * 2) * 0.5 + 0.5;
    const grit = hash(Math.floor(u * SIZE), Math.floor(v * SIZE), 9), soft = fbm(u, v, 5, 35);
    const c = scale(blend(rgb("#e3c48f"), rgb("#f3deb2"), ripple * 0.5 + soft * 0.4), 0.9 + grit * 0.12);
    return { c, h: ripple * 0.35 + soft * 0.4 + grit * 0.1 };
  } },
  concrete: { bump: 3, at(u, v) {
    const soft = fbm(u, v, 4, 45), fine = fbm(u, v, 50, 55, 3), hole = cells(u, v, 22, 65), stain = step(0.5, 0.8, fbm(u, v, 9, 75, 4, 2));
    const pit = hole.id > 0.7 ? 1 - step(0.05, 0.14, hole.a) : 0;
    let c = scale([0.93, 0.91, 0.87], 0.72 + soft * 0.24 + fine * 0.12);
    c = blend(c, rgb("#5f584e"), stain * 0.35 + pit * 0.5);
    return { c, h: 0.6 + fine * 0.2 - pit * 0.4 };
  } },
  bark: { bump: 7, at(u, v) {
    const ring = mod(v * 7 + fbm(u, v, 4, 5, 3) * 0.6, 1), rough = fbm(u, v, 24, 25, 4, 10), edge = step(0, 0.22, ring);
    return { c: scale(blend(rgb("#5c4531"), rgb("#a3866a"), rough), 0.55 + edge * 0.5), h: edge * 0.6 + rough * 0.4 };
  } },
  paint: { bump: 1.6, at(u, v) {
    // Bodywork: tinted by vertex colour, with chips and road dust
    const soft = fbm(u, v, 4, 85), chip = step(0.735, 0.75, fbm(u, v, 14, 95, 4)), dust = step(0.5, 0.9, soft);
    let c = scale([1, 1, 1], 0.92 + fbm(u, v, 30, 97, 2) * 0.08);
    c = blend(c, rgb("#c49a78"), dust * 0.2);
    return { c: blend(c, rgb("#5b3a2a"), chip * 0.8), h: 0.6 - chip * 0.4 };
  } },
};

async function bakeSurface(name) {
  const { at, bump } = SURFACES[name];
  const color = Buffer.alloc(SIZE * SIZE * 3), normal = Buffer.alloc(SIZE * SIZE * 3), height = new Float32Array(SIZE * SIZE);
  for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
    const { c, h } = at(x / SIZE, y / SIZE), i = y * SIZE + x;
    height[i] = h;
    for (let k = 0; k < 3; k++) color[i * 3 + k] = clamp(c[k]) * 255;
  }
  const H = (x, y) => height[mod(y, SIZE) * SIZE + mod(x, SIZE)];
  for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
    const dx = (H(x - 1, y) - H(x + 1, y)) * bump, dy = (H(x, y + 1) - H(x, y - 1)) * bump, l = Math.hypot(dx, dy, 1), i = (y * SIZE + x) * 3;
    normal[i] = (dx / l * 0.5 + 0.5) * 255;
    normal[i + 1] = (dy / l * 0.5 + 0.5) * 255;
    normal[i + 2] = (1 / l * 0.5 + 0.5) * 255;
  }
  const raw = { raw: { width: SIZE, height: SIZE, channels: 3 } };
  await sharp(color, raw).webp({ quality: 80 }).toFile(`${OUT}/${name}.webp`);
  await sharp(normal, raw).webp({ quality: 84 }).toFile(`${OUT}/${name}-n.webp`);
}

/* Drawn sheets, as SVG */
const svg = (w, h, body) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${body}</svg>`);
const tile = (ox, body) => `<svg x="${ox}" width="256" height="256" viewBox="0 0 256 256">${body}</svg>`;
const range = (n) => Array.from({ length: n }, (_, i) => i);
const LIT = ["#ffd98a", "#ffc766", "#ffe7b5", "#bfe3ff"];

/** 4 x 2 windows. `glow` draws the matching emissive sheet. */
function windowSheet(glow) {
  const cell = (i) => {
    const x = (i % 4) * 256, y = Math.floor(i / 4) * 256, lit = i !== 3 && i !== 6, glass = glow ? (lit ? LIT[i % LIT.length] : "#0b0d10") : "#2a3b45";
    const frame = glow ? "#000" : ["#f1ead9", "#6b4a30", "#e9e2d2", "#4c5a5e"][i % 4], bar = glow ? "#000" : "#2b2725";
    let s = `<rect x="${x}" y="${y}" width="256" height="256" fill="${frame}"/><rect x="${x + 16}" y="${y + 16}" width="224" height="224" fill="${glass}"/>`;
    if (!glow) s += `<path d="M${x + 16} ${y + 150}L${x + 150} ${y + 16}h50L${x + 16} ${y + 200}z" fill="#8fb4bd" opacity=".28"/>`;
    const cloth = ["#c25524", "#2b9f98", "#d9c08a", "#8d3b3b"][(i * 3) % 4];
    if (i % 3 !== 1) s += [0, 1].map((k) => `<path d="M${x + 16 + k * 224} ${y + 16}h${k ? -74 : 74}q${k ? 26 : -26} 110 ${k ? 8 : -8} 224h${k ? 66 : -66}z" fill="${cloth}" opacity="${glow ? 0.35 : 0.85}"/>`).join("");
    if (i % 2 === 0) for (const k of range(9)) s += `<rect x="${x + 20}" y="${y + 24 + k * 24}" width="216" height="12" fill="${glow ? "#000" : "#a9c0c2"}" opacity="${glow ? 0.4 : 0.42}"/>`;
    for (const k of range(5)) s += `<rect x="${x + 48 + k * 38}" y="${y + 16}" width="5" height="224" fill="${bar}"/>`;
    return s + `<rect x="${x + 122}" y="${y + 10}" width="12" height="236" fill="${frame}"/><rect x="${x + 16}" y="${y + 92}" width="224" height="7" fill="${bar}"/>`;
  };
  return svg(1024, 512, range(8).map(cell).join(""));
}

/** Curtain-wall offices, 8 x 8 panes. */
function towerSheet(glow) {
  const pane = (i) => {
    const x = (i % 8) * 64, y = Math.floor(i / 8) * 64, r = hash(i, 3, 5), lit = r > 0.52;
    const fill = glow ? (lit ? LIT[Math.floor(r * 40) % 4] : "#05070a") : ["#3e6672", "#4a7682", "#355864", "#5b8893"][Math.floor(r * 4)];
    return `<rect x="${x + 3}" y="${y + 9}" width="58" height="50" fill="${fill}"/>` + (glow ? "" : `<path d="M${x + 3} ${y + 44}L${x + 40} ${y + 9}h12L${x + 3} ${y + 56}z" fill="#cfe6e6" opacity=".22"/>`);
  };
  return svg(512, 512, `<rect width="512" height="512" fill="${glow ? "#000" : "#cfc8bb"}"/>` + range(64).map(pane).join(""));
}

/** Wax-print cloths side by side: four for stalls and washing lines, all eight for what people wear. */
function clothSheet(count) {
  const petals = (x, y, r, n, a, b) => range(n).map((i) => `<ellipse cx="${x}" cy="${y - r * 0.56}" rx="${r * 0.2}" ry="${r * 0.42}" fill="${a}" transform="rotate(${(i * 360) / n} ${x} ${y})"/>`).join("") + `<circle cx="${x}" cy="${y}" r="${r * 0.2}" fill="${b}"/>`;
  return svg(count * 256, 256, [
    `<rect width="256" height="256" fill="#242c3a"/>` + [[64, 64], [192, 192]].map(([x, y]) => petals(x, y, 62, 12, "#d9552b", "#b8353b")).join("") + [[192, 64], [64, 192]].map(([x, y]) => petals(x, y, 50, 7, "#2b9f98", "#f4a91c")).join(""),
    `<rect width="256" height="256" fill="#f4a91c"/>` + range(4).map((i) => range(4).map((j) => [30, 22, 13, 6].map((r, k) => `<circle cx="${32 + i * 64}" cy="${32 + j * 64}" r="${r}" fill="${["#17130f", "#c25524", "#f6ead2", "#17130f"][k]}"/>`).join("")).join("")).join(""),
    `<rect width="256" height="256" fill="#1f6f86"/>` + range(8).map((i) => range(8).map((j) => `<path d="M${i * 32} ${j * 32 + 16}l16 -16l16 16l-16 16z" fill="${(i + j) % 2 ? "#f6ead2" : "#d8412f"}"/><circle cx="${i * 32 + 16}" cy="${j * 32 + 16}" r="5" fill="#17130f"/>`).join("")).join(""),
    `<rect width="256" height="256" fill="#7c2b52"/>` + range(8).map((j) => `<path d="M0 ${j * 32 + 8}${range(8).map(() => "q8 -16 16 0t16 0").join("")}" fill="none" stroke="${j % 2 ? "#f4a91c" : "#e9d9b5"}" stroke-width="9"/>`).join(""),
    // Woven strips
    `<rect width="256" height="256" fill="#1f5b3a"/>` + range(4).map((i) => range(4).map((j) => (i + j) % 2
      ? range(4).map((k) => `<rect x="${i * 64}" y="${j * 64 + k * 16}" width="64" height="8" fill="${k % 2 ? "#d8412f" : "#f4a91c"}"/>`).join("")
      : `<rect x="${i * 64 + 10}" y="${j * 64}" width="12" height="64" fill="#f4a91c"/><rect x="${i * 64 + 42}" y="${j * 64}" width="12" height="64" fill="#17130f"/>`).join("")).join(""),
    // Tie-dyed rings on indigo
    `<rect width="256" height="256" fill="#23366e"/>` + range(2).map((i) => range(2).map((j) => [56, 42, 28, 14].map((r, k) => `<circle cx="${64 + i * 128}" cy="${64 + j * 128}" r="${r}" fill="none" stroke="#dfe6f2" stroke-width="${7 - k}" stroke-dasharray="${9 - k} ${5 + k}"/>`).join("")).join("")).join("")
      + range(4).map((k) => `<circle cx="${(k % 2) * 128}" cy="${(k >> 1) * 128}" r="9" fill="#dfe6f2"/>`).join(""),
    // Overlapping fans
    `<rect width="256" height="256" fill="#c2452d"/>` + range(5).map((j) => range(5).map((i) => [30, 21, 12].map((r, k) => `<circle cx="${i * 64 + (j % 2) * 32}" cy="${j * 64 + 32}" r="${r}" fill="${["#f6ead2", "#1c4f63", "#f4a91c"][k]}"/>`).join("")).join("")).join(""),
    // Sawtooth rows
    `<rect width="256" height="256" fill="#ecdcb9"/>` + range(4).map((j) => range(8).map((i) => `<path d="M${i * 32} ${j * 64 + 40}l16 -34l16 34z" fill="${(i + j) % 2 ? "#17130f" : "#c25524"}"/>`).join("") + `<rect y="${j * 64 + 46}" width="256" height="8" fill="#2b7f6f"/>`).join(""),
  ].slice(0, count).map((body, i) => tile(i * 256, body)).join(""));
}

const leaf = (x, y, r, l, w, fill) => `<path d="M0 0Q${w} ${-l * 0.45} 0 ${-l}Q${-w} ${-l * 0.45} 0 0z" fill="${fill}" transform="translate(${x} ${y}) rotate(${r})"/>`;
const GREENS = ["#3f6627", "#527d31", "#6a953f", "#7fa94c", "#2f5220"];
const foliage = () => svg(512, 512, range(230).map((i) => {
  const a = hash(i, 1, 1) * 6.283, d = Math.sqrt(hash(i, 2, 1)) * 190;
  return leaf(256 + Math.cos(a) * d, 256 + Math.sin(a) * d, (a * 180) / Math.PI + 90 + (hash(i, 3, 1) - 0.5) * 90, 52 + hash(i, 4, 1) * 22, 15, GREENS[Math.floor(hash(i, 5, 1) * 5)]);
}).join(""));
const frond = () => svg(256, 1024, range(46).map((i) => {
  const t = i / 46, y = 985 - t * 930, l = 118 * Math.sin(Math.PI * (0.16 + t * 0.8)) + 22;
  return leaf(128, y, 58 - t * 34, l, 9, GREENS[i % 4]) + leaf(128, y, -58 + t * 34, l, 9, GREENS[(i + 1) % 4]);
}).join("") + `<path d="M122 1024L127 30h3L135 1024z" fill="#8a8a45"/>`);
const tuft = () => svg(256, 256, range(38).map((i) => leaf(128 + (hash(i, 1, 9) - 0.5) * 90, 256, (hash(i, 2, 9) - 0.5) * 84, 110 + hash(i, 3, 9) * 130, 7, [...GREENS, "#a59a52"][i % 6])).join(""));

/** What the friends wear and carry on their skin, one square each: tattoos, two shirt fronts, denim. */
function castSheet() {
  const ink = "#fff";
  const tattoos = `<rect width="256" height="256" fill="#000"/><g fill="none" stroke="${ink}" stroke-width="7" stroke-linecap="round">`
    + `<path d="M0 14h256M0 30h256" /><path d="M0 22q16 -8 32 0t32 0t32 0t32 0t32 0t32 0t32 0t32 0" stroke-width="4"/>`
    + `<path d="M64 60q-34 44 0 84t0 84"/>` + range(5).map((i) => `<path d="M${54 + (i % 2) * 12} ${74 + i * 32}q${i % 2 ? 30 : -30} -20 ${i % 2 ? 36 : -36} 8q${i % 2 ? -18 : 18} 14 ${i % 2 ? -36 : 36} -8" stroke-width="5"/>`).join("")
    + `<circle cx="176" cy="92" r="30"/><path d="M176 48v-8M176 144v-8M132 92h-8M228 92h-8M145 61l-6 -6M213 129l-6 -6M207 61l6 -6M139 129l6 -6"/>`
    + `</g><g fill="${ink}"><circle cx="176" cy="92" r="12"/><path d="M190 238c-46 -30 -36 -62 -12 -58q10 2 12 14q2 -12 12 -14c24 -4 34 28 -12 58z"/><path d="M112 176l6 14l15 1l-11 10l4 15l-14 -8l-13 8l3 -15l-11 -10l15 -1z"/></g>`;
  const victor = `<rect width="256" height="256" fill="#f4f2ec"/><path d="M40 70l22 -14l-6 -34l26 26l14 -36l32 32l32 -32l14 36l26 -26l-6 34l22 14v78q0 66 -88 96q-88 -30 -88 -96z" fill="#17181b"/>`
    + `<g transform="translate(20 28) scale(.8)" fill="#48d3d0"><path d="M66 178v-88h22l34 52v-52h20v88h-20l-36 -54v54z"/><path d="M140 90h23l17 32l17 -32h23l-30 54v34h-20v-34z"/></g>`;
  // Lagos in one stroke, with a swoosh under it
  const naomi = `<rect width="256" height="256" fill="#17181b"/><g fill="none" stroke="#f4f2ec" stroke-width="17" stroke-linecap="round" stroke-linejoin="round">`
    + `<path d="M36 74q-6 52 -14 84q26 -10 44 2"/><path d="M102 116q-30 -10 -32 18t30 14l4 -30v36"/><path d="M152 114q-30 -10 -32 16t28 14l6 -28q0 50 -8 62q-14 14 -26 2"/><path d="M184 112q-20 2 -18 22t20 18q18 -4 16 -22t-18 -18"/><path d="M238 110q-22 -4 -22 10t16 16q14 12 -18 18"/></g>`
    + `<path d="M30 196q110 -26 206 -12q-90 2 -196 32z" fill="#f4f2ec"/>`;
  const denim = `<rect width="256" height="256" fill="#fff"/>` + range(64).map((i) => `<path d="M${i * 8 - 256} 256l256 -256" stroke="#c9d3da" stroke-width="2.4"/>`).join("")
    + range(26).map((i) => `<ellipse cx="${(i * 97) % 256}" cy="${(i * 57) % 256}" rx="${14 + (i % 4) * 5}" ry="9" fill="#fff" opacity=".28"/>`).join("");
  return svg(1024, 256, [tattoos, victor, naomi, denim].map((body, i) => tile(i * 256, body)).join(""));
}

const SHEETS = {
  cast: castSheet,
  windows: () => windowSheet(false), "windows-glow": () => windowSheet(true),
  tower: () => towerSheet(false), "tower-glow": () => towerSheet(true),
  cloth: () => clothSheet(4), wax: () => clothSheet(8), foliage, frond, tuft,
};

await mkdir(OUT, { recursive: true });
const names = process.argv.slice(2);
for (const name of names.length ? names : [...Object.keys(SURFACES), ...Object.keys(SHEETS)]) {
  if (SURFACES[name]) await bakeSurface(name);
  else if (SHEETS[name]) await sharp(SHEETS[name]()).webp({ quality: 84, alphaQuality: 90 }).toFile(`${OUT}/${name}.webp`);
  else throw new Error(`Unknown texture: ${name}`);
}
