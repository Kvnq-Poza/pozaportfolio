import type { Point } from "./config";
import type { Surface } from "./map";

/** What the ears need to know, once per frame. */
export interface Scene {
  me: Point;
  /** Camera direction, for left and right. */
  yaw: number;
  night: number;
  driving: boolean;
  /** Bus speed as a share of its top speed. */
  throttle: number;
  /** A panel or the title is open: the world drops back. */
  hushed: boolean;
  shoreM: number;
  /** Nearest block that still runs on generators. */
  generator: Point | null;
  market: Point & { lit: number };
  stage: Point & { lit: number };
  vehicles: (Point & { speed: number; kind: string })[];
}

type Bed = "wind" | "water" | "crickets" | "murmur" | "generator";
interface Loop {
  gain: GainNode;
  pan: StereoPannerNode;
}
interface Engine extends Loop {
  osc: OscillatorNode;
  sub: OscillatorNode;
}

const ENGINES = 3; // passing vehicles heard at once
const STEP_S = 60 / 112 / 4; // sixteenth notes at 112 BPM
const LOOKAHEAD_S = 0.18;
const MASTER = 0.85;

/* One bar per chord: F, Bb, C, Bb. Written for this game. */
const CHORDS = [[53, 57, 60, 65], [58, 62, 65, 70], [55, 60, 64, 67], [58, 62, 65, 70]];
const ROOTS = [41, 46, 48, 46];
const GUITAR = [0, -1, 2, 1, -1, 3, 2, -1, 1, -1, 3, 2, -1, 1, 0, 2];
const BASS = [1, 0, 0, 1, 0, 0, 1, 0, 0, 0, 1, 0, 1, 0, 0, 0];
const BELL = [1, 0, 0, 1, 0, 0, 1, 0, 0, 0, 1, 0, 1, 0, 0, 0];
const KICK = [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0];
const MELODY = [72, 0, 0, 70, 0, 69, 0, 65, 0, 0, 67, 0, 69, 0, 0, 0, 70, 0, 0, 74, 0, 72, 0, 70, 0, 0, 69, 0, 67, 0, 0, 0];
const hertz = (midi: number) => 440 * 2 ** ((midi - 69) / 12);
const near = (d: number, reach: number) => Math.max(0, 1 - d / reach) ** 2;

/** The sound of the city, synthesised as it plays: no audio files to download. */
export class StreetAudio {
  private readonly ctx = new AudioContext({ latencyHint: "interactive" });
  private readonly master: GainNode;
  private readonly world: GainNode;
  private readonly echo: GainNode;
  private readonly radio: GainNode;
  private readonly stageBus: GainNode;
  private readonly radioPan: StereoPannerNode;
  private readonly music: GainNode;
  private readonly noise: AudioBuffer;
  private readonly pluck: AudioBuffer;
  private readonly beds = new Map<Bed, Loop>();
  private readonly engines: Engine[] = [];
  private readonly bus: Engine;
  private beat = 0;
  private nextBeat = 0;
  private strayIn = 4;
  private mixIn = 0;

