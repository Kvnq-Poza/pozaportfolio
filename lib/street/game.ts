import * as THREE from "three";
import { Atmosphere } from "./atmosphere";
import { StreetAudio } from "./audio";
import { Avatar, type Clip } from "./avatar";
import { Brawl } from "./brawl";
import type { Movement } from "./motion";
import type { Blow } from "./moves";
import { newPose } from "./pose";
import { PARK_PITCH, STAGE } from "./blocks";
import { buildCity, type City } from "./city";
import {
  PALETTE, SKILL_TOKENS, SPAWN, TUNING,
  type LookId, type Point, type Progress,
} from "./config";
import { createDanfo, type Danfo } from "./danfo";
import { loadFigures } from "./figures";
import { Herd, createLoose, type Goat, type Loose } from "./loose";
import { BLOCKS, DISTRICTS, ROADS, groundHeight, shoreDistance, surfaceAt, type District } from "./map";
import { Minimap, type Blip } from "./minimap";
import { windTime } from "./nature";
import { PARTY_SPOTS, Party, STAGE_WASH } from "./party";
import { Crowd, type Person } from "./people";
import { MIDDLE_M, Physics, VEHICLES } from "./physics";
import { Glow } from "./glow";
import { forgetShapes } from "./kit";
import { LADDER, pickQuality, type Quality } from "./quality";
import { Solids } from "./solids";
import { BANTER, BOARDS, CAST, CAST_IDS, CHAPTERS, DESKS, PARTY_POST, PROLOGUE, chapterById, isOpen, type CastId, type Chapter, type ChapterId, type Delivery, type Line } from "./story";
import { MINE, SEATS, Traffic, type Seat, type Vehicle } from "./traffic";

export interface Hud {
  /** The chapter being followed, if any is left. */
  chapter: ChapterId | null;
  objective: string;
  /** Metres to the nearest target. */
  metres: number | null;
}

export interface GameEvents {
  onLoad: (share: number) => void;
  onReady: () => void;
  onLoadError: (error: unknown) => void;
  onHud: (hud: Hud) => void;
  onPrompt: (label: string | null) => void;
  onLine: (line: Line | null) => void;
  onShout: (text: string, big?: boolean) => void;
  onDriving: (driving: boolean) => void;
  /** The player is now somebody else. */
  onCast: (id: CastId) => void;
  /** A cinematic is playing: the page hides its controls. */
  onCinematic: (playing: boolean) => void;
  onSkill: (name: string) => void;
  onChapter: (id: ChapterId) => void;
  onGoal: () => void;
  /** Once per second of play. */
  onSecond: () => void;
}

interface GameOptions {
  canvas: HTMLCanvasElement;
  map: HTMLCanvasElement;
  /** Family name of the display face, already loaded. */
  font: string;
  progress: Progress;
  reducedMotion: boolean;
  muted: boolean;
  events: GameEvents;
}

type Key = "up" | "down" | "left" | "right" | "run";
const KEYS: Record<string, Key> = {
  KeyW: "up", ArrowUp: "up",
  KeyS: "down", ArrowDown: "down",
  KeyA: "left", ArrowLeft: "left",
  KeyD: "right", ArrowRight: "right",
  ShiftLeft: "run", ShiftRight: "run",
};

/** talk: go to the giver. task: do the job. switch: throw the feeder. */
type Phase = "talk" | "task" | "switch";

const DIGITS = ["Digit1", "Digit2", "Digit3", "Digit4", "Digit5"];
const TAP_MS = 220; // a click shorter than this, and that hardly moved, is a punch
const TAP_PX = 5;
const HIP_TO_MIDDLE = MIDDLE_M - 1; // m, on a body of size 1
const RIDE_NAMES = { danfo: "the danfo", keke: "the keke", saloon: "the car", okada: "the okada" };
const COMPLAINTS = ["Ah ah! My car!", "Thief! Thief!", "Oga, you no get licence!"];
const ROOF = { danfo: 2.56, keke: 2.24, saloon: 1.74, okada: 0.92 }; // m, where things ride
const LOAD_Z = { danfo: 1.15, keke: 0, saloon: -0.25, okada: -0.7 }; // m, along the vehicle

const NO_THREAT = { x: 1e5, z: 0, speed: 0 };
const IDLE_MS = 12_000; // standing still this long halves the frame rate
const TEAM_SIZE = 2; // the developers picked up for the hub
const POWER_ON_S = 5.2;
const BEACON_HIDE_M = 14; // the light shaft is for finding things, not for up close
const HALF_MS = 1000 / 30;
const JUDGE_MS = 500; // how long to time frames before judging them
const CLIMB_AFTER = 16; // good judgements in a row before trying the next step up
const GLOW = 0.16;
const MARKET = { x: -100, z: -34 };
const LONGEST_PHYSICS_S = 1 / 29; // one step a frame down to 30 frames a second, so slow devices do not get extra work
const LAMP_COLOR = "#ffc983";
const WARM_UP_S = 5; // first frames are slow while textures upload
const HOURS = [17.9, 18.4, 18.8, 19.2, 19.6, 20]; // by chapters done
const FINALE_HOUR = 20.5;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const ease = (rate: number, dt: number) => 1 - Math.exp(-rate * dt);
const turn = (from: number, to: number) => Math.atan2(Math.sin(to - from), Math.cos(to - from));
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.z - b.z);

export class StreetGame {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(52, 1, 0.3, 1300);
  private readonly glow: Glow | null;
  private readonly quality: Quality;
  private readonly sky: Atmosphere;
  private readonly city: City;
  private readonly danfo: Danfo;
  private readonly crowd: Crowd;
  private readonly traffic: Traffic;
  private readonly loose: Loose[];
  private readonly herd = new Herd();
  private readonly goats = this.herd.goats;
  private readonly solids: Solids;
  private brawl: Brawl | null = null;
  /** Who the player is. */
  private active: CastId = "poza";
  /** Made on the first tap: browsers allow no sound before one. */
  private audio: StreetAudio | null = null;
  private muted: boolean;
  private readonly minimap = new Minimap();
  private readonly party: Party;
  private readonly events: GameEvents;
  private readonly canvas: HTMLCanvasElement;
  private readonly map: HTMLCanvasElement;
  private readonly calm: boolean;
  private readonly abort = new AbortController();
  private readonly observer: ResizeObserver;
  private readonly beacons: THREE.Group[] = [];
  private readonly lamps: THREE.PointLight[] = [];
  private readonly parcel: THREE.Group;

  private avatar: Avatar | null = null;
  /** Ready once loading is done. */
  private physics: Physics | null = null;
  private readonly movement: Movement = { speed: 0, turning: 0, airborne: false, lift: 0, crouching: false, carrying: null, pose: newPose(), act: 0, plant: 1 };
  /** How Poza moves while somebody else is being played. */
  private readonly resting: Movement = { speed: 0, turning: 0, airborne: false, lift: 0, crouching: false, carrying: null, pose: newPose(), act: 0, plant: 1 };
  /** Seconds left in which a pressed jump still counts, and of the crouch before it. */
  private jumpWanted = 0;
  private crouch = 0;
  private sinceKick = 0;
  /** Seconds since his feet last touched anything. */
  private offGround = 0;
  /** Height the body is drawn at: follows the feet, but glides over kerbs. */
  private footY = 0;
  /** Camera shake left from the last crash, 0 to 1. */
  private shake = 0;
  private readonly player = { x: SPAWN.player.x, z: SPAWN.player.z, y: 0, vx: 0, vy: 0, vz: 0, heading: -0.35 };
  /** The vehicle being driven, if any. */
  private ride: Vehicle | null = null;
  private bantered = 0;
  /** Asked for before the game had an avatar to dress. */
  private wanted: readonly LookId[] = [];
  private preparing: AbortController | null = null;
  private playing = false;
  private held = false; // a panel is open: the world runs, input does not
  private readonly keys = new Set<Key>();
  private readonly stick = { x: 0, y: 0 };
  private yaw = -0.5;
  private pitch = 0.27;
  private drag: { id: number; x: number; y: number; moved: number; at: number } | null = null;
  private sinceDrag = 9;
  private reach = 9;
  private readonly lookAt = new THREE.Vector3();
  private readonly shift = { x: 0, y: 0 };
  private readonly shiftGoal = { x: 0, y: 0 };
  private prompt: { label: string; run: () => void } | null = null;
  private hud = "";
  private clock = 0;
  private secondsLeft = 1;
  private mapIn = 0;
  private lightsIn = 0;
  private goalPause = 0;
  private last = 0;
  private timed = { frames: 0, ms: 0, good: 0, long: 0, needed: CLIMB_AFTER, sinceClimb: Infinity };
  /** Steps taken down the quality ladder. */
  private lowered = 0;
  private frames = 0;
  private due = 0;
  private lastInput = 0;
  private soundIn = 0;
  private litNight = -1;

  private readonly power: Record<District, number>;
  private readonly done: Set<ChapterId>;
  private readonly skills: Set<string>;
  private chapter: Chapter | null = null;
  private phase: Phase = "talk";
  /** What is in the player's hands, or on the roof: the parcel, or one of the loose things. */
  private cargo: "parcel" | number | null = null;
  private readonly parcelAt = { x: 0, z: 0 };
  private readonly aboard = new Set<number>();
  private readonly delivered = new Set<number>();
  private talk: { lines: Line[]; at: number; with: Point | null; then: () => void } | null = null;
  private cinematic: { id: ChapterId; age: number; centre: THREE.Vector3 } | null = null;
  private readonly fireworks: { mesh: THREE.Points; velocity: Float32Array; age: number }[] = [];
  private nextFirework = 0;

