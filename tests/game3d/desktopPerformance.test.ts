import { describe, expect, it, vi } from 'vitest';
import {
  BufferGeometry, Float32BufferAttribute, Group, Mesh, OrthographicCamera, type Scene,
} from 'three';
import { getLevelConfig } from '../../src/game/levels/levelConfig';
import { CombatStageEngine3D } from '../../src/game3d/combat/CombatStageEngine3D';
import { EngineLoop } from '../../src/game3d/core/EngineLoop';
import { FrameBudget } from '../../src/game3d/core/FrameBudget';
import { IdleCadence } from '../../src/game3d/core/IdleCadence';
import { StaticBatches } from '../../src/game3d/core/StaticBatches';
import { createEnemy3D } from '../../src/game3d/entities/Enemy3DFactory';
import { EnemyPatrolController3D } from '../../src/game3d/entities/EnemyPatrolController3D';
import type { InteractiveZone3D } from '../../src/game3d/types';

// Leave the actual duel clock, poses, arena and effects intact. Only the final
// WebGL submission is replaced so this suite runs without a GPU or DOM.
const submitted = vi.hoisted(() => [] as string[]);
vi.mock('../../src/game3d/core/RendererManager', async () => {
  const { QUALITY_PRESETS } = await import('../../src/game3d/core/QualityManager');
  return { RendererManager: class {
    preset = QUALITY_PRESETS.high;
    canvas = { dataset: {} };
    bindLoop() {}
    setBloomStrength() {}
    render(scene: Scene) {
      submitted.push(scene.getObjectByName('Nguyệt trảm')?.visible ? 'strike' : 'scene');
    }
    dispose() {}
  } };
});

describe('adaptive presentation on desktop', () => {
  it('steps down geometry detail without raising a lower manual choice or altering the saved ceiling', () => {
    const high = new FrameBudget('high');
    for (let i = 0; i < 30; i++) high.observe(1 / 36);
    expect(high.detail).toBe('medium');
    for (let i = 0; i < 40; i++) high.observe(.05);
    expect(high.detail).toBe('low');
    expect(high.quality).toBe('high');
    expect(high.pixelRatio(1920, 1080, 2) ** 2 * 1920 * 1080).toBeLessThanOrEqual(640001);
    expect(high.pixelRatio(390, 844, 1.5)).toBe(1);
    expect(new FrameBudget('low', 1).detail).toBe('low');
    expect(new FrameBudget('medium', 1).detail).toBe('medium');
    for (let i = 0; i < 2400; i++) high.observe(1 / 60);
    expect(high.detail).toBe('high');
  });

  it('skips decorative submissions only, measures presentations, and resumes without input latency', () => {
    const idle = new IdleCadence(10, 0);
    const sim = vi.fn();
    let frame: FrameRequestCallback;
    let locked = true;
    let draws = 0;
    vi.stubGlobal('requestAnimationFrame', (fn: FrameRequestCallback) => { frame = fn; return 1; });
    vi.stubGlobal('cancelAnimationFrame', () => {});
    const loop = new EngineLoop(sim, dt => {
      const sample = idle.sample(dt, locked);
      if (sample === null) return false;
      if (locked) expect(sample).toBe(0);
      draws++;
    });
    try {
      loop.start();
      for (let i = 0; i <= 120; i++) frame!(1000 * i / 60);
      expect(draws).toBe(21); // initial paint + 10 per second
      expect(loop.fps).toBe(10);
      expect(sim).toHaveBeenCalledTimes(120);
      locked = false;
      frame!(1000 * 121 / 60);
      expect(draws).toBe(22);
      expect(sim).toHaveBeenCalledTimes(121);
    } finally { loop.dispose(); vi.unstubAllGlobals(); }
  });

  it.each([125, 200])('draws every active attack and a single contact after idle at %i ms/frame', frameMs => {
    let frame: FrameRequestCallback, now = 0;
    const tick = (ms: number) => frame(now += ms);
    vi.stubGlobal('window', { matchMedia: () => ({ matches: false }) });
    vi.stubGlobal('requestAnimationFrame', (fn: FrameRequestCallback) => { frame = fn; return 1; });
    vi.stubGlobal('cancelAnimationFrame', () => {});
    const unitId = 'g10-u01';
    const mob = getLevelConfig(unitId).enemies[0];
    let stage: CombatStageEngine3D | undefined;
    try {
      stage = new CombatStageEngine3D({} as HTMLElement, {
        unitId, playerGender: 'male', quality: 'high', bossPhase: 1,
        playerEquipment: { weapon: null, accessory: null, manual: null },
        encounterId: mob.encounterId, enemy: { ...mob, id: mob.enemyId, spriteKey: mob.spritePath },
      });
      stage.play({ type: 'tactical_buff', buff: 'shield' }, () => submitted.push('unexpected'));
      for (let i = 0; i < 120; i++) tick(1000 / 60);
      expect(submitted).not.toContain('unexpected');
      submitted.length = 0;
      for (let i = 0; i < 60; i++) tick(1000 / 60);
      expect(submitted).toHaveLength(30);
      submitted.length = 0;
      stage.play({ type: 'player_attack', combo: 4, isCrit: true, damage: 33 }, () => submitted.push('contact'));
      for (let i = 0; i < 12; i++) tick(frameMs);
      expect(submitted.filter(x => x !== 'contact')).toHaveLength(12);
      expect(submitted.filter(x => x === 'contact')).toHaveLength(1);
      expect(submitted[submitted.indexOf('contact') - 1]).toBe('strike');
    } finally { stage?.dispose(); vi.unstubAllGlobals(); }
  });

  it('updates the patrol and its pick coordinates off camera but does not animate hidden walk poses', () => {
    const unitId = 'g10-u01', config = getLevelConfig(unitId).enemies[0];
    const enemy = createEnemy3D(config, { unitId });
    const update = vi.spyOn(enemy, 'update');
    const zone: InteractiveZone3D = {
      id: config.encounterId, name: config.name, type: 'mob', x: config.x, y: config.y, radius: 110, prompt: '',
    };
    const patrol = new EnemyPatrolController3D(enemy, zone);
    const start = zone.x;
    enemy.root.visible = false;
    patrol.update(.05);
    expect(zone.x).not.toBe(start);
    expect(update).not.toHaveBeenCalled();
    enemy.root.visible = true;
    patrol.update(.05);
    expect(update).toHaveBeenCalledTimes(1);
    enemy.root.visible = false;
    patrol.setDefeated(true);
    patrol.update(.05);
    expect(update).toHaveBeenCalledTimes(2);
    enemy.dispose();
  });
});

