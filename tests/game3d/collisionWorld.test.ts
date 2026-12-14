import { describe, expect, it } from 'vitest';
import { Mesh, MeshBasicMaterial, PlaneGeometry, Raycaster, Vector3 } from 'three';
import { ALL_LEVEL_CONFIGS, type LevelMapConfig } from '../../src/game/levels/levelConfig';
import { logicalToWorldXZ, type Vec2Logical } from '../../src/game3d/core/CoordinateMapper';
import { PLAYER_SPAWN_LOGICAL, PLAYER_SPRINT_SPEED_PX, PLAYER_WALK_SPEED_PX } from '../../src/game3d/core/Constants';
import { CollisionWorld } from '../../src/game3d/physics/CollisionWorld';
import {
  ExclusionZones, PAVED_SURFACES, RED_LANTERNS, FORK_LANTERNS, CLIMAX_BRAZIERS,
} from '../../src/game3d/physics/ExclusionZones';
import { getTerrainHeight, getWalkHeight, TERRAIN_PLANE_ARGS } from '../../src/game3d/physics/TerrainHeight';

const levels = Object.values(ALL_LEVEL_CONFIGS);
const world = new CollisionWorld(levels[0]);

describe('Swept logical XZ collision', () => {
  it('clamps both axes to the playable inset and slides along its boundary', () => {
    expect(world.resolveMovement(-200, -100, 0, 0, 0)).toEqual({ x: 30, y: 30 });
    expect(world.resolveMovement(3190, 1990, 0, 0, 0)).toEqual({ x: 3170, y: 1970 });
    expect(world.resolveMovement(3160, 100, 400, -200, 0.05)).toEqual({ x: 3170, y: 90 });
    expect(world.resolveMovement(100, 100, -5000, -5000, 0.05)).toEqual({ x: 30, y: 30 });
    expect(world.resolveMovement(3100, 1900, 5000, 5000, 0.05)).toEqual({ x: 3170, y: 1970 });
  });

  it('preserves travel over one second and clamps stalled, negative or invalid frames', () => {
    for (const hz of [20, 30, 60, 120]) {
      for (const speed of [PLAYER_WALK_SPEED_PX, PLAYER_SPRINT_SPEED_PX]) {
        let p = { x: 75, y: 100 };
        for (let i = 0; i < hz; i++) p = world.resolveMovement(p.x, p.y, speed, 0, 1 / hz);
        expect(p.x).toBeCloseTo(75 + speed, 8);
      }
    }
    expect(world.resolveMovement(100, 100, 420, 0, 5)).toEqual({ x: 121, y: 100 });
    for (const dt of [0, -1, Infinity, NaN]) {
      expect(world.resolveMovement(100, 100, 420, 320, dt)).toEqual({ x: 100, y: 100 });
    }
    expect(world.resolveMovement(NaN, 1050, 200, 400, 0.05)).toEqual(PLAYER_SPAWN_LOGICAL);
    expect(world.resolveMovement(100, 100, NaN, Infinity, 0.05)).toEqual({ x: 100, y: 100 });
    expect(world.resolveMovement(100, 100, Number.MAX_VALUE, 0, 0.05)).toEqual({ x: 3170, y: 100 });
  });

  it.each([
    ['son_mon', 450, 560, -12000, 478.5],
    ['tang_kinh_cac', 1150, 520, -12000, 483.5],
    ['truc_lam', 2550, 780, -12000, 708.5],
    ['ma_giao_cam_dia', 1600, 1460, 12000, 1596.5],
  ] as const)('cannot cross %s even in one high-speed frame', (id, x, y, vy, expectedY) => {
    expect(world.rects.find(r => r.id === id)?.centerX).toBe(x);
    const p = world.resolveMovement(x, y, 0, vy, 0.05);
    expect(p.x).toBeCloseTo(x);
    expect(p.y).toBeCloseTo(expectedY);
    expect(world.isWalkable(p.x, p.y)).toBe(true);
    expect(world.resolveMovement(p.x, p.y, 0, vy, 0.05)).toEqual(p);
  });

  it('retains tangential velocity on walls and leaves rounded corners unobstructed', () => {
    const p = world.resolveMovement(450, 483.5, 240, -320, 0.05);
    expect(p).toEqual({ x: 462, y: 478.5 });
    expect(world.resolveMovement(p.x, p.y, 240, -320, 0.05)).toEqual({ x: 474, y: 478.5 });
    // NW corner of Sơn Môn: the endpoint is inside an expanded box but outside the arc.
    expect(world.resolveMovement(190, 305, 200, 0, 0.05)).toEqual({ x: 200, y: 305 });
    const corner = world.resolveMovement(190, 297.5, 4000, 4000, 0.05);
    expect(corner.x).toBeCloseTo(220 - 26 / Math.SQRT2);
    expect(corner.y).toBeCloseTo(327.5 - 26 / Math.SQRT2);
  });

  it('sweeps through neither NPCs, lantern posts, relics nor the training dummy', () => {
    expect(world.resolveMovement(450, 560, 20000, 0, 0.05)).toEqual({ x: 496, y: 560 });
    expect(world.resolveMovement(2700, 960, 0, -20000, 0.05).y).toBeCloseTo(822);
    expect(world.resolveMovement(1380, 900, 0, -20000, 0.05).y).toBeCloseTo(640);
    for (const x of [350, 720, 1600, 2150]) {
      expect(world.resolveMovement(x - 70, 680, 8000, 0, 0.05).x).toBeCloseTo(x - 40);
    }
    for (const p of levels[0].npcs) {
      const hit = world.resolveMovement(p.x, p.y + 90, 0, -8000, 0.05);
      expect(hit.y).toBeCloseTo(p.y + 54);
    }
  });

  it('distinguishes subpixel glancing contact from an exact tangent', () => {
    const hit = world.resolveMovement(300, 640.0001, 2000, 0, 0.05);
    expect(hit.y).toBeLessThan(640);
    expect(hit.x).toBeGreaterThan(399);
    expect(world.resolveMovement(300, 640, 2000, 0, 0.05)).toEqual({ x: 400, y: 640 });
    expect(world.resolveMovement(350, 640, 180, 120, 0.05)).toEqual({ x: 359, y: 640 });
  });

  it('recovers deterministically from embedded centres and overlapping footprints', () => {
    const samples = [
      ...world.rects.map(r => ({ x: r.centerX, y: r.centerY })),
      ...world.circles, { x: 2700, y: 703 }, { x: 701, y: 461 },
    ];
    for (const { x, y } of samples) {
      expect(world.isWalkable(x, y)).toBe(false);
      const p = world.resolveMovement(x, y, 0, 0, 0);
      expect(world.isWalkable(p.x, p.y)).toBe(true);
      expect(world.resolveMovement(x, y, 0, 0, 0)).toEqual(p);
      expect(world.resolveMovement(p.x, p.y, 0, 0, 0)).toEqual(p);
    }
  });

  it('keeps the spawn and all lessons, encounters and climax triggers reachable on all maps', () => {
    // Flood fill using real 20px movement steps, once for each distinct set of solids.
    const routes = new Map<string, Vec2Logical[]>();
    for (const level of levels) {
      const map = new CollisionWorld(level);
      const key = JSON.stringify(map.circles.map(c => [c.x, c.y, c.radius]));
      expect(map.circles).toHaveLength(11 + level.props.length);
      for (const prop of level.props) {
        expect(map.circles.find(c => c.id === prop.id)?.radius).toBe(Math.min(34, prop.size[0] * 0.22));
      }
      const reachable = routes.get(key) ?? explore(map);
      routes.set(key, reachable);
      const within = (p: Vec2Logical, radius: number) =>
        reachable.some(q => (q.x - p.x) ** 2 + (q.y - p.y) ** 2 <= radius * radius);
      expect(within({ x: 1150, y: 520 }, 105)).toBe(true);
      expect(within({ x: 2700, y: 760 }, 105)).toBe(true);
      expect(within(level.climax, 160)).toBe(true);
      for (const p of level.npcs) expect(within(p, 140)).toBe(true);
      for (const p of level.props) expect(within(p, 95)).toBe(true);
      for (const p of level.enemies) expect(within(p, 100)).toBe(true);
    }
  });
});

