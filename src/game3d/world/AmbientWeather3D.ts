import {
  BufferAttribute, BufferGeometry, Color, Points, Scene, ShaderMaterial, Vector3, Vector4, type Vector3Like,
} from 'three';
import { QUALITY_PRESETS } from '../core/QualityManager';
import { ResourceTracker } from '../core/ResourceTracker';
import type { Disposable, QualityPresetConfig, UnitBiomePreset, WeatherParticleKind } from '../types';
import { createVfxClock } from '../vfx/Shaders';

const CAPACITY = 240;
const kinds: Record<WeatherParticleKind, number> = {
  blossom_petals: 0, bamboo_leaves: 1, fireflies: 2, golden_dust: 3,
  embers: 4, rain_mist: 5, digital_glyphs: 6, ink_wisps: 7, lantern_sparks: 8,
};

/**
 * Persistent weather has a separate, fixed draw range so a combat burst cannot
 * evict it from the transient ParticleSystem3D pool. Uses the same VFX clock,
 * viewport scaling and linear/HDR output convention. All movement and wrapping
 * happens on the GPU; the CPU touches the seed buffer only when the unit changes.
 */
export class AmbientWeather3D implements Disposable {
  readonly points: Points<BufferGeometry, ShaderMaterial>;
  private readonly resources = new ResourceTracker();
  private readonly clock = createVfxClock();
  private readonly focus = new Vector3();
  private readonly viewport = new Vector4();
  private readonly seeds = new BufferAttribute(new Float32Array(CAPACITY * 3), 3);
  private density = 0;
  private multiplier = 1;
  private disposed = false;

  constructor(scene: Scene, biome: UnitBiomePreset, quality: QualityPresetConfig = QUALITY_PRESETS.high) {
    const geometry = new BufferGeometry().setAttribute('position', this.seeds);
    const material = new ShaderMaterial({
      name: 'Khí trời', transparent: true, depthWrite: false, premultipliedAlpha: true,
      uniforms: {
        uTime: this.clock, uFocus: { value: this.focus }, uHeight: { value: 720 },
        uKind: { value: 0 }, uTint: { value: new Color() },
      },
      vertexShader, fragmentShader,
    });
    this.points = this.resources.track(new Points(geometry, material));
    this.points.frustumCulled = false;
    this.points.raycast = () => {};
    this.points.onBeforeRender = renderer => {
      material.uniforms.uHeight.value = renderer.getCurrentViewport(this.viewport).w;
    };
    this.setBiome(biome);
    this.setQuality(quality);
    scene.add(this.points);
  }

  setBiome(biome: UnitBiomePreset): void {
    if (this.disposed) return;
    const kind = biome.weatherKind;
    this.points.name = 'Khí trời · ' + kind;
    const uniforms = this.points.material.uniforms;
    uniforms.uKind.value = kinds[kind];
    uniforms.uTint.value.set(kind === 'bamboo_leaves' ? biome.foliageSecondaryColor : biome.accentEmissiveColor);
    let seed = 1;
    for (const c of biome.unitId) seed = (Math.imul(seed, 31) + c.charCodeAt(0)) >>> 0;
    const random = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    for (let i = 0; i < CAPACITY; i++) this.seeds.setXYZ(i, random(), random(), random());
    this.seeds.needsUpdate = true;
    this.density = biome.weatherDensity;
    this.applyBudget();
  }

  setQuality({ particleMultiplier }: QualityPresetConfig): void {
    if (this.disposed || !Number.isFinite(particleMultiplier)) return;
    this.multiplier = Math.max(0, Math.min(1, particleMultiplier));
    this.applyBudget();
  }

  private applyBudget(): void {
    const count = Math.min(CAPACITY, Math.round(this.density * this.multiplier));
    this.points.geometry.setDrawRange(0, count);
    this.points.visible = count > 0;
  }

  update(dt: number, focus?: Vector3Like): void {
    if (this.disposed) return;
    if (focus) this.focus.copy(focus);
    if (dt > 0 && Number.isFinite(dt)) this.clock.value += Math.min(.05, dt);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.resources.disposeAll();
  }
}

