import { describe, expect, it, vi } from 'vitest';
import { Fog, Scene, Vector3, WebGLRenderTarget } from 'three';
import { ALL_LEVEL_CONFIGS } from '../../src/game/levels/levelConfig';
import { QUALITY_PRESETS } from '../../src/game3d/core/QualityManager';
import { ResourceTracker } from '../../src/game3d/core/ResourceTracker';
import { AmbientWeather3D } from '../../src/game3d/world/AmbientWeather3D';
import { BIOME_CATALOG, BiomeCatalog, getBiomePreset } from '../../src/game3d/world/BiomeCatalog';
import { LightingRig3D } from '../../src/game3d/world/LightingRig3D';
import { SkyDome3D } from '../../src/game3d/world/SkyDome3D';

const { low, medium, high } = QUALITY_PRESETS;

// Independent curriculum order, Doc 03 §3. Catch swapped lessons even when a
// mapping still returns a valid-looking biome.
const expected = [
  'courtyard_dawn/golden_dust', 'eco_forest/bamboo_leaves', 'lantern_festival/lantern_sparks',
  'courtyard_dawn/blossom_petals', 'cyber_wuxia/digital_glyphs', 'autumn_scholar/blossom_petals',
  'ancient_heritage/golden_dust', 'cyber_wuxia/digital_glyphs', 'misty_mountain/rain_mist', 'eco_forest/fireflies',

  'courtyard_dawn/blossom_petals', 'autumn_scholar/bamboo_leaves', 'cyber_wuxia/digital_glyphs',
  'lantern_festival/lantern_sparks', 'crimson_dusk/embers', 'ancient_heritage/golden_dust',
  'autumn_scholar/golden_dust', 'misty_mountain/bamboo_leaves', 'obsidian_sanctum/rain_mist',
  'eco_forest/fireflies',

  'ancient_heritage/golden_dust', 'lantern_festival/lantern_sparks', 'eco_forest/blossom_petals',
  'crimson_dusk/embers', 'autumn_scholar/golden_dust', 'cyber_wuxia/digital_glyphs',
  'obsidian_sanctum/ink_wisps', 'misty_mountain/fireflies', 'courtyard_dawn/bamboo_leaves',
  'obsidian_sanctum/ink_wisps',
];

