/// <reference types="vite/client" />
import { Scene } from 'three';
import { eventBus } from '../game/EventBus';
import { ALL_LEVEL_CONFIGS, getLevelConfig } from '../game/levels/levelConfig';
import type { EquipmentState, Gender } from '../types/game';
import { CameraController3D } from './camera/CameraController3D';
import { PLAYER_SPAWN_LOGICAL, PLAYER_SPRINT_SPEED_PX, PLAYER_WALK_SPEED_PX } from './core/Constants';
import type { Vec2Logical } from './core/CoordinateMapper';
import { EngineLoop } from './core/EngineLoop';
import { IdleCadence } from './core/IdleCadence';
import { readGraphicsSettings, saveGraphicsSettings } from './core/QualityManager';
import { RendererManager } from './core/RendererManager';
import { ResourceTracker } from './core/ResourceTracker';
import { Player3D } from './entities/Player3D';
import { InputController3D } from './input/InputController3D';
import { InteractionSystem3D } from './interaction/InteractionSystem3D';
import { SelectionReticle3D } from './interaction/SelectionReticle3D';
import { LevelBuilder3D } from './LevelBuilder3D';
import type { CameraMode, EnginePerformanceStats, Game3DHandle, Game3DInitialState, QualityLevel, QualityPresetConfig } from './types';
import { ParticleSystem3D } from './vfx/ParticleSystem3D';
import { TextureCache3D } from './vfx/TextureCache3D';
import { getBiomePreset } from './world/BiomeCatalog';
import { LightingRig3D } from './world/LightingRig3D';
import { SkyDome3D } from './world/SkyDome3D';

export interface WorldOptions3D extends Game3DInitialState {
  name?: string;
  completedPropIds?: readonly string[];
  onWebGLFallback?: (error: unknown) => void;
}

interface UnitChange {
  unitId: string;
  grade?: number;
  unitProgress?: number;
  defeatedEnemyIds?: readonly string[];
  completedPropIds?: readonly string[];
}

function validUnit(id?: string): id is string {
  return !!id && Object.prototype.hasOwnProperty.call(ALL_LEVEL_CONFIGS, id);
}

function performanceBadge(parent: HTMLElement) {
  if (typeof document === 'undefined') return;
  const badge = document.createElement('output');
  badge.setAttribute('aria-hidden', 'true');
  badge.style.cssText = 'position:absolute;top:max(7px,env(safe-area-inset-top));left:50%;' +
    'transform:translateX(-50%);background:#081d23df;color:#b5ffe5;border:1px solid #54cfae5c;' +
    'border-radius:8px;padding:4px 8px;font:11px/1.4 monospace;white-space:pre;pointer-events:none;z-index:3';
  parent.appendChild(badge);
  return badge;
}

/** Single owner of the world clock and React bridge. Activity state, answers,
 * combat outcomes, save slots and unlocks stay in the existing domain services. */
export class WorldEngine3D implements Game3DHandle {
  private readonly scene = new Scene();
  private readonly engineTracker = new ResourceTracker();
  private readonly ix = new InteractionSystem3D(eventBus);
  private readonly unbind: (() => void)[] = [];
  private readonly view: RendererManager;
  private readonly camera: CameraController3D;
  private readonly input: InputController3D;
  private readonly loop: EngineLoop;
  private readonly cache: TextureCache3D;
  private readonly particles: ParticleSystem3D;
  private readonly player: Player3D;
  private readonly reticle: SelectionReticle3D;
  private readonly sky: SkyDome3D;
  private readonly lights: LightingRig3D;
  private readonly backdrop = new IdleCadence(10);
  private readonly fpsBadge?: HTMLOutputElement;
  private readonly qa: boolean;
  private readonly pos: Vec2Logical = { ...PLAYER_SPAWN_LOGICAL };
  private readonly facing: Vec2Logical = { x: 0, y: 1 };
  private detail: QualityPresetConfig;
  private level!: LevelBuilder3D;
  private unitId: string;
  private defeated: readonly string[] = [];
  private pending?: UnitChange;
  private changing = false;
  private disposed = false;
  private locked = false;
  private arena = false;
  private debug = false;
  private motionTime = 0;
  private lastPosition = -Infinity;
  private lastStats = -Infinity;
  private width = 0;
  private height = 0;

