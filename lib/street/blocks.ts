import * as THREE from "three";
import { POZA_DATA } from "@/lib/constants";
import type { Planting } from "./nature";
import { generator, house, kiosk, seeded, tower, unfinished } from "./buildings";
import { PALETTE, type Point } from "./config";
import type { Kit } from "./kit";
import { BLOCK_HALF, KERB_HEIGHT, type Block, type BlockUse } from "./map";
import type { MaterialKey } from "./materials";
import { signCell, type SignId } from "./signs";

const Y = KERB_HEIGHT;

const GROUND: Record<BlockUse, [MaterialKey, string]> = {
  press: ["grass", "#ffffff"],
  homes: ["laterite", "#ffffff"],
  park: ["grass", "#ffffff"],
  market: ["laterite", "#f3e2d4"],
  hub: ["pavers", "#e9e2d8"],
  cinema: ["pavers", "#f2d9c4"],
  compound: ["laterite", "#ffffff"],
  motorpark: ["asphalt", "#d9cfc6"],
  shops: ["laterite", "#ffffff"],
  towers: ["pavers", "#dfe3e2"],
  office: ["pavers", "#dfe3e2"],
};

const signBoard = (kit: Kit, id: SignId, w: number, at: { x?: number; y: number; z: number }) => {
  kit.box(w + 0.3, w / 4 + 0.3, 0.2, "wood", "#6b4a30", { ...at, y: at.y - w / 8 - 0.15, z: at.z - 0.13 });
  kit.panel(w, w / 4, "signs", signCell(id), at);
};

export const PARK_PITCH = { x: 20, z: -90, hw: 17, hd: 9 };
export const CINEMA_SCREEN = { x: 20, z: -46, y: 8, w: 24, h: 12.6 };
export const STAGE = { x: 262, z: 100 };

export function buildBlock(kit: Kit, block: Block, index: number, planting: Planting) {
  const random = seeded(index + 3);
  const [ground, tint] = GROUND[block.use];
  const inner = BLOCK_HALF - 3;
  kit.at(block.x, block.z, 0, () => {
    kit.box(BLOCK_HALF * 2, Y, BLOCK_HALF * 2, "pavers", "#d8d0c6");
    kit.box(inner * 2, 0.02, inner * 2, ground, tint, { y: Y });
    BUILDERS[block.use](kit, index, random, planting, block);
  });
}

type BlockBuilder = (kit: Kit, seed: number, random: () => number, planting: Planting, at: Point) => void;

/** Houses facing the roads around a shared yard. */
const homes: BlockBuilder = (kit, seed, random, planting, at) => perimeter(kit, seed, random, planting, at, false);
const shops: BlockBuilder = (kit, seed, random, planting, at) => perimeter(kit, seed, random, planting, at, true);

function perimeter(kit: Kit, seed: number, random: () => number, planting: Planting, at: Point, trading: boolean) {
  let n = seed * 20;
  const plot = (x: number, z: number, turn: number, w: number) =>
    kit.at(x, z, turn, () => {
      n += 1;
      if (random() > 0.9) unfinished(kit, w - 1, 10, 2 + Math.floor(random() * 2));
      else house(kit, { w: w - random() * 1.6, d: 10 + random() * 1.5, floors: 1 + Math.floor(random() * (trading ? 3.4 : 3)), seed: n, shops: trading || random() > 0.62 });
    });
  for (const x of [-14.5, 0, 14.5]) {
    plot(x, 14, 0, 13.4);
    plot(x, -14, 2, 13.4);
  }
  plot(-15.5, 0, 3, 11.4);
  plot(15.5, 0, 1, 11.4);
  // The yard: tree, tank stand, laundry, a gen
  planting.trees.push({ x: at.x + (random() - 0.5) * 6, z: at.z + (random() - 0.5) * 5, s: 0.85 + random() * 0.5 });
  generator(kit, 5 + random() * 2, 4, Y);
  washingLine(kit, -4, -3.4, random);
  if (random() > 0.4) kit.at(-21.2, 21.3, 0, () => kiosk(kit, seed));
  tyres(kit, 21.6, -20.6);
}

