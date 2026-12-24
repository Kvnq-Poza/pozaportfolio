import * as THREE from "three";
import { seeded } from "./buildings";
import { JOINT, JUMP, newPose, type Pose } from "./pose";
import type { Point } from "./config";
import type { FigureName, Figures } from "./figures";
import { BLOCKS, groundHeight } from "./map";
import type { Materials } from "./materials";
import { MIDDLE_M } from "./physics";
import { leaveBox, boxDistance, type Box, type Solids } from "./solids";
import { CAST, CAST_IDS, type Body, type CastId } from "./story";

const STRANGERS = ["man", "mama", "elder", "lady"] as const;
const DRAWN = [...STRANGERS, "naomi", "chioma", "victor"] as const satisfies readonly FigureName[];
const SKIN = ["#7a4a30", "#8d5a3a", "#5f3a26", "#9a6844", "#4d2f20"];
const TROUSERS = ["#2b3140", "#5b4636", "#33413f", "#6d6a5c", "#47354a"];
const PLAIN = ["#e9e2d2", "#c25524", "#2b9f98", "#e2a02a", "#5b82b8", "#b8353b", "#3f7a45", "#f0c9b4", "#3a4668", "#8a5a83", "#a9b18f", "#2a2927"];
const PRINTS = 8; // cells in the wax sheet
const COLOURWAYS = 7; // the first is the original dye, kept for the named cast
const PATROL = 23.4; // pavement distance from the middle of a block
const VIEW_M = 95;
const LANE_M = 0.45; // everyone keeps to one side of the pavement, so the two directions never meet
const SPREAD_M = 1.25; // furthest anyone steps off the middle of it
const BODY_M = 0.85; // room between two people, middle to middle
const POST_M = 0.58; // and between a person and a lamp post
const WALL_M = 0.36; // a body's own half width
const TOUCH_M = 0.74; // bodies this close would overlap: never allowed
const LOOK_AHEAD_M = 2.6;
const SIDESTEP = 1.4; // m/s
const DETOUR_M = 6.2; // how far out into the road somebody goes round a vehicle
const STEP_BACK = -0.8; // m/s
/** Away from the block, for each side of it in walking order. */
const OUTWARD = [[0, 1], [1, 0], [0, -1], [-1, 0]] as const;

export interface Person extends Point {
  /** One of the friends, or null for a stranger. */
  id: CastId | null;
  body: Body;
  heading: number;
  /** Feet above the ground, in metres. */
  lift: number;
  /** Metres per second. */
  pace: number;
  hidden: boolean;
  /** Under the player's control. */
  played: boolean;
  /** Has a body others can bump into: not while hidden, down or being played. */
  solid: boolean;
  /** Moved by the player or by a fight for now, not by the crowd. */
  busy: boolean;
  dancing: boolean;
  /** Seconds left waving. */
  wave: number;
  /** Heading to turn towards, or null to stay put. */
  facing: number | null;
  phase: number;
  /** 0 standing, 1 walking. */
  gait: number;
  size: number;
  /** Joint angles laid over walking and standing, and how much of them shows, 0 to 1. */
  pose: Pose;
  act: number;
  /** Metres their middle sinks because their legs are bent, and whether feet are holding them up at all. */
  drop: number;
  plant: number;
  airborne: number;
  /** While on the ground: middle of the body and which way it is turned. */
  tumble: { at: THREE.Vector3; turn: THREE.Quaternion } | null;
  /** Riding in something: where the middle of their body is, which way it is turned, and how big they are in there. */
  seat: { at: THREE.Vector3; turn: THREE.Quaternion; size: number } | null;
  /** Off the pavement, going round something. */
  astray: boolean;
  /** Seconds left running from trouble. */
  startled: number;
}
interface Walker extends Person {
  block: Point | null;
  /** Lamps and poles along their way. */
  posts: readonly Point[];
  /** Metres per second right now, negative when walking the other way round. */
  speed: number;
  /** Distance walked around the block. */
  along: number;
  way: 1 | -1;
  /** Which side of the block they are on, and how far they are from the middle of the pavement. */
  leg: number;
  side: number;
  /** How far off their path they have been pushed. */
  asideX: number;
  asideZ: number;
  /** Seconds spent behind something too big to walk round. */
  blocked: number;
  /** Where their clothes think they are: cloth trails behind the body. */
  trail: THREE.Vector3 | null;
  /** Fixed paint job: skin, top, bottom, then the cloth: two prints (-1 is plain), colourway, scale. */
  look: Float32Array;
}

const PLACE = 4; // middle of the body, then a number of their own for small differences
const TURN = 4; // quaternion
const MOVE = 4; // phase, gait, wave, size
const ACT = 4; // how much of the pose shows, nod, then which way the cloth hangs
const POSES = ["iArmL", "iArmR", "iLegL", "iLegR"]; // four joints each, in the order of JOINT
const LOOK = 13; // skin, top and bottom colours, then the cloth

