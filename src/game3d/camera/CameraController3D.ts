import { MathUtils, Mesh, PerspectiveCamera, Vector3, Vector4, type Material, type Object3D } from 'three';
import { logicalToWorldXZ, type Vec3World } from '../core/CoordinateMapper';
import { MAX_FRAME_SECONDS } from '../core/EngineLoop';
import { getTerrainHeight } from '../physics/TerrainHeight';
import type { CameraMode, Disposable } from '../types';

const { clamp, degToRad, euclideanModulo, lerp, smoothstep } = MathUtils;
const TAU = Math.PI * 2;
const PRESETS = {
  isometric3d: { fov: 42, pitch: 44, distance: 24, portrait: 29, min: 14, max: 38 },
  thirdPerson: { fov: 52, pitch: 24, distance: 13, portrait: 16, min: 8, max: 22 },
  tactical:    { fov: 40, pitch: 60, distance: 32, portrait: 36, min: 22, max: 48 },
} as const;

// The roof lines, not the colliders, determine what needs headroom. In particular
// the Cấm Địa approach faces south (yaw π), unlike the three northern façades.
const FACADES = [
  { ...logicalToWorldXZ(450, 420), height: 10.9 },
  { ...logicalToWorldXZ(1150, 420), height: 13.2 },
  { ...logicalToWorldXZ(2550, 660), height: 9 },
  { ...logicalToWorldXZ(750, 1180), height: 7.7 },
  { ...logicalToWorldXZ(1600, 1720), height: 12.6 },
];

function headroom(hero: Vec3World, sin: number, cos: number): number {
  let amount = 0;
  for (const facade of FACADES) {
    const dx = hero.x - facade.x, dz = hero.z - facade.z;
    const forward = dx * sin + dz * cos;
    if (forward <= 0 || forward > 24) continue;
    const side = Math.abs(dx * cos - dz * sin);
    const weight = smoothstep(forward, 0, 3.4) * (1 - smoothstep(forward, 10, 24)) *
      (1 - smoothstep(side, 6, 16));
    amount = Math.max(amount, weight * (facade.height - 4) / 9.2);
  }
  return amount;
}

// A camera-space window through foreground roofs and foliage, not a whole
// building disappearing. Dither the feather instead of sorting transparent
// meshes. Existing instancing, wind, lighting, portal shaders and shadows stay
// intact. No extra draws, render targets, material clones or CPU ray casts.
function enableCutaway(material: Material, hero: Vector4, aspect: { value: number }): void {
  const compile = material.onBeforeCompile;
  const key = material.customProgramCacheKey();
  material.customProgramCacheKey = () => key + ':wulin-cutaway-v1';
  material.onBeforeCompile = function (shader, renderer) {
    compile.call(this, shader, renderer);
    shader.uniforms.wulinHero = { value: hero };
    shader.uniforms.wulinAspect = aspect;
    shader.vertexShader = 'varying vec4 vWulinClip;\n' +
      shader.vertexShader.replace(/}\s*$/, 'vWulinClip = gl_Position;\n}');
    shader.fragmentShader = /* glsl */ `
      varying vec4 vWulinClip;
      uniform vec4 wulinHero;
      uniform float wulinAspect;
    ` + shader.fragmentShader.replace(/void\s+main\s*\(\s*(?:void)?\s*\)\s*\{/, /* glsl */ `
      void main() {
        if (vWulinClip.w < wulinHero.z - 0.35) {
          vec2 offset = vWulinClip.xy / vWulinClip.w - wulinHero.xy;
          offset.x *= wulinAspect;
          float radius = length(offset) / wulinHero.w;
          float grain = fract(52.982 * fract(dot(gl_FragCoord.xy, vec2(0.06711, 0.005837))));
          if (grain >= smoothstep(0.62, 1.0, radius)) discard;
        }`);
  };
}

/** Orbit yaw is measured from the north view (eye on +Z). This is NOT a
 * character's rotation.y: the view direction is (-sin(yaw), -cos(yaw)). */
export class CameraController3D implements Disposable {
  readonly camera: PerspectiveCamera;
  private currentMode: CameraMode;
  private portrait = false;
  private firstFrame = true;
  private azimuth = 0;
  private desiredYaw = 0;
  private pitch = 0;
  private lensShift = 0;
  private pitchOffset = 0;
  private distance = 0;
  private zoomDistance: number;
  private readonly aim = new Vector3();
  private readonly desiredAim = new Vector3();
  private readonly npc = new Vector3();
  private inDialogue = false;
  private shakeDuration = 0;
  private shakeRemaining = 0;
  private strength = 0;
  private readonly heroClip = new Vector4();
  private readonly aspect = { value: 1 };
  private readonly prepared = new WeakSet<Object3D | Material>();

  constructor(mode: CameraMode = 'isometric3d') {
    this.currentMode = mode;
    const preset = PRESETS[mode];
    this.camera = new PerspectiveCamera(preset.fov, 1, 0.5, 450);
    this.zoomDistance = preset.distance;
  }

  get mode(): CameraMode { return this.currentMode; }
  get yaw(): number { return this.azimuth; }

