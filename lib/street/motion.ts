import * as THREE from "three";
import { JOINT, type Pose } from "./pose";

/** How the body is moving right now. */
export interface Movement {
  /** Ground speed actually covered, m/s. */
  speed: number;
  /** Rate of turn, radians per second. */
  turning: number;
  airborne: boolean;
  /** Vertical speed as a share of take-off speed: 1 leaving the ground, 0 at the top, -1 coming down. */
  lift: number;
  /** Knees bent, about to jump. */
  crouching: boolean;
  /** Something held out in front with both hands. */
  carrying: "front" | null;
  /** A blow or a fall laid over all this, and how much of it shows. */
  pose: Pose;
  act: number;
  /** 1 with feet on the ground, 0 when the ground holds the whole body. */
  plant: number;
}

interface Joint {
  bone: THREE.Bone;
  /** Standing pose. */
  rest: THREE.Quaternion;
  /** What the animation clip last wrote, before this layer changed it. */
  clip: THREE.Quaternion;
  /** Turns the parent's axes into the character's. */
  frame: THREE.Quaternion;
}

/** Bend of one side of the body, in radians. Positive is forward, or folded for knees and elbows. */
interface Side {
  hip: number;
  knee: number;
  ankle: number;
  arm: number;
  elbow: number;
  spread: number;
  /** Turns a bent forearm in towards the chest. */
  twist: number;
  /** Leg out to the side. */
  out: number;
}

const DRIVEN = [
  "Hips", "Spine", "Chest", "Neck", "UpperArm_L", "ForeArm_L", "UpperArm_R", "ForeArm_R",
  "UpLeg_L", "Leg_L", "Foot_L", "UpLeg_R", "Leg_R", "Foot_R",
];
const FINGERS = ["Index", "Middle", "Ring", "Pinky"].flatMap((finger) => [`${finger}1`, `${finger}2`]);
const RUN_FROM = 3; // m/s, where a walk starts turning into a run
const RUN_FULL = 9.5; // m/s
const SPRING = 420;
const DAMPING = 30;
const mix = THREE.MathUtils.lerp;
const clamp01 = (n: number) => Math.min(1, Math.max(0, n));

/** Moves one side of the body towards a pose. */
function ease(side: Side, share: number, to: Omit<Side, "ankle">) {
  side.hip = mix(side.hip, to.hip, share);
  side.knee = mix(side.knee, to.knee, share);
  side.ankle = mix(side.ankle, Math.max(0, to.knee - to.hip) * 0.35, share);
  side.arm = mix(side.arm, to.arm, share);
  side.elbow = mix(side.elbow, to.elbow, share);
  side.spread = mix(side.spread, to.spread, share);
  side.twist = to.twist * share;
  side.out = to.out * share;
}

const euler = new THREE.Euler(0, 0, 0, "XZY"); // twist about the bone, then out, then forward
const goal = new THREE.Quaternion();
const back = new THREE.Quaternion();

/**
 * Walking, running and jumping, worked out from how the body is really moving,
 * so feet keep pace with the ground and a jump has a push, a tuck and a landing.
 * Sits on top of the animation clips and fades out when standing still.
 */
export class Motion {
  /** Called as each foot comes down. */
  onStep: () => void = () => undefined;
  private readonly joints = new Map<string, Joint>();
  private readonly hipHeight: number;
  private readonly thigh: number;
  private readonly shin: number;
  private phase = 0;
  private moving = 0;
  private air = 0;
  private lean = 0;
  private bank = 0;
  private squash = 0;
  private squashSpeed = 0;
  private leftLeads = true;
  private wasAirborne = false;

  /** Call with the bones in their standing pose. */
  constructor(bones: Map<string, THREE.Bone>, root: THREE.Object3D) {
    const upright = root.getWorldQuaternion(new THREE.Quaternion()).invert();
    for (const name of [...DRIVEN, ...FINGERS.flatMap((finger) => [`${finger}_L`, `${finger}_R`])]) {
      const bone = bones.get(name);
      if (!bone?.parent) continue;
      const frame = bone.parent.getWorldQuaternion(new THREE.Quaternion()).premultiply(upright);
      this.joints.set(name, { bone, rest: bone.quaternion.clone(), clip: bone.quaternion.clone(), frame });
    }
    this.hipHeight = bones.get("Hips")?.position.y ?? 0;
    this.thigh = bones.get("Leg_L")?.position.length() ?? 1;
    this.shin = bones.get("Foot_L")?.position.length() ?? 1;
  }