function washingLine(kit: Kit, x: number, z: number, random: () => number) {
  for (const dx of [-3, 3]) kit.cylinder(0.05, 0.05, 2.1, "wood", "#9b7a55", { x: x + dx, y: Y, z }, 6);
  kit.box(6, 0.02, 0.02, "plain", "#ddd6c6", { x, y: 2.1, z });
  for (let i = 0; i < 6; i++) {
    const h = 0.7 + random() * 0.5;
    kit.panel(0.75, h, "cloth", [Math.floor(random() * 4) / 4, 0, 0.25, 1], { x: x - 2.4 + i * 0.95, y: 2.1 - h / 2, z });
  }
}

function tyres(kit: Kit, x: number, z: number) {
  for (let i = 0; i < 4; i++) {
    kit.add(new THREE.TorusGeometry(0.36, 0.14, 8, 16).rotateX(Math.PI / 2), "plain", "#23201f", { x, y: Y + 0.14 + i * 0.27, z });
  }
}

const BUILDERS: Record<BlockUse, BlockBuilder> = {
  homes,
  shops,

  compound(kit, _seed, random, planting, at) {
    // Poza's place: gate in the south wall, house at the back, gen by the steps
    kit.at(-3, 2, 0, () => house(kit, { w: 17, d: 11, floors: 2, seed: 4 }));
    kit.at(15, -12, 1, () => house(kit, { w: 14, d: 10, floors: 3, seed: 19, shops: true }));
    kit.at(-15, -14, 2, () => house(kit, { w: 14, d: 10, floors: 2, seed: 27, shops: true }));
    kit.at(0, -14, 2, () => house(kit, { w: 11, d: 9, floors: 1, seed: 31, shops: true }));
    for (const [x, w] of [[-14.5, 13], [15.5, 11]]) {
      kit.box(w, 1.9, 0.3, "blocks", "#ffffff", { x, y: Y, z: 19.5 });
      kit.box(w + 0.1, 0.14, 0.5, "concrete", "#e8e0d0", { x, y: Y + 1.9, z: 19.5 });
      kit.solid(x, 19.5, w, 0.4, 2);
    }
    for (const x of [-7.6, 9.6]) {
      kit.box(0.8, 2.6, 0.8, "plaster", "#f3cf74", { x, y: Y, z: 19.5 });
      kit.box(1, 0.16, 1, "concrete", "#e8e0d0", { x, y: Y + 2.6, z: 19.5 });
      kit.solid(x, 19.5, 0.8, 0.8, 2.6);
    }
    for (const side of [-1, 1]) {
      kit.box(0.1, 2.2, 3.4, "paint", "#3e6b68", { x: side * 8.4 + 1, y: Y, z: 17.6 });
      for (let i = 0; i < 9; i++) kit.box(0.14, 2, 0.08, "paint", "#79a29d", { x: side * 8.4 + 1, y: Y + 0.1, z: 16.1 + i * 0.38 });
    }
    generator(kit, 13, 10, Y);
    washingLine(kit, -14, 11, random);
    planting.trees.push({ x: at.x + 18, z: at.z + 14, s: 1.25 });
    planting.palms.push({ x: at.x - 19, z: at.z + 16, s: 1 });
    // Plastic chairs and a table under the mango tree
    kit.cylinder(0.6, 0.6, 0.06, "plain", "#f4f0e4", { x: 16, y: Y + 0.75, z: 15.5 });
    kit.cylinder(0.08, 0.3, 0.75, "plain", "#f4f0e4", { x: 16, y: Y, z: 15.5 });
    for (const [x, z, ry] of [[14.6, 15.5, 1.5], [16.2, 17.1, 3.1], [17.4, 15, -1.6]]) chair(kit, x, z, ry, "#b8353b");
  },

  motorpark(kit, seed, random, planting, at) {
    signBoard(kit, "motorpark", 9, { x: -8, y: 5.4, z: 20.6 });
    for (const x of [-12, -4]) kit.cylinder(0.12, 0.14, 4.4, "plain", "#5b534c", { x, y: Y, z: 20.3 });
    // Filling station
    kit.box(13, 0.7, 9, "paint", "#b8353b", { x: 14, y: 4.6, z: 12 });
    kit.box(13.1, 0.24, 9.1, "paint", "#f6ead2", { x: 14, y: 4.82, z: 12 });
    kit.panel(5, 1.25, "signs", signCell("fuel"), { x: 14, y: 6, z: 16.4 });
    for (const x of [9.5, 18.5]) {
      kit.box(0.5, 4.5, 0.5, "concrete", "#efe7d8", { x, y: Y, z: 12 });
      kit.box(1.6, 0.2, 4.4, "concrete", "#d9d0bf", { x, y: Y, z: 12 });
      for (const z of [10.8, 13.2]) {
        kit.box(0.9, 1.7, 0.6, "paint", "#f6ead2", { x, y: Y + 0.2, z }, 0.06);
        kit.box(0.7, 0.5, 0.64, "plain", "#26333b", { x, y: Y + 1.2, z });
        kit.box(0.92, 0.3, 0.62, "paint", "#b8353b", { x, y: Y + 0.3, z });
      }
      kit.solid(x, 12, 1.6, 4.4, 2);
    }
    kit.at(13, -13, 0, () => house(kit, { w: 14, d: 9, floors: 2, seed: seed + 90, shops: true }));
    // Waiting sheds with benches
    for (const z of [-15, -4]) {
      kit.box(17, 0.12, 5, "zinc", "#c5ccc7", { x: -11, y: 3.2, z, rx: 0.06 });
      for (const x of [-19, -11, -3]) for (const dz of [-2, 2]) kit.cylinder(0.08, 0.08, 3.2, "plain", PALETTE.danfo, { x, y: Y, z: z + dz }, 8);
      kit.box(14, 0.12, 0.6, "wood", "#ffffff", { x: -11, y: 0.7, z: z - 1 });
      kit.solid(-11, z - 1, 14, 0.6, 0.8);
    }
    for (let i = 0; i < 3; i++) kit.at(-19 + i * 4.4, 9, 0, () => umbrellaStall(kit, seed + i, random));
    planting.palms.push({ x: at.x - 21, z: at.z + 19, s: 1.1 }, { x: at.x + 21, z: at.z - 21, s: 0.95 });
  },

  market(kit, seed, random, planting, at) {
    // Gateway on the main road, then a stall for each skill group and rows of traders
    for (const x of [-7.4, 7.4]) {
      kit.box(1, 6, 1, "plaster", "#d9886a", { x, y: Y, z: 22.4 });
      kit.solid(x, 22.4, 1, 1, 6);
    }
    kit.box(16.4, 0.5, 1.2, "plaster", "#d9886a", { y: 5.6, z: 22.4 });
    signBoard(kit, "market", 11, { y: 4.3, z: 23 });
    POZA_DATA.technical_skills.forEach((group, i) => {
      kit.at((i - 2) * 8.4, 8 - (i % 2) * 1.6, 0, () => {
        umbrellaStall(kit, i, random, group.skill_list.length);
      });
    });
    for (let row = 0; row < 3; row++) {
      for (let i = 0; i < 6; i++) {
        const x = -18.4 + i * 7.2 + (row % 2) * 1.8;
        if (random() > 0.86 || x > 19.5) continue;
        kit.at(x, -2.2 - row * 6.4, row % 2 ? 2 : 0, () => (random() > 0.42 ? umbrellaStall(kit, seed + i * 3 + row, random) : tableStall(kit, random)));
      }
    }
    for (const x of [-16, 0, 16]) kit.at(x, -20, 2, () => kiosk(kit, seed + x));
    planting.trees.push({ x: at.x - 20.4, z: at.z + 17, s: 1.1 }, { x: at.x + 20.4, z: at.z - 14, s: 0.9 });
  },

  hub(kit, seed, _random, planting, at) {
    // Converted warehouse with a painted front
    kit.solid(0, -4, 32, 20, 8);
    kit.box(32, 7.4, 20, "blocks", "#f0e6da", { y: Y, z: -4 });
    kit.box(32.2, 7.4, 0.3, "plaster", "#1f6f86", { y: Y, z: 6.05 });
    for (let i = 0; i < 9; i++) {
      kit.box(1.1, 9.6, 0.05, "paint", i % 2 ? PALETTE.danfo : "#e9785a", { x: -11.5 + i * 0.9, y: 0, z: 6.23, rz: -0.6 });
    }
    kit.box(12, 9, 0.12, "plaster", "#1f6f86", { x: -20.6, y: -4, z: 6.21, rz: 0 });
    for (const side of [1, -1]) kit.box(33.4, 0.12, 11.2, "zinc", "#c2c9c5", { y: 8.7, z: -4 + side * 5.2, rx: side * 0.22 });
    kit.box(32, 1.2, 14, "blocks", "#f0e6da", { y: 7.4, z: -4 });
    for (const x of [2.5, 7.5, 12.5]) kit.panel(3.6, 2.7, "windows", [0.25, 0, 0.25, 0.5], { x, y: 5.4, z: 6.25 });
    kit.box(5, 3.6, 0.1, "plain", "#22363b", { x: 5, y: Y, z: 6.25 });
    for (const x of [3.8, 6.2]) kit.box(2.1, 3.2, 0.06, "windows", "#cfe6e6", { x, y: Y + 0.1, z: 6.32 });
    kit.box(7, 0.16, 2.6, "zinc", PALETTE.danfo, { x: 5, y: 3.9, z: 7.4, rx: 0.1 });
    signBoard(kit, "hub", 9, { x: -9, y: 6.6, z: 6.6 });
    // Outdoor desks: laptops on cable reels
    for (const [x, z] of [[-13, 12], [-6, 13.5], [13, 12]]) {
      kit.cylinder(1, 1, 0.1, "wood", "#ffffff", { x, y: Y + 0.85, z }, 20);
      kit.cylinder(0.45, 0.45, 0.8, "wood", "#e0c39d", { x, y: Y, z });
      kit.box(0.6, 0.03, 0.42, "plain", "#c5c8c8", { x, y: Y + 0.96, z });
      kit.box(0.6, 0.4, 0.03, "plain", "#2b3134", { x, y: Y + 0.98, z: z - 0.24, rx: -0.25 });
      chair(kit, x + 1.5, z, -1.5, PALETTE.teal);
      chair(kit, x - 1.5, z, 1.5, PALETTE.danfo);
      kit.solid(x, z, 1.8, 1.8, 1);
    }
    kit.at(16, -19, 2, () => kiosk(kit, seed + 40));
    kit.at(-13, -18.5, 2, () => house(kit, { w: 12, d: 6, floors: 1, seed: seed + 60, shops: true }));
    planting.trees.push({ x: at.x + 19, z: at.z + 17, s: 1 }, { x: at.x - 20, z: at.z - 8, s: 1.1 });
  },

  cinema(kit, seed, random, planting) {
    const { w, h } = CINEMA_SCREEN;
    kit.box(w + 2, h + 2, 1.2, "plaster", "#8d3b3b", { y: 1.2, z: -17 });
    kit.solid(0, -17, w + 2, 1.6, h + 3);
    for (const x of [-w / 2 - 0.4, w / 2 + 0.4]) kit.box(1.2, h + 4, 1.8, "concrete", "#efe2c2", { x, y: Y, z: -17 });
    for (let i = 0; i < 5; i++) kit.box(w + 4 - i * 4, 0.7, 1.4, "plaster", i % 2 ? PALETTE.danfo : "#b8353b", { y: h + 3 + i * 0.7, z: -17 });
    signBoard(kit, "cinema", 10, { y: 4.6, z: 20.6 });
    for (const x of [-5.6, 5.6]) {
      kit.box(0.9, 6.4, 0.9, "plaster", "#8d3b3b", { x, y: Y, z: 20 });
      kit.solid(x, 20, 0.9, 0.9, 6);
    }
    kit.box(12.6, 0.5, 1.2, "plaster", PALETTE.danfo, { y: 6.2, z: 20 });
    const colors = ["#f4f0e4", PALETTE.teal, PALETTE.brick, PALETTE.danfo];
    for (let row = 0; row < 5; row++) {
      for (let i = 0; i < 12; i++) {
        if (i === 5 || i === 6 || random() > 0.93) continue;
        chair(kit, -9.4 + i * 1.7, -5 + row * 2.6, Math.PI + (random() - 0.5) * 0.3, colors[Math.floor(random() * 4)]);
      }
      for (const side of [-1, 1]) kit.solid(side * 6, -5 + row * 2.6, 7.4, 0.7, 0.9);
    }
    // Projection booth
    kit.box(3.6, 3.2, 3, "plaster", "#f3cf74", { x: 16, y: Y, z: 13 });
    kit.box(4, 0.14, 3.6, "zinc", "#c5ccc7", { x: 16, y: 3.4, z: 13 });
    kit.box(0.7, 0.5, 0.2, "plain", "#17130f", { x: 16, y: 2, z: 11.45 });
    kit.solid(16, 13, 3.6, 3, 3.3);
    kit.at(-17, 13, 0, () => umbrellaStall(kit, seed, random));
    for (const x of [-20.5, 20.5]) for (const z of [-14, -4, 6]) planting.palms.push({ x: 20 + x, z: -30 + z, s: 0.9 + random() * 0.3 });
  },

  press(kit, seed, random, planting, at) {
    // Gate arch on the road
    for (const x of [-9, 9]) {
      kit.box(1.8, 6.6, 1.8, "plaster", "#efe2c2", { x, y: Y, z: 21.5 });
      kit.box(2.1, 0.4, 2.1, "plaster", "#3f7a45", { x, y: 6.7, z: 21.5 });
      kit.box(2, 0.9, 2, "plaster", "#3f7a45", { x, y: Y, z: 21.5 });
      kit.solid(x, 21.5, 1.8, 1.8, 6.6);
      kit.box(11, 1.4, 0.3, "blocks", "#ffffff", { x: x + Math.sign(x) * 6.6, y: Y, z: 21.5 });
      kit.solid(x + Math.sign(x) * 6.6, 21.5, 11, 0.4, 1.5);
    }
    kit.box(20, 3, 1.1, "plaster", "#efe2c2", { y: 7, z: 21.5 });
    kit.box(20.6, 0.3, 1.5, "plaster", "#3f7a45", { y: 10, z: 21.5 });
    kit.panel(11, 2.75, "signs", signCell("press"), { y: 8.5, z: 22.08 });
    // PressFeed's offices: long, deep verandas, concrete sun breakers
    kit.solid(0, -15, 38, 9, 10.5);
    kit.box(38, 10.4, 8, "plaster", "#f2ead6", { y: Y, z: -15.6 });
    for (let f = 0; f < 3; f++) {
      kit.box(39, 0.3, 11, "concrete", "#e3dac6", { y: 3.2 + f * 3.4, z: -14.4 });
      if (f) kit.box(39, 0.9, 0.2, "plaster", "#3f7a45", { y: f * 3.4 + 0.2, z: -9 });
      for (let i = 0; i < 12; i++) kit.panel(2.2, 1.6, "windows", [((i + f) % 4) / 4, 0.5, 0.25, 0.5], { x: -17.4 + i * 3.16, y: f * 3.4 + 1.9, z: -11.55 });
    }
    for (let i = 0; i <= 13; i++) kit.box(0.4, 10.4, 0.7, "concrete", "#efe7d8", { x: -19 + i * 2.92, y: Y, z: -9 });
    // The goats' garden: a ring fence with its gap on the east side
    for (let i = 0; i < 40; i++) {
      const a = (i / 40) * Math.PI * 2;
      if (Math.abs(Math.sin(a - Math.PI / 2)) > 2) continue;
      const x = -12 + Math.cos(a) * 8;
      const z = 8 + Math.sin(a) * 8;
      const gap = Math.cos(a) > 0.78;
      if (gap) continue;
      kit.box(0.16, 1.1, 0.16, "wood", "#ffffff", { x, y: Y, z });
      kit.box(1.32, 0.12, 0.06, "wood", "#ffffff", { x, y: Y + 0.45, z, ry: -a + Math.PI / 2 });
      kit.box(1.32, 0.12, 0.06, "wood", "#ffffff", { x, y: Y + 0.85, z, ry: -a + Math.PI / 2 });
      kit.solid(x, z, 1, 1, 1.1);
    }
    kit.panel(3.2, 0.8, "signs", signCell("goats"), { x: -2.4, y: 1.7, z: 14.6 });
    for (const dx of [-1.4, 1.4]) kit.cylinder(0.05, 0.05, 1.6, "wood", "#ffffff", { x: -2.4 + dx, y: Y, z: 14.5 }, 6);
    for (let i = 0; i < 7; i++) planting.shrubs.push({ x: at.x - 17 + random() * 9, z: at.z + 3.5 + random() * 9, s: 0.5 + random() * 0.5 });
    kit.box(4.4, 0.03, 30, "pavers", "#e9d9c6", { y: Y + 0.02, z: 7 });
    planting.trees.push(
      { x: at.x + 9, z: at.z + 2, s: 1.3 }, { x: at.x + 18, z: at.z + 12, s: 1.1 }, { x: at.x + 17, z: at.z - 3, s: 1 }, { x: at.x - 19.6, z: at.z - 5, s: 1 }
    );
    kit.box(3, 0.12, 0.7, "concrete", "#e3dac6", { x: 11, y: 0.6, z: 13 });
    for (const dx of [-1.1, 1.1]) kit.box(0.3, 0.5, 0.6, "concrete", "#d3c9b6", { x: 11 + dx, y: Y, z: 13 });
    kit.solid(11, 13, 3, 0.7, 0.7);
    void seed;
  },

  park(kit, _seed, random, planting, at) {
    const line = (w: number, d: number, x: number, z: number) => kit.box(w, 0.02, d, "plain", "#f3ecd8", { x, y: Y + 0.025, z });
    const { hw, hd } = PARK_PITCH;
    kit.box(hw * 2 + 2, 0.02, hd * 2 + 2, "grass", "#e6f0c8", { y: Y + 0.012 });
    for (const z of [-hd, hd]) line(hw * 2, 0.14, 0, z);
    for (const x of [-hw, 0, hw]) line(0.14, hd * 2, x, 0);
    for (const side of [-1, 1]) {
      for (const z of [-2.4, 2.4]) {
        kit.cylinder(0.08, 0.08, 2.5, "plain", "#f3ecd8", { x: side * hw, y: Y, z }, 8);
        kit.solid(side * hw, z, 0.25, 0.25, 2.4);
      }
      kit.box(0.16, 0.16, 5, "plain", "#f3ecd8", { x: side * hw, y: Y + 2.44 });
      // Net
      for (let i = 0; i <= 12; i++) kit.box(0.03, 2.5, 0.03, "plain", "#e9e4d6", { x: side * (hw + 1.4), y: Y, z: -2.4 + i * 0.4 });
      for (let i = 0; i <= 6; i++) kit.box(0.03, 0.03, 4.8, "plain", "#e9e4d6", { x: side * (hw + 1.4), y: Y + i * 0.41 });
      // Concrete terraces
      for (let s = 0; s < 3; s++) kit.box(24, 0.5, 1.2, "concrete", s % 2 ? "#c9d8c8" : "#e8dcc4", { y: Y + s * 0.5, z: side * (14 + s * 1.2) });
      kit.solid(0, side * 15.4, 24, 4, 1.6);
    }
    for (const x of [-20, -13, 13, 20]) for (const z of [-20, 20]) planting.trees.push({ x: at.x + x, z: at.z + z, s: 0.9 + random() * 0.4 });
  },

  towers(kit, seed, random, planting, at) {
    tower(kit, 17 + random() * 4, 17, 38 + random() * 34, seed);
    kit.at(0, 0, seed % 4, () => {
      kit.at(-15.5, 14.5, 0, () => tower(kit, 9, 9, 16 + random() * 14, seed + 30));
    });
    plaza(kit, planting, at, random);
  },

  office(kit, seed, random, planting, at) {
    tower(kit, 22, 18, 62, seed);
    kit.box(13, 0.4, 5, "concrete", "#f3ecdc", { y: 4.4, z: 12 });
    for (const x of [-5.6, 5.6]) kit.cylinder(0.3, 0.3, 4.3, "concrete", "#f3ecdc", { x, y: Y, z: 13.8 });
    signBoard(kit, "office", 9, { y: 6.4, z: 14.6 });
    plaza(kit, planting, at, random);
  },
};

