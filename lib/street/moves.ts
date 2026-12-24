import * as THREE from "three";
import { mixPose, shape, type Hurt, type Pose } from "./pose";

export type Blow = "punch" | "kick";
export type MoveId = "jab" | "cross" | "hook" | "uppercut" | "front" | "roundhouse" | "low" | "knee";

export interface Move {
  kind: Blow;
  /** Seconds from start to finish. */
  lasts: number;
  /** Share of that at which it connects. */
  landsAt: number;
  reach: number; // m
  damage: number;
  /** Push on somebody who stays on their feet, m/s. */
  shove: number;
  hurt: Hurt;
  /** How somebody it puts down goes flying: away and up in m/s, then turning head over heels and round in rad/s. */
  fall: { away: number; up: number; tip: number; round: number };
  /** Struck with the right hand or foot. The left is the mirror image. */
  keys: { at: number; pose: Pose }[];
}

type Arm = [number, number, number, number];
const GUARD: Arm = [0.8, 0.08, 2.25, 0.25];
const LEAD: [number, number, number] = [0.42, 0.04, 0.42];
const REAR: [number, number, number] = [-0.3, 0.06, 0.32];
const READY = shape({ armL: GUARD, armR: [0.6, 0.1, 2.2, 0.25], legL: LEAD, legR: REAR, lean: 0.1 });