  constructor(parent: HTMLElement, private readonly options: WorldOptions3D) {
    this.unitId = validUnit(options.unitId) ? options.unitId : 'g10-u01';
    const settings = readGraphicsSettings();
    const query = new URLSearchParams(typeof location === 'undefined' ? '' : location.search);
    this.debug = query.get('debug') === '1';
    this.qa = import.meta.env.DEV && query.get('qa3d') === '1';
    const biome = getBiomePreset(this.unitId);
    try {
      this.camera = this.engineTracker.track(new CameraController3D(options.cameraMode ?? settings.cameraMode));
      this.view = new RendererManager(parent, {
        quality: options.quality ?? settings.quality,
        onDetail: detail => this.applyDetail(detail),
        onResize: (w, h) => {
          this.backdrop.reset();
          this.width = w;
          this.height = h;
          this.camera.resize(w, h);
        },
      });
      const quality = this.view.preset;
      this.detail = quality;
      this.cache = this.engineTracker.track(new TextureCache3D(quality));
      this.particles = this.engineTracker.track(new ParticleSystem3D(quality));
      this.player = this.engineTracker.track(new Player3D({
        gender: options.gender, equipment: options.equipment, name: options.name, quality, particles: this.particles,
      }));
      this.reticle = new SelectionReticle3D(this.engineTracker);
      this.scene.add(this.particles.points, this.player.root, this.reticle.root);
      this.sky = this.engineTracker.track(new SkyDome3D(this.scene, biome));
      this.lights = this.engineTracker.track(new LightingRig3D(this.scene, biome, quality));
      this.input = this.engineTracker.track(new InputController3D(this.view.canvas, this.camera, {
        onTap: (x, y, drag) => {
          if (this.ix.locked) return;
          const id = this.level.picker.pick(x, y, this.camera.camera, this.view.canvas, drag);
          if (id) this.ix.handleEntityPointerClick(id);
        },
        onInteract: () => this.ix.triggerCurrentInteraction(),
        onCycle: () => this.ix.cycleNextCandidate(),
        onCameraMode: mode => this.setCameraMode(mode),
        onDebug: () => this.toggleDebug(),
      }));
      this.loop = new EngineLoop((dt, t) => this.simulate(dt, t), dt => this.render(dt));
      this.view.bindLoop(this.loop);
      this.fpsBadge = performanceBadge(parent);
      if (this.fpsBadge) this.fpsBadge.hidden = !settings.showFps;
      this.locked = !!options.movementLocked;
      this.loadAndBuildLevel({ ...options, unitId: this.unitId });
      this.bind();
      this.applyLock();
      this.loop.start();
    } catch (error) {
      this.destroy();
      throw error;
    }
  }

  private bind(): void {
    const on = <T>(event: string, callback: (value: T) => void) => {
      this.unbind.push(eventBus.on(event, callback));
    };
    on('lockMovement', (locked: boolean) => {
      this.locked = locked;
      this.applyLock();
    });
    on('setJoystick', (vec: Vec2Logical) => { if (!this.ix.locked) this.input.setJoystick(vec); });
    on('interactAction', () => this.ix.triggerCurrentInteraction());
    on('selectInteractiveZone', (id: string) => this.ix.selectInteractiveZone(id));
    on('cycleInteractiveZone', () => this.ix.cycleNextCandidate());
    on('toggleDebugPhysics', (enabled?: boolean) => this.toggleDebug(enabled));
    on('changeGender', (gender: Gender) => this.player.setGender(gender));
    on('updatePlayerEquipment', (gear: EquipmentState) => this.player.setEquipment(gear));
    on('updateCompletedPropIds', (ids: readonly string[]) => this.level.setCompletedProps(ids ?? []));
    on('updateUnitProgress', (value: number) => {
      const previous = this.ix.unitProgress;
      this.ix.setUnitProgress(value);
      this.level.syncGate(this.defeated);
      if (previous < 70 && this.ix.unitProgress >= 70 && !this.defeated.includes(this.level.config.climax.encounterId)) {
        const gate = this.level.landmarks.gate.root.position;
        if (this.player.root.position.distanceTo(gate) < 24) {
          this.camera.triggerShake(.16, .32);
          this.particles.emitBurst(gate, 44, '#64ffbd', 5, 5, 1);
        }
      }
    });
    on('updateDefeatedEnemyIds', (ids: readonly string[]) => {
      this.defeated = [...(ids ?? [])];
      this.level.syncDefeats(this.defeated);
      this.ix.setDefeatedEnemyIds(this.defeated);
    });
    on('changeUnit', (change: UnitChange) => {
      if (!validUnit(change?.unitId)) return;
      try { this.loadAndBuildLevel(change); }
      catch (error) { this.fail(error); }
    });
    on('setQualityLevel', (quality: QualityLevel) => this.setQuality(quality));
    on('setCameraMode', (mode: CameraMode) => this.setCameraMode(mode));
    on('setCameraOrbitDelta', ({ dx, dy }: { dx: number; dy: number }) => {
      if (!this.ix.locked) this.camera.orbit(dx, dy);
    });
    on('setShowFps', (showFps: boolean) => {
      saveGraphicsSettings({ showFps });
      if (this.fpsBadge) this.fpsBadge.hidden = !showFps;
      this.lastStats = -Infinity;
    });
    on('openDialogue', (id: string) => {
      const npc = this.level.npcs.find(n => n.config.id === id);
      if (!npc) return;
      this.camera.setFocusTarget(npc.root.position);
      this.player.setAnimation('interact', true);
      this.motionTime = .65;
    });
    on('openTraining', () => {
      this.level.landmarks.triggerStrikeWobble();
      this.camera.triggerShake(.15, .23);
      this.player.setAnimation('attack_slash', true);
      this.motionTime = .45;
    });
    on('combatStageActive', (active: boolean) => {
      this.arena = active;
      if (active) this.loop.pause('combat');
      else this.loop.resume('combat');
      this.applyLock();
    });
    // Development-only navigation for repeatable camera QA. Never modifies a
    // profile, encounter result or educational unlock, and absent in builds.
    if (import.meta.env.DEV && this.qa) {
      on('debugWorldWarp', ({ x, y, yaw = 0 }: Vec2Logical & { yaw?: number }) => {
        this.place({ x, y }, yaw);
        this.ix.update(this.pos, this.facing);
      });
    }
  }

