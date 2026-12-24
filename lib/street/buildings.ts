import type { Kit } from "./kit";
import { deskCell, shopCell } from "./signs";

/** Repeatable random numbers, so the city is the same on every visit. */
export function seeded(seed: number) {
  let s = seed * 2654435761;
  return () => {
    s = Math.imul(s ^ (s >>> 15), 2246822507) ^ Math.imul(s ^ (s >>> 13), 3266489909);
    return ((s ^= s >>> 16) >>> 0) / 4294967296;
  };
}

const WALLS = ["#f0dcb0", "#e8a56c", "#cfe0c8", "#f2ead6", "#d9886a", "#a9cdc9", "#f3cf74", "#e6c3b4", "#b7c6dc"];
const ROOFS = ["#b9c0bd", "#a8554a", "#6f8f86", "#c9a58c", "#8793a0"];
const FLOOR = 3.3;

const windowCell = (i: number): [number, number, number, number] => [(i % 4) / 4, 0.5 - Math.floor((i % 8) / 4) / 2, 0.25, 0.5];

/** A window with a sill and lintel, on the wall facing +z at depth `z`. */
function windowOn(kit: Kit, x: number, y: number, z: number, i: number, w = 1.5, h = 1.45) {
  kit.panel(w, h, "windows", windowCell(i), { x, y: y + h / 2, z: z + 0.03 });
  kit.box(w + 0.3, 0.12, 0.28, "concrete", "#e8e0d0", { x, y: y - 0.12, z: z + 0.1 });
  kit.box(w + 0.3, 0.12, 0.34, "concrete", "#e8e0d0", { x, y: y + h, z: z + 0.12 });
}

function airConditioner(kit: Kit, x: number, y: number, z: number) {
  kit.box(0.95, 0.62, 0.42, "paint", "#e9e6dc", { x, y, z: z + 0.24 });
  kit.cylinder(0.22, 0.22, 0.03, "plain", "#4d5354", { x: x - 0.12, y: y + 0.31, z: z + 0.46, rx: Math.PI / 2 }, 12);
  kit.box(0.04, 1.6, 0.04, "plain", "#d8d3c6", { x: x + 0.4, y: y - 1.6, z: z + 0.06 });
}

function waterTank(kit: Kit, x: number, y: number, z: number, blue = false) {
  const color = blue ? "#2f5f8f" : "#26241f";
  for (const dx of [-0.8, 0.8]) for (const dz of [-0.8, 0.8]) kit.box(0.12, 1.5, 0.12, "plain", "#6b5a4a", { x: x + dx, y, z: z + dz });
  kit.box(2, 0.1, 2, "wood", "#c9b9a0", { x, y: y + 1.5, z });
  kit.cylinder(0.95, 0.95, 1.5, "plain", color, { x, y: y + 1.6, z }, 18);
  for (const dy of [1.9, 2.3, 2.7]) kit.cylinder(0.99, 0.99, 0.07, "plain", color, { x, y: y + dy, z }, 18);
  kit.cylinder(0.3, 0.95, 0.35, "plain", color, { x, y: y + 3.1, z }, 18);
}

function dish(kit: Kit, x: number, y: number, z: number) {
  kit.cylinder(0.04, 0.04, 1, "plain", "#8d8d88", { x, y, z }, 6);
  kit.cylinder(0.55, 0.12, 0.2, "plain", "#d9d9d2", { x, y: y + 0.95, z, rx: 0.9 }, 16);
}

function hipRoof(kit: Kit, w: number, d: number, y: number, color: string) {
  // Two long pitches with gable ends filled in plaster
  const run = d / 2 + 0.7;
  const rise = 1.9;
  const slope = Math.hypot(run, rise);
  const angle = Math.atan2(rise, run);
  for (const side of [1, -1]) {
    kit.box(w + 1.2, 0.09, slope, "zinc", color, { y: y + rise / 2, z: (side * run) / 2, rx: side * angle });
  }
  kit.box(w + 1.3, 0.14, 0.4, "zinc", color, { y: y + rise - 0.02 });
  for (const side of [1, -1]) {
    for (let i = 0; i < 4; i++) {
      kit.box(0.12, rise / 4, (d * (3.6 - i)) / 4, "plaster", "#e8dcc4", { x: side * (w / 2 - 0.06), y: y + (i * rise) / 4 });
    }
  }
}