function plaza(kit: Kit, planting: Planting, at: Point, random: () => number) {
  for (const [x, z] of [[-19, -19], [19, 19], [19, -19]]) {
    kit.box(4, 0.7, 4, "concrete", "#efe7d8", { x, y: Y, z });
    kit.box(3.5, 0.06, 3.5, "grass", "#ffffff", { x, y: Y + 0.68, z });
    kit.solid(x, z, 4, 4, 0.8);
    planting.palms.push({ x: at.x + x, z: at.z + z, s: 1.1 + random() * 0.4 });
  }
}

function chair(kit: Kit, x: number, z: number, ry: number, color: string) {
  const frame = new THREE.Matrix4().makeRotationY(ry);
  const put = (w: number, h: number, d: number, px: number, py: number, pz: number) => {
    const p = new THREE.Vector3(px, py, pz).applyMatrix4(frame);
    kit.box(w, h, d, "plain", color, { x: x + p.x, y: Y + p.y, z: z + p.z, ry });
  };
  put(0.6, 0.07, 0.58, 0, 0.5, 0);
  put(0.6, 0.66, 0.07, 0, 0.55, -0.29);
  for (const dx of [-0.25, 0.25]) for (const dz of [-0.24, 0.24]) put(0.06, 0.5, 0.06, dx, 0, dz);
}

