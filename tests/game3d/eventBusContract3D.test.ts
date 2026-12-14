import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Scene } from 'three';
import { ALL_LEVEL_CONFIGS } from '../../src/game/levels/levelConfig';
import { eventBus } from '../../src/game/EventBus';
import { createGame3D } from '../../src/game3d';
import { CameraController3D } from '../../src/game3d/camera/CameraController3D';
import { LandmarkBuilder3D } from '../../src/game3d/world/landmarks/LandmarkBuilder3D';
import type { Game3DHandle, QualityLevel } from '../../src/game3d/types';

// Only replace the browser boundaries. The real simulation, EventBus,
// level geometry, shader inputs, actors and controllers all run in Node.
const screen = vi.hoisted(() => ({ scene: undefined as Scene | undefined, fail: false }));
vi.mock('../../src/game3d/core/RendererManager', async () => {
  const { QUALITY_PRESETS } = await import('../../src/game3d/core/QualityManager');
  return { RendererManager: class {
    preset = QUALITY_PRESETS.low;
    constructor() { if (screen.fail) throw new Error('WebGL unavailable'); }
    bindLoop() {}
    getStats() { return { fps: 0, drawCalls: 0, triangles: 0, textures: 0, geometries: 0 }; }
    setBloomStrength() {}
    setQuality(q: QualityLevel) { this.preset = QUALITY_PRESETS[q]; }
    render(scene: Scene) { screen.scene = scene; }
    dispose() {}
  } };
});
vi.mock('../../src/game3d/input/InputController3D', () => ({
  InputController3D: class {
    vec = { x: 0, y: 0 };
    readMovement() { return { ...this.vec, sprinting: false }; }
    setJoystick(vec: typeof this.vec) { this.vec = vec; }
    reset() { this.vec = { x: 0, y: 0 }; }
    setLocked(lock: boolean) { if (lock) this.reset(); }
    focus() {}
    dispose() {}
  },
}));

const host = {} as HTMLElement;
const first = ALL_LEVEL_CONFIGS['g10-u01'];
const boss = ALL_LEVEL_CONFIGS['g11-u03'];
const changes = (unitId: string, progress = 0, ids: string[] = []) => {
  eventBus.emit('changeUnit', { unitId, grade: ALL_LEVEL_CONFIGS[unitId]?.grade, unitProgress: progress, defeatedEnemyIds: ids });
};
const teleport = (x: number, y: number, yaw = 0) => eventBus.emit('debugWorldWarp', { x, y, yaw });
const interact = () => eventBus.emit('interactAction');
const off: (() => void)[] = [];
function listen(name: string) {
  const fn = vi.fn();
  off.push(eventBus.on(name, fn));
  return fn;
}

let game: Game3DHandle;
let frame: FrameRequestCallback | undefined;
let now: number;
function tick(count = 1) {
  for (let i = 0; i < count; i++) {
    const fn = frame;
    frame = undefined;
    if (!fn) throw new Error('World frame was not scheduled');
    fn(now += 1000 / 60);
  }
}

