import type { Point } from "./config";
import type { Collider } from "./kit";
import { LAND } from "./map";

/** A vehicle's footprint. */
export interface Box extends Point {
  heading: number;
  halfWidth: number;
  halfLength: number;
}

const CELL_M = 10;
const key = (x: number, z: number) => Math.floor(x / CELL_M) * 10_000 + Math.floor(z / CELL_M);

/** Everything that never moves, looked up by place. For the many who are steered by hand instead of by the physics. */
export class Solids {
  private readonly cells = new Map<number, Collider[]>();

  constructor(all: readonly Collider[]) {
    for (const c of all) {
      const known = new Set<number>();
      // One cell of slack, so a lookup only ever reads a single cell
      for (let x = c.x - c.hw - 3; x <= c.x + c.hw + 3 + CELL_M; x += CELL_M) {
        for (let z = c.z - c.hd - 3; z <= c.z + c.hd + 3 + CELL_M; z += CELL_M) known.add(key(Math.min(x, c.x + c.hw + 3), Math.min(z, c.z + c.hd + 3)));
      }
      for (const id of known) this.cells.set(id, [...(this.cells.get(id) ?? []), c]);
    }
  }

  near(x: number, z: number): readonly Collider[] {
    return this.cells.get(key(x, z)) ?? [];
  }

  /** Moves a round body out of any wall it is in. True if it was in one. */
  pushOut(p: Point, radius: number) {
    let hit = false;
    for (const c of this.near(p.x, p.z)) hit = leaveBox(p, radius, { x: c.x, z: c.z, heading: 0, halfWidth: c.hw, halfLength: c.hd }) || hit;
    return hit;
  }

  /** Would a vehicle here be inside a wall or a post? */
  blocks(box: Box) {
    return this.near(box.x, box.z).some((c) => boxesTouch(box, { x: c.x, z: c.z, heading: 0, halfWidth: c.hw, halfLength: c.hd }, 0));
  }
}

export const onLand = (p: Point, margin = 0.6) => LAND.some((l) => Math.abs(p.x - l.x) < l.hw - margin && Math.abs(p.z - l.z) < l.hd - margin);

/** Metres from a point to the side of a box, 0 inside it. */
export function boxDistance(p: Point, box: Box) {
  const sin = Math.sin(box.heading), cos = Math.cos(box.heading);
  const dx = p.x - box.x, dz = p.z - box.z;
  return Math.hypot(Math.max(0, Math.abs(dx * cos - dz * sin) - box.halfWidth), Math.max(0, Math.abs(dx * sin + dz * cos) - box.halfLength));
}

/** Moves a round body out of a box, the short way. */
export function leaveBox(p: Point, radius: number, box: Box) {
  const sin = Math.sin(box.heading), cos = Math.cos(box.heading);
  const dx = p.x - box.x, dz = p.z - box.z;
  let a = dx * cos - dz * sin, b = dx * sin + dz * cos; // across, along
  const overA = Math.abs(a) - box.halfWidth, overB = Math.abs(b) - box.halfLength;
  if (overA >= radius || overB >= radius) return false;
  if (overA > 0 && overB > 0) {
    const corner = Math.hypot(overA, overB);
    if (corner >= radius) return false;
    a = Math.sign(a) * (box.halfWidth + (overA / corner) * radius);
    b = Math.sign(b) * (box.halfLength + (overB / corner) * radius);
  } else if (overA > overB) a = (Math.sign(a) || 1) * (box.halfWidth + radius);
  else b = (Math.sign(b) || 1) * (box.halfLength + radius);
  p.x = box.x + a * cos + b * sin;
  p.z = box.z - a * sin + b * cos;
  return true;
}

/** Do two footprints come within `gap` of each other? Separating axes. */
export function boxesTouch(p: Box, q: Box, gap: number) {
  const dx = q.x - p.x, dz = q.z - p.z;
  const reach = Math.hypot(p.halfWidth, p.halfLength) + Math.hypot(q.halfWidth, q.halfLength) + gap;
  if (dx * dx + dz * dz > reach * reach) return false;
  const turn = Math.abs(Math.cos(p.heading - q.heading)), cross = Math.abs(Math.sin(p.heading - q.heading));
  for (const [a, b] of [[p, q], [q, p]]) {
    const sin = Math.sin(a.heading), cos = Math.cos(a.heading);
    if (Math.abs(dx * cos - dz * sin) > a.halfWidth + b.halfWidth * turn + b.halfLength * cross + gap) return false;
    if (Math.abs(dx * sin + dz * cos) > a.halfLength + b.halfLength * turn + b.halfWidth * cross + gap) return false;
  }
  return true;
}
