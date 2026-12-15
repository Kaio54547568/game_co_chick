import {
  AdditiveBlending, BufferGeometry, Color, DoubleSide, Float32BufferAttribute, Mesh,
  ShaderMaterial, type ColorRepresentation, type Vector3Like,
} from 'three';
import { ResourceTracker } from '../core/ResourceTracker';
import type { Disposable } from '../types';

/** A tapered, slightly twisted crescent in the XY plane facing the duel camera (+Z).
 * The local origin is the impact, not the centre of the arc. Rotate mesh.rotation.y
 * by PI for an enemy counter. A second strike reuses the same strip and uniforms.
 */
export class SlashRibbon3D implements Disposable {
  private readonly resources = new ResourceTracker();
  readonly mesh: Mesh<BufferGeometry, ShaderMaterial>;
  private elapsed = 0;
  private duration = .34;
  private disposed = false;

  constructor() {
    const geometry = new BufferGeometry();
    const vertices: number[] = [], uv: number[] = [], indices: number[] = [];
    const segments = 48;
    for (let i = 0; i <= segments; i++) {
      const u = i / segments;
      const theta = (0.5 - u) * 2.54;
      for (let j = 0; j < 2; j++) {
        const radius = 1.6 - (1 - j) * .46 * Math.sin(Math.PI * u);
        vertices.push(radius * Math.cos(theta) - 1.38, radius * Math.sin(theta), .38 * Math.sin(2 * theta));
        uv.push(u, j);
      }
      const n = i * 2;
      if (i < segments) indices.push(n, n + 1, n + 2, n + 2, n + 1, n + 3);
    }
    geometry.setAttribute('position', new Float32BufferAttribute(vertices, 3));
    geometry.setAttribute('uv', new Float32BufferAttribute(uv, 2));
    geometry.setIndex(indices);
    const material = new ShaderMaterial({
      name: 'Nguyệt trảm', transparent: true, depthWrite: false, side: DoubleSide, blending: AdditiveBlending,
      uniforms: { uProgress: { value: 0 }, uColor: { value: new Color('#6afaff') } },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform float uProgress;
        uniform vec3 uColor;
        varying vec2 vUv;
        void main() {
          float head = uProgress * 1.86;
          float wipe = smoothstep(.0,.075,head-vUv.x)*(1.-smoothstep(.46,.86,head-vUv.x));
          float blade = 1.-smoothstep(.01,.15,abs(vUv.y-.77));
          float silk = .34 + .66 * vUv.y;
          float gold = 1.-smoothstep(.0,.07,abs(vUv.y-.3));
          vec3 light = uColor*(.7 + 1.3*silk) + blade*vec3(1.5,1.35,.92) + gold*vec3(1.3,.66,.08);
          #ifdef TONE_MAPPING
            light = uColor*uColor*(.4+.53*silk) + blade*vec3(.8,.62,.42) + gold*vec3(.78,.39,.04);
          #endif
          float edge = smoothstep(.0,.25,vUv.y)*(1.-smoothstep(.85,1.,vUv.y));
          gl_FragColor = vec4(light, wipe * edge * silk);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    material.forceSinglePass = true;
    this.mesh = this.resources.track(new Mesh(geometry, material));
    this.mesh.name = 'Nguyệt trảm';
    this.mesh.renderOrder = 3;
    this.mesh.raycast = () => {};
    this.mesh.visible = false;
    this.mesh.rotation.z = -.37;
  }

  get active(): boolean { return this.mesh.visible; }

  play(position: Vector3Like, color: ColorRepresentation = '#6afaff', duration = .34, scale = 1): void {
    if (this.disposed) return;
    this.elapsed = 0;
    this.duration = Number.isFinite(duration) && duration > 0 ? duration : .34;
    this.mesh.position.copy(position);
    this.mesh.scale.setScalar(Number.isFinite(scale) && scale > 0 ? scale : 1);
    this.mesh.material.uniforms.uColor.value.set(color);
    this.mesh.material.uniforms.uProgress.value = 0;
    this.mesh.visible = true;
  }

  update(dt: number): void {
    if (!this.active || !Number.isFinite(dt) || dt <= 0) return;
    this.elapsed += Math.min(.05, dt);
    const fraction = Math.min(1, this.elapsed / this.duration);
    this.mesh.material.uniforms.uProgress.value = fraction;
    if (fraction >= 1) this.mesh.visible = false;
  }

  stop(): void {
    this.mesh.visible = false;
    this.mesh.material.uniforms.uProgress.value = 1;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.stop();
    this.resources.disposeAll();
  }
}