function explore(map: CollisionWorld) {
  const start = PLAYER_SPAWN_LOGICAL;
  expect(map.isWalkable(start.x, start.y)).toBe(true);
  const queue: Vec2Logical[] = [start];
  const seen = new Set([start.y * 3200 + start.x]);
  for (const p of queue) {
    for (const [dx, dy] of [[20, 0], [0, 20], [-20, 0], [0, -20]]) {
      const x = p.x + dx, y = p.y + dy, key = y * 3200 + x;
      if (seen.has(key) || !map.isWalkable(x, y)) continue;
      const next = map.resolveMovement(p.x, p.y, dx * 20, dy * 20, 0.05);
      if (next.x === x && next.y === y) {
        queue.push(next);
        seen.add(key);
      }
    }
  }
  return queue;
}

function height(lx: number, ly: number) {
  const { x, z } = logicalToWorldXZ(lx, ly);
  return getTerrainHeight(x, z);
}

describe('Terrain and deterministic scatter clearances', () => {
  it('keeps all 11 plazas and trails flat including edges, and reserves the 1.8 m outer margin', () => {
    expect(PAVED_SURFACES.map(p => [p.centerX, p.centerY, p.width, p.height])).toEqual([
      [700, 520, 1100, 500], [1850, 520, 650, 500], [2550, 780, 520, 420],
      [750, 1280, 520, 420], [1600, 680, 2400, 180], [1600, 1180, 280, 840],
      [1600, 1720, 950, 520], [800, 950, 160, 420], [1150, 1380, 560, 140],
      [2550, 1150, 160, 480], [2150, 1380, 720, 140],
    ]);
    const zones = levels.map(l => new ExclusionZones(l));
    for (const p of PAVED_SURFACES) {
      for (const i of [-1, 0, 1]) for (const j of [-1, 0, 1]) {
        const x = p.centerX + i * p.width / 2;
        const y = p.centerY + j * p.height / 2;
        expect(height(x, y)).toBe(0);
        const w = logicalToWorldXZ(x, y);
        expect(getWalkHeight(w.x, w.z)).toBe(0.08);
        expect(getWalkHeight(w.x, w.z, 0.24)).toBe(0.24);
        expect(zones.every(zone => zone.isExcluded(w.x + i * 1.8, w.z + j * 1.8))).toBe(true);
      }
    }
  });

  it('protects all NPCs, props, lanterns, landmarks and 200 entire patrols including end caps', () => {
    expect(levels).toHaveLength(30);
    const fixed = [
      ...RED_LANTERNS, ...FORK_LANTERNS, ...CLIMAX_BRAZIERS,
      { x: 450, y: 420 }, { x: 1150, y: 420 }, { x: 2550, y: 660 },
      { x: 750, y: 1180 }, { x: 2700, y: 760 }, { x: 1150, y: 520 },
    ];
    let patrols = 0;
    for (const level of levels) {
      const zones = new ExclusionZones(level);
      for (const { x, y } of [...fixed, ...level.npcs, ...level.props, level.climax]) {
        expect(zones.isExcludedLogical(x, y)).toBe(true);
        expect(height(x, y)).toBe(0);
        for (const [dx, dy] of [[1, 0], [0, -1], [-0.6, 0.8], [0, 1]]) {
          expect(zones.isExcludedLogical(x + dx * 90, y + dy * 90)).toBe(true);
          expect(height(x + dx * 160, y + dy * 160)).toBe(0);
        }
      }
      for (const e of level.enemies) {
        patrols++;
        const { minX, maxX } = e.patrolRange;
        for (const x of [minX, e.x, (minX + maxX) / 2, maxX]) {
          expect(zones.isExcludedLogical(x, e.y)).toBe(true);
          expect(zones.isExcludedLogical(x, e.y - 70)).toBe(true);
          expect(zones.isExcludedLogical(x, e.y + 70)).toBe(true);
          expect(height(x, e.y - 160)).toBe(0);
          expect(height(x, e.y + 160)).toBe(0);
        }
        expect(zones.isExcludedLogical(minX - 70, e.y)).toBe(true);
        expect(zones.isExcludedLogical(maxX + 70, e.y)).toBe(true);
        expect(height(minX - 160, e.y)).toBe(0);
        expect(height(maxX + 160, e.y)).toBe(0);
      }
    }
    expect(patrols).toBe(200);
  });

  it('leaves actual wilderness available, supports extra canopy clearance and isolates per-unit data', () => {
    const zones = new ExclusionZones(levels[0]);
    const custom: LevelMapConfig = { ...levels[0], npcs: [{ ...levels[0].npcs[0], x: 260, y: 1600 }] };
    const local = new ExclusionZones(custom);
    expect(zones.isExcludedLogical(260, 1600)).toBe(false);
    expect(local.isExcludedLogical(350, 1600)).toBe(true);
    expect(local.isExcludedLogical(351, 1600)).toBe(false);
    const edge = logicalToWorldXZ(3010, 1300);
    expect(zones.isExcluded(edge.x, edge.z)).toBe(false);
    expect(zones.isExcluded(edge.x, edge.z, 0.5)).toBe(true);
    expect(zones.isExcluded(NaN, 0)).toBe(true);
    expect(height(260, 1600)).toBeGreaterThan(0);
    expect(height(260, 1600)).toBeLessThanOrEqual(3.5);
    expect(getTerrainHeight(119, -18)).toBeGreaterThan(6);
    expect(getTerrainHeight(119, -18)).toBeLessThanOrEqual(22);
    expect(getTerrainHeight(NaN, -18)).toBe(0);
  });

  it('matches actual triangulated mesh heights between vertices on both sides of cell diagonals', () => {
    const plane = new PlaneGeometry(...TERRAIN_PLANE_ARGS).rotateX(-Math.PI / 2);
    const positions = plane.getAttribute('position');
    for (let i = 0; i < positions.count; i++) {
      positions.setY(i, getTerrainHeight(positions.getX(i), positions.getZ(i)));
    }
    const material = new MeshBasicMaterial();
    const mesh = new Mesh(plane, material);
    for (const [x, z] of [[-71.92, 32.45], [-72.1, 31.2], [95.32, -71.83], [119.7, 88.6]]) {
      const ray = new Raycaster(new Vector3(x, 50, z), new Vector3(0, -1, 0));
      const hit = ray.intersectObject(mesh)[0];
      expect(hit.point.y).toBeCloseTo(getTerrainHeight(x, z), 6);
    }
    plane.dispose();
    material.dispose();
  });
});