const PRODUCE = ["#d8402c", "#f0932b", "#5f8a3a", "#e9c13b", "#7c3a2a", "#8fae4a"];

function tableStall(kit: Kit, random: () => number) {
  kit.solid(0, 0, 3.2, 1.5, 1);
  kit.box(3.2, 0.09, 1.5, "wood", "#ffffff", { y: Y + 0.85 });
  for (const x of [-1.45, 1.45]) for (const z of [-0.6, 0.6]) kit.box(0.09, 0.85, 0.09, "wood", "#d9b98f", { x, y: Y, z });
  kit.panel(3.2, 0.62, "cloth", [Math.floor(random() * 4) / 4, 0, 0.25, 0.4], { y: Y + 0.58, z: 0.76 });
  // Folded cloth in stacks
  for (let i = 0; i < 5; i++) for (let s = 0; s < 3 + Math.floor(random() * 3); s++) {
    kit.box(0.5, 0.09, 0.7, "plain", PRODUCE[Math.floor(random() * 6)], { x: -1.2 + i * 0.6, y: Y + 0.94 + s * 0.09, z: 0 });
  }
}

function umbrellaStall(kit: Kit, seed: number, random: () => number, items = 9) {
  const colors = [[PALETTE.brick, "#fff4dc"], [PALETTE.teal, "#fff4dc"], [PALETTE.danfo, "#1f6f86"], ["#3f7a45", "#fff4dc"]][Math.abs(seed) % 4];
  kit.umbrella(2.2, 3.2, colors, { y: Y, z: -0.5, ry: random() });
  kit.solid(0, 0, 3.4, 1.5, 1);
  kit.box(3.4, 0.09, 1.5, "wood", "#ffffff", { y: Y + 0.8 });
  kit.box(3.2, 0.8, 1.3, "wood", "#c9a27a", { y: Y });
  // Produce in enamel bowls, heaped the way traders do it
  for (let i = 0; i < Math.min(items, 10); i++) {
    const x = -1.35 + (i % 5) * 0.68;
    const z = -0.32 + Math.floor(i / 5) * 0.66;
    const color = PRODUCE[(i + Math.abs(seed)) % 6];
    kit.cylinder(0.3, 0.2, 0.14, "paint", i % 2 ? "#e9f0f0" : "#5b8fb0", { x, y: Y + 0.89, z }, 12);
    for (const [dx, dy, dz] of [[0.1, 0.13, 0.08], [-0.1, 0.13, 0.07], [0, 0.13, -0.12], [0, 0.27, 0]]) {
      kit.ball(0.11, "plain", color, { x: x + dx, y: Y + 0.95 + dy, z: z + dz }, 7);
    }
  }
  for (let i = 0; i < 3; i++) {
    // Rice sacks beside the table
    kit.box(0.6, 0.85, 0.5, "plaster", "#e9dcc0", { x: 2.1, y: Y + (i === 2 ? 0.8 : 0), z: -0.4 + (i % 2) * 0.6, rz: 0.05 }, 0.16);
  }
}

