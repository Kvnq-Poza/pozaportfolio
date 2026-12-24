import * as THREE from "three";
import { PARK_PITCH } from "./blocks";
import { PALETTE, type Point } from "./config";
import { REGION, type Figures } from "./figures";
import { Kit } from "./kit";
import { groundHeight } from "./map";
import type { Materials } from "./materials";
import type { LooseShape } from "./physics";
import { canvasTexture } from "./textures";

/** An object the player or the bus can knock about. */
export interface Loose {
  mesh: THREE.Object3D;
  shape: LooseShape;
  home: THREE.Vector3;
}

export interface Goat {
  position: THREE.Vector3;
  /** Direction the body is turned to; follows `heading`. */
  facing: number;
  home: Point;
  heading: number;
  speed: number;
  timer: number;
  phase: number;
}

export function createLoose(group: THREE.Object3D, materials: Materials): Loose[] {
  const items: Loose[] = [];
  const add = (mesh: THREE.Object3D, x: number, z: number, radius: number, shape: LooseShape) => {
    mesh.position.set(x, radius + groundHeight(x, z), z);
    mesh.traverse((o) => (o.castShadow = true));
    group.add(mesh);
    items.push({ mesh, shape, home: mesh.position.clone() });
  };
  const hide = canvasTexture(256, 128, (g, w, h) => {
    g.fillStyle = "#fbf7ea";
    g.fillRect(0, 0, w, h);
    g.fillStyle = PALETTE.ink;
    for (let row = 0; row < 3; row++) for (let n = 0; n < 5; n++) {
      g.beginPath();
      g.arc(((n + (row % 2) / 2) / 5) * w + 16, (row + 0.5) * (h / 3), 11, 0, Math.PI * 2);
      g.fill();
    }
  });
  add(
    new THREE.Mesh(new THREE.SphereGeometry(0.4, 24, 16), new THREE.MeshLambertMaterial({ map: hide })),
    PARK_PITCH.x, PARK_PITCH.z, 0.4, "ball"
  );

  const drum = new Kit("home", []);
  drum.cylinder(0.42, 0.42, 1.05, "paint", PALETTE.danfo, { y: -0.52 }, 18);
  for (const y of [-0.3, 0.12]) drum.cylinder(0.435, 0.435, 0.2, "paint", PALETTE.ink, { y }, 18);
  const crate = new Kit("home", []);
  crate.box(0.85, 0.66, 0.62, "wood", "#ffffff", { y: -0.4 });
  const drums = drum.build(materials);
  const crates = crate.build(materials);
  const at = (template: THREE.Object3D, spots: [number, number][], radius: number, shape: LooseShape) =>
    spots.forEach(([x, z]) => add(template.clone(), x, z, radius, shape));
  at(drums, [[-62, 56], [-61, 57.2], [-76, 4.4], [-75, 5.2], [43, 55.8], [42, 56.6], [194, -7.6], [193, 8], [-124.6, -55.6], [-2, 63.8], [-17, -56]], 0.53, "drum");
  at(crates, [[-84, -8.4], [-83.1, -8.1], [-83.6, -7.2], [-114, -9], [-55, 6.6], [4, 7], [5, 7.4], [252, -8], [218, 7.6], [-128, 26], [228, 90], [229, 91]], 0.41, "crate");
  return items;
}

const HERD: [number, number, string][] = [
  [-146, -90, "#e9dcc4"], [-139, -78, "#8a5a3a"], [-150, -100.5, "#5a4c42"],
  [-100, 30, "#d8c3a0"], [-201, 60, "#e9dcc4"], [-60, 131, "#8a5a3a"], [36, -108, "#5a4c42"], [62, 66, "#e0ceb0"],
];
const LEGS = [[-0.11, 0.24], [0.11, 0.24], [-0.1, -0.3], [0.1, -0.3]];
const LEG_TOP = 0.6;

/** The goats: two draw calls for all of them. */
export class Herd {
  readonly goats: Goat[] = HERD.map(([x, z], i) => ({
    position: new THREE.Vector3(x, 0, z), facing: i * 1.7, home: { x, z },
    heading: i * 1.7, speed: 0, timer: i * 0.7, phase: 0,
  }));
  readonly group = new THREE.Group();
  private bodies: THREE.InstancedMesh | null = null;
  private legs: THREE.InstancedMesh | null = null;
  private readonly root = new THREE.Object3D();
  private readonly leg = new THREE.Object3D();

  /** Adds the bodies, once they have loaded. */
  dress(figures: Figures) {
    const make = (name: "goat" | "goatLeg", each: number) => {
      const geometry = figures.get(`${name}0`);
      if (!geometry) throw new Error(`No model for ${name}`);
      // Coat takes the goat's own colour; horns, hooves and eyes stay dark
      const rig = geometry.getAttribute("rig");
      const shade = new Float32Array(rig.count * 3);
      for (let i = 0; i < rig.count; i++) shade.fill(rig.getX(i) === REGION.skin ? 1 : rig.getX(i) === REGION.dark ? 0.02 : 0.2, i * 3, i * 3 + 3);
      geometry.setAttribute("color", new THREE.BufferAttribute(shade, 3));
      const mesh = new THREE.InstancedMesh(geometry, new THREE.MeshLambertMaterial({ vertexColors: true }), HERD.length * each);
      const color = new THREE.Color();
      for (let i = 0; i < mesh.count; i++) mesh.setColorAt(i, color.set(HERD[Math.floor(i / each)][2]));
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      this.group.add(mesh);
      return mesh;
    };
    this.bodies = make("goat", 1);
    this.legs = make("goatLeg", LEGS.length);
  }

  /** Puts the bodies where the goats are. */
  sync() {
    const { bodies, legs, root, leg } = this;
    if (!bodies || !legs) return;
    this.goats.forEach((goat, i) => {
      root.position.copy(goat.position);
      root.rotation.y = goat.facing;
      root.scale.setScalar(1.12);
      root.updateMatrix();
      bodies.setMatrixAt(i, root.matrix);
      LEGS.forEach(([x, z], n) => {
        const swing = Math.sin(goat.phase + (n % 3 ? Math.PI : 0)) * Math.min(0.6, goat.speed * 0.35);
        // Turn about the top of the leg
        leg.rotation.x = swing;
        leg.position.set(x, LEG_TOP - Math.cos(swing) * LEG_TOP, z - Math.sin(swing) * LEG_TOP);
        leg.updateMatrix();
        legs.setMatrixAt(i * LEGS.length + n, leg.matrix.premultiply(root.matrix));
      });
    });
    bodies.instanceMatrix.needsUpdate = legs.instanceMatrix.needsUpdate = true;
  }
}
