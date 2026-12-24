import type { Point } from "./config";

// The city plan. x runs east, z runs south, in metres.

export type District = "home" | "market" | "press" | "hub" | "office" | "cinema" | "beach";
export const DISTRICTS: District[] = ["home", "market", "press", "hub", "office", "cinema", "beach"];

export interface Rect extends Point {
  hw: number;
  hd: number;
}

export const ROAD_WIDTH = 10;
export const BLOCK_HALF = 25; // blocks sit between roads 60 m apart
export const KERB_HEIGHT = 0.14;

const MAINLAND_X = [-190, -130, -70, -10, 50];
const MAINLAND_Z = [-120, -60, 0, 60, 120];
const ISLAND_X = [200, 260, 320];
const ISLAND_Z = [-60, 0, 60];

export const MAINLAND: Rect = { x: -70, z: 0, hw: 142, hd: 142 };
export const ISLAND: Rect = { x: 265, z: 19, hw: 87, hd: 101 };
export const BEACH: Rect = { x: 265, z: 95, hw: 87, hd: 25 };
export const BRIDGE = { x: 125, z: 0, hw: 55, hd: 7, rise: 6.5 };
export const JETTY: Rect = { x: -100, z: 164, hw: 2.2, hd: 24 };

/** Everywhere there is ground underfoot. Areas overlap well inland, so their seams can be crossed. */
export const LAND: (Rect & { walkOnly?: boolean })[] = [
  MAINLAND,
  ISLAND,
  { x: BRIDGE.x, z: BRIDGE.z, hw: BRIDGE.hw + 15, hd: BRIDGE.hd },
  { x: JETTY.x, z: 159, hw: JETTY.hw, hd: 29, walkOnly: true },
  { x: -100, z: 186, hw: 26, hd: 2.2, walkOnly: true },
];

export interface Road {
  axis: "x" | "z";
  /** The fixed coordinate. */
  at: number;
  from: number;
  to: number;
}

const grid = (xs: number[], zs: number[]): Road[] => [
  ...zs.map((at): Road => ({ axis: "x", at, from: xs[0], to: xs[xs.length - 1] })),
  ...xs.map((at): Road => ({ axis: "z", at, from: zs[0], to: zs[zs.length - 1] })),
];
export const ROADS: Road[] = [...grid(MAINLAND_X, MAINLAND_Z), ...grid(ISLAND_X, ISLAND_Z)];
export const BRIDGE_ROAD: Road = { axis: "x", at: 0, from: 50, to: 200 };

/** Junctions and which others each one connects to, for traffic. */
export const JUNCTIONS: (Point & { next: number[] })[] = [];
for (const [xs, zs] of [[MAINLAND_X, MAINLAND_Z], [ISLAND_X, ISLAND_Z]]) {
  const start = JUNCTIONS.length;
  zs.forEach((z, j) =>
    xs.forEach((x, i) => {
      const next: number[] = [];
      const id = (a: number, b: number) => start + b * xs.length + a;
      if (i > 0) next.push(id(i - 1, j));
      if (i < xs.length - 1) next.push(id(i + 1, j));
      if (j > 0) next.push(id(i, j - 1));
      if (j < zs.length - 1) next.push(id(i, j + 1));
      JUNCTIONS.push({ x, z, next });
    })
  );
}
const west = JUNCTIONS.findIndex((j) => j.x === 50 && j.z === 0);
const east = JUNCTIONS.findIndex((j) => j.x === 200 && j.z === 0);
JUNCTIONS[west].next.push(east);
JUNCTIONS[east].next.push(west);

export type BlockUse =
  | "press" | "homes" | "park" | "market" | "hub" | "cinema" | "compound" | "motorpark" | "shops" | "towers" | "office";

export interface Block extends Point {
  use: BlockUse;
  district: District;
}

const block = (x: number, z: number, use: BlockUse, district: District): Block => ({ x, z, use, district });
export const BLOCKS: Block[] = [
  block(-160, -90, "press", "press"),
  block(-100, -90, "homes", "press"),
  block(-40, -90, "homes", "hub"),
  block(20, -90, "park", "cinema"),
  block(-160, -30, "homes", "market"),
  block(-100, -30, "market", "market"),
  block(-40, -30, "hub", "hub"),
  block(20, -30, "cinema", "cinema"),
  block(-160, 30, "homes", "home"),
  block(-100, 30, "compound", "home"),
  block(-40, 30, "motorpark", "home"),
  block(20, 30, "shops", "cinema"),
  block(-160, 90, "homes", "home"),
  block(-100, 90, "shops", "home"),
  block(-40, 90, "homes", "hub"),
  block(20, 90, "homes", "cinema"),
  block(230, -30, "office", "office"),
  block(290, -30, "towers", "office"),
  block(230, 30, "towers", "office"),
  block(290, 30, "towers", "office"),
];