  resize(width: number, height: number): void {
    if (!(width > 0 && height > 0 && Number.isFinite(width / height))) return;
    const preset = PRESETS[this.mode];
    const portrait = width < height;
    if (this.portrait !== portrait) {
      // Preserve a deliberate zoom when a phone rotates.
      const ratio = preset.portrait / preset.distance;
      this.zoomDistance = clamp(this.zoomDistance * (portrait ? ratio : 1 / ratio), preset.min, preset.max);
      this.portrait = portrait;
    }
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
  }

  setMode(mode: CameraMode): void {
    if (mode === this.mode) return;
    this.currentMode = mode;
    this.pitchOffset = 0;
    const preset = PRESETS[mode];
    this.zoomDistance = this.portrait ? preset.portrait : preset.distance;
  }

  setYaw(radians: number, immediate = false): void {
    if (!Number.isFinite(radians)) return;
    this.desiredYaw = euclideanModulo(radians, TAU);
    if (immediate) this.azimuth = this.desiredYaw;
  }

  /** CSS pixel deltas, independent of the renderer pixel ratio. */
  orbit(dx: number, dy: number): void {
    if (!Number.isFinite(dx) || !Number.isFinite(dy)) return;
    this.setYaw(this.desiredYaw - dx * (this.portrait ? 0.011 : 0.006));
    const base = PRESETS[this.mode].pitch;
    this.pitchOffset = clamp(this.pitchOffset + dy * 0.18, 16 - base, 68 - base);
  }

  zoom(deltaPixels: number): void {
    if (!Number.isFinite(deltaPixels)) return;
    const preset = PRESETS[this.mode];
    this.zoomDistance = clamp(this.zoomDistance * Math.exp(deltaPixels * 0.00125), preset.min, preset.max);
  }

  /** Input is the NPC's world-space foot anchor, not a retained scene node. */
  setFocusTarget(target: Vec3World | null): void {
    this.inDialogue = !!target;
    if (target) this.npc.copy(target);
  }

  triggerShake(intensity: number, durationSeconds: number): void {
    if (!(intensity > 0 && durationSeconds > 0) || !Number.isFinite(durationSeconds)) return;
    if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    this.strength = Math.min(1, intensity);
    this.shakeRemaining = this.shakeDuration = durationSeconds;
  }

  update(dt: number, hero: Vec3World, snap = false): void {
    const delta = Number.isFinite(dt) ? clamp(dt, 0, MAX_FRAME_SECONDS) : 0;
    const follow = snap || this.firstFrame ? 1 : 1 - Math.exp(-8 * delta);
    this.firstFrame = false;
    const { camera, desiredAim, aim } = this;
    const preset = PRESETS[this.mode];
    const fov = lerp(camera.fov, preset.fov, follow);
    if (fov !== camera.fov) {
      camera.fov = Math.abs(preset.fov - fov) < 0.001 ? preset.fov : fov;
      camera.updateProjectionMatrix();
    }

    const yawDelta = this.desiredYaw - this.azimuth;
    const step = Math.atan2(Math.sin(yawDelta), Math.cos(yawDelta));
    this.azimuth = Math.abs(step) < 0.00001 || follow === 1 ? this.desiredYaw :
      euclideanModulo(this.azimuth + step * follow, TAU);
    const sin = Math.sin(this.yaw), cos = Math.cos(this.yaw);
    const tan = Math.tan(degToRad(camera.fov) * 0.5);
    const third = this.mode === 'thirdPerson';
    const def = this.portrait ? preset.portrait : preset.distance;
    // A close zoom is always user-controlled. Only assist an approach when
    // actually looking towards the façade, never rotate a moving player's axes.
    const arch = this.mode === 'tactical' ? 0 : headroom(hero, sin, cos) *
      clamp((this.zoomDistance - preset.min) / (def - preset.min), 0, 1) *
      (1 - smoothstep(Math.abs(this.pitchOffset), 1, 8));
    const ahead = (third ? 1.1 : 2.1) * arch;
    // A symmetric 52° lens pitched down 24° sees only 2° of sky. Shift
    // the third-person lens upward for the skyline, while preserving the
    // preset pitch, FOV and ray-pick projection. Blend back near a façade.
    const shift = third && !this.inDialogue ? lerp(this.portrait ? 0.34 : 0.47, 0.1, arch) : 0;
    if (this.lensShift !== shift) {
      this.lensShift = lerp(this.lensShift, shift, follow);
      if (Math.abs(shift - this.lensShift) < 0.0001) this.lensShift = shift;
      if (this.lensShift === 0) camera.clearViewOffset();
      else camera.setViewOffset(camera.aspect, 1, 0, -0.5 * this.lensShift, camera.aspect, 1);
    }
    const lift = third ? 1.35 + 3.85 * arch : 1.05 + 5.05 * arch;
    desiredAim.set(hero.x - sin * ahead, hero.y + lift, hero.z - cos * ahead);
    let angle = preset.pitch + this.pitchOffset - (third ? 6 : 14) * arch;
    let distance = this.zoomDistance + (third ? 6 : 4) * arch;
    if (this.inDialogue) {
      desiredAim.copy(this.npc).add(hero).multiplyScalar(0.5);
      desiredAim.y += 1.45;
      angle = Math.min(angle, 23);
      // Keep both figures in the frame, even in portrait at maximum approach.
      const dx = this.npc.x - hero.x, dz = this.npc.z - hero.z;
      const lateral = Math.abs(dx * cos - dz * sin) * 0.5;
      const depth = Math.abs(dx * sin + dz * cos) * 0.5;
      distance = Math.max(this.zoomDistance * 0.76, (lateral + 0.8) / (tan * camera.aspect * 0.85) + depth);
    }
    this.pitch = lerp(this.pitch, degToRad(clamp(angle, 16, 68)), follow);
    this.distance = lerp(this.distance, clamp(distance, preset.min, preset.max), follow);
    aim.lerp(desiredAim, follow);
    this.keepHeroInFrame(hero, sin, cos, tan);

    if (snap) this.shakeRemaining = 0;
    if (this.shakeRemaining > 0) {
      const trauma = this.strength * this.shakeRemaining / this.shakeDuration;
      const amount = 0.38 * trauma * trauma;
      // Bounded, time-sampled noise; avoid moving the unshaken follow target.
      const t = this.shakeDuration - this.shakeRemaining;
      desiredAim.copy(aim);
      desiredAim.x += amount * (Math.cos(t * 109) + 0.5 * Math.sin(t * 171));
      desiredAim.y += amount * (Math.sin(t * 127) + 0.5 * Math.cos(t * 213));
      this.shakeRemaining = Math.max(0, this.shakeRemaining - delta);
    } else {
      desiredAim.copy(aim);
    }

    const horizontal = this.distance * Math.cos(this.pitch);
    const eye = camera.position.set(desiredAim.x + sin * horizontal,
      desiredAim.y + this.distance * Math.sin(this.pitch), desiredAim.z + cos * horizontal);
    eye.y = Math.max(eye.y, getTerrainHeight(eye.x, eye.z) + 1.8);
    camera.lookAt(desiredAim);
    camera.updateMatrixWorld();
    this.heroClip.set(hero.x, hero.y + 1.12, hero.z, 1)
      .applyMatrix4(camera.matrixWorldInverse).applyMatrix4(camera.projectionMatrix);
    const depth = Math.max(0.01, this.heroClip.w);
    this.heroClip.set(this.heroClip.x / depth, this.heroClip.y / depth, depth, 2.5 / (depth * tan));
    this.aspect.value = camera.aspect;
  }

