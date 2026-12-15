import { describe, expect, it } from 'vitest';
import { ALL_LEVEL_CONFIGS } from '../../src/game/levels/levelConfig';
import {
  logicalToWorldXZ, worldXZToLogical, logicalDistToWorld, worldDistToLogical,
} from '../../src/game3d/core/CoordinateMapper';
import {
  ENEMY_PATROL_SPEED_PX, LOGICAL_MAP_HEIGHT, LOGICAL_MAP_WIDTH, PLAYER_SPAWN_LOGICAL,
  PLAYER_SPRINT_SPEED_PX, PLAYER_WALK_SPEED_PX, WORLD_DEPTH_M, WORLD_WIDTH_M,
} from '../../src/game3d/core/Constants';

describe('Logical map ↔ world XZ', () => {
  it.each([
    [0, 0, -80, -50],
    [3200, 0, 80, -50],
    [0, 2000, -80, 50],
    [3200, 2000, 80, 50],
    [1600, 1000, 0, 0],
    [PLAYER_SPAWN_LOGICAL.x, PLAYER_SPAWN_LOGICAL.y, -57.5, -22],
    [1600, 1720, 0, 36],
  ])('maps (%i,%i) to (%i,%i) and back', (lx, ly, x, z) => {
    expect(logicalToWorldXZ(lx, ly)).toEqual({ x, z });
    expect(worldXZToLogical(x, z)).toEqual({ x: lx, y: ly });
  });

  it('preserves positions in all 30 curriculum units, including patrol endpoints', () => {
    const levels = Object.values(ALL_LEVEL_CONFIGS);
    expect(levels).toHaveLength(30);
    for (const level of levels) {
      expect([level.mapWidth, level.mapHeight]).toEqual([LOGICAL_MAP_WIDTH, LOGICAL_MAP_HEIGHT]);
      for (const p of [
        ...level.npcs, ...level.props, ...level.enemies, level.climax,
        ...level.enemies.flatMap(e => [e.patrolRange.minX, e.patrolRange.maxX].map(x => ({ x, y: e.y }))),
      ]) {
        const world = logicalToWorldXZ(p.x, p.y);
        const logical = worldXZToLogical(world.x, world.z);
        expect(logical.x).toBeCloseTo(p.x, 10);
        expect(logical.y).toBeCloseTo(p.y, 10);
      }
    }
  });

  it('preserves sub-pixel movement and does not clamp scenery to playable bounds', () => {
    const { x, z } = logicalToWorldXZ(-123.125, 2110.875);
    expect(x).toBeLessThan(-WORLD_WIDTH_M / 2);
    expect(z).toBeGreaterThan(WORLD_DEPTH_M / 2);
    expect(worldXZToLogical(x, z).x).toBeCloseTo(-123.125, 10);
    expect(worldXZToLogical(x, z).y).toBeCloseTo(2110.875, 10);
  });

  it('scales distances and speeds without applying the origin offset', () => {
    expect([WORLD_WIDTH_M, WORLD_DEPTH_M]).toEqual([160, 100]);
    expect(logicalDistToWorld(20)).toBe(1);
    expect(worldDistToLogical(1)).toBe(20);
    expect(logicalDistToWorld(PLAYER_WALK_SPEED_PX)).toBe(16);
    expect(logicalDistToWorld(PLAYER_SPRINT_SPEED_PX)).toBe(21);
    expect(logicalDistToWorld(ENEMY_PATROL_SPEED_PX)).toBeCloseTo(1.35);
    for (const distance of [-4.25, 0, 0.0625, 105, 160]) {
      expect(worldDistToLogical(logicalDistToWorld(distance))).toBeCloseTo(distance, 10);
    }
  });
});