// The whole skeleton lives here: joints match scripts/street-people.mjs
const POSE = `
  attribute vec4 rig; attribute vec4 iPlace; attribute vec4 iTurn; attribute vec4 iMove; attribute vec4 iAct;
  attribute vec4 iArmL; attribute vec4 iArmR; attribute vec4 iLegL; attribute vec4 iLegR;
  varying float vCrease;
  uniform float people;
  vec3 spinX(vec3 p, float a){ float c = cos(a), s = sin(a); return vec3(p.x, p.y*c - p.z*s, p.y*s + p.z*c); }
  vec3 spinZ(vec3 p, float a){ float c = cos(a), s = sin(a); return vec3(p.x*c - p.y*s, p.x*s + p.y*c, p.z); }
  vec3 spinY(vec3 p, float a){ float c = cos(a), s = sin(a); return vec3(p.x*c + p.z*s, p.y, p.z*c - p.x*s); }
  // Which part a point belongs to. Joints turn by a share of their angle near the seam, so cloth and skin bend like a hose
  float bone(){ return rig.z; }
  float share(){ return abs(rig.y - rig.z) < .5 ? 1. : rig.w / 255.; }
  // How much of a shoulder turn or a bow a point follows
  float upper(){ return bone() > 5.5 ? 0. : bone() > .5 ? max(share(), smoothstep(.95, 1.42, position.y)) : smoothstep(.95, 1.42, position.y); }
  // at: 1 for points, 0 for directions. Side 1 is the left, -1 the right. Turning by less than 0 about x swings a limb forward
  vec3 limb(vec3 p, float at){
    float b = bone(), w = share(), phase = iMove.x, gait = iMove.y, act = iAct.x;
    if (b < .5) return p + at * vec3(0., 0., .008 * sin(people * 1.7 + iPlace.w) * smoothstep(.95, 1.35, p.y));
    if (b < 1.5) { // head: looks about when standing
      vec3 neck = vec3(0., 1.68, 0.) * at;
      p = spinX(p - neck, iAct.y * act * w);
      return spinY(p, ((1. - gait) * (1. - act) * .3 * sin(people * .5 + iPlace.w * 3.) - iLegR.w * act * .85) * w) + neck;
    }
    float side = b < 3.5 || (b > 5.5 && b < 7.5) ? 1. : -1.;
    if (b < 5.5) {
      vec4 arm = side > 0. ? iArmL : iArmR; // forward, out, elbow, twist
      float wave = (side > 0. ? iMove.z : max(0., iMove.z - 1.)) * (1. - act);
      if (abs(b - 3.) < .5 || b > 4.5) {
        vec3 elbow = vec3(side * .42, 1.17, -.01) * at;
        float fold = mix(.18 + gait * (.3 + .2 * sin(phase) * side), arm.z, act);
        p = spinX(p - elbow, -fold * w);
        p = spinZ(p, side * wave * (.45 + .4 * sin(people * 9. + iPlace.w)) * w) + elbow;
        w = 1.;
      }
      vec3 shoulder = vec3(side * .3, 1.5, 0.) * at;
      p = spinY(p - shoulder, -side * arm.w * act * w);
      p = spinZ(p, side * mix(min(wave, 1.) * 2.1 - .04, arm.y, act) * w);
      return spinX(p, -mix(-sin(phase) * side * gait * .55, arm.x, act) * w) + shoulder;
    }
    vec4 leg = side > 0. ? iLegL : iLegR; // forward, out, knee
    if (abs(b - 7.) < .5 || b > 8.5) {
      vec3 knee = vec3(side * .145, .55, .015) * at;
      p = spinX(p - knee, mix(gait * (.12 + .75 * max(0., cos(phase) * side)), leg.z, act) * w) + knee;
      w = 1.;
    }
    vec3 hip = vec3(side * .13, 1., 0.) * at;
    p = spinZ(p - hip, side * leg.y * act * w);
    return spinX(p, -mix(sin(phase) * side * gait * .5, leg.x, act) * w) + hip;
  }
  bool wears(float r){ return r == 1. || r == 2. || r == 10. || r == 11. || r == 13. || (r > 17.5 && r < 20.5); }
  // Shoulders swing and lean, and cloth that nothing holds follows late
  vec3 bend(vec3 p, float at){
    vec3 q = limb(p, at);
    float act = iAct.x, up = upper();
    vec3 waist = vec3(0., 1., 0.) * at;
    q = spinY(spinX(q - waist, iLegL.w * act * up), iLegR.w * act * up) + waist;
    float r = rig.x, y = position.y, on = bone();
    bool top = r == 1. || r == 10. || r == 13. || r == 18. || r == 19.;
    bool body = on < .5 || share() < .5;
    float loose = 0.;
    if (body && top) loose = smoothstep(1.3, .84, y) * .8;
    else if (r == 2. && rig.y < .5) loose = smoothstep(.95, .25, y); // skirts and wrappers
    else if (wears(r) && !top) loose = .3 * smoothstep(.75, .2, y);
    else if (r == 22. || (r == 3. && y < 1.7)) loose = smoothstep(2., 1.3, y) * 1.3; // braids
    if (at > .5) {
      // Hems ride up over a lifted thigh
      if (body && top) q.z += smoothstep(1.06, .86, y) * smoothstep(-.02, .1, p.z) * .13 * act * clamp(max(iLegL.x * step(0., p.x), iLegR.x * step(p.x, 0.)), 0., 1.4);
      float flutter = 1. + .3 * sin(position.x * 17. + position.y * 9. + people * 8.);
      q += vec3(iAct.z, 0., iAct.w) * loose * flutter;
    }
    return q;
  }
  // Creases gather where a joint folds or a hem swings
  float crease(){
    if (!wears(rig.x)) return 0.;
    float act = iAct.x, y = position.y, side = step(0., position.x);
    vec4 arm = mix(iArmR, iArmL, side) * act, leg = mix(iLegR, iLegL, side) * act;
    float limbs = step(1.5, bone());
    float c = .3;
    c += limbs * exp(-pow((y - 1.17) * 7., 2.)) * arm.z * step(bone(), 5.5) * .5;
    c += exp(-pow((y - 1.42) * 6., 2.)) * smoothstep(.12, .3, abs(position.x)) * (abs(arm.x) + abs(arm.y)) * .4;
    c += exp(-pow((y - .55) * 6., 2.)) * leg.z * step(5.5, bone()) * .5;
    c += exp(-pow((y - .95) * 6., 2.)) * (abs(leg.x) * .5 + abs(iLegL.w * act) * .7);
    c += exp(-pow((y - 1.1) * 4., 2.)) * abs(iLegR.w * act) * .8;
    return min(1.6, c + length(iAct.zw) * 3. * smoothstep(1.2, .8, y));
  }
  vec3 figure(vec3 p, float at){
    // Blink: eyes close for a moment every few seconds
    float blink = step(.965, fract(people * .23 + iPlace.w * .37));
    if (at > .5 && (abs(rig.x - 5.) < .5 || (abs(rig.x - 6.) < .5 && p.y < 2.08))) p.y = mix(p.y, 2.012, blink * .92);
    vec3 q = bend(p, at);
    q.y += at * abs(cos(iMove.x)) * .045 * iMove.y * (1. - iAct.x);
    vCrease = crease();
    // Turned about the middle of the body, so people can lie down as well as look round
    q -= vec3(0., ${MIDDLE_M}, 0.) * at;
    q += 2. * cross(iTurn.xyz, cross(iTurn.xyz, q) + iTurn.w * q);
    return at > .5 ? q * iMove.w + iPlace.xyz : q;
  }`;

