import * as THREE from "three";
import { seeded } from "./buildings";
import { PALETTE, type Point } from "./config";
import { Kit } from "./kit";
import { JUNCTIONS, groundHeight } from "./map";
import type { Materials } from "./materials";
import { VEHICLES, type Physics, type VehicleKind as Kind } from "./physics";
import { SEATED, type Pose } from "./pose";
import { boxDistance, boxesTouch, type Box, type Solids } from "./solids";

const LANE = 2.5; // metres right of the centre line
const TURN_IN = 7.5; // where a junction's curve starts
const COUNT: Record<Kind, number> = { danfo: 9, keke: 8, saloon: 11, okada: 9 };
const PAINTS = ["#b9bfc0", "#7d2b2b", "#2f4a6b", "#e6e1d4", "#33383a", "#4f6b52", "#a97c3f"];
const SEEN_M = 170;
const CLEAR_M = 0.42; // room left at the side when going past something: more than GAP_M
const GAP_M = 0.3; // vehicles never come closer than this on their own
const BRAKE = 8; // m/s²
const PATIENCE_S = 1.6; // how long a driver waits behind something before going round it
const PASSING = 4; // m/s
const REVERSE = 2.6; // m/s
const ROOM_M = 5; // needed in front to pull out round something: a driver closer than this backs up first
const MOST_LEFT = -5.4, MOST_RIGHT = 1.2; // m, how far a driver leaves the lane to pass
/** Where people sit: the hip joint, in metres from the middle of the vehicle on the ground. Drivers first, on the left. */
export interface Seat {
  x: number;
  y: number;
  z: number;
  size: number;
  pose: Pose;
}
export const SEATS: Record<Kind, readonly Seat[]> = {
  danfo: [
    { x: 0.5, y: 1.04, z: 1.2, size: 0.84, pose: SEATED.wheel },
    { x: -0.48, y: 1.04, z: 0.1, size: 0.82, pose: SEATED.lap },
    { x: 0.42, y: 1.04, z: -1.2, size: 0.82, pose: SEATED.lap },
  ],
  keke: [{ x: 0, y: 0.84, z: 0.32, size: 0.84, pose: SEATED.wheel }, { x: 0.24, y: 0.9, z: -0.46, size: 0.8, pose: SEATED.lap }],
  saloon: [{ x: 0.42, y: 0.64, z: -0.02, size: 0.72, pose: SEATED.wheel }],
  okada: [{ x: 0, y: 0.97, z: -0.16, size: 0.94, pose: SEATED.bars }, { x: 0, y: 1.02, z: -0.62, size: 0.9, pose: SEATED.pillion }],
};
const SETTLE_S = 2.5; // a shunted vehicle that has been still this long drives off again
const SHUNT = 1.6; // m/s, closing speed that knocks a vehicle out of its lane
const FORWARD = new THREE.Vector3(0, 0, 1);
export const MINE = 0; // the player's own danfo is the first vehicle

export interface Vehicle extends Box {
  kind: Kind;
  /** lane: driving itself. driven: by the player. free: parked or knocked about, moved only by the physics. */
  mode: "lane" | "driven" | "free";
  /** Left somewhere by the player, so it does not drive off on its own. */
  parked: boolean;
  /** Metres per second, along the road or in whatever direction it is sliding. */
  speed: number;
  vx: number;
  vz: number;
  /** Set by the physics whenever the vehicle is not in its lane. */
  pose: { y: number; turn: THREE.Quaternion };
  from: number;
  to: number;
  then: number;
  /** Metres covered on the current straight or curve. */
  done: number;
  turning: boolean;
  /** Metres right of the lane, while passing something. */
  side: number;
  passing: boolean;
  /** Seconds spent held up. */
  waited: number;
  /** Metres still to reverse, to make room to go round something. */
  backing: number;
  /** How far a bike leans into a bend, in radians. */
  tilt: number;
  /** Where it was last drawn, for whoever is sitting in it. */
  drawn: { at: THREE.Vector3; turn: THREE.Quaternion; heading: number };
  honkIn: number;
  resting: number;
  /** Position among its own kind, -1 for the player's danfo, which has its own model. */
  index: number;
}

/** Somebody on foot, or lying in the road. */
export type Obstacle = Point & { radius: number };

function wheels(kit: Kit, r: number, spots: [number, number][]) {
  for (const [x, z] of spots) {
    kit.cylinder(r, r, 0.24, "plain", "#1c1a19", { x: x + 0.12, y: r, z, rz: Math.PI / 2 }, 14);
    kit.cylinder(r * 0.5, r * 0.5, 0.27, "plain", "#b9b4a8", { x: x + 0.135, y: r, z, rz: Math.PI / 2 }, 10);
  }
}

function side(points: [number, number][], width: number) {
  const shape = new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x, y)));
  return new THREE.ExtrudeGeometry(shape, { depth: width - 0.2, bevelThickness: 0.1, bevelSize: 0.08, bevelSegments: 2 })
    .rotateY(-Math.PI / 2)
    .translate((width - 0.2) / 2, 0, 0);
}

export const GLASS = "#cfeef4";

/** A flat pane along the side of a vehicle, `x` from its middle. */
export function pane(points: [number, number][], x: number) {
  const outline = new THREE.Shape(points.map(([z, y]) => new THREE.Vector2(z, y)));
  return new THREE.ExtrudeGeometry(outline, { depth: 0.02, bevelEnabled: false }).rotateY(-Math.PI / 2).translate(x + 0.01, 0, 0);
}

