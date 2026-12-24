import * as THREE from "three";
import type { Point } from "./config";
import { windTime } from "./nature";

interface Moment {
  hour: number;
  zenith: string;
  horizon: string;
  sun: string;
  sunPower: number;
  /** Degrees above the horizon for the light that casts shadows. */
  height: number;
  ambient: string;
  bounce: string;
  ambientPower: number;
  night: number;
}

// The evening of the launch, from late afternoon until dark
const EVENING: Moment[] = [
  { hour: 16.8, zenith: "#2f7fb8", horizon: "#d8e2d2", sun: "#fff0d2", sunPower: 3.5, height: 40, ambient: "#cfe7f2", bounce: "#c08e68", ambientPower: 1.35, night: 0 },
  { hour: 18, zenith: "#3f78b0", horizon: "#f7c98c", sun: "#ffcb8a", sunPower: 3.4, height: 22, ambient: "#c3d3e6", bounce: "#b87d58", ambientPower: 1.15, night: 0.12 },
  { hour: 19, zenith: "#3c4a82", horizon: "#f2824f", sun: "#ff9355", sunPower: 2.3, height: 11, ambient: "#98a4cf", bounce: "#8a5a50", ambientPower: 0.95, night: 0.5 },
  { hour: 19.7, zenith: "#1a2450", horizon: "#8a5676", sun: "#a59ad8", sunPower: 0.9, height: 24, ambient: "#6d7cb8", bounce: "#4c4058", ambientPower: 0.85, night: 0.88 },
  { hour: 20.5, zenith: "#0b1230", horizon: "#33406e", sun: "#93aee8", sunPower: 0.95, height: 44, ambient: "#566aa8", bounce: "#39385a", ambientPower: 0.8, night: 1 },
];

const NOISE = `
  float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f);
    return mix(mix(hash(i), hash(i+vec2(1,0)), f.x), mix(hash(i+vec2(0,1)), hash(i+vec2(1,1)), f.x), f.y); }
  float fbm(vec2 p){ float s = 0., a = .5; for (int i = 0; i < 4; i++) { s += a*noise(p); p = p*2.03+7.; a *= .5; } return s; }`;

/** Sky, lagoon, sun and moon, and how they change through the evening. */
export class Atmosphere {
  readonly group = new THREE.Group();
  readonly fog = new THREE.Fog("#d8e2d2", 90, 560);
  night = 0;
  private hour = EVENING[0].hour;
  private readonly sun = new THREE.DirectionalLight();
  private readonly hemi = new THREE.HemisphereLight();
  private readonly toSun = new THREE.Vector3(-0.5, 0.5, 0.5);
  private readonly uniforms = {
    time: windTime,
    zenith: { value: new THREE.Color() },
    horizon: { value: new THREE.Color() },
    glow: { value: new THREE.Color() },
    sunDir: { value: this.toSun },
    night: { value: 0 },
  };
  private readonly dome: THREE.Mesh;

