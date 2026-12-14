import {
  Box3, BufferGeometry, Color, Float32BufferAttribute, Group, Mesh, MeshStandardMaterial,
  PlaneGeometry, RepeatWrapping, Sphere, Vector3, type Texture,
} from 'three';
import type { LevelMapConfig } from '../../game/levels/levelConfig';
import { logicalDistToWorld, logicalToWorldXZ, worldXZToLogical } from '../core/CoordinateMapper';
import { QUALITY_PRESETS } from '../core/QualityManager';
import type { ResourceTracker } from '../core/ResourceTracker';
import { distanceSquaredToFootprint, PAVED_SURFACES } from '../physics/ExclusionZones';
import { getTerrainHeight, TERRAIN_PLANE_ARGS } from '../physics/TerrainHeight';
import type { QualityPresetConfig, UnitBiomePreset } from '../types';
import type { TextureCache3D, TextureScope } from '../vfx/TextureCache3D';
import { buildLanternsAndBraziers3D } from './LanternBrazierBuilder3D';
import { buildPerimeterMountains3D } from './PerimeterMountains3D';
import { buildRoadPlazas3D } from './RoadPlazaBuilder3D';

const EARTH = '/assets/game/world/ground/forest_earth.png';

/** One height field, nine independently culled index buffers. All patches
 * borrow the very same vertices: no split normals or cracks at tile edges. */
function landscape(biome: UnitBiomePreset, tracker: ResourceTracker) {
  const [, , cols, rows] = TERRAIN_PLANE_ARGS;
  const grid = tracker.track(new PlaneGeometry(...TERRAIN_PLANE_ARGS).rotateX(-Math.PI / 2));
  const positions = grid.getAttribute('position');
  const tints = new Float32BufferAttribute(new Float32Array(positions.count * 3), 3);
  const cover = new Float32BufferAttribute(new Float32Array(positions.count), 1);
  const gate = logicalToWorldXZ(450, 420);
  const lichen = new Color(biome.foliageSecondaryColor);
  const tint = new Color();
  for (let i = 0; i < positions.count; i++) {
    const x = positions.getX(i), z = positions.getZ(i);
    const y = getTerrainHeight(x, z);
    positions.setY(i, y);
    const shade = Math.min(1, y / 12);
    const patch = Math.sin(x * .37 + z * .25) * Math.cos(z * .43 - x * .07);
    const sun = Math.max(0, 1 - Math.hypot(x - gate.x, z - gate.z) / 40);
    const logical = worldXZToLogical(x, z);
    let nearest = Infinity;
    for (const p of PAVED_SURFACES) {
      nearest = Math.min(nearest, distanceSquaredToFootprint(logical.x, logical.y, p));
    }
    const distance = logicalDistToWorld(Math.sqrt(nearest));
    cover.setX(i, Math.min(1, Math.max(y * 2, (distance + patch) / 6)));
    tint.setRGB(1 + sun * .19, 1 + sun * .08, 1 - sun * .07)
      .lerp(lichen, shade * .43 + .11 * (1 + patch))
      .multiplyScalar(1 + .08 * patch - .33 * shade);
    tints.setXYZ(i, tint.r, tint.g, tint.b);
  }
  grid.setAttribute('color', tints);
  grid.setAttribute('aCover', cover);
  grid.computeVertexNormals();

  const material = tracker.track(new MeshStandardMaterial({
    color: new Color('#ffffff').lerp(new Color(biome.groundTint), .65),
    vertexColors: true, roughness: biome.groundRoughness, metalness: .04,
  }));
  const terrain = new Group();
  terrain.name = 'Sơn hà';
  const indices = grid.getIndex()!;
  const point = new Vector3();
  for (let row = 0; row < rows; row += rows / 3) {
    for (let col = 0; col < cols; col += cols / 3) {
      const tile = new BufferGeometry();
      for (const [key, attrib] of Object.entries(grid.attributes)) tile.setAttribute(key, attrib);
      const bounds = new Box3();
      const faces: number[] = [];
      for (let z = row; z < row + rows / 3; z++) {
        const start = (z * cols + col) * 6;
        for (let n = start; n < start + cols / 3 * 6; n++) {
          const i = indices.getX(n);
          faces.push(i);
          bounds.expandByPoint(point.fromBufferAttribute(positions, i));
        }
      }
      tile.setIndex(faces);
      tile.boundingBox = bounds;
      tile.boundingSphere = bounds.getBoundingSphere(new Sphere());
      const patch = new Mesh(tile, material);
      patch.name = 'Địa hình ' + col + ':' + row;
      // Render the earth after opaque pavers and architecture. Their depth
      // rejects hidden foothill fragments before the two texture samples.
      patch.renderOrder = 200;
      patch.receiveShadow = true;
      terrain.add(patch);
    }
  }
  return { terrain, material };
}