/** A windscreen: clear glass in a dark rubber frame, with wipers. Leans back by `lean` about its middle. */
function windscreen(kit: Kit, w: number, h: number, y: number, z: number, lean: number, wipers = true) {
  const at = (up: number, out: number) => ({ y: y + up * Math.cos(lean) + out * Math.sin(lean), z: z - up * Math.sin(lean) + out * Math.cos(lean), rx: -lean });
  const slab = (sw: number, sh: number, d: number, color: string, x: number, up: number, out: number) =>
    kit.add(new THREE.BoxGeometry(sw, sh, d), "plain", color, { x, ...at(up, out) });
  for (const s of [-1, 1]) {
    slab(0.06, h + 0.12, 0.05, "#15181a", s * (w / 2 + 0.03), 0, 0);
    slab(w, 0.06, 0.05, "#15181a", 0, s * (h / 2 + 0.03), 0);
  }
  kit.add(new THREE.BoxGeometry(w, h, 0.02), "glass", GLASS, at(0, 0));
  if (!wipers) return;
  for (const x of [-w * 0.24, w * 0.2]) slab(0.03, h * 0.62, 0.02, "#15181a", x, -h * 0.17, 0.06);
}

function shape(kind: Kind, kit: Kit) {
  const lights = (x: number, y: number, z: number, back: number) => {
    for (const s of [-1, 1]) {
      kit.box(0.3, 0.18, 0.06, "plain", "#fff6da", { x: s * x, y, z });
      kit.box(0.26, 0.16, 0.06, "plain", "#b8252b", { x: s * x, y, z: back });
    }
  };
  if (kind === "danfo") {
    // A tub and a roof on posts, so people can be seen inside
    kit.add(side([[-2.4, 0.6], [2.4, 0.6], [2.5, 1.32], [-2.45, 1.32]], 2.1), "paint", PALETTE.danfo);
    kit.add(side([[-2.36, 2.36], [2.0, 2.36], [1.7, 2.52], [-2.3, 2.52]], 2.1), "paint", PALETTE.danfo);
    kit.box(1.9, 0.03, 4.6, "plain", "#2b2826", { y: 1.4 });
    for (const z of [0.85, -0.25, -1.55]) kit.box(1.8, 0.42, 0.12, "plain", "#7d2b2b", { y: 1.4, z });
    kit.add(new THREE.TorusGeometry(0.2, 0.025, 6, 16), "plain", "#15181a", { x: 0.5, y: 1.52, z: 1.86, rx: -0.9 });
    for (const s of [-1, 1]) {
      for (const y of [0.88, 1.12]) kit.box(0.03, 0.14, 4.7, "plain", PALETTE.ink, { x: s * 1.06, y });
      for (const z of [-2.34, -1.2, -0.1, 1.0]) kit.box(0.08, 0.98, 0.13, "paint", PALETTE.danfo, { x: s * 1.01, y: 1.38, z });
      kit.box(0.08, 1.06, 0.1, "paint", PALETTE.danfo, { x: s * 1.0, y: 1.38, z: 2.5, rx: -0.44 });
      kit.add(pane([[-2.35, 1.4], [2.48, 1.4], [2.08, 2.32], [-2.35, 2.32]], s * 1.02), "glass", GLASS);
    }
    windscreen(kit, 1.86, 0.86, 1.86, 2.33, 0.44);
    kit.box(1.8, 0.86, 0.02, "glass", GLASS, { y: 1.42, z: -2.4 });
    kit.box(2.1, 0.22, 0.2, "plain", PALETTE.ink, { y: 0.52, z: 2.5 });
    lights(0.8, 0.92, 2.6, -2.56);
    wheels(kit, 0.42, [[-0.95, 1.55], [0.95, 1.55], [-0.95, -1.5], [0.95, -1.5]]);
  } else if (kind === "keke") {
    // Three-wheeler: open sides, canvas top
    kit.add(side([[-1.2, 0.45], [0.9, 0.45], [1.3, 0.9], [0.95, 1.15], [0.5, 0.75], [-0.5, 0.75], [-0.6, 1.2], [-1.25, 1.2]], 1.3), "paint", PALETTE.danfo);
    kit.box(1.36, 0.1, 2.1, "plain", "#2b2826", { y: 2.12, z: -0.25 });
    kit.box(1.32, 0.92, 0.06, "plain", "#2b2826", { y: 1.2, z: -1.28 });
    kit.box(0.6, 0.05, 0.05, "plain", "#15181a", { y: 1.2, z: 0.66 });
    for (const s of [-1, 1]) {
      kit.box(0.06, 1.12, 0.06, "plain", "#2b2826", { x: s * 0.62, y: 1.05, z: 0.9, rx: -0.12 });
      kit.box(0.06, 0.97, 0.06, "plain", "#2b2826", { x: s * 0.62, y: 1.15, z: -0.5 });
      kit.box(0.03, 0.12, 1.9, "plain", PALETTE.ink, { x: s * 0.67, y: 0.62, z: -0.1 });
    }
    windscreen(kit, 1.14, 0.88, 1.62, 0.86, 0.12);
    kit.box(1.1, 0.3, 0.5, "plain", "#7d2b2b", { y: 0.75, z: -0.75 });
    lights(0.4, 0.75, 1.34, -1.34);
    wheels(kit, 0.3, [[0, 0.95], [-0.58, -0.8], [0.58, -0.8]]);
  } else if (kind === "okada") {
    for (const z of [-0.68, 0.68]) {
      kit.add(new THREE.TorusGeometry(0.25, 0.06, 8, 22).rotateY(Math.PI / 2), "plain", "#1c1a19", { y: 0.31, z });
      kit.cylinder(0.07, 0.07, 0.14, "plain", "#b9b4a8", { x: 0.07, y: 0.31, z, rz: Math.PI / 2 }, 10);
      for (const turn of [0, 1, 2]) kit.add(new THREE.BoxGeometry(0.02, 0.46, 0.03), "plain", "#b9b4a8", { y: 0.31, z, rx: (turn * Math.PI) / 3 });
    }
    for (const s of [-1, 1]) {
      kit.box(0.04, 0.78, 0.04, "plain", "#b9b4a8", { x: s * 0.1, y: 0.31, z: 0.68, rx: -0.34 });
      kit.box(0.04, 0.05, 0.62, "plain", "#2b2826", { x: s * 0.1, y: 0.36, z: -0.4 });
      kit.box(0.2, 0.04, 0.06, "plain", "#15181a", { x: s * 0.24, y: 0.36, z: 0.1 });
      kit.box(0.13, 0.05, 0.05, "plain", "#15181a", { x: s * 0.3, y: 1.045, z: 0.36 });
      kit.box(0.02, 0.2, 0.02, "plain", "#15181a", { x: s * 0.24, y: 1.07, z: 0.4 });
      kit.box(0.12, 0.07, 0.02, "plain", "#8fa6ad", { x: s * 0.26, y: 1.26, z: 0.4 });
    }
    kit.box(0.66, 0.035, 0.035, "plain", "#b9b4a8", { y: 1.05, z: 0.4 });
    kit.box(0.26, 0.24, 0.52, "paint", "#ffffff", { y: 0.66, z: 0.1 }, 0.09);
    kit.box(0.2, 0.12, 0.5, "paint", "#ffffff", { y: 0.62, z: -0.5 }, 0.04);
    kit.box(0.15, 0.03, 0.5, "paint", "#ffffff", { y: 0.65, z: 0.68, rx: 0.06 });
    kit.box(0.28, 0.12, 0.88, "plain", "#221f1e", { y: 0.76, z: -0.46 }, 0.05);
    kit.box(0.24, 0.3, 0.38, "plain", "#6d7274", { y: 0.33, z: 0.04 }, 0.04);
    kit.cylinder(0.045, 0.06, 0.75, "plain", "#c9c4b8", { x: -0.18, y: 0.3, z: -0.1, rx: -1.45 }, 10);
    kit.box(0.18, 0.18, 0.12, "plain", "#fff6da", { y: 0.84, z: 0.54 }, 0.05);
    kit.box(0.16, 0.08, 0.04, "plain", "#b8252b", { y: 0.7, z: -0.94 });
    kit.box(0.26, 0.14, 0.02, "plain", PALETTE.danfo, { y: 0.48, z: -0.96 });
  } else {
    kit.add(side([[-2.1, 0.45], [2.1, 0.45], [2.15, 0.85], [1.2, 0.94], [-1.6, 0.98], [-2.15, 0.96]], 1.8), "paint", "#ffffff");
    kit.add(side([[-1.0, 1.62], [0.45, 1.62], [0.35, 1.64], [-0.9, 1.64]], 1.62), "paint", "#ffffff");
    kit.box(1.6, 0.03, 2.4, "plain", "#2b2826", { y: 1.02, z: -0.3 });
    for (const x of [-0.42, 0.42]) kit.box(0.5, 0.4, 0.12, "plain", "#4a4440", { x, y: 1.02, z: -0.42 }, 0.04);
    kit.add(new THREE.TorusGeometry(0.17, 0.022, 6, 16), "plain", "#15181a", { x: 0.42, y: 1.12, z: 0.6, rx: -0.9 });
    windscreen(kit, 1.5, 0.76, 1.3, 0.86, 0.86);
    kit.add(new THREE.BoxGeometry(1.5, 0.76, 0.02), "glass", GLASS, { y: 1.3, z: -1.34, rx: 0.8 });
    for (const s of [-1, 1]) {
      kit.box(0.06, 0.62, 0.09, "paint", "#ffffff", { x: s * 0.84, y: 1.0, z: -0.42 });
      kit.box(0.06, 0.86, 0.08, "paint", "#ffffff", { x: s * 0.83, y: 1.0, z: 1.12, rx: -0.86 });
      kit.box(0.06, 0.84, 0.1, "paint", "#ffffff", { x: s * 0.83, y: 1.0, z: -1.62, rx: 0.8 });
      kit.add(pane([[-1.55, 1.02], [1.1, 1.02], [0.45, 1.58], [-1.0, 1.58]], s * 0.85), "glass", GLASS);
    }
    for (const z of [2.2, -2.2]) kit.box(1.75, 0.16, 0.14, "plain", "#2b2826", { y: 0.42, z });
    lights(0.66, 0.68, 2.24, -2.24);
    wheels(kit, 0.36, [[-0.82, 1.35], [0.82, 1.35], [-0.82, -1.3], [0.82, -1.3]]);
  }
}

