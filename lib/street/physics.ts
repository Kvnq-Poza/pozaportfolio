import RAPIER from "@dimforge/rapier3d-compat";
import type { Point } from "./config";
import type { Collider } from "./kit";
import { BLOCKS, BLOCK_HALF, BRIDGE, ISLAND, KERB_HEIGHT, LAND, MAINLAND, bridgeHeight, groundHeight, shoreline } from "./map";

interface Vec {
  x: number;
  y: number;
  z: number;
}
export interface Pose {
  at: Vec;
  turn: Vec & { w: number };
}
export type LooseShape = "ball" | "drum" | "crate";

// Who can touch whom
const SOLID = 1, POLE = 2, FEET_EDGE = 4, WHEEL_EDGE = 8, PLAYER = 16, BUS = 32, CAR = 64, PERSON = 128, LOOSE = 256, GOAT = 512, FALLEN = 1024;
const EVERYTHING = 0xffff;
const groups = (is: number, touches: number) => (is << 16) | touches;
const PLAYER_GROUPS = groups(PLAYER, SOLID | POLE | FEET_EDGE | BUS | CAR | PERSON | LOOSE | GOAT | FALLEN);
const CAMERA_GROUPS = groups(EVERYTHING, SOLID);
const WHEEL_GROUPS = groups(BUS, SOLID);

const GRAVITY = 16; // m/s²
const POLE_M = 0.35; // footprints thinner than this are posts and trunks: round, and seen past by the camera
const CAPSULE = { half: 0.65, radius: 0.5 };
const FEET = CAPSULE.half + CAPSULE.radius; // centre of the capsule above the ground
const NEAR_M = 45; // people and cars further away than this need no body
const WATER_Y = -2.5;

export type VehicleKind = "danfo" | "keke" | "saloon" | "okada";
interface Spec {
  mass: number; // kg
  top: number; // m/s
  accel: number; // m/s²
  halfWidth: number;
  halfLength: number;
  height: number;
  wheelBase: number; // m
  track: number; // m, middle to wheel
  radius: number; // m, of a wheel
  /** Height of the middle of its mass. Low keeps it upright. */
  middle: number;
}
export const VEHICLES: Record<VehicleKind, Spec> = {
  danfo: { mass: 2000, top: 23, accel: 13, halfWidth: 1.12, halfLength: 2.65, height: 2.55, wheelBase: 3.15, track: 0.94, radius: 0.46, middle: 0.42 },
  saloon: { mass: 1250, top: 28, accel: 15, halfWidth: 0.96, halfLength: 2.25, height: 1.68, wheelBase: 2.65, track: 0.82, radius: 0.36, middle: 0.42 },
  keke: { mass: 480, top: 15, accel: 9, halfWidth: 0.7, halfLength: 1.4, height: 2.16, wheelBase: 1.8, track: 0.58, radius: 0.3, middle: 0.42 },
  // Two wheels to look at, four to stand on: the lean is only drawn
  okada: { mass: 260, top: 25, accel: 13, halfWidth: 0.36, halfLength: 1.05, height: 1.2, wheelBase: 1.36, track: 0.34, radius: 0.31, middle: 0.1 },
};
const DRIVE = {
  brake: 24, // m/s²
  coast: 1.4, // m/s²
  sideGrip: 13, // m/s², the hardest it will corner before easing the steering
  travel: 0.34,
  stiffness: 32,
};
const SAG = GRAVITY / (4 * DRIVE.stiffness);
const hubHeight = (spec: Spec) => spec.radius + DRIVE.travel - SAG;
const wheelSpots = ({ track, wheelBase }: Spec) => [[-track, wheelBase / 2 + 0.02], [track, wheelBase / 2 + 0.02], [-track, 0.02 - wheelBase / 2], [track, 0.02 - wheelBase / 2]];

/** The one vehicle being driven, sprung on real wheels. There is one of these for each kind. */
interface Rig {
  spec: Spec;
  body: RAPIER.RigidBody;
  shape: RAPIER.Collider;
  vehicle: RAPIER.DynamicRayCastVehicleController;
}