const PAINT = `
  uniform sampler2D cloth; uniform sampler2D friends;
  varying float vCrease;
  varying float vRegion; varying vec3 vRest; varying vec3 vRestNormal; varying vec3 vSkin; varying vec3 vTop; varying vec3 vBottom; varying vec4 vPrint;
  vec3 print(float cell, vec3 plain){
    if (cell < -.5) return plain;
    float size = 1.5 * vPrint.w;
    vec2 at = (abs(vRestNormal.x) > abs(vRestNormal.z) ? vRest.zy : vRest.xy) * size;
    vec2 tile = fract(at);
    vec3 dye = textureGrad(cloth, vec2((cell + mix(.01, .99, tile.x)) / ${PRINTS}., tile.y), dFdx(vRest.xy) * vec2(size / ${PRINTS}., size), dFdy(vRest.xy) * vec2(size / ${PRINTS}., size)).rgb;
    // Turn the colours round the grey axis: black and cream stay, the dyes change
    vec3 grey = vec3(.57735); float a = vPrint.z * 6.2832 / ${COLOURWAYS}., c = cos(a);
    return max(dye * c + cross(grey, dye) * sin(a) + grey * dot(grey, dye) * (1. - c), 0.);
  }
  // One square of the friends' sheet, by its place in metres
  vec3 square(float cell, vec2 at, vec2 size){
    vec2 uv = at / size;
    return textureGrad(friends, vec2((cell + mix(.01, .99, fract(uv.x))) / 4., fract(uv.y)), dFdx(at) / size / vec2(4., 1.), dFdy(at) / size / vec2(4., 1.)).rgb;
  }
  vec3 friendly(int r){
    vec2 flat_ = abs(vRestNormal.x) > abs(vRestNormal.z) ? vRest.zy : vRest.xy;
    float front = step(.02, vRestNormal.z);
    if (r <= 11) return (r == 10 ? vec3(.36, .55, .64) : vec3(.085, .17, .32)) * square(3., flat_, vec2(.3));
    if (r == 12) return vec3(.012, .012, .014);
    if (r == 13) return vec3(.085, .095, .045);
    if (r == 14) return vec3(.86, .86, .84);
    if (r == 15) return vec3(.86, .62, .02);
    if (r == 16) return vec3(.17, .055, .02);
    if (r == 17) return mix(vSkin, vec3(.012, .02, .028), square(0., flat_ + vec2(vRest.x > 0. ? 0. : .11, vRest.x > 0. ? 0. : .13), vec2(.23, .3)).r * .85);
    if (r == 18) {
      vec2 at = vRest.xy - vec2(-.2, 1.2); vec2 size = vec2(.4, .24);
      float piping = step(abs(abs(vRest.x) - .02), .006) * step(vRest.y, 1.18) * front + step(abs(abs(vRest.x) - .375), .008);
      if (front > .5 && all(greaterThan(at, vec2(0.))) && all(lessThan(at, size))) return square(2., at, size);
      return mix(vec3(.009, .009, .011), vec3(.8), min(1., piping));
    }
    if (r == 19) {
      vec2 at = vRest.xy - vec2(-.1, 1.12); vec2 size = vec2(.2, .28);
      // Only Victor's has a badge on it, and the friends are told apart by their prints
      if (vPrint.x > .5 && front > .5 && all(greaterThan(at, vec2(0.))) && all(lessThan(at, size))) return square(1., at, size);
      return vec3(.84, .84, .82);
    }
    if (r == 20) return vec3(.2, .205, .22) * square(3., flat_, vec2(.3));
    if (r == 21) return vec3(.8, .83, .88);
    if (r == 22) return mix(mix(vec3(.045, .02, .3), vec3(.27, .015, .24), smoothstep(1.2, 1.62, vRest.y)), vec3(.42, .012, .02), smoothstep(1.62, 2.02, vRest.y));
    if (r == 23) return vec3(.78);
    if (r == 24) return vPrint.y < .5 ? vec3(.5, .62, .7) : vPrint.y < 1.5 ? vec3(.36, .03, .025) : vec3(.02, .035, .09);
    return vec3(.9);
  }
  vec3 paint(){
    int r = int(vRegion + .5);
    if (r >= 10) return friendly(r);
    if (r == 0) return vSkin;
    if (r == 1) return print(vPrint.x, vTop);
    if (r == 2) return print(vPrint.y, vBottom);
    if (r == 3) return vec3(.012, .009, .008);
    if (r == 4) return vec3(.045, .028, .02);
    if (r == 5) return vec3(.86, .84, .8);
    if (r == 6) return vec3(.008, .006, .005);
    if (r == 7) return vSkin * vec3(1.05, .5, .5);
    if (r == 8) return vec3(.75, .42, .06);
    return print(vPrint.y, vTop * .62);
  }`;

