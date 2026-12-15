import {
  BufferGeometry, Color, DynamicDrawUsage, Float32BufferAttribute, Group, LineBasicMaterial, LineSegments,
} from 'three';
import { CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js';
import { PLAYER_COLLIDER_RADIUS_PX } from './core/Constants';
import { logicalToWorldXZ, type Vec2Logical } from './core/CoordinateMapper';
import type { ResourceTracker } from './core/ResourceTracker';
import type { LevelMapConfig } from '../game/levels/levelConfig';
import type { CollisionWorld } from './physics/CollisionWorld';
import { getWalkHeight } from './physics/TerrainHeight';
import type { InteractiveZone3D } from './types';

const SIDES = 40;
const ZONE_COLORS = {
  npc: 0x49ff9b, mob: 0xff5058, landmark: 0x4de6ff,
  training: 0xffcc33, climax_gate: 0xed64ff, prop: 0xff934f,
};

/** A single depth-independent line batch. Built lazily on F2; one per unit. */
export class DebugOverlay3D {
  readonly root = new Group();
  private readonly points: Float32BufferAttribute;
  private readonly colors: Float32BufferAttribute;
  private readonly geometry = new BufferGeometry();
  private readonly color = new Color();
  private readonly labels = new Map<InteractiveZone3D, CSS2DObject>();
  private cursor = 0;

  constructor(
    tracker: ResourceTracker,
    private readonly config: LevelMapConfig,
    private readonly collision: CollisionWorld,
    private readonly zones: readonly InteractiveZone3D[],
  ) {
    const segments = (zones.length + collision.circles.length + 1) * SIDES +
      collision.rects.length * 4 + config.enemies.length + 3;
    this.points = new Float32BufferAttribute(new Float32Array(segments * 6), 3).setUsage(DynamicDrawUsage);
    this.colors = new Float32BufferAttribute(new Float32Array(segments * 6), 3).setUsage(DynamicDrawUsage);
    this.geometry.setAttribute('position', this.points);
    this.geometry.setAttribute('color', this.colors);
    const lines = new LineSegments(this.geometry, new LineBasicMaterial({
      vertexColors: true, depthTest: false, depthWrite: false, transparent: true, toneMapped: false,
    }));
    lines.frustumCulled = false;
    lines.renderOrder = 100;
    this.root.name = 'Vùng tương tác · F2';
    this.root.add(lines);
    if (typeof document !== 'undefined') {
      for (const zone of zones) {
        const span = document.createElement('span');
        span.style.cssText = 'background:#0b1222ed;color:white;padding:2px 6px;border-radius:5px;' +
          'white-space:nowrap;pointer-events:none;font:600 11px "Be Vietnam Pro",sans-serif';
        const label = new CSS2DObject(span);
        this.labels.set(zone, label);
        this.root.add(label);
      }
    }
    tracker.track(this.root);
  }

  private vertex(lx: number, ly: number): void {
    const { x, z } = logicalToWorldXZ(lx, ly);
    this.points.setXYZ(this.cursor, x, getWalkHeight(x, z) + .16, z);
    this.colors.setXYZ(this.cursor++, this.color.r, this.color.g, this.color.b);
  }

  private ring(x: number, y: number, radius: number): void {
    let a = x + radius, b = y;
    for (let i = 1; i <= SIDES; i++) {
      this.vertex(a, b);
      const angle = Math.PI * 2 * i / SIDES;
      a = x + radius * Math.cos(angle);
      b = y + radius * Math.sin(angle);
      this.vertex(a, b);
    }
  }

  update(player: Vec2Logical, facing: Vec2Logical): void {
    if (!this.root.visible) return;
    this.cursor = 0;
    this.color.setHex(0xff605a);
    for (const { centerX: x, centerY: y, width, height } of this.collision.rects) {
      const l = x - width / 2, r = x + width / 2, t = y - height / 2, b = y + height / 2;
      this.vertex(l, t); this.vertex(r, t);
      this.vertex(r, t); this.vertex(r, b);
      this.vertex(r, b); this.vertex(l, b);
      this.vertex(l, b); this.vertex(l, t);
    }
    for (const c of this.collision.circles) this.ring(c.x, c.y, c.radius);
    this.color.setHex(0xfba5ff);
    for (const { patrolRange, y } of this.config.enemies) {
      this.vertex(patrolRange.minX, y);
      this.vertex(patrolRange.maxX, y);
    }
    for (const zone of this.zones) {
      this.color.setHex(ZONE_COLORS[zone.type]);
      this.ring(zone.x, zone.y, zone.radius);
      const label = this.labels.get(zone);
      if (!label) continue;
      const distance = Math.hypot(player.x - zone.x, player.y - zone.y);
      label.visible = distance <= 450;
      if (label.visible) {
        const { x, z } = logicalToWorldXZ(zone.x, zone.y);
        label.position.set(x, getWalkHeight(x, z) + .25, z + 1.55);
        label.element.textContent = Math.round(distance) + ' / ' + zone.radius + ' px';
      }
    }
    const { x, y } = player;
    this.color.setHex(0x62fff9);
    this.ring(x, y, PLAYER_COLLIDER_RADIUS_PX);
    const endX = x + facing.x * 82, endY = y + facing.y * 82;
    this.vertex(x, y); this.vertex(endX, endY);
    for (const side of [-1, 1]) {
      this.vertex(endX, endY);
      this.vertex(endX - 14 * facing.x + side * 8 * facing.y, endY - 14 * facing.y - side * 8 * facing.x);
    }
    this.geometry.setDrawRange(0, this.cursor);
    this.points.needsUpdate = this.colors.needsUpdate = true;
  }
}
