import { describe, expect, it, vi } from 'vitest';
import { Group, PerspectiveCamera, Scene } from 'three';
import { ALL_LEVEL_CONFIGS, getLevelConfig } from '../../src/game/levels/levelConfig';
import { eventBus } from '../../src/game/EventBus';
import { ResourceTracker } from '../../src/game3d/core/ResourceTracker';
import { logicalToWorldXZ } from '../../src/game3d/core/CoordinateMapper';
import {
  buildInteractionZones, InteractionSystem3D, scoreCandidate, type InteractionEvent,
} from '../../src/game3d/interaction/InteractionSystem3D';
import { RaycastPicker } from '../../src/game3d/interaction/RaycastPicker';
import { SelectionReticle3D } from '../../src/game3d/interaction/SelectionReticle3D';
import { desktopPrompt, labelOpacity } from '../../src/game3d/interaction/WorldLabels3D';
import type { InteractiveZone3D as Zone } from '../../src/game3d/types';

const neutral = { x: 0, y: 0 };
const north = { x: 0, y: -1 };
const east = { x: 1, y: 0 };
const level = getLevelConfig('g10-u01');

function target(id: string, x: number, y: number, type: Zone['type'] = 'npc'): Zone {
  return { id, x, y, type, name: id, radius: 100, prompt: 'Tham vấn ' + id };
}

function setup() {
  const events: InteractionEvent[] = [];
  const ix = new InteractionSystem3D({ emit(...args) { events.push(args); } });
  ix.loadLevel(level);
  const last = () => events[events.length - 1];
  return { ix, events, last };
}