export const FALLERS = 8; // how many people can be on the ground at once
export const MIDDLE_M = 1.06; // a person's middle above their feet
const KNOCK = 2.2; // m/s of sudden change that counts as a knock
const CRASH = 2.5;
const flat = (heading: number) => ({ x: 0, y: Math.sin(heading / 2), z: 0, w: Math.cos(heading / 2) });
const upright = { x: 0, y: 0, z: 0, w: 1 };
const still = { x: 0, y: 0, z: 0 };
const headingOf = (q: Vec & { w: number }) => Math.atan2(2 * (q.x * q.z + q.w * q.y), 1 - 2 * (q.x * q.x + q.y * q.y));

/**
 * The rigid-body world: every solid thing in the city, and everything that
 * moves through it. Knows nothing about drawing, so it can be tested alone.
 */
export class Physics {
  /** Something loose was hit hard enough to hear. */
  onKnock: (at: Point, force: number) => void = () => undefined;
  /** The player's vehicle ran into something. */
  onCrash: (force: number) => void = () => undefined;

  private readonly world = new RAPIER.World({ x: 0, y: -GRAVITY, z: 0 });
  private readonly walker: RAPIER.KinematicCharacterController;
  private readonly player: RAPIER.Collider;
  private readonly rigs: Record<VehicleKind, Rig>;
  /** The rig in use, if anyone is driving. */
  private rig: Rig | null = null;
  private readonly fallen: RAPIER.RigidBody[];
  private readonly people: RAPIER.Collider[];
  private readonly cars: RAPIER.Collider[];
  private readonly loose: { body: RAPIER.RigidBody; home: Vec; last: Vec }[] = [];
  private readonly goats: RAPIER.RigidBody[] = [];
  /** The cars and people close enough to have a body. */
  private readonly nearby = new Set<RAPIER.Collider>();
  private readonly probe = new RAPIER.Ball(0.3);
  private steer = 0;
  private speed = 0;
  private tipped = 0;

  static async create(solids: Collider[], people: number, cars: VehicleKind[]) {
    await RAPIER.init();
    return new Physics(solids, people, cars);
  }

