import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import type { Point } from "./config";
import type { District } from "./map";
import { TILE_M, lightsUp, type MaterialKey, type Materials } from "./materials";

export interface Placement {
  x?: number;
  y?: number;
  z?: number;
  rx?: number;
  ry?: number;
  rz?: number;
}

/** Axis-aligned footprint of something solid, `h` metres tall. */
export interface Collider extends Point {
  hw: number;
  hd: number;
  h: number;
}

/** A typed array that grows, which costs far less memory than number[]. */
class Grow<T extends Float32Array | Int8Array | Uint16Array> {
  length = 0;
  constructor(public data: T, private readonly make: (size: number) => T) {}
  /** Makes space for `extra` more numbers, to be written straight into `data`. */
  reserve(extra: number) {
    const needed = this.length + extra;
    if (needed <= this.data.length) return;
    const bigger = this.make(Math.max(needed, this.data.length * 2));
    bigger.set(this.data);
    this.data = bigger;
  }
  take() {
    const exact = this.make(this.length);
    exact.set(this.data.subarray(0, this.length));
    return exact;
  }
}
const floats = (size: number) => new Float32Array(size);
const bytes = (size: number) => new Int8Array(size);
const shorts = (size: number) => new Uint16Array(size);

const newBucket = (material: MaterialKey, district: District) => ({
  material,
  district,
  position: new Grow(floats(768), floats),
  normal: new Grow(bytes(1024), bytes),
  uv: new Grow(floats(512), floats),
  color: new Grow(shorts(1024), shorts),
});
type Bucket = ReturnType<typeof newBucket>;

const DETAIL_M = 1.4; // anything smaller than this can be left out from afar

/** The graphics card has its own copy after upload, so ours can go. */
function release(this: THREE.BufferAttribute) {
  this.array = new Float32Array(0);
}

const CASTER = new THREE.MeshBasicMaterial();
const UNIT_BOX = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0).toNonIndexed();
const UNIT_PLANE = new THREE.PlaneGeometry(1, 1).toNonIndexed();
const n = new THREE.Vector3();
const tint = new THREE.Color();

/** The city repeats the same few shapes thousands of times, and making one costs more than placing it. */
const shapes = new Map<string, THREE.BufferGeometry>();
function shape(key: string, make: () => THREE.BufferGeometry) {
  const known = shapes.get(key) ?? make();
  shapes.set(key, known);
  return known;
}
/** Call once everything is built. */
export const forgetShapes = () => shapes.clear();

/** Moves the geometry onto its own middle and returns where that was. three does the same, many times slower. */
function centre(geometry: THREE.BufferGeometry, p: Float32Array) {
  const low = [Infinity, Infinity, Infinity], high = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < p.length; i++) {
    const axis = i % 3, value = p[i];
    if (value < low[axis]) low[axis] = value;
    if (value > high[axis]) high[axis] = value;
  }
  const [cx, cy, cz] = low.map((value, axis) => (value + high[axis]) * 0.5);
  let furthest = 0;
  for (let i = 0; i < p.length; i += 3) {
    const x = p[i] - cx, y = p[i + 1] - cy, z = p[i + 2] - cz;
    furthest = Math.max(furthest, x * x + y * y + z * z);
    p[i] = x;
    p[i + 1] = y;
    p[i + 2] = z;
  }
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), Math.sqrt(furthest));
  return new THREE.Vector3(cx, cy, cz);
}

/**
 * Collects textured primitives and merges them into one mesh per material, so
 * a whole city block of small parts costs a handful of draw calls. Textures
 * are projected in metres, so every surface keeps the same texel density.
 */
export class Kit {
  private readonly buckets = new Map<string, Bucket>();
  private readonly details = new Map<string, Bucket>();
  private frame = new THREE.Matrix4();
  private quarterTurns = 0;

  constructor(
    readonly district: District,
    private readonly colliders: Collider[],
    /** Takes the large parts, so this kit only holds small ones, marked `detail`. */
    private readonly large: Kit | null = null
  ) {}

  /** Runs `draw` with the origin moved to (x, z) and turned by quarter turns. */
  at(x: number, z: number, quarterTurns: number, draw: () => void) {
    const { frame, quarterTurns: turns } = this;
    this.frame = frame.clone().multiply(
      new THREE.Matrix4().makeRotationY((quarterTurns * Math.PI) / 2).setPosition(x, 0, z)
    );
    this.quarterTurns = turns + quarterTurns;
    draw();
    this.frame = frame;
    this.quarterTurns = turns;
  }