export function buildBeach(kit: Kit, planting: Planting) {
  const random = seeded(99);
  const { x, z } = STAGE;
  // Launch stage, facing the sea wall road
  kit.box(20, 1.1, 9, "wood", "#ffffff", { x, z: z + 4 });
  kit.box(20.2, 1, 0.12, "plain", PALETTE.ink, { x, y: 0.05, z: z - 0.56 });
  kit.solid(x, z + 4, 20, 9, 1.2);
  for (const dx of [-10, 10]) for (const dz of [0, 8]) {
    for (const o of [-0.25, 0.25]) kit.box(0.1, 8.4, 0.1, "plain", "#c9cccb", { x: x + dx + o, z: z + dz });
    for (let i = 0; i < 12; i++) kit.box(0.7, 0.07, 0.07, "plain", "#c9cccb", { x: x + dx, y: 0.5 + i * 0.68, z: z + dz, rz: i % 2 ? 0.7 : -0.7 });
  }
  for (const dz of [0, 8]) kit.box(20.8, 0.4, 0.4, "plain", "#c9cccb", { x, y: 8.3, z: z + dz });
  kit.at(x, z + 7.6, 2, () => {
    kit.box(19, 6.6, 0.2, "plain", "#241d2b", { y: 1.2 });
    kit.panel(15, 3.75, "signs", signCell("stage"), { y: 5.2, z: 0.14 });
  });
  for (const dx of [-8.4, 8.4]) for (let i = 0; i < 3; i++) kit.box(1.7, 1.5, 1.2, "plain", i % 2 ? "#2b2826" : "#1d1a19", { x: x + dx, y: 1.1 + i * 1.5, z: z + 1 });
  for (let i = 0; i < 13; i++) {
    const px = 190 + i * 12 + random() * 5;
    if (Math.abs(px - x) < 17) continue;
    kit.at(px, 88 + random() * 18, 0, () => {
      kit.umbrella(1.9, 2.5, i % 2 ? ["#fff4dc", PALETTE.teal] : ["#fff4dc", PALETTE.brick], { ry: i });
      for (const dx of [-1, 1]) {
        kit.box(0.7, 0.24, 1.7, "wood", "#ffffff", { x: dx, z: 0.4 });
        kit.box(0.7, 0.1, 0.8, "wood", "#ffffff", { x: dx, y: 0.24, z: -0.7, rx: 0.6 });
      }
    });
  }
  for (let i = 0; i < 26; i++) planting.palms.push({ x: 184 + random() * 162, z: i % 3 ? 73 + random() * 9 : 108 + random() * 8, s: 0.95 + random() * 0.5 });
  planting.palms = planting.palms.filter((p) => !(Math.abs(p.x - x) < 15 && p.z > 68));
  kit.at(216, 82, 2, () => kiosk(kit, 5));
  kit.at(306, 82, 2, () => kiosk(kit, 11));
}

