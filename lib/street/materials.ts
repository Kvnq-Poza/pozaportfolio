import * as THREE from "three";
import type { District } from "./map";
import type { Quality } from "./quality";

export type Surface =
  | "laterite" | "asphalt" | "pavers" | "plaster" | "blocks" | "zinc" | "wood"
  | "grass" | "sand" | "concrete" | "bark" | "paint" | "plain" | "glass";
/** Sheets with their own layout: faces choose a cell instead of tiling. */
export type SheetName = "windows" | "tower" | "cloth" | "signs";
export type MaterialKey = Surface | SheetName;

/** Size in metres that one repeat of each texture covers. */
export const TILE_M: Record<MaterialKey, number> = {
  laterite: 7, asphalt: 8, pavers: 2.6, plaster: 5, blocks: 2.2, zinc: 3.2, wood: 1.8,
  grass: 4, sand: 6, concrete: 5, bark: 1.4, paint: 3, plain: 1, glass: 1, windows: 1, tower: 18, cloth: 1, signs: 1,
};

/** Lights up with its district's power, so each district needs its own. The rest are shared by the whole city. */
export const lightsUp = (key: MaterialKey) => key === "windows" || key === "tower" || key === "signs";

/**
 * Makes the panes of the window sheet see-through. There is no room behind them, so each pixel of
 * glass follows its line of sight into an imaginary one: floor, walls, a sofa and a picture.
 */
function furnish(shader: THREE.WebGLProgramParametersWithUniforms) {
  shader.fragmentShader = `
    float glassy = 0.; float roomLight = 1.;
    vec3 roomBehind(vec2 at, vec3 ray, float number) {
      // The room is as wide and as high as the window's cell, and a bit deeper
      const float DEEP = 1.5;
      vec3 way = vec3(ray.xy, max(.05, ray.z));
      vec2 side = (step(0., way.xy) - at) / (way.xy + vec2(1e-4) * sign(way.xy + 1e-6));
      float far = min(DEEP / way.z, min(side.x, side.y));
      vec3 hit = vec3(at, 0.) + way * far;
      vec3 wall = mix(vec3(.42, .3, .17), vec3(.16, .3, .3), step(.5, fract(number * .618)));
      vec3 color = wall;
      if (side.y <= far + 1e-4) color = way.y < 0. ? vec3(.2, .1, .05) : vec3(.55);
      else if (side.x <= far + 1e-4) color = wall * .72;
      else {
        float sofa = step(hit.y, .3) * step(abs(hit.x - .5), .34);
        float picture = step(abs(hit.x - .5), .13) * step(abs(hit.y - .64), .1);
        color = mix(mix(color, vec3(.32, .07, .04), sofa), vec3(.6, .5, .28), picture);
      }
      return color * mix(1., .4, hit.z / DEEP);
    }
    ${shader.fragmentShader}`
    .replace("#include <map_fragment>", `#include <map_fragment>
      glassy = 1. - smoothstep(.02, .055, distance(sampledDiffuseColor.rgb, vec3(.0232, .0437, .0595)));
      if (glassy > .01) {
        vec2 cells = vMapUv * vec2(4., 2.);
        vec3 px = dFdx(-vViewPosition), py = dFdy(-vViewPosition);
        vec2 ux = dFdx(cells), uy = dFdy(cells);
        float det = ux.x * uy.y - ux.y * uy.x;
        vec3 across = (px * uy.y - py * ux.y) / det, up = (py * ux.x - px * uy.x) / det;
        vec3 ray = normalize(-vViewPosition);
        float size = length(across);
        vec3 inside = vec3(dot(ray, across) / dot(across, across), dot(ray, up) / dot(up, up), abs(dot(ray, normalize(cross(px, py)))) / size);
        vec3 room = roomBehind(fract(cells), inside, floor(cells.x) + floor(cells.y) * 4. + floor(vColor.r * 7.));
        roomLight = .35 + 2.2 * max(room.r, room.g);
        float glance = pow(1. - abs(dot(ray, normalize(cross(px, py)))), 3.);
        diffuseColor.rgb = mix(diffuseColor.rgb, mix(room * .62, vec3(.35, .5, .56), .12 + .6 * glance), glassy);
      }`)
    .replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\n totalEmissiveRadiance *= mix(1., roomLight, glassy);");
}

/** Every material on the street, plus the switch that lights a district's windows. */
export class Materials {
  private readonly loader: THREE.TextureLoader;
  private readonly cache = new Map<string, THREE.MeshLambertMaterial>();
  private readonly glow = new Map<District, THREE.MeshLambertMaterial[]>();

  constructor(
    manager: THREE.LoadingManager,
    private readonly signs: THREE.Texture,
    private readonly quality: Quality
  ) {
    this.loader = new THREE.TextureLoader(manager);
  }

  texture(name: string, color = true) {
    const texture = this.loader.load(`/street/tex/${name}.webp`);
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
    texture.anisotropy = this.quality.anisotropy;
    if (color) texture.colorSpace = THREE.SRGBColorSpace;
    return texture;
  }

  get(key: MaterialKey, district: District): THREE.MeshLambertMaterial {
    const lit = lightsUp(key);
    const id = lit ? `${key}:${district}` : key;
    const known = this.cache.get(id);
    if (known) return known;
    const material = new THREE.MeshLambertMaterial({ vertexColors: true });
    if (key === "signs") {
      material.map = this.signs;
      material.emissiveMap = this.signs;
    } else if (key === "windows" || key === "tower") {
      material.map = this.shared(key);
      material.emissiveMap = this.shared(`${key}-glow`);
    } else if (key === "cloth") {
      material.map = this.shared("cloth");
    } else if (key === "glass") {
      Object.assign(material, { transparent: true, opacity: 0.3, depthWrite: false });
    } else if (key !== "plain") {
      material.map = this.shared(key);
      if (this.quality.bumps) material.normalMap = this.shared(`${key}-n`, false);
    }
    if (key === "windows") material.onBeforeCompile = furnish;
    if (key === "tower") material.color.setScalar(0.7);
    if (lit) {
      material.emissive.set("#ffffff");
      material.emissiveIntensity = 0;
      this.glow.set(district, [...(this.glow.get(district) ?? []), material]);
    }
    this.cache.set(id, material);
    return material;
  }

  private readonly textures = new Map<string, THREE.Texture>();
  private shared(name: string, color = true) {
    const known = this.textures.get(name) ?? this.texture(name, color);
    this.textures.set(name, known);
    return known;
  }

  /** `power` 0 to 1, `night` 0 to 1. */
  light(district: District, power: number, night: number) {
    for (const material of this.glow.get(district) ?? []) {
      const strength = material.map === this.signs ? 0.55 : 1.5;
      material.emissiveIntensity = power * (0.12 + night * 0.88) * strength;
    }
  }
}