export interface HouseOptions {
  w: number;
  d: number;
  floors: number;
  seed: number;
  /** Ground floor opens as shops, with painted signs. */
  shops?: boolean;
}

/** A plastered Lagos house or walk-up, front towards +z, centred on the frame. */
export function house(kit: Kit, { w, d, floors, seed, shops = false }: HouseOptions) {
  const random = seeded(seed + 11);
  const pick = <T,>(list: T[]) => list[Math.floor(random() * list.length)];
  const wall = pick(WALLS);
  const trim = pick(["#f6efdd", "#8d4a34", "#3e6b68", "#5a4a40"]);
  const height = floors * FLOOR;
  const front = d / 2;
  kit.solid(0, 0, w, d, height);
  kit.box(w, height, d, "plaster", wall);
  kit.box(w + 0.1, 0.8, d + 0.1, "plaster", trim); // painted dado against splashing mud

  const bays = Math.max(2, Math.round(w / 3.6));
  const bay = w / bays;
  for (let f = 0; f < floors; f++) {
    const y = f * FLOOR;
    if (f > 0) kit.box(w + 0.25, 0.22, d + 0.25, "concrete", "#e3dac6", { y: y - 0.11 });
    for (let b = 0; b < bays; b++) {
      const x = (b + 0.5) * bay - w / 2;
      const cell = Math.floor(random() * 8);
      if (f === 0 && shops) {
        shopFront(kit, x, front, bay - 0.5, seed * 3 + b, random);
      } else if (f === 0 && b === Math.floor(bays / 2)) {
        kit.box(1.35, 2.35, 0.16, "wood", pick(["#c98f5c", "#8fb0a6", "#a65b45"]), { x, y: 0.12, z: front });
        kit.box(1.75, 0.12, 0.9, "concrete", "#d9d0bf", { x, z: front + 0.45 });
        kit.box(2.2, 0.12, 1.2, "zinc", trim, { x, y: 2.6, z: front + 0.55, rx: 0.12 });
      } else {
        windowOn(kit, x, y + 1.05, front, cell);
        if (random() > 0.68) airConditioner(kit, x + 0.1, y + 0.25, front);
      }
      // Back and sides
      kit.at(0, 0, 2, () => windowOn(kit, x, y + 1.05, front, cell + 3));
    }
    for (const turn of [1, 3]) {
      kit.at(0, 0, turn, () => {
        for (const x of [-d / 4, d / 4]) windowOn(kit, x, y + 1.1, w / 2, Math.floor(random() * 8), 1.2, 1.3);
      });
    }
    if (f > 0 && random() > 0.35) balcony(kit, w * 0.72, y, front, trim, random);
  }

  if (floors <= 2) {
    hipRoof(kit, w, d, height, pick(ROOFS));
  } else {
    parapet(kit, w, d, height, trim);
    waterTank(kit, w * 0.22, height, -d * 0.2, random() > 0.5);
    dish(kit, -w * 0.3, height, d * 0.2);
    kit.box(2.6, 2.4, 2.6, "plaster", wall, { x: -w * 0.25, y: height, z: -d * 0.2 });
    // Washing out to dry
    for (let i = 0; i < 5; i++) {
      kit.panel(0.7, 0.9, "cloth", [Math.floor(random() * 4) / 4, 0, 0.25, 1], { x: -w * 0.1 + i * 0.85, y: height + 1.6, z: d * 0.1 });
    }
    kit.box(4.6, 0.02, 0.02, "plain", "#ddd6c6", { x: w * 0.07, y: height + 2.05, z: d * 0.1 });
  }
  if (floors <= 2) dish(kit, w / 2 - 0.4, height * 0.9, front + 0.3);
}