  constructor(shadowSize: number) {
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(shadowSize, shadowSize);
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.06;
    Object.assign(this.sun.shadow.camera, { left: -48, right: 48, top: 48, bottom: -48, near: 1, far: 260 });
    this.dome = new THREE.Mesh(
      new THREE.SphereGeometry(600, 32, 20),
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        depthWrite: false,
        fog: false,
        uniforms: this.uniforms,
        vertexShader: "varying vec3 dir; void main(){ dir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }",
        fragmentShader: `
          uniform float time, night; uniform vec3 zenith, horizon, glow, sunDir; varying vec3 dir;
          ${NOISE}
          void main(){
            vec3 d = normalize(dir);
            float up = max(d.y, 0.);
            vec3 c = mix(horizon, zenith, pow(smoothstep(0., .5, up), .6));
            float s = max(dot(d, normalize(sunDir)), 0.);
            c += glow * (pow(s, 6.) * .22 + pow(s, 60.) * .35) * (1. - night * .75);
            c += glow * smoothstep(.9992, .9996, s) * mix(3., 1.3, night);
            vec2 sheet = d.xz / (up + .16);
            float cloud = smoothstep(.5, .86, fbm(sheet * 1.15 + time * .008)) * smoothstep(.03, .25, up);
            vec3 lit = mix(horizon * 1.08 + glow * .12, zenith * 1.5, night * .8);
            c = mix(c, lit, cloud * mix(.72, .3, night));
            vec2 cell = floor(sheet * 42.);
            float star = step(.988, hash(cell)) * smoothstep(.42, .1, length(fract(sheet * 42.) - .5));
            c += star * night * night * (1. - cloud) * smoothstep(.05, .3, up) * (.6 + .4 * sin(time * 2. + hash(cell + 3.) * 40.));
            gl_FragColor = vec4(c, 1.);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }`,
      })
    );
    // Last, so only the sky and water that can be seen are worked out
    this.dome.renderOrder = 4;
    this.dome.frustumCulled = false;
    const water = new THREE.Mesh(
      new THREE.PlaneGeometry(1400, 1400).rotateX(-Math.PI / 2),
      new THREE.ShaderMaterial({
        uniforms: this.uniforms,
        vertexShader: "varying vec3 p; void main(){ p = (modelMatrix * vec4(position, 1.)).xyz; gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.); }",
        fragmentShader: `
          uniform float time, night; uniform vec3 zenith, horizon, glow, sunDir; varying vec3 p;
          ${NOISE}
          float swell(vec2 q){ return .62 * noise(q * .16 + time * .09) + .4 * noise(q * .42 - time * .13) + .22 * noise(q * .95 + time * .3) + .16 * noise(q * 1.9 + time * .8); }
          void main(){
            vec3 toEye = cameraPosition - p; float far = length(toEye); vec3 v = toEye / far;
            float e = .35, h = swell(p.xz), calm = exp(-far * .006);
            vec3 n = normalize(vec3((h - swell(p.xz + vec2(e, 0.))) * 1.5 * calm, 1., (h - swell(p.xz + vec2(0., e))) * 1.5 * calm));
            float fresnel = .04 + .96 * pow(1. - max(dot(n, v), 0.), 4.);
            vec3 r = reflect(-v, n);
            vec3 sky = mix(horizon, zenith, smoothstep(0., .6, max(r.y, 0.)));
            vec3 deep = mix(vec3(.03, .19, .21), vec3(.005, .02, .05), night);
            vec3 c = mix(deep + zenith * .08, sky, clamp(fresnel, 0., .85));
            c += glow * pow(max(dot(r, normalize(sunDir)), 0.), 180.) * 1.6;
            c = mix(c, horizon, smoothstep(180., 520., far));
            gl_FragColor = vec4(c, 1.);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }`,
      })
    );
    water.position.y = -1.6;
    water.renderOrder = 3;
    this.group.add(this.dome, water, this.sun, this.sun.target, this.hemi);
    this.apply();
  }

  setHour(hour: number, instantly = false) {
    this.goal = hour;
    if (instantly) this.hour = hour;
    this.apply();
  }
  private goal = this.hour;

  update(dt: number, focus: THREE.Vector3, eye: Point, shadows: boolean) {
    if (Math.abs(this.goal - this.hour) > 0.002) {
      this.hour += (this.goal - this.hour) * (1 - Math.exp(-0.5 * dt));
      this.apply();
    }
    this.dome.position.set(eye.x, 0, eye.z);
    if (!shadows) return;
    // Move in whole shadow texels, so shadow edges do not crawl as the camera moves
    const texel = 96 / this.sun.shadow.mapSize.x;
    this.sun.target.position.set(Math.round(focus.x / texel) * texel, 0, Math.round(focus.z / texel) * texel);
    this.sun.position.copy(this.sun.target.position).addScaledVector(this.toSun, 130);
  }

  private apply() {
    const next = Math.max(1, EVENING.findIndex((m) => m.hour >= this.hour));
    const a = EVENING[next - 1];
    const b = EVENING[next];
    const t = THREE.MathUtils.clamp((this.hour - a.hour) / (b.hour - a.hour), 0, 1);
    const mix = (x: string, y: string) => new THREE.Color(x).lerp(new THREE.Color(y), t);
    const between = (x: number, y: number) => x + (y - x) * t;
    this.night = between(a.night, b.night);
    this.uniforms.night.value = this.night;
    this.uniforms.zenith.value.copy(mix(a.zenith, b.zenith));
    this.uniforms.horizon.value.copy(mix(a.horizon, b.horizon));
    this.uniforms.glow.value.copy(mix(a.sun, b.sun));
    this.fog.color.copy(this.uniforms.horizon.value);
    this.sun.color.copy(this.uniforms.glow.value);
    this.sun.intensity = between(a.sunPower, b.sunPower);
    this.hemi.color.copy(mix(a.ambient, b.ambient));
    this.hemi.groundColor.copy(mix(a.bounce, b.bounce));
    this.hemi.intensity = between(a.ambientPower, b.ambientPower);
    const height = THREE.MathUtils.degToRad(between(a.height, b.height));
    this.toSun.set(-Math.cos(height) * 0.62, Math.sin(height), Math.cos(height) * 0.78).normalize();
  }
}
