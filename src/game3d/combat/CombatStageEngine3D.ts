import { PerspectiveCamera, Scene } from 'three';
import type { CombatEnemy, EquipmentState, Gender } from '../../types/game';
import { getLevelConfig, type LevelEnemyConfig } from '../../game/levels/levelConfig';
import { EngineLoop } from '../core/EngineLoop';
import { IdleCadence } from '../core/IdleCadence';
import { RendererManager } from '../core/RendererManager';
import { ResourceTracker } from '../core/ResourceTracker';
import { createBoss3D } from '../entities/Boss3DFactory';
import { createEnemy3D } from '../entities/Enemy3DFactory';
import { Player3D } from '../entities/Player3D';
import type { Disposable, QualityLevel, QualityPresetConfig } from '../types';
import { CombatArenaBuilder3D } from './CombatArenaBuilder3D';
import { CombatChoreographer3D, type DuelAction } from './CombatChoreographer3D';

export interface CombatStageOptions {
  unitId: string;
  encounterId?: string;
  playerGender: Gender;
  playerEquipment: EquipmentState;
  enemy: CombatEnemy;
  quality: QualityLevel;
  bossPhase: number;
  paused?: boolean;
}

export function buildDuelEnemy({ unitId, enemy, encounterId, quality }:
  Pick<CombatStageOptions, 'unitId' | 'enemy' | 'encounterId' | 'quality'>) {
  const { enemies, climax } = getLevelConfig(unitId);
  if (enemy.isBoss || enemy.id.startsWith('climax_') ||
    encounterId === climax.encounterId || enemy.id === climax.enemy.id) {
    return createBoss3D(enemy, { combat: true, quality });
  }
  const authored = enemies.find(row => row.encounterId === encounterId)
    ?? enemies.find(row => row.enemyId === enemy.id || row.encounterId === enemy.id)
    ?? enemies.find(row => row.spritePath === enemy.spriteKey);
  // Legacy encounters may only have a CombatEnemy. Do not silently replace
  // them with an unrelated "first enemy" or mutate the domain encounter.
  const visual: LevelEnemyConfig = authored ?? {
    ...enemy, encounterId: encounterId ?? unitId + '_enc_' + enemy.id,
    enemyId: enemy.id, concept: enemy.title, spritePath: enemy.spriteKey,
    x: 0, y: 0, patrolRange: { minX: 0, maxX: 0 },
  };
  return createEnemy3D(visual, { unitId, combat: true, quality });
}

/** The stage owns one short-lived renderer and one loop. It never updates
 * gameplay state or queues questions, even on WebGL loss or a slow device. */
export class CombatStageEngine3D implements Disposable {
  private readonly resources = new ResourceTracker();
  private readonly scene = new Scene();
  private readonly camera = new PerspectiveCamera(38, 1, .1, 145);
  private readonly view: RendererManager;
  private readonly arena: CombatArenaBuilder3D;
  private readonly hero: Player3D;
  private readonly foe: ReturnType<typeof buildDuelEnemy>;
  private readonly loop: EngineLoop;
  private readonly waiting = new IdleCadence(30, .25);
  readonly choreography: CombatChoreographer3D;
  private disposed = false;

  constructor(parent: HTMLElement, options: CombatStageOptions) {
    const { unitId, playerGender, playerEquipment, quality, bossPhase } = options;
    this.view = new RendererManager(parent, {
      quality, labels: false, maxPixelRatio: 1.75,
      onDetail: detail => this.applyDetail(detail),
      onResize: (width, height) => {
        this.waiting.reset();
        this.camera.aspect = width / height;
        this.camera.updateProjectionMatrix();
      },
    });
    try {
      const { scene, view, resources } = this;
      this.arena = resources.track(new CombatArenaBuilder3D(scene, unitId, view.preset));
      view.setBloomStrength(this.arena.bloomStrength);
      this.hero = resources.track(new Player3D({
        gender: playerGender, equipment: playerEquipment, quality, combat: true, showName: false,
      }));
      this.foe = resources.track(buildDuelEnemy(options));
      scene.add(this.hero.root, this.foe.root);
      const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      this.choreography = resources.track(new CombatChoreographer3D(scene, this.camera,
        this.hero, this.foe, view.preset, reduce));
      this.choreography.setPhase(bossPhase);
      this.play({ type: 'intro' });
      this.loop = resources.track(new EngineLoop(dt => this.update(dt), dt => this.render(dt)));
      view.bindLoop(this.loop);
      this.update(0);
      this.render(0);
      if (options.paused) this.pause();
      this.loop.start();
    } catch (error) {
      releaseStage(this.resources, this.view);
      throw error;
    }
  }

  get canvas() { return this.view.canvas; }
  getStats() { return this.view.getStats(); }
  private onContactFrame?: () => void;
  play(action: DuelAction, onContactFrame?: () => void) {
    this.waiting.reset();
    // The React bridge also passes a callback for buffs/intro, which never
    // have an impact frame. Do not keep an unfulfillable pending hit.
    this.onContactFrame = action.type === 'player_attack' || action.type === 'enemy_attack'
      ? onContactFrame : undefined;
    this.choreography.play(action);
  }
  pause() { this.loop.pause(); }
  resume() { this.loop.resume(); }

  setAvatar(gender: Gender, equipment: EquipmentState) {
    if (gender !== this.hero.gender) this.hero.setGender(gender);
    if (equipment !== this.hero.equipment) this.hero.setEquipment(equipment);
  }

  setQuality(level: QualityLevel) {
    if (this.disposed || this.view.preset.level === level) return;
    this.view.setQuality(level, false);
    this.waiting.reset();
    this.applyDetail(this.view.preset);
  }

  private applyDetail(detail: QualityPresetConfig) {
    this.arena.setQuality(detail);
    this.choreography.setQuality(detail);
    this.hero.setQuality(detail);
    this.foe.setQuality(detail);
  }

  private update(dt: number) {
    this.choreography.update(dt);
    this.arena.update(dt, this.choreography.rage, this.choreography.shade);
  }

  private render(dt: number): void | false {
    // The first frame of an action and every pending contact bypass the cap.
    const waiting = !this.choreography.current && !this.onContactFrame;
    const sample = this.waiting.sample(dt, waiting);
    if (sample === null) return false;
    this.arena.setView(this.camera);
    this.view.render(this.scene, this.camera, sample);
    if (this.onContactFrame && this.choreography.attackConnected) {
      const presented = this.onContactFrame;
      this.onContactFrame = undefined;
      presented();
    }
    // Stable markers for the headless QA suite; no per-frame React state.
    const data = this.canvas.dataset, action = this.choreography.current ?? 'idle';
    const phase = String(this.choreography.phase);
    if (data.stageAction !== action) data.stageAction = action;
    if (data.stagePhase !== phase) data.stagePhase = phase;
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.loop.stop();
    releaseStage(this.resources, this.view);
  }
}

function releaseStage(resources: ResourceTracker, view: RendererManager) {
  try { resources.dispose(); }
  finally { view.dispose(); }
}
