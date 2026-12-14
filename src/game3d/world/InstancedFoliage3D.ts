import {
  BufferGeometry, Color, DoubleSide, DynamicDrawUsage, Float32BufferAttribute, Frustum, Group,
  IcosahedronGeometry, Matrix4, Sphere, type Camera,
  InstancedMesh, MeshStandardMaterial, Object3D,
} from 'three';
import type { LevelMapConfig } from '../../game/levels/levelConfig';
import { WORLD_DEPTH_M, WORLD_WIDTH_M } from '../core/Constants';
import { logicalToWorldXZ } from '../core/CoordinateMapper';
import type { ResourceTracker } from '../core/ResourceTracker';
import { ExclusionZones } from '../physics/ExclusionZones';
import { getTerrainHeight } from '../physics/TerrainHeight';
import type { QualityPresetConfig, UnitBiomePreset } from '../types';
import { createVfxClock, createWindFoliageMaterial } from '../vfx/Shaders';

type Point = [number, number, number];
type Foot = { x: number; z: number; radius: number };
type Species = 'pine' | 'blossom' | 'bamboo' | 'stone' | 'fern';
type Density = Pick<QualityPresetConfig, 'foliageMultiplier' | 'shadowsEnabled'>;
const TAU = Math.PI * 2;

function seeded(key: string) {
  let state = 2166136261;
  for (let i = 0; i < key.length; i++) state = Math.imul(state ^ key.charCodeAt(i), 16777619);
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let n = Math.imul(state ^ (state >>> 15), 1 | state);
    n ^= n + Math.imul(n ^ (n >>> 7), 61 | n);
    return ((n ^ (n >>> 14)) >>> 0) / 4294967296;
  };
}

/** Small non-indexed palette mesh: sharp folds and gradients without material groups. */
class Facets {
  private readonly positions: number[] = [];
  private readonly colors: number[] = [];

  face(a: Point, b: Point, c: Point, start: Color, middle = start, end = start) {
    this.positions.push(...a, ...b, ...c);
    for (const color of [start, middle, end]) this.colors.push(color.r, color.g, color.b);
  }

  // Rings follow a bent growth axis. Each entry is [x, y, z, radius].
  stem(sides: number, rings: [number, number, number, number][], bark: Color, joint: Color) {
    const ring = rings.map(([x, y, z, radius]) => Array.from({ length: sides }, (_, i): Point =>
      [x + radius * Math.cos(i * TAU / sides), y, z + radius * Math.sin(i * TAU / sides)]));
    for (let j = 1; j < ring.length; j++) {
      const last = ring[j - 1], next = ring[j];
      for (let i = 0; i < sides; i++) {
        const n = (i + 1) % sides;
        this.face(last[i], next[i], last[n], bark, joint, bark);
        this.face(last[n], next[i], next[n], bark, joint, joint);
      }
    }
  }

  build() {
    const mesh = new BufferGeometry();
    mesh.setAttribute('position', new Float32BufferAttribute(this.positions, 3));
    mesh.setAttribute('color', new Float32BufferAttribute(this.colors, 3));
    mesh.computeVertexNormals();
    return mesh;
  }
}

function bamboo(green: Color, tip: Color) {
  const plant = new Facets();
  const culm = new Color('#68874d').lerp(green, .32);
  plant.stem(4, [[0, -.22, 0, .135], [.02, 2, 0, .11], [.11, 4.1, -.04, .09], [.28, 6.4, 0, .04]],
    culm.clone().multiplyScalar(.57), culm.clone().multiplyScalar(1.65));
  // Three staggered fans of lanceolate leaves, with a crease down the midrib.
  for (let j = 0; j < 9; j++) {
    const a = j * 2.4, dx = Math.cos(a), dz = Math.sin(a);
    const tier = Math.floor(j / 3), h = 3.95 + tier * 1.1;
    const x = .1 + tier * .08, reach = 1.04 - tier * .16;
    const mid = h + .28;
    const base: Point = [x, h, -.03];
    const left: Point = [x + dx * .43 - dz * .13, mid, dz * .43 + dx * .13];
    const right: Point = [x + dx * .43 + dz * .13, mid, dz * .43 - dx * .13];
    const end: Point = [x + dx * reach, h + .15 + .55 * Math.cos(j), dz * reach];
    plant.face(base, left, right, culm, green, green);
    plant.face(right, left, end, green, green, tip);
  }
  return plant.build();
}

