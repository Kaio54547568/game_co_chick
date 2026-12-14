import { Color, Group, Mesh, PlaneGeometry, Scene, type Camera } from 'three';
import { ResourceTracker } from '../core/ResourceTracker';
import { StaticBatches } from '../core/StaticBatches';
import type { Disposable, QualityPresetConfig, UnitBiomePreset } from '../types';
import { createBrazierFlameMaterial, createVfxClock } from '../vfx/Shaders';
import { AmbientWeather3D } from '../world/AmbientWeather3D';
import { BiomeCatalog } from '../world/BiomeCatalog';
import { LightingRig3D } from '../world/LightingRig3D';
import { SkyDome3D } from '../world/SkyDome3D';
import { GOLD, IVORY, Joinery, lacquer, step, TAU, type Paint, type Point } from '../world/landmarks/SonMon3D';

const ink = 0x273544, bronze = 0x966335, jade = 0x35565c;
const sides = [-1, 1];

function polar(angle: number, radius: number, y: number): Point {
  return [Math.sin(angle) * radius, y, -Math.cos(angle) * radius];
}

/** Cut the tile joints, bronze Đông Sơn sun rays and broken/whole trigrams
 * into a single static batch. Nothing here depends on a canvas or a font. */
function floor(b: Joinery, biome: UnitBiomePreset) {
  b.drum(0, -.8, 0, 9.5, .36, ink, 9.26);
  b.drum(0, -.44, 0, 9.27, .08, bronze);
  b.drum(0, -.36, 0, 9.27, .33, jade, 9.5);
  b.drum(0, -.031, 0, 9.5, .012, 0x4c5154);
  const stone = new Color(biome.plazaStoneTint);
  for (let ring = 0; ring < 7; ring++) {
    const n = ring < 3 ? 16 : 32;
    const r1 = ring * 1.25 + .01, r2 = (ring + 1) * 1.25 - .01;
    for (let j = 0; j < n; j++) {
      const a = (j + .5 * (ring % 2)) * TAU / n;
      const p = a + .007 / r2, q = a + TAU / n - .007 / r2;
      const tint = stone.clone().multiplyScalar(.48 + .054 * Math.sin(j * 12.7 + 8 * ring)).getHex();
      b.quad(polar(p, r1, 0), polar(p, r2, 0), polar(q, r2, 0), polar(q, r1, 0), tint);
    }
  }
  const band = (r: number, w: number, color: Paint) => {
    for (let i = 0; i < 96; i++) {
      const a = i * TAU / 96, c = (i + 1) * TAU / 96;
      b.quad(polar(a, r, .005), polar(a, r + w, .005), polar(c, r + w, .005), polar(c, r, .005), color);
    }
  };
  band(1.15, .085, ink); band(1.24, .034, GOLD);
  band(1.91, .035, bronze); band(2.02, .07, ink); band(2.9, .13, jade);
  band(3.04, .046, GOLD); band(4.48, .04, bronze); band(4.58, .08, ink);
  band(6.56, .23, jade); band(6.79, .05, GOLD); band(8.5, .065, bronze);
  for (let j = 0; j < 16; j++) {
    const a = j * TAU / 16;
    b.loft([polar(a, 1.86, .005)], [polar(a - .18, 1.32, .005), polar(a + .18, 1.32, .005)], bronze, false);
    b.loft([polar(a, 1.73, .008)], [polar(a - .107, 1.36, .008), polar(a + .107, 1.36, .008)], [GOLD, .2], false);
  }
  const trigrams = [7, 6, 5, 4, 0, 1, 2, 3];
  trigrams.forEach((glyph, i) => {
    const a = i * TAU / 8;
    for (let row = 0; row < 3; row++) {
      const r = 2.22 + row * .235;
      const at = (t: number, h: number): Point =>
        [Math.sin(a) * h + Math.cos(a) * t, .006, -Math.cos(a) * h + Math.sin(a) * t];
      for (const s of sides) {
        const t = glyph & (1 << row) ? 0 : s * .109;
        b.quad(at(t, r), at(s * .54, r), at(s * .54, r + .126), at(t, r + .126), ink);
      }
    }
    for (let k = 0; k < 5; k++) {
      const theta = a + k * TAU / 40;
      b.quad(polar(theta, 6.57, .009), polar(theta + .038, 6.68, .009),
        polar(theta, 6.78, .009), polar(theta - .038, 6.68, .009), GOLD);
    }
  });
  // Two interlocking comma shapes with pearl eyes.
  b.drum(0, .001, 0, 1.145, .004, ink, 1.145, 48);
  for (let i = 0; i < 24; i++) b.loft([[0, .007, 0]],
    [polar(i * TAU / 48, 1.145, .007), polar((i + 1) * TAU / 48, 1.145, .007)], IVORY, false);
  for (const s of sides) {
    b.drum(0, .008, s * .565, .57, .002, s > 0 ? IVORY : ink, .57, 24);
    b.drum(0, .011, s * .565, .129, .002, s > 0 ? ink : IVORY, .129, 12);
  }
}