describe('Production 3D selector', () => {
  it('keeps all 30 units reachable and distinguishes guardian from seal and dummy', () => {
    const ix = new InteractionSystem3D();
    for (const config of Object.values(ALL_LEVEL_CONFIGS)) {
      ix.loadLevel(config);
      expect(ix.zones.filter(z => z.type === 'npc')).toHaveLength(6);
      expect(ix.zones.filter(z => z.type === 'mob')).toHaveLength(config.enemies.length);
      expect(ix.zones.filter(z => z.type === 'prop')).toHaveLength(config.props.filter(p => p.category !== 'decoration').length);
      expect(new Set(ix.zones.map(z => z.id)).size).toBe(ix.zones.length);
      for (const [id, x, y] of [
        ['ho_phap_phuong_tu', 920, 610], ['tang_kinh_cac_seal', 1150, 570],
        ['ho_phap_hoang_van', 2400, 810], ['training_dummy', 2700, 810],
      ] as const) {
        expect(ix.update({ x, y }, north).zone?.id).toBe(id);
        expect(ix.candidateZones.map(z => z.id)).toEqual([id]);
      }
    }
  });

  it('matches exact type, zero-distance, inclusive range and facing bonuses', () => {
    const base = target('a', 100, 0);
    const alive = new Set<string>();
    for (const [type, bonus] of Object.entries({ npc: 50, landmark: 45, training: 45, climax_gate: 40, mob: 25, prop: 20 })) {
      expect(scoreCandidate({ ...base, type: type as Zone['type'] }, neutral, neutral, null, alive)).toBe(bonus);
    }
    expect(scoreCandidate(base, neutral, east, null, alive)).toBe(95);
    expect(scoreCandidate(base, neutral, neutral, 'a', alive)).toBe(85);
    expect(scoreCandidate(base, base, { x: 0, y: 1 }, null, alive)).toBe(195);
    expect(scoreCandidate(base, { x: -0.1, y: 0 }, east, null, alive)).toBe(-Infinity);
  });

  it('turning outweighs +35 stickiness; a 10px movement alone does not', () => {
    const { ix } = setup();
    ix.setZones([target('left', 100, 200), target('right', 200, 200)]);
    expect(ix.update({ x: 150, y: 200 }, east).zone?.id).toBe('right');
    expect(ix.update({ x: 150, y: 200 }, { x: -1, y: 0 }).zone?.id).toBe('left');
    expect(ix.update({ x: 155, y: 200 }, neutral).zone?.id).toBe('left');
    expect(ix.update({ x: 168, y: 200 }, neutral).zone?.id).toBe('right');
  });

  it('deprioritizes defeated encounters by ID, including an alias, but still allows selection', () => {
    const { ix } = setup();
    const mob = { ...target('mob', 520, 500, 'mob'), data: { encounterId: 'fight' } };
    const prop = target('stone', 500, 500, 'prop');
    ix.setZones([mob, prop]);
    expect(ix.update({ x: 518, y: 500 }, east).zone?.id).toBe('mob');
    expect(scoreCandidate(mob, { x: 420, y: 500 }, neutral, null, new Set(['fight']))).toBe(-300);
    ix.setDefeatedEnemyIds(['fight']);
    expect(ix.update({ x: 518, y: 500 }, east).zone?.id).toBe('stone');
    ix.cycleNextCandidate();
    expect(ix.selection.zone?.prompt).toBe('mob [Đã bị hạ]');
    ix.triggerCurrentInteraction();
    expect(ix.selection.candidates[1].isSelected).toBe(true);
  });

  it('cycles Tab/Q, preserves a manual target through a rescore and drops it on range exit', () => {
    const { ix, events } = setup();
    const a = target('a', 300, 300, 'prop'), b = target('b', 320, 300, 'prop');
    ix.setZones([a, b]);
    const here = { x: 310, y: 300 };
    ix.update(here, neutral);
    expect(ix.currentNearZone).toBe(a);
    ix.cycleNextCandidate();
    expect(ix.manualSelectedZoneId).toBe('b');
    expect(ix.selection.selectedIndex).toBe(1);
    ix.cycleNextCandidate();
    expect(ix.currentNearZone).toBe(a);
    ix.selectInteractiveZone('b');
    ix.selectInteractiveZone('not-in-list');
    expect(ix.update({ x: 221, y: 300 }, neutral).zone?.id).toBe('b');
    expect(ix.update({ x: 219, y: 300 }, neutral).zone?.id).toBe('a');
    expect(ix.manualSelectedZoneId).toBeNull();
    ix.update(neutral, neutral);
    expect(ix.selection).toEqual({ near: false, zone: null, candidates: [], selectedIndex: -1 });
    const count = events.length;
    ix.update(neutral, neutral);
    expect(events).toHaveLength(count);
  });

  it('supports real EventBus keyboard and mobile payloads; locked taps and keys do nothing', () => {
    const ix = new InteractionSystem3D(eventBus);
    const onTalk = vi.fn();
    const off = eventBus.on('openDialogue', onTalk);
    try {
      ix.loadLevel(level);
      ix.update({ x: 450, y: 560 }, east);
      ix.triggerCurrentInteraction();
      expect(onTalk).toHaveBeenCalledWith('bang_chu');
      ix.setLocked(true);
      ix.handleEntityPointerClick('bang_chu');
      ix.triggerCurrentInteraction();
      expect(onTalk).toHaveBeenCalledTimes(1);
    } finally {
      off();
    }
  });

  it('gives taps a precise 1.6 × range without letting distant taps grant keyboard access', () => {
    const { ix, last, events } = setup();
    const npc = target('Phương Tú', 450, 560);
    ix.setZones([npc]);
    ix.update({ x: 290, y: 560 }, east);
    ix.handleEntityPointerClick(npc.id);
    expect(last()).toEqual(['openDialogue', npc.id]);
    ix.update({ x: 289.99, y: 560 }, east);
    ix.handleEntityPointerClick(npc.id);
    expect(last()).toEqual(['showNotification', 'Đi gần Phương Tú hơn một chút nhé.']);
    expect(ix.manualSelectedZoneId).toBe(npc.id);
    ix.triggerCurrentInteraction();
    expect(events.filter(([event]) => event === 'openDialogue')).toHaveLength(1);
    ix.update(neutral, neutral);
    expect(ix.manualSelectedZoneId).toBeNull();
  });

  it('routes training, library, non-decorative props, mob and guarded climax to original event names', () => {
    const { ix, last } = setup();
    for (const [id, event] of [['training_dummy', 'openTraining'], ['tang_kinh_cac_seal', 'openTangKinhCac']]) {
      const zone = ix.zones.find(z => z.id === id)!;
      ix.update(zone, neutral);
      ix.triggerCurrentInteraction();
      expect(last()).toEqual([event]);
    }
    const prop = level.props.find(p => p.category !== 'decoration')!;
    ix.update(prop, neutral);
    ix.triggerCurrentInteraction();
    expect(last()).toEqual(['openPropActivity', {
      propId: prop.id, propName: prop.name, unitId: level.unitId, category: prop.category ?? 'vocab_discovery',
    }]);
    const mob = level.enemies[0];
    ix.update(mob, neutral);
    ix.triggerCurrentInteraction();
    expect(last()).toEqual(['openMobCombat', {
      encounterId: mob.encounterId,
      enemy: expect.objectContaining({ id: mob.enemyId, spriteKey: mob.spritePath, combatMode: mob.combatMode, isBoss: false }),
    }]);
    ix.setDefeatedEnemyIds([mob.encounterId]);
    ix.triggerCurrentInteraction();
    expect(last()[0]).toBe('showNotification');
    ix.update(level.climax, north);
    ix.setUnitProgress(69.99);
    ix.triggerCurrentInteraction();
    expect(last()[0]).toBe('showNotification');
    ix.setUnitProgress(70);
    ix.triggerCurrentInteraction();
    expect(last()).toEqual(['openBossCombat', { enemy: level.climax.enemy, encounterId: level.climax.encounterId }]);
    ix.setDefeatedEnemyIds([level.climax.encounterId]);
    ix.triggerCurrentInteraction();
    expect(last()).toEqual(['showNotification', 'Bạn đã xong trận cuối rồi!']);
    ix.loadLevel(getLevelConfig('g12-u10'));
    expect(last()).toEqual(['nearInteractiveZone', { near: false, zone: null, candidates: [], selectedIndex: -1 }]);
  });
});