  /** Browsers only allow sound after a user gesture: construct from one. */
  constructor(private quiet: boolean) {
    const { ctx } = this;
    this.rest(false);
    const glue = ctx.createDynamicsCompressor();
    glue.threshold.value = -16;
    glue.ratio.value = 4;
    glue.connect(ctx.destination);
    const bus = (to: AudioNode, level: number) => {
      const gain = ctx.createGain();
      gain.gain.value = level;
      gain.connect(to);
      return gain;
    };
    this.master = bus(glue, MASTER);
    this.world = bus(this.master, 1);
    // A short, bright room: concrete walls either side of a street
    const room = ctx.createConvolver();
    room.buffer = this.fill(ctx, 1.3, (_, t) => (Math.random() * 2 - 1) * Math.exp(-t * 5.2), 2);
    room.connect(this.master);
    this.echo = bus(room, 0.22);

    let brown = 0;
    this.noise = this.fill(ctx, 3, () => Math.random() * 2 - 1);
    const rumble = this.fill(ctx, 5, () => (brown = (brown + (Math.random() * 2 - 1) * 0.04) * 0.985) * 3.2);
    this.pluck = this.string(ctx);

    this.bed("wind", rumble, "lowpass", 520, 0.6);
    this.bed("water", this.fill(ctx, 9, (_, t) => {
      // Two swells that never quite line up
      const swell = Math.max(0, Math.sin((t / 4.5) * Math.PI * 2)) ** 2 + 0.6 * Math.max(0, Math.sin((t / 3) * Math.PI * 2 + 1)) ** 3;
      return (Math.random() * 2 - 1) * (0.12 + swell * 0.5);
    }), "lowpass", 900, 0.4);
    this.bed("crickets", this.fill(ctx, 4, (_, t) => {
      const chirp = (hz: number, rate: number, from: number) => {
        const p = (t * rate + from) % 1;
        return p < 0.32 ? Math.sin(t * hz * Math.PI * 2) * Math.sin((p / 0.32) * Math.PI) * (0.6 + 0.4 * Math.sin(t * 52 * Math.PI * 2)) : 0;
      };
      return chirp(4100, 1.75, 0) * 0.35 + chirp(4650, 2.25, 0.4) * 0.22 + chirp(3300, 0.5, 0.7) * 0.25;
    }), "highpass", 1800, 0.5);
    this.bed("murmur", this.babble(ctx), "bandpass", 850, 0.5);
    // A small petrol generator: an uneven putter with a rattle on top
    this.bed("generator", this.fill(ctx, 2, (_, t) => {
      const p = (t * 24) % 1;
      const knock = Math.exp(-p * 7) * Math.sin(p * 26) * (Math.floor(t * 24) % 4 === 0 ? 1 : 0.72);
      return knock * 0.8 + (Math.random() * 2 - 1) * 0.09 * Math.exp(-p * 4);
    }), "lowpass", 1100, 0.7);

    for (let i = 0; i < ENGINES; i++) this.engines.push(this.engine(ctx, 0));
    this.bus = this.engine(ctx, 0);

    // One groove, heard through a tinny radio in the market and the big speakers on the beach
    this.music = ctx.createGain();
    const tin = ctx.createBiquadFilter();
    tin.type = "bandpass";
    tin.frequency.value = 1500;
    tin.Q.value = 0.9;
    this.radioPan = ctx.createStereoPanner();
    this.radio = bus(this.world, 0);
    this.music.connect(tin).connect(this.radioPan).connect(this.radio);
    this.stageBus = bus(this.world, 0);
    this.stageBus.connect(this.echo);
    this.music.connect(this.stageBus);
    this.nextBeat = ctx.currentTime + 0.1;
  }

  get muted() {
    return this.quiet;
  }
  set muted(muted: boolean) {
    this.quiet = muted;
    this.rest(false);
  }

  /** Stops the audio hardware altogether, when muted or out of sight. */
  rest(resting: boolean) {
    void (resting || this.quiet ? this.ctx.suspend() : this.ctx.resume());
  }

  dispose() {
    void this.ctx.close();
  }

  private fill(ctx: AudioContext, seconds: number, sample: (i: number, t: number) => number, channels = 1) {
    const buffer = ctx.createBuffer(channels, Math.ceil(ctx.sampleRate * seconds), ctx.sampleRate);
    for (let c = 0; c < channels; c++) {
      const data = buffer.getChannelData(c);
      for (let i = 0; i < data.length; i++) data[i] = sample(i, i / ctx.sampleRate);
    }
    return buffer;
  }

  /** A plucked guitar string at middle C. */
  private string(ctx: AudioContext) {
    const period = Math.round(ctx.sampleRate / hertz(60));
    const line = Float32Array.from({ length: period }, () => Math.random() * 2 - 1);
    return this.fill(ctx, 1.1, (i) => {
      const at = i % period;
      const out = line[at];
      line[at] = (out + line[(at + 1) % period]) * 0.4975;
      return out;
    });
  }

  /** People talking, with no words in it: voiced syllables from seven speakers. */
  private babble(ctx: AudioContext) {
    const seconds = 6;
    const rate = 11025;
    const buffer = ctx.createBuffer(1, seconds * rate, rate);
    const data = buffer.getChannelData(0);
    for (let who = 0; who < 7; who++) {
      const pitch = 105 + who * 19;
      let t = Math.random() * 0.3;
      while (t < seconds - 0.3) {
        const length = 0.09 + Math.random() * 0.14;
        this.syllable(data, rate, t, length, pitch * (0.9 + Math.random() * 0.3), 0.1);
        t += length + (Math.random() < 0.16 ? 0.3 + Math.random() * 0.7 : 0.03);
      }
    }
    return buffer;
  }

