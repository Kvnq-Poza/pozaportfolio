import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { seeded } from "./buildings";
import type { Point } from "./config";
import { BEACH, BLOCKS, BLOCK_HALF, BRIDGE_ROAD, ISLAND, MAINLAND, ROADS } from "./map";
import type { Materials } from "./materials";

export interface Spot extends Point {
  /** Scale. */
  s: number;
}
export interface Planting {
  trees: Spot[];
  palms: Spot[];
  shrubs: Spot[];
}

/** Shared clock for everything that moves in the wind. */
export const windTime = { value: 0 };

function leafy(materials: Materials, texture: string) {
  const map = materials.texture(texture);
  map.wrapS = map.wrapT = THREE.ClampToEdgeWrapping;
  const material = new THREE.MeshLambertMaterial({ map, alphaTest: 0.45, side: THREE.DoubleSide });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.windTime = windTime;
    shader.vertexShader = `uniform float windTime;\n${shader.vertexShader}`.replace(
      "#include <begin_vertex>",
      `#include <begin_vertex>
       #ifdef USE_INSTANCING
         float gust = windTime * 1.7 + instanceMatrix[3].x * .35 + instanceMatrix[3].z * .21;
         transformed.x += sin(gust + position.y * .6) * .022 * position.y;
         transformed.z += cos(gust * .8 + position.x) * .015 * position.y;
       #endif`
    );
  };
  return material;
}

function palmFronds() {
  const fronds: THREE.BufferGeometry[] = [];
  for (let n = 0; n < 13; n++) {
    const length = 3.9 - (n % 3) * 0.4;
    const frond = new THREE.PlaneGeometry(1.35, length, 2, 7).translate(0, length / 2, 0);
    const p = frond.getAttribute("position");
    const lift = 0.75 - (n % 3) * 0.42;
    for (let i = 0; i < p.count; i++) {
      const t = p.getY(i) / length;
      const angle = lift - t * 1.75; // arches over and droops
      const reach = t * length * 0.92;
      p.setXYZ(i, p.getX(i), Math.sin(angle) * reach * 0.62 + 0.35 * t - Math.abs(p.getX(i)) * 0.3, Math.cos(angle * 0.7) * reach);
    }
    frond.rotateY((n / 13) * Math.PI * 2 + n * 0.4);
    fronds.push(frond);
  }
  const merged = mergeGeometries(fronds).translate(0.62, 6.2, 0);
  merged.computeVertexNormals();
  return merged;
}

function palmTrunk() {
  const path = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, -0.2, 0), new THREE.Vector3(0.08, 2, 0), new THREE.Vector3(0.3, 4.2, 0), new THREE.Vector3(0.62, 6.25, 0),
  ]);
  const trunk = new THREE.TubeGeometry(path, 12, 0.21, 9);
  const uv = trunk.getAttribute("uv");
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getY(i) * 2, uv.getX(i) * 5);
  return trunk;
}

function crown(cards: number, rx: number, ry: number, y: number, size: number, seed: number) {
  const random = seeded(seed);
  const parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < cards; i++) {
    const a = i * 2.399963; // golden angle: an even spread
    const t = 1 - (i / (cards - 1)) * 1.7;
    const ring = Math.sqrt(Math.max(0, 1 - t * t));
    const out = new THREE.Vector3(Math.cos(a) * ring, t, Math.sin(a) * ring);
    const card = new THREE.PlaneGeometry(size, size);
    const tilt = out.clone().add(new THREE.Vector3(random() - 0.5, random() - 0.5, random() - 0.5).multiplyScalar(0.9)).normalize();
    card.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), tilt));
    card.translate(out.x * rx, y + out.y * ry, out.z * rx);
    // Light the card as part of a round crown, not as a flat plane
    const p = card.getAttribute("position");
    const n = card.getAttribute("normal");
    for (let k = 0; k < p.count; k++) {
      const v = new THREE.Vector3(p.getX(k) / rx, (p.getY(k) - y) / ry + 0.25, p.getZ(k) / rx).normalize();
      n.setXYZ(k, v.x, v.y, v.z);
    }
    parts.push(card);
  }
  return mergeGeometries(parts);
}