  private constructor(solids: Collider[], people: number, cars: VehicleKind[]) {
    const { world } = this;
    this.buildGround();
    for (const s of solids) {
      const pole = s.hw < POLE_M && s.hd < POLE_M;
      const half = pole ? 4 : s.h / 2;
      const shape = pole ? RAPIER.ColliderDesc.cylinder(half, s.hw) : RAPIER.ColliderDesc.cuboid(s.hw, half, s.hd);
      world.createCollider(
        shape.setTranslation(s.x, groundHeight(s.x, s.z) + half, s.z).setFriction(0.4).setCollisionGroups(groups(pole ? POLE : SOLID, EVERYTHING))
      );
    }
    for (const onFoot of [true, false]) {
      const edge = onFoot ? groups(FEET_EDGE, PLAYER | FALLEN) : groups(WHEEL_EDGE, BUS | CAR | GOAT);
      for (const w of shoreline(onFoot)) {
        world.createCollider(RAPIER.ColliderDesc.cuboid(w.hw, 10, w.hd).setTranslation(w.x, 6, w.z).setFriction(0).setCollisionGroups(edge));
      }
    }

    const standing = (radius: number, half: number, is: number, touches: number) => {
      const body = world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(0, -50, 0));
      return world.createCollider(RAPIER.ColliderDesc.capsule(half, radius).setCollisionGroups(groups(is, touches)), body);
    };
    this.player = standing(CAPSULE.radius, CAPSULE.half, PLAYER, BUS | CAR | LOOSE | GOAT | FALLEN);
    this.people = Array.from({ length: people }, () => standing(0.36, 0.7, PERSON, PLAYER | LOOSE | GOAT | FALLEN));
    // Cars follow their lanes until something hits them, then they are ordinary heavy things
    this.cars = cars.map((kind) => {
      const { halfWidth, halfLength, height, mass } = VEHICLES[kind];
      const body = world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(0, -50, 0).setLinearDamping(0.4).setAngularDamping(1.5).setCcdEnabled(true));
      return world.createCollider(
        RAPIER.ColliderDesc.roundCuboid(halfWidth - 0.15, height / 2 - 0.15, halfLength - 0.15, 0.15).setTranslation(0, height / 2, 0)
          .setMassProperties(mass, { x: 0, y: 0.45 - height / 2, z: 0 }, { x: mass * 2.4, y: mass * 2.6, z: mass * 0.8 }, upright).setFriction(0.6).setRestitution(0.15)
          .setCollisionGroups(groups(CAR, EVERYTHING & ~(FEET_EDGE | PERSON))),
        body
      );
    });
    this.fallen = Array.from({ length: FALLERS }, () => {
      const body = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(0, -50, 0).setLinearDamping(0.35).setAngularDamping(1.6).setCcdEnabled(true).setEnabled(false));
      world.createCollider(RAPIER.ColliderDesc.capsule(0.68, 0.34).setMass(70).setFriction(0.9).setRestitution(0.2).setCollisionGroups(groups(FALLEN, EVERYTHING & ~WHEEL_EDGE)), body);
      return body;
    });
    for (const collider of [...this.people, ...this.cars]) collider.parent()?.setEnabled(false); // until someone is near

    this.walker = world.createCharacterController(0.02);
    this.walker.enableAutostep(0.4, 0.15, false);
    this.walker.enableSnapToGround(0.35);
    this.walker.setApplyImpulsesToDynamicBodies(true);
    this.walker.setCharacterMass(70);

    this.rigs = { danfo: this.createRig(VEHICLES.danfo), saloon: this.createRig(VEHICLES.saloon), keke: this.createRig(VEHICLES.keke), okada: this.createRig(VEHICLES.okada) };
    // Crashes at speed: stiff enough that bodywork does not sink into bodywork
    world.integrationParameters.numSolverIterations = 8;
    world.integrationParameters.contact_natural_frequency = 60;
    world.timestep = 1 / 60;
    world.step();
  }

  dispose() {
    this.world.free();
  }

  private createRig(spec: Spec): Rig {
    const { world } = this;
    const { mass, halfWidth, halfLength, height, radius, middle } = spec;
    // Heavy and low, so it leans on its springs instead of falling over
    const body = world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic().setTranslation(0, -80, 0).setAngularDamping(1.2).setCanSleep(false).setCcdEnabled(true).setEnabled(false)
        .setAdditionalMassProperties(mass, { x: 0, y: middle, z: 0 }, { x: mass * 2.6, y: mass * 2.8, z: mass * 0.75 }, upright)
    );
    // Clear of the kerbs
    const tall = (height - 0.55) / 2;
    const shape = world.createCollider(
      RAPIER.ColliderDesc.roundCuboid(halfWidth - 0.15, tall - 0.15, halfLength - 0.15, 0.15).setTranslation(0, 0.55 + tall, 0).setDensity(0).setFriction(0.15).setRestitution(0.1)
        .setCollisionGroups(groups(BUS, SOLID | POLE | WHEEL_EDGE | CAR | LOOSE | GOAT | PLAYER | FALLEN)),
      body
    );
    // Bumper: reaches low enough to hit small things, without scraping on kerbs
    world.createCollider(
      RAPIER.ColliderDesc.cuboid(halfWidth - 0.04, 0.35, halfLength - 0.05).setTranslation(0, 0.55, 0).setDensity(0).setFriction(0.2).setCollisionGroups(groups(BUS, LOOSE | GOAT | FALLEN)),
      body
    );
    const vehicle = world.createVehicleController(body);
    wheelSpots(spec).forEach(([x, z], i) => {
      vehicle.addWheel({ x, y: hubHeight(spec), z }, { x: 0, y: -1, z: 0 }, { x: -1, y: 0, z: 0 }, DRIVE.travel, radius);
      vehicle.setWheelSuspensionStiffness(i, DRIVE.stiffness);
      vehicle.setWheelSuspensionCompression(i, 5);
      vehicle.setWheelSuspensionRelaxation(i, 6.5);
      vehicle.setWheelMaxSuspensionTravel(i, 0.3);
      vehicle.setWheelMaxSuspensionForce(i, 60_000);
      vehicle.setWheelFrictionSlip(i, 1.9);
    });
    return { spec, body, shape, vehicle };
  }

  private buildGround() {
    const { world } = this;
    const slab = (x: number, z: number, hw: number, hd: number, top: number, thick = 1) =>
      world.createCollider(
        RAPIER.ColliderDesc.cuboid(hw, thick, hd).setTranslation(x, top - thick, z).setFriction(0.9).setCollisionGroups(groups(SOLID, EVERYTHING))
      );
    for (const land of [MAINLAND, ISLAND]) slab(land.x, land.z, land.hw, land.hd, 0);
    for (const walk of LAND) if (walk.walkOnly) slab(walk.x, walk.z, walk.hw, walk.hd, 0.1, 0.2);
    for (const b of BLOCKS) slab(b.x, b.z, BLOCK_HALF, BLOCK_HALF, KERB_HEIGHT);
    const spans = 48;
    const points: number[] = [];
    const faces: number[] = [];
    for (let i = 0; i <= spans; i++) {
      const x = BRIDGE.x - BRIDGE.hw + (BRIDGE.hw * 2 * i) / spans;
      for (const side of [-1, 1]) points.push(x, bridgeHeight(x), side * (BRIDGE.hd + 1));
      if (i < spans) faces.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 2, i * 2 + 1, i * 2 + 3);
    }
    world.createCollider(
      RAPIER.ColliderDesc.trimesh(new Float32Array(points), new Uint32Array(faces), RAPIER.TriMeshFlags.FIX_INTERNAL_EDGES)
        .setFriction(0.9).setCollisionGroups(groups(SOLID, EVERYTHING))
    );
  }

  /** Moves the world on. Call after setting everybody's intentions. */
  step(dt: number) {
    const { world } = this;
    world.timestep = dt;
    world.step();

    for (const item of this.loose) {
      const v = item.body.linvel();
      const change = Math.hypot(v.x - item.last.x, v.y - item.last.y, v.z - item.last.z);
      if (change > KNOCK) this.onKnock(item.body.translation(), change);
      item.last = v;
      if (item.body.translation().y < WATER_Y) this.rehome(this.loose.indexOf(item));
    }
    if (!this.rig) return;
    const before = Math.abs(this.speed);
    const v = this.rig.body.linvel();
    const { x, y, z, w } = this.rig.body.rotation();
    this.speed = v.x * 2 * (x * z + w * y) + v.y * 2 * (y * z - w * x) + v.z * (1 - 2 * (x * x + y * y));
    if (before - Math.abs(this.speed) > CRASH) this.onCrash(before - Math.abs(this.speed));
    // Nobody wants to finish the night on their side
    const up = 1 - 2 * (x * x + z * z);
    this.tipped = up < 0.6 ? this.tipped + dt : 0;
    if (this.tipped > 1.2) {
      const at = this.rig.body.translation();
      this.placeRig(this.rig, at, headingOf(this.rig.body.rotation()));
    }
  }

  /* On foot */

  /** Stands the player on the ground here. */
  placePlayer(at: Point) {
    this.movePlayerTo({ x: at.x, y: groundHeight(at.x, at.z) + FEET + 0.02, z: at.z });
  }

  /** While driving, the player is out of the world. */
  removePlayer() {
    this.movePlayerTo({ x: 0, y: -60, z: 0 });
  }

  private movePlayerTo(centre: Vec) {
    this.player.parent()?.setTranslation(centre, true);
    // Otherwise the next move would still start from the old place
    this.world.propagateModifiedBodyPositionsToColliders();
  }

  /** Walks the player as far as the world allows, up kerbs and along walls. Returns where the feet end up. */
  movePlayer(by: Vec) {
    const body = this.player.parent();
    const here = this.player.translation();
    const want = { ...by };
    // Whatever drove or walked into the player pushes them clear
    const movers = [...this.nearby, ...this.goats.map((g) => g.collider(0))];
    for (const other of movers) {
      const p = other.translation();
      if (Math.abs(p.x - here.x) > 5 || Math.abs(p.z - here.z) > 5) continue;
      const touch = this.player.contactCollider(other, 0.01);
      if (!touch || touch.distance >= 0) continue;
      want.x += touch.normal2.x * -touch.distance;
      want.z += touch.normal2.z * -touch.distance;
    }
    this.walker.computeColliderMovement(this.player, want, undefined, PLAYER_GROUPS);
    const moved = this.walker.computedMovement();
    const next = { x: here.x + moved.x, y: here.y + moved.y, z: here.z + moved.z };
    body?.setNextKinematicTranslation(next);
    return { x: next.x, y: next.y - FEET, z: next.z, grounded: this.walker.computedGrounded(), climbed: moved.y };
  }

  /** Room for somebody to stand here? */
  isFree(at: Point) {
    const y = groundHeight(at.x, at.z) + FEET + 0.12;
    const hit = this.world.intersectionWithShape({ x: at.x, y, z: at.z }, upright, new RAPIER.Capsule(CAPSULE.half, CAPSULE.radius), undefined, PLAYER_GROUPS, this.player);
    return hit === null && LAND.some((l) => Math.abs(at.x - l.x) < l.hw && Math.abs(at.z - l.z) < l.hd);
  }

  /** Room to put a danfo down here? */
  danfoFits(at: Point, heading: number) {
    const y = groundHeight(at.x, at.z) + 1.7;
    return this.world.intersectionWithShape({ x: at.x, y, z: at.z }, flat(heading), new RAPIER.Cuboid(1.2, 0.8, 2.8), undefined, groups(BUS, SOLID | POLE | CAR | PLAYER | PERSON | FALLEN)) === null;
  }

  /* Driving */

  /** Gets into vehicle `i`: its plain body steps aside for one with wheels. */
  mount(i: number, kind: VehicleKind, at: Point, heading: number, speed: number) {
    const body = this.cars[i].parent();
    this.nearby.delete(this.cars[i]);
    body?.setEnabled(false);
    this.rig = this.rigs[kind];
    this.rig.body.setEnabled(true);
    this.placeRig(this.rig, at, heading);
    this.rig.body.setLinvel({ x: Math.sin(heading) * speed, y: 0, z: Math.cos(heading) * speed }, true);
    this.speed = speed;
  }

  /** Gets out. The caller parks the vehicle with `loosen`. */
  dismount() {
    this.rig?.body.setEnabled(false);
    this.rig = null;
    this.speed = 0;
  }

  private placeRig({ body }: Rig, at: Point, heading: number) {
    body.setTranslation({ x: at.x, y: groundHeight(at.x, at.z) + 0.05, z: at.z }, true);
    body.setRotation(flat(heading), true);
    body.setLinvel(still, true);
    body.setAngvel(still, true);
    this.steer = this.speed = this.tipped = 0;
  }

  /** `throttle` and `wheel` run from -1 to 1. */
  drive(dt: number, throttle: number, wheel: number, reverseSpeed: number) {
    if (!this.rig) return;
    const { speed } = this;
    const { vehicle, spec } = this.rig;
    const pace = Math.abs(speed);
    const top = throttle < 0 ? reverseSpeed : spec.top;
    const braking = throttle !== 0 && speed * throttle < -0.5;
    const pull = braking || pace > top ? 0 : throttle * spec.accel * (1 - (pace / top) ** 2 * 0.9);
    const slow = braking ? DRIVE.brake : throttle === 0 ? DRIVE.coast : 0;
    // Full lock when slow, only as much as the tyres can hold when fast
    const lock = Math.min(0.56, Math.atan((DRIVE.sideGrip * spec.wheelBase) / Math.max(1, pace * pace)));
    this.steer += (-wheel * lock - this.steer) * (1 - Math.exp(-9 * dt));
    for (let i = 0; i < 4; i++) {
      vehicle.setWheelEngineForce(i, (pull * spec.mass) / 4);
      vehicle.setWheelBrake(i, (slow * spec.mass * dt) / 4);
      if (i < 2) vehicle.setWheelSteering(i, this.steer);
    }
    vehicle.updateVehicle(dt, undefined, WHEEL_GROUPS);
  }

  /** The vehicle being driven. */
  driven() {
    if (!this.rig) return null;
    const { body, vehicle, spec } = this.rig;
    const turn = body.rotation();
    return {
      at: body.translation(), turn, speed: this.speed, steer: this.steer, heading: headingOf(turn),
      /** Height of each wheel's hub, in the order front left, front right, back left, back right. */
      hubs: [0, 1, 2, 3].map((i) => hubHeight(spec) - (vehicle.wheelSuspensionLength(i) ?? DRIVE.travel)),
    };
  }

  /* Vehicles nobody is steering */

  /** Lets go of a vehicle: from now on it is only pushed about. */
  loosen(i: number, at: Point, heading: number, vx: number, vz: number) {
    const body = this.cars[i].parent();
    if (!body) return;
    body.setEnabled(true);
    body.setBodyType(RAPIER.RigidBodyType.Dynamic, true);
    body.setTranslation({ x: at.x, y: groundHeight(at.x, at.z) + 0.02, z: at.z }, true);
    body.setRotation(flat(heading), true);
    body.setLinvel({ x: vx, y: 0, z: vz }, true);
    body.setAngvel(still, true);
    this.nearby.add(this.cars[i]);
  }

  /** Back to following its lane. */
  tighten(i: number) {
    this.cars[i].parent()?.setBodyType(RAPIER.RigidBodyType.KinematicPositionBased, true);
  }

  carState(i: number) {
    const body = this.cars[i].parent();
    if (!body) return null;
    const turn = body.rotation();
    const v = body.linvel();
    return { at: body.translation(), turn, heading: headingOf(turn), vx: v.x, vz: v.z, up: 1 - 2 * (turn.x * turn.x + turn.z * turn.z) };
  }

  /* People on the ground */

  /** Throws somebody: they topple the way they are pushed and tumble like any other thing. */
  /** Lets go of a body. `spin` is in radians per second about the world's axes. */
  fall(slot: number, feet: Vec, heading: number, v: Vec, spin: Vec) {
    const body = this.fallen[slot];
    body.setEnabled(true);
    body.setTranslation({ x: feet.x, y: feet.y + MIDDLE_M, z: feet.z }, true);
    body.setRotation(flat(heading), true);
    body.setLinvel(v, true);
    body.setAngvel(spin, true);
  }

  fallenPose(slot: number): Pose & { speed: number; vy: number; spin: Vec } {
    const body = this.fallen[slot];
    const v = body.linvel();
    return { at: body.translation(), turn: body.rotation(), speed: Math.hypot(v.x, v.y, v.z), vy: v.y, spin: body.angvel() };
  }

  standUp(slot: number) {
    this.fallen[slot].setEnabled(false);
  }

  /* Everybody else. Only those near enough to matter are moved. */

  /** Most of the city is far away, so that is settled before asking the engine anything. */
  private follow(collider: RAPIER.Collider, at: Point, lift: number, heading: number, viewer: Point, there: boolean) {
    const near = there && Math.abs(at.x - viewer.x) < NEAR_M && Math.abs(at.z - viewer.z) < NEAR_M;
    const known = this.nearby.has(collider);
    if (!near && !known) return;
    const body = collider.parent();
    if (!body) return;
    if (!near) {
      this.nearby.delete(collider);
      body.setEnabled(false);
      return;
    }
    const to = { x: at.x, y: groundHeight(at.x, at.z) + lift, z: at.z };
    const from = body.translation();
    if (!known || Math.abs(from.x - to.x) + Math.abs(from.z - to.z) > 3) {
      this.nearby.add(collider);
      body.setEnabled(true);
      body.setTranslation(to, true);
      body.setRotation(flat(heading), true);
    }
    body.setNextKinematicTranslation(to);
    body.setNextKinematicRotation(flat(heading));
  }

  /** `solid` is false for anyone hidden, on the ground or being played. */
  movePeople(all: readonly (Point & { solid: boolean })[], viewer: Point) {
    all.forEach((p, i) => this.follow(this.people[i], p, MIDDLE_M, 0, viewer, p.solid));
  }

  moveCars(all: readonly (Point & { heading: number; mode: "lane" | "driven" | "free" })[], viewer: Point) {
    all.forEach((c, i) => {
      if (c.mode === "lane") this.follow(this.cars[i], c, 0, c.heading, viewer, true);
      if (c.mode !== "free") return;
      // Left where it is, and out of the sums while nobody is near
      const near = Math.abs(c.x - viewer.x) < NEAR_M && Math.abs(c.z - viewer.z) < NEAR_M;
      if (near === this.nearby.has(this.cars[i])) return;
      if (near) this.nearby.add(this.cars[i]);
      else this.nearby.delete(this.cars[i]);
      this.cars[i].parent()?.setEnabled(near);
    });
  }

  addLoose(shape: LooseShape, home: Vec) {
    const body = this.world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic().setTranslation(home.x, home.y, home.z).setCcdEnabled(true)
        .setLinearDamping(shape === "ball" ? 0.25 : 0.1).setAngularDamping(shape === "ball" ? 0.7 : 0.5)
    );
    const desc = {
      ball: () => RAPIER.ColliderDesc.ball(0.4).setMass(0.6).setRestitution(0.72).setFriction(0.7),
      drum: () => RAPIER.ColliderDesc.cylinder(0.525, 0.43).setMass(24).setRestitution(0.2).setFriction(0.6),
      crate: () => RAPIER.ColliderDesc.cuboid(0.425, 0.33, 0.31).setTranslation(0, -0.07, 0).setMass(14).setRestitution(0.1).setFriction(0.7),
    }[shape]();
    this.world.createCollider(desc.setCollisionGroups(groups(LOOSE, EVERYTHING & ~(FEET_EDGE | WHEEL_EDGE))), body);
    this.loose.push({ body, home: { ...home }, last: { x: 0, y: 0, z: 0 } });
  }

  loosePose(i: number): Pose {
    const { body } = this.loose[i];
    return { at: body.translation(), turn: body.rotation() };
  }

  isAwake(i: number) {
    return !this.loose[i].body.isSleeping();
  }

  /** Takes a loose thing out of the world while it is carried. */
  lift(i: number) {
    this.loose[i].body.setEnabled(false);
  }

  /** Puts a carried thing back, moving at `v`. */
  release(i: number, at: Vec, v: Vec) {
    const item = this.loose[i];
    item.body.setEnabled(true);
    item.body.setTranslation(at, true);
    item.body.setRotation(upright, true);
    item.body.setLinvel(v, true);
    item.body.setAngvel(still, true);
    item.last = v;
  }

  rehome(i: number) {
    const item = this.loose[i];
    item.body.setEnabled(true);
    item.body.setTranslation(item.home, true);
    item.body.setRotation(upright, true);
    item.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    item.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    item.last = { x: 0, y: 0, z: 0 };
  }

  /** Gives a loose thing a new velocity, spinning the way it travels. */
  kick(i: number, v: Vec) {
    const { body } = this.loose[i];
    body.setLinvel(v, true);
    body.setAngvel({ x: v.z / 0.4, y: 0, z: -v.x / 0.4 }, true);
    this.loose[i].last = v;
  }

  addGoat(at: Point) {
    const body = this.world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().lockRotations().setTranslation(at.x, groundHeight(at.x, at.z) + 0.62, at.z));
    this.world.createCollider(
      RAPIER.ColliderDesc.capsule(0.15, 0.45).setMass(35).setFriction(0).setFrictionCombineRule(RAPIER.CoefficientCombineRule.Min).setCollisionGroups(groups(GOAT, EVERYTHING & ~FEET_EDGE)),
      body
    );
    this.goats.push(body);
  }

  placeGoat(i: number, at: Point) {
    this.goats[i].setTranslation({ x: at.x, y: groundHeight(at.x, at.z) + 0.62, z: at.z }, true);
    this.goats[i].setLinvel({ x: 0, y: 0, z: 0 }, true);
  }

  /** Asks a goat to trot at this velocity. Returns where it is and how fast it really goes. */
  moveGoat(i: number, dt: number, vx: number, vz: number) {
    const body = this.goats[i];
    const v = body.linvel();
    const grip = 1 - Math.exp(-7 * dt);
    if (vx !== 0 || vz !== 0 || !body.isSleeping()) body.setLinvel({ x: v.x + (vx - v.x) * grip, y: v.y, z: v.z + (vz - v.z) * grip }, vx !== 0 || vz !== 0);
    const p = body.translation();
    if (p.y < WATER_Y) this.placeGoat(i, { x: p.x, z: p.z });
    return { x: p.x, y: p.y - 0.6, z: p.z, vx: v.x, vz: v.z };
  }

  /** Clear distance from a point along a direction, for the camera. */
  clearView(from: Vec, dir: Vec, reach: number) {
    const hit = this.world.castShape(from, upright, dir, this.probe, 0, reach, false, undefined, CAMERA_GROUPS);
    return hit ? hit.time_of_impact : reach;
  }
}