describe('world and React EventBus protocol', () => {
  beforeEach(() => {
    now = 0;
    vi.stubGlobal('location', { search: '?qa3d=1' });
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => { frame = cb; return 1; });
    vi.stubGlobal('cancelAnimationFrame', () => { frame = undefined; });
    game = createGame3D(host, { gender: 'male', quality: 'low' });
    tick();
  });
  afterEach(() => {
    game?.destroy();
    for (const stop of off.splice(0)) stop();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    screen.scene = undefined;
    screen.fail = false;
  });

  it('uses logical motion at 15 Hz, freezes controls for modals, pauses only the world loop during a duel', () => {
    const moved = listen('playerMoved'), dialogue = listen('openDialogue');
    eventBus.emit('setJoystick', { x: 0, y: 1 });
    tick(12);
    expect(moved).toHaveBeenCalledTimes(3);
    expect(moved).toHaveBeenLastCalledWith({ x: 450, y: 624, yaw: 0 });
    eventBus.emit('lockMovement', true);
    eventBus.emit('setJoystick', { x: -1, y: 0 });
    interact();
    tick(12);
    expect(dialogue).not.toHaveBeenCalled();
    expect(moved).toHaveBeenCalledTimes(3);
    expect(screen.scene!.getObjectByName('SelectionReticle3D')?.visible).toBe(false);
    eventBus.emit('combatStageActive', true);
    eventBus.emit('lockMovement', false);
    expect(frame).toBeUndefined();
    interact();
    expect(dialogue).not.toHaveBeenCalled();
    eventBus.emit('combatStageActive', false);
    tick(6);
    expect(moved).toHaveBeenLastCalledWith({ x: 450, y: 624, yaw: 0 });
    interact();
    expect(dialogue).toHaveBeenCalledExactlyOnceWith('bang_chu');
  });

  it('reports the exact selection and supports manual target, cycling, seal, dummy and prop actions', () => {
    const near = listen('nearInteractiveZone'), dialogue = listen('openDialogue');
    const seal = listen('openTangKinhCac'), training = listen('openTraining'), prop = listen('openPropActivity');
    const wobble = vi.spyOn(LandmarkBuilder3D.prototype, 'triggerStrikeWobble');
    teleport(645, 520); // between Bang Chủ and Bách Khoa
    eventBus.emit('selectInteractiveZone', 'bach_khoa_thu_sinh');
    expect(near).toHaveBeenLastCalledWith(expect.objectContaining({
      near: true, zone: expect.objectContaining({ id: 'bach_khoa_thu_sinh', type: 'npc' }),
      candidates: expect.arrayContaining([expect.objectContaining({ id: 'bach_khoa_thu_sinh', isSelected: true })]),
      selectedIndex: expect.any(Number),
    }));
    interact();
    expect(dialogue).toHaveBeenLastCalledWith('bach_khoa_thu_sinh');
    eventBus.emit('cycleInteractiveZone');
    interact();
    expect(dialogue).toHaveBeenLastCalledWith('bang_chu');
    teleport(1150, 590); interact();
    expect(seal).toHaveBeenCalledExactlyOnceWith();
    teleport(2700, 842); interact();
    expect(training).toHaveBeenCalledExactlyOnceWith();
    expect(wobble).toHaveBeenCalledOnce();
    const p = first.props[0];
    teleport(p.x, p.y + 80); interact();
    expect(prop).toHaveBeenCalledExactlyOnceWith({
      unitId: first.unitId, propId: p.id, propName: p.name, category: p.category,
    });
    const relic = screen.scene!.getObjectByProperty('name', 'Cổ vật · ' + p.name)!;
    eventBus.emit('updateCompletedPropIds', ['g11-u03:' + p.id]);
    expect(relic.userData.completed).toBe(false);
    for (const key of [p.id, first.unitId + ':' + p.id]) {
      eventBus.emit('updateCompletedPropIds', [key]);
      expect(relic.userData.completed).toBe(true);
    }
  });

  it('guards defeated encounters, 70% and completed climaxes, preserving question fields and encounter IDs', () => {
    const mob = listen('openMobCombat'), gate = listen('openBossCombat'), notice = listen('showNotification');
    const e = first.enemies[0];
    teleport(e.x, e.y); interact();
    expect(mob).toHaveBeenCalledExactlyOnceWith({
      encounterId: e.encounterId, enemy: expect.objectContaining({
        id: e.enemyId, combatMode: e.combatMode, requiredQuestionsCount: e.requiredQuestionsCount,
        spriteKey: e.spritePath, maxHp: e.maxHp, winCondition: e.winCondition, isBoss: false,
      }),
    });
    eventBus.emit('updateDefeatedEnemyIds', [e.encounterId]);
    interact();
    expect(mob).toHaveBeenCalledOnce();
    expect(notice).toHaveBeenLastCalledWith(expect.stringContaining('đã bị tiêu diệt'));
    for (const config of [first, boss]) {
      changes(config.unitId, 69);
      const { climax } = config;
      teleport(climax.x, climax.y - 140, Math.PI);
      gate.mockClear();
      interact();
      expect(gate).not.toHaveBeenCalled();
      expect(notice).toHaveBeenLastCalledWith(expect.stringContaining('70%'));
      eventBus.emit('updateUnitProgress', 70);
      tick();
      interact();
      expect(gate).toHaveBeenCalledExactlyOnceWith({ enemy: climax.enemy, encounterId: climax.encounterId });
      eventBus.emit('updateDefeatedEnemyIds', [climax.encounterId]);
      interact();
      expect(gate).toHaveBeenCalledOnce();
      expect(notice).toHaveBeenLastCalledWith(expect.stringContaining('đã xong'));
    }
  });

  it('retains equipped gear on avatar changes and responds to quality, camera, orbit and debug controls', () => {
    const camera = listen('cameraModeChanged'), quality = listen('qualityChanged'), notice = listen('showNotification');
    const orbit = vi.spyOn(CameraController3D.prototype, 'orbit');
    const player = screen.scene!.getObjectByName('Player3D')!;
    const previous = player.position.clone();
    const item = { id: 'kiem', name: 'Kiếm', rarity: 'common', slot: 'weapon', description: '', stats: {}, icon: '' };
    eventBus.emit('updatePlayerEquipment', { weapon: item, manual: null, accessory: null });
    eventBus.emit('changeGender', 'female');
    expect(player.getObjectByName('Nữ Linh Lung')).toBeDefined();
    expect(player.getObjectByName('kiem')).toBeDefined();
    expect(player.position).toEqual(previous);
    eventBus.emit('setQualityLevel', 'medium');
    eventBus.emit('setCameraMode', 'thirdPerson');
    eventBus.emit('setCameraOrbitDelta', { dx: 18, dy: -2 });
    eventBus.emit('setShowFps', true);
    expect(quality).toHaveBeenCalledExactlyOnceWith('medium');
    expect(camera).toHaveBeenCalledExactlyOnceWith('thirdPerson');
    expect(orbit).toHaveBeenCalledWith(18, -2);
    eventBus.emit('toggleDebugPhysics', true);
    tick();
    expect(notice).toHaveBeenLastCalledWith(expect.stringContaining('BẬT'));
    expect(screen.scene!.getObjectByName('Vùng tương tác · F2')?.visible).toBe(true);
    eventBus.emit('toggleDebugPhysics');
    expect(screen.scene!.getObjectByName('Vùng tương tác · F2')?.visible).toBe(false);
  });

  it('retires the previous level and emits a clean selection and spawn before the next frame; stale changes lose', () => {
    const moved = listen('playerMoved'), near = listen('nearInteractiveZone');
    const prior = screen.scene!.getObjectByName('Giang hồ · ' + first.unitId)!;
    teleport(1150, 590);
    changes(boss.unitId, 95);
    expect(prior.parent).toBeNull();
    expect(prior.children).toHaveLength(0);
    expect(moved).toHaveBeenLastCalledWith({ x: 450, y: 560, yaw: 0 });
    expect(near).toHaveBeenLastCalledWith({ near: false, zone: null, candidates: [], selectedIndex: -1 });
    tick();
    expect(near).toHaveBeenLastCalledWith(expect.objectContaining({ zone: expect.objectContaining({ id: 'bang_chu' }) }));
    let redirect = true;
    off.push(eventBus.on('nearInteractiveZone', data => {
      if (!data.near && redirect) { redirect = false; changes('g12-u10', 31); }
    }));
    changes(first.unitId);
    changes('missing');
    expect(game.getCurrentUnitId()).toBe('g12-u10');
    expect(screen.scene!.children.filter(c => c.name.startsWith('Giang hồ'))).toHaveLength(1);
    game.destroy();
    game.destroy();
    changes(first.unitId);
    expect(game.getCurrentUnitId()).toBe('g12-u10');
    expect(screen.scene!.children).toHaveLength(0);
    expect(frame).toBeUndefined();
  });

  it('loads every curriculum unit without awaiting retired artwork, including previously defeated enemies', async () => {
    const mob = listen('openMobCombat');
    for (const unit of Object.values(ALL_LEVEL_CONFIGS)) {
      const e = unit.enemies[0];
      changes(unit.unitId, 77, [e.encounterId]);
      tick();
      expect(game.getCurrentUnitId()).toBe(unit.unitId);
      const root = screen.scene!.getObjectByName('Giang hồ · ' + unit.unitId)!;
      expect(root.children.filter(n => n.userData.encounterId)).toHaveLength(unit.enemies.length);
      expect(root.getObjectByName('Enemy3D:' + e.encounterId)?.userData.defeated).toBe(true);
      teleport(e.x, e.y);
      interact();
      expect(mob).not.toHaveBeenCalled();
    }
    await Promise.resolve();
  }, 30000);

  it('signals unsupported WebGL without a dangling loop or subscriptions', () => {
    game.destroy();
    screen.fail = true;
    const fallback = vi.fn();
    game = createGame3D(host, { gender: 'female', onWebGLFallback: fallback });
    expect(fallback).toHaveBeenCalledExactlyOnceWith(expect.any(Error));
    expect(frame).toBeUndefined();
    expect(game.getStats().drawCalls).toBe(0);
  });
});