describe('3D selection rendering, picking and label policy (no GPU needed)', () => {
  it('raycasts nearest visible cylinder in canvas CSS coordinates and rejects dragging and stale hits', () => {
    const tracker = new ResourceTracker();
    const picker = new RaycastPicker(tracker);
    const a = target('near', 1600, 1000), b = target('far', 1600, 900);
    const root = new Group();
    picker.register(a, root);
    picker.register(b);
    expect(root.userData.interactiveZoneId).toBe(a.id);
    const camera = new PerspectiveCamera(45, 1, 0.1, 100);
    camera.position.set(0, 1.35, 10);
    const canvas = { getBoundingClientRect: () => ({ left: 50, top: 25, width: 400, height: 400 }) };
    const tap = (drag = 0) => picker.pick(250, 225, camera, canvas, drag);
    expect(tap(7.99)).toBe('near');
    expect(tap(8)).toBeNull();
    expect(picker.pick(10, 225, camera, canvas)).toBeNull();
    root.visible = false;
    expect(tap()).toBe('far');
    root.visible = true;
    a.x += 200;
    expect(tap()).toBe('far');
    tracker.dispose();
    expect(tap()).toBeNull();
  });

  it('moves the reticle with mutable patrols and clamps time, without mutating the curriculum', () => {
    const tracker = new ResourceTracker();
    const scene = new Scene();
    const reticle = new SelectionReticle3D(tracker);
    scene.add(reticle.root);
    const zone = buildInteractionZones(level).find(z => z.type === 'mob')!;
    const spawn = level.enemies[0].x;
    zone.x += 32;
    reticle.update(50, zone);
    expect(level.enemies[0].x).toBe(spawn);
    expect(reticle.root.position.x).toBe(logicalToWorldXZ(zone.x, zone.y).x);
    expect(reticle.root.getObjectByName('Bagua')?.rotation.y).toBeCloseTo(0.8 * 0.05);
    reticle.update(0.02, null);
    expect(reticle.root.visible).toBe(false);
    tracker.dispose();
    expect(scene.children).toHaveLength(0);
    expect(tracker.size).toBe(0);
  });

  it('dims close labels, fades distant ones and only offers a keyboard prompt on desktop', () => {
    const { ix } = setup();
    const a = target('a', 0, 0), b = target('b', 50, 0);
    expect(labelOpacity(a, a, 24)).toBe(1);
    expect(labelOpacity(b, a, 24)).toBe(0.35);
    expect(labelOpacity(b, null, 44)).toBe(0.5);
    expect(labelOpacity(b, null, 48)).toBe(0);
    ix.setZones([a, b]);
    const state = ix.update(neutral, neutral);
    expect(desktopPrompt(state, 700, false)).toBe('[E] Tham vấn a (1/2 • [Tab] Đổi)');
    expect(desktopPrompt(state, 699, false)).toBe('');
    expect(desktopPrompt(state, 1440, true)).toBe('');
  });
});