describe('Biomes and weather', () => {
  it('assigns an authored, non-fallback climate and a valid palette to all 30 lessons', () => {
    const units = Object.keys(ALL_LEVEL_CONFIGS).sort();
    expect(units).toHaveLength(30);
    expect(Object.keys(BIOME_CATALOG).sort()).toEqual(units);
    const skylines = new Set<string>();
    units.forEach((id, i) => {
      const b = getBiomePreset(id);
      expect(BiomeCatalog.getBiome(id)).toBe(b);
      expect(b.unitId).toBe(ALL_LEVEL_CONFIGS[id].unitId);
      expect(b.family + '/' + b.weatherKind).toBe(expected[i]);
      expect(Object.isFrozen(b) && Object.isFrozen(b.sunDirection)).toBe(true);
      skylines.add([b.skyTopColor, b.skyHorizonColor, b.fogColor].join('/'));
      for (const color of [b.skyTopColor, b.skyHorizonColor, b.skyBottomColor, b.sunColor, b.hemiSkyColor,
        b.hemiGroundColor, b.fogColor, b.groundTint, b.plazaStoneTint, b.foliagePrimaryColor,
        b.foliageSecondaryColor, b.accentEmissiveColor]) expect(color).toMatch(/^#[\da-f]{6}$/i);
      expect(b.fogNear).toBeGreaterThan(0);
      expect(b.fogFar).toBeGreaterThan(b.fogNear);
      expect(b.sunDirection.every(Number.isFinite)).toBe(true);
      expect(b.sunDirection[1]).toBeGreaterThan(0);
      expect(b.sunIntensity).toBeGreaterThan(0);
      expect(b.hemiIntensity).toBeGreaterThan(0);
      expect(b.groundRoughness).toBeGreaterThan(0);
      expect(b.groundRoughness).toBeLessThanOrEqual(1);
      expect(Number.isInteger(b.weatherDensity)).toBe(true);
      expect(b.weatherDensity).toBeGreaterThanOrEqual(60);
      expect(b.weatherDensity).toBeLessThanOrEqual(240);
      expect(b.bloomStrength).toBeGreaterThan(0);
      expect(b.bloomStrength).toBeLessThanOrEqual(1);
    });
    expect(skylines.size).toBe(30);
    for (const invalid of ['g12-u11', 'toString', '__proto__']) {
      expect(() => getBiomePreset(invalid)).toThrow(RangeError);
    }
  });

  it('snaps the shadow footprint in light space, releases old targets and preserves the scene fog', () => {
    const scene = new Scene();
    const prior = scene.fog = new Fog('#eeeeee', 1, 25);
    const lights = new LightingRig3D(scene, getBiomePreset('g11-u06'), high);
    const { sun } = lights;
    expect(sun.castShadow).toBe(true);
    expect(sun.shadow.mapSize.toArray()).toEqual([2048, 2048]);
    expect(sun.shadow.camera.left).toBe(-32);
    expect(sun.shadow.camera.right).toBe(32);
    const focus = new Vector3(-57.4, .08, -22.4);
    lights.update(focus);
    scene.updateMatrixWorld(true);
    sun.shadow.updateMatrices(sun);
    const origin = new Vector3().applyMatrix4(sun.shadow.matrix);
    for (const uv of [origin.x, origin.y]) expect(uv * 2048).toBeCloseTo(Math.round(uv * 2048), 7);
    expect(sun.target.position.distanceTo(focus)).toBeLessThan(64 / 2048);
    const first = sun.shadow.map = new WebGLRenderTarget(2048, 2048);
    const disposeFirst = vi.spyOn(first, 'dispose');
    lights.setQuality(medium);
    expect(disposeFirst).toHaveBeenCalledTimes(1);
    expect(sun.shadow.map).toBeNull();
    expect(sun.shadow.mapSize.toArray()).toEqual([1024, 1024]);
    lights.setQuality(low);
    expect(sun.castShadow).toBe(false);
    expect(sun.shadow.mapSize.x).toBe(512);
    lights.setQuality(high);
    const last = sun.shadow.map = new WebGLRenderTarget(2048, 2048);
    const disposeLast = vi.spyOn(last, 'dispose');
    lights.dispose();
    lights.dispose();
    expect(disposeLast).toHaveBeenCalledTimes(1);
    expect(scene.fog).toBe(prior);
    expect(scene.children).toHaveLength(0);
  });

  it('keeps the dome, shadow key, fog, particle budget and clamped clocks in sync for all lessons', () => {
    const scene = new Scene();
    const resources = new ResourceTracker();
    const dawn = getBiomePreset('g10-u01');
    const sky = resources.track(new SkyDome3D(scene, dawn));
    const lights = resources.track(new LightingRig3D(scene, dawn));
    const weather = resources.track(new AmbientWeather3D(scene, dawn));
    const { geometry, material } = weather.points;
    const attr = geometry.getAttribute('position');
    const initial = attr.array.slice();
    const disposeSky = vi.spyOn(sky.mesh.geometry, 'dispose');
    const disposeWeather = vi.spyOn(material, 'dispose');
    const anchor = new Vector3(6, .5, 12);
    for (const b of Object.values(BIOME_CATALOG)) {
      sky.setBiome(b);
      lights.setBiome(b);
      weather.setBiome(b);
      expect(scene.fog).toBe(lights.fog);
      expect(lights.fog.near).toBe(b.fogNear);
      expect(lights.fog.far).toBe(b.fogFar);
      expect('#' + lights.fog.color.getHexString()).toBe(b.fogColor);
      const uniforms = sky.mesh.material.uniforms;
      expect('#' + uniforms.uHorizon.value.getHexString()).toBe(b.skyHorizonColor);
      expect(uniforms.uSunDir.value.dot(lights.sun.position.clone().normalize())).toBeCloseTo(1);
      for (const quality of [low, medium, high]) {
        weather.setQuality(quality);
        expect(geometry.drawRange.count).toBe(Math.round(b.weatherDensity * quality.particleMultiplier));
        expect(geometry.getAttribute('position')).toBe(attr);
      }
      for (const dt of [1, 0, -.1, Number.NaN]) {
        sky.update(dt);
        weather.update(dt, anchor);
      }
    }
    expect(material.uniforms.uFocus.value.equals(anchor)).toBe(true);
    expect(material.uniforms.uTime.value).toBeCloseTo(1.5);
    expect(sky.mesh.material.uniforms.uTime.value).toBeCloseTo(1.5);
    expect(attr.array).not.toEqual(initial);
    weather.setBiome(dawn);
    expect(attr.array).toEqual(initial);
    resources.disposeAll();
    expect(scene.children).toHaveLength(0);
    expect(scene.fog).toBeNull();
    expect(disposeSky).toHaveBeenCalledTimes(1);
    expect(disposeWeather).toHaveBeenCalledTimes(1);
  });
});
