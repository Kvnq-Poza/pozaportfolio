import * as THREE from "three";
import { PROJECTS } from "@/lib/constants";
import { buildBeach, buildBlock, buildStilts, CINEMA_SCREEN } from "./blocks";
import { desk, feederPillar, kiosk, seeded } from "./buildings";
import { PALETTE, SKILL_TOKENS, type Point } from "./config";
import { Kit, type Collider } from "./kit";
import {
  BEACH, BLOCKS, BRIDGE, BRIDGE_ROAD, DISTRICTS, ISLAND, MAINLAND, ROADS, ROAD_WIDTH,
  bridgeHeight, districtAt, groundHeight, type District, type Rect, type Road,
} from "./map";
import { Materials } from "./materials";
import { buildPlants, type Planting } from "./nature";
import type { Quality } from "./quality";
import { signSheet } from "./signs";
import { BOARDS, CHAPTERS, DESKS } from "./story";
import { canvasTexture, fitText, tokenTexture } from "./textures";

interface Lamp extends Point {
  y: number;
  district: District;
}

export interface Screen {
  /** 0 is dark, 1 is fully lit. */
  power: number;
  material: THREE.MeshBasicMaterial;
  show: (projectId: number) => void;
}

export interface City {
  group: THREE.Group;
  materials: Materials;
  colliders: Collider[];
  tokens: Map<string, THREE.Group>;
  /** The street billboards, in the order of BOARDS. */
  boards: Screen[];
  cinema: Screen;
  /** Hidden stand-ins that throw the buildings' shadows. */
  casters: THREE.Object3D[];
  /** Re-applies district power (0 to 1 each) to windows, signs, lamps and screens. */
  light: (power: Record<District, number>, night: number) => void;
  /** Leaves out small things too far away to notice. */
  cull: (from: Point, reachM: number) => void;
  /** Lamps that are on, nearest first, for the few real lights. */
  litLamps: (near: Point, count: number) => Lamp[];
}

const DETAIL_SHADOW_M = 14; // small things further than this throw no shadow

const onRoadGrid = (x: number, z: number) =>
  ROADS.some((r) => {
    const across = r.axis === "x" ? z : x;
    const along = r.axis === "x" ? x : z;
    return Math.abs(across - r.at) < ROAD_WIDTH / 2 + 0.4 && along > r.from - 6 && along < r.to + 6;
  });

export function buildCity(manager: THREE.LoadingManager, font: string, quality: Quality): City {
  const group = new THREE.Group();
  const colliders: Collider[] = [];
  const materials = new Materials(manager, signSheet(font), quality);
  const planting: Planting = { trees: [], palms: [], shrubs: [] };
  const add = (kit: Kit, shadows = true) => {
    const built = kit.build(materials, shadows, true);
    group.add(built);
    return built;
  };

  // Walls and roofs of all blocks on one side of the water share a mesh per material: few, large draws
  const bodies = { mainland: new Kit("home", colliders), island: new Kit("office", colliders) };
  BLOCKS.forEach((block, i) => {
    const kit = new Kit(block.district, colliders, block.x < ISLAND.x - ISLAND.hw ? bodies.mainland : bodies.island);
    buildBlock(kit, block, i, planting);
    add(kit);
  });
  const beach = new Kit("beach", colliders, bodies.island);
  buildBeach(beach, planting);
  add(beach);
  const stilts = new Kit("home", colliders, bodies.mainland);
  buildStilts(stilts);
  add(stilts);
  add(bodies.mainland);
  add(bodies.island);

  // Drawn after everything that stands on it, so hidden ground costs nothing
  for (const ground of add(buildGround(colliders), false).children) ground.renderOrder = 1;
  add(buildBridge(colliders));
  const props = new Kit("home", colliders);
  for (const { switch: at } of CHAPTERS) {
    if (at) props.at(at.x, at.z, at.turn, () => feederPillar(props));
  }
  DESKS.forEach((d, i) => props.at(d.x, d.z, d.turn, () => desk(props, i, d.color)));
  buildRoadside(props);
  add(props);
  group.add(buildPlants(planting, materials, quality.grass));
  add(buildHorizon(), false);
  for (const palm of [...planting.palms, ...planting.trees]) colliders.push({ x: palm.x, z: palm.z, hw: 0.3, hd: 0.3, h: 1 });

  const street = buildLampsAndWires(colliders);
  group.add(street.group);
  const boards = buildBoards(font, colliders, group, materials);
  const cinema = createScreen(font, CINEMA_SCREEN.w, CINEMA_SCREEN.h);
  cinema.mesh.position.set(CINEMA_SCREEN.x, CINEMA_SCREEN.y, CINEMA_SCREEN.z);
  group.add(cinema.mesh);

  const tokens = createTokens(group);
  const details = group.children.flatMap((kit) => kit.children).flatMap((mesh) => {
    const sphere = mesh instanceof THREE.Mesh && mesh.userData.detail === true ? mesh.geometry.boundingSphere : null;
    return sphere ? [{ mesh, at: mesh.position, radius: sphere.radius }] : [];
  });
  const casters = group.children.flatMap((kit) => kit.children).filter((mesh) => mesh.userData.caster === true);
  // Nothing in here moves except the tokens, which update themselves
  group.updateMatrixWorld(true);
  group.matrixWorldAutoUpdate = false;

  return {
    group,
    materials,
    colliders,
    casters,
    tokens,
    boards,
    cinema: cinema.screen,
    light(power, night) {
      DISTRICTS.forEach((d) => materials.light(d, power[d], night));
      street.light(power, night);
      cinema.screen.power = power.cinema;
      for (const screen of [...boards, cinema.screen]) screen.material.color.setScalar(0.07 + screen.power * 0.72);
    },
    cull(from, reachM) {
      for (const { mesh, at, radius } of details) {
        const d = Math.hypot(at.x - from.x, at.z - from.z) - radius;
        mesh.visible = d < reachM;
        mesh.castShadow = d < DETAIL_SHADOW_M;
      }
    },
    litLamps: street.nearest,
  };
}