function parapet(kit: Kit, w: number, d: number, y: number, color: string) {
  kit.box(w + 0.3, 0.9, 0.25, "plaster", color, { y, z: d / 2 });
  kit.box(w + 0.3, 0.9, 0.25, "plaster", color, { y, z: -d / 2 });
  kit.box(0.25, 0.9, d, "plaster", color, { x: w / 2, y });
  kit.box(0.25, 0.9, d, "plaster", color, { x: -w / 2, y });
}

function balcony(kit: Kit, w: number, y: number, front: number, color: string, random: () => number) {
  kit.box(w, 0.18, 1.5, "concrete", "#d9d0bf", { y: y - 0.02, z: front + 0.75 });
  kit.box(w, 0.09, 0.12, "paint", color, { y: y + 1.05, z: front + 1.42 });
  const posts = Math.round(w / 0.32);
  for (let i = 0; i <= posts; i++) {
    kit.box(0.07, 0.95, 0.07, "paint", color, { x: (i / posts - 0.5) * (w - 0.1), y: y + 0.12, z: front + 1.42 });
  }
  if (random() > 0.4) {
    kit.panel(1.3, 0.8, "cloth", [Math.floor(random() * 4) / 4, 0, 0.25, 0.7], { x: (random() - 0.5) * w * 0.6, y: y + 0.72, z: front + 1.5 });
  }
}

const SHUTTERS = ["#4f8a86", "#b5553f", "#5b7390", "#c4902e", "#6d7f58"];
const GOODS = ["#d8402c", "#f0932b", "#5f8a3a", "#e9c13b", "#3f78a8", "#f2ead6"];

function shopFront(kit: Kit, x: number, front: number, w: number, n: number, random: () => number) {
  const open = random() > 0.3;
  if (open) {
    kit.box(w, 2.45, 0.1, "plain", "#2a2320", { x, z: front });
    // Stock on shelves and out on the pavement
    for (let s = 0; s < 3; s++) {
      kit.box(w * 0.94, 0.06, 0.4, "wood", "#d3b48c", { x, y: 0.55 + s * 0.62, z: front + 0.2 });
      const items = Math.floor(w / 0.34);
      for (let i = 0; i < items; i++) {
        if (random() < 0.2) continue;
        const h = 0.18 + random() * 0.24;
        kit.box(0.24, h, 0.24, "plain", GOODS[Math.floor(random() * GOODS.length)], { x: x - w * 0.44 + i * 0.34, y: 0.61 + s * 0.62, z: front + 0.22 });
      }
    }
    kit.box(w + 0.3, 0.09, 1.7, "zinc", "#cfd4cf", { x, y: 2.55, z: front + 0.85, rx: 0.16 });
    for (const dx of [-w / 2, w / 2]) kit.box(0.08, 2.4, 0.08, "wood", "#9b7a55", { x: x + dx, z: front + 1.6 });
  } else {
    kit.box(w, 2.45, 0.12, "zinc", SHUTTERS[Math.floor(random() * SHUTTERS.length)], { x, z: front });
  }
  kit.panel(w + 0.1, 0.8, "signs", shopCell(n), { x, y: 2.95, z: front + 0.12 });
}