const vertexShader = /* glsl */ `
  uniform float uTime, uHeight;
  uniform vec3 uFocus;
  uniform int uKind;
  varying vec3 vParticle; // rotation, intensity, individual phase
  void main() {
    float seed = fract(position.x * 23. + position.y * 31.);
    float t = uTime * (.71 + seed * .44);
    float phase = 6.283185 * position.z;
    float a = t * 1.4 + phase;
    float size = .19, lift = .65, height = 8., alpha = 1.;
    vec2 drift = vec2(.33*t + .47*sin(a), .67*cos(a*.74));
    if (uKind == 0 || uKind == 1) { // petals or bamboo, rolling as they fall
      lift = -.83;
      size = uKind == 0 ? .23 : .34;
      drift += vec2(.73*t, .48*sin(a*.85));
    } else if (uKind == 2) { // insects stay near the ground
      height = 3.7;
      size = .29;
      lift = .14;
      drift += 1.12 * vec2(cos(a),sin(a*.69));
      alpha = .52 + .48*sin(2.2*a);
    } else if (uKind == 3) { // motes in a shaft of sunlight
      size = .135;
      lift = .28;
      alpha = .65 + .31*sin(a);
    } else if (uKind == 4) { // cinders in turbulent air
      size = .22;
      lift = 1.58;
      drift.x += t * .68;
    } else if (uKind == 5) { // driven rain
      lift = -9.6;
      size = .61;
      drift = vec2(t*1.9, -.27*t);
    } else if (uKind == 6) { // rising data seals
      lift = .83;
      size = .37;
      drift *= .23;
      alpha = .68 + .25*sin(a*2.);
    } else if (uKind == 7) { // smoke ribbons circling twin qi currents
      size = .86;
      lift = .49;
      drift = 1.6 * vec2(cos(a*.64),sin(a*.64));
      a = a*.64;
    } else { // sparks from lanterns
      size = .18;
      lift = 1.13;
      alpha = .64 + .29*cos(a*3.);
    }
    float altitude = fract(position.y + t*lift/height);
    float y = .16 + altitude * height;
    if (uKind == 2) y += .19*sin(a);
    // Wrap outside the visible circle. Particles stay fixed in world space
    // while walking through them, rather than sliding along with the player.
    vec2 delta = mod(36.*position.xz + drift - uFocus.xz + 18., 36.) - 18.;
    alpha *= 1. - smoothstep(14.,18.,length(delta));
    alpha *= smoothstep(.0,.11,altitude) * (1. - smoothstep(.85,1.,altitude));
    vec3 world = vec3(delta.x, y, delta.y) + uFocus;
    vec4 eye = viewMatrix * vec4(world, 1.);
    gl_Position = projectionMatrix * eye;
    alpha *= smoothstep(1.5,4.2,-eye.z);
    float h = .5 * uHeight * projectionMatrix[1][1] / max(1.,gl_Position.w);
    gl_PointSize = clamp(h * size * (.63 + .65*seed), 1.6, 72.);
    vParticle = vec3(a, alpha, seed);
  }
`;

const fragmentShader = /* glsl */ `
  uniform int uKind;
  uniform vec3 uTint;
  varying vec3 vParticle;
  void main() {
    vec2 p = gl_PointCoord * 2. - 1.;
    float a = vParticle.x, seed = vParticle.z;
    vec2 q = mat2(cos(a),-sin(a),sin(a),cos(a)) * p;
    float r = dot(p,p);
    float glow = 1. - smoothstep(.0,1.,r);
    float core = 1. - smoothstep(.0,.16,r);
    vec3 pigment = uTint;
    float coverage = glow;
    float absorb = 0.;
    if (uKind == 0 || uKind == 1) {
      float width = uKind == 0 ? .59 : .29;
      float bend = .16*sin(3.*q.y+a);
      float d = abs(q.x + bend) / (width*(.8+.2*sin(a*2.))) + q.y*q.y*1.23;
      if (uKind == 0) d += .21 * (1.-smoothstep(.0,.16,abs(q.x))) * step(.47,q.y);
      coverage = 1. - smoothstep(.72,1.,d);
      absorb = 1.;
      pigment = mix(uTint, vec3(1.,.95,.81), uKind == 0 ? .58+.26*seed : .12*seed);
      pigment *= .64 + .3*seed + .24*q.y;
    } else if (uKind == 5) {
      // Soft mist fringes against the mountains and a silver centre line.
      float streak = abs(p.x + p.y*.19);
      coverage = .32*(1.-smoothstep(.03,.12,streak))*glow + .035*glow;
      pigment = vec3(.64,.86,1.);
      absorb = .7;
    } else if (uKind == 6) {
      // Diamond talisman with a floating stroke, not a font/atlas lookup.
      float edge = abs(abs(p.x) + abs(p.y)*.75 - .59);
      float stroke = max(abs(p.x),abs(p.y)-.19);
      if (seed < .5) stroke = min(stroke,max(abs(p.y),abs(p.x)-.16));
      float seal = 1. - smoothstep(.035,.139,min(edge,stroke));
      coverage = .22*glow + .77*seal;
      pigment = uTint*(1.05+seal) + vec3(.15)*core;
    } else if (uKind == 7) {
      float curl = q.x + .35*sin(q.y*3.7+a);
      float ribbon = 1. - smoothstep(.0,.43,abs(curl));
      float filigree = 1. - smoothstep(.0,.1,abs(curl-.12));
      coverage = glow*(.45*ribbon+.32*filigree);
      pigment = mix(vec3(.021,.01,.056), uTint*1.7, filigree);
      absorb = 1. - .8*filigree;
    } else {
      if (uKind == 4) coverage *= 1.-smoothstep(.03,.57,abs(q.x));
      pigment = uTint*(.64+core*1.7) + vec3(.62,.48,.21)*core;
      coverage *= .66;
    }
    float alpha = vParticle.y*coverage;
    gl_FragColor = vec4(pigment, alpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    // Additive for light; premultiplied normal for leaves, rain and dark ink.
    gl_FragColor.rgb *= alpha;
    gl_FragColor.a *= absorb;
  }
`;