/* Ground, roads and markings */

function buildGround(colliders: Collider[]) {
  const kit = new Kit("home", colliders);
  const slab = (r: Rect, y: number, material: "laterite" | "sand" | "concrete", color: string) =>
    kit.box(r.hw * 2, 3, r.hd * 2, material, color, { x: r.x, y: y - 3, z: r.z });
  slab(MAINLAND, 0, "laterite", "#ffffff");
  slab({ ...ISLAND, z: ISLAND.z - BEACH.hd, hd: ISLAND.hd - BEACH.hd }, 0, "laterite", "#ead9c8");
  slab(BEACH, -0.01, "sand", "#ffffff");
  // Beach running into the water, and a rock wall round the rest
  kit.box(BEACH.hw * 2, 0.4, 22, "sand", "#f0dcb4", { x: BEACH.x, y: -1.62, z: BEACH.z + BEACH.hd + 9.5, rx: 0.13 });
  kit.box(BEACH.hw * 2, 0.5, 1.4, "concrete", "#ffffff", { x: BEACH.x, y: -0.1, z: BEACH.z - BEACH.hd });
  const random = seeded(21);
  for (const area of [MAINLAND, ISLAND]) {
    const edge = 2 * (area.hw + area.hd) * 2;
    for (let i = 0; i < edge / 2.4; i++) {
      let d = i * 2.4;
      const w = area.hw * 2, h = area.hd * 2;
      const [x, z] = d < w ? [d, 0] : (d -= w) < h ? [w, d] : (d -= h) < w ? [d, h] : [0, d - w];
      if (area === ISLAND && z > h - BEACH.hd * 2) continue;
      if (Math.abs(area.z - area.hd + z) < 11) continue; // the bridge lands here
      const s = 1.2 + random() * 1.5;
      kit.add(new THREE.IcosahedronGeometry(s, 0), "concrete", random() > 0.5 ? "#8f877b" : "#a59c8e", {
        x: area.x - area.hw + x + (random() - 0.5), y: -1.3 + random() * 0.6, z: area.z - area.hd + z + (random() - 0.5), ry: random() * 6, rx: random(),
      });
    }
  }

  const strip = (road: Road, from: number, to: number, w: number, y: number, material: "asphalt" | "plain", color: string, offset = 0) => {
    const mid = (from + to) / 2;
    const length = to - from;
    if (road.axis === "x") kit.box(length, 0.03, w, material, color, { x: mid, y, z: road.at + offset });
    else kit.box(w, 0.03, length, material, color, { x: road.at + offset, y, z: mid });
  };
  for (const road of ROADS) {
    strip(road, road.from - 5, road.to + 5, ROAD_WIDTH, road.axis === "x" ? 0 : 0.002, "asphalt", "#ffffff");
    for (let p = road.from; p < road.to; p += 60) {
      for (let d = 10; d < 50; d += 5) strip(road, p + d, p + d + 2.4, 0.16, 0.012, "plain", "#e8d9b0");
      for (const end of [p + 6.4, p + 53.6]) {
        // Zebra crossing by each junction
        for (let s = -4; s <= 4; s += 1.15) strip(road, end - 1.1, end + 1.1, 0.55, 0.013, "plain", "#ded6c4", s);
      }
    }
  }
  // From the last junction on each side up to the bridge
  strip(BRIDGE_ROAD, 55, BRIDGE.x - BRIDGE.hw, ROAD_WIDTH, 0, "asphalt", "#ffffff");
  strip(BRIDGE_ROAD, BRIDGE.x + BRIDGE.hw, 195, ROAD_WIDTH, 0, "asphalt", "#ffffff");
  return kit;
}

