import * as THREE from "three";

/** Models sculpted by scripts/street-people.mjs. */
export type FigureName = "man" | "mama" | "elder" | "lady" | "naomi" | "chioma" | "victor" | "goat" | "goatLeg";

interface Entry {
  name: FigureName;
  /** 0 for close up, 1 for the distance. */
  lod: 0 | 1;
  vertices: number;
  indices: number;
  // Byte offsets
  position: number;
  normal: number;
  rig: number;
  index: number;
}

/** What each `rig.x` value is painted as. */
export const REGION = { skin: 0, top: 1, bottom: 2, hair: 3, shoe: 4, white: 5, dark: 6, lips: 7, gold: 8, wrap: 9 };
const REACH_M = 3; // positions are stored as fractions of this

export type Figures = Map<`${FigureName}${0 | 1}`, THREE.BufferGeometry>;

/** Geometries with a `rig` attribute: region, first bone, second bone, weight of the second. */
export async function loadFigures(): Promise<Figures> {
  const response = await fetch("/street/people.bin");
  if (!response.ok) throw new Error(`Could not load the people: ${response.status}`);
  const file = await response.arrayBuffer();
  const headerBytes = new DataView(file).getUint32(0, true);
  const entries: Entry[] = JSON.parse(new TextDecoder().decode(new Uint8Array(file, 4, headerBytes)));
  const start = 4 + headerBytes;
  return new Map(
    entries.map((e) => {
      const geometry = new THREE.BufferGeometry();
      const position = Float32Array.from(new Int16Array(file, start + e.position, e.vertices * 3), (v) => (v / 32767) * REACH_M);
      const normal = Float32Array.from(new Int8Array(file, start + e.normal, e.vertices * 3), (v) => v / 127);
      geometry.setAttribute("position", new THREE.BufferAttribute(position, 3));
      geometry.setAttribute("normal", new THREE.BufferAttribute(normal, 3));
      geometry.setAttribute("rig", new THREE.BufferAttribute(new Uint8Array(file, start + e.rig, e.vertices * 4), 4));
      geometry.setIndex(new THREE.BufferAttribute(new Uint16Array(file, start + e.index, e.indices), 1));
      return [`${e.name}${e.lod}`, geometry];
    })
  );
}
