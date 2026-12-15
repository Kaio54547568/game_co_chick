import {
  BufferAttribute, BufferGeometry, Color, DynamicDrawUsage, Points, ShaderMaterial, Vector4,
  type ColorRepresentation, type Vector3Like,
} from 'three';
import { ResourceTracker } from '../core/ResourceTracker';
import type { Disposable, QualityPresetConfig } from '../types';

const MAX_PARTICLES = 800;
type Budget = Pick<QualityPresetConfig, 'particleMultiplier'>;
const SPARK = 0, DUST = 1, MOTE = 2;

/**
 * One draw call. Only new emissions write attributes; the GPU evaluates
 * ballistic and spiral trajectories from spawn time. The backing store never
 * changes when quality switches; expired slots are clipped before rasterizing.
 */
export class ParticleSystem3D implements Disposable {
  private readonly resources = new ResourceTracker();
  private readonly time = { value: 0 };
  private readonly viewport = new Vector4();
  private readonly color = new Color();
  private readonly origin = attribute(3);
  private readonly velocity = attribute(3);
  private readonly birth = attribute(4); // time, life, downward acceleration, size in metres
  private readonly tint = attribute(4); // RGB (linear), effect kind
  private next = 0;
  private limit = MAX_PARTICLES;
  private disposed = false;
  private paused = false;
  readonly points: Points<BufferGeometry, ShaderMaterial>;

  constructor(quality?: Budget, private readonly random = Math.random) {
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', this.origin);
    geometry.setAttribute('aVelocity', this.velocity);
    geometry.setAttribute('aBirth', this.birth);
    geometry.setAttribute('aTint', this.tint);
    geometry.setDrawRange(0, 0);
    const material = new ShaderMaterial({
      name: 'Bụi kiếm', transparent: true, depthWrite: false, premultipliedAlpha: true,
      uniforms: { uTime: this.time, uHeight: { value: 720 } },
      vertexShader: /* glsl */ `
        attribute vec3 aVelocity;
        attribute vec4 aBirth, aTint;
        uniform float uTime, uHeight;
        varying vec4 vTint;
        varying float vLife;
        void main() {
          float age = max(.0, uTime - aBirth.x);
          vTint = aTint;
          if (age >= aBirth.y) {
            gl_Position = vec4(2., 2., 2., 1.);
            gl_PointSize = 1.;
            vLife = 0.;
            return;
          }
          float t = age / aBirth.y;
          vec3 p = position + aVelocity * age;
          p.y -= .5 * aBirth.z * age * age;
          if (aTint.a > 1.5) {
            float angle = 4.3*age + aVelocity.x*21.;
            p.xz += .24 * vec2(cos(angle),sin(angle));
          }
          bool dust = aTint.a > .5 && aTint.a < 1.5;
          float size = aBirth.w * (dust ? .5 + 1.7*t : 1. - .45*t);
          vec4 eye = modelViewMatrix * vec4(p, 1.);
          gl_Position = projectionMatrix * eye;
          gl_PointSize = clamp(.5 * size * uHeight * projectionMatrix[1][1] / max(1.,gl_Position.w), 1.5, 72.);
          vLife = (1. - t*t) * (dust ? smoothstep(.0,.2,t)*.31 : 1.);
        }`,
      fragmentShader: /* glsl */ `
        varying vec4 vTint;
        varying float vLife;
        void main() {
          vec2 p = gl_PointCoord*2. - 1.;
          float r = dot(p,p);
          float soft = 1.-smoothstep(.0,1.,r);
          bool dust = vTint.a > .5 && vTint.a < 1.5;
          float core = 1.-smoothstep(.0,.29,r);
          float alpha = vLife * soft;
          vec3 rgb = dust ? vTint.rgb : vTint.rgb*(.7+core*1.7)+vec3(.36,.23,.10)*core;
          gl_FragColor = vec4(rgb, alpha);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
          // Premultiplied normal blending: smoke occludes softly; sparks add light.
          gl_FragColor.rgb *= alpha;
          if (!dust) gl_FragColor.a = 0.;
        }`
    });
    this.points = this.resources.track(new Points(geometry, material));
    this.points.name = 'Kiếm khí · hạt';
    this.points.visible = false;
    this.points.frustumCulled = false; // moving points do not stay inside the spawn bounds
    this.points.raycast = () => {};
    this.points.onBeforeRender = renderer => {
      material.uniforms.uHeight.value = renderer.getCurrentViewport(this.viewport).w;
    };
    if (quality) this.setQuality(quality);
  }