function buildBridge(colliders: Collider[]) {
  const kit = new Kit("office", colliders);
  const { x, hw, hd } = BRIDGE;
  const step = 2.5;
  for (let at = x - hw; at < x + hw; at += step) {
    const a = bridgeHeight(at);
    const b = bridgeHeight(at + step);
    const place = { x: at + step / 2, rz: Math.atan2(b - a, step) };
    const y = (a + b) / 2;
    kit.box(step + 0.12, 0.7, hd * 2 + 1.6, "concrete", "#e9e2d4", { ...place, y: y - 0.72 });
    kit.box(step + 0.12, 0.04, ROAD_WIDTH, "asphalt", "#ffffff", { ...place, y: y - 0.03 });
    if (Math.round((at - x) / step) % 2 === 0) kit.box(1.5, 0.03, 0.16, "plain", "#e8d9b0", { ...place, y });
    for (const side of [-1, 1]) {
      kit.box(step + 0.12, 0.24, 2, "pavers", "#e9e2d4", { ...place, y: y - 0.05, z: side * 6 });
      kit.box(step + 0.12, 0.12, 0.16, "paint", "#f6f1e4", { ...place, y: y + 1.05, z: side * (hd + 0.5) });
      kit.box(0.12, 1.1, 0.12, "paint", "#f6f1e4", { x: at, y: a, z: side * (hd + 0.5) });
    }
  }
  for (const px of [x - 32, x - 16, x + 16, x + 32]) kit.box(1.6, bridgeHeight(px) + 3.4, 9, "concrete", "#d3cab9", { x: px, y: -4 });
  // One tall pylon with a fan of cables, after the Lekki-Ikoyi link
  const deck = bridgeHeight(x);
  for (const side of [-1, 1]) {
    kit.box(1.8, deck + 36, 1.5, "concrete", "#f3ecdc", { x, y: -4, z: side * (hd + 1.6), rx: -side * 0.1 });
    colliders.push({ x, z: side * (hd + 1.6), hw: 0.9, hd: 0.8, h: 30 });
    for (let i = 1; i <= 9; i++) for (const way of [-1, 1]) {
      const from = new THREE.Vector3(x, deck + 14 + i * 1.8, side * (hd - 0.4 - i * 0.12));
      const px = x + way * (4 + i * 5);
      const to = new THREE.Vector3(px, bridgeHeight(px) + 0.4, side * (hd + 0.6));
      const mid = from.clone().add(to).multiplyScalar(0.5);
      const dir = to.clone().sub(from);
      const cable = new THREE.CylinderGeometry(0.055, 0.055, dir.length(), 5);
      cable.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize()));
      kit.add(cable, "plain", "#f4eee0", { x: mid.x, y: mid.y, z: mid.z });
    }
  }
  kit.box(2.2, 2, 13, "concrete", "#f3ecdc", { x, y: deck + 15 });
  kit.box(2, 4, 9, "concrete", "#f3ecdc", { x, y: deck + 29 });
  return kit;
}