/** Bare sandcrete blockwork that somebody will finish next year. */
export function unfinished(kit: Kit, w: number, d: number, floors: number) {
  const height = floors * FLOOR;
  kit.solid(0, 0, w, d, height);
  for (let f = 0; f < floors; f++) {
    const y = f * FLOOR;
    const whole = f < floors - 1;
    kit.box(w + 0.4, 0.28, d + 0.4, "concrete", "#cfc6b6", { y: y + FLOOR - 0.28 });
    for (const x of [-w / 2, 0, w / 2]) for (const z of [-d / 2, d / 2]) kit.box(0.4, FLOOR, 0.4, "concrete", "#c5bcac", { x, y, z });
    const wallH = whole ? FLOOR - 0.28 : 1.5;
    for (const z of [-d / 2, d / 2]) for (const side of [-1, 1]) {
      const span = w / 2 - 0.4;
      kit.box(span * 0.32, wallH, 0.24, "blocks", "#ffffff", { x: side * (span * 0.2 + 0.2), y, z });
      kit.box(span * 0.32, wallH, 0.24, "blocks", "#ffffff", { x: side * (span * 0.86 + 0.2), y, z });
      kit.box(span, 1, 0.24, "blocks", "#ffffff", { x: side * (span / 2 + 0.2), y, z });
    }
    for (const x of [-w / 2, w / 2]) kit.box(0.24, wallH, d - 0.4, "blocks", "#ffffff", { x, y });
  }
  for (const x of [-w / 2, 0, w / 2]) for (const z of [-d / 2, d / 2]) for (const [a, b] of [[-0.1, -0.1], [0.1, 0.1], [0.1, -0.1]]) {
    kit.cylinder(0.02, 0.02, 1.5, "plain", "#7a4a30", { x: x + a, y: height, z: z + b, rz: a * 0.5 }, 4);
  }
  for (let i = 0; i < 6; i++) kit.box(0.9, 0.42, 0.42, "blocks", "#ffffff", { x: w / 2 + 1.6 + (i % 2) * 0.95, y: Math.floor(i / 2) * 0.43, z: 1 });
}

/** Glass office tower with a podium, fins and a lit crown. */
export function tower(kit: Kit, w: number, d: number, height: number, seed: number) {
  const random = seeded(seed + 71);
  const tint = ["#ffffff", "#dfeef0", "#f4e6cf", "#cfe0dd"][Math.floor(random() * 4)];
  const stone = ["#e9dfcb", "#c9b79c", "#b9c1c0"][Math.floor(random() * 3)];
  kit.solid(0, 0, w + 2, d + 2, height);
  kit.box(w + 2, 5, d + 2, "concrete", stone);
  kit.box(w + 2.6, 0.5, d + 2.6, "concrete", "#f3ecdc", { y: 5 });
  kit.box(w, height - 5.5, d, "tower", tint, { y: 5.5 });
  for (const x of [-w / 2, w / 2]) for (const z of [-d / 2, d / 2]) kit.box(0.9, height - 5, 0.9, "concrete", stone, { x, y: 5.4, z });
  if (random() > 0.4) {
    const fins = Math.floor(w / 3.2);
    for (let i = 1; i < fins; i++) for (const z of [-d / 2, d / 2]) kit.box(0.24, height - 6, 0.5, "concrete", stone, { x: (i / fins - 0.5) * w, y: 5.5, z });
  }
  for (const turn of [0, 1, 2, 3]) {
    const [across, out] = turn % 2 ? [d, w] : [w, d];
    kit.at(0, 0, turn, () => {
      for (let i = 0; i < 4; i++) {
        const x = ((i + 0.5) / 4 - 0.5) * (across + 1);
        kit.panel(across / 4 - 0.8, 3, "windows", windowCell(i * 3 + turn), { x, y: 2.1, z: out / 2 + 1.03 });
      }
    });
  }
  kit.box(w + 0.6, 1.2, d + 0.6, "concrete", stone, { y: height });
  kit.box(w * 0.6, 3, d * 0.6, "concrete", "#a9a49a", { y: height + 1 });
  kit.cylinder(0.12, 0.2, 9, "plain", "#b8353b", { x: w * 0.15, y: height + 4 }, 6);
  waterTank(kit, -w * 0.38, height + 1, d * 0.3);
}

