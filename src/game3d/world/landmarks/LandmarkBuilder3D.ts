import { Group } from 'three';
import type { LevelMapConfig } from '../../../game/levels/levelConfig';
import type { ResourceTracker } from '../../core/ResourceTracker';
import { MaGiaoCamDia3D } from './MaGiaoCamDia3D';
import { MinhTrietCac3D } from './MinhTrietCac3D';
import { lacquer, SonMon3D } from './SonMon3D';
import { TangKinhCac3D } from './TangKinhCac3D';
import { TrucLamDojo3D } from './TrucLamDojo3D';

/** One tracker lifetime per level. CollisionWorld and InteractionSystem3D
 * already register the surveyed footprints and zones; do not duplicate them. */
export class LandmarkBuilder3D {
  readonly root = new Group();
  readonly entrance: SonMon3D;
  readonly library: TangKinhCac3D;
  readonly dojo: TrucLamDojo3D;
  readonly scholar: MinhTrietCac3D;
  readonly gate: MaGiaoCamDia3D;
  readonly interactiveRoots: ReadonlyMap<string, Group>;
  private readonly encounterId: string;
  private defeated = false;

  constructor(tracker: ResourceTracker, config: LevelMapConfig, unitProgress = 0, defeatedEnemyIds: readonly string[] = []) {
    const material = lacquer(tracker);
    const { climax } = config;
    this.entrance = new SonMon3D(tracker, material);
    this.library = new TangKinhCac3D(tracker, material);
    this.dojo = new TrucLamDojo3D(tracker, material);
    this.scholar = new MinhTrietCac3D(tracker, material);
    this.gate = new MaGiaoCamDia3D(tracker, climax.hasRealBoss, material, climax.x, climax.y);
    this.encounterId = climax.encounterId;
    this.root.name = 'Ngũ cảnh';
    this.root.add(this.entrance.root, this.library.root, this.dojo.root, this.scholar.root, this.gate.root);
    this.interactiveRoots = new Map([
      ['tang_kinh_cac_seal', this.library.seal],
      ['training_dummy', this.dojo.dummy],
      ['climax_gate', this.gate.root],
    ]);
    this.setProgress(unitProgress, defeatedEnemyIds, true);
    tracker.track(this.root);
  }

  /** Suppress a false unlock animation when loading a save already past 70%. */
  setProgress(progress: number, defeatedEnemyIds?: readonly string[], immediate = false) {
    if (defeatedEnemyIds) this.defeated = defeatedEnemyIds.includes(this.encounterId);
    this.gate.setUnlocked(progress >= 70, this.defeated, immediate);
  }

  triggerStrikeWobble() {
    this.dojo.triggerStrikeWobble();
  }

  /** Optional broad-phase distance cull; leave room for the eaves, arena and
   * interactive accessories. The renderer also frustum-culls individual draws. */
  setView(x: number, z: number, visibleRadiusM: number) {
    for (const child of this.root.children) {
      const dx = child.position.x - x, dz = child.position.z - z;
      child.visible = dx * dx + dz * dz <= (Math.max(0, visibleRadiusM) + 15) ** 2;
    }
  }

  update(dt: number) {
    this.entrance.update(dt);
    this.library.update(dt);
    this.dojo.update(dt);
    this.scholar.update(dt);
    this.gate.update(dt);
  }
}
