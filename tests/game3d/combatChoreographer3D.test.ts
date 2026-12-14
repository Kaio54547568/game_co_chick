import { afterEach, describe, expect, it, vi } from 'vitest';
import { Group, Mesh, PerspectiveCamera, Scene, Vector3 } from 'three';
import { getLevelConfig } from '../../src/game/levels/levelConfig';
import { CombatArenaBuilder3D } from '../../src/game3d/combat/CombatArenaBuilder3D';
import { CombatChoreographer3D, comboColor, durationOf } from '../../src/game3d/combat/CombatChoreographer3D';
import { buildDuelEnemy } from '../../src/game3d/combat/CombatStageEngine3D';
import { EngineLoop } from '../../src/game3d/core/EngineLoop';
import { CombatTurnGate } from '../../src/services/combatTurnGate';
import { QUALITY_PRESETS } from '../../src/game3d/core/QualityManager';
import { Player3D } from '../../src/game3d/entities/Player3D';
import type { Combat3DActionEvent, RigAnimationState } from '../../src/game3d/types';

function fighter() {
  return {
    root: new Group(), setAnimation: vi.fn((_state: RigAnimationState, _restart?: boolean) => { }),
    update: vi.fn((_dt: number) => { }), setBossPhase: vi.fn((_n: number) => { })
  };
}

function setup() {
  const scene = new Scene(), camera = new PerspectiveCamera(38, 2, .1, 145);
  const hero = fighter(), foe = fighter();
  scene.add(hero.root, foe.root);
  const duel = new CombatChoreographer3D(scene, camera, hero, foe, QUALITY_PRESETS.high);
  return { scene, camera, hero, foe, duel };
}

const crit = { type: 'player_attack', combo: 2, isCrit: true, damage: 41 } as const;
const actions: Combat3DActionEvent[] = [
  { type: 'intro' },
  { type: 'player_attack', combo: 1, isCrit: false, damage: 20 },
  crit, { ...crit, combo: 3 }, { ...crit, combo: 4 },
  { type: 'enemy_attack', damage: 5 },
  { type: 'tactical_buff', buff: 'shield' }, { type: 'tactical_buff', buff: 'atk_boost' },
  { type: 'tactical_buff', buff: 'weaken' },
  { type: 'boss_phase2' }, { type: 'victory' }, { type: 'defeat' },
];

