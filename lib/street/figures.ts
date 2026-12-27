import * as THREE from "three";
import { DOWNLOADS } from "./downloads";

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

/** Undoes `packed` in scripts/street-people.mjs: `count` groups of `stride` numbers, `bytes` wide each. */
function unpack<T extends Int16Array | Int8Array | Uint8Array>(from: Uint8Array, into: T, stride: number, bytes: 1 | 2) {
  const count = into.length / stride;
  for (let part = 0; part < stride; part++) {
    let value = 0;
    for (let i = 0; i < count; i++) {
      const at = part * count + i;
      const folded = bytes === 2 ? from[at] | (from[into.length + at] << 8) : from[at];
      value += (folded >>> 1) ^ -(folded & 1);
      into[i * stride + part] = value; // the array wraps it to its own width
      value = into[i * stride + part];
    }
  }
  return into;
}
function unpackIndex(from: Uint8Array, count: number) {
  const index = new Uint16Array(count);
  let next = 0;
  for (let i = 0; i < count; i++) {
    index[i] = next - (from[i] | (from[count + i] << 8));
    if (index[i] >= next) next = index[i] + 1;
  }
  return index;
}

/** Geometries with a `rig` attribute: region, first bone, second bone, weight of the second. */
export async function loadFigures(): Promise<Figures> {
  const response = await fetch(DOWNLOADS.people);
  if (!response.ok) throw new Error(`Could not load the people: ${response.status}`);
  return readFigures(await response.arrayBuffer());
}

export function readFigures(file: ArrayBuffer): Figures {
  const headerBytes = new DataView(file).getUint32(0, true);
  const entries: Entry[] = JSON.parse(new TextDecoder().decode(new Uint8Array(file, 4, headerBytes)));
  const body = new Uint8Array(file, 4 + headerBytes);
  return new Map(
    entries.map((e) => {
      const geometry = new THREE.BufferGeometry();
      const corners = e.vertices * 3;
      const position = Float32Array.from(unpack(body.subarray(e.position), new Int16Array(corners), 3, 2), (v) => (v / 32767) * REACH_M);
      const normal = Float32Array.from(unpack(body.subarray(e.normal), new Int8Array(corners), 3, 1), (v) => v / 127);
      geometry.setAttribute("position", new THREE.BufferAttribute(position, 3));
      geometry.setAttribute("normal", new THREE.BufferAttribute(normal, 3));
      geometry.setAttribute("rig", new THREE.BufferAttribute(unpack(body.subarray(e.rig), new Uint8Array(e.vertices * 4), 4, 1), 4));
      geometry.setIndex(new THREE.BufferAttribute(unpackIndex(body.subarray(e.index), e.indices), 1));
      return [`${e.name}${e.lod}`, geometry];
    })
  );
}