  constructor({ canvas, map, font, progress, reducedMotion, muted, events }: GameOptions) {
    this.canvas = canvas;
    this.map = map;
    this.events = events;
    this.calm = reducedMotion;
    this.muted = muted;
    this.quality = pickQuality();
    const { quality } = this;
    this.done = new Set(progress.done);
    this.skills = new Set(progress.skills);
    const on = (d: District) => (CHAPTERS.some((c) => c.lights.includes(d) && this.done.has(c.id)) ? 1 : 0);
    this.power = { home: on("home"), market: on("market"), press: on("press"), hub: on("hub"), office: on("office"), cinema: on("cinema"), beach: on("beach") };

    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: !quality.bloom, powerPreference: quality.phone ? "default" : "high-performance" });
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.02;

    const manager = new THREE.LoadingManager();
    this.sky = new Atmosphere(quality.shadowSize);
    this.sky.setHour(this.hour(), true);
    this.scene.fog = this.sky.fog;
    this.city = buildCity(manager, font, quality);
    this.danfo = createDanfo(font, this.city.materials);
    this.solids = new Solids(this.city.colliders);
    this.traffic = new Traffic(this.city.materials, this.solids, { ...SPAWN.bus, heading: -Math.PI / 2 });
    this.traffic.onHonk = (car) => this.audio?.honk(car, this.player, this.yaw, car.kind);
    this.traffic.onSpill = (car) => this.unseat(car, true);
    const ride = chapterById("peervault").task;
    this.crowd = new Crowd([
      ...(ride.kind === "ride" ? ride.people.map((p) => ({ ...p, heading: 0 })) : []),
      ...PARTY_SPOTS,
    ], quality.wanderers, quality.closeUpM, this.solids, this.city.colliders.filter(({ hw, hd }) => hw < 0.35 && hd < 0.35), this.traffic.riders.length);
    this.party = new Party();
    this.scene.add(this.sky.group, this.city.group, this.danfo.group, this.traffic.group, this.crowd.group, this.party.group, this.herd.group);
    this.loose = createLoose(this.scene, this.city.materials);
    forgetShapes();
    this.parcel = this.createParcel();
    for (let i = 0; i < 10; i++) this.beacons.push(this.createBeacon());
    for (let i = 0; i < quality.lamps; i++) {
      const lamp = new THREE.PointLight(LAMP_COLOR, 0, 24, 1.5);
      this.lamps.push(lamp);
      this.scene.add(lamp);
    }

    this.glow = quality.bloom ? new Glow() : null;
    // Buildings throw their shadows through one simple shape per block, which only the shadow pass may see
    const { shadowMap } = this.renderer;
    const drawShadows = shadowMap.render.bind(shadowMap);
    shadowMap.render = (...args) => {
      for (const caster of this.city.casters) caster.visible = true;
      drawShadows(...args);
      for (const caster of this.city.casters) caster.visible = false;
    };

    this.me.played = true;
    Object.assign(this.me, { x: this.player.x, z: this.player.z, hidden: false });
    this.pickNextChapter();
    this.relight();
    this.lookAt.set(this.player.x, 1.8, this.player.z);
    this.observer = new ResizeObserver(() => this.resize());
    this.observer.observe(canvas);
    this.resize();
    this.listen();
    this.load(manager, progress.look).catch(events.onLoadError);
  }

  private async load(manager: THREE.LoadingManager, look: LookId) {
    const share = { surfaces: 0, avatar: 0, figures: 0, physics: 0 };
    const report = () => this.events.onLoad(0.1 + share.surfaces * 0.2 + share.avatar * 0.3 + share.figures * 0.2 + share.physics * 0.2);
    const arrived = (part: "figures" | "physics") => <T,>(value: T) => {
      share[part] = 1;
      report();
      return value;
    };
    const surfaces = new Promise<void>((resolve, reject) => {
      manager.onProgress = (_, loaded, total) => {
        share.surfaces = Math.max(share.surfaces, loaded / total);
        report();
      };
      manager.onLoad = () => resolve();
      manager.onError = (url) => reject(new Error(`Could not load ${url}`));
    });
    // The city's shaders need nothing from the network, so they are built while the files arrive
    const city = this.compile(this.scene);
    const [figures, physics, avatar] = await Promise.all([
      loadFigures().then(arrived("figures")),
      Physics.create(this.city.colliders, this.crowd.people.length, this.traffic.vehicles.map(({ kind }) => kind)).then(arrived("physics")),
      Avatar.load((part) => {
        share.avatar = part;
        report();
      }),
      surfaces,
      city,
    ]);
    if (this.abort.signal.aborted) return physics.dispose();
    this.populate(physics);
    avatar.warm = async (meshes) => {
      for (const mesh of meshes) for (const material of [mesh.material].flat()) if ("map" in material && material.map instanceof THREE.Texture) this.renderer.initTexture(material.map);
      const group = new THREE.Group();
      group.children.push(...meshes); // borrowed, not moved: they stay hung on his skeleton
      await this.compile(group);
    };
    if (look !== "original") await avatar.wear(look).catch(() => avatar.wear("original"));
    this.avatar = avatar;
    avatar.motion.onStep = () => this.audio?.footstep(surfaceAt(this.player.x, this.player.z), this.movement.speed > TUNING.walkSpeed * 1.2);
    this.crowd.dress(figures, this.city.materials);
    this.herd.dress(figures);
    this.scene.add(avatar.group);
    // Compile shaders off the main thread first, or the first frame freezes the tab
    await this.compile(this.scene);
    if (this.abort.signal.aborted) return;
    this.renderer.setAnimationLoop((now) => this.frame(now));
    this.events.onReady();
    this.showBoards(); // large screenshots nobody can see from the start
    this.prepare(this.wanted);
  }

  /** Builds shaders off the main thread, for the target they will be drawn to. */
  private async compile(what: THREE.Object3D) {
    if (this.glow) this.renderer.setRenderTarget(this.glow.target);
    const ready = this.renderer.compileAsync(what, this.camera, this.scene);
    this.renderer.setRenderTarget(null);
    await ready;
  }

  /** Fetches these outfits in the background, so putting one on is instant. */
  prepare(looks: readonly LookId[]) {
    this.wanted = looks;
    this.preparing?.abort();
    this.preparing = new AbortController();
    void this.avatar?.prepare(looks, this.preparing.signal);
  }

  /** Hands everything that moves over to the physics. */
  private populate(physics: Physics) {
    this.physics = physics;
    this.loose.forEach(({ shape, home }) => physics.addLoose(shape, home));
    this.goats.forEach((goat) => physics.addGoat(goat.home));
    physics.placePlayer(this.player);
    const mine = this.traffic.vehicles[MINE];
    physics.loosen(MINE, mine, mine.heading, 0, 0);
    this.traffic.sync(physics);
    this.brawl = new Brawl(this.crowd, physics, this.solids, {
      onSwing: () => this.audio?.swing(),
      onSmack: (at, force) => {
        this.audio?.smack(at, this.player, force);
        if (distance(at, this.player) < 2) this.shake = Math.max(this.shake, force * 0.5);
      },
      onSay: (who, text) => this.events.onShout(who.id ? `${CAST[who.id].name}: ${text}` : text),
      onShove: (vx, vz) => {
        this.player.vx += vx;
        this.player.vz += vz;
      },
      onPlayerDown: () => {
        this.putDown();
        physics.removePlayer();
      },
      onPlayerUp: () => {
        Object.assign(this.player, { x: this.me.x, z: this.me.z, vx: 0, vy: 0, vz: 0, heading: this.me.heading });
        physics.placePlayer(this.player);
      },
      onFloored: (id) => {
        const { chapter } = this;
        if (this.phase === "task" && chapter?.task.kind === "spar" && chapter.task.foe === id) this.taskDone();
      },
    });
    this.settle();
    physics.onKnock = (at, force) => this.audio?.knock(at, this.player, force);
    physics.onCrash = (force) => {
      this.audio?.bump();
      this.shake = Math.min(1, force / 12);
    };
  }

  /* Controls used by the page */

  /** Call from a click or key press, so sound is allowed to start. */
  start() {
    this.audio ??= new StreetAudio(this.muted);
    this.playing = true;
    if (this.done.size === 0) this.say(PROLOGUE, null, () => undefined);
    else this.emote("Wave");
  }

  /** Freezes input while a panel covers part of the view, and re-centres on the rest. */
  hold(held: boolean, shift: { x: number; y: number } = { x: 0, y: 0 }) {
    this.held = held;
    this.keys.clear();
    this.setStick(0, 0);
    Object.assign(this.shiftGoal, shift);
      }

  setStick(x: number, y: number) {
    this.stick.x = x;
    this.stick.y = y;
  }

  setMuted(muted: boolean) {
    this.muted = muted;
    if (this.audio) this.audio.muted = muted;
  }

  /** The action button: moves a conversation on, or does what the prompt says. */
  act() {
    this.lastInput = performance.now();
    if (!this.playing || this.held || this.cinematic) return;
    if (this.talk) this.nextLine();
    else this.prompt?.run();
  }

  jumpOrHorn() {
    if (!this.free()) {
      if (this.talk) this.nextLine();
      return;
    }
    if (this.me.tumble) return;
    const { ride } = this;
    if (ride) {
      this.audio?.horn();
      this.goats.forEach((g) => distance(g.position, ride) < 18 && this.spook(g, ride));
      return;
    }
    this.jumpWanted = TUNING.jumpBufferS;
    if (this.avatar && this.avatar.clip !== "Relaxed") this.avatar.play("Relaxed", { fade: 0.08 });
  }

  /** Throws a punch or a kick. With something in hand, throws that instead. */
  strike(kind: Blow) {
    this.lastInput = performance.now();
    if (!this.free() || this.ride || this.me.tumble) return;
    if (this.cargo !== null) return this.putDown(kind === "kick" ? 9 : 6.5);
    if (this.avatar && this.active === "poza" && this.avatar.clip !== "Relaxed") this.avatar.play("Relaxed", { fade: 0.06 });
    this.brawl?.strike(this.me, kind);
  }

  /** Become somebody else. The one left behind stays where they are. */
  switchTo(id: CastId) {
    if (!this.free() || id === this.active || !this.physics || !this.brawl) return;
    const next = this.crowd.cast[id];
    if (this.me.tumble) return;
    if (next.tumble) return this.events.onShout(`${CAST[id].name} is still on the floor`);
    if (this.ride) this.alight();
    this.putDown();
    const before = this.me;
    Object.assign(before, { played: false, busy: false, airborne: 0, lift: 0, gait: 0, facing: before.heading });
    this.brawl.calm(before);
    this.brawl.setPost(before, before);
    this.active = id;
    Object.assign(next, { played: true, busy: false, hidden: false, facing: null });
    this.brawl.calm(next);
    Object.assign(this.player, { x: next.x, z: next.z, y: groundHeight(next.x, next.z), vx: 0, vy: 0, vz: 0, heading: next.heading });
    this.footY = this.player.y;
    this.physics.placePlayer(this.player);
    this.yaw = next.heading + Math.PI;
    this.lookAt.set(next.x, this.player.y + 1.85, next.z);
    this.reach = 2; // opens out from the new face
    this.events.onCast(id);
    this.events.onShout(CAST[id].name);
  }

  /** Brings the danfo to the nearest road, facing along it. */
  callBus() {
    if (!this.free() || this.ride) return;
    let best = { x: 0, z: 0, heading: 0, d: Infinity };
    for (const road of ROADS) {
      const along = road.axis === "x" ? this.player.x : this.player.z;
      for (const ahead of [7, -7, 14, -14]) {
        const p = clamp(along + ahead, road.from + 8, road.to - 8);
        const spot = road.axis === "x" ? { x: p, z: road.at + 2.4, heading: Math.PI / 2 } : { x: road.at + 2.4, z: p, heading: Math.PI };
        const d = distance(spot, this.player);
        if (d < best.d && d > 3 && this.physics?.danfoFits(spot, spot.heading)) best = { ...spot, d };
      }
    }
    if (best.d === Infinity) return;
    this.parkMine(best);
    this.audio?.horn();
  }

  /** Follow another chapter. Anything half done in the current one starts again. */
  track(id: ChapterId) {
    if (this.done.has(id) || !this.unlocked(id)) return;
    this.begin(chapterById(id));
  }

  async wear(look: LookId) {
    if (!this.avatar) return;
    await this.avatar.wear(look);
    this.emote("ThumbsUp");
  }

  /** A new run: every district dark again. */
  reset() {
    this.done.clear();
    this.skills.clear();
    if (this.ride) this.alight();
    this.putDown();
    if (this.active !== "poza") this.switchTo("poza");
    DISTRICTS.forEach((d) => (this.power[d] = 0));
    Object.assign(this.player, { ...SPAWN.player, y: 0, vx: 0, vy: 0, vz: 0, heading: -0.35 });
    this.physics?.placePlayer(this.player);
    this.yaw = -0.5;
    this.loose.forEach((_, i) => this.physics?.rehome(i));
    this.goats.forEach((goat, i) => this.physics?.placeGoat(i, goat.home));
    this.sky.setHour(this.hour(), true);
    this.pickNextChapter();
    this.showBoards();
    this.relight();
    this.parkMine({ ...SPAWN.bus, heading: -Math.PI / 2 });
    this.say(PROLOGUE, null, () => undefined);
  }

  dispose() {
    this.abort.abort();
    this.preparing?.abort();
    this.observer.disconnect();
    this.renderer.setAnimationLoop(null);
    this.physics?.dispose();
    this.physics = null;
    this.audio?.dispose();
    this.scene.traverse((o) => {
      if (!(o instanceof THREE.Mesh || o instanceof THREE.Sprite || o instanceof THREE.LineSegments || o instanceof THREE.Points)) return;
      o.geometry.dispose();
      const materials: THREE.Material[] = Array.isArray(o.material) ? o.material : [o.material];
      for (const material of materials) {
        for (const value of Object.values(material)) if (value instanceof THREE.Texture) value.dispose();
        material.dispose();
      }
    });
    this.glow?.dispose();
    this.renderer.dispose();
  }

  /* Input */

  private get me(): Person {
    return this.crowd.cast[this.active];
  }

  private free() {
    return this.playing && !this.held && !this.talk && !this.cinematic;
  }

  private listen() {
    const { signal } = this.abort;
    window.addEventListener("keydown", (e) => {
      if (!this.playing || this.held || e.metaKey || e.ctrlKey || e.altKey) return;
      const key = KEYS[e.code];
      const onControl = e.target instanceof Element && e.target.closest("button, a, input");
      if (key) {
        this.keys.add(key);
        if (key !== "run") e.preventDefault();
      } else if (e.code === "KeyE" || (e.code === "Enter" && !onControl)) {
        e.preventDefault();
        if (!e.repeat) this.act();
      } else if (e.code === "KeyF" && !e.repeat) {
        this.callBus();
      } else if ((e.code === "KeyJ" || e.code === "KeyK") && !e.repeat) {
        this.strike(e.code === "KeyJ" ? "punch" : "kick");
      } else if (DIGITS.includes(e.code) && !e.repeat) {
        this.switchTo(CAST_IDS[DIGITS.indexOf(e.code)]);
      } else if (e.code === "Space" && !onControl) {
        e.preventDefault();
        if (!e.repeat) this.jumpOrHorn();
      }
    }, { signal });
    window.addEventListener("keyup", (e) => {
      const key = KEYS[e.code];
      if (key) this.keys.delete(key);
    }, { signal });
    window.addEventListener("blur", () => this.keys.clear(), { signal });
    // Phones may take the graphics context away in the background. Geometry is freed after upload, so start afresh
    this.canvas.addEventListener("webglcontextlost", () => {
      this.renderer.setAnimationLoop(null);
      this.events.onLoadError(new Error("The graphics context was lost"));
    }, { signal });
    document.addEventListener("visibilitychange", () => this.audio?.rest(document.hidden), { signal });

    this.canvas.addEventListener("pointerdown", (e) => {
      if (this.drag) return;
      this.drag = { id: e.pointerId, x: e.clientX, y: e.clientY, moved: 0, at: e.timeStamp };
      this.canvas.setPointerCapture(e.pointerId);
    }, { signal });
    this.canvas.addEventListener("pointermove", (e) => {
      if (this.drag?.id !== e.pointerId || this.held) return;
      this.yaw -= (e.clientX - this.drag.x) * (e.pointerType === "touch" ? 0.0085 : 0.0055);
      this.pitch = clamp(this.pitch + (e.clientY - this.drag.y) * 0.004, 0.04, 1.1);
      this.drag.moved += Math.abs(e.clientX - this.drag.x) + Math.abs(e.clientY - this.drag.y);
      Object.assign(this.drag, { x: e.clientX, y: e.clientY });
      if (this.drag.moved < TAP_PX) return;
      this.mapIn = 0; // the map turns with the view
      this.sinceDrag = 0;
      this.lastInput = performance.now();
    }, { signal });
    const release = (e: PointerEvent) => {
      if (this.drag?.id !== e.pointerId) return;
      const tap = e.type === "pointerup" && e.pointerType === "mouse" && this.drag.moved < TAP_PX && e.timeStamp - this.drag.at < TAP_MS;
      this.drag = null;
      if (tap) this.strike("punch");
    };
    this.canvas.addEventListener("pointerup", release, { signal });
    this.canvas.addEventListener("pointercancel", release, { signal });
  }

  /** Steering input, x right and y forward, no longer than 1. */
  private input() {
    if (this.keys.size > 0 || this.stick.x !== 0 || this.stick.y !== 0) this.lastInput = performance.now();
    if (!this.free()) return { x: 0, y: 0, run: false };
    const has = (k: Key) => (this.keys.has(k) ? 1 : 0);
    let x = has("right") - has("left") + this.stick.x;
    let y = has("up") - has("down") + this.stick.y;
    const length = Math.hypot(x, y);
    if (length > 1) {
      x /= length;
      y /= length;
    }
    return { x, y, run: this.keys.has("run") || Math.hypot(this.stick.x, this.stick.y) > 0.92 };
  }

  /* Story */

  private unlocked(id: ChapterId) {
    return isOpen(id, [...this.done]);
  }

  private hour() {
    return this.done.has("launch") ? FINALE_HOUR : HOURS[Math.min(this.done.size, HOURS.length - 1)];
  }

  private pickNextChapter() {
    const next = CHAPTERS.find((c) => !this.done.has(c.id) && this.unlocked(c.id));
    if (next) this.begin(next);
    else this.chapter = null;
    this.settle();
    this.crowd.party(TEAM_SIZE, this.unlocked("launch"), this.done.has("launch") && !this.calm);
  }

  /** Sends each friend to wherever they are needed next. Whoever is being played stays put. */
  private settle() {
    for (const id of CAST_IDS) {
      const person = this.crowd.cast[id];
      const post = this.postFor(id);
      if (person.played || !post) continue;
      if (!person.hidden && distance(person, post) < 1) continue;
      if (person.tumble) continue;
      Object.assign(person, { x: post.x, z: post.z, heading: post.heading, facing: post.heading, hidden: false, busy: false });
      this.brawl?.calm(person);
      this.brawl?.setPost(person, post);
    }
  }

  private postFor(id: CastId): (Point & { heading: number }) | null {
    const theirs = CHAPTERS.filter((c) => c.giver.id === id);
    const next = theirs.find((c) => !this.done.has(c.id) && (c.id !== "launch" || this.unlocked("launch")));
    if (next) return next.giver;
    if (this.unlocked("launch")) return PARTY_POST[id] ?? theirs.at(-1)?.giver ?? null;
    return theirs.at(-1)?.giver ?? null;
  }

  private begin(chapter: Chapter) {
    this.chapter = chapter;
    this.phase = "talk";
    if (this.cargo === "parcel") this.cargo = null;
    this.aboard.clear();
    this.delivered.clear();
    this.parcel.visible = false;
    for (let i = 0; i < TEAM_SIZE; i++) this.crowd.extra(i).hidden = chapter.id === "peervault" ? false : this.done.has("peervault");
    for (const token of this.city.tokens.values()) token.visible = false; // until the job is taken
  }

  private say(lines: Line[], person: Point | null, then: () => void) {
    this.keys.clear();
    this.talk = { lines, at: 0, with: person, then };
    this.events.onLine(lines[0]);
  }

  private nextLine() {
    if (!this.talk) return;
    const { talk } = this;
    talk.at += 1;
    if (talk.at < talk.lines.length) {
      this.events.onLine(talk.lines[talk.at]);
      return;
    }
    this.talk = null;
    this.events.onLine(null);
    talk.then();
  }

  private talkTo(chapter: Chapter) {
    if (this.chapter?.id !== chapter.id) this.begin(chapter);
    this.emote("Wave");
    this.say(chapter.intro, this.greet(chapter.giver.id), () => this.startTask(chapter));
  }

  private greet(id: CastId) {
    const person = this.crowd.cast[id];
    person.wave = 1.6;
    person.facing = Math.atan2(this.player.x - person.x, this.player.z - person.z);
    return person;
  }

  /** Nothing to do with the story: a line or two, in turn. */
  private chat(id: CastId) {
    const lines = BANTER[id];
    this.say([{ who: CAST[id].name, text: lines[this.bantered++ % lines.length] }], this.greet(id), () => undefined);
  }

  private startTask(chapter: Chapter) {
    this.phase = "task";
    const { task } = chapter;
    if (task.kind === "deliver") {
      this.putDown();
      this.parcel.visible = true;
      this.pickUp("parcel");
    } else if (task.kind === "skills") {
      for (const [name, token] of this.city.tokens) token.visible = !this.skills.has(name);
      if (this.skills.size === SKILL_TOKENS.length) this.taskDone();
    } else if (task.kind === "spar") {
      this.brawl?.provoke(this.crowd.cast[task.foe], 60);
      this.events.onShout("Fight!", true);
    } else if (task.kind === "arrive") {
      this.powerOn(chapter.id);
    }
  }

  private taskDone() {
    const { chapter } = this;
    if (!chapter) return;
    this.phase = "switch";
    this.audio?.stop();
    if (this.ride) this.events.onShout("Now deploy it");
    else this.say(chapter.outro, null, () => undefined);
  }

  private powerOn(id: ChapterId) {
    const { chapter } = this;
    if (!chapter) return;
    if (this.ride) this.alight();
    const at = chapter.switch;
    const centre = at ? BLOCKS.reduce((a, b) => (distance(b, at) < distance(a, at) ? b : a)) : STAGE;
    this.cinematic = { id, age: 0, centre: new THREE.Vector3(centre.x, 6, centre.z) };
    this.emote(id === "launch" ? "Dance" : "Flex");
    this.events.onCinematic(true);
    this.audio?.clunk();
  }

  private stepCinematic(dt: number) {
    const show = this.cinematic;
    if (!show) return;
    const before = show.age;
    show.age += dt;
    const t = show.age;
    // The supply stutters twice before it holds
    const level = t < 0.7 ? 0 : t < 0.85 ? 0.7 : t < 1.05 ? 0.05 : t < 1.25 ? 0.8 : t < 1.45 ? 0.2 : 1;
    const { lights } = chapterById(show.id);
    if (this.calm ? before < 0.7 && t >= 0.7 : level !== this.power[lights[0]]) {
      for (const district of lights) this.power[district] = this.calm ? 1 : level;
      this.relight();
    }
    if (before < 1.45 && t >= 1.45) {
      this.events.onShout(show.id === "launch" ? "Launch night!" : show.id === "stack" ? "The stack is live!" : `${chapterById(show.id).product} is live!`, true);
      this.audio?.cheer();
      this.showBoards(chapterById(show.id).projectId);
      this.crowd.cheer(show.centre, 90);
      if (show.id === "launch") this.crowd.party(TEAM_SIZE, true, !this.calm);
    }
    if (t < POWER_ON_S) return;
    this.cinematic = null;
    this.done.add(show.id);
    this.sky.setHour(this.hour());
    this.events.onCinematic(false);
    this.events.onChapter(show.id);
    this.pickNextChapter();
  }

  /** Where the current objective wants the player. */
  private targets(): Point[] {
    const { chapter } = this;
    if (!chapter) return [];
    // Only Poza can move the story on, but anybody can do the running about
    if (this.phase === "talk") return [this.active === "poza" ? this.crowd.cast[chapter.giver.id] : this.crowd.cast.poza];
    if (this.phase === "switch") return chapter.switch ? [chapter.switch] : [];
    const { task } = chapter;
    switch (task.kind) {
      case "deliver":
        if (this.cargo !== "parcel") return [this.parcelAt];
        // A ticket only says whose it is: finding the desk is the job
        return task.desks.filter((_, i) => task.sorted || !this.delivered.has(i)).map((i) => DESKS[i]);
      case "skills": return SKILL_TOKENS.filter((s) => !this.skills.has(s.name));
      case "ride": {
        const waiting = task.people.filter((_, i) => !this.aboard.has(i));
        return waiting.length ? waiting : [task.target];
      }
      case "spar": return [this.crowd.cast[task.foe]];
      case "arrive": return [];
    }
  }

  private objective(): string {
    const { chapter } = this;
    if (!chapter) return "Lagos is yours. Take any car, start any trouble.";
    if (this.phase === "talk") return this.active === "poza" ? `Talk to ${CAST[chapter.giver.id].name}` : "Switch back to Poza to carry on";
    if (this.phase === "switch") return `Deploy ${chapter.product} at the green pillar`;
    const { task } = chapter;
    switch (task.kind) {
      case "deliver": {
        if (this.cargo !== "parcel") return `Pick up ${task.item} again`;
        const count = `${this.delivered.size} of ${task.desks.length}`;
        return task.sorted ? `Ticket for ${DESKS[this.nextDesk(task)].sign}: find their desk (${count})` : `Deliver ${task.item} to the publishers: ${count}`;
      }
      case "skills": return `Collect the stack: ${this.skills.size} of ${SKILL_TOKENS.length}`;
      case "ride": {
        if (this.aboard.size === task.people.length) return `Bring the team to ${task.targetName}`;
        return this.ride ? `Pick up the team: ${this.aboard.size} of ${task.people.length}` : "Take any vehicle and collect the team";
      }
      case "spar": return `Put ${CAST[task.foe].name} on the floor`;
      case "arrive": return "Enjoy the party";
    }
  }

  private stepStory() {
    const { chapter, ride } = this;
    if (!chapter || this.phase !== "task" || !this.free()) return;
    const { task } = chapter;
    const me = ride ?? this.player;
    if (task.kind === "skills") {
      const reach = TUNING.skillRadius + (ride ? 1.4 : 0);
      for (const skill of SKILL_TOKENS) {
        if (this.skills.has(skill.name) || distance(skill, me) > reach) continue;
        this.skills.add(skill.name);
        const token = this.city.tokens.get(skill.name);
        if (token) token.visible = false;
        this.audio?.skill();
        this.events.onSkill(skill.name);
        this.events.onShout(skill.name);
      }
      if (this.skills.size === SKILL_TOKENS.length) this.taskDone();
    } else if (task.kind === "spar") {
      // He does not let it go until one of you is down
      const foe = this.crowd.cast[task.foe];
      if (!ride && !this.me.tumble && !this.brawl?.isAngry(foe) && !foe.tumble && distance(foe, me) < 5) this.brawl?.provoke(foe, 60);
    } else if (task.kind === "deliver" && !task.sorted && ride && this.cargo === "parcel") {
      if (Math.abs(ride.speed) > 4) return;
      const i = task.desks.findIndex((d, n) => !this.delivered.has(n) && distance(DESKS[d], ride) < TUNING.useRadiusBus);
      if (i >= 0) this.deliver(task, i);
    } else if (task.kind === "ride" && ride) {
      if (Math.abs(ride.speed) > 4) return;
      task.people.forEach((person, i) => {
        if (this.aboard.has(i) || distance(person, ride) > TUNING.useRadiusBus) return;
        this.aboard.add(i);
        this.crowd.extra(i).hidden = true;
        this.audio?.skill();
        this.events.onShout(`${this.aboard.size} of ${task.people.length} on board`);
      });
      if (this.aboard.size === task.people.length && distance(task.target, ride) < TUNING.useRadiusBus + 1) {
        const around = [[-1.4, -6.2], [1.4, -6.1]];
        task.people.forEach((_, i) => {
          Object.assign(this.crowd.extra(i), { x: task.target.x + around[i][0], z: task.target.z + around[i][1], hidden: false, wave: 3 });
        });
        this.alight();
        this.taskDone();
      }
    }
  }

  /** Whose ticket is in hand. */
  private nextDesk(task: Delivery) {
    return task.desks[(task.sorted ?? [])[this.delivered.size] ?? 0];
  }

  private deliver(task: Delivery, i: number) {
    const desk = DESKS[task.desks[i]];
    if (task.sorted && task.desks[i] !== this.nextDesk(task)) {
      this.audio?.clunk();
      this.events.onShout(`Access denied: ${desk.sign} cannot see that ticket`);
      return;
    }
    this.delivered.add(i);
    this.audio?.skill();
    this.events.onShout(desk.done);
    if (this.delivered.size < task.desks.length) return;
    this.cargo = null;
    this.parcel.visible = false;
    this.taskDone();
  }

  private checkPrompt() {
    const next = this.free() ? this.findPrompt() : null;
    if (next?.label === this.prompt?.label) {
      this.prompt = next;
      return;
    }
    this.prompt = next;
    this.events.onPrompt(next?.label ?? null);
  }

  private findPrompt(): { label: string; run: () => void } | null {
    const { chapter, player, ride, cargo } = this;
    if (this.me.tumble) return null;
    if (ride) return Math.abs(ride.speed) < 6 ? { label: "Get out", run: () => this.alight() } : null;
    const near = (p: Point, reach: number) => distance(p, player) < reach;
    if (chapter?.task.kind === "deliver" && this.phase === "task") {
      const { task } = chapter;
      if (cargo === null && near(this.parcelAt, TUNING.useRadius)) return { label: `Pick up ${task.item}`, run: () => this.pickUp("parcel") };
      const i = task.desks.findIndex((d, n) => (task.sorted || !this.delivered.has(n)) && near(DESKS[d], TUNING.useRadius));
      if (cargo === "parcel" && i >= 0) return { label: `${task.sorted ? "Hand it to" : "Publish on"} ${DESKS[task.desks[i]].sign}`, run: () => this.deliver(task, i) };
    }
    if (chapter?.switch && this.phase === "switch" && near(chapter.switch, TUNING.useRadius)) {
      return { label: `Deploy ${chapter.product}`, run: () => this.powerOn(chapter.id) };
    }
    for (const id of CAST_IDS) {
      const person = this.crowd.cast[id];
      if (id === this.active || person.hidden || person.tumble || this.brawl?.isAngry(person) || !near(person, TUNING.talkRadius)) continue;
      const theirs = CHAPTERS.find((c) => c.giver.id === id && !this.done.has(c.id) && this.unlocked(c.id));
      const story = this.active === "poza" && theirs && !(this.phase !== "talk" && theirs.id === chapter?.id);
      return { label: `Talk to ${CAST[id].name}`, run: () => (story ? this.talkTo(theirs) : this.chat(id)) };
    }
    const i = this.traffic.nearest(player, TUNING.boardRadius);
    if (i >= 0) {
      const { kind } = this.traffic.vehicles[i];
      return { label: i === MINE ? "Drive your danfo" : `Take ${RIDE_NAMES[kind]}`, run: () => this.board(i) };
    }
    if (cargo !== null) return { label: "Put it down", run: () => this.putDown() };
    const thing = this.loose.findIndex((item) => near({ x: item.mesh.position.x, z: item.mesh.position.z }, 1.7) && item.shape !== "ball");
    return thing < 0 ? null : { label: `Pick up the ${this.loose[thing].shape}`, run: () => this.pickUp(thing) };
  }

  /** The cinema shows whatever went live last. */
  private showBoards(latest = CHAPTERS.filter((c) => this.done.has(c.id)).at(-1)?.projectId) {
    BOARDS.forEach((board, i) => this.city.boards[i].show(board.projectId));
    this.city.cinema.show(latest ?? BOARDS[0].projectId);
  }

  private relight() {
    this.litNight = this.sky.night;
    for (const board of this.city.boards) board.power = this.power.cinema;
    this.city.light(this.power, this.sky.night);
  }

  private stepHud(dt: number) {
    this.mapIn -= dt;
    if (this.mapIn > 0) return;
    this.mapIn = this.quality.phone ? 0.1 : 0.05;
    const me = this.ride ?? this.player;
    const targets = this.targets();
    const nearest = targets.reduce((d, p) => Math.min(d, distance(p, me)), Infinity);
    const hud: Hud = {
      chapter: this.chapter?.id ?? null,
      objective: this.objective(),
      metres: Number.isFinite(nearest) ? Math.round(nearest) : null,
    };
    const key = JSON.stringify(hud);
    if (key !== this.hud) {
      this.hud = key;
      this.events.onHud(hud);
    }
    const blips: Blip[] = CAST_IDS.filter((id) => id !== this.active && !this.crowd.cast[id].hidden).map((id) => ({ x: this.crowd.cast[id].x, z: this.crowd.cast[id].z, kind: "friend" }));
    const mine = this.traffic.vehicles[MINE];
    if (this.ride !== mine) blips.push({ x: mine.x, z: mine.z, kind: "bus" });
    targets.forEach((p) => blips.push({ x: p.x, z: p.z, kind: "target" }));
    this.minimap.draw(this.map, me, blips, this.power, this.yaw);

    // Beacons over the targets
    this.beacons.forEach((beacon, i) => {
      const p = targets[i];
      beacon.visible = !!p && this.playing && !this.cinematic && !this.held && !this.talk;
      if (!p) return;
      beacon.position.set(p.x, groundHeight(p.x, p.z), p.z);
      beacon.children[0].visible = distance(p, me) > BEACON_HIDE_M;
    });
  }

  /* Actions */

  private emote(clip: Clip) {
    if (!this.ride && this.active === "poza" && !this.me.tumble) this.avatar?.play(clip, { repeat: 1 });
  }

  /** Into any vehicle that is standing still, whoever it belongs to. */
  private board(i: number) {
    const { physics } = this;
    if (!physics) return;
    const car = this.traffic.vehicles[i];
    if (car.mode === "lane") this.events.onShout(COMPLAINTS[i % COMPLAINTS.length]);
    if (this.traffic.isManned(car)) this.unseat(car, false);
    this.traffic.take(i);
    physics.removePlayer();
    physics.mount(i, car.kind, car, car.heading, 0);
    this.ride = car;
    this.pitch = 0.24;
    this.me.hidden = true;
    this.audio?.door();
    this.events.onDriving(true);
  }

  /** Everybody out: onto the road beside it, or thrown there. */
  private unseat(car: Vehicle, thrown: boolean) {
    this.traffic.riders.forEach(({ car: theirs, seat }, i) => {
      if (theirs !== car) return;
      const person = this.crowd.riders[i];
      const out = seat === SEATS[car.kind][0] ? 1 : -1;
      const reach = thrown ? 0 : car.halfWidth + 0.6;
      const sin = Math.sin(car.heading), cos = Math.cos(car.heading);
      const at = { x: car.x + cos * out * reach + sin * seat.z, z: car.z - sin * out * reach + cos * seat.z };
      if (!thrown) this.solids.pushOut(at, 0.4);
      Object.assign(person, { ...at, seat: null, act: 0, hidden: false, heading: car.heading, facing: Math.atan2(car.x - at.x, car.z - at.z), astray: true, wave: thrown ? 0 : 2 });
      if (thrown) this.brawl?.topple(person, { x: car.vx * 0.8 + cos * out * 1.5, y: 2.4, z: car.vz * 0.8 - sin * out * 1.5 }, this.me);
    });
  }

  /** Puts everybody who rides something into their seat, the player included. */
  private fillSeats() {
    const { traffic, crowd, ride, me } = this;
    traffic.riders.forEach(({ car, seat }, i) => {
      const person = crowd.riders[i];
      if (!traffic.isManned(car)) return;
      person.hidden = true;
      this.sit(person, car, seat);
    });
    if (ride) this.sit(me, ride, SEATS[ride.kind][0]);
  }

  private sit(person: Person, { x, z, drawn }: Vehicle, { x: across, y, z: along, size, pose }: Seat) {
    person.seat ??= { at: new THREE.Vector3(), turn: new THREE.Quaternion(), size };
    person.seat.size = size;
    person.seat.turn.copy(drawn.turn);
    person.seat.at.set(across, y + HIP_TO_MIDDLE * size, along).applyQuaternion(drawn.turn).add(drawn.at);
    person.pose.set(pose);
    Object.assign(person, { x, z, act: 1, plant: 0, drop: 0, wave: 0, gait: 0 });
  }

  private alight() {
    const { ride, physics, player } = this;
    if (!ride || !physics) return;
    const { x, z, heading, vx, vz } = ride;
    this.ride = null;
    physics.dismount();
    Object.assign(ride, { mode: "free", parked: true });
    physics.loosen(this.traffic.vehicles.indexOf(ride), ride, heading, vx, vz);
    this.audio?.door();
    // Step out on whichever side is free
    const exits = [Math.PI / 2, -Math.PI / 2, Math.PI, 0].map((a, i) => {
      const reach = (i < 2 ? ride.halfWidth : ride.halfLength) + 0.95;
      return { x: x + Math.sin(heading + a) * reach, z: z + Math.cos(heading + a) * reach };
    });
    const exit = exits.find((p) => physics.isFree(p)) ?? exits[0];
    Object.assign(player, { ...exit, y: groundHeight(exit.x, exit.z), vx: 0, vy: 0, vz: 0, heading });
    this.footY = player.y;
    physics.placePlayer(player);
    Object.assign(this.me, { x: exit.x, z: exit.z, heading, hidden: false, seat: null, act: 0, plant: 1 });
    this.avatar?.play("Relaxed");
    this.events.onDriving(false);
  }

  private parkMine(at: Point & { heading: number }) {
    const mine = this.traffic.vehicles[MINE];
    Object.assign(mine, { x: at.x, z: at.z, heading: at.heading, speed: 0, vx: 0, vz: 0 });
    this.physics?.loosen(MINE, at, at.heading, 0, 0);
  }

  private pickUp(what: "parcel" | number) {
    if (typeof what === "number") this.physics?.lift(what);
    this.cargo = what;
    this.audio?.skill();
  }

  /** Lets go of whatever is being carried, thrown forward at `speed`. */
  private putDown(speed = 0) {
    const { cargo, player } = this;
    if (cargo === null) return;
    this.cargo = null;
    const ahead = { x: player.x + Math.sin(player.heading) * 0.95, z: player.z + Math.cos(player.heading) * 0.95 };
    if (cargo === "parcel") {
      this.solids.pushOut(ahead, 0.4);
      Object.assign(this.parcelAt, ahead);
      this.parcel.position.set(ahead.x, groundHeight(ahead.x, ahead.z), ahead.z);
      return;
    }
    this.physics?.release(cargo, { ...ahead, y: this.footY + 1.1 }, { x: Math.sin(player.heading) * speed, y: speed * 0.35, z: Math.cos(player.heading) * speed });
  }

  /** What is carried goes where the hands go, or rides on the roof. */
  private showCargo() {
    const { cargo, player, ride } = this;
    if (cargo === null) return;
    const mesh = cargo === "parcel" ? this.parcel : this.loose[cargo].mesh;
    const lift = cargo === "parcel" ? 0 : this.loose[cargo].shape === "drum" ? 0.53 : 0.41;
    if (ride) {
      const up = ride === this.traffic.vehicles[MINE] ? 2.66 : ROOF[ride.kind];
      const spot = new THREE.Vector3(0, up + lift, LOAD_Z[ride.kind]).applyQuaternion(ride.pose.turn);
      mesh.position.set(ride.x + spot.x, ride.pose.y + spot.y, ride.z + spot.z);
      mesh.quaternion.copy(ride.pose.turn);
    } else {
      const [reach, height] = cargo === "parcel" ? [0.68, 0.98] : [0.86, 1.05];
      mesh.position.set(player.x + Math.sin(player.heading) * reach, this.footY + height, player.z + Math.cos(player.heading) * reach);
      mesh.rotation.set(0, player.heading, 0);
    }
  }

  private spook(goat: Goat, from: Point) {
    if (goat.speed < 2) this.audio?.bleat(goat.position, this.player);
    goat.heading = Math.atan2(goat.position.x - from.x, goat.position.z - from.z);
    goat.speed = 6.5;
    goat.timer = 1.5;
  }

  /* Simulation */

  private stepPlayer(dt: number) {
    const { x, y, run } = this.input();
    const { player, avatar, physics } = this;
    if (!physics) return;
    const push = Math.min(1, Math.hypot(x, y));
    const { movement } = this;
    const from = { x: player.x, z: player.z, heading: player.heading };
    const goal = { x: 0, z: 0 };
    const acting = this.brawl?.isStriking(this.me);
    if (push > 0.08) {
      const dirX = Math.cos(this.yaw) * x - Math.sin(this.yaw) * y;
      const dirZ = -Math.sin(this.yaw) * x - Math.cos(this.yaw) * y;
      const pace = ((run ? TUNING.runSpeed : TUNING.walkSpeed) * push * (acting ? 0.35 : 1)) / Math.hypot(dirX, dirZ);
      goal.x = dirX * pace;
      goal.z = dirZ * pace;
      player.heading += turn(player.heading, Math.atan2(dirX, dirZ)) * ease(movement.airborne ? 4 : 11, dt);
      if (avatar && avatar.clip !== "Relaxed") avatar.play("Relaxed");
      // The view drifts round behind him once the player stops dragging it
      if (this.sinceDrag > 1.2 && y > 0.2) this.yaw += x * (this.quality.phone ? -1.7 : -0.9) * dt;
    }
    const listener = this.talk?.with;
    if (listener) player.heading += turn(player.heading, Math.atan2(listener.x - player.x, listener.z - player.z)) * ease(7, dt);
    const grip = ease(movement.airborne ? TUNING.airGrip : TUNING.grip, dt);
    player.vx += (goal.x - player.vx) * grip;
    player.vz += (goal.z - player.vz) * grip;
    this.jumpWanted = Math.max(0, this.jumpWanted - dt);
    if (this.crouch > 0) {
      this.crouch -= dt;
      if (this.crouch <= 0) {
        player.vy = TUNING.jumpSpeed;
        this.audio?.jump();
      }
    } else if (this.jumpWanted > 0 && !movement.airborne) {
      this.jumpWanted = 0;
      this.crouch = TUNING.crouchS;
    }

    player.vy -= (player.vy > 0 ? TUNING.gravity : TUNING.fallGravity) * dt;
    const end = physics.movePlayer({ x: player.vx * dt, y: player.vy * dt, z: player.vz * dt });
    const landed = end.grounded && player.vy <= 0;
    // Stepping off a kerb is not a fall
    this.offGround = landed ? 0 : this.offGround + dt;
    if (landed) {
      if (movement.airborne) {
        this.audio?.land();
        avatar?.motion.land(-player.vy / TUNING.jumpSpeed);
      }
      player.vy = 0;
      movement.airborne = false;
    } else if (player.vy > 0 || this.offGround > 0.12) movement.airborne = true;
    // Walls and heads on ceilings take the speed out of him
    if (dt > 0) {
      const vx = (end.x - from.x) / dt, vz = (end.z - from.z) / dt;
      if (Math.abs(vx) < Math.abs(player.vx)) player.vx = vx;
      if (Math.abs(vz) < Math.abs(player.vz)) player.vz = vz;
      if (player.vy > 0 && end.climbed < player.vy * dt * 0.3) player.vy = 0;
    }
    Object.assign(player, { x: end.x, y: end.y, z: end.z });
    this.footY = movement.airborne ? player.y : this.footY + (player.y - this.footY) * ease(20, dt);

    // Animate the ground really covered, so he does not run on the spot against a wall
    const covered = dt > 0 ? distance(player, from) / dt : 0;
    movement.speed += (Math.min(covered, TUNING.runSpeed) - movement.speed) * ease(14, dt);
    movement.turning = dt > 0 ? turn(from.heading, player.heading) / dt : 0;
    movement.lift = clamp(player.vy / TUNING.jumpSpeed, -1, 1);
    movement.crouching = this.crouch > 0;
    movement.carrying = this.cargo === null ? null : "front";
    const { me } = this;
    Object.assign(me, { x: player.x, z: player.z, heading: player.heading, lift: this.footY - groundHeight(player.x, player.z) });
    // The others are posed by the crowd, from the same movement
    me.phase += covered * dt * 2.4;
    me.gait += (Math.min(1.5, covered / 3.4) - me.gait) * ease(12, dt);
    me.airborne += ((movement.airborne ? 1 : 0) - me.airborne) * ease(16, dt);
  }

  private stepRide(dt: number) {
    if (!this.ride) return;
    const { x, y } = this.input();
    this.physics?.drive(dt, Math.abs(y) > 0.1 ? clamp(y, -1, 1) : 0, clamp(x, -1, 1), TUNING.reverseSpeed);
  }

  /** Draws the player's danfo and Poza where the physics left them. */
  private showBodies(dt: number) {
    const { danfo, ride, avatar, player } = this;
    const mine = this.traffic.vehicles[MINE];
    danfo.group.position.set(mine.x, mine.pose.y, mine.z);
    danfo.group.quaternion.copy(mine.pose.turn);
    danfo.spin(mine.mode === "driven" ? mine.speed * dt : 0);
    const wheels = mine.mode === "driven" ? this.physics?.driven() : null;
    if (wheels) {
      danfo.steer(wheels.steer);
      danfo.suspend(wheels.hubs);
    }
    danfo.body.position.y = this.calm || ride !== mine ? 0 : Math.sin(this.clock * 31) * 0.006;
    if (ride) Object.assign(player, { x: ride.x, z: ride.z });
    this.showCargo();
    if (!avatar) return;
    const { poza } = this.crowd.cast;
    avatar.group.visible = !poza.hidden || poza.seat !== null;
    const size = poza.seat?.size ?? 1;
    avatar.group.scale.setScalar(size);
    const loose = poza.seat ?? poza.tumble;
    if (loose) {
      const { at, turn: q } = loose;
      avatar.group.quaternion.copy(q);
      avatar.group.position.set(0, -MIDDLE_M * size, 0).applyQuaternion(q).add(at);
    } else {
      avatar.group.position.set(poza.x, groundHeight(poza.x, poza.z) + poza.lift, poza.z);
      avatar.group.rotation.set(0, poza.heading, 0);
    }
    const pose = poza.played ? this.movement : this.resting;
    if (!poza.played) pose.speed = poza.gait * 3;
    if (poza.seat) Object.assign(pose, { speed: 0, turning: 0, airborne: false, lift: 0, crouching: false, carrying: null });
    Object.assign(pose, { pose: poza.pose, act: poza.act, plant: poza.plant });
  }

  private stepLoose(dt: number) {
    const { physics, player, movement } = this;
    if (!physics) return;
    this.sinceKick += dt;
    this.loose.forEach((item, i) => {
      if (this.cargo === i) return;
      if (!physics.isAwake(i) && item.shape !== "ball") return;
      const { at, turn: q } = physics.loosePose(i);
      item.mesh.position.set(at.x, at.y, at.z);
      item.mesh.quaternion.set(q.x, q.y, q.z, q.w);
      if (item.shape !== "ball") return;
      this.checkGoal(item, i);
      // Run into the ball and he strikes it the way he is facing
      const dx = at.x - player.x, dz = at.z - player.z;
      const ahead = dx * Math.sin(player.heading) + dz * Math.cos(player.heading);
      const booting = this.brawl?.isBooting(this.me);
      if (this.ride || this.sinceKick < 0.35 || (movement.speed < 2 && !booting) || ahead < 0 || Math.hypot(dx, dz) > 1.15 || at.y - player.y > 1.3) return;
      this.sinceKick = 0;
      const power = Math.max(movement.speed * 1.55, booting ? 15 : 0);
      const aim = player.heading + turn(player.heading, Math.atan2(dx, dz)) * 0.35;
      physics.kick(i, { x: Math.sin(aim) * power, y: power * 0.26, z: Math.cos(aim) * power });
      this.audio?.kick();
    });
    if (this.goalPause > 0) this.goalPause -= dt;
  }

  private checkGoal(ball: Loose, index: number) {
    const p = ball.mesh.position;
    const past = Math.abs(p.x - PARK_PITCH.x) - PARK_PITCH.hw;
    if (this.goalPause > 0 || past < 0.35 || past > 1.7 || Math.abs(p.z - PARK_PITCH.z) > 2.3 || p.y > 2.5) return;
    this.goalPause = 2;
    this.audio?.cheer();
    this.events.onGoal();
    this.emote("Clap");
    window.setTimeout(() => !this.abort.signal.aborted && this.physics?.rehome(index), 1300);
  }

  private stepGoats(dt: number) {
    const threat = this.ride ?? this.player;
    this.goats.forEach((goat, i) => {
      const p = goat.position;
      if (!this.physics || (distance(p, threat) > 110 && this.clock > WARM_UP_S)) return;
      goat.timer -= dt;
      if (distance(p, threat) < (this.ride ? 8 : 3)) {
        if (goat.timer < 0.35) this.spook(goat, threat);
      } else if (goat.timer <= 0) {
        const strayed = distance(p, goat.home) > 8;
        goat.speed = (goat.speed > 0 && !strayed) || this.calm ? 0 : 1;
        goat.timer = 1.5 + Math.random() * 3;
        if (Math.random() < 0.12) this.audio?.bleat(p, this.player);
        goat.heading = strayed ? Math.atan2(goat.home.x - p.x, goat.home.z - p.z) : goat.heading + (Math.random() - 0.5) * 2.4;
      }
      const end = this.physics.moveGoat(i, dt, Math.sin(goat.heading) * goat.speed, Math.cos(goat.heading) * goat.speed);
      const pace = Math.hypot(end.vx, end.vz);
      // Follow the wall when there is one, and turn away when stuck
      if (goat.speed > 0.5) goat.heading += pace > goat.speed * 0.35 ? turn(goat.heading, Math.atan2(end.vx, end.vz)) * ease(5, dt) : 2.5 * dt;
      goat.phase += pace * dt * 4;
      p.set(end.x, end.y + (pace > 3 ? Math.abs(Math.sin(goat.phase * 0.5)) * 0.22 : 0), end.z);
      goat.facing += turn(goat.facing, goat.heading) * ease(8, dt);
    });
  }

  /* Scenery that moves */

  private createParcel() {
    // A bundle of paper tied with string
    const parcel = new THREE.Group();
    const put = (w: number, h: number, d: number, y: number, color: string) => {
      const part = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshLambertMaterial({ color }));
      part.position.y = y;
      part.castShadow = true;
      parcel.add(part);
    };
    for (let i = 0; i < 4; i++) put(0.62 - (i % 2) * 0.03, 0.08, 0.44 - (i % 2) * 0.02, 0.05 + i * 0.085, i % 2 ? "#e2d8c2" : "#f7f1e3");
    put(0.06, 0.36, 0.46, 0.18, PALETTE.brick);
    put(0.64, 0.36, 0.06, 0.18, PALETTE.brick);
    parcel.visible = false;
    this.scene.add(parcel);
    return parcel;
  }

  /** A shaft of light and a turning marker over an objective. */
  private createBeacon() {
    const beacon = new THREE.Group();
    const shaft = new THREE.Mesh(
      new THREE.CylinderGeometry(0.9, 0.9, 26, 20, 1, true).translate(0, 13, 0),
      new THREE.ShaderMaterial({
        transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
        uniforms: { color: { value: new THREE.Color(PALETTE.danfo) } },
        vertexShader: "varying float h; void main(){ h = position.y / 26.; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }",
        fragmentShader: "uniform vec3 color; varying float h; void main(){ gl_FragColor = vec4(color, pow(1. - h, 2.) * .5); }",
      })
    );
    const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.42).scale(1, 1.5, 1), new THREE.MeshLambertMaterial({ color: PALETTE.danfo, emissive: "#c77d08" }));
    gem.position.y = 4.1;
    const ring = new THREE.Mesh(new THREE.RingGeometry(1.05, 1.3, 40).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: PALETTE.danfo, transparent: true, opacity: 0.9 }));
    ring.position.y = 0.09;
    beacon.add(shaft, gem, ring);
    beacon.visible = false;
    this.scene.add(beacon);
    return beacon;
  }

  private stepLights(dt: number) {
    this.lightsIn -= dt;
    if (this.lightsIn > 0) return;
    this.lightsIn = 0.25;
    if (Math.abs(this.litNight - this.sky.night) > 0.004) this.relight();
    this.city.cull(this.player, this.quality.detailM * this.rung.detail);
    const atParty = this.power.beach > 0 && distance(this.player, STAGE) < 45;
    const lit = atParty ? [] : this.city.litLamps(this.player, this.lamps.length);
    this.lamps.forEach((lamp, i) => {
      const at = atParty ? STAGE_WASH[i] : lit[i];
      lamp.intensity = !at ? 0 : atParty ? 70 * this.power.beach : 60 * this.sky.night;
      lamp.color.set(atParty ? STAGE_WASH[i].color : LAMP_COLOR);
      if (at) lamp.position.set(at.x, groundHeight(at.x, at.z) + 6, at.z);
    });
  }

  private stepFireworks(dt: number) {
    if (this.done.has("launch") || this.cinematic?.id === "launch") {
      this.nextFirework -= dt;
      if (this.nextFirework <= 0 && this.player.x > 150 && !this.calm) {
        this.nextFirework = this.cinematic ? 0.28 : 0.6 + Math.random() * 0.9;
        this.launch();
      }
    }
    for (let n = this.fireworks.length - 1; n >= 0; n--) {
      const burst = this.fireworks[n];
      burst.age += dt;
      const p = burst.mesh.geometry.getAttribute("position");
      const drag = Math.exp(-1.5 * dt);
      for (let i = 0; i < p.count; i++) {
        burst.velocity[i * 3] *= drag;
        burst.velocity[i * 3 + 1] = burst.velocity[i * 3 + 1] * drag - 4 * dt;
        burst.velocity[i * 3 + 2] *= drag;
        p.setXYZ(i, p.getX(i) + burst.velocity[i * 3] * dt, p.getY(i) + burst.velocity[i * 3 + 1] * dt, p.getZ(i) + burst.velocity[i * 3 + 2] * dt);
      }
      p.needsUpdate = true;
      const { material } = burst.mesh;
      if (!(material instanceof THREE.PointsMaterial)) continue;
      material.opacity = Math.max(0, 1 - burst.age / 2.4);
      if (burst.age < 2.4) continue;
      burst.mesh.removeFromParent();
      burst.mesh.geometry.dispose();
      material.dispose();
      this.fireworks.splice(n, 1);
    }
  }

  private launch() {
    const count = 150;
    const centre = new THREE.Vector3(STAGE.x + (Math.random() - 0.5) * 80, 24 + Math.random() * 22, STAGE.z + 42 + Math.random() * 25);
    const velocity = new Float32Array(count * 3);
    const positions = new Float32Array(count * 3);
    const speed = 13 + Math.random() * 8;
    for (let i = 0; i < count; i++) {
      const v = new THREE.Vector3().randomDirection().multiplyScalar(speed * (0.75 + Math.random() * 0.3));
      velocity.set([v.x, v.y, v.z], i * 3);
      positions.set([centre.x, centre.y, centre.z], i * 3);
    }
    const colors = ["#ffb637", "#4fe0cf", "#ff6a4d", "#fff0c4", "#ff86c2"];
    const mesh = new THREE.Points(
      new THREE.BufferGeometry().setAttribute("position", new THREE.BufferAttribute(positions, 3)),
      new THREE.PointsMaterial({
        color: new THREE.Color(colors[Math.floor(Math.random() * colors.length)]).multiplyScalar(2.6),
        size: 1.25, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
      })
    );
    mesh.frustumCulled = false;
    this.scene.add(mesh);
    this.fireworks.push({ mesh, velocity, age: 0 });
    this.audio?.boom();
  }

  /* Camera */

  private stepCamera(dt: number) {
    const { ride } = this;
    const tall = this.camera.aspect < 0.8;
    this.sinceDrag += this.drag ? 0 : dt;
    this.shift.x += (this.shiftGoal.x - this.shift.x) * (this.calm ? 1 : ease(6, dt));
    this.shift.y += (this.shiftGoal.y - this.shift.y) * (this.calm ? 1 : ease(6, dt));
    const { clientWidth: w, clientHeight: h } = this.canvas;
    this.camera.setViewOffset(w, h, this.shift.x, this.shift.y, w, h);

    if (this.cinematic) {
      // Sweep up and round while the windows come on
      const { centre, age, id } = this.cinematic;
      const t = this.calm ? 0.7 : age / POWER_ON_S;
      const a = id === "launch" ? -2.75 - t * 0.55 : 0.35 + t * 0.95;
      const r = (id === "launch" ? 34 : 50) + t * 14;
      const height = id === "launch" ? 6 + t * 5 : 13 + t * 20;
      this.camera.position.set(centre.x + Math.sin(a) * r, height, centre.z + Math.cos(a) * r);
      this.camera.lookAt(centre.x, id === "launch" ? 13 : 6, centre.z);
      this.lookAt.set(this.player.x, 1.8, this.player.z);
      return;
    }

    if (!this.playing) {
      // Title: a slow drift round Poza at his gate
      if (!this.calm) this.yaw = -0.55 + Math.sin(this.clock * 0.1) * 0.3;
    } else if (ride && this.sinceDrag > 0.8 && Math.abs(ride.speed) > 1.5) {
      const behind = ride.speed > 0 ? ride.heading + Math.PI : ride.heading;
      this.yaw += turn(this.yaw, behind) * ease(2.4, dt);
    }

    const person = this.talk?.with;
    const goal = person
      ? new THREE.Vector3((this.player.x + person.x) / 2, 1.7 + groundHeight(person.x, person.z), (this.player.z + person.z) / 2)
      : new THREE.Vector3(this.player.x, (ride ? ride.pose.y + (ride.kind === "danfo" ? 2.3 : 1.7) : this.me.tumble ? this.me.tumble.at.y + 0.7 : this.footY * 0.6 + groundHeight(this.player.x, this.player.z) * 0.4 + 1.85), this.player.z);
    if (tall && !this.playing) goal.y = 0.1; // the title card covers the lower half
    this.lookAt.lerp(goal, this.calm ? 1 : ease(ride ? 14 : 10, dt));

    const pitch = person ? 0.12 : this.pitch;
    const yaw = person ? Math.atan2(person.x - this.player.x, person.z - this.player.z) + Math.PI / 2.6 : this.yaw;
    if (person) this.yaw += turn(this.yaw, yaw) * ease(4, dt);
    const dir = new THREE.Vector3(Math.sin(this.yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(this.yaw) * Math.cos(pitch));
    let reach = person ? 5.4 : ride ? (ride.kind === "danfo" ? 11.5 : 9) + Math.abs(ride.speed) * 0.12 : this.playing ? 7.4 : 7;
    if (tall) reach *= 1.2;
    if (this.physics) reach = Math.max(1.6, this.physics.clearView(this.lookAt, dir, reach));
    // Pull in at once when something blocks the view, ease back out after
    this.reach = reach < this.reach ? reach : this.reach + (reach - this.reach) * ease(3, dt);
    this.camera.position.copy(this.lookAt).addScaledVector(dir, this.reach);
    this.camera.position.y = Math.max(this.camera.position.y, groundHeight(this.camera.position.x, this.camera.position.z) + 0.45);
    this.shake *= Math.exp(-6 * dt);
    if (!this.calm && this.shake > 0.01) this.camera.position.y += Math.sin(this.clock * 55) * this.shake * 0.22;
    this.camera.lookAt(this.lookAt);
    const fov = 52 + (this.calm ? 0 : clamp((Math.abs(ride?.speed ?? 0) - 10) * 0.9, 0, 12));
    this.camera.fov += (fov - this.camera.fov) * ease(3, dt);
    this.camera.updateProjectionMatrix();
  }

  private resize() {
    const { clientWidth: w, clientHeight: h } = this.canvas;
    if (w === 0 || h === 0) return;
    const ratio = Math.min(window.devicePixelRatio, Math.sqrt((this.quality.pixels * this.rung.pixels) / (w * h)));
    this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(w, h, false);
    this.glow?.setSize(Math.floor(w * ratio), Math.floor(h * ratio));
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  private get rung() {
    return LADDER[this.lowered];
  }

  /**
   * Judges frame times every half second. Quality steps down when frames run long, and back up once
   * they have been steady for a while. A step up that fails doubles the wait before the next try.
   */
  private watchSpeed(ms: number) {
    const { timed } = this;
    const target = this.interval();
    if (this.clock < WARM_UP_S || !this.playing || target > 1000 / this.rung.fps || ms > 250) return;
    timed.frames += 1;
    timed.ms += ms;
    if (timed.ms < JUDGE_MS) return;
    const over = timed.ms / timed.frames / target;
    timed.frames = timed.ms = 0;
    timed.sinceClimb += 1;
    timed.good = over < 1.1 ? timed.good + 1 : 0;
    timed.long = over > 1.25 ? timed.long + 1 : 0;
    if (timed.long >= 2 && this.lowered < LADDER.length - 1) {
      if (timed.sinceClimb < CLIMB_AFTER) timed.needed *= 2;
      this.shiftQuality(1);
    } else if (timed.good >= timed.needed && this.lowered > 0) {
      timed.sinceClimb = 0;
      this.shiftQuality(-1);
    }
  }

  private shiftQuality(by: 1 | -1) {
    this.lowered += by;
    this.timed.good = this.timed.long = 0;
    this.resize();
  }

  /** Milliseconds between frames. Only live play gets 60 a second, even on faster screens. */
  private interval() {
    if (this.held) return 50;
    const resting = !this.cinematic && performance.now() - this.lastInput > IDLE_MS;
    return !this.playing || resting ? HALF_MS : 1000 / this.rung.fps;
  }

  private frame(now: number) {
    const interval = this.interval();
    if (now < this.due - 3) return;
    // Keep to the beat, unless a frame came so late that the beat is lost
    this.due = now - this.due > interval ? now + interval : this.due + interval;
    const ms = now - this.last;
    this.last = now;
    this.watchSpeed(ms);
    this.frames += 1;
    const shadows = this.held || this.frames % (this.quality.shadowEvery + this.rung.shadowWait) === 0;
    this.renderer.shadowMap.needsUpdate = shadows;
    this.step(Math.min(ms / 1000, TUNING.maxStepS), shadows);
    if (this.glow) this.glow.render(this.renderer, this.scene, this.camera, this.rung.bloom ? GLOW * clamp(this.sky.night * 3 - 0.15, 0, 1) : 0);
    else this.renderer.render(this.scene, this.camera);
  }

  private stepSound(dt: number) {
    this.soundIn -= dt;
    if (!this.audio || this.soundIn > 0) return;
    this.soundIn = 0.04;
    const { player: me, power } = this;
    const dark = BLOCKS.filter((b) => power[b.district] < 0.5 && distance(b, me) < 60);
    this.audio.update(0.04, {
      me, yaw: this.yaw, night: this.sky.night, driving: this.ride !== null,
      throttle: this.ride ? this.ride.speed / VEHICLES[this.ride.kind].top : 0, hushed: this.held || !this.playing,
      shoreM: shoreDistance(me.x, me.z),
      generator: dark.length ? dark.reduce((a, b) => (distance(b, me) < distance(a, me) ? b : a)) : null,
      market: { ...MARKET, lit: power.market }, stage: { ...STAGE, lit: power.beach },
      vehicles: this.traffic.vehicles.filter((v) => v.mode === "lane"),
    });
  }

  /** One slice of physics: everybody says where they want to go, then the world decides. */
  private stepWorld(dt: number) {
    const { physics, player, ride, me, traffic, brawl } = this;
    if (!physics || !brawl) return;
    const inRoad = this.crowd.people.filter((p) => !p.hidden && (p.busy || p.tumble || p.astray || (p.id && !p.played)) && distance(p, player) < 60).map((p) => ({ x: p.x, z: p.z, radius: p.tumble ? 0.9 : 0.5 }));
    if (!ride && !me.tumble) inRoad.push({ x: player.x, z: player.z, radius: 0.5 });
    traffic.update(dt, inRoad, player, physics);
    this.crowd.update(dt, player, ride ?? NO_THREAT, traffic.vehicles);
    brawl.update(dt, me, !ride, this.free() && this.movement.speed < 0.5, traffic.vehicles);
    physics.moveCars(traffic.vehicles, player);
    physics.movePeople(this.crowd.people, player);
    this.stepRide(dt);
    if (me.tumble) {
      Object.assign(player, { x: me.x, z: me.z, heading: me.heading });
      this.footY = groundHeight(me.x, me.z);
      this.movement.speed = 0;
    } else if (!ride) this.stepPlayer(dt);
    this.stepGoats(dt);
    physics.step(dt);
    traffic.sync(physics);
    this.stepLoose(dt);
  }

  private step(dt: number, shadows = true) {
    this.clock += dt;
    if (!this.calm) windTime.value = this.clock;
    const parts = Math.ceil(dt / LONGEST_PHYSICS_S);
    for (let i = 0; i < parts; i++) this.stepWorld(dt / parts);
    this.traffic.draw(this.player, this.sky.night, dt);
    this.fillSeats();
    this.showBodies(dt);
    this.herd.sync();
    if (this.avatar?.group.visible) this.avatar.update(dt, this.crowd.cast.poza.played ? this.movement : this.resting, this.camera.position.distanceTo(this.avatar.group.position));
    this.crowd.draw(this.player, this.camera);
    this.stepStory();
    this.stepCinematic(dt);
    this.checkPrompt();
    this.stepFireworks(dt);
    this.stepLights(dt);
    this.party.update(this.calm ? 0 : this.clock, this.power.beach);
    for (const token of this.city.tokens.values()) {
      if (!token.visible) continue;
      if (!this.calm) token.rotation.y = this.clock * 1.6 + token.position.x;
      token.updateMatrixWorld(true);
    }
    this.beacons.forEach((b) => (b.children[1].rotation.y = this.calm ? 0 : this.clock * 1.5));
    this.stepCamera(dt);
    this.stepHud(dt);
    this.sky.update(dt, this.cinematic?.centre ?? this.lookAt, this.camera.position, shadows);
    this.stepSound(dt);
    if (this.playing && !this.held) {
      this.secondsLeft -= dt;
      if (this.secondsLeft <= 0) {
        this.secondsLeft += 1;
        this.events.onSecond();
      }
    }
  }
}