  private syllable(data: Float32Array, rate: number, at: number, length: number, pitch: number, volume: number) {
    const open = 330 + Math.random() * 420;
    const front = 900 + Math.random() * 1100;
    const start = Math.floor(at * rate);
    const count = Math.min(Math.floor(length * rate), data.length - start);
    for (let h = 1; h <= 12; h++) {
      const hz = pitch * h;
      const level = (Math.exp(-(((hz - open) / 190) ** 2)) + 0.45 * Math.exp(-(((hz - front) / 260) ** 2))) * volume;
      if (level < 0.004) continue;
      for (let i = 0; i < count; i++) {
        const p = i / count;
        data[start + i] += Math.sin((i / rate) * hz * (1 + 0.06 * p) * Math.PI * 2) * level * Math.sin(p * Math.PI);
      }
    }
  }

  private bed(name: Bed, buffer: AudioBuffer, type: BiquadFilterType, frequency: number, q: number) {
    const { ctx } = this;
    const source = ctx.createBufferSource();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();
    const pan = ctx.createStereoPanner();
    source.buffer = buffer;
    source.loop = true;
    filter.type = type;
    filter.frequency.value = frequency;
    filter.Q.value = q;
    gain.gain.value = 0;
    source.connect(filter).connect(gain).connect(pan).connect(this.world);
    source.start();
    this.beds.set(name, { gain, pan });
  }

  private engine(ctx: AudioContext, level: number): Engine {
    const osc = ctx.createOscillator();
    const sub = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();
    const pan = ctx.createStereoPanner();
    osc.type = "sawtooth";
    sub.type = "square";
    filter.type = "lowpass";
    filter.frequency.value = 340;
    gain.gain.value = level;
    osc.connect(filter);
    sub.connect(filter);
    filter.connect(gain).connect(pan).connect(this.world);
    osc.start();
    sub.start();
    return { osc, sub, gain, pan };
  }

  /* The mix */

  update(dt: number, scene: Scene) {
    const { ctx } = this;
    if (ctx.state !== "running") return;
    this.play(ctx);
    this.mixIn -= dt;
    if (this.mixIn > 0) return;
    this.mixIn = 0.1;
    const now = ctx.currentTime;
    const ease = (param: AudioParam, value: number, over = 0.18) => param.setTargetAtTime(value, now, over);
    const place = (p: Point) => {
      const dx = p.x - scene.me.x, dz = p.z - scene.me.z;
      const d = Math.hypot(dx, dz);
      return { d, side: d < 1 ? 0 : ((dx * Math.cos(scene.yaw) - dz * Math.sin(scene.yaw)) / d) * Math.min(1, d / 12) * 0.8 };
    };
    const bed = (name: Bed, level: number, side = 0) => {
      const loop = this.beds.get(name);
      if (!loop) return;
      ease(loop.gain.gain, level, 0.5);
      ease(loop.pan.pan, side);
    };
    const market = place(scene.market);
    const stage = place(scene.stage);
    bed("wind", 0.1 + near(scene.shoreM, 60) * 0.12);
    bed("water", near(scene.shoreM, 48) * 0.34);
    bed("crickets", scene.night * 0.05 * (0.4 + 0.6 * near(scene.shoreM, 120)));
    const talk = near(market.d, 62) * 0.5 + near(stage.d, 45) * scene.stage.lit * 0.55;
    bed("murmur", Math.max(0.03, talk), market.d < stage.d ? market.side : stage.side);
    if (scene.generator) {
      const at = place(scene.generator);
      bed("generator", near(at.d, 52) * 0.3, at.side);
    } else bed("generator", 0);

    ease(this.radio.gain, near(market.d, 58) * 0.5);
    ease(this.radioPan.pan, market.side);
    ease(this.stageBus.gain, near(stage.d, 130) * scene.stage.lit * 0.6);

    const close = scene.vehicles
      .map((v) => ({ v, at: place(v) }))
      .filter(({ at }) => at.d < 45)
      .sort((a, b) => a.at.d - b.at.d);
    this.engines.forEach((engine, i) => {
      const heard = close[i];
      ease(engine.gain.gain, heard ? near(heard.at.d, 45) * (0.035 + heard.v.speed * 0.006) : 0);
      if (!heard) return;
      const hz = ({ keke: 74, okada: 88, danfo: 40 }[heard.v.kind] ?? 52) + Math.abs(heard.v.speed) * 3.4;
      ease(engine.osc.frequency, hz);
      ease(engine.sub.frequency, hz / 2);
      ease(engine.pan.pan, heard.at.side);
    });
    const push = Math.abs(scene.throttle);
    // Three gears: the note climbs, drops back and climbs again
    const gear = push * 3 - Math.floor(Math.min(2.99, push * 3));
    ease(this.bus.gain.gain, scene.driving ? 0.075 + push * 0.055 : 0, 0.1);
    ease(this.bus.osc.frequency, 38 + gear * 34 + push * 26, 0.09);
    ease(this.bus.sub.frequency, (38 + gear * 34 + push * 26) / 2, 0.09);
    ease(this.world.gain, scene.hushed ? 0.32 : 1, 0.4);

    // Now and then, somebody further off leans on the horn
    this.strayIn -= 0.1;
    if (this.strayIn > 0) return;
    this.strayIn = 5 + Math.random() * 12;
    const far = close[Math.floor(Math.random() * close.length)];
    if (far && far.at.d > 8) this.toot(far.v.kind === "keke" || far.v.kind === "okada" ? [620] : [370, 466], near(far.at.d, 60) * 0.05, far.at.side);
  }