/** Unit artwork includes bricks, desks and festive patterns. Let this surface
 * give way to moss as it leaves the paths: no stairs of brick up the cliffs. */
function blendFoothills(material: MeshStandardMaterial, earth: Texture, biome: UnitBiomePreset) {
  const moss = new Color(biome.foliagePrimaryColor).multiplyScalar(.84)
    .add(new Color().setRGB(.4, 1.12, 1.22));
  material.onBeforeCompile = shader => {
    shader.uniforms.uEarth = { value: earth };
    shader.uniforms.uMoss = { value: moss };
    shader.vertexShader = 'attribute float aCover; varying float vCover;\n' +
      shader.vertexShader.replace('#include <begin_vertex>', `
        #include <begin_vertex>
        vCover = aCover;
      `);
    shader.fragmentShader = 'uniform sampler2D uEarth; uniform vec3 uMoss; varying float vCover;\n' +
      shader.fragmentShader.replace('#include <map_fragment>', `
        #include <map_fragment>
        #ifdef USE_MAP
          vec3 soil = texture2D(uEarth, vMapUv * 1.16).rgb;
          float m = smoothstep(.03,.98,vCover + (soil.r-.15)*.52);
          diffuseColor.rgb = mix(diffuseColor.rgb, soil * uMoss * diffuse, .12 + .88*m);
        #endif
      `).replace('#include <roughnessmap_fragment>', `
        #include <roughnessmap_fragment>
        roughnessFactor = mix(roughnessFactor, .95, clamp(.3 + vCover, .3, 1.));
      `);
  };
  material.customProgramCacheKey = () => 'wulin-foothills-v1';
}

function setAnisotropy(map: Texture | null, quality: QualityPresetConfig): void {
  if (map && map.anisotropy !== quality.anisotropy) {
    map.anisotropy = quality.anisotropy;
    map.needsUpdate = true;
  }
}

/** Complete non-interactive landscape. The level owns the tracker; the engine
 * owns the cache. Build synchronously; textures can arrive after a unit swap. */
export function buildTerrain3D(
  config: LevelMapConfig, biome: UnitBiomePreset, tracker: ResourceTracker,
  cache: TextureCache3D, quality: QualityPresetConfig = QUALITY_PRESETS.high,
) {
  const root = new Group();
  root.name = 'Sơn thủy · ' + config.unitId;
  const { terrain, material } = landscape(biome, tracker);
  const roads = buildRoadPlazas3D(biome);
  const lamps = buildLanternsAndBraziers3D(quality);
  const mountains = buildPerimeterMountains3D(biome);
  root.add(terrain, roads.root, mountains, lamps.root);
  tracker.track(root);
  let retired = false;
  tracker.track({ dispose() { retired = true; } });

  let soil: Texture | null = null;
  async function texture(path: string, scope: TextureScope, u: number, v: number) {
    const map = await cache.loadClone(path, scope);
    if (!map) return null;
    if (retired) {
      map.dispose();
      return null;
    }
    map.wrapS = map.wrapT = RepeatWrapping;
    map.repeat.set(u, v);
    setAnisotropy(map, quality);
    map.needsUpdate = true;
    return tracker.track(map);
  }
  const ready = Promise.all([
    config.ground.primaryPath ? texture(config.ground.primaryPath, 'unit', 24, 18) : null,
    texture(EARTH, 'shared', 24, 18),
    texture('/assets/game/world/ground/courtyard_stone.png', 'shared', 1, 1),
  ]).then(([primary, earth, stone]) => {
    if (retired) return;
    // TextureCache3D returns a procedural texture rather than throwing on error.
    material.map = primary && !('isCanvasTexture' in primary || 'isDataTexture' in primary)
      ? primary : earth;
    soil = earth;
    if (soil && material.map !== soil) blendFoothills(material, soil, biome);
    roads.material.map = stone;
    material.needsUpdate = roads.material.needsUpdate = true;
  });
  return {
    root, ready, update: lamps.update, setUnlocked: lamps.setUnlocked,
    staticMeshes: [mountains, ...terrain.children, ...roads.root.children].filter((n): n is Mesh => n instanceof Mesh),
    setQuality(next: QualityPresetConfig) {
      quality = next;
      setAnisotropy(material.map, quality);
      setAnisotropy(soil, quality);
      setAnisotropy(roads.material.map, quality);
      lamps.setQuality(next);
    },
  };
}
