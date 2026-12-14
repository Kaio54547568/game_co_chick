import { DirectionalLight, Fog, HemisphereLight, Scene, Vector3, type Vector3Like } from 'three';
import { QUALITY_PRESETS } from '../core/QualityManager';
import { ResourceTracker } from '../core/ResourceTracker';
import type { Disposable, QualityPresetConfig, UnitBiomePreset } from '../types';

const HALF_EXTENT = 32;
const LIGHT_DISTANCE = 72;
const UP = new Vector3(0, 1, 0);

/** Single shadow caster. The hemisphere and the rim keep silhouettes readable
 * on the shaded side of the gate, including at night and on low quality. */
export class LightingRig3D implements Disposable {
  readonly sun = new DirectionalLight();
  readonly fill = new HemisphereLight();
  readonly rim = new DirectionalLight();
  readonly fog = new Fog(0, 1, 2);
  private readonly resources = new ResourceTracker();
  private readonly previousFog: Scene['fog'];
  private readonly direction = new Vector3();
  private readonly right = new Vector3();
  private readonly up = new Vector3();
  private readonly focus = new Vector3();
  private disposed = false;

  constructor(private readonly scene: Scene, biome: UnitBiomePreset,
    quality: QualityPresetConfig = QUALITY_PRESETS.high) {
    this.sun.name = 'Nhật nguyệt';
    this.fill.name = 'Ánh trời';
    this.rim.name = 'Viền linh khí';
    this.previousFog = scene.fog;
    scene.fog = this.fog;
    const { shadow } = this.sun;
    Object.assign(shadow.camera, {
      left: -HALF_EXTENT, right: HALF_EXTENT, bottom: -HALF_EXTENT, top: HALF_EXTENT,
      near: 1, far: LIGHT_DISTANCE * 2,
    });
    shadow.camera.updateProjectionMatrix();
    shadow.intensity = .84;
    shadow.bias = -.00017;
    const nodes = [this.sun, this.sun.target, this.fill, this.rim, this.rim.target];
    scene.add(...this.resources.track(nodes));
    this.setBiome(biome);
    this.setQuality(quality);
  }

  setBiome(biome: UnitBiomePreset): void {
    if (this.disposed) return;
    this.direction.set(...biome.sunDirection).normalize();
    this.right.crossVectors(UP, this.direction).normalize();
    this.up.crossVectors(this.direction, this.right);
    this.sun.color.set(biome.sunColor);
    this.sun.intensity = biome.sunIntensity;
    this.fill.color.set(biome.hemiSkyColor);
    this.fill.groundColor.set(biome.hemiGroundColor);
    this.fill.intensity = biome.hemiIntensity;
    this.rim.position.set(-this.direction.x, .23, -this.direction.z);
    this.rim.color.set(biome.accentEmissiveColor).lerp(this.fill.color, .19);
    this.rim.intensity = biome.bloomStrength * 2.28;
    this.fog.color.set(biome.fogColor);
    this.fog.near = biome.fogNear;
    this.fog.far = biome.fogFar;
    this.update(this.focus);
  }

  setQuality({ shadowsEnabled, shadowMapSize }: QualityPresetConfig): void {
    if (this.disposed) return;
    const { shadow } = this.sun;
    if (!shadowsEnabled || shadow.mapSize.x !== shadowMapSize) {
      // Three r170 allocates on map === null, not on a mapSize change.
      shadow.dispose();
      shadow.map = shadow.mapPass = null;
    }
    this.sun.castShadow = shadowsEnabled;
    shadow.mapSize.setScalar(shadowMapSize);
    shadow.normalBias = .025 + HALF_EXTENT / shadowMapSize;
    shadow.needsUpdate = true;
    this.update(this.focus);
  }

  /** World-space focus. Snap in light-camera XY rather than world XZ, so
   * diagonal sunlight remains stable during sub-texel movement. */
  update(focus: Vector3Like): void {
    if (this.disposed) return;
    this.focus.copy(focus);
    const step = (2 * HALF_EXTENT) / this.sun.shadow.mapSize.x;
    const x = this.focus.dot(this.right);
    const y = this.focus.dot(this.up);
    const target = this.sun.target.position.copy(this.focus)
      .addScaledVector(this.right, Math.round(x / step) * step - x)
      .addScaledVector(this.up, Math.round(y / step) * step - y);
    this.sun.position.copy(target).addScaledVector(this.direction, LIGHT_DISTANCE);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    if (this.scene.fog === this.fog) this.scene.fog = this.previousFog;
    // DirectionalLight.dispose() owns its current render target.
    this.resources.disposeAll();
  }
}
