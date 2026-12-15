import { ALL_LEVEL_CONFIGS } from '../../game/levels/levelConfig';
import { ENEMY_PATROL_SPEED_PX } from '../core/Constants';
import { logicalToWorldXZ } from '../core/CoordinateMapper';
import type { CollisionWorld } from '../physics/CollisionWorld';
import { getWalkHeight } from '../physics/TerrainHeight';
import type { InteractiveZone3D } from '../types';
import type { Enemy3D } from './Enemy3DFactory';
import { enemyUnitId } from './EnemyArchetypeMap';

/**
 * Move along the authored horizontal segment in logical pixels. The controller
 * owns neither the rig nor the interaction zone. Update before proximity scoring;
 * do not separately tick the world rig. The interaction system owns eligibility.
 */
export class EnemyPatrolController3D {
  private direction: number;
  private x: number;
  private readonly left: number;
  private readonly right: number;

  constructor(
    readonly enemy: Enemy3D,
    readonly zone: InteractiveZone3D,
    private readonly collision?: CollisionWorld,
  ) {
    const config = enemy.config;
    const { minX, maxX } = config.patrolRange;
    this.left = Math.min(minX, maxX);
    this.right = Math.max(minX, maxX);
    this.x = Math.max(this.left, Math.min(this.right, config.x));
    // Preserve the staggered initial directions even when a caller filters
    // the list, loads a save, or creates these controllers out of order.
    const index = ALL_LEVEL_CONFIGS[enemyUnitId(config)]?.enemies
      .findIndex(e => e.encounterId === config.encounterId);
    this.direction = (index ?? 0) % 2 === 1 ? -1 : 1;
    enemy.root.rotation.y = this.direction * Math.PI / 2;
    if (!enemy.defeated) enemy.setAnimation(this.left === this.right ? 'idle' : 'walk');
    this.sync();
  }

  setDefeated(value: boolean, immediate = false): void {
    this.enemy.setDefeated(value, immediate);
    if (!value) this.enemy.setAnimation(this.left === this.right ? 'idle' : 'walk');
  }

  update(delta: number): void {
    const dt = Number.isFinite(delta) ? Math.min(.05, Math.max(0, delta)) : 0;
    const length = this.right - this.left;
    if (!this.enemy.defeated && length > 0 && dt > 0) {
      // Reflect the *remaining* travel at a turn. Dropping the overshoot
      // would make the period FPS-dependent. Works for sub-step spans too.
      const offset = this.x - this.left;
      const phase = ((this.direction > 0 ? offset : 2 * length - offset)
        + ENEMY_PATROL_SPEED_PX * dt) % (2 * length);
      const next = this.left + (phase <= length ? phase : 2 * length - phase);
      if (!this.collision || this.collision.isWalkable(next, this.enemy.config.y)) {
        this.direction = phase < length ? 1 : -1;
        this.x = next;
      } else {
        // No present patrol intersects a solid. Never slide off the authored
        // lane or push a target through a prop if a future unit adds one.
        this.direction *= -1;
      }
      const facing = this.enemy.root.rotation;
      facing.y += (this.direction * Math.PI / 2 - facing.y) * (1 - Math.exp(-12 * dt));
    }
    this.sync();
    // A culled walk pose has no gameplay effect. Still advance the world-space
    // patrol and any pending defeat fade so a returning target is correct.
    if (this.enemy.root.visible || this.enemy.defeated) this.enemy.update(dt);
  }

  private sync(): void {
    this.zone.x = this.x;
    this.zone.y = this.enemy.config.y;
    const { x, z } = logicalToWorldXZ(this.zone.x, this.zone.y);
    const y = getWalkHeight(x, z);
    // Bridge the 8 cm edge of raised paving over one foot length. The
    // centre never sinks below the actual tread, including at turnarounds.
    const lip = Math.max(getWalkHeight(x - .2, z), getWalkHeight(x + .2, z));
    this.enemy.root.position.set(x, (y + lip) / 2, z);
  }
}