  /** The mixer skips values that did not change, so hand it back its own pose first. */
  restore() {
    for (const { bone, clip } of this.joints.values()) bone.quaternion.copy(clip);
    const hips = this.joints.get("Hips");
    if (hips) hips.bone.position.y = this.hipHeight;
  }

  /** Bends the knees on impact. `force` is 1 for an ordinary jump. */
  land(force: number) {
    this.squashSpeed += 13 * Math.min(1.5, force);
  }

  update(dt: number, move: Movement) {
    for (const joint of this.joints.values()) joint.clip.copy(joint.bone.quaternion);
    const ease = (rate: number) => 1 - Math.exp(-rate * dt);
    if (move.airborne && !this.wasAirborne) this.leftLeads = Math.cos(this.phase) >= 0;
    this.wasAirborne = move.airborne;
    this.moving += (clamp01(move.speed / 1.4) - this.moving) * ease(12);
    this.air += ((move.airborne ? 1 : 0) - this.air) * ease(move.airborne ? 20 : 30);
    this.squashSpeed += ((move.crouching ? 0.75 : 0) - this.squash) * SPRING * dt - this.squashSpeed * DAMPING * dt;
    this.squash = Math.min(1, Math.max(-0.05, this.squash + this.squashSpeed * dt));

    const run = clamp01((move.speed - RUN_FROM) / (RUN_FULL - RUN_FROM));
    this.lean += (mix(0.05, 0.24, run) * this.moving - this.lean) * ease(6);
    this.bank += (THREE.MathUtils.clamp(-move.turning * move.speed * 0.006, -0.2, 0.2) - this.bank) * ease(8);
    this.walk(move, dt);

    const weight = 1 - (1 - this.moving) * (1 - this.air) * (1 - clamp01(Math.abs(this.squash) * 4)) * (1 - move.act);
    if (weight < 0.002) return;
    this.pose(move, run, weight);
  }

  /** Moves the stride on by the ground covered: longer steps, not just faster ones, at speed. */
  private walk(move: Movement, dt: number) {
    const before = Math.floor((this.phase - 0.35) / Math.PI);
    const stride = 1.1 + 0.33 * move.speed; // m for two steps
    this.phase += ((move.speed * dt) / stride) * Math.PI * 2 * (move.airborne ? 0.12 : 1);
    if (Math.floor((this.phase - 0.35) / Math.PI) !== before && !move.airborne && this.moving > 0.3) this.onStep();
  }

  private pose(move: Movement, run: number, weight: number) {
    const { air, squash, moving, phase } = this;
    const left = this.side(phase, run, move, this.leftLeads);
    const right = this.side(phase + Math.PI, run, move, !this.leftLeads);
    if (move.carrying === "front") for (const arm of [left, right]) Object.assign(arm, { arm: 0.95, elbow: 0.75, spread: 0.06 });
    const { pose, act } = move;
    if (act > 0) {
      ease(left, act, {
        arm: pose[JOINT.armL], spread: pose[JOINT.armOutL], elbow: pose[JOINT.elbowL], twist: pose[JOINT.twistL],
        hip: pose[JOINT.hipL], out: pose[JOINT.hipOutL], knee: pose[JOINT.kneeL],
      });
      ease(right, act, {
        arm: pose[JOINT.armR], spread: pose[JOINT.armOutR], elbow: pose[JOINT.elbowR], twist: pose[JOINT.twistR],
        hip: pose[JOINT.hipR], out: pose[JOINT.hipOutR], knee: pose[JOINT.kneeR],
      });
    }
    // Hips and shoulders swing behind a blow: this is where the weight comes from
    const swing = pose[JOINT.swing] * act;
    const twist = Math.cos(phase) * moving * (1 - air) * (1 - act);
    const sway = Math.sin(phase) * moving * (1 - air);
    const tuck = (1 - Math.abs(move.lift)) * air;
    const upright = this.lean + squash * 0.4 + tuck * 0.16 - Math.max(0, move.lift) * air * 0.1;
    const fold = mix(upright, pose[JOINT.lean], act);
    const nod = mix(-fold * 0.85, pose[JOINT.head], act);

    this.turn("Hips", weight, fold * 0.35, -0.14 * twist + swing * 0.3, this.bank * 0.6 + 0.035 * sway);
    this.turn("Spine", weight, fold * 0.45, 0.13 * twist + swing * 0.3, this.bank * 0.3 - 0.03 * sway);
    this.turn("Chest", weight, fold * 0.35, 0.15 * twist + swing * 0.4, 0);
    // The head stays level and looks where he is going
    this.turn("Neck", weight, nod, -0.12 * twist - swing * 0.9, -this.bank * 0.6);
    for (const [name, side, out] of [["L", left, 1], ["R", right, -1]] as const) {
      this.turn(`UpLeg_${name}`, weight, -side.hip + fold * 0.35, -swing * 0.3, (0.03 + side.out) * out);
      this.turn(`Leg_${name}`, weight, side.knee, 0, 0);
      this.turn(`Foot_${name}`, weight, side.ankle, 0, 0);
      this.turn(`UpperArm_${name}`, weight, -side.arm, -side.twist * out, side.spread * out);
      this.turn(`ForeArm_${name}`, weight, -side.elbow, 0, 0);
    }

    // Fists while standing, half open when down
    const grip = act * mix(0.45, 1.35, move.plant);
    if (act > 0) for (const finger of FINGERS) {
      this.turn(`${finger}_L`, act, 0, 0, -grip);
      this.turn(`${finger}_R`, act, 0, 0, grip);
    }

    // Drop the hips by whatever the straighter leg lost in height, so that foot meets the ground
    const height = (s: Side) => this.thigh * Math.cos(s.hip) + this.shin * Math.cos(s.hip - s.knee);
    const drop = this.thigh + this.shin - Math.max(height(left), height(right));
    const spring = Math.max(0, Math.cos(phase * 2)) * 0.13 * run * moving;
    const hips = this.joints.get("Hips");
    if (hips) hips.bone.position.y = this.hipHeight + (spring - drop) * (1 - air) * weight * move.plant;
  }

