import * as THREE from "three";
import type { Point } from "./config";
import { groundHeight } from "./map";
import type { Crowd, Person } from "./people";
import { COMBO, MOVES, strikePose, type Blow, type Move, type MoveId } from "./moves";
import { Flop, flinch, legDrop, mixPose, newPose, rise, type Hurt, type Pose } from "./pose";
import { FALLERS, MIDDLE_M, type Physics } from "./physics";
import { boxDistance, leaveBox, onLand, type Solids } from "./solids";
import { CAST, type CastId } from "./story";
import type { Vehicle } from "./traffic";

const TOUGH = { friend: 8, stranger: 2, player: 8 }; // how much each can take before going down
const CHASE = 4.5; // m/s
const STROLL = 1.9; // m/s
const GRUDGE_S = 12;
const GIVE_UP_M = 25;
const FIGHTS_BACK = 0.4; // share of strangers who do not just run
const RUN_OVER = 3; // m/s, slower than this a vehicle only nudges
const BODY_M = 0.36;
const RISE_S = 1.15;
const COMBO_S = 1.1; // the next press within this carries the combination on
const FLINCH_S = 0.55;
const BACK_S = 0.45; // stepping back from something in the way
const ROUND_S = 0.9; // then walking round it
const KNEE_M = 1; // close enough for a knee
const PRANK_AFTER_S = 7;
const PRANK_EVERY_S = 45;
const BEAT_S = 5; // between two things the same person says

interface Mind {
  health: number;
  /** Seconds of anger left. */
  angry: number;
  blow: { id: MoveId; move: Move; age: number; landed: boolean; prank: boolean } | null;
  /** How many blows into a combination, and seconds since the last. */
  combo: number;
  since: number;
  /** Reeling from a blow, still standing. */
  reel: { pose: Pose; age: number } | null;
  flop: Flop;
  /** Asked for while the last one was finishing. */
  queued: Blow | null;
  /** 1 is the right fist, -1 the left. They take turns. */
  hand: 1 | -1;
  nextBlow: number;
  /** Which body in the physics, while on the ground. */
  slot: number;
  downFor: number;
  rising: { age: number; pose: Pose; from: THREE.Quaternion; to: THREE.Quaternion; y: number } | null;
  /** Where they go when there is nothing to fight about. */
  post: (Point & { heading: number }) | null;
  stuck: number;
  /** Getting round something: seconds into it, and which side. */
  detour: { age: number; side: number } | null;
  wayRound: 1 | -1;
  bored: number;
  /** Up to something: do not walk home yet. */
  teasing: boolean;
  quiet: number;
}

export interface BrawlEvents {
  onSwing: () => void;
  onSmack: (at: Point, force: number) => void;
  onSay: (who: Person, text: string) => void;
  /** The player is pushed, without falling. */
  onShove: (vx: number, vz: number) => void;
  onPlayerDown: () => void;
  onPlayerUp: () => void;
  /** The player put a friend on the ground. */
  onFloored: (id: CastId) => void;
}

/** What put somebody down: where it caught them, and how it turns them. */
interface Fall {
  hurt: Hurt;
  side: number;
  tip: number;
  round: number;
}
const CRASH: Fall = { hurt: "gut", side: 1, tip: 5, round: 0 };

const angle = (from: number, to: number) => Math.atan2(Math.sin(to - from), Math.cos(to - from));
const pick = <T,>(list: readonly T[]) => list[Math.floor(Math.random() * list.length)];

/** Everything rough: blows, grudges, people run over, people falling on people, and getting up again. */
export class Brawl {
  private readonly minds = new Map<Person, Mind>();
  private readonly slots: (Person | null)[] = Array.from({ length: FALLERS }, () => null);

  constructor(private readonly crowd: Crowd, private readonly physics: Physics, private readonly solids: Solids, private readonly events: BrawlEvents) {}

  private mind(p: Person): Mind {
    const known = this.minds.get(p);
    if (known) return known;
    const fresh: Mind = { health: this.toughness(p), angry: 0, blow: null, combo: 0, since: 0, reel: null, flop: new Flop(), queued: null, hand: 1, nextBlow: 0, slot: -1, downFor: 0, rising: null, post: null, stuck: 0, detour: null, wayRound: 1, bored: 0, teasing: false, quiet: 0 };
    this.minds.set(p, fresh);
    return fresh;
  }

  private toughness(p: Person) {
    return p.played ? TOUGH.player : p.id ? TOUGH.friend : TOUGH.stranger;
  }