function railAndBraziers(b: Joinery, flames: Group, biome: UnitBiomePreset,
  fire: ReturnType<typeof createBrazierFlameMaterial>) {
  const plume = new PlaneGeometry(2, 1.85).translate(0, .925, 0);
  const stone = new Color(biome.plazaStoneTint).multiplyScalar(.56).getHex();
  for (let i = -6; i <= 6; i++) {
    const a = i * Math.PI / 12;
    const [x, , z] = polar(a, 8.28, 0);
    b.column(x, 0, z, 1.01, .13, stone);
    b.drum(x, 1.05, z, .225, .13, ink, .165);
    b.drum(x, 1.18, z, .156, .24, [GOLD, .2], 0);
    if (i < 6) {
      for (const y of [.16, .72]) b.rod(polar(a, 8.28, y), polar(a + Math.PI / 12, 8.28, y), .12, stone, .12, 4);
      const start = polar(a, 8.28, .42), end = polar(a + Math.PI / 12, 8.28, .42);
      for (const t of [.27, .5, .73]) {
        b.drum(x + (end[0] - start[0]) * t, .21, z + (end[2] - start[2]) * t, .08, .46, stone, .102, 4);
      }
    }
  }
  for (const sign of sides) {
    for (const [x, z] of [[sign * 2.64, -6.3], [sign * 6.41, -2.2]]) {
      b.drum(x, 0, z, .49, .16, ink, .434);
      b.drum(x, .16, z, .41, .17, GOLD, .29);
      b.drum(x, .33, z, .283, .58, bronze, .163);
      b.drum(x, .91, z, .224, .15, GOLD, .294);
      b.drum(x, 1.06, z, .275, .34, ink, .56, 10);
      b.drum(x, 1.4, z, .578, .093, [GOLD, .47], .578, 10);
      for (let i = 0; i < 6; i++) {
        const a = TAU * i / 6;
        b.rod([x + .38 * Math.sin(a), 1.19, z + .38 * Math.cos(a)],
          [x + .61 * Math.sin(a), 1.68, z + .61 * Math.cos(a)], .085, bronze, 0, 5);
      }
      const flame = new Mesh(plume, fire);
      flame.position.set(x, 1.46, z);
      flames.add(flame);
    }
  }
}

/** A valley cut between two training pavilions. Three concentric ridges
 * let fog tint each layer differently when a boss awakens. */
function valley(b: Joinery, biome: UnitBiomePreset) {
  const accent = new Color(biome.accentEmissiveColor).getHex();
  for (const s of sides) {
    const x = s * 11;
    b.slab(x, -12, -14, 7, 11.6, 5, ink, .53);
    b.slab(x, -.4, -14, 7.44, .4, 5.4, bronze, .47);
    for (const offset of [-2.62, 0, 2.62]) b.column(x + offset, 0, -12.18, 3.24, .232, 0x832c25);
    b.slab(x, 3.24, -14, 6.9, .46, 4.7, 0x591e19, .1);
    b.roof(x, 3.75, -14, 8.43, 6, 1.98, 0x18303b, 0x426267);
    b.lantern(x - s * 3.36, 3.68, -11.44, .34, [accent, 1.42], GOLD);
    b.lantern(x - s * 1.38, 3.51, -11.44, .264, [0xfa4925, 1.1], GOLD);
    b.slab(x, 5.19, -14, 3.3, 1.84, 2.49, 0x552d29, .21);
    b.roof(x, 7, -14, 5.85, 4.52, 1.7, 0x18303b, 0x426267);
    for (const offset of [-1, 0, 1]) b.slab(x + offset, 5.82, -12.75, .54, .89, .092, [accent, .87]);
  }
  for (let n = 0; n < 3; n++) {
    const z = -26 - n * 15;
    const c = new Color(biome.foliagePrimaryColor).lerp(new Color(biome.fogColor), .29 + n * .17).getHex();
    for (let i = -6; i <= 6; i++) {
      const x = i * (6 + n * 2) + 2 * Math.sin(i + n);
      const h = .35 + 1.12 * n + 3.4 * Math.abs(Math.sin(i * 3.85 + n * .9)) + .11 * Math.abs(x);
      const ring = (r: number, y: number, skew: number): Point[] => Array.from({ length: 7 }, (_, j) => {
        const a = j * TAU / 7;
        return [x + skew + r * Math.sin(a), y + .5 * Math.cos(4 * a + i), z + r * Math.cos(a)];
      });
      b.loft(ring(7 + n, -13, 0), ring(3 + n, h * .57, 1.1), c, false);
      b.loft(ring(3 + n, h * .57, 1.1), ring(1 + n * .4, h, .65), c);
    }
  }
}