function tree(pine: boolean, green: Color, tip: Color) {
  const plant = new Facets();
  const bark = new Color('#4e3433'), ridge = new Color('#88563b');
  plant.stem(5, [[0, -.48, 0, .48], [.31, 1.83, 0, .24], [-.15, 3.35, .1, .18], [.16, 5.25, 0, .07]], bark, ridge);
  if (!pine) {
    plant.stem(3, [[.17, 2.65, .02, .18], [1.35, 3.84, .65, .05]], bark, ridge);
    plant.stem(3, [[-.08, 3.13, .04, .16], [-1.19, 4.1, -.28, .06]], bark, ridge);
  }
  const crowns: [number, number, number, number][] = pine
    ? [[-.1, 2.8, 0, 1.99], [.05, 4.05, .14, 1.6], [.15, 5.25, 0, 1.08]]
    : [[1.3, 3.98, .62, 1.44], [-1.03, 4.26, -.25, 1.58], [.05, 4.31, -1, 1.28], [.12, 5.36, .27, 1.86]];
  crowns.forEach(([x, y, z, r], tier) => {
    const count = pine ? 8 : 6;
    const bottom: Point = [x, y - .38 * r, z];
    const peak: Point = [x + .14, y + (pine ? 1.48 : .59) * r, z - .1];
    const middle = green.clone().lerp(tip, .13 * tier);
    const shadow = green.clone().multiplyScalar(.42);
    const contour = Array.from({ length: count }, (_, i): Point => {
      const a = TAU * i / count + tier * 1.5;
      const reach = i % 2 ? r * (pine ? .65 : .87) : r;
      return [x + Math.cos(a) * reach, y + (i % 2 ? .18 : -.15), z + Math.sin(a) * reach];
    });
    contour.forEach((a, i) => {
      const b = contour[(i + 1) % count];
      plant.face(a, peak, b, middle, tip, middle);
      plant.face(a, b, bottom, middle, middle, shadow);
    });
  });
  return plant.build();
}

function scholarStone(biome: UnitBiomePreset) {
  // Warp by position, not vertex index, so the icosahedron stays watertight.
  const rock = new IcosahedronGeometry(1, 0);
  const pos = rock.getAttribute('position');
  const colors: number[] = [];
  const shale = new Color('#606775').lerp(new Color(biome.plazaStoneTint), .26);
  const moss = new Color('#8a9945').lerp(new Color(biome.foliagePrimaryColor), .36);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const twist = Math.sin(x * 7 + z * 4 + y * 3);
    pos.setXYZ(i, x * (.86 + .22 * twist) - .26 * y, y + .26 + .16 * twist, z * .83);
    const tint = shale.clone().lerp(moss, Math.max(y, 0)).multiplyScalar(.69 + .39 * y);
    colors.push(tint.r, tint.g, tint.b);
  }
  rock.setAttribute('color', new Float32BufferAttribute(colors, 3));
  rock.computeVertexNormals();
  return rock;
}

function fern(green: Color, tip: Color) {
  const tuft = new Facets();
  const root = green.clone().multiplyScalar(.34);
  for (let j = 0; j < 7; j++) {
    const a = j * 2.4, dx = Math.cos(a), dz = Math.sin(a), reach = .2 + j * .055;
    tuft.face([-.105 * dz, -.09, .105 * dx], [.105 * dz, -.09, -.105 * dx],
      [reach * dx, .68 - .062 * j, reach * dz], root, green, j % 3 ? tip : green);
  }
  return tuft.build();
}

const east = logicalToWorldXZ(2550, 660);

/**
 * A Three.js InstancedMesh normally culls only its combined bounding sphere,
 * which spans this entire map. Compact the visible prefix on a camera change,
 * keeping the original transforms for quality changes and a stationary fast path.
 */
class Grove {
  private readonly transforms: Float32Array;
  private readonly colors: Float32Array;
  private readonly bounds: Sphere[] = [];
  private readonly packed: number[];
  private limit: number;

  constructor(readonly mesh: InstancedMesh) {
    const tint = mesh.instanceColor!;
    tint.setUsage(DynamicDrawUsage);
    mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    this.transforms = Float32Array.from(mesh.instanceMatrix.array);
    this.colors = Float32Array.from(tint.array);
    this.limit = mesh.count;
    this.packed = Array.from({ length: this.limit }, (_, i) => i);
    mesh.computeBoundingSphere();
    const transform = new Matrix4();
    for (let i = 0; i < this.limit; i++) {
      mesh.getMatrixAt(i, transform);
      const bound = mesh.geometry.boundingSphere!.clone().applyMatrix4(transform);
      bound.radius += mesh.name === 'fern' ? .25 : 3; // gusts and offscreen shadow casters
      this.bounds.push(bound);
    }
  }

  setQuality(quality: Density): void {
    this.limit = Math.round(this.bounds.length * quality.foliageMultiplier);
    this.mesh.castShadow = quality.shadowsEnabled && this.mesh.name !== 'fern';
    this.cull();
  }

  cull(view?: Frustum): void {
    const { instanceMatrix, instanceColor } = this.mesh;
    let count = 0, changed = false;
    for (let i = 0; i < this.limit; i++) {
      if (view && !view.intersectsSphere(this.bounds[i])) continue;
      if (this.packed[count] !== i) {
        for (let j = 0; j < 16; j++) instanceMatrix.array[count * 16 + j] = this.transforms[i * 16 + j];
        for (let j = 0; j < 3; j++) instanceColor!.array[count * 3 + j] = this.colors[i * 3 + j];
        this.packed[count] = i;
        changed = true;
      }
      count++;
    }
    this.mesh.count = count;
    this.mesh.visible = count !== 0;
    if (changed) {
      instanceMatrix.needsUpdate = true;
      instanceColor!.needsUpdate = true;
    }
  }
}