  private play(ctx: AudioContext) {
    // After a pause, pick the beat up from now instead of rushing to catch up
    if (this.nextBeat < ctx.currentTime - 0.3) this.nextBeat = ctx.currentTime + 0.05;
    while (this.nextBeat < ctx.currentTime + LOOKAHEAD_S) {
      this.step(ctx, this.beat, this.nextBeat + (this.beat % 2) * STEP_S * 0.12);
      this.beat = (this.beat + 1) % 256;
      this.nextBeat += STEP_S;
    }
  }

  private step(ctx: AudioContext, beat: number, at: number) {
    // Nobody close enough to hear it
    if (this.radio.gain.value < 0.004 && this.stageBus.gain.value < 0.004) return;
    const s = beat % 16;
    const bar = Math.floor(beat / 16) % 4;
    if (GUITAR[s] >= 0) this.string1(ctx, CHORDS[bar][GUITAR[s]] + 12, at, 0.2);
    const tune = Math.floor(beat / 64) % 2 === 1 ? MELODY[beat % 32] : 0;
    if (tune) this.string1(ctx, tune + 12, at, 0.26);
    if (BASS[s]) this.tone(ROOTS[bar] - (s === 10 ? 5 : 0), at, 0.24, 0.42, this.music);
    if (KICK[s]) this.thump(at, 0.5, this.music);
    if (BELL[s]) this.ping(at, 0.05);
    this.hiss(at, 0.045, 7200, s % 4 === 2 ? 0.16 : 0.07, this.music);
    if (s === 4 || s === 12) this.hiss(at, 0.11, 1900, 0.2, this.music);
  }

  private string1(ctx: AudioContext, midi: number, at: number, volume: number) {
    const source = ctx.createBufferSource();
    const gain = ctx.createGain();
    source.buffer = this.pluck;
    source.playbackRate.value = 2 ** ((midi - 60) / 12);
    gain.gain.value = volume;
    source.connect(gain).connect(this.music);
    source.start(at);
  }

  private tone(midi: number, at: number, length: number, volume: number, to: AudioNode) {
    this.note(hertz(midi), at, length, volume, "triangle", to);
  }
  private ping(at: number, volume: number) {
    this.note(1175, at, 0.07, volume, "square", this.music);
    this.note(1760, at, 0.05, volume * 0.6, "square", this.music);
  }
  private thump(at: number, volume: number, to: AudioNode, from = 130) {
    const osc = this.note(from, at, 0.2, volume, "sine", to);
    osc?.frequency.exponentialRampToValueAtTime(42, at + 0.12);
  }

