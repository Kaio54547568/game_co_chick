import type { LevelMapConfig } from '../../game/levels/levelConfig';
import {
  LOGICAL_MAP_HEIGHT, LOGICAL_MAP_WIDTH, PLAYER_COLLIDER_RADIUS_PX as R, PLAYER_SPAWN_LOGICAL,
} from '../core/Constants';
import type { Vec2Logical } from '../core/CoordinateMapper';
import type { ColliderCircleLogical, ColliderRectLogical } from '../types';
import { LANDMARK_COLLIDERS, RED_LANTERNS, TRAINING_DUMMY } from './ExclusionZones';

const MIN = 30;
const MAX_X = LOGICAL_MAP_WIDTH - MIN;
const MAX_Y = LOGICAL_MAP_HEIGHT - MIN;
const EPS = 1e-8;
const clamp = (x: number, low: number, high: number) => Math.max(low, Math.min(high, x));

interface Box { left: number; right: number; top: number; bottom: number }
function edges(rect: ColliderRectLogical): Box {
  const { centerX, centerY, width, height } = rect;
  return {
    left: centerX - width / 2, right: centerX + width / 2,
    top: centerY - height / 2, bottom: centerY + height / 2,
  };
}

interface Sweep extends Vec2Logical {
  dx: number; dy: number;
  t: number; nx: number; ny: number;
}

function hit(s: Sweep, t: number, nx: number, ny: number) {
  if (t < -EPS || t >= s.t || nx * s.dx + ny * s.dy >= -EPS) return;
  s.t = Math.max(0, t);
  s.nx = nx;
  s.ny = ny;
}

// Sweep the centre against the Minkowski sum. The near root is rationalised
// to retain precision when a character begins a step almost touching a post.
function sweepDisc(s: Sweep, cx: number, cy: number, radius: number) {
  const x = s.x - cx, y = s.y - cy;
  const approach = -(x * s.dx + y * s.dy);
  if (approach <= 0) return;
  const cross = x * s.dy - y * s.dx;
  const discriminant = (s.dx * s.dx + s.dy * s.dy) * radius * radius - cross * cross;
  if (discriminant <= 0) return;
  const t = (x * x + y * y - radius * radius) / (approach + Math.sqrt(discriminant));
  if (t < -EPS || t >= s.t) return;
  hit(s, t, (x + s.dx * t) / radius, (y + s.dy * t) / radius);
}

function sweepBox(s: Sweep, box: Box) {
  const { left, right, top, bottom } = box;
  if (Math.max(s.x, s.x + s.dx) < left - R || Math.min(s.x, s.x + s.dx) > right + R ||
      Math.max(s.y, s.y + s.dy) < top - R || Math.min(s.y, s.y + s.dy) > bottom + R) return;

  // Test the two approaching faces, then the four rounded corners. Simply
  // inflating the rectangle would leave invisible square corners to snag on.
  if (s.dx !== 0) {
    const t = ((s.dx > 0 ? left - R : right + R) - s.x) / s.dx;
    const y = s.y + s.dy * t;
    if (y >= top && y <= bottom) hit(s, t, -Math.sign(s.dx), 0);
  }
  if (s.dy !== 0) {
    const t = ((s.dy > 0 ? top - R : bottom + R) - s.y) / s.dy;
    const x = s.x + s.dx * t;
    if (x >= left && x <= right) hit(s, t, 0, -Math.sign(s.dy));
  }
  sweepDisc(s, left, top, R);
  sweepDisc(s, left, bottom, R);
  sweepDisc(s, right, top, R);
  sweepDisc(s, right, bottom, R);
}

function separate(p: Vec2Logical, cx: number, cy: number, radius: number): boolean {
  const x = p.x - cx, y = p.y - cy;
  const d2 = x * x + y * y;
  if (d2 >= (radius - EPS) ** 2) return false;
  const d = Math.sqrt(d2);
  p.x = cx + (d ? x / d : 1) * radius;
  p.y = cy + (d ? y / d : 0) * radius;
  return true;
}

function separateBox(p: Vec2Logical, { left, right, top, bottom }: Box): boolean {
  const x = clamp(p.x, left, right), y = clamp(p.y, top, bottom);
  if (x !== p.x || y !== p.y) return separate(p, x, y, R);
  // The centre itself is inside the box: there is no closest-point normal.
  const nearest = Math.min(p.x - left, right - p.x, p.y - top, bottom - p.y);
  if (nearest === p.y - top) p.y = top - R;
  else if (nearest === bottom - p.y) p.y = bottom + R;
  else if (nearest === p.x - left) p.x = left - R;
  else p.x = right + R;
  return true;
}