/** Five opaque canopy/ground batches. Changing density reveals a prefix of the
 * same planted grove; quality switches never reseed, reallocate, or move it. */
export class InstancedFoliage3D {
  readonly root = new Group();
  private readonly wind = createVfxClock();
  private readonly batches: Grove[] = [];
  private readonly view = new Frustum();
  private readonly clip = new Matrix4();
  private readonly previous = new Matrix4();
  private culled = false;

  constructor(config: LevelMapConfig, biome: UnitBiomePreset, quality: Density, tracker: ResourceTracker) {
    this.root.name = 'Trúc lâm · ' + config.unitId;
    const zones = new ExclusionZones(config);
    const green = new Color(biome.foliagePrimaryColor);
    const gold = new Color(biome.foliageSecondaryColor);
    const shoots = green.clone().lerp(new Color('#75ae53'), .4);
    const sun = shoots.clone().lerp(gold, .48).multiplyScalar(1.36);
    const occupied: Foot[] = [];
    const random = seeded('wulin:scatter:' + config.unitId);

    const plant = (kind: Species, geometry: BufferGeometry, count: number, radius: number, strength: number) => {
      const surface = { vertexColors: true, side: DoubleSide };
      const material = strength
        ? createWindFoliageMaterial({ ...surface, uTime: this.wind, strength, speed: kind === 'fern' ? 2.6 : 1.25 })
        : new MeshStandardMaterial({ ...surface, roughness: .97 });
      const mesh = new InstancedMesh(geometry, material, count);
      mesh.name = kind;
      mesh.receiveShadow = true;
      const stamp = new Object3D();
      const tint = new Color();
      let placed = 0;
      for (let attempt = 0; attempt < count * 80 && placed < count; attempt++) {
        let x = (random() - .5) * (WORLD_WIDTH_M - 2);
        let z = (random() - .5) * (WORLD_DEPTH_M - 2);
        if (kind === 'bamboo') {
          const region = random();
          if (region < .32) { // Curtain behind the dojo; leave its roofline unobstructed.
            x = east.x + (random() - .5) * 25;
            z = east.z - 10 - random() * 15;
          } else if (region < .55) { // Small, offset groves to either side of the east trail.
            x = east.x + (random() > .5 ? 1 : -1) * (9 + random() * 8);
            z = east.z + 18 + random() * 16;
          }
        }
        const width = .71 + random() * .58;
        const footprint = radius * width;
        if (zones.isExcluded(x, z, footprint)) continue;
        if (occupied.some(other => (other.x - x) ** 2 + (other.z - z) ** 2 < (other.radius + footprint) ** 2)) continue;
        occupied.push({ x, z, radius: footprint });
        const height = kind === 'stone' ? .5 + random() * 1.45 : .76 + random() * .6;
        stamp.position.set(x, getTerrainHeight(x, z), z);
        stamp.rotation.y = random() * TAU;
        stamp.scale.set(width, height, width);
        stamp.updateMatrix();
        mesh.setMatrixAt(placed, stamp.matrix);
        const light = .73 + random() * .53;
        mesh.setColorAt(placed, tint.setRGB(light, light * (.93 + random() * .13), light * (.87 + random() * .2)));
        placed++;
      }
      mesh.count = placed;
      this.batches.push(new Grove(mesh));
      this.root.add(mesh);
    };

    const deciduous = biome.family === 'autumn_scholar' || biome.weatherKind === 'blossom_petals' ? 48 : 29;
    plant('pine', tree(true, green, sun), 75 - deciduous, 1.72, .003);
    plant('blossom', tree(false, gold, gold.clone().lerp(new Color('#ffdea4'), .43)), deciduous, 2.12, .004);
    plant('stone', scholarStone(biome), 90, .94, 0);
    plant('bamboo', bamboo(shoots, sun), 220, .42, .013);
    plant('fern', fern(shoots, sun), 260, .25, .12);
    this.setQuality(quality);
    tracker.track(this.root);
  }

  setQuality(quality: Density): void {
    this.culled = false;
    for (const batch of this.batches) batch.setQuality(quality);
  }

  update(dt: number, camera?: Camera): void {
    if (Number.isFinite(dt)) this.wind.value += Math.min(.05, Math.max(0, dt));
    if (camera) {
      camera.updateWorldMatrix(true, false);
      this.clip.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      if (this.culled && this.clip.equals(this.previous)) return;
      this.previous.copy(this.clip);
      this.view.setFromProjectionMatrix(this.clip);
    } else if (!this.culled) return;
    this.culled = !!camera;
    for (const batch of this.batches) batch.cull(camera ? this.view : undefined);
  }
}
