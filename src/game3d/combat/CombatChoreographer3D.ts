import {
  AdditiveBlending, DoubleSide, Group, Mesh, MeshBasicMaterial, PerspectiveCamera, PlaneGeometry,
  Scene, SphereGeometry, Vector3
} from 'three';
import { ResourceTracker } from '../core/ResourceTracker';
import type { Combat3DActionEvent, Disposable, QualityPresetConfig, RigAnimationState } from '../types';
import { ParticleSystem3D } from '../vfx/ParticleSystem3D';
import { createBossBarrierMaterial, createGroundAuraMaterial, createVfxClock } from '../vfx/Shaders';
import { SlashRibbon3D } from '../vfx/SlashRibbon3D';
import { Joinery, step, TAU, type Point } from '../world/landmarks/SonMon3D';

export type TacticalBuff = Extract<Combat3DActionEvent, { type: 'tactical_buff' }>['buff'];
export type DuelAction = Combat3DActionEvent & { buff?: TacticalBuff };
interface Fighter {
  root: Group;
  setAnimation(state: RigAnimationState, restart?: boolean): void;
  update(dt: number): void;
  setBossPhase?(phase: number, immediate?: boolean): void;
}

export const durationOf = (action: DuelAction): number => {
  switch (action.type) {
    case 'intro': return .9;
    case 'player_attack': return action.isCrit ? 1.15 : .85;
    case 'enemy_attack': return .85;
    case 'tactical_buff': return .7;
    case 'boss_phase2': return 2;
    case 'victory': return 1.4;
    case 'defeat': return 1;
  }
};

export function comboColor(combo: number, crit: boolean): number {
  if (combo >= 4) return 0xffb116;
  if (combo === 3) return 0x318aff;
  if (combo === 2) return 0x10f998;
  return crit ? 0xffcc45 : 0x56efff;
}

function ease(t: number, a: number, b: number) {
  const k = Math.min(1, Math.max(0, (t - a) / (b - a)));
  return k * k * (3 - 2 * k);
}
function pulse(t: number, a: number, b: number, c: number, d: number) {
  return ease(t, a, b) - ease(t, c, d);
}

function lightMesh(b: Joinery, color: number, name: string) {
  const mesh = new Mesh(b.geometry(), new MeshBasicMaterial({
    color, side: DoubleSide, transparent: true, depthWrite: false, blending: AdditiveBlending,
  }));
  mesh.name = name;
  mesh.material.forceSinglePass = true;
  return mesh;
}

function bindings() {
  const links = new Joinery();
  for (let i = 0; i < 48; i++) {
    const a = i * TAU / 16, y = .29 + i * .048;
    const point = (u: number, v: number): Point => {
      const r = 1.08 + (i % 2 ? v : 0);
      return [Math.sin(a + u) * r, y + (i % 2 ? 0 : v) + u * .1, Math.cos(a + u) * r];
    };
    for (const s of [-1, 1]) {
      links.rod(point(0, s * .079), point(.25, 0), .025, 0xffffff, .022, 4, false);
      links.rod(point(0, s * .079), point(-.25, 0), .025, 0xffffff, .022, 4, false);
    }
  }
  return lightMesh(links, 0xd175ff, 'Tỏa hồn liên');
}

function swordLight() {
  const b = new Joinery();
  for (let i = 0; i < 8; i++) {
    const a = i * TAU / 8, x = Math.sin(a) * .83, z = Math.cos(a) * .83;
    b.drum(x, .1, z, .026, .29, 0xffffff, .033, 4);
    b.rod([x - .17, .39, z], [x + .17, .39, z], .033, 0xffffff, .033, 4);
    b.drum(x, .39, z, .073, 1.47, 0xffffff, 0, 4);
  }
  return lightMesh(b, 0xffce42, 'Kiếm khí');
}

function stormPillars() {
  const b = new Joinery();
  for (let j = 0; j < 6; j++) {
    const x = -6.4 + j * 2.52, z = -1.6 - Math.cos(j * 6.13);
    const at = (k: number): Point =>
      [x + Math.sin(j * 2 + k * 5.1) * .38, k * .54, z + Math.cos(j * 6 + k) * .39];
    for (let k = 0; k < 14; k++) {
      b.rod(at(k), at(k + 1), .025 + k * .003, 0xffffff, .051, 4, false);
      if (k % 4 === 2) b.rod(at(k), [x - .64, k * .54 - .88, z + .32], .039, 0xffffff, 0, 4);
    }
  }
  return lightMesh(b, 0xff3558, 'Thiên lôi');
}