  private side(phase: number, run: number, move: Movement, leads: boolean): Side {
    const { air, squash, moving } = this;
    const swing = Math.cos(phase);
    // Fold the knee while the leg comes through, straighten it to meet the ground
    const through = Math.max(0, -Math.sin(phase + 0.45)) ** 1.3;
    const push = Math.max(0, -Math.cos(phase - 0.2)) ** 2;
    const rise = Math.max(0, move.lift);
    const fall = clamp01(-move.lift);
    const top = 1 - Math.max(rise, fall);
    const leap = clamp01(move.speed / 5.4);
    const crouch = Math.max(0, squash);

    const ground: Side = {
      hip: (swing * mix(0.42, 0.78, run) + mix(0.06, 0.2, run)) * moving + crouch * 0.95,
      knee: (through * mix(0.95, 1.65, run) + mix(0.06, 0.2, run)) * moving + crouch * 1.85,
      ankle: (push * mix(0.35, 0.65, run) - Math.max(0, swing) * 0.18) * moving - crouch * 0.6,
      arm: -swing * mix(0.42, 0.85, run) * moving - crouch * (move.crouching ? 0.9 : -0.35),
      elbow: (mix(0.3, 1.35, run) - swing * 0.18) * moving + crouch * 0.5,
      spread: mix(0.04, 0.12, run) * moving + crouch * 0.22,
      twist: 0,
      out: 0,
    };
    // Push off long, tuck at the top, reach for the ground. On the move, one leg leads
    const flight: Side = {
      hip: rise * 0.1 + top * 0.8 + fall * 0.4 + leap * (leads ? 0.45 : -0.8) * (1 - fall * 0.6),
      knee: rise * 0.25 + top * 1.35 + fall * 0.5 + leap * (leads ? -0.15 : 0.35) * top,
      ankle: rise * 0.65 + top * 0.35 - fall * 0.12,
      arm: rise * 1.9 + top * 1.15 + fall * 0.45 + leap * (leads ? -1.1 : 0.1),
      elbow: 0.45 + top * 0.45,
      spread: 0.15 + top * 0.45 + fall * 0.6,
      twist: 0,
      out: 0,
    };
    return {
      hip: mix(ground.hip, flight.hip, air),
      knee: Math.max(0, mix(ground.knee, flight.knee, air)),
      ankle: mix(ground.ankle, flight.ankle, air),
      arm: mix(ground.arm, flight.arm, air),
      elbow: mix(ground.elbow, flight.elbow, air),
      spread: mix(ground.spread, flight.spread, air),
      twist: 0,
      out: 0,
    };
  }

  /** Turns a bone about the character's own axes, starting from the standing pose. */
  private turn(name: string, weight: number, x: number, y: number, z: number) {
    const joint = this.joints.get(name);
    if (!joint) return;
    goal.setFromEuler(euler.set(x, y, z)).multiply(joint.frame).premultiply(back.copy(joint.frame).invert()).multiply(joint.rest);
    joint.bone.quaternion.slerp(goal, weight);
  }
}