  private put(
    source: THREE.BufferGeometry, material: MaterialKey, color: string, at: Placement,
    size: [number, number, number], cell?: [number, number, number, number]
  ) {
    const into = !this.large ? this.buckets : this.isSmall(source, size) ? this.details : this.large.buckets;
    const id = lightsUp(material) ? `${material}:${this.district}` : material;
    const bucket = into.get(id) ?? newBucket(material, this.district);
    into.set(id, bucket);
    const matrix = this.frame.clone().multiply(
      new THREE.Matrix4().compose(
        new THREE.Vector3(at.x ?? 0, at.y ?? 0, at.z ?? 0),
        new THREE.Quaternion().setFromEuler(new THREE.Euler(at.rx ?? 0, at.ry ?? 0, at.rz ?? 0)),
        new THREE.Vector3(...size)
      )
    );
    // Plain numbers from here on: this runs for every corner in the city, and decides how long it takes to load
    const m = matrix.elements;
    const k = new THREE.Matrix3().getNormalMatrix(matrix).elements;
    const p = source.getAttribute("position").array;
    const q = source.getAttribute("normal").array;
    const t = source.getAttribute("uv").array;
    const index = source.index?.array;
    const count = index?.length ?? p.length / 3;
    const { position, normal, uv, color: paint } = bucket;
    position.reserve(count * 3);
    normal.reserve(count * 4);
    uv.reserve(count * 2);
    paint.reserve(count * 4);
    const tile = TILE_M[material];
    const lift = at.y ?? 0;
    // Shift the pattern so neighbouring pieces do not repeat in step
    const shift = (m[12] * 0.37 + m[14] * 0.61) % 1;
    tint.set(color);
    const red = tint.r * 65535, green = tint.g * 65535, blue = tint.b * 65535;
    for (let i = 0; i < count; i++) {
      const j = index ? index[i] : i;
      const px = p[j * 3], py = p[j * 3 + 1], pz = p[j * 3 + 2];
      const qx = q[j * 3], qy = q[j * 3 + 1], qz = q[j * 3 + 2];
      if (cell) {
        uv.data[uv.length++] = cell[0] + t[j * 2] * cell[2];
        uv.data[uv.length++] = cell[1] + t[j * 2 + 1] * cell[3];
      } else {
        const x = px * size[0], y = py * size[1] + lift, z = pz * size[2];
        const ax = Math.abs(qx), ay = Math.abs(qy), az = Math.abs(qz);
        const top = ay > ax && ay > az, side = !top && ax > az;
        uv.data[uv.length++] = (side ? z : x) / tile + shift;
        uv.data[uv.length++] = (top ? z : y) / tile;
      }
      position.data[position.length++] = m[0] * px + m[4] * py + m[8] * pz + m[12];
      position.data[position.length++] = m[1] * px + m[5] * py + m[9] * pz + m[13];
      position.data[position.length++] = m[2] * px + m[6] * py + m[10] * pz + m[14];
      const nx = k[0] * qx + k[3] * qy + k[6] * qz;
      const ny = k[1] * qx + k[4] * qy + k[7] * qz;
      const nz = k[2] * qx + k[5] * qy + k[8] * qz;
      const unit = (1 / (Math.sqrt(nx * nx + ny * ny + nz * nz) || 1)) * 127;
      normal.data[normal.length++] = nx * unit;
      normal.data[normal.length++] = ny * unit;
      normal.data[normal.length++] = nz * unit;
      normal.data[normal.length++] = 0;
      paint.data[paint.length++] = red;
      paint.data[paint.length++] = green;
      paint.data[paint.length++] = blue;
      paint.data[paint.length++] = 65535;
    }
    return this;
  }

  private isSmall(source: THREE.BufferGeometry, size: [number, number, number]) {
    if (!source.boundingBox) source.computeBoundingBox();
    const box = source.boundingBox?.getSize(n).toArray() ?? [0, 0, 0];
    return box.every((side, i) => side * size[i] < DETAIL_M);
  }

  add(source: THREE.BufferGeometry, material: MaterialKey, color: string, at: Placement = {}) {
    return this.put(source, material, color, at, [1, 1, 1]);
  }

  /** A box standing on `y`. `round` softens its edges, for things seen up close. */
  box(w: number, h: number, d: number, material: MaterialKey, color: string, at: Placement = {}, round = 0) {
    if (round === 0) return this.put(UNIT_BOX, material, color, at, [w, h, d]);
    const r = Math.min(round, w / 2.01, h / 2.01, d / 2.01);
    return this.add(shape(`box ${w} ${h} ${d} ${r}`, () => new RoundedBoxGeometry(w, h, d, 2, r).translate(0, h / 2, 0)), material, color, at);
  }