function goldSeals() {
  const b = new Joinery();
  for (let j = 0; j < 24; j++) {
    const x = Math.sin(j * 2.4) * .85, y = (j * .532) % 1.92, z = Math.cos(j * 2.4) * .78;
    for (let i = 0; i < 3; i++) {
      const dx = (i + j) % 2 ? .08 : .041;
      b.rod([x - dx, y + .054 * i, z], [x + dx, y + .054 * i, z], .015, 0xffffff, .014, 4, false);
    }
  }
  return lightMesh(b, 0xffc74a, 'Kim tự');
}

/**
 * A visual timeline, never a second combat simulation. Owns the effects but
 * borrows both actors and camera. No timers: a new answer can always interrupt
 * a previous animation; visibility, pause and unmount freeze the same clock.
 */
export class CombatChoreographer3D implements Disposable {
  private readonly resources = new ResourceTracker();
  private readonly clock = createVfxClock();
  private readonly ribbon = this.resources.track(new SlashRibbon3D());
  private readonly dust: ParticleSystem3D;
  private readonly ward = new Mesh(new SphereGeometry(1.41, 24, 14), createBossBarrierMaterial(false, this.clock));
  private readonly shock = new Mesh(new PlaneGeometry(2, 2).rotateX(-Math.PI / 2),
    createGroundAuraMaterial('#ffcb44', this.clock));
  private readonly swords = swordLight();
  private readonly chain = bindings();
  private readonly bolts = stormPillars();
  private readonly seals = goldSeals();
  private readonly target = new Vector3();
  private action?: DuelAction;
  private t = 0;
  private hit = false;
  private transformed = false;
  private phaseQueued = false;
  private disposed = false;
  private defeated = false;
  private readonly hasBoss: boolean;
  private readonly reducedMotion: boolean;
  rage = 0;
  shade = 0;

  constructor(scene: Scene, private readonly camera: PerspectiveCamera,
    private readonly player: Fighter, private readonly enemy: Fighter, quality: QualityPresetConfig,
    reducedMotion = false) {
    this.hasBoss = Boolean(enemy.setBossPhase);
    this.reducedMotion = reducedMotion;
    this.dust = this.resources.track(new ParticleSystem3D(quality));
    this.ward.name = 'Hộ thể';
    this.ward.material.uniforms.uColor.value.setHex(0x19ffae);
    this.shock.name = 'Dư chấn';
    scene.add(this.dust.points, this.ribbon.mesh, ...this.resources.track([
      this.ward, this.shock, this.chain, this.swords, this.bolts, this.seals,
    ]));
    this.cancel();
  }

  get current() { return this.action?.type ?? null; }
  get attackConnected() {
    return this.hit && (this.current === 'player_attack' || this.current === 'enemy_attack');
  }
  get elapsed() { return this.t; }
  get phase() { return this.transformed ? 2 : 1; }
  setQuality(quality: QualityPresetConfig) { this.dust.setQuality(quality); }

  /** The overlay starts its 2.4s banner on the same render as a lethal hit.
   * Keep the blade contact first, then spend the remaining 2s on the storm. */
  queuePhase2() {
    if (this.disposed || this.transformed || !this.hasBoss || this.current === 'boss_phase2') return;
    if (this.current === 'player_attack' && this.t < .4) this.phaseQueued = true;
    else this.play({ type: 'boss_phase2' });
  }

  setPhase(phase: number) {
    if (!this.hasBoss || this.disposed) return;
    this.transformed = phase >= 2;
    this.phaseQueued = false;
    this.rage = this.transformed ? 1 : 0;
    this.enemy.setBossPhase?.(phase, true);
  }

  play(action: DuelAction) {
    if (this.disposed) return;
    this.cancel();
    this.action = action;
    switch (action.type) {
      case 'player_attack':
        this.player.setAnimation(action.isCrit ? 'attack_crit' : 'attack_slash', true);
        break;
      case 'enemy_attack':
        this.enemy.setAnimation('attack_slash', true);
        break;
      case 'victory':
        this.player.setAnimation('victory', true);
        this.enemy.setAnimation('defeat', true);
        break;
      case 'defeat': this.player.setAnimation('defeat', true); break;
      case 'boss_phase2': this.enemy.setAnimation('interact', true); break;
    }
    this.pose(0);
  }

  cancel() {
    if (this.disposed) return;
    this.phaseQueued = this.hit = this.defeated = false;
    this.shade = this.t = 0;
    this.rage = this.transformed ? 1 : 0;
    this.action = undefined;
    this.player.setAnimation('idle');
    this.enemy.setAnimation('idle');
    this.ribbon.stop();
    this.dust.clear();
    this.pose(0);
  }