function treeTrunk() {
  const parts = [new THREE.CylinderGeometry(0.2, 0.36, 3.2, 9).translate(0, 1.5, 0)];
  for (let i = 0; i < 4; i++) {
    parts.push(new THREE.CylinderGeometry(0.07, 0.15, 2.3, 6).translate(0, 1.1, 0).rotateZ(0.75).rotateY(i * 1.6).translate(0, 2.6, 0));
  }
  return mergeGeometries(parts);
}

function scatter(geometry: THREE.BufferGeometry, material: THREE.Material, spots: Spot[], y: number, shadow: boolean) {
  const mesh = new THREE.InstancedMesh(geometry, material, spots.length);
  const o = new THREE.Object3D();
  const color = new THREE.Color();
  spots.forEach((spot, i) => {
    const turn = (spot.x * 7.3 + spot.z * 3.1) % 6.283;
    o.position.set(spot.x, y, spot.z);
    o.rotation.set(0, turn, 0);
    o.scale.setScalar(spot.s);
    o.updateMatrix();
    mesh.setMatrixAt(i, o.matrix);
    mesh.setColorAt(i, color.setHSL(0.16 + (Math.abs(turn) % 1) * 0.05, 0.25, 0.82 + (Math.abs(turn * 3) % 1) * 0.14));
  });
  mesh.castShadow = shadow;
  mesh.receiveShadow = true;
  return mesh;
}

/** Loose ground: clear of roads and buildings. */
function wild(x: number, z: number, margin: number) {
  if (BLOCKS.some((b) => Math.abs(x - b.x) < BLOCK_HALF && Math.abs(z - b.z) < BLOCK_HALF)) return false;
  return ![...ROADS, BRIDGE_ROAD].some((r) => {
    const across = r.axis === "x" ? z : x;
    const along = r.axis === "x" ? x : z;
    return Math.abs(across - r.at) < margin && along > r.from - margin && along < r.to + margin;
  });
}

export function buildPlants(planting: Planting, materials: Materials, grass: number) {
  const group = new THREE.Group();
  const random = seeded(7);
  for (const [area, count] of [[MAINLAND, 95], [ISLAND, 34]] as const) {
    for (let i = 0; i < count; i++) {
      const spot = { x: area.x + (random() * 2 - 1) * (area.hw - 4), z: area.z + (random() * 2 - 1) * (area.hd - 4), s: 0.85 + random() * 0.5 };
      if (!wild(spot.x, spot.z, 11) || (area === ISLAND && spot.z > BEACH.z - BEACH.hd)) continue;
      (random() > 0.45 ? planting.palms : planting.trees).push(spot);
    }
  }
  const tufts: Spot[] = [];
  for (let i = 0; i < 5200 * grass; i++) {
    const area = i % 4 ? MAINLAND : ISLAND;
    const x = area.x + (random() * 2 - 1) * (area.hw - 1);
    const z = area.z + (random() * 2 - 1) * (area.hd - 1);
    if (wild(x, z, 6.4) && !(area === ISLAND && z > 78)) tufts.push({ x, z, s: 0.5 + random() * 0.8 });
  }
  const bark = materials.get("bark", "home").clone();
  bark.vertexColors = false;
  const leaves = leafy(materials, "foliage");
  const tuft = mergeGeometries([0, 1.05, 2.1].map((a) => new THREE.PlaneGeometry(1, 0.8).translate(0, 0.38, 0).rotateY(a)));
  group.add(
    scatter(palmTrunk(), bark, planting.palms, 0, true),
    scatter(palmFronds(), leafy(materials, "frond"), planting.palms, 0, true),
    scatter(treeTrunk(), bark, planting.trees, 0, true),
    scatter(crown(38, 2.5, 1.8, 5, 2.7, 3), leaves, planting.trees, 0, true),
    scatter(crown(14, 0.7, 0.6, 0.7, 1.2, 9), leaves, planting.shrubs, 0.14, true),
    scatter(tuft, leafy(materials, "tuft"), tufts, 0, false)
  );
  return group;
}