describe('static cluster culling', () => {
  it.each([false, true])('keeps edge-crossing triangles and restores caster indices, indexed=%s', indexed => {
    // In world coordinates, one chunk is entirely off-screen, a second one
    // crosses the camera boundary, and the last partial chunk is inside.
    const triangles: number[] = [];
    const add = (x: number) => triangles.push(x, 0, -5, x + 2, 0, -5, x, .5, -5);
    for (let i = 0; i < 32; i++) add(30);
    for (let i = 0; i < 32; i++) add(-1.25);
    add(-2.5);
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new Float32BufferAttribute(triangles, 3));
    const original = Array.from({ length: triangles.length / 3 }, (_, i) => i);
    if (indexed) geometry.setIndex(original);
    const parent = new Group(), mesh = new Mesh(geometry);
    parent.position.x = 2;
    parent.add(mesh);
    mesh.castShadow = true;
    const batches = new StaticBatches();
    batches.add(mesh);
    const camera = new OrthographicCamera(-1, 1, 1, -1, .1, 10);
    camera.updateMatrixWorld();
    batches.update(camera, false);
    const index = geometry.index!, version = index.version;
    expect(geometry.drawRange.count).toBe(33 * 3);
    expect(Array.from(index.array.slice(0, 33 * 3))).toEqual(original.slice(32 * 3));
    batches.update(camera, false);
    expect(index.version).toBe(version);
    camera.position.x = -40;
    camera.updateMatrixWorld();
    batches.update(camera, false);
    expect(geometry.drawRange.count).toBe(0);
    batches.restoreCasters();
    expect(geometry.drawRange.count).toBe(original.length);
    expect(Array.from(index.array)).toEqual(original);
    expect(geometry.index).toBe(index);
    geometry.dispose();
    mesh.material.dispose();
  });
});