  update(delta: number) {
    const dt = step(delta);
    if (this.disposed || !dt) return;
    this.clock.value += dt;
    this.dust.update(dt);
    this.ribbon.update(dt);
    const a = this.action;
    let rigDt = dt;
    if (a) {
      const before = this.t;
      const duration = durationOf(a);
      this.t = Math.min(duration, before + dt);
      if (a.type === 'player_attack' || a.type === 'enemy_attack') {
        const crit = a.type === 'player_attack' && a.isCrit;
        const impact = crit ? .32 : .24;
        if (crit) {
          // Integrate the interval overlap, not a fixed number of frozen frames.
          rigDt -= Math.max(0, Math.min(this.t, .4) - Math.max(before, .32));
        }
        if (!this.hit && this.t >= impact - 1e-8) this.impact(a);
      } else if (a.type === 'boss_phase2' && !this.hit && this.t >= .52) {
        this.hit = true;
        this.transformed = true;
        this.enemy.setBossPhase?.(2);
        this.dust.emitBurst(this.target.set(3.6, .6, 0), 90, 0xff2356, 5, 1, 1.25);
      } else if (a.type === 'victory' && !this.hit && this.t >= .44) {
        this.hit = true;
        this.dust.emitBurst(this.target.set(3.6, .98, 0), 76, 0xffcb45, 2.7, -3, .93);
      }
      if (this.phaseQueued && this.t >= .4 - 1e-8) this.play({ type: 'boss_phase2' });
      else if (this.t >= duration - 1e-8) {
        this.defeated = a.type === 'victory';
        this.action = undefined;
        this.rage = this.transformed ? 1 : 0;
        this.shade = a.type === 'defeat' ? 1 : 0;
        if (a.type !== 'victory' && a.type !== 'defeat') {
          this.player.setAnimation('idle');
          this.enemy.setAnimation('idle');
        }
      }
    }
    this.player.update(Math.max(0, rigDt));
    this.enemy.update(Math.max(0, rigDt));
    this.pose(this.t);
  }

  private impact(a: Extract<DuelAction, { type: 'player_attack' | 'enemy_attack' }>) {
    this.hit = true;
    const ours = a.type === 'player_attack';
    const crit = ours && a.isCrit;
    const tint = ours ? comboColor(a.combo, a.isCrit) : 0xff244a;
    const at = this.target.set(ours ? 3.47 : -3.48, ours && this.hasBoss ? 1.65 : 1.27, ours ? .47 : .97);
    this.ribbon.mesh.rotation.y = ours ? 0 : Math.PI;
    this.ribbon.play(at, tint, crit ? .51 : .32, crit ? 1.36 : .89);
    this.dust.emitBurst(at, crit ? 90 : 35, tint, crit ? 7.5 : 5.1, 7, crit ? .75 : .53);
    if (!ours) this.dust.emitBurst(at, 16, 0x8dffff, 4, 9, .35);
    (ours ? this.enemy : this.player).setAnimation('hit_react', true);
  }

  private wave(t: number, start: number, length: number, color: number, radius: number) {
    const progress = ease(t, start, start + length);
    this.shock.visible = progress > 0 && progress < 1;
    if (!this.shock.visible) return;
    this.shock.position.set(3.6, .05, -.2);
    this.shock.scale.setScalar(.75 + progress * radius);
    this.shock.material.uniforms.uColor.value.setHex(color);
    this.shock.material.uniforms.uOpacity.value = 1 - progress;
  }

  private buff(buff: TacticalBuff, t: number) {
    if (t >= .7) return;
    const mesh = buff === 'shield' ? this.ward : buff === 'weaken' ? this.chain : this.swords;
    mesh.visible = true;
    mesh.position.copy(buff === 'weaken' ? this.enemy.root.position : this.player.root.position);
    const amount = pulse(t, 0, .11, .47, .7);
    mesh.rotation.y = 4 * t;
    mesh.scale.setScalar(.76 + .24 * amount);
    if (buff === 'shield') {
      this.ward.position.y += 1.03;
      this.ward.material.uniforms.uOpacity.value = amount * .27;
    } else {
      (buff === 'weaken' ? this.chain : this.swords).material.opacity = amount * .85;
      if (buff === 'atk_boost') mesh.position.y += t * 1.82;
    }
  }