/** Kiosks and clutter on the open ground outside the blocks. */
function buildRoadside(kit: Kit) {
  const random = seeded(63);
  const spots: [number, number, number][] = [];
  for (let x = -175; x < 45; x += 26) spots.push([x, 130.5, 2], [x + 9, -130.5, 0]);
  for (let z = -105; z < 115; z += 29) spots.push([-201, z, 1], [61, z + 11, 3]);
  spots.forEach(([x, z, turn], i) => {
    const clash = BOARDS.some((b) => Math.hypot(b.x - x, b.z - z) < 13);
    if (clash || Math.abs(z) < 12 || random() < 0.22) return;
    kit.at(x, z, turn, () => kiosk(kit, i));
  });
}

/** Painted kerbs, lamps, poles and the tangle of cables between them. */
function buildLampsAndWires(colliders: Collider[]) {
  const group = new THREE.Group();
  const lamps: Lamp[] = [];
  const poles: THREE.Vector3[][] = [];
  for (const road of [...ROADS, BRIDGE_ROAD]) {
    const bridge = road === BRIDGE_ROAD;
    const run: THREE.Vector3[] = [];
    for (let p = road.from + (bridge ? 24 : 15); p < road.to - (bridge ? 20 : 0); p += bridge ? 18 : 30) {
      const side = Math.round((p - road.from) / 30) % 2 ? 1 : -1;
      const off = (ROAD_WIDTH / 2 + (bridge ? 1.6 : 0.8)) * side;
      const [x, z] = road.axis === "x" ? [p, road.at + off] : [road.at + off, p];
      lamps.push({ x, z, y: groundHeight(x, z), district: districtAt(x, z) });
      colliders.push({ x, z, hw: 0.12, hd: 0.12, h: 1 });
      if (bridge) continue;
      const [px, pz] = road.axis === "x" ? [p + 15, road.at + 7.4] : [road.at + 7.4, p + 15];
      if (p + 15 < road.to && !onRoadGrid(px, pz)) run.push(new THREE.Vector3(px, 0, pz));
    }
    if (run.length > 1) poles.push(run);
  }
  const instanced = (geometry: THREE.BufferGeometry, material: THREE.Material, count: number, place: (i: number, o: THREE.Object3D) => void) => {
    const mesh = new THREE.InstancedMesh(geometry, material, count);
    const o = new THREE.Object3D();
    for (let i = 0; i < count; i++) {
      o.position.set(0, 0, 0);
      o.rotation.set(0, 0, 0);
      place(i, o);
      o.updateMatrix();
      mesh.setMatrixAt(i, o.matrix);
    }
    group.add(mesh);
    return mesh;
  };
  const kerbs: { x: number; z: number; turn: number }[] = [];
  for (const b of BLOCKS) for (let i = 0; i < 40; i++) for (const s of [-1, 1]) {
    const o = -24.4 + i * 1.25;
    kerbs.push({ x: b.x + o, z: b.z + s * 25, turn: 0 }, { x: b.x + s * 25, z: b.z + o, turn: 1 });
  }
  const paint = new THREE.MeshLambertMaterial();
  const kerb = instanced(new THREE.BoxGeometry(1.22, 0.3, 0.26), paint, kerbs.length, (i, o) => {
    o.position.set(kerbs[i].x, 0.05, kerbs[i].z);
    o.rotation.y = (kerbs[i].turn * Math.PI) / 2;
  });
  kerb.receiveShadow = true;
  const tint = new THREE.Color();
  kerbs.forEach((_, i) => kerb.setColorAt(i, tint.set(Math.floor(i / 4) % 2 ? "#e3a325" : "#2d2926")));

  const steel = new THREE.MeshLambertMaterial({ color: "#6f7672" });
  const at = (i: number, y: number) => (o: THREE.Object3D) => o.position.set(lamps[i].x, lamps[i].y + y, lamps[i].z);
  instanced(new THREE.CylinderGeometry(0.07, 0.12, 6.4, 8).translate(0, 3.2, 0), steel, lamps.length, (i, o) => at(i, 0)(o)).castShadow = true;
  const heads = instanced(new THREE.BoxGeometry(0.75, 0.16, 0.75), new THREE.MeshBasicMaterial({ toneMapped: false }), lamps.length, (i, o) => at(i, 6.4)(o));
  // A soft pool of light on the ground under each lamp
  const pool = canvasTexture(128, 128, (g, w) => {
    const fade = g.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2);
    fade.addColorStop(0, "rgba(255,214,150,1)");
    fade.addColorStop(0.35, "rgba(255,190,110,.45)");
    fade.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = fade;
    g.fillRect(0, 0, w, w);
  });
  const pools = instanced(
    new THREE.PlaneGeometry(17, 17).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ map: pool, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }),
    lamps.length, (i, o) => at(i, 0.2)(o)
  );

  const all = poles.flat();
  const wood = new THREE.MeshLambertMaterial({ color: "#6d5a48" });
  instanced(new THREE.CylinderGeometry(0.11, 0.17, 8.4, 7).translate(0, 4.2, 0), wood, all.length, (i, o) => o.position.copy(all[i])).castShadow = true;
  instanced(new THREE.BoxGeometry(1.7, 0.12, 0.12), wood, all.length * 2, (i, o) => {
    const p = all[i >> 1];
    o.position.set(p.x, i % 2 ? 7.9 : 7.2, p.z);
    o.rotation.y = Math.PI / 4;
  });
  all.forEach((p) => colliders.push({ x: p.x, z: p.z, hw: 0.16, hd: 0.16, h: 1 }));
  const random = seeded(17);
  const wire: number[] = [];
  const hang = (a: THREE.Vector3, b: THREE.Vector3, sag: number) => {
    const n = 10;
    for (let i = 0; i < n; i++) for (const t of [i / n, (i + 1) / n]) {
      wire.push(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t - Math.sin(t * Math.PI) * sag, a.z + (b.z - a.z) * t);
    }
  };
  for (const run of poles) {
    for (let i = 0; i < run.length - 1; i++) {
      for (const [dx, y] of [[-0.6, 7.95], [0, 7.95], [0.6, 7.95], [-0.5, 7.25], [0.5, 7.25], [0.1, 6.7]]) {
        const from = new THREE.Vector3(run[i].x + dx, y, run[i].z + dx);
        const to = new THREE.Vector3(run[i + 1].x + dx, y, run[i + 1].z + dx);
        hang(from, to, 0.5 + random() * 0.9);
      }
    }
    for (const p of run) for (let n = 0; n < 3; n++) {
      // Service lines dropping to whichever building is nearest
      const drop = new THREE.Vector3(p.x + (random() - 0.2) * 14, 4 + random() * 3, p.z + 3 + random() * 7);
      hang(new THREE.Vector3(p.x, 7.4, p.z), drop, 0.6);
    }
  }
  const wires = new THREE.LineSegments(
    new THREE.BufferGeometry().setAttribute("position", new THREE.Float32BufferAttribute(wire, 3)),
    new THREE.LineBasicMaterial({ color: "#1d1a19" })
  );
  group.add(wires);

  let live: Lamp[] = [];
  return {
    group,
    light(power: Record<District, number>, night: number) {
      const on = THREE.MathUtils.smoothstep(night, 0.05, 0.5);
      lamps.forEach((lamp, i) => {
        const p = power[lamp.district] * on;
        heads.setColorAt(i, tint.setRGB(0.24 + p * 4.2, 0.23 + p * 3, 0.2 + p * 1.6));
        pools.setColorAt(i, tint.setScalar(p * 0.75));
      });
      if (heads.instanceColor) heads.instanceColor.needsUpdate = true;
      if (pools.instanceColor) pools.instanceColor.needsUpdate = true;
      live = on > 0.1 ? lamps.filter((lamp) => power[lamp.district] > 0.5) : [];
    },
    nearest(near: Point, count: number) {
      const d = (l: Lamp) => (l.x - near.x) ** 2 + (l.z - near.z) ** 2;
      return live.filter((l) => d(l) < 60 * 60).sort((a, b) => d(a) - d(b)).slice(0, count);
    },
  };
}