/** Stilt houses over the lagoon, reached by a plank walk. */
export function buildStilts(kit: Kit) {
  const random = seeded(41);
  const plank = (x: number, z: number, w: number, d: number) => {
    const along = w > d;
    const count = Math.floor((along ? w : d) / 0.7);
    for (let i = 0; i < count; i++) {
      const o = (i + 0.5) * 0.7 - (along ? w : d) / 2;
      kit.box(along ? 0.6 : w, 0.1, along ? d : 0.6, "wood", random() > 0.5 ? "#ffffff" : "#d8bd9b", { x: x + (along ? o : 0), y: 0, z: z + (along ? 0 : o) });
      if (i % 5 === 0) for (const s of [-1, 1]) {
        kit.cylinder(0.12, 0.12, 3.6, "bark", "#ffffff", { x: x + (along ? o : (s * w) / 2), y: -3, z: z + (along ? (s * d) / 2 : o) }, 7);
      }
    }
  };
  plank(-100, 164, 4.2, 46);
  plank(-100, 186, 52, 4.2);
  for (const [x, z, turn] of [[-119, 178, 0], [-110, 194, 2], [-90, 194, 2], [-80, 178, 0], [-121, 194.5, 2], [-109.5, 171, 1], [-90, 170, 3]]) {
    kit.at(x, z, turn, () => {
      const color = ["#c98f5c", "#8fb0a6", "#d9b98f", "#b98a6a"][Math.floor(random() * 4)];
      for (const dx of [-2.6, 2.6]) for (const dz of [-2.2, 2.2]) kit.cylinder(0.15, 0.15, 4.4, "bark", "#ffffff", { x: dx, y: -3.2, z: dz }, 7);
      kit.box(7, 0.2, 6.2, "wood", "#ffffff", { y: 0.02 });
      kit.box(5.6, 2.9, 4.4, "wood", color, { y: 0.2 });
      kit.box(1.2, 2.1, 0.1, "wood", "#6b4a30", { x: 1.4, y: 0.2, z: 2.22 });
      kit.panel(1.2, 1.1, "windows", [0.25, 0.5, 0.25, 0.5], { x: -1.2, y: 1.9, z: 2.24 });
      const gable = new THREE.Shape([new THREE.Vector2(-2.2, 0), new THREE.Vector2(2.2, 0), new THREE.Vector2(0, 1.1)]);
      kit.add(new THREE.ExtrudeGeometry(gable, { depth: 5.6, bevelEnabled: false }).translate(0, 0, -2.8).rotateY(Math.PI / 2), "wood", color, { y: 3.1 });
      for (const side of [1, -1]) kit.box(7, 0.08, 3.6, "zinc", "#ffffff", { y: 3.7, z: side * 1.5, rx: side * 0.4 });
      kit.solid(0, 0, 5.8, 4.6, 3.4);
    });
  }
}