export function districtAt(x: number, z: number): District {
  if (x > 178 && z > 66) return "beach";
  if (x > 72) return "office";
  const near = BLOCKS.reduce((a, b) => (Math.hypot(b.x - x, b.z - z) < Math.hypot(a.x - x, a.z - z) ? b : a));
  return near.district;
}

export const bridgeHeight = (x: number) => {
  const t = (x - (BRIDGE.x - BRIDGE.hw)) / (BRIDGE.hw * 2);
  return t <= 0 || t >= 1 ? 0 : Math.sin(t * Math.PI) ** 2 * BRIDGE.rise;
};

export function groundHeight(x: number, z: number) {
  if (x > BRIDGE.x - BRIDGE.hw && x < BRIDGE.x + BRIDGE.hw && Math.abs(z) < BRIDGE.hd + 1) return bridgeHeight(x);
  if (z > MAINLAND.z + MAINLAND.hd) return 0.1;
  return BLOCKS.some((b) => Math.abs(x - b.x) < BLOCK_HALF && Math.abs(z - b.z) < BLOCK_HALF) ? KERB_HEIGHT : 0;
}

export type Surface = "dirt" | "paving" | "road" | "grass" | "sand" | "wood";
const GROUND: Partial<Record<BlockUse, Surface>> = {
  press: "grass", park: "grass", hub: "paving", cinema: "paving", towers: "paving", office: "paving", motorpark: "road",
};

/** What is underfoot, for footsteps. */
export function surfaceAt(x: number, z: number): Surface {
  if (z > MAINLAND.z + MAINLAND.hd && x < 0) return "wood";
  if (x > ISLAND.x - ISLAND.hw && z > BEACH.z - BEACH.hd) return "sand";
  const block = BLOCKS.find((b) => Math.abs(x - b.x) < BLOCK_HALF && Math.abs(z - b.z) < BLOCK_HALF);
  if (block) {
    const pavement = Math.max(Math.abs(x - block.x), Math.abs(z - block.z)) > BLOCK_HALF - 3;
    return pavement ? "paving" : GROUND[block.use] ?? "dirt";
  }
  const road = [...ROADS, BRIDGE_ROAD].some((r) => Math.abs((r.axis === "x" ? z : x) - r.at) < ROAD_WIDTH / 2);
  return road ? "road" : "dirt";
}

/** Metres to the nearest water. */
export function shoreDistance(x: number, z: number) {
  if (z > MAINLAND.z + MAINLAND.hd || (x > BRIDGE.x - BRIDGE.hw && x < BRIDGE.x + BRIDGE.hw)) return 0;
  const land = x < BRIDGE.x ? MAINLAND : ISLAND;
  return Math.max(0, Math.min(land.hw - Math.abs(x - land.x), land.hd - Math.abs(z - land.z)));
}

/** Walls along every edge where land meets water. Wheels are kept off the walkways, feet are not. */
export function shoreline(onFoot: boolean): Rect[] {
  const land = LAND.filter((l) => onFoot || !l.walkOnly);
  const isLand = (x: number, z: number) => land.some((l) => Math.abs(x - l.x) < l.hw && Math.abs(z - l.z) < l.hd);
  const thick = 0.5; // m, half the wall
  const walls: Rect[] = [];
  for (const { x, z, hw, hd } of land) {
    for (const side of [-1, 1]) {
      for (const alongX of [true, false]) {
        const [middle, half, edge] = alongX ? [x, hw, z + side * hd] : [z, hd, x + side * hw];
        const wet = (at: number) => (alongX ? !isLand(at, edge + side * 0.05) : !isLand(edge + side * 0.05, at));
        const steps = Math.ceil(half * 4); // half a metre each
        const size = (half * 2) / steps;
        let start: number | null = null;
        for (let i = 0; i <= steps; i++) {
          const isWet = i < steps && wet(middle - half + (i + 0.5) * size);
          if (isWet && start === null) start = i;
          if (isWet || start === null) continue;
          const at = middle - half + ((start + i) / 2) * size;
          const long = ((i - start) * size) / 2;
          const out = edge + side * thick;
          walls.push(alongX ? { x: at, z: out, hw: long, hd: thick } : { x: out, z: at, hw: thick, hd: long });
          start = null;
        }
      }
    }
  }
  return walls;
}
