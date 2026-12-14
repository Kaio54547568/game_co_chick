import type { LevelMapConfig } from '../../game/levels/levelConfig';
import { worldDistToLogical, worldXZToLogical, type Vec2Logical } from '../core/CoordinateMapper';
import type { ColliderRectLogical } from '../types';

// Shared survey in logical pixels. Builders, grounding and scatter use the same edges.
export const PAVED_SURFACES: readonly ColliderRectLogical[] = [
  { id: 'sect_plaza', centerX: 700, centerY: 520, width: 1100, height: 500 },
  { id: 'seal_courtyard', centerX: 1850, centerY: 520, width: 650, height: 500 },
  { id: 'training_courtyard', centerX: 2550, centerY: 780, width: 520, height: 420 },
  { id: 'wisdom_courtyard', centerX: 750, centerY: 1280, width: 520, height: 420 },
  { id: 'main_avenue', centerX: 1600, centerY: 680, width: 2400, height: 180 },
  { id: 'south_avenue', centerX: 1600, centerY: 1180, width: 280, height: 840 },
  { id: 'climax_plaza', centerX: 1600, centerY: 1720, width: 950, height: 520 },
  { id: 'west_trail', centerX: 800, centerY: 950, width: 160, height: 420 },
  { id: 'west_loop', centerX: 1150, centerY: 1380, width: 560, height: 140 },
  { id: 'east_trail', centerX: 2550, centerY: 1150, width: 160, height: 480 },
  { id: 'east_loop', centerX: 2150, centerY: 1380, width: 720, height: 140 },
];

// Collision centres are intentionally north of visual anchors, leaving entrances clear.
export const LANDMARK_COLLIDERS: readonly ColliderRectLogical[] = [
  { id: 'son_mon', centerX: 450, centerY: 390, width: 460, height: 125 },
  { id: 'tang_kinh_cac', centerX: 1150, centerY: 395, width: 460, height: 125 },
  { id: 'truc_lam', centerX: 2550, centerY: 620, width: 400, height: 125 },
  { id: 'ma_giao_cam_dia', centerX: 1600, centerY: 1690, width: 460, height: 135 },
];

export const TRAINING_DUMMY = { id: 'training_dummy', x: 2700, y: 760, radius: 36 } as const;
export const RED_LANTERNS = [350, 720, 1600, 2150].map(x => ({ x, y: 680 }));
export const FORK_LANTERNS = [800, 1600, 2400].map(x => ({ x, y: 680 }));
export const CLIMAX_BRAZIERS = [950, 1200, 1450].flatMap(y => [{ x: 1460, y }, { x: 1740, y }]);

// A point is a zero-size rectangle, a horizontal patrol is a zero-height rectangle.
// Distance from these footprints produces discs, rounded boxes and patrol capsules.
export type Footprint = Pick<ColliderRectLogical, 'centerX' | 'centerY' | 'width' | 'height'>;
export function distanceSquaredToFootprint(x: number, y: number, area: Footprint): number {
  const dx = Math.max(0, Math.abs(x - area.centerX) - area.width / 2);
  const dy = Math.max(0, Math.abs(y - area.centerY) - area.height / 2);
  return dx * dx + dy * dy;
}

/** Union by location, not by ID: all units share the map, not the same encounters. */
export function collectFootprints(levels: readonly LevelMapConfig[]) {
  const points = new Map<string, Footprint>();
  const paths = new Map<string, Footprint>();
  function addPoint({ x, y }: Vec2Logical) {
    points.set(x + ':' + y, { centerX: x, centerY: y, width: 0, height: 0 });
  }
  [
    { x: 750, y: 1180 }, // non-blocking Minh Triết Các
    { x: 1150, y: 520 }, // Knowledge Seal
    TRAINING_DUMMY, ...RED_LANTERNS, ...FORK_LANTERNS, ...CLIMAX_BRAZIERS,
  ].forEach(addPoint);
  for (const level of levels) {
    level.npcs.forEach(addPoint);
    level.props.forEach(addPoint);
    addPoint(level.climax);
    for (const { x, y, patrolRange } of level.enemies) {
      // Include the original spawn even if it lies outside the patrol interval.
      const left = Math.min(x, patrolRange.minX, patrolRange.maxX);
      const right = Math.max(x, patrolRange.minX, patrolRange.maxX);
      paths.set(left + ':' + right + ':' + y, {
        centerX: (left + right) / 2, centerY: y, width: right - left, height: 0,
      });
    }
  }
  return { fixed: [...LANDMARK_COLLIDERS, ...points.values()], patrols: [...paths.values()] };
}

const PAVING_MARGIN = worldDistToLogical(1.8);
const FIXED_MARGIN = worldDistToLogical(4.5);
const PATROL_MARGIN = worldDistToLogical(3.5);

export class ExclusionZones {
  private readonly footprints;

  constructor(config: LevelMapConfig) {
    this.footprints = collectFootprints([config]);
  }

  /** In world metres. Pass the shrub/rock's horizontal radius as extra clearance. */
  isExcluded(wx: number, wz: number, extraMarginM = 0): boolean {
    const { x, y } = worldXZToLogical(wx, wz);
    return this.isExcludedLogical(x, y, worldDistToLogical(extraMarginM));
  }

  isExcludedLogical(x: number, y: number, extraMarginPx = 0): boolean {
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(extraMarginPx)) return true;
    const margin = Math.max(0, extraMarginPx) + 1e-8; // inclusive on round-trip XZ boundaries
    for (const p of PAVED_SURFACES) {
      if (Math.abs(x - p.centerX) <= p.width / 2 + PAVING_MARGIN + margin &&
          Math.abs(y - p.centerY) <= p.height / 2 + PAVING_MARGIN + margin) return true;
    }
    const fixedLimit = (FIXED_MARGIN + margin) ** 2;
    for (const p of this.footprints.fixed) {
      if (distanceSquaredToFootprint(x, y, p) <= fixedLimit) return true;
    }
    const patrolLimit = (PATROL_MARGIN + margin) ** 2;
    for (const p of this.footprints.patrols) {
      if (distanceSquaredToFootprint(x, y, p) <= patrolLimit) return true;
    }
    return false;
  }
}
