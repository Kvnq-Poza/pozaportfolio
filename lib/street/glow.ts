import * as THREE from "three";
import { FullScreenQuad } from "three/examples/jsm/postprocessing/Pass.js";

const SHRINK = 4; // the glow is a blur, so it is worked out on a much smaller picture
const VERTEX = "varying vec2 at; void main(){ at = uv; gl_Position = vec4(position.xy, 0., 1.); }";

const small = (mipmaps: boolean) =>
  new THREE.WebGLRenderTarget(4, 4, {
    type: THREE.HalfFloatType, depthBuffer: false, generateMipmaps: mipmaps,
    minFilter: mipmaps ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter,
  });

const blur = (source: THREE.Texture, bright: boolean) =>
  new THREE.ShaderMaterial({
    depthTest: false, depthWrite: false,
    uniforms: { source: { value: source }, along: { value: new THREE.Vector2() } },
    vertexShader: VERTEX,
    fragmentShader: `
      uniform sampler2D source; uniform vec2 along; varying vec2 at;
      vec3 take(float i){ vec3 c = texture2D(source, at + along * i).rgb; return ${bright ? "clamp(c - 1., 0., 6.)" : "c"}; }
      void main(){
        vec3 sum = take(0.) * .227;
        sum += (take(1.385) + take(-1.385)) * .316;
        sum += (take(3.231) + take(-3.231)) * .0703;
        gl_FragColor = vec4(sum, 1.);
      }`,
  });

/** Draws the scene, then a glow round anything brighter than white: two small blurs, widened with mipmaps. */
export class Glow {
  readonly target = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 2 });
  private readonly across = small(false);
  private readonly down = small(true);
  private readonly blurs = [
    { material: blur(this.target.texture, true), into: this.across },
    { material: blur(this.across.texture, false), into: this.down },
  ];
  private readonly finish = new THREE.ShaderMaterial({
    depthTest: false, depthWrite: false,
    uniforms: { scene: { value: this.target.texture }, glow: { value: this.down.texture }, strength: { value: 0 } },
    vertexShader: VERTEX,
    fragmentShader: `
      uniform sampler2D scene, glow; uniform float strength; varying vec2 at;
      void main(){
        vec3 c = texture2D(scene, at).rgb;
        if (strength > 0.) {
          c += strength * (textureLod(glow, at, 0.).rgb + textureLod(glow, at, 1.5).rgb + textureLod(glow, at, 3.).rgb + textureLod(glow, at, 4.2).rgb);
        }
        gl_FragColor = vec4(c, 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  private readonly quad = new FullScreenQuad();

  setSize(width: number, height: number) {
    const w = Math.max(1, Math.ceil(width / SHRINK));
    const h = Math.max(1, Math.ceil(height / SHRINK));
    this.target.setSize(width, height);
    this.across.setSize(w, h);
    this.down.setSize(w, h);
    this.blurs[0].material.uniforms.along.value.set(1 / w, 0);
    this.blurs[1].material.uniforms.along.value.set(0, 1 / h);
  }

  /** `strength` 0 skips the glow altogether. */
  render(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera, strength: number) {
    renderer.setRenderTarget(this.target);
    renderer.render(scene, camera);
    if (strength > 0) for (const { material, into } of this.blurs) this.draw(renderer, material, into);
    this.finish.uniforms.strength.value = strength;
    this.draw(renderer, this.finish, null);
  }

  private draw(renderer: THREE.WebGLRenderer, material: THREE.Material, into: THREE.WebGLRenderTarget | null) {
    this.quad.material = material;
    renderer.setRenderTarget(into);
    this.quad.render(renderer);
  }

  dispose() {
    for (const target of [this.target, this.across, this.down]) target.dispose();
    for (const { material } of this.blurs) material.dispose();
    this.finish.dispose();
    this.quad.dispose();
  }
}