describe('Lôi đài · visual timeline', () => {
  it.each(actions)('plays %j once and returns to the exact stage anchors', action => {
    const { scene, camera, hero, foe, duel } = setup();
    duel.play(action);
    for (let i = 0; i < Math.round(durationOf(action) * 60); i++) {
      expect(duel.current).toBe(action.type);
      duel.update(1 / 60);
      scene.updateMatrixWorld(true);
      camera.updateMatrixWorld();
      let finite = camera.matrixWorld.elements.every(Number.isFinite);
      scene.traverse(node => { finite &&= node.matrixWorld.elements.every(Number.isFinite); });
      expect(finite).toBe(true);
    }
    expect(duel.current).toBeNull();
    expect(hero.root.position.toArray()).toEqual([-3.6, 0, .4]);
    expect(foe.root.position.toArray()).toEqual([3.6, 0, -.2]);
    expect(hero.root.rotation.y).toBe(Math.PI / 2);
    expect(foe.root.rotation.y).toBe(-Math.PI / 2);
    expect(hero.root.scale.toArray()).toEqual([1, 1, 1]);
    expect(foe.root.scale.toArray()).toEqual([1, 1, 1]);
    if (action.type === 'boss_phase2') expect(foe.setBossPhase).toHaveBeenCalledWith(2);
    if (action.type === 'victory') expect(foe.root.visible).toBe(false);
    if (action.type === 'defeat') expect(duel.shade).toBe(1);
    duel.cancel();
    expect(foe.root.visible).toBe(true);
    expect(duel.shade).toBe(0);
    duel.dispose();
    duel.dispose();
    expect(scene.children).toEqual([hero.root, foe.root]);
  });

  it('distinguishes combo tiers and freezes rig time for exactly 80ms on a critical', () => {
    expect([1, 2, 3, 4, 5].map(n => comboColor(n, true))).toEqual([0xffcc45, 0x10f998, 0x318aff, 0xffb116, 0xffb116]);
    const { scene, hero, foe, duel } = setup();
    duel.play(crit);
    for (let i = 0; i < 8; i++) duel.update(.05);
    expect(hero.root.position.x).toBeCloseTo(1.4);
    expect(hero.setAnimation).toHaveBeenCalledWith('attack_crit', true);
    expect(foe.setAnimation.mock.calls.filter(([name]) => name === 'hit_react')).toHaveLength(1);
    expect(hero.update.mock.calls.reduce((s, [dt]) => s + dt, 0)).toBeCloseTo(.32, 8);
    expect(scene.getObjectByName('Nguyệt trảm')?.visible).toBe(true);
    expect(scene.getObjectByName('Dư chấn')?.visible).toBe(true);
    duel.dispose();
  });

  it('rejects invalid steps, limits long frames and cancels interrupted hits and buffs', () => {
    const { scene, duel, foe } = setup();
    duel.play({ ...crit, buff: 'weaken' });
    for (const dt of [-1, NaN, 0, Infinity]) duel.update(dt);
    expect(duel.elapsed).toBe(0);
    duel.update(200);
    expect(duel.elapsed).toBe(.05);
    expect(scene.getObjectByName('Tỏa hồn liên')?.visible).toBe(true);
    duel.play({ type: 'enemy_attack', damage: 5 });
    expect(scene.getObjectByName('Tỏa hồn liên')?.visible).toBe(false);
    for (let i = 0; i < 40; i++) duel.update(.04);
    expect(foe.setAnimation).not.toHaveBeenCalledWith('hit_react', true);
    duel.dispose();
    duel.play(crit);
    expect(duel.current).toBeNull();
  });

  it('keeps a lethal strike before the 2s boss sequence and persists the storm across turns', () => {
    const { foe, duel } = setup();
    duel.play(crit);
    duel.queuePhase2();
    for (let i = 0; i < 7; i++) duel.update(.05);
    expect(foe.setAnimation).toHaveBeenCalledWith('hit_react', true);
    expect(duel.current).toBe('player_attack');
    duel.update(.05);
    expect(duel.current).toBe('boss_phase2');
    for (let i = 0; i < 40; i++) { duel.queuePhase2(); duel.update(.05); }
    expect(foe.setBossPhase).toHaveBeenCalledTimes(1);
    expect(duel.current).toBeNull();
    duel.play({ type: 'enemy_attack', damage: 7 });
    expect(duel.rage).toBe(1);
    duel.dispose();
  });

  it('frames the arena and real combat actors with bounded resources; disposes cleanly', () => {
    const unitId = 'g12-u10', level = getLevelConfig(unitId);
    const scene = new Scene(), camera = new PerspectiveCamera(38, 2, .1, 145);
    const arena = new CombatArenaBuilder3D(scene, unitId, QUALITY_PRESETS.low);
    const hero = new Player3D({ gender: 'female', combat: true });
    const boss = buildDuelEnemy({ unitId, enemy: level.climax.enemy, quality: 'low' });
    const duel = new CombatChoreographer3D(scene, camera, hero, boss, QUALITY_PRESETS.low);
    scene.add(hero.root, boss.root);
    duel.play({ type: 'boss_phase2' });
    for (let i = 0; i < 47; i++) {
      duel.update(.05);
      arena.update(.05, duel.rage, duel.shade);
    }
    expect(boss.root.userData.phase).toBe(2);
    for (const aspect of [1.12, 1.78, 2.5, 3.2]) {
      camera.aspect = aspect;
      camera.updateProjectionMatrix();
      duel.update(1 / 60);
      camera.updateMatrixWorld();
      for (const actor of [hero, boss]) {
        const pos = actor.root.position;
        const ndc = new Vector3(pos.x, 0, pos.z).project(camera);
        expect(Math.abs(ndc.x)).toBeLessThan(.82);
        expect(Math.abs(ndc.y)).toBeLessThan(.93);
      }
    }
    let count = 0;
    scene.traverseVisible(obj => { if (obj instanceof Mesh) count++; });
    expect(count).toBeLessThan(80);
    duel.dispose(); hero.dispose(); boss.dispose(); arena.dispose();
    expect(scene.children).toHaveLength(0);
    expect(scene.fog).toBeNull();
  });

  it('selects a configured opponent by encounter, including non-boss climax trials', () => {
    const unitId = 'g10-u01', level = getLevelConfig(unitId);
    const row = level.enemies[1];
    const mob = buildDuelEnemy({
      unitId, encounterId: row.encounterId, quality: 'low',
      enemy: { ...row, id: row.enemyId, spriteKey: row.spritePath }
    });
    const guardian = buildDuelEnemy({ unitId, enemy: level.climax.enemy, quality: 'low' });
    expect(mob.root.userData.encounterId).toBe(row.encounterId);
    expect(guardian.root.userData.bossKind).toBe('climax_elite');
    mob.dispose(); guardian.dispose();
  });
});

