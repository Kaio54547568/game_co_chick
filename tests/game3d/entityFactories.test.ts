import { describe, expect, it } from 'vitest';
import { Group, Material, Mesh, Points, SkinnedMesh, type BufferGeometry, type Object3D } from 'three';
import { ALL_LEVEL_CONFIGS } from '../../src/game/levels/levelConfig';
import type { EquipmentState, InventoryItem } from '../../src/types/game';
import { logicalToWorldXZ } from '../../src/game3d/core/CoordinateMapper';
import { ResourceTracker } from '../../src/game3d/core/ResourceTracker';
import { createBoss3D, type BossKind } from '../../src/game3d/entities/Boss3DFactory';
import { createEnemy3D } from '../../src/game3d/entities/Enemy3DFactory';
import { classifyEnemy } from '../../src/game3d/entities/EnemyArchetypeMap';
import { EnemyPatrolController3D } from '../../src/game3d/entities/EnemyPatrolController3D';
import { createNpc3D } from '../../src/game3d/entities/Npc3DFactory';
import { Player3D } from '../../src/game3d/entities/Player3D';
import { Prop3DFactory } from '../../src/game3d/entities/Prop3DFactory';
import { CollisionWorld } from '../../src/game3d/physics/CollisionWorld';
import type { InteractiveZone3D, RigAnimationState } from '../../src/game3d/types';

const levels = Object.values(ALL_LEVEL_CONFIGS);
const first = levels[0];
const item = (slot: InventoryItem['slot']): InventoryItem => ({
  id: 'test-' + slot, name: slot, rarity: 'epic', description: '', icon: '', stats: {}, slot,
});
const full: EquipmentState = { weapon: item('weapon'), accessory: item('accessory'), manual: item('manual') };
const empty: EquipmentState = { weapon: null, accessory: null, manual: null };

function worldPosition(root: Object3D, x: number, y: number) {
  const world = logicalToWorldXZ(x, y);
  expect(root.position.x).toBeCloseTo(world.x);
  expect(root.position.z).toBeCloseTo(world.z);
}

function checkTransforms(root: Object3D) {
  root.updateMatrixWorld(true);
  let finite = true, meshes = 0;
  root.traverse(node => {
    finite &&= node.matrixWorld.elements.every(Number.isFinite);
    if (node instanceof Mesh) meshes++;
  });
  expect(finite).toBe(true);
  expect(meshes).toBeGreaterThan(1);
}

// Count dispose events independently of the tracker. A cleared tracker alone
// cannot tell whether GPU resources were skipped or disposed twice.
function watchLifetime(root: Object3D) {
  const seen = new Map<BufferGeometry | Material, number>();
  function watch(resource: BufferGeometry | Material) {
    if (seen.has(resource)) return;
    seen.set(resource, 0);
    resource.addEventListener('dispose', () => seen.set(resource, 1 + (seen.get(resource) ?? 0)));
  }
  root.traverse(node => {
    if (!(node instanceof Mesh || node instanceof Points)) return;
    watch(node.geometry);
    if (Array.isArray(node.material)) node.material.forEach(watch);
    else watch(node.material);
  });
  return () => {
    expect(seen.size).toBeGreaterThan(0);
    expect(new Set(seen.values())).toEqual(new Set([1]));
    expect(root.parent).toBeNull();
  };
}