/* Screens showing real projects */

function createScreen(font: string, w: number, h: number) {
  const width = 1024;
  const height = Math.round((width * h) / w);
  const texture = canvasTexture(width, height, (g) => {
    g.fillStyle = "#cfc5b2";
    g.fillRect(0, 0, width, height);
  });
  const material = new THREE.MeshBasicMaterial({ map: texture });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), material);
  let wanted = -1;
  const screen: Screen = {
    power: 0,
    material,
    show(projectId) {
      const project = PROJECTS.find((p) => p.id === projectId);
      if (!project || wanted === projectId) return;
      wanted = projectId;
      const image = new Image();
      image.src = project.image;
      // Decoded first, off the main thread: some are 3500 pixels wide
      image.decode().then(() => {
        const g = texture.image.getContext("2d");
        if (!g || wanted !== projectId) return;
        const bar = height * 0.17;
        // Cover the area above the caption, keeping the top of the page in view
        const scale = Math.max(width / image.width, (height - bar) / image.height);
        g.drawImage(image, (width - image.width * scale) / 2, 0, image.width * scale, image.height * scale);
        g.fillStyle = PALETTE.ink;
        g.fillRect(0, height - bar, width, bar);
        g.textBaseline = "middle";
        g.textAlign = "left";
        g.fillStyle = PALETTE.danfo;
        fitText(g, project.title.toUpperCase(), font, bar * 0.58, width * 0.72);
        g.fillText(project.title.toUpperCase(), 30, height - bar / 2);
        g.textAlign = "right";
        g.fillStyle = PALETTE.paper;
        g.font = `${bar * 0.46}px ${font}`;
        g.fillText(project.year, width - 30, height - bar / 2);
        texture.needsUpdate = true;
      }).catch((error: unknown) => console.warn("A billboard stays blank:", error));
    },
  };
  return { mesh, screen };
}