const middle = new THREE.Vector3();
const turned = new THREE.Quaternion();
const hang = new THREE.Vector3();

/** Everyone on the street. Poses are worked out on the graphics card, so a crowd costs almost nothing here. */
export class Crowd {
  readonly group = new THREE.Group();
  /** The friends. Poza is one of them, though his body is drawn by the avatar. */
  readonly cast: Record<CastId, Person>;
  /** Whoever sits in the traffic, in the order of `Traffic.riders`. */
  readonly riders: readonly Person[];
  private readonly walkers: Walker[] = [];
  private readonly wanderers: number;
  private readonly batches: { body: Body; lod: 0 | 1; geometry: THREE.InstancedBufferGeometry; mesh: THREE.Mesh; count: number }[] = [];
  private readonly clock = { value: 0 };
  /** How much of the way cloth catches up with its wearer in this frame. */
  private catchUp = 1;
  private readonly frustum = new THREE.Frustum();
  private readonly sphere = new THREE.Sphere(new THREE.Vector3(), 3);
  private readonly view = new THREE.Matrix4();

  constructor(extras: (Point & { heading: number })[], wanderers: number, private readonly closeUpM: number, private readonly solids: Solids, posts: readonly Point[], riders = 0) {
    this.wanderers = wanderers;
    const random = seeded(77);
    const friend = (id: CastId) => {
      const walker = this.walker({ x: 0, z: 0 }, 0, CAST[id].body, id);
      walker.hidden = true;
      return walker;
    };
    this.cast = { poza: friend("poza"), naomi: friend("naomi"), chioma: friend("chioma"), victor: friend("victor"), kenneth: friend("kenneth") };
    extras.forEach((extra) => this.walker(extra, extra.heading, STRANGERS[Math.floor(random() * 4)]));
    for (let i = 0; i < wanderers; i++) {
      const block = BLOCKS[Math.floor(random() * BLOCKS.length)];
      const walker = this.walker(block, 0, STRANGERS[Math.floor(random() * 4)]);
      walker.block = block;
      walker.posts = posts.filter((p) => Math.max(Math.abs(p.x - block.x), Math.abs(p.z - block.z)) < PATROL + 3);
      walker.along = random() * PATROL * 8;
      walker.way = random() > 0.5 ? 1 : -1;
      walker.pace = 1.1 + random() * 0.8;
      walker.size = 0.92 + random() * 0.14;
      walker.side = walker.way * LANE_M;
      this.follow(walker, 1);
    }
    // Hats do not fit under a roof
    this.riders = Array.from({ length: riders }, (_, i) => {
      const rider = this.walker({ x: 0, z: 0 }, 0, i % 4 === 3 ? "lady" : "man");
      rider.hidden = true;
      return rider;
    });
  }