  /** Where a friend stands when left alone. */
  setPost(p: Person, post: Point & { heading: number }) {
    this.mind(p).post = { ...post };
  }

  /** Forgets every grudge, and stops whatever this person was doing. */
  calm(p: Person) {
    const mind = this.mind(p);
    Object.assign(mind, { angry: 0, blow: null, queued: null, stuck: 0, bored: 0, health: this.toughness(p) });
    p.act = 0;
  }

  /** Starts a fight with the player. */
  provoke(p: Person, seconds: number) {
    const mind = this.mind(p);
    mind.angry = seconds;
    mind.health = this.toughness(p);
    mind.nextBlow = 1.2;
  }

  strike(by: Person, kind: Blow, prank = false) {
    const mind = this.mind(by);
    if (by.tumble) return;
    if (mind.blow) {
      if (mind.blow.landed) mind.queued = kind;
      return;
    }
    mind.combo = mind.since < COMBO_S ? mind.combo + 1 : 0;
    const order = COMBO[kind];
    const id = by.played ? order[mind.combo % order.length] : order[Math.floor(Math.random() * order.length)];
    // A knee needs somebody right there. Otherwise it is a kick to the front
    const move = id === "knee" && !this.isClose(by) ? "front" : id;
    mind.hand = mind.hand === 1 ? -1 : 1;
    mind.since = 0;
    mind.blow = { id: move, move: MOVES[move], age: 0, landed: false, prank };
    this.events.onSwing();
  }

  private isClose(by: Person) {
    return this.crowd.people.some((p) => p !== by && !p.hidden && !p.tumble && Math.hypot(p.x - by.x, p.z - by.z) < KNEE_M);
  }

  isStriking(p: Person) {
    return this.mind(p).blow !== null;
  }

  /** A foot is out at full stretch right now. */
  isBooting(p: Person) {
    const { blow } = this.mind(p);
    return blow?.move.kind === "kick" && Math.abs(blow.age / blow.move.lasts - blow.move.landsAt) < 0.1;
  }

  isAngry(p: Person) {
    return this.mind(p).angry > 0;
  }

  update(dt: number, me: Person, onFoot: boolean, idle: boolean, vehicles: readonly Vehicle[]) {
    this.runOver(me, onFoot, vehicles);
    for (const p of this.crowd.people) {
      if (p.hidden || Math.hypot(p.x - me.x, p.z - me.z) > 60) continue;
      const mind = this.minds.get(p);
      if (!mind) continue;
      mind.quiet -= dt;
      mind.since += dt;
      if (mind.angry <= 0) mind.health = Math.min(this.toughness(p), mind.health + dt * 0.3);
      if (p.tumble) {
        this.lie(p, mind, dt);
        continue;
      }
      this.swing(p, mind, dt, me, onFoot);
      this.show(p, mind, dt);
      if (p !== me) this.act(p, mind, dt, me, onFoot, vehicles);
    }
    if (idle && onFoot) this.tease(dt, me);
    else for (const mind of this.minds.values()) mind.teasing = false;
  }

  /* Blows */

  private swing(p: Person, mind: Mind, dt: number, me: Person, onFoot: boolean) {
    const { blow } = mind;
    if (!blow) return;
    const { lasts, landsAt } = blow.move;
    blow.age += dt;
    if (!blow.landed && blow.age >= lasts * landsAt) {
      blow.landed = true;
      this.land(p, blow.move, mind.hand, blow.prank, me, onFoot);
    }
    if (blow.age < lasts) return;
    mind.blow = null;
    const { queued } = mind;
    mind.queued = null;
    if (queued) this.strike(p, queued);
  }

  /** Lays a blow, or the shock of taking one, over whatever else the body is doing. */
  private show(p: Person, mind: Mind, dt: number) {
    const { blow, reel } = mind;
    p.act = blow ? strikePose(p.pose, blow.move, Math.min(1, blow.age / blow.move.lasts), mind.hand) : 0;
    if (reel) {
      reel.age += dt;
      const t = reel.age / FLINCH_S;
      const share = Math.min(1, t * 9) * (1 - THREE.MathUtils.smoothstep(t, 0.35, 1));
      if (p.act > 0) mixPose(p.pose, reel.pose, share);
      else p.pose.set(reel.pose);
      p.act = Math.max(p.act, share);
      if (t >= 1) mind.reel = null;
    }
    p.plant = 1;
    p.drop = p.act > 0 ? legDrop(p.pose) * p.act : 0;
  }