  /** Limit screen-space spring lag while sprinting toward the edge of a narrow
   * viewport. Translate parallel to the image plane, not along the orbit arm. */
  private keepHeroInFrame(hero: Vec3World, sin: number, cos: number, tan: number): void {
    const { aim, camera } = this;
    const dx = hero.x - aim.x, dy = hero.y - aim.y, dz = hero.z - aim.z;
    const up = Math.cos(this.pitch), tilt = Math.sin(this.pitch);
    // At extreme zoom a backpedal can outrun the spring and put the hero
    // right against the near plane. Shorten the trailing offset first.
    let forward = -dx * sin - dz * cos;
    const lag = Math.max(0, -this.distance * 0.17 - forward);
    aim.x += lag * sin;
    aim.z += lag * cos;
    forward += lag;
    const lateral = dx * cos - dz * sin;
    const vertical = dy * up + forward * tilt;
    const half = Math.max(1, (this.distance + forward * up - dy * tilt) * tan);
    const width = Math.max(0, half * camera.aspect * 0.84 - 0.65);
    const x = lateral - clamp(lateral, -width, width);
    const bottom = this.portrait ? 0.52 : 0.7;
    const y = vertical - clamp(vertical, half * (this.lensShift - bottom), half * (this.lensShift + 0.55));
    aim.x += x * cos - y * tilt * sin;
    aim.y += y * up;
    aim.z -= x * sin + y * tilt * cos;
  }

  /** Bind before the first render of a level. Weak membership means no
   * references to retired levels survive the unit swap. */
  updateOcclusion(landmarks: Object3D, foliage?: Object3D, terrain?: Object3D): void {
    this.bindRoot(landmarks);
    if (foliage) this.bindRoot(foliage);
    if (terrain && !this.prepared.has(terrain)) {
      this.prepared.add(terrain);
      // Only the grouped lamp posts can occlude the hero. Never cut the floor.
      const lamps = terrain.getObjectByName('Thạch đăng · đỉnh đồng');
      if (lamps) this.bindRoot(lamps);
    }
  }

  private bindRoot(root: Object3D): void {
    if (this.prepared.has(root)) return;
    this.prepared.add(root);
    root.traverse(object => {
      if (!(object instanceof Mesh) || Array.isArray(object.material)) return;
      const material: Material = object.material;
      if (this.prepared.has(material)) return;
      this.prepared.add(material);
      enableCutaway(material, this.heroClip, this.aspect);
      material.needsUpdate = true;
    });
  }

  dispose(): void {
    this.inDialogue = false;
    this.shakeRemaining = 0;
    this.heroClip.z = 0;
    this.camera.removeFromParent();
  }
}
