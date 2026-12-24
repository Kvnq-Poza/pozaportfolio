import * as THREE from "three";
import { STAGE } from "./blocks";
import { seeded } from "./buildings";
import type { Point } from "./config";
import { PARTY_POST } from "./story";

const BULBS = ["#ffc24d", "#ff7a4a", "#4fe0cf", "#ff86c2"];
const BEAMS = ["#ffb637", "#39d6c4", "#ff6a4d", "#f58ad0", "#ffe08a", "#5fb8ff"];
const BULBS_PER_STRING = 22;

/** Where the launch crowd stands: a loose arc in front of the stage. */
export const PARTY_SPOTS: (Point & { heading: number })[] = (() => {
  const random = seeded(12);
  return Array.from({ length: 34 }, (_, i) => {
    const row = Math.floor(i / 9);
    const x = STAGE.x + 1.6 + ((i % 9) - 4) * 2.5 + (random() - 0.5) * 1.3;
    const z = STAGE.z - 4.6 - row * 2.3 + (random() - 0.5);
    return { x, z, heading: Math.atan2(STAGE.x - x, STAGE.z + 6 - z) };
  }).filter((p) => [{ x: 251, z: 90 }, ...Object.values(PARTY_POST)].every((c) => Math.hypot(p.x - c.x, p.z - c.z) > 1.8)); // leave room round the cast
})();

/** Coloured light at the front of the stage, lent by the street lamps when nobody else needs them. */
export const STAGE_WASH = [
  { x: STAGE.x - 6, z: STAGE.z - 5, color: "#ffb35c" },
  { x: STAGE.x + 7, z: STAGE.z - 5, color: "#5fd8ff" },
];

/** Stage lighting and bulbs strung over the beach. Dark until the launch. */
export class Party {
  readonly group = new THREE.Group();
  private readonly beams: THREE.Mesh[] = [];
  private readonly bulbs: THREE.InstancedMesh;
  private readonly color = new THREE.Color();
  private power = -1;

  constructor() {
    const beam = new THREE.CylinderGeometry(0.12, 1.7, 15, 20, 1, true).translate(0, -7.5, 0);
    BEAMS.forEach((color, i) => {
      const mesh = new THREE.Mesh(
        beam,
        new THREE.ShaderMaterial({
          transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
          uniforms: { color: { value: new THREE.Color(color) }, power: { value: 0 } },
          vertexShader: "varying float h; void main(){ h = -position.y / 15.; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }",
          fragmentShader: "uniform vec3 color; uniform float power; varying float h; void main(){ gl_FragColor = vec4(color, pow(1. - h, 1.4) * .42 * power); }",
        })
      );
      mesh.position.set(STAGE.x - 8.5 + i * 3.4, 8.2, STAGE.z + (i % 2 ? 0 : 7));
      this.beams.push(mesh);
      this.group.add(mesh);
    });

    // Strings run from the truss out to poles on the sand
    const strings: [THREE.Vector3, THREE.Vector3][] = [];
    const wood = new THREE.MeshLambertMaterial({ color: "#6d5a48" });
    const pole = new THREE.CylinderGeometry(0.08, 0.11, 5.4, 7).translate(0, 2.7, 0);
    for (const side of [-1, 1]) for (const [dx, dz] of [[17, -4], [15, -15], [5, -21]]) {
      const top = new THREE.Vector3(STAGE.x + side * dx, 5.3, STAGE.z + dz);
      strings.push([new THREE.Vector3(STAGE.x + side * 10, 8.2, STAGE.z), top]);
      const mesh = new THREE.Mesh(pole, wood);
      mesh.position.set(top.x, 0, top.z);
      mesh.castShadow = true;
      this.group.add(mesh);
    }
    this.bulbs = new THREE.InstancedMesh(new THREE.SphereGeometry(0.11, 8, 6), new THREE.MeshBasicMaterial(), strings.length * BULBS_PER_STRING);
    const place = new THREE.Matrix4();
    const wire: THREE.Vector3[] = [];
    strings.forEach(([a, b], s) => {
      const at = (t: number) => a.clone().lerp(b, t).setY(a.y + (b.y - a.y) * t - Math.sin(t * Math.PI) * 1.5);
      for (let i = 0; i < BULBS_PER_STRING; i++) {
        this.bulbs.setMatrixAt(s * BULBS_PER_STRING + i, place.setPosition(at((i + 0.5) / BULBS_PER_STRING)));
        wire.push(at(i / BULBS_PER_STRING), at((i + 1) / BULBS_PER_STRING));
      }
    });
    this.group.add(
      this.bulbs,
      new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(wire), new THREE.LineBasicMaterial({ color: "#1d1a19" }))
    );
    this.update(0, 0);
  }

  update(clock: number, power: number) {
    if (power !== this.power) {
      this.power = power;
      for (let i = 0; i < this.bulbs.count; i++) {
        this.bulbs.setColorAt(i, this.color.set(BULBS[i % BULBS.length]).multiplyScalar(0.12 + power * 2.2));
      }
      if (this.bulbs.instanceColor) this.bulbs.instanceColor.needsUpdate = true;
    }
    this.beams.forEach((beam, i) => {
      beam.visible = power > 0;
      if (beam.material instanceof THREE.ShaderMaterial) beam.material.uniforms.power.value = power;
      beam.rotation.set(0.5 + Math.sin(clock * 0.9 + i) * 0.28, 0, Math.sin(clock * 0.7 + i * 1.9) * 0.42);
    });
  }
}
