import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { LOOKS, type LookId } from "./config";
import { DOWNLOADS } from "./downloads";
import { Motion, type Movement } from "./motion";

const SCALE = 1.45; // makes him about 2.4 m tall, big head included

// Base pieces each wardrobe category replaces
const BASE_PARTS: Record<string, string[]> = {
  hair: ["Hair"],
  beard: ["Beard"],
  top: ["Hoodie", "Pocket_seams", "Stitching", "Zip_tape", "Drawstrings", "Metal"],
  bot: ["Shorts", "Shorts_seams"],
  shoe: ["Shoes"],
};
const FITTED_HATS = ["hat-cap", "hat-beanie", "hat-bucket"];
const SHADOW_PARTS = /^(Head|Hair|Hoodie|Shorts|Legs|Shoes|Hands)$/;
const TINY_PARTS = /^(Teeth|Teeth_lower|Tongue|Lash_[LR]|Stitching|Pocket_seams|Shorts_seams|Nails)$/;
const TINY_M = 5; // too small to make out from further than this

export type Clip =
  | "ArmsCrossed" | "Relaxed" | "Wave" | "ThumbsUp" | "Flex"
  | "Shrug" | "Clap" | "Dance";
const LOOPING: Clip[] = ["ArmsCrossed", "Relaxed", "Dance"];

// GLTFLoader suffixes repeated names (the Head bone and the Head mesh)
const plainName = (name: string) => name.replace(/_\d+$/, "");

const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);

export class Avatar {
  readonly group = new THREE.Group();
  private readonly mixer: THREE.AnimationMixer;
  private readonly actions = new Map<string, THREE.AnimationAction>();
  private readonly bones = new Map<string, THREE.Bone>();
  private readonly baseMeshes = new Map<string, THREE.Mesh>();
  private readonly pieces = new Map<string, Promise<THREE.SkinnedMesh[]>>();
  private readonly lids: THREE.Mesh[] = [];
  private readonly tiny: THREE.Mesh[] = [];
  readonly motion: Motion;
  /** Gets a new piece ready to draw, so the first frame wearing it does not stall. */
  warm: (meshes: THREE.Mesh[]) => Promise<void> = async () => undefined;
  private readonly rigRoot: THREE.Object3D;
  private current: Clip = "Relaxed";
  private lookJob = 0;
  private blinkAt = 2;
  private clock = 0;

  static async load(onProgress: (share: number) => void) {
    const gltf = await loader.loadAsync(DOWNLOADS.poza, (e) => {
      if (e.lengthComputable) onProgress(e.loaded / e.total);
    });
    return new Avatar(gltf.scene, gltf.animations);
  }

  private constructor(scene: THREE.Object3D, clips: THREE.AnimationClip[]) {
    scene.scale.setScalar(SCALE);
    this.group.add(scene);
    let rigRoot: THREE.Object3D = scene;
    scene.traverse((o) => {
      const name = plainName(o.name);
      if (o instanceof THREE.Bone) this.bones.set(name, o);
      if (!(o instanceof THREE.Mesh)) return;
      cheapen(o);
      this.baseMeshes.set(name, o);
      o.frustumCulled = false;
      o.castShadow = SHADOW_PARTS.test(name);
      o.receiveShadow = !/Eyeball|Teeth|Lash|Lid|Mouth|Head/.test(name);
      if (TINY_PARTS.test(name)) this.tiny.push(o);
      if (o.morphTargetDictionary && "blink" in o.morphTargetDictionary) this.lids.push(o);
      if (o instanceof THREE.SkinnedMesh && o.parent) rigRoot = o.parent;
    });
    this.rigRoot = rigRoot;
    this.mixer = new THREE.AnimationMixer(scene);
    clips.forEach((clip) => this.actions.set(clip.name, this.mixer.clipAction(clip)));
    this.mixer.addEventListener("finished", () => this.play("Relaxed"));
    this.actions.get(this.current)?.play();
    this.mixer.update(0);
    this.motion = new Motion(this.bones, this.group);
  }

  get clip() {
    return this.current;
  }

  play(name: Clip, { fade = 0.22, speed = 1, repeat = 1 } = {}) {
    const next = this.actions.get(name);
    if (!next) return;
    next.timeScale = speed;
    if (name === this.current && next.isRunning() && LOOPING.includes(name)) return;
    const previous = this.actions.get(this.current);
    next.reset();
    next.setLoop(THREE.LoopRepeat, LOOPING.includes(name) ? Infinity : repeat);
    next.clampWhenFinished = true;
    if (previous && previous !== next) {
      previous.fadeOut(fade);
      next.fadeIn(fade);
    }
    next.play();
    this.current = name;
  }

