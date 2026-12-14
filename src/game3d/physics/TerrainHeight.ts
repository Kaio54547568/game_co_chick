import { ALL_LEVEL_CONFIGS } from '../../game/levels/levelConfig';
import { WORLD_DEPTH_M, WORLD_WIDTH_M } from '../core/Constants';
import { logicalDistToWorld, worldDistToLogical, worldXZToLogical } from '../core/CoordinateMapper';
import { collectFootprints, distanceSquaredToFootprint, PAVED_SURFACES } from './ExclusionZones';

// PlaneGeometry(...TERRAIN_PLANE_ARGS).rotateX(-Math.PI / 2). Each cell is 2.5 m.
export const TERRAIN_PLANE_ARGS = [240, 180, 96, 72] as const;
export const PAVING_HEIGHT_M = 0.08;
const [WIDTH, DEPTH, COLS, ROWS] = TERRAIN_PLANE_ARGS;
const STRIDE = COLS + 1;
const CELL_M = WIDTH / COLS;
const CELL_PX = worldDistToLogical(CELL_M);

function smooth(t: number): number {
  const u = Math.max(0, Math.min(1, t));
  return u * u * (3 - 2 * u);
}

function buildHeights(): Float32Array {
  // Protect the union, so unit changes never invalidate the shared ground sampler.
  // One additional cell on each axis keeps even triangles straddling a rim flat.
  const { fixed, patrols } = collectFootprints(Object.values(ALL_LEVEL_CONFIGS));
  const masks = [
    ...PAVED_SURFACES.map(area => ({ ...area, margin: 0 })),
    ...[...fixed, ...patrols].map(area => ({ ...area, margin: 160 })),
  ].map(area => ({
    ...area, width: area.width + CELL_PX * 2, height: area.height + CELL_PX * 2,
  }));

  const grid = new Float32Array(STRIDE * (ROWS + 1));
  for (let j = 0; j <= ROWS; j++) {
    const wz = j * CELL_M - DEPTH / 2;
    for (let i = 0; i <= COLS; i++) {
      const wx = i * CELL_M - WIDTH / 2;
      const { x, y } = worldXZToLogical(wx, wz);
      let clearance = Infinity;
      for (const area of masks) {
        clearance = Math.min(clearance, Math.sqrt(distanceSquaredToFootprint(x, y, area)) - area.margin);
        if (clearance <= 0) break;
      }
      if (clearance <= 0) continue;

      const roll = 1.9 + 0.85 * Math.sin(wx * 0.19 + wz * 0.1) +
        0.5 * Math.cos(wz * 0.32 - wx * 0.12) + 0.25 * Math.sin(wx * 0.6 + wz * 0.37);
      const outside = Math.max(Math.abs(wx) - WORLD_WIDTH_M / 2, Math.abs(wz) - WORLD_DEPTH_M / 2);
      const ridge = 16 + 4 * Math.sin(wz * 0.13 - wx * 0.09) + 2 * Math.cos(wx * 0.31 + wz * 0.2);
      const rise = smooth(outside / 35);
      grid[j * STRIDE + i] = smooth(logicalDistToWorld(clearance) / 4) * (roll + rise * (ridge - roll));
    }
  }
  return grid;
}

let heights: Float32Array | undefined;

/** Terrain only, metres. Interpolate precisely the two rendered triangles of each
 * cell (NE–SW diagonal); a smooth analytic height alone lets feet float on slopes. */
export function getTerrainHeight(wx: number, wz: number): number {
  if (!Number.isFinite(wx) || !Number.isFinite(wz)) return 0;
  const grid = heights ??= buildHeights();
  const col = Math.max(0, Math.min(COLS, (wx + WIDTH / 2) / CELL_M));
  const row = Math.max(0, Math.min(ROWS, (wz + DEPTH / 2) / CELL_M));
  const i = Math.min(COLS - 1, Math.floor(col));
  const j = Math.min(ROWS - 1, Math.floor(row));
  const u = col - i;
  const v = row - j;
  const k = j * STRIDE + i;
  const ne = grid[k + 1], sw = grid[k + STRIDE];
  return u + v <= 1
    ? (1 - u - v) * grid[k] + u * ne + v * sw
    : (u + v - 1) * grid[k + STRIDE + 1] + (1 - u) * sw + (1 - v) * ne;
}

/** Feet and reticles sit on top of raised terraces, not on the mesh below.
 * A local stair or dais may supply its absolute tread height in metres. */
export function getWalkHeight(wx: number, wz: number, treadHeightM = 0): number {
  const { x, y } = worldXZToLogical(wx, wz);
  const tread = Number.isFinite(treadHeightM) ? treadHeightM : 0;
  for (const p of PAVED_SURFACES) {
    if (Math.abs(x - p.centerX) <= p.width / 2 && Math.abs(y - p.centerY) <= p.height / 2) {
      return Math.max(tread, PAVING_HEIGHT_M);
    }
  }
  return Math.max(tread, getTerrainHeight(wx, wz));
}