describe('3D actors in Node, without WebGL or a DOM', () => {
  it.each(['male', 'female'] as const)('equips and replaces the %s rig without resetting heading, gear or spawn', gender => {
    const player = new Player3D({ gender });
    const root = player.root;
    worldPosition(root, 450, 560);
    root.rotation.y = .91;
    player.setEquipment(full);
    const weapon = player.rig.backSocket.getObjectByName('test-weapon');
    expect(weapon?.visible).toBe(true);
    player.setEquipment(empty);
    expect(weapon?.visible).toBe(false);
    player.setEquipment(full);
    expect(player.rig.backSocket.getObjectByName('test-weapon')).toBe(weapon);
    const retired = watchLifetime(player.rig.root);
    player.setGender(gender === 'male' ? 'female' : 'male');
    retired();
    expect(player.root).toBe(root);
    worldPosition(root, 450, 560);
    expect(root.rotation.y).toBe(.91);
    expect(player.rig.waistSocket.getObjectByName('test-accessory')?.visible).toBe(true);
    expect(player.rig.orbitSocket.getObjectByName('test-manual')?.visible).toBe(true);
    player.rig.setCombat(true);
    expect(player.rig.rightHandSocket.getObjectByName('test-weapon')?.visible).toBe(true);
    const check = watchLifetime(root);
    player.dispose();
    player.dispose();
    check();
  });

  it('plays all nine actions, clamps stalled frames, and recovers one-shot attacks', () => {
    const player = new Player3D({ gender: 'male', combat: true });
    const states: RigAnimationState[] = [
      'idle', 'walk', 'sprint', 'interact', 'attack_slash', 'attack_crit', 'hit_react', 'victory', 'defeat',
    ];
    for (const state of states) {
      player.setAnimation(state, true);
      player.update(Number.NaN);
      player.update(5);
      expect(player.rig.animator.elapsed).toBeCloseTo(.05);
      expect(player.rig.animator.state).toBe(state);
      for (let j = 0; j < 20; j++) player.update(.04);
      if (state.startsWith('attack_') || state === 'hit_react') expect(player.rig.animator.state).toBe('idle');
      checkTransforms(player.root);
    }
    player.dispose();
  });

  it('preserves all six teacher/mentor IDs, portraits and contact positions', () => {
    expect(new Set(first.npcs.map(npc => npc.id)).size).toBe(6);
    for (const config of first.npcs) {
      const npc = createNpc3D(config);
      new Group().add(npc.root);
      expect(npc.root.userData.interactiveZoneId).toBe(config.id);
      expect(npc.root.userData.portraitPath).toBe(config.portraitPath);
      npc.setQuality('low');
      npc.update(.05);
      worldPosition(npc.root, config.x, config.y);
      checkTransforms(npc.root);
      const check = watchLifetime(npc.root);
      npc.dispose();
      check();
    }
  });

  it('builds all 200 authored encounters and reaches every enemy archetype', () => {
    const kinds = new Set<string>();
    let count = 0;
    for (const level of levels) {
      for (const config of level.enemies) {
        const enemy = createEnemy3D(config, { unitId: level.unitId, quality: 'low' });
        expect(enemy.archetype).toBe(classifyEnemy(config));
        expect(enemy.root.userData.spritePath).toBe(config.spritePath);
        worldPosition(enemy.root, config.x, config.y);
        enemy.setAnimation('attack_slash');
        enemy.update(.04);
        checkTransforms(enemy.root);
        if (!kinds.has(enemy.archetype)) {
          const check = watchLifetime(enemy.root);
          enemy.dispose();
          check();
          kinds.add(enemy.archetype);
        } else enemy.dispose();
        count++;
      }
    }
    expect(count).toBe(200);
    expect(kinds).toEqual(new Set([
      'raider', 'wraith', 'golem', 'beast', 'ranged', 'spirit', 'elite_guardian', 'cyber_construct',
    ]));
  }, 15000);

  it('keeps the live zone on a 27 px/s patrol, reflects at the ends and freezes on defeat', () => {
    const config = first.enemies[0];
    const enemy = createEnemy3D(config);
    const zone: InteractiveZone3D = {
      id: config.encounterId, name: config.name, type: 'mob', x: config.x, y: config.y, radius: 110, prompt: '',
    };
    const patrol = new EnemyPatrolController3D(enemy, zone, new CollisionWorld(first));
    const { minX, maxX } = config.patrolRange;
    const before = zone.x;
    patrol.update(1);
    expect(Math.abs(zone.x - before)).toBeCloseTo(27 * .05);
    let reverse = false;
    for (let i = 0; i < 220; i++) {
      const prev = zone.x;
      patrol.update(.05);
      if (zone.x < prev) reverse = true;
      expect(zone.x).toBeGreaterThanOrEqual(minX);
      expect(zone.x).toBeLessThanOrEqual(maxX);
      worldPosition(enemy.root, zone.x, config.y);
    }
    expect(reverse).toBe(true);
    const stopped = zone.x;
    patrol.setDefeated(true);
    for (let i = 0; i < 10; i++) patrol.update(.05);
    expect(zone.x).toBe(stopped);
    expect(enemy.defeated).toBe(true);
    enemy.root.traverse(node => {
      if (node instanceof SkinnedMesh) expect(node.material.opacity).toBeCloseTo(.32);
    });
    patrol.setDefeated(false);
    patrol.update(.05);
    expect(zone.x).not.toBe(stopped);
    enemy.dispose();
  });

  it('builds every configured gate, retaining all nine real bosses and 21 single-phase elites', () => {
    const kinds = new Set<BossKind>();
    let real = 0;
    for (const { climax } of levels) {
      const original = JSON.stringify(climax);
      const boss = createBoss3D(climax);
      expect(boss.root.userData.interactiveZoneId).toBe('climax_gate');
      expect(boss.root.userData.spriteKey).toBe(climax.enemy.spriteKey);
      expect(boss.root.name).toBe(climax.enemy.name);
      worldPosition(boss.root, climax.x, climax.y);
      boss.setPhase(2, true);
      if (climax.hasRealBoss) {
        expect(boss.phase).toBe(2);
        expect(boss.kind).not.toBe('climax_elite');
        kinds.add(boss.kind);
        real++;
      } else {
        expect(boss.kind).toBe('climax_elite');
        expect(boss.phase).toBe(1);
      }
      checkTransforms(boss.root);
      boss.dispose();
      expect(JSON.stringify(climax)).toBe(original);
    }
    expect(real).toBe(9);
    expect(levels.length - real).toBe(21);
    expect(kinds.size).toBe(5);
  });

  it.each([
    ['loan_ngu_kiem_ma', 'Hắc khí'], ['vong_tu_quy_vuong', 'Quỷ hỏa'], ['me_am_yeu_co', 'Dư âm'],
    ['thien_dien_huyen_su', 'Thiên nhãn'], ['vo_ngon_ma_ton', 'Nhật thực'],
  ])('transforms %s once in place, including its own phase VFX, then resets', (key, effect) => {
    const combatant = { ...ALL_LEVEL_CONFIGS['g10-u03'].climax.enemy, spriteKey: '/bosses/' + key + '.png' };
    const boss = createBoss3D(combatant, { combat: true });
    expect(boss.kind).toBe(key);
    new Group().add(boss.root);
    boss.root.position.set(3.6, 0, -.2);
    boss.root.rotation.y = -Math.PI / 2;
    const normal = boss.rig.root.scale.x;
    const check = watchLifetime(boss.root);
    const visible = () => {
      let found = false;
      boss.root.traverseVisible(obj => { if (obj.name === effect) found = true; });
      return found;
    };
    expect(visible()).toBe(false);
    boss.setBossPhase(2);
    boss.update(.05);
    expect(boss.rig.root.scale.x).toBeGreaterThan(normal);
    expect(boss.rig.root.scale.x).toBeLessThan(normal * 1.12);
    for (let i = 0; i < 23; i++) {
      boss.setPhase(2);
      boss.update(.05);
    }
    expect(visible()).toBe(true);
    expect(boss.rig.root.scale.x).toBeCloseTo(normal * 1.12);
    expect(boss.root.position.toArray()).toEqual([3.6, 0, -.2]);
    expect(boss.root.rotation.y).toBe(-Math.PI / 2);
    boss.setQuality('low');
    boss.setAnimation('attack_crit');
    boss.update(.03);
    checkTransforms(boss.root);
    boss.setPhase(1, true);
    expect(visible()).toBe(false);
    expect(boss.rig.root.scale.x).toBeCloseTo(normal);
    boss.dispose();
    boss.dispose();
    check();
  });

  it('builds interactive and decorative shrines without a texture loader or browser', async () => {
    const scope = new ResourceTracker();
    const factory = new Prop3DFactory(scope);
    const props = [...levels.flatMap(level => level.props), { ...first.props[0], category: 'decoration' as const }];
    const categories = new Set<string>();
    for (const config of props) {
      const prop = factory.create(config);
      await prop.ready;
      prop.update(.04);
      prop.setCompleted(true);
      categories.add(prop.root.userData.category);
      worldPosition(prop.root, config.x, config.y);
      expect(prop.root.userData.interactiveZoneId).toBe(config.category === 'decoration' ? undefined : 'prop_' + config.id);
      checkTransforms(prop.root);
    }
    expect(categories).toEqual(new Set([
      'decoration', 'vocab_discovery', 'reading_clue', 'listening_clue', 'dialogue', 'quest_clue',
    ]));
    scope.disposeAll();
    expect(scope.size).toBe(0);
  });
});