describe('Turn resolution across the wall and simulation clocks', () => {
  afterEach(() => { vi.useRealTimers(); });

  it.each([
    { frameMs: 125, strike: crit, outcome: 'victory' },
    { frameMs: 200, strike: { ...crit, isCrit: false }, outcome: 'victory' },
    { frameMs: 200, strike: { type: 'enemy_attack', damage: 7 }, outcome: 'defeat' },
  ] as const)('draws contact before $outcome at $frameMs ms per frame', ({ frameMs, strike, outcome }) => {
    vi.useFakeTimers();
    const { duel, foe, hero, scene } = setup();
    const gate = new CombatTurnGate();
    const complete = vi.fn(() => duel.play({ type: outcome }));
    const loop = new EngineLoop(dt => duel.update(dt), () => {
      if (duel.attackConnected) {
        expect(scene.getObjectByName('Nguyệt trảm')?.visible).toBe(true);
        gate.presented(1);
      }
    });
    loop.start();
    expect(gate.claim()).toBe(true);
    duel.play(strike);
    gate.afterImpact(1, complete);
    expect(gate.claim()).toBe(false); // second click / concurrent timeout
    const frame = () => { vi.advanceTimersByTime(frameMs); loop.advance(frameMs / 1000); };
    for (let i = 0; i < Math.ceil(600 / frameMs); i++) frame();
    expect(duel.current).toBe(strike.type);
    expect(complete).not.toHaveBeenCalled();
    for (let i = 0; i < 14 && !duel.attackConnected; i++) frame();
    expect(duel.attackConnected).toBe(true);
    expect(complete).not.toHaveBeenCalled();
    const target = outcome === 'victory' ? foe : hero;
    expect(target.setAnimation.mock.calls.filter(([a]) => a === 'hit_react')).toHaveLength(1);
    vi.advanceTimersByTime(160);
    expect(duel.current).toBe(outcome);
    vi.advanceTimersByTime(3000);
    expect(complete).toHaveBeenCalledTimes(1);
    loop.dispose();
    duel.dispose();
  });

  it('preserves a normal hit beat, invalidates stale callbacks and never blocks fallback', () => {
    vi.useFakeTimers();
    const gate = new CombatTurnGate();
    const first = vi.fn(), next = vi.fn(), fallback = vi.fn();
    expect(gate.claim()).toBe(true);
    gate.afterImpact(1, first);
    gate.presented(1);
    gate.reset();
    expect(gate.claim()).toBe(true);
    gate.afterImpact(2, next);
    gate.presented(1); // old stage during context restoration
    vi.advanceTimersByTime(599);
    expect(first).not.toHaveBeenCalled();
    expect(next).not.toHaveBeenCalled();
    gate.presented(2);
    gate.presented(2);
    vi.advanceTimersByTime(160);
    expect(next).toHaveBeenCalledTimes(1);
    expect(gate.claim()).toBe(false);
    gate.reset();
    gate.afterImpact(3, fallback);
    vi.advanceTimersByTime(2200); // no GL frames at all
    gate.presented(3);
    vi.advanceTimersByTime(2200);
    expect(fallback).toHaveBeenCalledTimes(1);
    gate.reset();
    gate.afterImpact(4, next);
    vi.advanceTimersByTime(320);
    gate.presented(4);
    vi.advanceTimersByTime(279);
    expect(next).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1);
    expect(next).toHaveBeenCalledTimes(2);
  });
});