  /* Building blocks for one-off sounds */

  private get now() {
    return this.ctx.currentTime + 0.005;
  }

  private note(hz: number, at: number, length: number, volume: number, type: OscillatorType, to: AudioNode) {
    const { ctx } = this;
    if (ctx.state !== "running") return null;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(hz, at);
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.linearRampToValueAtTime(volume, at + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + length);
    osc.connect(gain).connect(to);
    osc.start(at);
    osc.stop(at + length + 0.02);
    return osc;
  }

  private hiss(at: number, length: number, hz: number, volume: number, to: AudioNode, q = 1.2, swell = 0.004) {
    const { ctx } = this;
    if (ctx.state !== "running") return;
    const source = ctx.createBufferSource();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();
    source.buffer = this.noise;
    source.loop = true;
    filter.type = "bandpass";
    filter.frequency.value = hz;
    filter.Q.value = q;
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.linearRampToValueAtTime(volume, at + swell);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + length);
    source.connect(filter).connect(gain).connect(to);
    source.start(at, Math.random() * 2);
    source.stop(at + length + 0.02);
  }

  /** Close sounds go to the master and, a little, to the room. */
  private chime(notes: [number, number, number][], volume: number) {
    for (const [midi, after, length] of notes) {
      this.tone(midi, this.now + after, length, volume, this.master);
      this.tone(midi, this.now + after, length, volume * 0.8, this.echo);
      this.note(hertz(midi + 12), this.now + after, length * 0.6, volume * 0.25, "sine", this.master);
    }
  }

  private toot(tones: number[], volume: number, side: number, at = 0, length = 0.32) {
    const { ctx } = this;
    const pan = ctx.createStereoPanner();
    pan.pan.value = side;
    pan.connect(this.world);
    pan.connect(this.echo);
    for (const hz of tones) this.note(hz, this.now + at, length, volume, "sawtooth", pan);
  }

  /* What the game asks for */

  footstep(surface: Surface, running: boolean) {
    const [hz, length, volume, thud] = {
      dirt: [900, 0.07, 0.11, 0.05], paving: [2100, 0.045, 0.09, 0.07], road: [1500, 0.05, 0.08, 0.06],
      grass: [3200, 0.09, 0.05, 0.02], sand: [1300, 0.12, 0.08, 0.02], wood: [520, 0.08, 0.14, 0.17],
    }[surface];
    const force = (running ? 1.35 : 1) * (0.85 + Math.random() * 0.3);
    this.hiss(this.now, length, hz * (0.9 + Math.random() * 0.2), volume * force, this.master, 0.9);
    this.note(surface === "wood" ? 150 : 85, this.now, 0.07, thud * force, "sine", this.master);
  }

  skill = () => this.chime([[76, 0, 0.16], [81, 0.07, 0.2], [88, 0.14, 0.42]], 0.13);
  stop = () => this.chime([[65, 0, 0.18], [69, 0.09, 0.18], [72, 0.18, 0.2], [77, 0.27, 0.5]], 0.14);

  horn = () => {
    this.toot([392, 494], 0.075, 0);
    this.toot([392, 494], 0.075, 0, 0.38, 0.16);
  };
  jump = () => this.hiss(this.now, 0.16, 700, 0.1, this.master, 0.8, 0.05);
  land = () => this.thump(this.now, 0.2, this.master, 100);
  kick = () => {
    this.thump(this.now, 0.4, this.master, 190);
    this.hiss(this.now, 0.04, 1800, 0.12, this.master);
  };
  bump = () => {
    this.thump(this.now, 0.5, this.master, 95);
    this.hiss(this.now, 0.25, 1100, 0.16, this.echo, 3);
    this.hiss(this.now, 0.16, 2600, 0.1, this.master, 4);
  };
  door = () => {
    this.hiss(this.now, 0.3, 1300, 0.09, this.master, 2, 0.14);
    this.thump(this.now + 0.27, 0.45, this.master, 120);
    this.hiss(this.now + 0.27, 0.07, 900, 0.2, this.echo);
  };

  /** A drum, crate or ball being hit. */
  /** Another driver's horn, from where they are. */
  honk(at: Point, me: Point, yaw: number, kind: string) {
    const level = near(Math.hypot(at.x - me.x, at.z - me.z), 60);
    if (level < 0.03) return;
    const side = Math.max(-1, Math.min(1, ((at.x - me.x) * Math.cos(yaw) - (at.z - me.z) * Math.sin(yaw)) / 14));
    const tones = { danfo: [370, 466], keke: [620, 660], okada: [700, 740], saloon: [440, 554] }[kind] ?? [440, 554];
    this.toot(tones, 0.09 * level, side, 0, 0.2);
    this.toot(tones, 0.09 * level, side, 0.27, 0.34);
  }

  swing = () => this.hiss(this.now, 0.12, 900, 0.09, this.master, 0.9, 0.04);

  /** A fist, a boot or a bumper on somebody. `force` is 0 to 1. */
  smack(at: Point, me: Point, force: number) {
    const level = near(Math.hypot(at.x - me.x, at.z - me.z), 40) * (0.4 + force * 0.6);
    if (level < 0.02) return;
    this.thump(this.now, level * 0.45, this.world, 150 - force * 50);
    this.hiss(this.now, 0.05, 1500, level * 0.32, this.world, 0.8);
  }

  knock(at: Point, me: Point, force: number) {
    const level = near(Math.hypot(at.x - me.x, at.z - me.z), 40) * Math.min(1, force / 9);
    if (level < 0.02) return;
    this.thump(this.now, level * 0.35, this.world, 170);
    this.hiss(this.now, 0.09, 1250, level * 0.3, this.world, 5);
  }

  bleat(at: Point, me: Point) {
    const { ctx } = this;
    const d = Math.hypot(at.x - me.x, at.z - me.z);
    if (d > 40) return;
    const start = this.now;
    const pitch = 290 + Math.random() * 130;
    const filter = ctx.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.value = 1150;
    filter.Q.value = 1.4;
    filter.connect(this.world);
    const osc = this.note(pitch, start, 0.62, near(d, 44) * 0.5, "sawtooth", filter);
    // The wobble is what makes it a goat
    for (let i = 0; i < 12; i++) osc?.frequency.linearRampToValueAtTime(pitch * (i % 2 ? 0.93 : 1.05), start + 0.05 * (i + 1));
  }

  /** The big switch: a clunk, two failed tries, then mains hum. */
  clunk = () => {
    this.thump(this.now, 0.8, this.master, 110);
    this.hiss(this.now, 0.09, 1500, 0.3, this.echo, 2);
    for (const after of [0.7, 1.05, 1.45]) {
      this.hiss(this.now + after, 0.12, 3400, 0.12, this.master, 5);
      this.note(100, this.now + after, after > 1.4 ? 1.8 : 0.16, 0.05, "sawtooth", this.master);
    }
  };

  /** A whole street shouting because the light is back. */
  cheer = () => {
    const { ctx } = this;
    const rate = 11025;
    const buffer = ctx.createBuffer(2, rate * 3, rate);
    for (let c = 0; c < 2; c++) {
      const data = buffer.getChannelData(c);
      // "Up!" from everyone at once, then a long ragged "eeeh"
      for (let i = 0; i < 9; i++) this.syllable(data, rate, Math.random() * 0.09, 0.2, 130 + Math.random() * 210, 0.16);
      for (let i = 0; i < 16; i++) this.syllable(data, rate, 0.25 + Math.random() * 0.7, 0.7 + Math.random() * 1, 170 + Math.random() * 230, 0.1);
    }
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(this.master);
    source.connect(this.echo);
    source.start();
    this.hiss(this.now + 0.1, 2.8, 2300, 0.09, this.master, 0.5, 0.5); // applause
    this.chime([[65, 0, 0.2], [69, 0.12, 0.2], [72, 0.24, 0.22], [77, 0.36, 0.8]], 0.12);
  };

  boom = () => {
    this.thump(this.now, 0.55, this.echo, 90);
    this.hiss(this.now, 1.1, 260, 0.2, this.echo, 0.7);
    this.hiss(this.now + 0.25, 0.9, 5200, 0.03, this.world, 0.8, 0.1); // crackle
  };
}
