import * as THREE from "three";
import { Kit } from "./kit";
import type { Materials } from "./materials";
import { PALETTE } from "./config";
import { signTexture } from "./textures";
import { GLASS, pane } from "./traffic";

const WHEEL_RADIUS = 0.46;
const HALF_WIDTH = 1.08;

export interface Danfo {
  group: THREE.Group;
  /** Everything above the wheels, so the engine can shake it. */
  body: THREE.Group;
  spin: (metres: number) => void;
  steer: (angle: number) => void;
  /** Height of each wheel: front left, front right, back left, back right. */
  suspend: (heights: number[]) => void;
}

/** A Lagos minibus built from primitives. Faces +z. */
export function createDanfo(font: string, materials: Materials): Danfo {
  const group = new THREE.Group();
  const body = new THREE.Group();
  group.add(body);

  // Side profiles, drawn nose to the right, then extruded across the width: a tub, and a roof on posts
  const depth = HALF_WIDTH * 2 - 0.36;
  const across = (profile: THREE.Shape, bevelSize: number) =>
    new THREE.ExtrudeGeometry(profile, { depth, bevelThickness: 0.18, bevelSize, bevelSegments: 4, curveSegments: 6 }).rotateY(-Math.PI / 2).translate(depth / 2, 0, 0);
  const tub = new THREE.Shape();
  tub.moveTo(-2.45, 0.62);
  tub.lineTo(2.35, 0.62);
  tub.quadraticCurveTo(2.6, 0.7, 2.55, 1.28);
  tub.lineTo(-2.5, 1.28);
  const roof = new THREE.Shape();
  roof.moveTo(-2.42, 2.46);
  roof.lineTo(2.2, 2.4);
  roof.quadraticCurveTo(2.1, 2.66, 1.65, 2.68);
  roof.lineTo(-2.1, 2.68);
  roof.quadraticCurveTo(-2.4, 2.66, -2.42, 2.46);

  const b = new Kit("home", []);
  b.add(across(tub, 0.14), "paint", PALETTE.danfo);
  b.add(across(roof, 0.08), "paint", PALETTE.danfo);
  b.box(1.9, 0.03, 4.7, "plain", "#2b2826", { y: 1.41 });
  for (const z of [0.85, -0.25, -1.45]) b.box(1.8, 0.44, 0.12, "plain", "#7d2b2b", { y: 1.41, z }, 0.05);
  b.add(new THREE.TorusGeometry(0.2, 0.025, 8, 20), "plain", "#15181a", { x: 0.5, y: 1.54, z: 1.88, rx: -0.9 });
  for (const side of [-1, 1]) {
    const x = side * (HALF_WIDTH + 0.005);
    b.box(0.03, 0.15, 5, "paint", PALETTE.ink, { x, y: 1.16 });
    b.box(0.03, 0.15, 5, "paint", PALETTE.ink, { x, y: 0.88 });
    for (const z of [-2.42, -1.27, -0.12, 0.95]) b.box(0.09, 1.02, 0.14, "paint", PALETTE.danfo, { x: side * 1.03, y: 1.4, z });
    b.box(0.09, 1.12, 0.1, "paint", PALETTE.danfo, { x: side * 1.02, y: 1.38, z: 2.68, rx: -0.46 });
    b.add(pane([[-2.42, 1.41], [2.66, 1.41], [2.2, 2.42], [-2.42, 2.42]], side * 1.03), "glass", GLASS);
    b.box(0.03, 0.7, 0.03, "paint", "#8a5c0c", { x, y: 0.7, z: 0.95 });
    b.box(0.03, 0.7, 0.03, "paint", "#8a5c0c", { x, y: 0.7, z: -0.12 });
    b.box(0.34, 0.24, 0.1, "paint", PALETTE.ink, { x: side * 1.27, y: 1.55, z: 2.5 }, 0.04);
    b.cylinder(0.17, 0.17, 0.08, "paint", "#fff3cf", { x: side * 0.76, y: 1.0, z: 2.67, rx: Math.PI / 2 });
    b.box(0.2, 0.34, 0.06, "paint", PALETTE.brick, { x: side * 0.86, y: 1.1, z: -2.66 }, 0.02);
    b.box(0.05, 0.05, 3.3, "paint", "#3a3430", { x: side * 0.8, y: 2.92, z: -0.4 });
  }
  b.box(2.24, 0.24, 0.2, "paint", PALETTE.ink, { y: 0.54, z: 2.68 });
  b.box(2.24, 0.24, 0.2, "paint", PALETTE.ink, { y: 0.54, z: -2.64 });
  b.box(1.95, 1.0, 0.02, "glass", GLASS, { y: 1.42, z: -2.48 });
  for (const z of [-2, -0.9, 0.2, 1.2]) b.box(1.65, 0.05, 0.05, "paint", "#3a3430", { y: 2.9, z });
  // Load on the roof rack
  b.box(0.9, 0.42, 0.7, "paint", "#7a4a2c", { x: -0.25, y: 2.95, z: -1.4, ry: 0.15 }, 0.08);
  b.box(0.7, 0.34, 0.95, "paint", PALETTE.teal, { x: 0.35, y: 2.95, z: -0.35, ry: -0.1 }, 0.12);
  b.cylinder(0.26, 0.3, 0.42, "paint", "#d9c9a4", { x: -0.4, y: 2.95, z: 0.55 });
  b.add(new THREE.BoxGeometry(1.84, 0.86, 0.02), "glass", GLASS, { y: 1.88, z: 2.5, rx: -Math.atan2(0.45, 0.9) });
  body.add(b.build(materials));

  // Windscreen follows the slope of the profile between (2.55, 1.4) and (2.1, 2.3)
  const screen = new THREE.Group();
  screen.position.set(0, 1.88, 2.5);
  screen.rotation.x = -Math.atan2(0.45, 0.9);
  const rubber = new THREE.MeshLambertMaterial({ color: "#15181a" });
  const bar = (w: number, h: number, y: number, z: number, x = 0) => {
    const part = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.04), rubber);
    part.position.set(x, y, z);
    screen.add(part);
  };
  for (const side of [-1, 1]) {
    bar(0.06, 0.98, 0, 0, side * 0.95);
    bar(1.96, 0.06, side * 0.46, 0);
  }
  for (const x of [-0.46, 0.4]) bar(0.03, 0.5, -0.16, 0.04, x); // wipers
  const slogan = new THREE.Mesh(
    new THREE.PlaneGeometry(1.78, 0.27),
    new THREE.MeshLambertMaterial({
      map: signTexture(1.78, 0.27, {
        background: "#1d2a33",
        color: "#a9e2ea",
        font,
        lines: [{ text: "NO BUG IS PERMANENT", size: 0.72 }],
      }, 300),
    })
  );
  slogan.position.set(0, 0.29, 0.04);
  screen.add(slogan);
  body.add(screen);

  const rear = new THREE.Mesh(
    new THREE.PlaneGeometry(1.5, 0.3),
    new THREE.MeshLambertMaterial({
      map: signTexture(1.5, 0.3, {
        background: PALETTE.danfo,
        color: PALETTE.ink,
        font,
        lines: [{ text: "TEST BEFORE OVERTAKING", size: 0.7 }],
      }, 300),
    })
  );
  rear.position.set(0, 0.96, -2.68);
  rear.rotation.y = Math.PI;
  body.add(rear);

  const hub = new Kit("home", []);
  hub.cylinder(WHEEL_RADIUS, WHEEL_RADIUS, 0.3, "plain", "#1c1a19", { x: 0.15, rz: Math.PI / 2 }, 22);
  hub.cylinder(0.24, 0.24, 0.34, "paint", "#cfc8ba", { x: 0.17, rz: Math.PI / 2 });
  hub.box(0.35, 0.1, 0.42, "paint", "#8d877c", { y: -0.05 });
  const wheel = hub.build(materials);
  const wheels: THREE.Object3D[] = [];
  const front: THREE.Group[] = [];
  const pivots: THREE.Group[] = [];
  for (const [x, z] of [[-0.94, 1.6], [0.94, 1.6], [-0.94, -1.55], [0.94, -1.55]]) {
    const pivot = new THREE.Group();
    pivot.position.set(x, WHEEL_RADIUS, z);
    const copy = wheel.clone();
    pivot.add(copy);
    group.add(pivot);
    wheels.push(copy);
    pivots.push(pivot);
    if (z > 0) front.push(pivot);
  }

  return {
    group,
    body,
    spin: (metres) => wheels.forEach((w) => (w.rotation.x += metres / WHEEL_RADIUS)),
    steer: (angle) => front.forEach((pivot) => (pivot.rotation.y = angle)),
    suspend: (heights) => pivots.forEach((pivot, i) => (pivot.position.y = heights[i])),
  };
}