/** Danfos, kekes and saloons that follow the street grid, honk, queue, and go round what will not move. */
export class Traffic {
  readonly group = new THREE.Group();
  readonly vehicles: Vehicle[] = [];
  /** A driver leans on the horn. */
  onHonk: (at: Vehicle) => void = () => undefined;
  private readonly meshes = new Map<Kind, THREE.InstancedMesh[]>();
  private readonly beams: THREE.InstancedMesh;
  private readonly random = seeded(31);
  private readonly placer = new THREE.Object3D();
  private readonly leaning = new THREE.Quaternion();
  /** Everybody who rides about: which vehicle, which seat. Every other keke and okada has a passenger. */
  readonly riders: { car: Vehicle; seat: Seat }[] = [];
  /** A bike goes over and throws whoever is on it. */
  onSpill: (car: Vehicle) => void = () => undefined;
  /** Who is in each junction. One at a time, so nobody meets in the middle. */
  private readonly claims = new Map<number, Vehicle>();

  constructor(materials: Materials, private readonly solids: Solids, mine: Point & { heading: number }) {
    const color = new THREE.Color();
    this.add("danfo", -1);
    Object.assign(this.vehicles[MINE], { ...mine, mode: "free", parked: true });
    for (const kind of Object.keys(COUNT) as Kind[]) {
      const kit = new Kit("home", []);
      shape(kind, kit);
      const meshes = kit.build(materials).children.flatMap((child) => {
        if (!(child instanceof THREE.Mesh)) return [];
        const mesh = new THREE.InstancedMesh(child.geometry, child.material, COUNT[kind]);
        const painted = (kind === "saloon" || kind === "okada") && child.material === materials.get("paint", "home");
        if (painted) for (let i = 0; i < COUNT[kind]; i++) mesh.setColorAt(i, color.set(PAINTS[i % PAINTS.length]));
        mesh.castShadow = mesh.receiveShadow = child.material !== materials.get("glass", "home");
        mesh.frustumCulled = false;
        this.group.add(mesh);
        return [mesh];
      });
      this.meshes.set(kind, meshes);
      for (let index = 0; index < COUNT[kind]; index++) this.relocate(this.add(kind, index), null);
    }
    for (const car of this.vehicles) {
      if (car.index < 0) continue;
      const taken = car.kind === "danfo" || car.index % 2 === 0 ? SEATS[car.kind] : SEATS[car.kind].slice(0, 1);
      for (const seat of taken) this.riders.push({ car, seat });
    }
    // Headlight beams on the road, seen once it is dark
    this.beams = new THREE.InstancedMesh(
      new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: "#ffe2a6", transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, map: beamTexture() }),
      this.vehicles.length
    );
    this.beams.frustumCulled = false;
    this.group.add(this.beams);
  }

  private add(kind: Kind, index: number) {
    const { halfWidth, halfLength } = VEHICLES[kind];
    const vehicle: Vehicle = {
      kind, index, halfWidth, halfLength, mode: "lane", parked: false, x: 0, z: 0, heading: 0, speed: 0, vx: 0, vz: 0,
      pose: { y: 0, turn: new THREE.Quaternion() }, from: 0, to: 0, then: 0, done: 0, turning: false,
      side: 0, passing: false, waited: 0, backing: 0, tilt: 0, honkIn: 0, resting: 0,
      drawn: { at: new THREE.Vector3(), turn: new THREE.Quaternion(), heading: 0 },
    };
    this.vehicles.push(vehicle);
    return vehicle;
  }

  /** Starts a vehicle again on an empty stretch of road, out of sight of `viewer`. */
  private relocate(car: Vehicle, viewer: Point | null) {
    for (let tries = 0; tries < 40; tries++) {
      const from = Math.floor(this.random() * JUNCTIONS.length);
      const to = this.pick(from, -1);
      const lane = this.lane(from, to);
      const spot = { from, to, then: this.pick(to, from), done: this.random() * lane.length, turning: false, side: 0, passing: false, waited: 0, backing: 0, speed: 5 };
      const box = { ...car, x: lane.start.x + lane.dx * spot.done, z: lane.start.z + lane.dz * spot.done, heading: Math.atan2(lane.dx, lane.dz) };
      if (viewer && Math.hypot(box.x - viewer.x, box.z - viewer.z) < 100) continue;
      if (this.solids.blocks(box) || this.vehicles.some((other) => other !== car && boxesTouch(box, other, 3))) continue;
      this.release(car);
      Object.assign(car, spot, { x: box.x, z: box.z, heading: box.heading, mode: "lane", parked: false });
      return true;
    }
    return false;
  }

  /** Its own people are in it: not left somewhere, and not taken by the player. */
  isManned(car: Vehicle) {
    return car.mode === "lane" || (car.mode === "free" && !car.parked);
  }

  private release(car: Vehicle) {
    for (const [junction, holder] of this.claims) if (holder === car) this.claims.delete(junction);
  }

  private pick(at: number, avoid: number) {
    const options = JUNCTIONS[at].next.filter((n) => n !== avoid);
    return options[Math.floor(this.random() * options.length)];
  }

  /** Start and end of the lane between two junctions, on the right-hand side. */
  private lane(from: number, to: number) {
    const a = JUNCTIONS[from], b = JUNCTIONS[to];
    const length = Math.hypot(b.x - a.x, b.z - a.z);
    const dx = (b.x - a.x) / length, dz = (b.z - a.z) / length;
    const x = -dz * LANE, z = dx * LANE;
    return {
      dx, dz, length: length - TURN_IN * 2,
      start: { x: a.x + dx * TURN_IN + x, z: a.z + dz * TURN_IN + z },
      end: { x: b.x - dx * TURN_IN + x, z: b.z - dz * TURN_IN + z },
    };
  }

  /** Reads back the vehicles the physics is moving. Call after its step. */
  sync(physics: Physics) {
    this.vehicles.forEach((car, i) => {
      if (car.mode === "lane") return;
      const driven = car.mode === "driven" ? physics.driven() : null;
      const state = driven ?? physics.carState(i);
      if (!state) return;
      car.vx = driven ? Math.sin(driven.heading) * driven.speed : "vx" in state ? state.vx : 0;
      car.vz = driven ? Math.cos(driven.heading) * driven.speed : "vz" in state ? state.vz : 0;
      Object.assign(car, { x: state.at.x, z: state.at.z, heading: state.heading, speed: driven ? driven.speed : Math.hypot(car.vx, car.vz) });
      car.pose.y = state.at.y;
      car.pose.turn.set(state.turn.x, state.turn.y, state.turn.z, state.turn.w);
    });
  }

  update(dt: number, onFoot: readonly Obstacle[], viewer: Point, physics: Physics) {
    this.shunt(dt, viewer, physics);
    this.vehicles.forEach((car, i) => {
      if (car.mode === "lane") this.steer(car, dt, onFoot, viewer);
      if (car.mode === "free" && i !== MINE) this.recover(car, i, dt, viewer, physics);
    });
  }

  /** Anything moving that is about to hit a vehicle in its lane sets it free, so the physics can work out the crash. */
  private shunt(dt: number, viewer: Point, physics: Physics) {
    for (const hitter of this.vehicles) {
      if (hitter.mode === "lane" || Math.abs(hitter.speed) < SHUNT || Math.hypot(hitter.x - viewer.x, hitter.z - viewer.z) > 40) continue;
      this.vehicles.forEach((car, i) => {
        if (car.mode !== "lane" || !boxesTouch(hitter, car, 0.15 + Math.abs(hitter.speed) * dt * 1.5)) return;
        const vx = Math.sin(car.heading) * car.speed, vz = Math.cos(car.heading) * car.speed;
        const dx = car.x - hitter.x, dz = car.z - hitter.z;
        const closing = ((hitter.vx - vx) * dx + (hitter.vz - vz) * dz) / (Math.hypot(dx, dz) || 1);
        if (closing < SHUNT) return;
        this.release(car);
        Object.assign(car, { mode: "free", parked: car.kind === "okada", backing: 0, resting: 0, vx, vz });
        physics.loosen(i, car, car.heading, vx, vz);
        if (car.kind === "okada") this.onSpill(car);
        this.onHonk(car);
      });
    }
  }

  /** A knocked vehicle comes to rest, then finds its lane again. */
  private recover(car: Vehicle, i: number, dt: number, viewer: Point, physics: Physics) {
    const far = Math.hypot(car.x - viewer.x, car.z - viewer.z);
    if (far > SEEN_M && this.relocate(car, viewer)) return physics.tighten(i);
    if (car.parked) return;
    car.resting = Math.abs(car.speed) < 0.25 ? car.resting + dt : 0;
    if (car.resting < SETTLE_S) return;
    // The nearest lane that runs roughly the way it is facing, if it can get there without hitting anything
    let best: { from: number; to: number; along: number; side: number; score: number } | null = null;
    JUNCTIONS.forEach((_, from) => {
      for (const to of JUNCTIONS[from].next) {
        const lane = this.lane(from, to);
        const rx = car.x - lane.start.x, rz = car.z - lane.start.z;
        const along = rx * lane.dx + rz * lane.dz;
        const side = -rx * lane.dz + rz * lane.dx;
        if (along < 0 || along > lane.length || Math.abs(side) > 6) continue;
        const score = Math.abs(side) + (1 - (Math.sin(car.heading) * lane.dx + Math.cos(car.heading) * lane.dz)) * 4;
        if (!best || score < best.score) best = { from, to, along, side, score };
      }
    });
    const found = best as { from: number; to: number; along: number; side: number } | null;
    if (!found) return;
    Object.assign(car, { mode: "lane", from: found.from, to: found.to, then: this.pick(found.to, found.from), done: found.along, side: found.side, turning: false, passing: false, waited: 0, backing: 0, speed: 0, resting: 0 });
    physics.tighten(i);
  }

  /** Where the vehicle would be on its lane or curve. Null once the curve is finished. */
  private place(car: Vehicle, done: number, side: number, turning: boolean) {
    const lane = this.lane(car.from, car.to);
    let x: number, z: number, heading: number;
    if (!turning) {
      x = lane.start.x + lane.dx * done;
      z = lane.start.z + lane.dz * done;
      heading = Math.atan2(lane.dx, lane.dz);
    } else {
      const { a, b, c, length } = this.curve(car);
      const t = Math.min(1, done / length);
      const u = 1 - t;
      x = u * u * a.x + 2 * u * t * b.x + t * t * c.x;
      z = u * u * a.z + 2 * u * t * b.z + t * t * c.z;
      heading = Math.atan2(u * (b.x - a.x) + t * (c.x - b.x), u * (b.z - a.z) + t * (c.z - b.z));
    }
    return { x: x - Math.cos(heading) * side, z: z + Math.sin(heading) * side, heading };
  }

  private curve(car: Vehicle) {
    const lane = this.lane(car.from, car.to), next = this.lane(car.to, car.then);
    const a = lane.end, c = next.start;
    // Control point: where the two lanes would meet
    const straight = Math.abs(lane.dx * next.dx + lane.dz * next.dz) > 0.5;
    const b = straight ? { x: (a.x + c.x) / 2, z: (a.z + c.z) / 2 } : Math.abs(lane.dx) > 0.5 ? { x: c.x, z: a.z } : { x: a.x, z: c.z };
    return { a, b, c, length: (Math.hypot(b.x - a.x, b.z - a.z) + Math.hypot(c.x - b.x, c.z - b.z)) * 0.85 + 0.01 };
  }

  private steer(car: Vehicle, dt: number, onFoot: readonly Obstacle[], viewer: Point) {
    const lane = this.lane(car.from, car.to);
    const [sin, cos] = this.bearing(car);
    const look = car.halfLength + (car.passing ? 8 : 5) + (car.speed * car.speed) / (2 * BRAKE) * 1.4;
    car.honkIn -= dt;

    /** Metres of clear road up to something, from the front bumper. Null when it is not in the way. */
    const gapTo = (p: Point, halfWidth: number, halfLength: number, ahead = look) => {
      const dx = p.x - car.x, dz = p.z - car.z;
      const along = dx * sin + dz * cos;
      if (along < 0 || along > ahead + halfLength || Math.abs(dx * cos - dz * sin) > car.halfWidth + halfWidth + CLEAR_M) return null;
      return Math.max(0, along - car.halfLength - halfLength);
    };
    const footprint = (o: Vehicle): [number, number] => {
      const turn = Math.abs(Math.cos(o.heading - car.heading)), cross = Math.abs(Math.sin(o.heading - car.heading));
      return [o.halfWidth * turn + o.halfLength * cross, o.halfLength * turn + o.halfWidth * cross];
    };

    let clear = Infinity; // road ahead
    let obstacle: { p: Point; halfWidth: number; halfLength: number } | null = null; // something that will not move by itself
    let person = false;
    for (const p of onFoot) {
      const gap = gapTo(p, p.radius, p.radius);
      if (gap === null || gap >= clear) continue;
      clear = gap;
      obstacle = { p, halfWidth: p.radius, halfLength: p.radius };
      person = true;
    }
    for (const other of this.vehicles) {
      if (other === car || Math.abs(other.x - car.x) > 30 || Math.abs(other.z - car.z) > 30) continue;
      // Mid-turn, those waiting at the other corners swing past the nose but are not in the way
      if (car.turning && other.mode === "lane" && (other.from !== car.to || other.to !== car.then)) continue;
      const size = footprint(other);
      const gap = gapTo(other, ...size);
      if (gap === null || gap >= clear) continue;
      clear = gap;
      person = false;
      // Whoever is in front wants to come back: give them the room
      if (other.mode === "lane" && other.backing > 0 && gap < 1.5 && car.backing <= 0 && Math.cos(other.heading - car.heading) > 0.7) car.backing = 1.5;
      obstacle = other.mode === "lane" ? null : { p: other, halfWidth: size[0], halfLength: size[1] };
    }

    // The horn first, then the brakes
    if (obstacle && car.honkIn <= 0 && (person || car.waited > 1)) {
      car.honkIn = 2.2 + (car.index % 3) * 0.5;
      this.onHonk(car);
    }
    if (car.backing > 0) return this.reverse(car, dt, onFoot, lane.length, viewer);
    const heldUp = clear < 2.5 && car.speed < 1;
    car.waited = heldUp ? car.waited + dt : Math.max(0, car.waited - dt);

    // Round it, once it is plain that it will not move
    let goal = car.passing ? car.side : 0;
    const tight = car.passing ? car.waited > 0.8 && clear < 1.2 : car.waited > PATIENCE_S && clear < ROOM_M - 0.5;
    if (obstacle && tight && car.done > 1 && this.roomBehind(car, onFoot) > 1) {
      // Too close to pull out: back first
      car.backing = ROOM_M - clear;
      return;
    }
    if (obstacle && (car.passing || car.waited > PATIENCE_S)) {
      const dx = obstacle.p.x - car.x, dz = obstacle.p.z - car.z;
      const theirs = car.side - dx * cos + dz * sin;
      const room = car.halfWidth + obstacle.halfWidth + CLEAR_M + 0.1;
      const far = dx * sin + dz * cos + obstacle.halfLength + car.halfLength + 9;
      const open = [theirs - room, theirs + room].filter((side) => side > MOST_LEFT && side < MOST_RIGHT && this.isOpen(car, side, far, obstacle?.p ?? null, onFoot, footprint));
      if (open.length) {
        goal = open.reduce((a, b) => (Math.abs(b - car.side) < Math.abs(a - car.side) ? b : a));
        car.passing = true;
      }
    } else if (car.passing && this.isOpen(car, 0, car.halfLength + 8, null, onFoot, footprint)) {
      car.passing = false;
      goal = 0;
    }

    // Whole junctions are taken one at a time, and only when there is room on the far side
    let stopIn = clear - 1.2;
    if (!car.turning) {
      const left = lane.length - car.done;
      if (left < 16 && this.claims.get(car.to) !== car) {
        const exit = this.lane(car.to, car.then);
        const beyond = { ...car, x: exit.start.x + exit.dx * 2, z: exit.start.z + exit.dz * 2, heading: Math.atan2(exit.dx, exit.dz) };
        const full = this.vehicles.some((o) => o !== car && boxesTouch(beyond, o, 1));
        // The first in the queue, or two cars in one lane would each wait for the other
        const first = !this.vehicles.some((o) => o !== car && o.mode === "lane" && !o.turning && o.from === car.from && o.to === car.to && o.done > car.done);
        if (first && !full && !this.claims.has(car.to) && left < 9) this.claims.set(car.to, car);
        else stopIn = Math.min(stopIn, left - car.halfLength); // nose behind the line, clear of whoever is turning
        if (full && car.speed < 0.5 && this.random() < dt * 0.25) car.then = this.pick(car.to, car.from);
      }
    }
    const cruise = car.passing || Math.abs(car.side) > 0.4 ? PASSING : car.turning ? 5 : { keke: 8, okada: 11.5, danfo: 10.5, saloon: 10.5 }[car.kind];
    // While pulling out, no faster than leaves time to be clear of it sideways
    const across = Math.abs(goal - car.side);
    const pulling = car.passing && across > 0.1 && clear < 8;
    const want = pulling ? Math.min(PASSING, Math.max(0.3, (clear - 0.9) / across)) : Math.min(cruise, stopIn <= 0 ? 0 : Math.sqrt(2 * BRAKE * stopIn) * 0.85);
    car.speed += Math.max(-BRAKE * 1.6 * dt, Math.min(3.5 * dt, want - car.speed));
    if (car.speed < 0.02 && want === 0) car.speed = 0;

    // A vehicle slides over only as it rolls
    const over = Math.min(1.7, 0.7 + car.speed * 0.5) * dt;
    const side = car.side + Math.max(-over, Math.min(over, goal - car.side));
    this.move(car, dt, side, lane.length, viewer);
  }

  /** Which way the road goes, not where the nose points: a vehicle pulling out still has to get past what is in its lane. */
  private bearing(car: Vehicle): [sin: number, cos: number] {
    if (car.turning) return [Math.sin(car.heading), Math.cos(car.heading)];
    const { dx, dz } = this.lane(car.from, car.to);
    return [dx, dz];
  }

  /** Metres free behind the tail, up to a few. */
  private roomBehind(car: Vehicle, onFoot: readonly Obstacle[]) {
    const sin = Math.sin(car.heading), cos = Math.cos(car.heading);
    let room = 5;
    const look = (p: Point, across: number, along: number) => {
      const dx = p.x - car.x, dz = p.z - car.z;
      const behind = -(dx * sin + dz * cos);
      if (behind > 0 && Math.abs(dx * cos - dz * sin) < car.halfWidth + across + 0.2) room = Math.min(room, behind - car.halfLength - along);
    };
    for (const p of onFoot) look(p, p.radius, p.radius);
    for (const o of this.vehicles) {
      if (o === car || Math.abs(o.x - car.x) > 12 || Math.abs(o.z - car.z) > 12) continue;
      const turn = Math.abs(Math.cos(o.heading - car.heading)), cross = Math.abs(Math.sin(o.heading - car.heading));
      look(o, o.halfWidth * turn + o.halfLength * cross, o.halfLength * turn + o.halfWidth * cross);
    }
    return room;
  }

  /** Backs up in a straight line, until there is room to pull out or something is in the way behind. */
  private reverse(car: Vehicle, dt: number, onFoot: readonly Obstacle[], laneLength: number, viewer: Point) {
    const room = this.roomBehind(car, onFoot) - GAP_M - 0.3;
    if (room <= 0 || car.done <= 0.2) car.backing = 0;
    const want = car.backing > 0 ? -Math.min(REVERSE, Math.sqrt(2 * BRAKE * room) * 0.6, 0.5 + car.backing * 2) : 0;
    car.speed += Math.max(-3 * dt, Math.min(BRAKE * dt, want - car.speed));
    car.backing = Math.max(0, car.backing + Math.min(0, car.speed) * dt);
    if (car.backing > 0) return this.move(car, dt, car.side, laneLength, viewer);
    // There is room now, so go round at once
    Object.assign(car, { speed: 0, waited: PATIENCE_S + 0.5 });
  }

  /** Is the road empty at this distance from the lane, for `far` metres? */
  private isOpen(car: Vehicle, side: number, far: number, except: Point | null, onFoot: readonly Obstacle[], footprint: (o: Vehicle) => [number, number]) {
    const [sin, cos] = this.bearing(car);
    const inPath = (p: Point, halfWidth: number, halfLength: number, reach: number) => {
      const dx = p.x - car.x, dz = p.z - car.z;
      const along = dx * sin + dz * cos;
      const across = car.side - dx * cos + dz * sin;
      return along > -halfLength - car.halfLength && along < reach + halfLength && Math.abs(across - side) < car.halfWidth + halfWidth + CLEAR_M;
    };
    if (onFoot.some((p) => p !== except && inPath(p, p.radius, p.radius, far))) return false;
    return !this.vehicles.some((o) => {
      if (o === car || o === except) return false;
      // Whoever is coming the other way needs longer
      const oncoming = o.mode === "lane" && Math.cos(o.heading - car.heading) < -0.5 ? 14 : 0;
      return inPath(o, ...footprint(o), far + oncoming);
    });
  }

  /** Takes the step, unless it would put this vehicle inside another one, a wall or a post. */
  private move(car: Vehicle, dt: number, side: number, laneLength: number, viewer: Point) {
    let { done, turning } = car;
    done = Math.max(0, done + car.speed * dt);
    if (!turning && done >= laneLength) {
      if (this.claims.get(car.to) !== car) done = laneLength;
      else {
        turning = true;
        done -= laneLength;
      }
    }
    const at = this.place(car, done, side, turning);
    const lean = dt > 0 ? Math.atan2(side - car.side, Math.max(0.04, Math.abs(car.speed) * dt)) : 0;
    const heading = at.heading - Math.max(-0.5, Math.min(0.5, lean));
    const turn = Math.atan2(Math.sin(heading - car.heading), Math.cos(heading - car.heading));
    const next = { ...at, heading: car.heading + turn * (1 - Math.exp(-9 * dt)), halfWidth: car.halfWidth, halfLength: car.halfLength };
    const worse = (other: Box) =>
      boxesTouch(next, other, GAP_M) &&
      // Already touching, after a shunt: moving apart is fine
      (!boxesTouch(car, other, GAP_M) || Math.hypot(next.x - other.x, next.z - other.z) < Math.hypot(car.x - other.x, car.z - other.z) + 1e-4);
    if (this.vehicles.some((o) => o !== car && worse(o)) || (this.solids.blocks(next) && !this.solids.blocks(car))) {
      // Nose against something it did not see coming: back off and try again
      car.backing = car.speed > 0 && car.waited > PATIENCE_S ? 1.6 : 0;
      car.speed = 0;
      car.waited += dt;
      // Hopelessly boxed in: start again elsewhere, but never while someone is watching
      if (car.waited > 12 && Math.hypot(car.x - viewer.x, car.z - viewer.z) > 60) this.relocate(car, viewer);
      return;
    }
    Object.assign(car, { x: next.x, z: next.z, heading: next.heading, side, done, turning });
    car.vx = Math.sin(car.heading) * car.speed;
    car.vz = Math.cos(car.heading) * car.speed;
    if (turning && done >= this.curve(car).length) {
      const rest = done - this.curve(car).length;
      Object.assign(car, { from: car.to, to: car.then, then: this.pick(car.then, car.to), done: rest, turning: false });
    }
    // Out of the junction once the tail is
    if (!car.turning && this.claims.get(car.from) === car && car.done > 3.5) this.claims.delete(car.from);
  }

  /** The vehicle close enough to climb into, if any. */
  nearest(p: Point, reach: number) {
    let best: { i: number; d: number } | null = null;
    for (let i = 0; i < this.vehicles.length; i++) {
      const car = this.vehicles[i];
      if (car.mode === "driven" || Math.abs(car.speed) > 4) continue;
      const d = boxDistance(p, car);
      if (d < (best?.d ?? reach)) best = { i, d };
    }
    return best?.i ?? -1;
  }

  /** Leaves its lane because the player has taken it. */
  take(i: number) {
    this.release(this.vehicles[i]);
    this.vehicles[i].mode = "driven";
  }

  /** Puts the models where the vehicles are, nearby ones only. */
  draw(viewer: Point, night: number, dt: number) {
    const o = this.placer;
    this.vehicles.forEach((car, i) => {
      const meshes = car.index < 0 ? [] : this.meshes.get(car.kind) ?? [];
      const seen = Math.hypot(car.x - viewer.x, car.z - viewer.z) < SEEN_M;
      o.scale.setScalar(seen ? 1 : 0);
      if (car.mode === "lane") {
        const y = groundHeight(car.x, car.z);
        const ahead = groundHeight(car.x + Math.sin(car.heading) * 2, car.z + Math.cos(car.heading) * 2);
        o.position.set(car.x, y, car.z);
        o.rotation.set(-Math.atan2(ahead - y, 2), car.heading, 0, "YXZ");
      } else {
        o.position.set(car.x, car.pose.y, car.z);
        o.quaternion.copy(car.pose.turn);
      }
      const { drawn } = car;
      if (car.kind === "okada" && dt > 0) {
        const bend = Math.atan2(Math.sin(car.heading - drawn.heading), Math.cos(car.heading - drawn.heading)) / dt;
        const want = Math.max(-0.5, Math.min(0.5, Math.atan((car.speed * bend) / 9.8)));
        car.tilt += (want - car.tilt) * (1 - Math.exp(-6 * dt));
        o.quaternion.multiply(this.leaning.setFromAxisAngle(FORWARD, -car.tilt));
      }
      drawn.heading = car.heading;
      drawn.at.copy(o.position);
      drawn.turn.copy(o.quaternion);
      o.updateMatrix();
      for (const mesh of meshes) mesh.setMatrixAt(car.index, o.matrix);
      // Lights off once it is left
      const reach = car.halfLength + 4.6;
      const x = car.x + Math.sin(car.heading) * reach, z = car.z + Math.cos(car.heading) * reach;
      o.position.set(x, groundHeight(x, z) + 0.12, z);
      o.rotation.set(0, car.heading, 0, "YXZ");
      if (seen && !(car.mode === "free" && car.parked)) o.scale.set(4.4, 1, 9);
      else o.scale.setScalar(0);
      o.updateMatrix();
      this.beams.setMatrixAt(i, o.matrix);
    });
    for (const meshes of this.meshes.values()) for (const mesh of meshes) mesh.instanceMatrix.needsUpdate = true;
    this.beams.instanceMatrix.needsUpdate = true;
    if (this.beams.material instanceof THREE.MeshBasicMaterial) this.beams.material.opacity = night * 0.5;
    this.beams.visible = night > 0.05;
  }
}

function beamTexture() {
  const canvas = document.createElement("canvas");
  canvas.width = 32;
  canvas.height = 64;
  const g = canvas.getContext("2d");
  if (g) {
    const fade = g.createRadialGradient(16, 64, 2, 16, 44, 40);
    fade.addColorStop(0, "#fff");
    fade.addColorStop(1, "#000");
    g.fillStyle = "#000";
    g.fillRect(0, 0, 32, 64);
    g.fillStyle = fade;
    g.fillRect(2, 0, 28, 64);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.flipY = false;
  return texture;
}