  private applyLock(): void {
    const frozen = this.locked || this.arena;
    this.ix.setLocked(frozen);
    this.input.setLocked(frozen);
    if (frozen) {
      if (!this.motionTime) this.player.setMotion(this.yaw, false);
      this.reticle.update(0, null);
      this.player.setNameVisible(false);
    } else {
      this.camera.setFocusTarget(null);
      this.input.focus();
      this.ix.update(this.pos, this.facing);
    }
  }

  /** The interaction bus can synchronously request another lesson during a
   * reset. Coalesce requests; never let an earlier request win by finishing last. */
  private loadAndBuildLevel(change: UnitChange): void {
    this.pending = change;
    if (this.changing) return;
    this.changing = true;
    try {
      while (this.pending && !this.disposed) {
        const next = this.pending;
        this.pending = undefined;
        const config = getLevelConfig(next.unitId);
        const biome = getBiomePreset(config.unitId);
        this.level?.dispose();
        this.cache.clearUnit();
        this.particles.clear();
        this.unitId = config.unitId;
        this.defeated = [...(next.defeatedEnemyIds ?? [])];
        this.ix.loadLevel(config, next.unitProgress, this.defeated);
        if (this.pending || this.disposed) continue;
        this.sky.setBiome(biome);
        this.lights.setBiome(biome);
        this.view.setBloomStrength(biome.bloomStrength);
        this.level = new LevelBuilder3D(this.scene, config, biome, this.detail, this.cache, this.ix, this.defeated);
        this.backdrop.reset();
        this.level.setCompletedProps(next.completedPropIds ?? []);
        this.level.setDebug(this.debug);
        this.place(PLAYER_SPAWN_LOGICAL, 0);
      }
    } finally {
      this.changing = false;
    }
  }

  private place(target: Vec2Logical, cameraYaw: number): void {
    this.input.reset();
    const spawn = this.level.collision.resolveMovement(target.x, target.y, 0, 0, 0);
    Object.assign(this.pos, this.level.collision.isWalkable(spawn.x, spawn.y) ? spawn : PLAYER_SPAWN_LOGICAL);
    this.facing.x = 0;
    this.facing.y = 1;
    this.motionTime = 0;
    this.player.root.rotation.y = 0;
    this.player.setLogicalPosition(this.pos.x, this.pos.y);
    this.player.setMotion(0, false);
    this.reticle.update(0, null);
    this.camera.setFocusTarget(null);
    this.camera.setYaw(cameraYaw, true);
    this.camera.update(0, this.player.root.position, true);
    this.publishPosition(this.loop.elapsed);
  }

  private get yaw(): number {
    return Math.atan2(this.facing.x, this.facing.y);
  }

  private publishPosition(time: number): void {
    this.lastPosition = time;
    eventBus.emit('playerMoved', { x: Math.round(this.pos.x), y: Math.round(this.pos.y), yaw: this.yaw });
  }