export class CombatArenaBuilder3D implements Disposable {
  private readonly resources = new ResourceTracker();
  private readonly clock = createVfxClock();
  private readonly batches = new StaticBatches();
  private readonly fire = createBrazierFlameMaterial('#ff7923', this.clock);
  private readonly flames = new Group();
  private readonly sky: SkyDome3D;
  private readonly light: LightingRig3D;
  private readonly weather: AmbientWeather3D;
  private readonly biome: UnitBiomePreset;
  private readonly storm = new Color('#ff164d');
  private readonly violet = new Color('#c339ff');
  private readonly dusk = new Color('#290e40');
  private readonly gloom = new Color('#4e689b');
  private disposed = false;

  constructor(scene: Scene, unitId: string, quality: QualityPresetConfig) {
    const biome = this.biome = BiomeCatalog.getBiome(unitId);
    this.sky = this.resources.track(new SkyDome3D(scene, biome));
    this.light = this.resources.track(new LightingRig3D(scene, biome, quality));
    this.weather = this.resources.track(new AmbientWeather3D(scene, biome, quality));
    const root = new Group();
    root.name = 'Lôi đài Bát Quái';
    const stone = new Joinery(), rail = new Joinery(), distant = new Joinery(), finish = lacquer(this.resources);
    floor(stone, biome);
    // Receive foot shadows but don't let millimetre-thick inlays shadow the
    // adjacent tiles. Keep the carved railing and bronze basins as casters.
    const platform = stone.finish(root, 'Thạch trận', finish, false);
    platform.renderOrder = 100;
    railAndBraziers(rail, this.flames, biome, this.fire);
    root.add(this.flames);
    const balcony = rail.finish(root, 'Lan can và đỉnh đồng', finish);
    valley(distant, biome);
    const backdrop = distant.finish(root, 'Vân sơn', finish, false);
    backdrop.renderOrder = 300;
    this.batches.add(platform, balcony, backdrop);
    scene.add(this.resources.track(root));
    this.setQuality(quality);
    this.update(0, 0, 0);
  }

  get bloomStrength() { return this.biome.bloomStrength; }

  setView(camera: Camera) {
    camera.updateMatrixWorld();
    this.batches.update(camera, this.light.sun.castShadow);
  }

  setQuality(quality: QualityPresetConfig) {
    if (quality.shadowsEnabled) this.batches.restoreCasters();
    this.weather.setQuality(quality);
    this.light.setQuality(quality);
    // The fighters never leave the dais. Reserve texels for their silhouettes.
    const shadow = this.light.sun.shadow;
    Object.assign(shadow.camera, { left: -11, right: 11, bottom: -11, top: 11 });
    shadow.camera.updateProjectionMatrix();
    shadow.normalBias = .015 + 11 / quality.shadowMapSize;
  }

  update(dt: number, rage: number, defeat: number) {
    if (this.disposed) return;
    this.clock.value += step(dt);
    this.sky.update(dt);
    this.weather.update(dt);
    const u = this.sky.mesh.material.uniforms, b = this.biome;
    u.uTop.value.set(b.skyTopColor).lerp(this.dusk, rage);
    u.uHorizon.value.set(b.skyHorizonColor).lerp(this.storm, rage).lerp(this.gloom, defeat);
    u.uBottom.value.set(b.skyBottomColor).lerp(this.dusk, rage);
    const { sun, fill, fog, rim } = this.light;
    fog.color.set(b.fogColor).lerp(this.storm, rage * .75).lerp(this.gloom, defeat);
    fog.near = 14;
    fog.far = 89 - rage * 26;
    rim.color.set(b.accentEmissiveColor).lerp(this.storm, rage);
    rim.intensity = b.bloomStrength * 2.28 + rage * 1.35;
    sun.color.set(b.sunColor).lerp(this.storm, rage * .46).lerp(this.gloom, defeat * .76);
    sun.intensity = b.sunIntensity * (1 - defeat * .61);
    fill.color.set(b.hemiSkyColor).lerp(this.violet, rage * .24).lerp(this.gloom, defeat * .63);
    fill.intensity = b.hemiIntensity * (1 - defeat * .33);
    this.fire.uniforms.uColor.value.setHex(0xff7923).lerp(this.violet, rage);
    for (let i = 0; i < this.flames.children.length; i++) {
      this.flames.children[i].scale.y = 1 + rage * .53 + .1 * Math.sin(this.clock.value * 4.1 + i * 2.1);
    }
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.resources.dispose();
  }
}
