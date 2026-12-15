import { BufferAttribute, BufferGeometry, Color, Mesh, Points, Scene, ShaderMaterial, SphereGeometry } from 'three';
import { ResourceTracker } from '../core/ResourceTracker';
import type { Disposable, UnitBiomePreset } from '../types';
import { createSkyDomeMaterial, createVfxClock, type VfxClock } from '../vfx/Shaders';

/** Infinite shell; the shader strips camera translation and projects to far depth.
 * Even the tactical camera can never fly through the sky. */
export class SkyDome3D implements Disposable {
  readonly mesh: Mesh<SphereGeometry, ShaderMaterial>;
  private readonly resources = new ResourceTracker();
  private readonly clock = createVfxClock();
  private readonly stars = starRiver(this.clock);
  private disposed = false;

  constructor(scene: Scene, biome: UnitBiomePreset) {
    const clouds = createSkyDomeMaterial(biome.skyTopColor, biome.skyHorizonColor,
      biome.skyBottomColor, biome.sunDirection, this.clock);
    this.mesh = new Mesh(new SphereGeometry(1, 12, 8), clouds);
    this.mesh.name = 'Vòm trời';
    // Draw last among opaque meshes: no wasted cloud shading underneath terrain.
    this.mesh.renderOrder = 10000;
    this.stars.renderOrder = -10000;
    for (const node of [this.mesh, this.stars]) {
      node.frustumCulled = false;
      node.raycast = () => {};
      scene.add(this.resources.track(node));
    }
    this.setBiome(biome);
  }

  setBiome(biome: UnitBiomePreset): void {
    if (this.disposed) return;
    const { uniforms } = this.mesh.material;
    uniforms.uTop.value.set(biome.skyTopColor);
    uniforms.uHorizon.value.set(biome.skyHorizonColor);
    uniforms.uBottom.value.set(biome.skyBottomColor);
    uniforms.uSunColor.value.set(biome.sunColor);
    uniforms.uSunDir.value.set(...biome.sunDirection).normalize();
    const finale = biome.unitId === 'g12-u10';
    this.stars.visible = finale || biome.unitId === 'g10-u03' || biome.unitId === 'g11-u03'
      || biome.unitId === 'g11-u10' || biome.unitId === 'g12-u06';
    this.stars.geometry.setDrawRange(0, finale ? 1024 : 512);
    this.stars.material.uniforms.uAccent.value.set(biome.accentEmissiveColor);
  }

  update(dt: number): void {
    if (!this.disposed && dt > 0 && Number.isFinite(dt)) this.clock.value += Math.min(.05, dt);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.resources.disposeAll();
  }
}

/** A low-cost hemisphere of fixed stars. In the finale a second stream traces
 * a sinuous golden Milky Way above the karst ridges. No extra daylight pass. */
function starRiver(clock: VfxClock) {
  const geometry = new BufferGeometry();
  const direction = new BufferAttribute(new Float32Array(1024 * 3), 3);
  for (let i = 0; i < 1024; i++) {
    const a = 2.399963 * i;
    const y = i < 512 ? .06 + .93 * (i / 512)
      : .34 + .15 * Math.sin(2 * a + .6) + .08 * Math.sin(i * 17.95);
    const r = Math.sqrt(1 - y * y);
    direction.setXYZ(i, Math.sin(a) * r, y, Math.cos(a) * r);
  }
  geometry.setAttribute('position', direction);
  const material = new ShaderMaterial({
    name: 'Ngân hà', transparent: true, depthWrite: false,
    uniforms: { uTime: clock, uAccent: { value: new Color() } },
    vertexShader: /* glsl */ `
      uniform float uTime;
      varying vec2 vStar;
      void main() {
        vec4 clip = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.);
        gl_Position = clip.xyww;
        float id = float(gl_VertexID);
        float size = fract(id * .731);
        float pulse = .72 + .28 * sin(uTime * (1. + size) + id);
        gl_PointSize = 1.5 + 3.0 * size * size;
        vStar = vec2(step(512., id), pulse * smoothstep(.06, .22, position.y));
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uAccent;
      varying vec2 vStar;
      void main() {
        vec2 p = gl_PointCoord * 2. - 1.;
        vec3 c = mix(vec3(.75,.86,1.), uAccent, vStar.x);
        gl_FragColor = vec4(1.8 * c, vStar.y * (1. - smoothstep(.0,.89,dot(p,p))));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  const stars = new Points(geometry, material);
  stars.name = 'Ngân hà';
  return stars;
}