function buildBoards(font: string, colliders: Collider[], group: THREE.Group, materials: Materials) {
  return BOARDS.map((board) => {
    const kit = new Kit("cinema", colliders);
    const { mesh, screen } = createScreen(font, 11, 6);
    kit.at(board.x, board.z, board.turn, () => {
      for (const x of [-3.4, 3.4]) {
        kit.cylinder(0.24, 0.3, 4.4, "plain", "#5b534c", { x });
        kit.box(1.1, 0.4, 1.1, "concrete", "#d3cab9", { x });
        kit.solid(x, 0, 1, 1, 2);
      }
      kit.box(11.8, 6.8, 0.5, "paint", "#3a3430", { y: 4.1, z: -0.3 });
      kit.box(11.6, 0.1, 1.1, "wood", "#c9a27a", { y: 4.0, z: 0.6 });
      for (const x of [-3.6, 0, 3.6]) kit.box(0.4, 0.2, 0.5, "plain", "#2b2826", { x, y: 4.1, z: 0.95 });
      mesh.position.copy(kit.world(0, 7.5, 0));
      mesh.rotation.y = (board.turn * Math.PI) / 2;
    });
    group.add(kit.build(materials), mesh);
    return screen;
  });
}

function createTokens(group: THREE.Group) {
  const face = new THREE.CircleGeometry(0.7, 32).translate(0, 0, 0.08);
  const back = face.clone().rotateY(Math.PI);
  const rim = new THREE.CylinderGeometry(0.71, 0.71, 0.15, 32, 1, true).rotateX(Math.PI / 2);
  const gold = new THREE.MeshStandardMaterial({ color: "#d18a12", metalness: 0.5, roughness: 0.35 });
  return new Map(
    SKILL_TOKENS.map((skill) => {
      const token = new THREE.Group();
      const material = new THREE.MeshBasicMaterial({ map: tokenTexture(skill.icon) });
      token.add(new THREE.Mesh(face, material), new THREE.Mesh(back, material), new THREE.Mesh(rim, gold));
      token.position.set(skill.x, 1.5 + groundHeight(skill.x, skill.z), skill.z);
      token.visible = false;
      group.add(token);
      return [skill.name, token];
    })
  );
}

/** The rest of Lagos across the water. It lights up with downtown. */
function buildHorizon() {
  const random = seeded(5);
  const kit = new Kit("office", []);
  const count = 150;
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2;
    const r = 390 + random() * 80;
    const at = { x: 60 + Math.cos(a) * r, z: Math.sin(a) * r * 0.92, y: -3, ry: -a };
    const w = 12 + random() * 20;
    const h = 8 + random() ** 3 * 62;
    kit.box(14, h, w, "tower", random() > 0.5 ? "#e8ddcc" : "#cfd8d8", at);
    kit.box(9, 2 + random() * 4, w * 0.5, "plain", "#b3a899", { ...at, y: h - 3 });
  }
  return kit;
}