/** A small petrol generator, the kind on every other doorstep. */
export function generator(kit: Kit, x: number, z: number, y = 0) {
  kit.box(1, 0.08, 0.7, "plain", "#2b2826", { x, y, z });
  kit.box(0.85, 0.42, 0.55, "paint", "#c9402f", { x, y: y + 0.12, z }, 0.06);
  kit.box(0.7, 0.24, 0.5, "paint", "#33302e", { x, y: y + 0.52, z }, 0.08);
  for (const dx of [-0.48, 0.48]) for (const dz of [-0.33, 0.33]) kit.cylinder(0.025, 0.025, 0.85, "plain", "#2b2826", { x: x + dx, y, z: z + dz }, 6);
  for (const dz of [-0.33, 0.33]) kit.box(1, 0.05, 0.05, "plain", "#2b2826", { x, y: y + 0.85, z: z + dz });
}

/** The feeder pillar that holds each district's switch. */
export function feederPillar(kit: Kit) {
  kit.solid(0, 0, 2.2, 1.2, 2.3);
  kit.box(2.6, 0.3, 1.6, "concrete", "#c9c0b0");
  kit.box(2, 1.9, 1, "paint", "#5f8a86", { y: 0.3 }, 0.05);
  kit.box(2.2, 0.12, 1.2, "paint", "#456764", { y: 2.18 });
  kit.box(0.88, 1.5, 0.05, "paint", "#79a29d", { x: -0.48, y: 0.5, z: 0.51 });
  kit.box(0.88, 1.5, 0.05, "paint", "#79a29d", { x: 0.48, y: 0.5, z: 0.51 });
  kit.box(0.5, 0.42, 0.04, "paint", "#f4a91c", { x: -0.48, y: 1.2, z: 0.54 });
  kit.box(0.16, 0.34, 0.2, "paint", "#b8353b", { x: 0.2, y: 1, z: 0.6 });
  for (let i = 0; i < 5; i++) kit.box(0.6, 0.04, 0.04, "plain", "#2f4644", { x: 0.48, y: 0.6 + i * 0.09, z: 0.54 });
}

/** A counter with a big painted board, for the places a delivery goes. */
export function desk(kit: Kit, n: number, color: string) {
  kit.solid(0, 0, 3, 1.1, 1.1);
  kit.box(3, 1.05, 0.9, "wood", "#c9a27a", { y: 0.1 });
  kit.box(3.2, 0.09, 1.1, "wood", "#ffffff", { y: 1.15 });
  kit.box(3, 0.5, 0.04, "paint", color, { y: 0.4, z: 0.47 });
  for (const x of [-1.5, 1.5]) kit.box(0.1, 3.4, 0.1, "wood", "#d9b98f", { x, y: 0.1, z: -0.4 });
  kit.box(3.5, 0.98, 0.08, "wood", color, { y: 2.55, z: -0.36 });
  kit.panel(3.4, 0.85, "signs", deskCell(n), { y: 3.04, z: -0.3 });
}

/** A roadside kiosk or container shop. */
export function kiosk(kit: Kit, seed: number) {
  const random = seeded(seed + 5);
  const color = SHUTTERS[Math.floor(random() * SHUTTERS.length)];
  kit.solid(0, 0, 3.2, 2.4, 2.7);
  kit.box(3.2, 2.5, 2.3, "zinc", color, { y: 0.1 });
  kit.box(2.3, 1.1, 0.06, "plain", "#241f1c", { y: 1.1, z: 1.14 });
  kit.box(2.5, 0.08, 0.6, "wood", "#d9b98f", { y: 1.02, z: 1.4 });
  kit.box(2.6, 0.06, 1.1, "zinc", color, { y: 2.3, z: 1.65, rx: 0.3 });
  for (let i = 0; i < 7; i++) kit.box(0.22, 0.22 + random() * 0.2, 0.2, "plain", GOODS[Math.floor(random() * GOODS.length)], { x: -1 + i * 0.33, y: 1.1, z: 1.35 });
  kit.box(3.5, 0.1, 2.7, "zinc", "#c9cec9", { y: 2.62, rx: 0.05 });
  kit.panel(3, 0.62, "signs", shopCell(seed), { y: 2.95, z: 1.2 });
}