/** All positions and velocities stay in logical map pixels until render time.
 * Construct once per level. Mobs, forks, braziers and the seal remain passable. */
export class CollisionWorld {
  readonly rects = LANDMARK_COLLIDERS;
  readonly circles: readonly ColliderCircleLogical[];
  private readonly boxes = this.rects.map(edges);

  constructor(config: LevelMapConfig) {
    this.circles = [
      TRAINING_DUMMY,
      ...config.npcs.map(({ id, x, y }) => ({ id, x, y, radius: 28 })),
      ...RED_LANTERNS.map(({ x, y }) => ({ id: 'red_lantern_' + x, x, y, radius: 14 })),
      ...config.props.map(({ id, x, y, size }) => ({ id, x, y, radius: Math.min(34, size[0] * 0.22) })),
    ];
  }

  isWalkable(x: number, y: number): boolean {
    if (!(x >= MIN && x <= MAX_X && y >= MIN && y <= MAX_Y)) return false;
    for (const box of this.boxes) {
      const dx = x - clamp(x, box.left, box.right), dy = y - clamp(y, box.top, box.bottom);
      if (dx * dx + dy * dy < (R - EPS) ** 2) return false;
    }
    for (const c of this.circles) {
      if ((x - c.x) ** 2 + (y - c.y) ** 2 < (R + c.radius - EPS) ** 2) return false;
    }
    return true;
  }

  private depenetrate(p: Vec2Logical) {
    p.x = clamp(p.x, MIN, MAX_X);
    p.y = clamp(p.y, MIN, MAX_Y);
    for (let i = 0; i < 2; i++) {
      let adjusted = false;
      for (const c of this.circles) if (separate(p, c.x, c.y, R + c.radius)) adjusted = true;
      for (const box of this.boxes) if (separateBox(p, box)) adjusted = true;
      if (!adjusted) return;
    }
    // Recovery only for a bad initial position in an overlap (notably between
    // Trúc Lâm and the dummy). Normal play cannot enter these slivers.
    for (const c of this.circles) {
      const r = R + c.radius;
      if ((p.x - c.x) ** 2 + (p.y - c.y) ** 2 >= (r - EPS) ** 2) continue;
      const angle = Math.atan2(p.y - c.y, p.x - c.x);
      for (let i = 1; i <= 32; i++) {
        for (const sign of [-1, 1]) {
          const a = angle + sign * i * Math.PI / 32;
          const x = c.x + r * Math.cos(a), y = c.y + r * Math.sin(a);
          if (this.isWalkable(x, y)) {
            p.x = x;
            p.y = y;
            return;
          }
        }
      }
    }
  }

  /** Returns a new logical position. dt in seconds; speed in px/s. */
  resolveMovement(px: number, py: number, vx: number, vy: number, dt: number): Vec2Logical {
    if (!Number.isFinite(px) || !Number.isFinite(py)) return { ...PLAYER_SPAWN_LOGICAL };
    const seconds = Number.isFinite(dt) ? clamp(dt, 0, 0.05) : 0;
    const dx = Number.isFinite(vx) ? vx * seconds : 0;
    const dy = Number.isFinite(vy) ? vy * seconds : 0;
    // Avoid overflowing quadratic products on corrupt input, without changing direction.
    const scale = Math.min(1, (LOGICAL_MAP_WIDTH * 4) / Math.max(1, Math.abs(dx), Math.abs(dy)));
    const s: Sweep = { x: px, y: py, dx: dx * scale, dy: dy * scale, t: 1, nx: 0, ny: 0 };
    this.depenetrate(s);
    for (let step = 0; step < 6 && Math.abs(s.dx) + Math.abs(s.dy) > EPS; step++) {
      s.t = 1;
      if (s.dx !== 0) hit(s, ((s.dx > 0 ? MAX_X : MIN) - s.x) / s.dx, -Math.sign(s.dx), 0);
      if (s.dy !== 0) hit(s, ((s.dy > 0 ? MAX_Y : MIN) - s.y) / s.dy, 0, -Math.sign(s.dy));
      for (const box of this.boxes) sweepBox(s, box);
      for (const c of this.circles) sweepDisc(s, c.x, c.y, R + c.radius);
      s.x += s.dx * s.t;
      s.y += s.dy * s.t;
      if (s.t === 1) break;
      // Slide the unconsumed displacement, discarding only the inward component.
      const inward = s.dx * s.nx + s.dy * s.ny;
      s.dx = (s.dx - inward * s.nx) * (1 - s.t);
      s.dy = (s.dy - inward * s.ny) * (1 - s.t);
    }
    this.depenetrate(s);
    return { x: s.x, y: s.y };
  }
}