  /** Whoever is right in front takes it. */
  private land(by: Person, move: Move, hand: number, prank: boolean, me: Person, onFoot: boolean) {
    const { reach } = move;
    let target: Person | null = null;
    let nearest = reach;
    for (const p of by.played ? this.crowd.people : [me]) {
      if (p === by || p.hidden || p.tumble || (p === me && !onFoot)) continue;
      const dx = p.x - by.x, dz = p.z - by.z;
      const d = Math.hypot(dx, dz);
      if (d >= nearest || Math.abs(angle(by.heading, Math.atan2(dx, dz))) > 0.95 || Math.abs(p.lift - by.lift) > 1.2) continue;
      nearest = d;
      target = p;
    }
    if (target) this.hurt(target, by, move, hand, prank, me);
  }

  private hurt(p: Person, by: Person, move: Move, hand: number, prank: boolean, me: Person) {
    const mind = this.mind(p);
    const { damage, shove, hurt, fall } = move;
    const d = Math.hypot(p.x - by.x, p.z - by.z) || 1;
    const x = (p.x - by.x) / d, z = (p.z - by.z) / d;
    this.events.onSmack(p, damage / 2);
    if (!prank) mind.health -= damage;
    if (mind.health <= 0) {
      mind.angry = 0;
      if (p === me && by.id) this.say(by, CAST[by.id].won);
      if (p === me) this.mind(by).angry = 0; // honour satisfied
      this.topple(p, { x: x * fall.away, y: fall.up, z: z * fall.away }, me, { hurt, side: hand, tip: fall.tip, round: fall.round * hand });
      if (by === me && p.id) {
        this.say(p, CAST[p.id].floored);
        this.events.onFloored(p.id);
      }
      return;
    }
    // Struck by a right hand, it comes from their left when they face each other
    const facing = Math.sin(p.heading) * x + Math.cos(p.heading) * z < 0 ? 1 : -1;
    mind.reel = { pose: flinch(hurt, hand * facing), age: 0 };
    if (p === me) this.events.onShove(x * shove, z * shove);
    else {
      p.x += x * 0.25;
      p.z += z * 0.25;
      this.solids.pushOut(p, BODY_M);
    }
    if (by !== me) return;
    if (p.id) {
      if (mind.angry <= 0) mind.nextBlow = 0.5;
      mind.angry = Math.max(mind.angry, GRUDGE_S);
      this.say(p, pick(CAST[p.id].hit));
    } else if (mind.angry <= 0) {
      if (Math.random() < FIGHTS_BACK) mind.angry = GRUDGE_S / 2;
      else p.startled = 4;
    }
  }

  private say(p: Person, text: string) {
    const mind = this.mind(p);
    if (mind.quiet > 0) return;
    mind.quiet = BEAT_S;
    this.events.onSay(p, text);
  }

  /* Falling */

  /** Knocks somebody off their feet. From here the physics has them. */
  topple(p: Person, v: { x: number; y: number; z: number }, me: Person, how: Fall = CRASH) {
    const slot = this.slots.indexOf(null);
    if (slot < 0 || p.tumble) return false;
    const mind = this.mind(p);
    this.slots[slot] = p;
    Object.assign(mind, { slot, downFor: 0, rising: null, blow: null, queued: null, health: this.toughness(p) });
    const y = groundHeight(p.x, p.z) + p.lift;
    // Head over heels the way they are thrown, and round by the side they were caught on
    const pace = Math.hypot(v.x, v.z) || 1;
    const tip = (how.tip * (0.8 + Math.random() * 0.45)) / pace;
    const loose = () => (Math.random() - 0.5) * 1.6;
    this.physics.fall(slot, { x: p.x, y, z: p.z }, p.heading, v, { x: v.z * tip + loose(), y: how.round * (0.75 + Math.random() * 0.4) + loose(), z: -v.x * tip + loose() });
    mind.reel = null;
    mind.flop.start(p.act > 0.3 ? p.pose : newPose(), flinch(how.hurt, how.side));
    Object.assign(p, { act: 1, plant: 0, drop: 0, gait: 0, airborne: 0, lift: 0, busy: true, solid: false });
    p.tumble = { at: new THREE.Vector3(p.x, y + MIDDLE_M, p.z), turn: new THREE.Quaternion() };
    p.pose.set(mind.flop.pose);
    if (p === me) this.events.onPlayerDown();
    return true;
  }

