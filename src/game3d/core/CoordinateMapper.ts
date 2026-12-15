import { LOGICAL_MAP_HEIGHT, LOGICAL_MAP_WIDTH, WORLD_SCALE } from './Constants';

// Positive logical Y is south (+Z). World Y is reserved for elevation.
export interface Vec2Logical { x: number; y: number; }
export interface Vec3World { x: number; y: number; z: number; }

export function logicalToWorldXZ(lx: number, ly: number): { x: number; z: number } {
  return {
    x: (lx - LOGICAL_MAP_WIDTH * 0.5) * WORLD_SCALE,
    z: (ly - LOGICAL_MAP_HEIGHT * 0.5) * WORLD_SCALE,
  };
}

export function worldXZToLogical(wx: number, wz: number): Vec2Logical {
  return {
    x: wx / WORLD_SCALE + LOGICAL_MAP_WIDTH * 0.5,
    y: wz / WORLD_SCALE + LOGICAL_MAP_HEIGHT * 0.5,
  };
}

export function logicalDistToWorld(px: number): number {
  return px * WORLD_SCALE;
}

export function worldDistToLogical(meters: number): number {
  return meters / WORLD_SCALE;
}