  cylinder(top: number, bottom: number, h: number, material: MaterialKey, color: string, at: Placement = {}, sides = 14) {
    return this.add(shape(`cylinder ${top} ${bottom} ${h} ${sides}`, () => new THREE.CylinderGeometry(top, bottom, h, sides).translate(0, h / 2, 0)), material, color, at);
  }

  ball(r: number, material: MaterialKey, color: string, at: Placement = {}, detail = 10) {
    return this.add(shape(`ball ${r} ${detail}`, () => new THREE.SphereGeometry(r, detail, Math.ceil(detail * 0.7))), material, color, at);
  }

  /** A panel facing +z showing one cell of a sheet: [u, v, width, height] in UV units. */
  panel(w: number, h: number, material: MaterialKey, cell: [number, number, number, number], at: Placement = {}, color = "#ffffff") {
    return this.put(UNIT_PLANE, material, color, at, [w, h, 1], cell);
  }

  /** Market umbrella: a shallow cone with alternating panels. */
  umbrella(r: number, height: number, colors: string[], at: Placement) {
    const sides = 8;
    for (let i = 0; i < sides; i++) {
      const start = (i / sides) * Math.PI * 2;
      this.add(
        new THREE.ConeGeometry(r, r * 0.42, 1, 1, true, start, (Math.PI * 2) / sides),
        "plaster", colors[i % colors.length], { ...at, y: (at.y ?? 0) + height }
      );
      const a = start + Math.PI / sides;
      this.box(r * 0.76, 0.28, 0.03, "plaster", colors[(i + 1) % colors.length], {
        x: (at.x ?? 0) + Math.sin(a) * r * 0.93, y: (at.y ?? 0) + height - r * 0.21 - 0.26,
        z: (at.z ?? 0) + Math.cos(a) * r * 0.93, ry: a,
      });
    }
    return this.cylinder(0.05, 0.05, height, "plain", "#d9d2c2", at, 6);
  }

  /** Registers a solid footprint, in the current frame. */
  solid(x: number, z: number, w: number, d: number, h: number) {
    const c = new THREE.Vector3(x, 0, z).applyMatrix4(this.frame);
    const turned = this.quarterTurns % 2 !== 0;
    this.colliders.push({ x: c.x, z: c.z, hw: (turned ? d : w) / 2, hd: (turned ? w : d) / 2, h });
    return this;
  }

  /** Position of a local point in the world. */
  world(x: number, y: number, z: number) {
    return new THREE.Vector3(x, y, z).applyMatrix4(this.frame);
  }

  /** `spread`: hang each mesh on its own middle, so the renderer can draw near ones first. */
  build(materials: Materials, shadows = true, spread = false) {
    const group = new THREE.Group();
    const caster = spread && shadows && this.buckets.size > 0 ? this.caster() : null;
    if (caster) group.add(caster);
    const parts = [...this.buckets.values(), ...this.details.values()];
    parts.forEach((bucket, i) => {
      const geometry = new THREE.BufferGeometry();
      const position = bucket.position.take();
      geometry.setAttribute("position", new THREE.BufferAttribute(position, 3).onUpload(release));
      geometry.setAttribute("normal", new THREE.BufferAttribute(bucket.normal.take(), 4, true).onUpload(release));
      geometry.setAttribute("uv", new THREE.BufferAttribute(bucket.uv.take(), 2).onUpload(release));
      geometry.setAttribute("color", new THREE.BufferAttribute(bucket.color.take(), 4, true).onUpload(release));
      const middle = spread ? centre(geometry, position) : null;
      if (!middle) geometry.computeBoundingSphere();
      const mesh = new THREE.Mesh(geometry, materials.get(bucket.material, bucket.district));
      if (middle) mesh.position.copy(middle);
      const detail = i >= this.buckets.size;
      mesh.castShadow = shadows && (detail || !caster) && bucket.material !== "glass";
      mesh.receiveShadow = true;
      mesh.userData.detail = detail;
      group.add(mesh);
    });
    this.buckets.clear();
    this.details.clear();
    return group;
  }

  /** Every large part as one plain shape, drawn only into the shadows, where materials make no difference. */
  private caster() {
    const parts = [...this.buckets.values()].map((bucket) => bucket.position.take());
    const position = new Float32Array(parts.reduce((sum, part) => sum + part.length, 0));
    let at = 0;
    for (const part of parts) {
      position.set(part, at);
      at += part.length;
    }
    const geometry = new THREE.BufferGeometry().setAttribute("position", new THREE.BufferAttribute(position, 3).onUpload(release));
    const mesh = new THREE.Mesh(geometry, CASTER);
    mesh.position.copy(centre(geometry, position));
    mesh.castShadow = true;
    mesh.visible = false;
    mesh.userData.caster = true;
    return mesh;
  }
}
