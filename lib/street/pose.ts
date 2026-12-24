import * as THREE from "three";

/**
 * A pose laid over walking and standing, as joint angles in radians. Poza's skeleton (motion.ts) and
 * the crowd's shader (people.ts) both read it, so a blow or a fall is described once.
 * Forward, outward and folded are positive. Twist turns a bent forearm in towards the chest.
 */
export const JOINT = {
  armL: 0, armOutL: 1, elbowL: 2, twistL: 3,
  armR: 4, armOutR: 5, elbowR: 6, twistR: 7,
  hipL: 8, hipOutL: 9, kneeL: 10, lean: 11,
  hipR: 12, hipOutR: 13, kneeR: 14, swing: 15,
  /** Nod, on top of the lean. */
  head: 16,
} as const;
export const JOINTS = 17;
export type Pose = Float32Array;
export const newPose = (): Pose => new Float32Array(JOINTS);

const THIGH = 0.45, SHIN = 0.42; // m, as in scripts/street-people.mjs

/** How much height bent legs take off, in metres. */
export function legDrop(pose: Pose) {
  const height = (hip: number, knee: number) => THIGH * Math.cos(hip) + SHIN * Math.cos(hip - knee);
  return THIGH + SHIN - Math.max(height(pose[JOINT.hipL], pose[JOINT.kneeL]), height(pose[JOINT.hipR], pose[JOINT.kneeR]));
}

export function mixPose(out: Pose, to: Pose, share: number) {
  for (let i = 0; i < JOINTS; i++) out[i] += (to[i] - out[i]) * share;
}

type Arm = [forward: number, out: number, elbow: number, twist: number];
type Leg = [forward: number, out: number, knee: number];
export interface Shape {
  armL?: Arm;
  armR?: Arm;
  legL?: Leg;
  legR?: Leg;
  lean?: number;
  swing?: number;
  head?: number;
}

export function shape({ armL = [0, 0.05, 0.2, 0], armR = [0, 0.05, 0.2, 0], legL = [0, 0, 0], legR = [0, 0, 0], lean = 0, swing = 0, head = -lean * 0.8 }: Shape): Pose {
  return Float32Array.of(...armL, ...armR, ...legL, lean, ...legR, swing, head);
}

export const JUMP = shape({ armL: [0.75, 0.4, 0.7, 0], armR: [0.75, 0.4, 0.7, 0], legL: [0.9, 0, 0.95], legR: [0.35, 0, 0.9] });

/** Sitting, with hands on a steering wheel, on handlebars, or in the lap. */
export const SEATED = {
  wheel: shape({ armL: [1.0, 0.08, 0.6, 0.2], armR: [1.0, 0.08, 0.6, 0.2], legL: [1.4, 0.14, 1.3], legR: [1.4, 0.14, 1.2], lean: 0.04 }),
  bars: shape({ armL: [0.68, 0.14, 0.55, 0], armR: [0.68, 0.14, 0.55, 0], legL: [1.15, 0.34, 1.45], legR: [1.15, 0.34, 1.45], lean: 0.2 }),
  lap: shape({ armL: [0.5, 0.06, 0.8, 0.35], armR: [0.45, 0.06, 0.85, 0.35], legL: [1.45, 0.1, 1.45], legR: [1.45, 0.1, 1.45], lean: -0.04 }),
  pillion: shape({ armL: [0.8, 0.1, 0.7, 0.3], armR: [0.8, 0.1, 0.7, 0.3], legL: [1.2, 0.42, 1.5], legR: [1.2, 0.42, 1.5], lean: 0.1 }),
};