  private simulate(dt: number, elapsed: number): void {
    this.level.simulate(dt);
    this.motionTime = Math.max(0, this.motionTime - dt);
    const { x, y, sprinting } = this.input.readMovement();
    const length = Math.hypot(x, y);
    let moving = false;
    if (!this.ix.locked && length > 0) {
      const speed = sprinting ? PLAYER_SPRINT_SPEED_PX : PLAYER_WALK_SPEED_PX;
      const next = this.level.collision.resolveMovement(this.pos.x, this.pos.y, x * speed, y * speed, dt);
      moving = Math.hypot(next.x - this.pos.x, next.y - this.pos.y) > 1e-5;
      this.facing.x = x / length;
      this.facing.y = y / length;
      Object.assign(this.pos, next);
      this.player.setLogicalPosition(next.x, next.y);
    }
    if (moving || !this.motionTime) this.player.setMotion(this.yaw, moving, sprinting);
    this.player.update(dt);
    this.ix.update(this.pos, this.facing);
    if (!this.ix.locked && elapsed - this.lastPosition >= .066) this.publishPosition(elapsed);
  }

  private render(dt: number): void | false {
    if (this.disposed) return;
    try {
      const focus = this.player.root.position;
      this.camera.update(dt, focus);
      this.lights.update(focus);
      this.sky.update(dt);
      this.particles.update(dt);
      this.level.present(dt, this.camera.camera, focus, this.pos, this.facing, this.width, this.height, this.view.preset.level);
      this.camera.updateOcclusion(this.level.landmarks.root, this.level.foliage.root, this.level.terrain.root);
      const target = this.ix.locked ? null : this.ix.currentNearZone;
      this.player.setNameVisible(!this.ix.locked && !target);
      this.reticle.update(dt, target);
      const sample = this.backdrop.sample(dt, this.locked && !this.motionTime);
      if (sample === null) return false;
      this.view.render(this.scene, this.camera.camera, sample);
      if (this.fpsBadge && !this.fpsBadge.hidden && this.loop.elapsed - this.lastStats >= .25) {
        this.lastStats = this.loop.elapsed;
        const { fps, drawCalls, triangles } = this.getStats();
        // The mobile minimap shares this row: keep the badge out of its way.
        const summary = fps + ' FPS' + (this.view.adaptive ? ' · Tự chỉnh' : '');
        this.fpsBadge.textContent = this.width < 960
          ? summary + '\n' + drawCalls + ' lượt vẽ · ' + triangles + ' △'
          : summary + ' · ' + drawCalls + ' lượt vẽ · ' + triangles + ' tam giác';
      }
      if (import.meta.env.DEV && this.qa) eventBus.emit('world3DFrame', this.getStats());
    } catch (error) { this.fail(error); }
  }

  private toggleDebug(enabled = !this.debug): void {
    this.debug = enabled;
    this.level.setDebug(enabled);
    eventBus.emit('showNotification', 'Chế độ Debug Hitbox & Vùng tương tác: ' + (enabled ? 'BẬT' : 'TẮT'));
  }

  setQuality(level: QualityLevel): void {
    if (this.disposed || !['low', 'medium', 'high'].includes(level)) return;
    this.view.setQuality(level);
    this.backdrop.reset();
    this.applyDetail(this.view.preset);
    eventBus.emit('qualityChanged', level);
  }

  private applyDetail(preset: QualityPresetConfig): void {
    this.detail = preset;
    this.lights.setQuality(preset);
    this.particles.setQuality(preset);
    this.cache.setQuality(preset);
    this.player.setQuality(preset);
    this.level.setQuality(preset, this.camera.camera);
  }

  setCameraMode(mode: CameraMode): void {
    if (this.disposed || !['isometric3d', 'thirdPerson', 'tactical'].includes(mode)) return;
    this.camera.setMode(mode);
    saveGraphicsSettings({ cameraMode: mode });
    eventBus.emit('cameraModeChanged', mode);
  }

  getCurrentUnitId(): string { return this.unitId; }
  getStats(): EnginePerformanceStats { return this.view.getStats(); }

  private fail(error: unknown): void {
    this.destroy();
    if (this.options.onWebGLFallback) this.options.onWebGLFallback(error);
    else throw error;
  }

  destroy(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.loop?.dispose();
    for (const off of this.unbind.splice(0)) off();
    this.fpsBadge?.remove();
    try { this.level?.dispose(); }
    finally {
      try { this.engineTracker.disposeAll(); }
      finally {
        this.scene.clear();
        this.view?.dispose();
      }
    }
  }
}