  private lie(p: Person, mind: Mind, dt: number) {
    const { tumble } = p;
    if (!tumble) return;
    mind.downFor += dt;
    if (!mind.rising) {
      const { at, turn, speed, vy, spin } = this.physics.fallenPose(mind.slot);
      tumble.at.set(at.x, at.y, at.z);
      tumble.turn.set(turn.x, turn.y, turn.z, turn.w);
      p.x = at.x;
      p.z = at.z;
      mind.flop.update(dt, tumble.turn, spin, at.y - groundHeight(at.x, at.z), vy);
      p.pose.set(mind.flop.pose);
      this.knockOn(p, mind, speed);
      if (!(mind.downFor > 1.5 && speed < 0.6) && mind.downFor < 6) return;
      this.physics.standUp(mind.slot);
      this.slots[mind.slot] = null;
      // Up, facing the way the chest or the head was pointing
      const ahead = new THREE.Vector3(0, 0, 1).applyQuaternion(tumble.turn);
      if (Math.hypot(ahead.x, ahead.z) < 0.3) ahead.set(0, 1, 0).applyQuaternion(tumble.turn);
      p.heading = Math.atan2(ahead.x, ahead.z);
      mind.rising = { age: 0, pose: p.pose.slice(), from: tumble.turn.clone(), to: new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), p.heading), y: tumble.at.y };
      return;
    }
    const { rising } = mind;
    rising.age += dt;
    const t = Math.min(1, rising.age / RISE_S);
    // Round onto their feet first, then up
    const eased = THREE.MathUtils.smoothstep(t, 0, 0.55);
    this.solids.pushOut(p, BODY_M);
    tumble.turn.slerpQuaternions(rising.from, rising.to, eased);
    tumble.at.set(p.x, rising.y + (groundHeight(p.x, p.z) + MIDDLE_M - rising.y) * eased, p.z);
    rise(p.pose, rising.pose, t);
    p.act = 1 - THREE.MathUtils.smoothstep(t, 0.85, 1);
    p.plant = eased;
    p.drop = legDrop(p.pose) * p.act * eased;
    if (t < 1) return;
    p.tumble = null;
    mind.rising = null;
    if (p.played) this.events.onPlayerUp();
    else if (!p.id) {
      p.startled = 3;
      if (mind.angry <= 0) this.crowd.rejoin(p);
    }
  }

  /** Somebody flying through the air takes others down with them. */
  private knockOn(p: Person, mind: Mind, speed: number) {
    if (speed < 3 || mind.downFor > 1) return;
    for (const other of this.crowd.people) {
      if (other === p || other.hidden || other.tumble || other.played || Math.abs(other.x - p.x) > 0.8 || Math.abs(other.z - p.z) > 0.8) continue;
      const d = Math.hypot(other.x - p.x, other.z - p.z) || 1;
      if (d < 0.8 && this.topple(other, { x: ((other.x - p.x) / d) * speed * 0.5, y: 1.4, z: ((other.z - p.z) / d) * speed * 0.5 }, p)) this.events.onSmack(other, 0.5);
    }
  }

  /** Vehicles throw whoever they hit. */
  private runOver(me: Person, onFoot: boolean, vehicles: readonly Vehicle[]) {
    for (const v of vehicles) {
      const speed = Math.hypot(v.vx, v.vz);
      if (speed < RUN_OVER || Math.abs(v.x - me.x) > 50 || Math.abs(v.z - me.z) > 50) continue;
      for (const p of this.crowd.people) {
        if (p.hidden || p.tumble || (p === me && !onFoot) || Math.abs(p.x - v.x) > 4 || Math.abs(p.z - v.z) > 4 || boxDistance(p, v) > BODY_M + 0.08) continue;
        // Only if it is moving towards them
        const dx = p.x - v.x, dz = p.z - v.z;
        const d = Math.hypot(dx, dz) || 1;
        if ((v.vx * dx + v.vz * dz) / d < speed * 0.35) continue;
        const thrown = this.topple(p, { x: v.vx * 0.8 + (dx / d) * 1.6, y: 2 + Math.min(3.5, speed * 0.2), z: v.vz * 0.8 + (dz / d) * 1.6 }, me, { hurt: pick(["leg", "gut"] as const), side: Math.random() < 0.5 ? 1 : -1, tip: 3 + Math.min(5, speed * 0.4), round: (Math.random() - 0.5) * 9 });
        if (thrown) this.events.onSmack(p, Math.min(1, speed / 10));
      }
    }
  }

  /* Making up their minds */

  private act(p: Person, mind: Mind, dt: number, me: Person, onFoot: boolean, vehicles: readonly Vehicle[]) {
    if (mind.angry > 0) {
      mind.angry -= dt;
      mind.nextBlow -= dt;
      p.busy = true;
      const d = Math.hypot(me.x - p.x, me.z - p.z);
      if (!onFoot || me.tumble || d > GIVE_UP_M || mind.stuck > 3) mind.angry = 0;
      const to = Math.atan2(me.x - p.x, me.z - p.z);
      p.heading += angle(p.heading, to) * (1 - Math.exp(-9 * dt));
      if (d > 1.12) this.walk(p, mind, dt, me, CHASE, vehicles);
      else p.gait = Math.max(0, p.gait - dt * 6);
      if (d < 1.3 && mind.nextBlow <= 0) {
        mind.nextBlow = 0.8 + Math.random() * 0.8;
        this.strike(p, Math.random() < 0.3 ? "kick" : "punch");
      }
      if (mind.angry <= 0) mind.stuck = 0;
      return;
    }
    if (!p.busy || mind.blow || mind.teasing) return;
    if (!p.id) return this.crowd.rejoin(p);
    // Friends walk back to where they were
    const { post } = mind;
    const left = post ? Math.hypot(post.x - p.x, post.z - p.z) : 0;
    if (!post || left < 0.3 || mind.stuck > 3) {
      Object.assign(mind, { stuck: 0 });
      p.busy = false;
      p.facing = post && left < 1 ? post.heading : p.heading;
      return;
    }
    p.heading += angle(p.heading, Math.atan2(post.x - p.x, post.z - p.z)) * (1 - Math.exp(-7 * dt));
    this.walk(p, mind, dt, post, STROLL, vehicles);
  }

  private walk(p: Person, mind: Mind, dt: number, to: Point, pace: number, vehicles: readonly Vehicle[]) {
    const before = { x: p.x, z: p.z };
    const left = Math.hypot(to.x - p.x, to.z - p.z) || 1;
    // Walked into something: a step back, then round it, by the other side next time
    if (!mind.detour && mind.stuck > 0.35) mind.detour = { age: 0, side: (mind.wayRound = mind.wayRound === 1 ? -1 : 1) };
    const { detour } = mind;
    let ahead = Math.atan2(to.x - p.x, to.z - p.z);
    let step = Math.min(left, pace * dt);
    if (detour) {
      detour.age += dt;
      const back = detour.age < BACK_S;
      ahead += back ? Math.PI : detour.side * 1.25;
      step = back ? pace * 0.45 * dt : pace * dt;
      if (detour.age > BACK_S + ROUND_S) mind.detour = null;
    }
    const next = { x: p.x + Math.sin(ahead) * step, z: p.z + Math.cos(ahead) * step };
    for (const v of vehicles) if (Math.abs(v.x - next.x) < 4 && Math.abs(v.z - next.z) < 4) leaveBox(next, BODY_M, v);
    this.solids.pushOut(next, BODY_M);
    if (onLand(next)) {
      p.x = next.x;
      p.z = next.z;
    }
    const covered = Math.hypot(p.x - before.x, p.z - before.z);
    mind.stuck = covered < step * 0.25 ? mind.stuck + dt : Math.max(0, mind.stuck - dt * 0.5);
    p.phase += covered * (detour && detour.age < BACK_S ? -3 : 3);
    p.gait += (Math.min(1.4, pace / 2.4) - p.gait) * (1 - Math.exp(-8 * dt));
  }

  /** The troublesome ones cannot leave anybody standing about in peace. */
  private tease(dt: number, me: Person) {
    for (const p of Object.values(this.crowd.cast)) {
      const prank = p.id ? CAST[p.id].prank : undefined;
      if (!prank || p === me || p.hidden || p.tumble) continue;
      const mind = this.mind(p);
      const d = Math.hypot(me.x - p.x, me.z - p.z);
      mind.teasing = false;
      if (mind.angry > 0 || d > 3.2) {
        mind.bored = Math.min(0, mind.bored + dt);
        continue;
      }
      mind.bored += dt;
      if (mind.bored < PRANK_AFTER_S) continue;
      p.busy = mind.teasing = true;
      const off = angle(p.heading, Math.atan2(me.x - p.x, me.z - p.z));
      p.heading += off * (1 - Math.exp(-9 * dt));
      if (d > 1.05) {
        this.walk(p, mind, dt, me, STROLL * 1.4, []);
        continue;
      }
      if (Math.abs(off) > 0.3) continue;
      mind.bored = -PRANK_EVERY_S;
      this.say(p, prank.text);
      this.strike(p, prank.kick ? "kick" : "punch", true);
    }
  }
}