  /** Adds the bodies, once they have loaded. */
  dress(figures: Figures, materials: Materials) {
    const cloth = { value: materials.texture("wax") };
    const friends = { value: materials.texture("cast") };
    const material = new THREE.MeshLambertMaterial();
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, { people: this.clock, cloth, friends });
      shader.vertexShader = `${POSE}
        attribute vec3 iSkin; attribute vec3 iTop; attribute vec3 iBottom; attribute vec4 iPrint;
        varying float vRegion; varying vec3 vRest; varying vec3 vRestNormal; varying vec3 vSkin; varying vec3 vTop; varying vec3 vBottom; varying vec4 vPrint;
        ${shader.vertexShader}`
        .replace("#include <beginnormal_vertex>", "vec3 objectNormal = normalize(figure(normal, 0.));")
        .replace("#include <begin_vertex>", `vec3 transformed = figure(position, 1.);
          vRegion = rig.x; vRest = position; vRestNormal = normal; vSkin = iSkin; vTop = iTop; vBottom = iBottom; vPrint = iPrint;`);
      shader.fragmentShader = `${PAINT}\n${shader.fragmentShader}`
        .replace("#include <color_fragment>", "diffuseColor.rgb = paint();")
        // Folds in the cloth, as a bump worked out from where on the garment this is
        .replace("#include <normal_fragment_maps>", `
          if (vCrease > .01) {
            float run = vRest.y * 34. + abs(vRest.x) * 21. + vRest.z * 13.;
            float h = (sin(run + 1.7 * sin(vRest.x * 19. + vRest.y * 7.)) + .5 * sin(run * 1.9 + vRest.z * 31.)) * .0055 * vCrease;
            vec3 dx = dFdx(-vViewPosition), dy = dFdy(-vViewPosition);
            vec3 a = cross(dy, normal), b = cross(normal, dx);
            float det = dot(dx, a);
            normal = normalize(abs(det) * normal - sign(det) * (dFdx(h) * a + dFdy(h) * b));
          }`);
    };
    const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
    depth.onBeforeCompile = (shader) => {
      shader.uniforms.people = this.clock;
      shader.vertexShader = `${POSE}\n${shader.vertexShader}`.replace("#include <begin_vertex>", "vec3 transformed = figure(position, 1.);");
    };
    for (const body of DRAWN) for (const lod of [0, 1] as const) {
      const source = figures.get(`${body}${lod}`);
      if (!source) throw new Error(`No model for ${body}`);
      const geometry = new THREE.InstancedBufferGeometry();
      geometry.setIndex(source.index);
      for (const name of ["position", "normal", "rig"]) geometry.setAttribute(name, source.getAttribute(name));
      const most = this.walkers.filter((w) => w.body === body).length;
      const live = (size: number) => new THREE.InstancedBufferAttribute(new Float32Array(most * size), size).setUsage(THREE.DynamicDrawUsage);
      const look = new THREE.InstancedInterleavedBuffer(new Float32Array(most * LOOK), LOOK).setUsage(THREE.DynamicDrawUsage);
      geometry.setAttribute("iPlace", live(PLACE));
      geometry.setAttribute("iTurn", live(TURN));
      geometry.setAttribute("iMove", live(MOVE));
      geometry.setAttribute("iAct", live(ACT));
      for (const name of POSES) geometry.setAttribute(name, live(4));
      geometry.setAttribute("iSkin", new THREE.InterleavedBufferAttribute(look, 3, 0));
      geometry.setAttribute("iTop", new THREE.InterleavedBufferAttribute(look, 3, 3));
      geometry.setAttribute("iBottom", new THREE.InterleavedBufferAttribute(look, 3, 6));
      geometry.setAttribute("iPrint", new THREE.InterleavedBufferAttribute(look, 4, 9));
      const mesh = new THREE.Mesh(geometry, material);
      mesh.customDepthMaterial = depth;
      mesh.frustumCulled = false; // each person is culled in update()
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      this.group.add(mesh);
      this.batches.push({ body, lod, geometry, mesh, count: 0 });
    }
  }

  private walker(at: Point, heading: number, body: Body, id: CastId | null = null): Walker {
    const i = this.walkers.length;
    const c = new THREE.Color();
    const look = new Float32Array(LOOK);
    c.set(id ? CAST[id].skin : SKIN[(i * 3) % SKIN.length]).toArray(look, 0);
    c.set(PLAIN[(i * 5) % PLAIN.length]).toArray(look, 3);
    c.set(TROUSERS[i % TROUSERS.length]).toArray(look, 6);
    // Prints and colourways run through every pair before any repeats
    const print = i % PRINTS;
    const plain = i % 3 === 0;
    // Mamas match blouse and wrapper; the others wear one print with something plain
    const below = body === "mama" || (body === "lady" && plain);
    look[9] = plain && body !== "mama" ? -1 : print;
    look[10] = below ? print : -1;
    look[11] = 1 + (Math.floor(i / PRINTS) % (COLOURWAYS - 1));
    look[12] = 0.8 + (i % 5) * 0.14;
    // Kenneth keeps the original dye. The sculpted three use these for the badge and the shoes
    if (id === "kenneth") look.set([2, -1, 0, 1], 9);
    if (id === "naomi") look.set([0, 0], 9);
    if (id === "chioma") look.set([0, 1], 9);
    if (id === "victor") look.set([1, 2], 9);
    const walker: Walker = {
      x: at.x, z: at.z, id, heading, body, look, lift: 0, pace: 0, hidden: false, played: false, solid: true, busy: false, dancing: false, wave: 0, facing: null,
      speed: 0, asideX: 0, asideZ: 0, blocked: 0, block: null, posts: [],
      along: 0, way: 1, leg: 0, side: 0, phase: at.x * 1.3, gait: 0, size: 1, startled: 0, pose: newPose(), act: 0, drop: 0, plant: 1, trail: null, airborne: 0, tumble: null, seat: null, astray: false,
    };
    this.walkers.push(walker);
    return walker;
  }

  private follow(w: Walker, turn: number, lean = 0) {
    if (!w.block) return;
    const side = PATROL * 2;
    const d = ((w.along % (side * 4)) + side * 4) % (side * 4);
    const leg = Math.floor(d / side);
    const t = d - leg * side - PATROL;
    const [nx, nz] = OUTWARD[leg];
    const out = PATROL + w.side;
    const on = (t * out) / PATROL; // a wider or tighter loop, so corners stay joined up
    w.leg = leg;
    w.x = w.block.x + nx * out + nz * on;
    w.z = w.block.z + nz * out - nx * on;
    const want = Math.PI / 2 + (leg * Math.PI) / 2 + (w.way < 0 ? Math.PI : 0) - lean;
    w.heading += Math.atan2(Math.sin(want - w.heading), Math.cos(want - w.heading)) * turn;
  }

  update(dt: number, viewer: Point, threat: Point & { speed: number }, vehicles: readonly Box[]) {
    this.clock.value += dt;
    this.catchUp = 1 - Math.exp(-11 * dt);
    const about = this.walkers.filter((w) => !w.hidden && !w.tumble && !w.played && Math.hypot(w.x - viewer.x, w.z - viewer.z) < VIEW_M + 45);
    const near = vehicles.filter((v) => Math.hypot(v.x - viewer.x, v.z - viewer.z) < VIEW_M + 45);
    for (const w of this.walkers) {
      w.wave = Math.max(0, w.wave - dt);
      const far = Math.hypot(w.x - viewer.x, w.z - viewer.z);
      w.solid = !w.hidden && !w.tumble && !w.played;
      if (w.hidden || w.busy || w.played || far > VIEW_M + 40) continue;
      if (w.block) {
        const danger = Math.hypot(w.x - threat.x, w.z - threat.z);
        if (Math.abs(threat.speed) > 5 && danger < 4 + Math.abs(threat.speed) * 0.35) w.startled = 1.4;
        w.startled -= dt;
        const { side, pace } = this.plan(w, about, viewer, near, dt);
        w.speed += (pace * w.way - w.speed) * (1 - Math.exp(-6 * dt));
        const step = Math.max(-SIDESTEP * dt, Math.min(SIDESTEP * dt, (side - w.side) * (1 - Math.exp(-7 * dt))));
        w.side += step;
        w.along += w.speed * dt;
        w.phase += w.speed * w.way * dt * 3; // legs run backwards too
        w.gait = Math.min(1.25, Math.abs(w.speed) / 1.1);
        const lean = dt > 0 ? Math.atan2(step / dt, Math.max(1, Math.abs(w.speed))) * w.way : 0;
        this.follow(w, 1 - Math.exp(-5 * dt), lean);
        // Pushed off the path: drift back to it, no faster than a walk
        const off = Math.hypot(w.asideX, w.asideZ);
        const keep = off > 0 ? Math.max(0, 1 - Math.min(1 - Math.exp(-1.2 * dt), (1.6 * dt) / off)) : 0;
        w.asideX *= keep;
        w.asideZ *= keep;
        w.x += w.asideX;
        w.z += w.asideZ;
      } else {
        w.phase += dt * 6;
        w.gait = Math.max(0, w.gait - dt * 4);
        if (w.facing !== null) w.heading += Math.atan2(Math.sin(w.facing - w.heading), Math.cos(w.facing - w.heading)) * (1 - Math.exp(-6 * dt));
      }
    }
    this.keepApart(about, viewer, near);
  }

  /** Where on the pavement to walk next, and how fast: round whoever stands still, behind whoever is slower. */
  private plan(w: Walker, about: readonly Walker[], viewer: Point, vehicles: readonly Box[], dt: number) {
    const [nx, nz] = OUTWARD[w.leg];
    const lap = PATROL * 8;
    let pace = w.pace * (w.startled > 0 ? 2.6 : 1);
    let side = w.way * LANE_M;
    let followed = false;
    const goRound = (at: Point, room: number, person: boolean) => {
      const dx = at.x - w.x, dz = at.z - w.z;
      const ahead = (dx * nz - dz * nx) * w.way;
      const theirs = w.side + dx * nx + dz * nz;
      if (ahead > LOOK_AHEAD_M || ahead < -room || Math.abs(theirs) > SPREAD_M + room) return;
      let pass = theirs + (w.side >= theirs ? room : -room);
      if (Math.abs(pass) > SPREAD_M) pass = theirs + (w.side >= theirs ? -room : room);
      if (pass > theirs ? side < pass : side > pass) side = pass;
      // Not clear yet: wait for the sidestep to finish
      const clear = Math.abs(w.side - theirs);
      if (person && ahead > 0 && ahead < room + 0.3 && clear < room * 0.85) pace = Math.min(pace, ahead < room ? STEP_BACK * 0.7 : 0.15);
    };
    for (const post of w.posts) if (Math.abs(post.x - w.x) < 3 && Math.abs(post.z - w.z) < 3) goRound(post, POST_M, false);
    for (const o of about) {
      if (o === w || Math.abs(o.x - w.x) > 4 || Math.abs(o.z - w.z) > 4) continue;
      const behind = ((w.x - o.x) * nz - (w.z - o.z) * nx) * w.way;
      if (behind > 0 && behind < 1.3 && Math.hypot(w.x - o.x, w.z - o.z) < 1.3) followed = true;
      if (o.block !== w.block || o.way !== w.way) {
        goRound(o, BODY_M, !o.block);
        continue;
      }
      const lead = ((((o.along - w.along) * w.way) % lap) + lap) % lap;
      if (lead < 4) pace = Math.min(pace, lead < BODY_M ? 0 : Math.abs(o.speed) + (lead - BODY_M - 0.2) * 1.2);
    }
    goRound(viewer, BODY_M + 0.15, true);
    // Something big across the pavement: step back from it, then go round, by the road if need be
    let shut = false;
    for (const v of vehicles) {
      if (Math.abs(v.x - w.x) > 8 || Math.abs(v.z - w.z) > 8) continue;
      const dx = v.x - w.x, dz = v.z - w.z;
      const lengthways = Math.abs(Math.sin(v.heading) * nx + Math.cos(v.heading) * nz), sideways = Math.abs(Math.cos(v.heading) * nx - Math.sin(v.heading) * nz);
      const room = v.halfLength * lengthways + v.halfWidth * sideways + WALL_M + 0.25;
      const half = v.halfLength * sideways + v.halfWidth * lengthways;
      const theirs = w.side + dx * nx + dz * nz;
      const ahead = (dx * nz - dz * nx) * w.way;
      if (ahead - half > 1.6 || ahead < -half - 0.7 || Math.abs(side - theirs) > room) continue;
      const spot = { x: 0, z: 0 };
      const open = [theirs - room, theirs + room].filter((way) => {
        Object.assign(spot, { x: v.x + (way - theirs) * nx, z: v.z + (way - theirs) * nz });
        return way > -SPREAD_M && way < DETOUR_M && !this.solids.pushOut(spot, WALL_M) && !vehicles.some((o) => o !== v && boxDistance(spot, o) < 0.6);
      });
      if (open.length === 0) {
        shut = true;
        continue;
      }
      side = open.reduce((a, b) => (Math.abs(b - w.side) < Math.abs(a - w.side) ? b : a));
      const gap = ahead - half;
      if (gap > 0 && Math.abs(w.side - theirs) < room - 0.12) pace = gap < 0.75 ? STEP_BACK : Math.min(pace, 0.1);
    }
    // No way round at all: back off, then turn round
    w.blocked = shut ? w.blocked + dt : 0;
    if (shut) pace = STEP_BACK;
    if (w.blocked > 0.9) {
      w.way = w.way === 1 ? -1 : 1;
      w.blocked = 0;
    }
    w.astray = w.side > SPREAD_M + 0.8;
    const farthest = side > SPREAD_M ? DETOUR_M : SPREAD_M;
    return { side: Math.max(-SPREAD_M, Math.min(farthest, side)), pace: followed ? Math.max(0, pace) : pace };
  }

  /** The last word on where people are: whatever they planned, nobody shares a space with a person, a vehicle or a wall. */
  private keepApart(about: readonly Walker[], viewer: Point, vehicles: readonly Box[]) {
    let moved = true;
    const free = (w: Walker) => w.block !== null || w.busy;
    const push = (w: Walker, from: Point, room: number, share: number) => {
      const dx = w.x - from.x, dz = w.z - from.z;
      const d = Math.hypot(dx, dz);
      if (d >= room || d === 0) return;
      const by = (room - d) * share;
      shift(w, w.x + (dx / d) * by, w.z + (dz / d) * by);
    };
    const shift = (w: Walker, x: number, z: number) => {
      moved = true;
      w.asideX += x - w.x;
      w.asideZ += z - w.z;
      w.x = x;
      w.z = z;
    };
    const spot = { x: 0, z: 0 };
    // A push can close another gap, so go round a few times
    for (let round = 0; round < 4 && moved; round++) {
      moved = false;
      about.forEach((a, i) => {
        for (let k = i + 1; k < about.length; k++) {
          const b = about[k];
          const gapX = a.x - b.x, gapZ = a.z - b.z;
          if (gapX > TOUCH_M || gapX < -TOUCH_M || gapZ > TOUCH_M || gapZ < -TOUCH_M || (!free(a) && !free(b))) continue;
          const from = { x: a.x, z: a.z };
          if (free(a)) push(a, b, TOUCH_M, free(b) ? 0.5 : 1);
          if (free(b)) push(b, from, TOUCH_M, free(a) ? 0.5 : 1);
        }
        if (!free(a) && vehicles.length === 0) return;
        if (free(a)) push(a, viewer, TOUCH_M + 0.12, 1);
        // Hard things last: a wall never gives way
        Object.assign(spot, { x: a.x, z: a.z });
        let hit = false;
        for (const v of vehicles) if (Math.abs(v.x - a.x) < 4 && Math.abs(v.z - a.z) < 4) hit = leaveBox(spot, WALL_M, v) || hit;
        if (free(a)) hit = this.solids.pushOut(spot, WALL_M) || hit;
        if (hit && Math.hypot(spot.x - a.x, spot.z - a.z) > 1e-4) shift(a, spot.x, spot.z);
      });
    }
  }

  /** Hands somebody back to the pavement after a fight, from wherever they ended up. */
  rejoin(person: Person) {
    const w = this.walkers.find((other) => other === person);
    if (!w) return;
    w.busy = false;
    if (!w.block) return;
    const { x, z } = w;
    const rx = x - w.block.x, rz = z - w.block.z;
    const reach = OUTWARD.map(([nx, nz]) => rx * nx + rz * nz);
    const leg = reach.indexOf(Math.max(...reach));
    const [nx, nz] = OUTWARD[leg];
    const across = Math.max(-PATROL, Math.min(PATROL, rx * nz - rz * nx));
    w.along = leg * PATROL * 2 + PATROL + across;
    w.side = w.way * LANE_M;
    w.speed = 0;
    const { heading } = w;
    this.follow(w, 0);
    w.heading = heading;
    w.asideX = x - w.x;
    w.asideZ = z - w.z;
    w.x = x;
    w.z = z;
  }

  /** Fills the drawing buffers with whoever is in view. */
  draw(viewer: Point, camera: THREE.PerspectiveCamera) {
    this.frustum.setFromProjectionMatrix(this.view.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    for (const batch of this.batches) batch.count = 0;
    for (const w of this.walkers) {
      const far = Math.hypot(w.x - viewer.x, w.z - viewer.z);
      if ((w.hidden && !w.seat) || w.body === "poza" || far > VIEW_M || this.batches.length === 0) continue;
      this.sphere.center.set(w.x, 1.2, w.z);
      if (!this.frustum.intersectsSphere(this.sphere)) continue;
      this.place(w, far < this.closeUpM ? 0 : 1);
    }
    for (const { geometry, mesh, count } of this.batches) {
      geometry.instanceCount = count;
      mesh.visible = count > 0;
      if (count === 0) continue;
      for (const name of ["iPlace", "iTurn", "iMove", "iAct", ...POSES]) geometry.getAttribute(name).needsUpdate = true;
      const skin = geometry.getAttribute("iSkin");
      if (skin instanceof THREE.InterleavedBufferAttribute) skin.data.needsUpdate = true;
    }
  }

  private place(w: Walker, lod: 0 | 1) {
    const batch = this.batches.find((b) => b.body === w.body && b.lod === lod);
    if (!batch) return;
    const i = batch.count++;
    const { geometry } = batch;
    const hop = w.dancing ? Math.abs(Math.sin(w.phase)) * 0.14 : 0;
    const own = this.walkers.indexOf(w) * 1.7;
    const jumping = w.act === 0 && w.airborne > 0;
    const pose = jumping ? JUMP : w.pose;
    const act = jumping ? w.airborne : w.act;
    const loose = w.seat ?? w.tumble;
    const size = w.seat?.size ?? w.size;
    if (loose) {
      middle.copy(loose.at);
      turned.copy(loose.turn);
    } else {
      middle.set(w.x, groundHeight(w.x, w.z) + w.lift + hop + MIDDLE_M * w.size, w.z);
      turned.set(0, Math.sin(w.heading / 2), 0, Math.cos(w.heading / 2));
    }
    if (!w.seat) middle.y -= w.drop * w.size;
    geometry.getAttribute("iPlace").setXYZW(i, middle.x, middle.y, middle.z, own);
    geometry.getAttribute("iTurn").setXYZW(i, turned.x, turned.y, turned.z, turned.w);
    // Cloth is left behind by a moving body, and hangs down off a lying one
    w.trail ??= middle.clone();
    if (w.trail.distanceToSquared(middle) > 1) w.trail.copy(middle);
    w.trail.lerp(middle, this.catchUp);
    hang.copy(w.trail).sub(middle).multiplyScalar(0.9).clampLength(0, 0.16);
    hang.y -= 0.05;
    hang.applyQuaternion(turned.invert());
    geometry.getAttribute("iAct").setXYZW(i, act, pose[JOINT.head], hang.x, hang.z);
    if (act > 0) POSES.forEach((name, n) => geometry.getAttribute(name).setXYZW(i, pose[n * 4], pose[n * 4 + 1], pose[n * 4 + 2], pose[n * 4 + 3]));
    // Above 1, both arms go up
    const wave = w.dancing ? 1 + Math.abs(Math.sin(w.phase * 0.11 + w.x)) : Math.min(1, w.wave * 3);
    batch.geometry.getAttribute("iMove").setXYZW(i, w.phase, w.dancing ? 0.4 : w.gait, wave, size);
    const skin = batch.geometry.getAttribute("iSkin");
    if (skin instanceof THREE.InterleavedBufferAttribute) skin.data.array.set(w.look, i * LOOK);
  }

  get people(): readonly Person[] {
    return this.walkers;
  }

  /** Turns the lights-on cheer into waving near a place. */
  cheer(at: Point, reach: number) {
    for (const w of this.walkers) if (Math.hypot(w.x - at.x, w.z - at.z) < reach) w.wave = 4;
  }

  /** Fills the beach for the launch, or empties it. */
  party(from: number, there: boolean, dancing: boolean) {
    for (const w of this.walkers.slice(CAST_IDS.length + from, this.walkers.length - this.wanderers - this.riders.length)) {
      w.hidden = !there;
      w.dancing = dancing;
    }
  }

  /** Extra people, in the order they were passed in. */
  extra(index: number): Person {
    return this.walkers[CAST_IDS.length + index];
  }
}
