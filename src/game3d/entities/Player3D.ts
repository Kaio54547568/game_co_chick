import { Group, Vector3 } from 'three';
import { CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js';
import type { EquipmentState, Gender } from '../../types/game';
import { PLAYER_SPAWN_LOGICAL } from '../core/Constants';
import { logicalToWorldXZ, type Vec2Logical } from '../core/CoordinateMapper';
import { getWalkHeight } from '../physics/TerrainHeight';
import type { Disposable, QualityLevel, QualityPresetConfig, RigAnimationState } from '../types';
import type { ParticleSystem3D } from '../vfx/ParticleSystem3D';
import { CharacterRig3D } from './CharacterRig3D';

type Quality = QualityLevel | QualityPresetConfig;

export interface Player3DOptions {
  gender: Gender;
  equipment?: EquipmentState;
  quality?: Quality;
  position?: Vec2Logical;
  particles?: Pick<ParticleSystem3D, 'emitFootstepDust'>;
  name?: string;
  showName?: boolean;
  combat?: boolean;
}

const AVATARS = {
  male: {
    name: 'Nam Tiêu Dao', hair: 'topknot',
    palette: { robe: '#1e3a4c', inner: '#f0e6d2', accent: '#10b981', gold: '#e6b349' },
  },
  female: {
    name: 'Nữ Linh Lung', hair: 'twin',
    palette: { robe: '#b91c1c', inner: '#fdf2e9', accent: '#59caa0', gold: '#f59e0b' },
  },
} as const;

function makeNameplate(name?: string): CSS2DObject {
  const badge = document.createElement('span');
  badge.textContent = name?.trim() || 'Thiếu Hiệp';
  badge.style.cssText = [
    'pointer-events:none', 'white-space:nowrap', 'overflow:hidden', 'text-overflow:ellipsis',
    'max-width:min(40vw,200px)', 'padding:2px 9px', 'font:600 12px/1.45 "Be Vietnam Pro",sans-serif',
    'color:#ffefbd', 'border:1px solid #ffdb8870', 'background:#231e20cf', 'border-radius:4px 12px',
    'text-shadow:0 1px 2px #160c08',
  ].join(';');
  const label = new CSS2DObject(badge);
  label.name = 'Nameplate:player';
  label.position.y = 2.65;
  label.center.set(.5, 1);
  return label;
}

/**
 * Track the player itself, not its children. The outer transform and badge live
 * across gender swaps; only the outgoing skeleton, costume and gear are retired.
 * The world owns movement/collision and the shared particle pool.
 */
export class Player3D implements Disposable {
  readonly root = new Group();
  private model: CharacterRig3D;
  private currentGender: Gender;
  private gear: EquipmentState;
  private quality: Quality;
  private readonly combat: boolean;
  private readonly particles?: Player3DOptions['particles'];
  private readonly label?: CSS2DObject;
  private readonly foot = new Vector3();
  private heading?: number;
  private stride = 0;
  private side = 1;
  private disposed = false;

  constructor(options: Player3DOptions) {
    this.gear = options.equipment ?? { weapon: null, accessory: null, manual: null };
    this.quality = options.quality ?? 'medium';
    this.combat = options.combat ?? false;
    this.particles = options.particles;
    this.currentGender = options.gender;
    this.root.name = 'Player3D';
    this.model = this.buildRig(options.gender);
    this.root.add(this.model.root);
    if (!this.combat || options.position) {
      const spawn = options.position ?? PLAYER_SPAWN_LOGICAL;
      this.setLogicalPosition(spawn.x, spawn.y);
    }
    if ((options.showName ?? !this.combat) && typeof document !== 'undefined') {
      this.label = makeNameplate(options.name);
      this.root.add(this.label);
    }
  }

  private buildRig(gender: Gender) {
    const { name, hair, palette } = AVATARS[gender];
    const rig = new CharacterRig3D({
      gender, hair, palette, quality: this.quality, equipment: this.gear, combat: this.combat,
    });
    rig.root.name = name;
    return rig;
  }

  get rig() { return this.model; }
  get gender() { return this.currentGender; }
  get equipment() { return this.gear; }

  setGender(gender: Gender): void {
    if (this.disposed || gender === this.currentGender) return;
    const next = this.buildRig(gender);
    next.setAnimation(this.model.animator.state);
    const previous = this.model;
    this.model = next;
    this.currentGender = gender;
    this.root.add(next.root);
    previous.dispose();
  }

  setEquipment(equipment: EquipmentState): void {
    if (this.disposed) return;
    this.gear = equipment;
    this.model.setEquipment(equipment);
  }

  setQuality(quality: Quality): void {
    if (this.disposed) return;
    this.quality = quality;
    this.model.setQuality(quality);
  }

  /** Hide when the desktop interaction prompt occupies the same space. */
  setNameVisible(visible: boolean): void {
    if (this.label) this.label.visible = visible;
  }

  setLogicalPosition(x: number, y: number, treadHeightM = 0): void {
    const world = logicalToWorldXZ(x, y);
    this.root.position.set(world.x, getWalkHeight(world.x, world.z, treadHeightM), world.z);
  }

  /** yaw = atan2(directionX, directionZ); use resolved motion, not key state. */
  setMotion(yaw: number, moving: boolean, sprinting = false): void {
    if (Number.isFinite(yaw)) this.heading = yaw;
    const next = moving ? (sprinting ? 'sprint' : 'walk') : 'idle';
    if (next !== this.model.animator.state) this.setAnimation(next);
  }

  setAnimation(state: RigAnimationState, restart = false): void {
    if (this.disposed) return;
    if (state !== 'walk' && state !== 'sprint') this.stride = 0;
    this.model.setAnimation(state, restart);
  }

  update(dt: number): void {
    if (this.disposed || !Number.isFinite(dt) || dt <= 0) return;
    dt = Math.min(dt, .05);
    if (this.heading !== undefined) {
      const turn = this.heading - this.root.rotation.y;
      this.root.rotation.y += Math.atan2(Math.sin(turn), Math.cos(turn)) * (1 - Math.exp(-18 * dt));
    }
    this.model.update(dt);

    // One heel strike per half-cycle, alternating on the local right axis.
    const gait = this.model.animator.state;
    if (!this.particles || (gait !== 'walk' && gait !== 'sprint')) return;
    this.stride += dt * (gait === 'sprint' ? 12.5 : 8.5);
    if (this.stride < Math.PI) return;
    this.stride -= Math.PI;
    this.side *= -1;
    this.foot.set(this.side * .16, .03, -.15).applyQuaternion(this.root.quaternion).add(this.root.position);
    this.particles.emitFootstepDust(this.foot);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.label?.removeFromParent();
    this.root.removeFromParent();
    this.model.dispose();
  }
}