/** Where a blow lands decides how the body takes it. */
export type Hurt = "head" | "gut" | "leg";
/** `side` is 1 when it came from the left of the one being hit. */
export function flinch(hurt: Hurt, side: number): Pose {
  if (hurt === "gut") return shape({ armL: [0.7, -0.1, 1.75, 0.9], armR: [0.6, -0.1, 1.85, 0.9], legL: [0.5, 0, 0.75], legR: [0.2, 0.05, 0.6], lean: 0.8, head: 0.1 });
  if (hurt === "leg") {
    const bent: Leg = [0.75, 0.05, 1.35], straight: Leg = [-0.15, 0.12, 0.25];
    return shape({ armL: [0.5, 0.6, 0.7, 0], armR: [0.4, 0.7, 0.6, 0], legL: side > 0 ? bent : straight, legR: side > 0 ? straight : bent, lean: 0.35, swing: side * 0.25 });
  }
  return shape({ armL: [0.35, 0.55, 0.8, 0], armR: [0.2, 0.65, 0.7, 0], legL: [-0.35, 0, 0.3], legR: [0.2, 0.08, 0.35], lean: -0.32, swing: -side * 0.65, head: -0.5 });
}

/** Down on the haunches, on the way back up. */
const SQUAT = shape({ armL: [1.05, 0.15, 0.35, 0], armR: [0.75, 0.2, 0.5, 0], legL: [1.75, 0.12, 2.25], legR: [1.05, 0.1, 2.3], lean: 0.75, head: -0.35 });
const STANDING = shape({});
const smooth = (from: number, to: number, x: number) => THREE.MathUtils.smoothstep(x, from, to);

/** From lying as `from`, through a squat, to standing. `t` runs from 0 to 1. */
export function rise(out: Pose, from: Pose, t: number) {
  out.set(from);
  mixPose(out, SQUAT, smooth(0, 0.45, t));
  mixPose(out, STANDING, smooth(0.5, 1, t));
}

const AIR = { spring: 38, damping: 5 };
const GROUND = { spring: 85, damping: 13 };
// How far joints go before bone meets bone
const MOST = shape({ armL: [2.9, 1.7, 2.3, 1.5], armR: [2.9, 1.7, 2.3, 1.5], legL: [2, 0.8, 2.2], legR: [2, 0.8, 2.2], lean: 1.2, swing: 0.8, head: 0.6 });
const LEAST = shape({ armL: [-1, -0.2, 0.05, -1.5], armR: [-1, -0.2, 0.05, -1.5], legL: [-0.45, -0.1, 0.03], legR: [-0.45, -0.1, 0.03], lean: -0.45, swing: -0.8, head: -0.6 });

/** Loose limbs: each joint is a weak spring, thrown about by the body it hangs from. */
export class Flop {
  readonly pose = newPose();
  private readonly speed = newPose();
  private readonly goal = newPose();
  private readonly spin = new THREE.Vector3();
  private readonly spun = new THREE.Vector3();
  private readonly down = new THREE.Vector3();
  private readonly back = new THREE.Quaternion();
  /** Different every time, so nobody lands the same way twice. */
  private luck: number[] = [];
  private falling = 0;

  /** Starts from how they were standing or swinging, bent the way the blow bent them. */
  start(from: Pose, bent: Pose) {
    this.pose.set(from);
    for (let i = 0; i < JOINTS; i++) this.speed[i] = (bent[i] - from[i]) * 9;
    this.luck = Array.from({ length: 10 }, Math.random);
    this.spun.set(0, 0, 0);
    this.falling = 0;
  }

  /** `clear` is how far the middle of the body is off the ground, `vy` its vertical speed. */
  update(dt: number, turn: THREE.Quaternion, spin: { x: number; y: number; z: number }, clear: number, vy: number) {
    const { pose, speed, goal, luck } = this;
    this.back.copy(turn).invert();
    this.down.set(0, -1, 0).applyQuaternion(this.back);
    this.spin.set(spin.x, spin.y, spin.z).applyQuaternion(this.back);
    const jolt = Math.min(6, Math.max(0, vy - this.falling)); // the ground stopping them
    this.falling = vy;
    const lying = 1 - smooth(0.45, 0.95, clear);
    this.hang();
    if (lying > 0) this.sprawl(lying);
    const { spring, damping } = lying > 0.5 ? GROUND : AIR;
    // Limbs keep going when the body turns or stops
    const lagX = this.spin.x - this.spun.x, lagY = this.spin.y - this.spun.y, lagZ = this.spin.z - this.spun.z;
    this.spun.copy(this.spin);
    const push = [lagX, lagZ, 0, 0, lagX, -lagZ, 0, 0, lagX * 0.7, lagZ * 0.4, 0, -lagX * 0.35, lagX * 0.7, -lagZ * 0.4, 0, -lagY * 0.3, -lagX * 0.5];
    for (let i = 0; i < JOINTS; i++) {
      speed[i] += push[i] * 0.8 + jolt * (luck[i % luck.length] - 0.5) * (i === JOINT.lean || i === JOINT.swing ? 0.3 : 1.1);
      speed[i] += (goal[i] - pose[i]) * spring * dt;
      speed[i] *= Math.exp(-damping * dt);
      pose[i] += speed[i] * dt;
      if (pose[i] > MOST[i] || pose[i] < LEAST[i]) {
        pose[i] = Math.min(MOST[i], Math.max(LEAST[i], pose[i]));
        speed[i] *= -0.2;
      }
    }
  }

