import {
  CircleGeometry, Frustum, Group, Matrix4, Mesh, PlaneGeometry, Sphere, Vector3,
  type BufferGeometry, type Camera, type Object3D, type Scene,
} from 'three';
import { CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js';
import type { LevelMapConfig } from '../game/levels/levelConfig';
import type { Vec2Logical } from './core/CoordinateMapper';
import { ResourceTracker } from './core/ResourceTracker';
import { StaticBatches } from './core/StaticBatches';
import { DebugOverlay3D } from './DebugOverlay3D';
import { createBoss3D } from './entities/Boss3DFactory';
import { createEnemy3D } from './entities/Enemy3DFactory';
import { EnemyPatrolController3D } from './entities/EnemyPatrolController3D';
import { createNpc3D } from './entities/Npc3DFactory';
import { Prop3DFactory } from './entities/Prop3DFactory';
import type { InteractionSystem3D } from './interaction/InteractionSystem3D';
import { RaycastPicker } from './interaction/RaycastPicker';
import { WorldLabels3D } from './interaction/WorldLabels3D';
import { CollisionWorld } from './physics/CollisionWorld';
import type { Disposable, QualityPresetConfig, UnitBiomePreset } from './types';
import type { TextureCache3D } from './vfx/TextureCache3D';
import { AmbientWeather3D } from './world/AmbientWeather3D';
import { InstancedFoliage3D } from './world/InstancedFoliage3D';
import { LandmarkBuilder3D } from './world/landmarks/LandmarkBuilder3D';
import { buildTerrain3D } from './world/TerrainBuilder3D';

/** Preserve world-space anchors, but keep the entire Vietnamese badge visible
 * at the edge of a portrait viewport. CSS2DRenderer owns the element transform:
 * move only its normalized anchor. ResizeObserver avoids synchronous layout
 * reads on every frame and also picks up changes after web fonts arrive. */
class LabelLayout {
  private readonly sizes = new WeakMap<Element, { width: number; height: number }>();
  private readonly plates: CSS2DObject[];
  private readonly point = new Vector3();
  private readonly observer?: ResizeObserver;
  private controls: Element | null = null;
  private readonly reserved: { left: number; right: number; top: number; bottom: number }[] = [];

  constructor(labels: WorldLabels3D, tracker: ResourceTracker, private readonly actors: Map<string, Object3D>) {
    this.plates = labels.root.children.filter((o): o is CSS2DObject => o instanceof CSS2DObject);
    if (typeof ResizeObserver !== 'undefined') {
      const observer = new ResizeObserver(entries => {
        for (const { target, contentRect, borderBoxSize } of entries) {
          const box = borderBoxSize?.[0];
          const width = box?.inlineSize ?? contentRect.width;
          const height = box?.blockSize ?? contentRect.height;
          if (width && height) this.sizes.set(target, { width, height });
        }
      });
      this.observer = observer;
      for (const plate of this.plates) observer.observe(plate.element);
      tracker.track({ dispose: () => observer.disconnect() });
    }
  }

  fit(camera: Camera, width: number, height: number): void {
    if (width <= 0 || height <= 0) return;
    this.reserved.length = 0;
    // React mounts the bottom-right controls only after the world is ready.
    // Reserve their measured bounds so an enemy badge cannot hide underneath.
    if (this.observer && !this.controls?.isConnected && typeof document !== 'undefined') {
      if (this.controls) this.observer.unobserve(this.controls);
      this.controls = document.querySelector('.game-shell .game-controls');
      if (this.controls) this.observer.observe(this.controls, { box: 'border-box' });
    }
    const hud = this.controls && this.sizes.get(this.controls);
    if (hud) this.reserved.push({ left: width - hud.width, right: width, top: height - hud.height, bottom: height });
    // The action pill claims its space first, then selected and nearby targets.
    this.plates.sort((a, b) => b.renderOrder - a.renderOrder);
    for (const plate of this.plates) {
      if (!plate.visible) continue;
      if (plate.name.startsWith('Nameplate:') && this.actors.get(plate.name.slice(10))?.visible === false) {
        plate.visible = false;
        continue;
      }
      const coord = this.point.copy(plate.position).project(camera);
      const x = (1 + coord.x) * .5 * width, y = (1 - coord.y) * .5 * height;
      if (coord.z < -1 || coord.z > 1 || x < 0 || x > width || y < 0 || y > height) {
        plate.visible = false;
        continue;
      }
      const size = this.sizes.get(plate.element);
      const w = size?.width ?? Math.min(width * .49, 264);
      const h = size?.height ?? 40;
      const scale = plate.renderOrder === 2 ? 1.06 : 1;
      const half = w * scale * .5;
      const center = Math.max(half + 8, Math.min(width - half - 8, x));
      const left = center - half, right = center + half;
      let bottom = Math.min(height - 8, y);
      for (const other of this.reserved) {
        if (left < other.right + 5 && right > other.left - 5 &&
          bottom > other.top - 6 && bottom - h * scale < other.bottom + 6) {
          bottom = other.top - 6;
        }
      }
      if ((bottom < h * scale + 6 || y - bottom > 72) && !plate.renderOrder) {
        plate.visible = false;
        continue;
      }
      bottom = Math.max(h * scale + 6, bottom);
      plate.center.set(.5 + (x - center) / w, 1 + (y - bottom) / h);
      this.reserved.push({ left, right, top: bottom - h * scale, bottom });
    }
  }
}

/** All six auras use the same quad and every contact shadow one of two
 * immutable, painted discs. Share their vertex buffers (not their palettes,
 * transforms or opacity). A single level-scoped owner releases each buffer;
 * original, replaced CPU geometries stay owned by the factory that made them. */
function shareGroundDecals(root: Group, tracker: ResourceTracker): void {
  const decals = new Map<string, BufferGeometry>();
  root.traverse(node => {
    if (!(node instanceof Mesh)) return;
    const geometry: BufferGeometry = node.geometry;
    let key: string;
    if (node.name === 'blobShadow' && geometry instanceof CircleGeometry) {
      key = 'shadow:' + geometry.parameters.radius + ':' + geometry.parameters.segments;
    } else if (node.name.startsWith('Ấn hộ pháp:') && geometry instanceof PlaneGeometry) {
      key = 'seal:' + geometry.parameters.width;
    } else return;
    const canonical = decals.get(key);
    if (canonical) node.geometry = canonical;
    else {
      geometry.userData.shared = true;
      decals.set(key, geometry);
    }
  });
  tracker.track({ dispose() {
    for (const geometry of decals.values()) geometry.dispose();
    decals.clear();
  } });
}

/**
 * One lifetime for one curriculum unit. Actors dispose their own skeletons;
 * the grouping node must NOT be recursively tracked as well. Assets may finish
 * asynchronously, but no promise ever installs a level or changes progress.
 */
export class LevelBuilder3D implements Disposable {
  readonly root = new Group();
  readonly collision: CollisionWorld;
  readonly picker: RaycastPicker;
  readonly landmarks: LandmarkBuilder3D;
  readonly foliage: InstancedFoliage3D;
  readonly ready: Promise<void>;
  readonly npcs;
  readonly patrols;
  readonly props;
  readonly boss;
  readonly terrain;
  readonly weather;
  private readonly labels?: WorldLabels3D;
  private readonly layout?: LabelLayout;
  private readonly levelTracker = new ResourceTracker();
  private readonly frustum = new Frustum();
  private readonly projection = new Matrix4();
  private readonly batches = new StaticBatches();
  private readonly tiles: Mesh[] = [];
  private readonly volume = new Sphere();
  private debug?: DebugOverlay3D;
  private bossActive = false;

  constructor(
    scene: Scene, readonly config: LevelMapConfig, biome: UnitBiomePreset,
    private quality: QualityPresetConfig, cache: TextureCache3D,
    private readonly ix: InteractionSystem3D, defeated: readonly string[],
  ) {
    const tracker = this.levelTracker;
    const { unitId } = config;
    this.root.name = 'Giang hồ · ' + unitId;
    this.collision = new CollisionWorld(config);
    try {
      this.picker = new RaycastPicker(tracker);
      this.terrain = buildTerrain3D(config, biome, tracker, cache, quality);
      this.terrain.root.getObjectByName('Sơn hà')?.children.forEach(tile => {
        if (tile instanceof Mesh && tile.geometry.boundingBox) this.tiles.push(tile);
      });
      this.landmarks = new LandmarkBuilder3D(tracker, config, ix.unitProgress, defeated);
      const { entrance, library, dojo, scholar, gate } = this.landmarks;
      this.batches.add(...this.terrain.staticMeshes, entrance.shell, library.shell, dojo.shell, scholar.shell, gate.shell);
      this.foliage = new InstancedFoliage3D(config, biome, quality, tracker);
      this.weather = tracker.track(new AmbientWeather3D(scene, biome, quality));
      this.root.add(this.terrain.root, this.landmarks.root, this.foliage.root);

      const objects = new Map<string, Object3D>(this.landmarks.interactiveRoots);
      const factory = new Prop3DFactory(tracker, cache);
      this.props = config.props.map(p => {
        const relic = factory.create(p);
        this.root.add(relic.root);
        if (p.category !== 'decoration') objects.set('prop_' + p.id, relic.root);
        return relic;
      });
      this.npcs = config.npcs.map(n => {
        const npc = tracker.track(createNpc3D(n, quality));
        this.root.add(npc.root);
        objects.set(n.id, npc.root);
        return npc;
      });
      this.patrols = config.enemies.map(e => {
        const zone = ix.zones.find(z => z.id === e.encounterId);
        if (!zone) throw new Error('Missing interaction: ' + e.encounterId);
        const actor = tracker.track(createEnemy3D(e, { unitId, quality, defeated: defeated.includes(e.encounterId) }));
        this.root.add(actor.root);
        objects.set(zone.id, actor.root);
        return new EnemyPatrolController3D(actor, zone, this.collision);
      });
      this.boss = tracker.track(createBoss3D(config.climax, { quality }));
      this.root.add(this.boss.root);
      shareGroundDecals(this.root, tracker);
      this.syncGate(defeated, true);
      for (const zone of ix.zones) this.picker.register(zone, objects.get(zone.id));
      if (typeof document !== 'undefined') {
        this.labels = new WorldLabels3D(tracker, ix);
        this.root.add(this.labels.root);
        this.layout = new LabelLayout(this.labels, tracker, objects);
      }
      scene.add(this.root);
      this.ready = Promise.all([this.terrain.ready, ...this.props.map(p => p.ready)]).then(() => undefined);
    } catch (error) {
      this.dispose();
      throw error;
    }
  }

  syncGate(defeated: readonly string[], immediate = false): void {
    const unlocked = this.ix.unitProgress >= 70;
    this.terrain.setUnlocked(unlocked);
    this.landmarks.setProgress(this.ix.unitProgress, defeated, immediate);
    this.bossActive = unlocked && !defeated.includes(this.config.climax.encounterId);
    this.boss.root.visible = this.bossActive;
  }

  syncDefeats(defeated: readonly string[]): void {
    for (const patrol of this.patrols) {
      const dead = defeated.includes(patrol.zone.id);
      if (dead !== patrol.enemy.defeated) patrol.setDefeated(dead);
    }
    this.syncGate(defeated);
  }

  setCompletedProps(ids: readonly string[]): void {
    // Per-unit keys are bare; global achievements are namespaced.
    const completed = new Set(ids);
    this.props.forEach((prop, i) => {
      const id = this.config.props[i].id;
      prop.setCompleted(completed.has(id) || completed.has(this.config.unitId + ':' + id));
    });
  }

  setQuality(quality: QualityPresetConfig, camera?: Camera): void {
    this.quality = quality;
    if (quality.shadowsEnabled) this.batches.restoreCasters();
    this.terrain.setQuality(quality);
    this.foliage.setQuality(quality);
    // An automatic tier change can happen between present() and the actual
    // draw. Do not submit every tree for that one already-overloaded frame.
    if (camera) {
      this.foliage.update(0, camera);
      this.batches.update(camera, quality.shadowsEnabled);
    }
    this.weather.setQuality(quality);
    this.boss.setQuality(quality);
    for (const npc of this.npcs) npc.setQuality(quality);
    for (const patrol of this.patrols) patrol.enemy.setQuality(quality);
  }

  setDebug(enabled: boolean): void {
    if (enabled && !this.debug) {
      this.debug = new DebugOverlay3D(this.levelTracker, this.config, this.collision, this.ix.zones);
      this.root.add(this.debug.root);
    }
    if (this.debug) this.debug.root.visible = enabled;
  }

  /** Authoritative simulation always advances, even beyond the camera. */
  simulate(dt: number): void {
    for (const patrol of this.patrols) patrol.update(dt);
  }

  private inView(root: Object3D, radius: number): boolean {
    this.volume.center.copy(root.position);
    this.volume.center.y += radius * .6;
    this.volume.radius = radius;
    return this.frustum.intersectsSphere(this.volume);
  }

  /** Presentation only. Cull whole rigs before the renderer's shadow pass. */
  present(dt: number, camera: Camera, focus: Vector3, player: Vec2Logical, facing: Vec2Logical,
    width: number, height: number, visibility = this.quality.level): void {
    camera.updateMatrixWorld();
    this.batches.update(camera, this.quality.shadowsEnabled);
    this.frustum.setFromProjectionMatrix(this.projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    // The tile vertices are already in world space. The mesh's enclosing
    // sphere alone is too loose for the long, shallow view down the avenue.
    for (const tile of this.tiles) tile.visible = !tile.geometry.boundingBox || this.frustum.intersectsBox(tile.geometry.boundingBox);
    // The user's visibility range (and thus picking range) is independent
    // of adaptive foliage density, rig detail and particle count.
    const low = visibility === 'low', medium = visibility === 'medium';
    const radius = low ? 32 : medium ? 42 : 62;
    const visible = (actor: Object3D, extent: number) =>
      actor.position.distanceToSquared(focus) <= radius * radius && this.inView(actor, extent);
    this.landmarks.setView(focus.x, focus.z, low ? 26 : medium ? 39 : 65);
    for (const hall of this.landmarks.root.children) hall.visible &&= this.inView(hall, 15);
    this.landmarks.update(dt);
    this.terrain.update(dt);
    this.foliage.update(dt, camera);
    this.weather.update(dt, focus);
    for (const prop of this.props) {
      prop.root.visible = visible(prop.root, 2.7);
      if (prop.root.visible) prop.update(dt, camera);
    }
    for (const npc of this.npcs) {
      npc.root.visible = visible(npc.root, 2.5);
      if (npc.root.visible) npc.update(dt);
    }
    for (const { enemy } of this.patrols) enemy.root.visible = visible(enemy.root, 3);
    this.boss.root.visible = this.bossActive && this.landmarks.gate.root.visible && this.inView(this.boss.root, 5);
    if (this.boss.root.visible) this.boss.update(dt);
    this.labels?.update(camera, player, width);
    this.layout?.fit(camera, width, height);
    this.debug?.update(player, facing);
  }

  dispose(): void {
    this.root.removeFromParent();
    this.levelTracker.disposeAll();
    this.root.clear();
  }
}