  update(dt: number, move: Movement, eyeM: number) {
    // Layers, because `visible` belongs to the outfit
    for (const mesh of this.tiny) mesh.layers.mask = eyeM < TINY_M ? 1 : 0;
    this.clock += dt;
    this.motion.restore();
    this.mixer.update(dt);
    this.motion.update(dt, move);

    let blink = 0;
    if (this.clock > this.blinkAt) {
      const t = (this.clock - this.blinkAt) / 0.17;
      if (t > 1) this.blinkAt = this.clock + 1.8 + Math.random() * 3.4;
      else blink = Math.sin(t * Math.PI);
    }
    for (const lid of this.lids) setMorph(lid, "blink", blink);
  }

  /** Swaps the outfit once every piece has loaded. Rejects if one fails. */
  async wear(id: LookId) {
    const job = ++this.lookJob;
    const wear = LOOKS.find((look) => look.id === id)?.wear ?? [];
    await Promise.all(wear.map((piece) => this.piece(piece)));
    if (job !== this.lookJob) return;

    for (const [piece, meshes] of this.pieces) {
      const visible = wear.includes(piece);
      void meshes.then((list) => list.forEach((m) => (m.visible = visible)), () => undefined);
    }
    const slot = (prefix: string) => wear.find((piece) => piece.startsWith(`${prefix}-`));
    for (const [prefix, names] of Object.entries(BASE_PARTS)) {
      for (const name of names) {
        const mesh = this.baseMeshes.get(name);
        if (mesh) mesh.visible = !slot(prefix);
      }
    }
    const top = slot("top");
    const longSleeves = !top || top === "top-varsity";
    const tee = this.baseMeshes.get("Tee");
    if (tee) tee.visible = longSleeves;
    const fittedHat = wear.some((piece) => FITTED_HATS.includes(piece));
    this.group.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      setMorph(o, "hat", fittedHat ? 1 : 0);
      setMorph(o, "sleeve", longSleeves ? 1 : 0);
      setMorph(o, "hood", top ? 0 : 1);
    });
  }

  /** Fetches outfits ahead of time, one piece after another, so changing is instant. A piece that fails is tried again when it is worn. */
  async prepare(ids: readonly LookId[], signal: AbortSignal) {
    for (const id of ids) for (const piece of LOOKS.find((look) => look.id === id)?.wear ?? []) {
      if (signal.aborted) return;
      await this.piece(piece).catch(() => undefined);
    }
  }

  private piece(id: string) {
    const known = this.pieces.get(id);
    if (known) return known;
    const loading = this.loadPiece(id);
    this.pieces.set(id, loading);
    loading.catch(() => this.pieces.delete(id));
    return loading;
  }

  /** Each piece ships with its own copy of the skeleton: re-hang it on his. */
  private async loadPiece(id: string) {
    const gltf = await loader.loadAsync(`/street/wear/${id}.glb`);
    const meshes: THREE.SkinnedMesh[] = [];
    gltf.scene.traverse((o) => {
      if (o instanceof THREE.SkinnedMesh) meshes.push(o);
    });
    for (const mesh of meshes) {
      cheapen(mesh);
      const bones = mesh.skeleton.bones.map((bone) => this.bones.get(plainName(bone.name)) ?? bone);
      mesh.removeFromParent();
      mesh.position.set(0, 0, 0);
      mesh.quaternion.identity();
      mesh.scale.setScalar(1);
      this.rigRoot.add(mesh);
      mesh.bind(new THREE.Skeleton(bones, mesh.skeleton.boneInverses), new THREE.Matrix4());
      mesh.frustumCulled = false;
      mesh.visible = false;
      mesh.castShadow = /^(top|bot|shoe|hair|hat)-|pack/.test(id);
      mesh.receiveShadow = /^(top|bot|shoe)-|pack/.test(id);
    }
    await this.warm(meshes);
    return meshes;
  }
}

/** The fabric sheen in the model costs far more per pixel than it shows at this size, and every variation needs its own shader. */
function cheapen(mesh: THREE.Mesh) {
  const plain = (material: THREE.Material) => {
    if (!(material instanceof THREE.MeshPhysicalMaterial)) return material;
    const standard = new THREE.MeshStandardMaterial();
    // Only what both kinds have: the physical one's own copy() expects more
    THREE.MeshStandardMaterial.prototype.copy.call(standard, material);
    standard.defines = { STANDARD: "" };
    return standard;
  };
  mesh.material = Array.isArray(mesh.material) ? mesh.material.map(plain) : plain(mesh.material);
}

function setMorph(mesh: THREE.Mesh, name: string, value: number) {
  const index = mesh.morphTargetDictionary?.[name];
  if (index !== undefined && mesh.morphTargetInfluences) mesh.morphTargetInfluences[index] = value;
}