  /** In the air: limbs point at the ground, and fly out when the body spins. */
  private hang() {
    const { down, goal, luck } = this;
    const fling = Math.min(1.1, this.spin.length() * 0.14);
    const ahead = Math.atan2(down.z, Math.max(0.15, -down.y) * (down.y > 0.3 ? -1 : 1));
    goal.set(shape({
      armL: [ahead * 0.8 + 0.3, 0.2 + fling + down.x * 0.7, 0.35 + luck[0] * 0.5, 0],
      armR: [ahead * 0.8 + 0.1, 0.2 + fling - down.x * 0.7, 0.35 + luck[1] * 0.5, 0],
      legL: [ahead * 0.35 + 0.15 + luck[2] * 0.4, 0.05 + fling * 0.25, 0.3 + luck[3] * 0.7],
      legR: [ahead * 0.35 + 0.15 + luck[3] * 0.4, 0.05 + fling * 0.25, 0.3 + luck[2] * 0.7],
      lean: down.z * 0.35, head: down.z * 0.3,
    }));
  }

  /** On the ground: flat on whatever is under them, never a limb in the air. */
  private sprawl(lying: number) {
    const { down, luck: [a, b, c, d, e, f, g, h] } = this;
    const onBack = shape({
      armL: [-0.12, 0.35 + a * 1.2, 0.3 + b * 1.4, c > 0.5 ? 1.35 : -1.35], armR: [-0.12, 0.35 + d * 1.2, 0.3 + e * 1.4, f > 0.4 ? 1.35 : -1.35],
      // Often one knee stays up, foot flat on the ground
      legL: g > 0.55 ? [0.75, 0.12, 1.45] : [0, 0.1 + a * 0.35, 0.08], legR: g < 0.3 ? [0.7, 0.15, 1.35] : [0, 0.1 + d * 0.35, 0.08],
      lean: 0.02, swing: (h - 0.5) * 0.3, head: 0.02,
    });
    const onFront = shape({
      armL: a > 0.4 ? [2.65, 0.35 + b * 0.4, 0.5 + c * 0.9, 1.4] : [0.12, 0.25 + b * 0.6, 0.35, 1.3], armR: d > 0.6 ? [2.6, 0.4 + e * 0.4, 0.5 + f * 0.9, 1.4] : [0.12, 0.3 + e * 0.7, 0.4, 1.3],
      legL: [0.02, 0.12 + g * 0.35, 0.1], legR: [0.02, 0.1 + h * 0.35, 0.12 + c * 0.25],
      lean: -0.04, swing: (h - 0.5) * 0.25, head: -0.12,
    });
    const onSide = shape({
      armL: [0.9 + a * 0.5, 0.05, 0.6 + b * 0.8, 0], armR: [0.7 + c * 0.6, 0.05, 0.7 + d * 0.8, 0],
      legL: [0.55 + e * 0.5, 0.02, 0.8 + f * 0.6], legR: [0.2 + g * 0.4, 0.02, 0.5 + h * 0.5],
      lean: 0.25, head: 0.15,
    });
    const flat = down.z < 0 ? onBack : onFront;
    mixPose(flat, onSide, smooth(0.55, 0.9, Math.abs(down.x)));
    mixPose(this.goal, flat, lying);
  }
}