  get capacity(): number { return this.limit; }
  get activeCount(): number {
    let live = 0;
    for (let i = 0; i < this.points.geometry.drawRange.count; i++) {
      if (this.birth.getX(i) + this.birth.getY(i) > this.time.value) live++;
    }
    return live;
  }

  setQuality({ particleMultiplier }: Budget): void {
    if (this.disposed || !Number.isFinite(particleMultiplier)) return;
    this.limit = Math.min(MAX_PARTICLES, Math.max(0, Math.round(MAX_PARTICLES * particleMultiplier)));
    const geometry = this.points.geometry;
    // Truncate instead of reallocating buffers. Growing cannot resurrect old slots.
    geometry.setDrawRange(0, Math.min(geometry.drawRange.count, this.limit));
    if (this.next >= this.limit) this.next = 0;
    this.points.visible = this.activeCount > 0;
  }

  setPaused(paused: boolean): void { this.paused = paused; }

  update(dt: number): void {
    if (this.disposed || this.paused || !this.points.visible || !Number.isFinite(dt) || dt <= 0) return;
    this.time.value += Math.min(dt, .05);
    if (this.activeCount === 0) this.clear();
  }

  clear(): void {
    this.next = this.time.value = 0;
    this.points.geometry.setDrawRange(0, 0);
    this.points.visible = false;
  }

  emitBurst(pos: Vector3Like, count: number, color: ColorRepresentation, speed = 5, gravity = 8, life = .66): void {
    if (this.disposed || this.paused || !(life > 0) || !Number.isFinite(life)
      || !Number.isFinite(speed) || !Number.isFinite(gravity)) return;
    this.color.set(color);
    const n = Math.min(this.limit, Math.floor(count));
    for (let i = 0; i < n; i++) {
      const direction = this.random() * Math.PI * 2;
      const vertical = this.random() * 1.62 - .62;
      const magnitude = speed * (.4 + this.random() * .6);
      const horizontal = magnitude * Math.sqrt(1 - vertical * vertical);
      this.spawn(pos, Math.cos(direction) * horizontal, magnitude * vertical, Math.sin(direction) * horizontal,
        life * (.68 + this.random() * .32), gravity, .065 + this.random() * .13, SPARK);
    }
  }

  emitFootstepDust(pos: Vector3Like): void {
    if (this.disposed || this.paused) return;
    this.color.setHex(0xdac9ad);
    const n = 3 + Math.floor(this.random() * 3);
    for (let i = 0; i < n; i++) {
      this.spawn(pos, this.random()-.5, .23 + this.random()*.38, this.random()-.5,
        .38 + this.random() * .29, .45, .22 + this.random()*.26, DUST);
    }
  }

  emitAmbientSwirl(pos: Vector3Like, color: ColorRepresentation = 0xffd878): void {
    if (this.disposed || this.paused) return;
    this.color.set(color);
    this.spawn(pos, this.random()*.36-.18, .51+this.random()*.73, this.random()*.36-.18,
      1.25 + this.random() * .9, -.08, .09 + this.random()*.1, MOTE);
  }

  private spawn(pos: Vector3Like, vx: number, vy: number, vz: number, life: number,
    gravity: number, size: number, kind: number): void {
    if (this.limit === 0) return;
    const i = this.next;
    this.next = (i + 1) % this.limit;
    this.origin.setXYZ(i, pos.x, pos.y, pos.z).needsUpdate = true;
    this.velocity.setXYZ(i, vx, vy, vz).needsUpdate = true;
    this.birth.setXYZW(i, this.time.value, life, gravity, size).needsUpdate = true;
    this.tint.setXYZW(i, this.color.r, this.color.g, this.color.b, kind).needsUpdate = true;
    const geometry = this.points.geometry;
    if (i >= geometry.drawRange.count) geometry.setDrawRange(0, i + 1);
    this.points.visible = true;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.clear();
    this.resources.disposeAll();
  }
}

function attribute(size: number): BufferAttribute {
  return new BufferAttribute(new Float32Array(MAX_PARTICLES * size), size).setUsage(DynamicDrawUsage);
}