  /** Absolute poses avoid drift on camera shake, interruptions and resize. */
  private pose(t: number) {
    const hero = this.player.root, foe = this.enemy.root, a = this.action;
    hero.position.set(-3.6, 0, .4);
    foe.position.set(3.6, 0, -.2);
    hero.rotation.y = Math.PI / 2;
    foe.rotation.y = -Math.PI / 2;
    foe.scale.setScalar(1);
    foe.visible = !this.defeated;
    this.ward.visible = this.chain.visible = this.swords.visible = false;
    this.shock.visible = this.bolts.visible = this.seals.visible = false;

    let sweep = 0, zoom = 1, x = 0, y = 0, z = 0, shake = 0;
    switch (a?.type) {
      case 'intro': {
        const wide = 1 - ease(t, 0, .9);
        x = -2.1 * wide; y = 1.42 * wide; z = 2.1 * wide;
        break;
      }
      case 'player_attack': {
        const crit = a.isCrit;
        const reach = crit ? pulse(t, .05, .32, .53, 1.04) : pulse(t, .03, .24, .39, .79);
        hero.position.x += 5 * reach;
        hero.position.z -= .32 * reach;
        const stagger = crit ? pulse(t, .4, .51, .54, .96) : pulse(t, .24, .34, .38, .72);
        foe.position.x += (crit ? .64 : .28) * stagger;
        if (crit) {
          const punch = pulse(t, .09, .34, .51, 1.06);
          y = .22 * punch;
          sweep = 2.4 * punch;
          zoom += .27 * punch;
          shake = .45 * pulse(t, .39, .45, .45, .72);
          this.wave(t, .32, .67, comboColor(a.combo, true), 3.78);
        }
        break;
      }
      case 'enemy_attack': {
        const attack = pulse(t, .025, .24, .4, .8);
        foe.position.x -= 5 * attack;
        foe.position.z += .42 * attack;
        hero.position.x -= .38 * pulse(t, .24, .33, .39, .73);
        shake = .3 * pulse(t, .24, .28, .28, .52);
        break;
      }
      case 'boss_phase2': {
        const focus = pulse(t, 0, .73, 1.16, 2);
        sweep = 3 * focus;
        x = -2.34 * focus; y = -1.52 * focus; z = -.77 * focus;
        zoom += .14 * focus;
        this.rage = ease(t, .08, .67);
        this.bolts.visible = t >= .42 && t < 1.55;
        this.bolts.material.opacity = pulse(t, .42, .58, .96, 1.55) * (.69 + .23 * Math.sin(16 * t));
        this.bolts.rotation.y = Math.sin(9 * t) * .085;
        this.wave(t, .49, .98, 0xbd1958, 8.3);
        break;
      }
      case 'victory': {
        const orbit = pulse(t, .04, .79, 1.05, 1.4);
        sweep = -2.56 * orbit; x = 4.2 * orbit; y = -1.54 * orbit;
        zoom += .48 * orbit;
        const dissolve = ease(t, .42, 1.13);
        foe.scale.setScalar(1 - .99 * dissolve);
        foe.position.y += dissolve * 1.48;
        foe.visible = dissolve < 1;
        this.seals.visible = t > .36;
        this.seals.position.set(3.6, dissolve * 2.3, -.2);
        this.seals.rotation.y = t * 3;
        this.seals.material.opacity = pulse(t, .36, .52, .92, 1.4);
        break;
      }
      case 'defeat':
        this.shade = ease(t, 0, 1);
        break;
    }
    if (a?.buff) this.buff(a.buff, t);

    const motion = this.reducedMotion ? 0 : 1;
    const drift = this.clock.value;
    const cam = this.camera;
    cam.position.set((Math.sin(drift * .38) * .24 + x + Math.sin(t * 97) * shake * .29) * motion,
      3.6 + (y + Math.sin(drift * .5) * .048 + Math.cos(t * 83) * shake * .22) * motion,
      11.5 + (z + this.shade * 2.16) * motion);
    cam.lookAt(sweep * motion, (this.hasBoss ? 1.87 : 1.4) + (y > 0 && a?.type === 'player_attack' ? y * motion : 0), 0);
    // Fit both fighters on narrow stages. On panoramic stages, crop spare sky
    // rather than reducing the duel to a thumbnail in the middle of the HUD.
    const desired = Math.min(this.hasBoss ? 1.41 : 1.8,
      Math.max(.1, cam.aspect) * (this.hasBoss ? .63 : .678)) * (1 + (zoom - 1) * motion);
    if (cam.zoom !== desired) {
      cam.zoom = desired;
      cam.updateProjectionMatrix();
    }
  }

  dispose() {
    if (this.disposed) return;
    this.cancel();
    this.disposed = true;
    this.resources.dispose();
  }
}