export const MOVES: Record<MoveId, Move> = {
  jab: {
    kind: "punch", lasts: 0.36, landsAt: 0.4, reach: 1.3, damage: 1, shove: 2.4, hurt: "head",
    fall: { away: 3.2, up: 2.2, tip: 3.6, round: 1 },
    keys: [
      { at: 0.18, pose: shape({ armL: GUARD, armR: [0.3, 0.1, 2.25, 0], legL: LEAD, legR: REAR, lean: 0.05, swing: -0.18 }) },
      { at: 0.38, pose: shape({ armL: GUARD, armR: [1.52, 0.3, 0.05, 0], legL: [0.5, 0.04, 0.5], legR: REAR, lean: 0.14, swing: 0.4 }) },
      { at: 0.5, pose: shape({ armL: GUARD, armR: [1.52, 0.3, 0.08, 0], legL: [0.5, 0.04, 0.5], legR: REAR, lean: 0.14, swing: 0.4 }) },
    ],
  },
  cross: {
    kind: "punch", lasts: 0.5, landsAt: 0.41, reach: 1.35, damage: 1, shove: 3.4, hurt: "head",
    fall: { away: 4.4, up: 2.5, tip: 4.4, round: -2 },
    keys: [
      { at: 0.27, pose: shape({ armL: GUARD, armR: [-0.6, 0.14, 2.15, 0], legL: LEAD, legR: [-0.2, 0.06, 0.45], lean: 0.02, swing: -0.45 }) },
      { at: 0.4, pose: shape({ armL: GUARD, armR: [1.5, 0.45, 0.04, 0], legL: [0.55, 0.04, 0.58], legR: [-0.42, 0.06, 0.35], lean: 0.24, swing: 0.65 }) },
      { at: 0.53, pose: shape({ armL: GUARD, armR: [1.42, 0.42, 0.12, 0], legL: [0.55, 0.04, 0.58], legR: [-0.42, 0.06, 0.35], lean: 0.26, swing: 0.72 }) },
    ],
  },
  hook: {
    kind: "punch", lasts: 0.56, landsAt: 0.44, reach: 1.2, damage: 1, shove: 3.2, hurt: "head",
    fall: { away: 2.4, up: 2.2, tip: 2.4, round: 8 },
    keys: [
      { at: 0.3, pose: shape({ armL: GUARD, armR: [0.65, 1.05, 1.5, 0.3], legL: LEAD, legR: [-0.15, 0.08, 0.55], lean: 0.04, swing: -0.7 }) },
      { at: 0.44, pose: shape({ armL: GUARD, armR: [1.45, 0.75, 1.45, 1.45], legL: [0.45, 0.04, 0.5], legR: [-0.35, 0.08, 0.4], lean: 0.12, swing: 0.7 }) },
      { at: 0.6, pose: shape({ armL: GUARD, armR: [1.4, 0.3, 1.65, 1.45], legL: [0.45, 0.04, 0.5], legR: [-0.35, 0.08, 0.4], lean: 0.12, swing: 1.1 }) },
    ],
  },
  uppercut: {
    kind: "punch", lasts: 0.62, landsAt: 0.47, reach: 1.15, damage: 2, shove: 3, hurt: "head",
    fall: { away: 2.2, up: 4.6, tip: 3.4, round: 0.6 },
    keys: [
      { at: 0.32, pose: shape({ armL: GUARD, armR: [-0.35, 0.1, 1.45, 0], legL: [0.95, 0.06, 1.25], legR: [0.35, 0.08, 1.2], lean: 0.38, swing: -0.5 }) },
      { at: 0.47, pose: shape({ armL: [0.5, 0.15, 2, 0.2], armR: [1.55, 0.25, 1.5, 0], legL: [0.18, 0.04, 0.12], legR: [-0.3, 0.06, 0.08], lean: -0.14, swing: 0.55, head: -0.1 }) },
      { at: 0.62, pose: shape({ armL: [0.5, 0.15, 2, 0.2], armR: [2.1, 0.2, 1.2, 0], legL: [0.12, 0.04, 0.08], legR: [-0.28, 0.06, 0.06], lean: -0.2, swing: 0.65, head: -0.1 }) },
    ],
  },
  front: {
    kind: "kick", lasts: 0.68, landsAt: 0.41, reach: 1.6, damage: 2, shove: 4.8, hurt: "gut",
    fall: { away: 5.8, up: 2.2, tip: 3.2, round: 0.5 },
    keys: [
      { at: 0.27, pose: shape({ armL: [0.95, 0.2, 1.6, 0.2], armR: [-0.2, 0.35, 1.2, 0], legL: [-0.02, 0.04, 0.26], legR: [1.35, 0, 1.95], lean: -0.08, swing: 0.1 }) },
      { at: 0.4, pose: shape({ armL: [1.05, 0.35, 1.3, 0.2], armR: [-0.65, 0.5, 0.8, 0], legL: [-0.12, 0.04, 0.16], legR: [1.62, 0, 0.04], lean: -0.46, swing: 0.4 }) },
      { at: 0.52, pose: shape({ armL: [1.05, 0.35, 1.3, 0.2], armR: [-0.6, 0.5, 0.8, 0], legL: [-0.12, 0.04, 0.16], legR: [1.58, 0, 0.1], lean: -0.44, swing: 0.4 }) },
      { at: 0.68, pose: shape({ armL: GUARD, armR: [0.1, 0.3, 1.6, 0], legL: [0, 0.04, 0.28], legR: [1.15, 0, 1.6], lean: -0.05, swing: 0.1 }) },
    ],
  },
  roundhouse: {
    kind: "kick", lasts: 0.8, landsAt: 0.47, reach: 1.6, damage: 2, shove: 4.4, hurt: "head",
    fall: { away: 3.6, up: 2.8, tip: 2.6, round: 9 },
    keys: [
      { at: 0.3, pose: shape({ armL: [0.9, 0.3, 1.8, 0.2], armR: [0.7, 0.5, 1.5, 0.2], legL: [0, 0.08, 0.3], legR: [0.85, 0.8, 1.95], lean: -0.1, swing: -0.4 }) },
      { at: 0.46, pose: shape({ armL: [0.5, 0.75, 1.1, 0], armR: [-0.7, 0.7, 0.5, 0], legL: [-0.1, 0.1, 0.14], legR: [1.62, 0.3, 0.06], lean: -0.42, swing: 0.65 }) },
      { at: 0.6, pose: shape({ armL: [0.4, 0.8, 1, 0], armR: [-0.8, 0.7, 0.5, 0], legL: [-0.1, 0.1, 0.14], legR: [1.5, -0.1, 0.35], lean: -0.36, swing: 1 }) },
      { at: 0.78, pose: shape({ armL: GUARD, armR: [0.3, 0.3, 1.6, 0], legL: [0.05, 0.05, 0.3], legR: [0.8, 0, 1.3], lean: 0, swing: 0.4 }) },
    ],
  },
  low: {
    kind: "kick", lasts: 0.52, landsAt: 0.44, reach: 1.45, damage: 1, shove: 2.4, hurt: "leg",
    fall: { away: 1.4, up: 1.8, tip: 6, round: 2 },
    keys: [
      { at: 0.27, pose: shape({ armL: GUARD, armR: [0.5, 0.35, 1.7, 0.2], legL: [0.15, 0.05, 0.45], legR: [-0.55, 0.3, 0.95], lean: 0.12, swing: -0.35 }) },
      { at: 0.43, pose: shape({ armL: GUARD, armR: [-0.4, 0.5, 0.9, 0], legL: [0.12, 0.05, 0.5], legR: [0.72, 0.08, 0.08], lean: -0.08, swing: 0.55 }) },
      { at: 0.58, pose: shape({ armL: GUARD, armR: [-0.4, 0.5, 0.9, 0], legL: [0.12, 0.05, 0.5], legR: [0.7, -0.1, 0.25], lean: -0.06, swing: 0.75 }) },
    ],
  },
  knee: {
    kind: "kick", lasts: 0.58, landsAt: 0.44, reach: 1.1, damage: 2, shove: 3.2, hurt: "gut",
    fall: { away: 1.6, up: 2.6, tip: -3.4, round: 1.5 },
    keys: [
      { at: 0.27, pose: shape({ armL: [1.6, 0.2, 0.5, 0.3], armR: [1.6, 0.2, 0.5, 0.3], legL: [0.3, 0.04, 0.45], legR: [-0.5, 0.05, 0.6], lean: 0.18, swing: -0.2 }) },
      { at: 0.43, pose: shape({ armL: [0.65, 0.1, 1.7, 0.3], armR: [0.65, 0.1, 1.7, 0.3], legL: [-0.12, 0.04, 0.05], legR: [1.85, 0, 2.15], lean: 0.05, swing: 0.4 }) },
      { at: 0.56, pose: shape({ armL: [0.65, 0.1, 1.7, 0.3], armR: [0.65, 0.1, 1.7, 0.3], legL: [-0.12, 0.04, 0.08], legR: [1.75, 0, 2.1], lean: 0.05, swing: 0.4 }) },
    ],
  },
};

/** The order the player throws them in, one press after another. */
export const COMBO: Record<Blow, MoveId[]> = {
  punch: ["jab", "cross", "hook", "uppercut"],
  kick: ["front", "roundhouse", "low", "knee"],
};

const ease = (t: number) => t * t * (3 - 2 * t);
const PAIRS = [[0, 4], [1, 5], [2, 6], [3, 7], [8, 12], [9, 13], [10, 14]];
const SWING = 15;

/** Poses a move at `t`, from 0 to 1. `hand` is 1 for the right, -1 for the left. Returns how much of it to show. */
export function strikePose(out: Pose, { keys }: Move, t: number, hand: number) {
  out.set(READY);
  let from = 0;
  for (const { at, pose } of keys) {
    if (t <= from) break;
    mixPose(out, pose, ease(Math.min(1, (t - from) / (at - from))));
    from = at;
  }
  if (t > from) mixPose(out, READY, ease((t - from) / (1 - from)));
  if (hand < 0) {
    for (const [l, r] of PAIRS) [out[l], out[r]] = [out[r], out[l]];
    out[SWING] *= -1;
  }
  return THREE.MathUtils.smoothstep(t, 0, 0.14) * (1 - THREE.MathUtils.smoothstep(t, 0.74, 1));
}

