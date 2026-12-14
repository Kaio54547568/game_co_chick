import { Group } from 'three';
import type { EquipmentState, Gender } from '../../types/game';
import { ResourceTracker } from '../core/ResourceTracker';
import { Player3D } from '../entities/Player3D';
import type { Disposable, QualityLevel } from '../types';
import { GOLD, Joinery, lacquer, TAU, type Point } from '../world/landmarks/SonMon3D';

const emptyGear: EquipmentState = { weapon: null, accessory: null, manual: null };

/** A jade turntable with a gilded Đông Sơn sun and two rings of lotus leaves.
 * The plinth is stationary. Only the figure (including carried gear) rotates. */
function buildPlinth(group: Group, tracker: ResourceTracker) {
  const stone = new Joinery();
  stone.drum(0, -.19, 0, 1.02, .055, 0x243933, .99, 48);
  stone.drum(0, -.135, 0, .99, .027, GOLD, .94, 48);
  stone.drum(0, -.108, 0, .94, .083, 0x20493f, .94, 48);
  stone.drum(0, -.025, 0, .96, .025, 0x58776b, .94, 48);
  const point = (r: number, t: number): Point => [Math.cos(t) * r, .003, Math.sin(t) * r];
  for (let i = 0; i < 48; i++) {
    const t = i * TAU / 48, next = t + TAU / 48;
    for (const r of [.46, .75, .885]) {
      stone.quad(point(r, t), point(r, next), point(r + .014, next), point(r + .014, t), [GOLD, .63]);
    }
    if (i % 2 === 0) {
      stone.quad(point(.49, t), point(.58, next), point(.73, t), point(.58, t - TAU / 48), [0xffd487, .44]);
      stone.quad(point(.77, next), point(.82, next + .042), point(.873, next), point(.82, next - .042), [GOLD, .87]);
    }
  }
  tracker.track(stone.finish(group, 'Đài sen', lacquer(tracker), false));
}

/** One live rig for the selected portrait. Shares the vista's scene, lighting,
 * render pass, context restoration and clock; never mounts a second canvas. */
export class CharacterPreview3D implements Disposable {
  readonly root = new Group();
  private readonly resources = new ResourceTracker();
  private readonly player: Player3D;
  private angle = -.26;
  private phase = 0;
  private hold = 0;
  private dragging = false;

  constructor(gender: Gender, equipment: EquipmentState | undefined, quality: QualityLevel) {
    this.root.name = 'Đài chọn nhân vật';
    buildPlinth(this.root, this.resources);
    this.player = this.resources.track(new Player3D({ gender, equipment: equipment ?? emptyGear, quality, showName: false }));
    this.player.root.position.set(0, 0, 0);
    this.player.root.traverse(node => { node.castShadow = false; });
    this.player.root.rotation.y = this.angle;
    this.root.add(this.player.root);
  }

  setAvatar(gender: Gender, equipment: EquipmentState = emptyGear) {
    if (this.player.gender === gender && this.player.equipment === equipment) return;
    this.player.setGender(gender);
    this.player.setEquipment(equipment);
    this.player.root.traverse(node => { node.castShadow = false; });
    this.phase = this.hold = 0;
    this.angle = gender === 'female' ? .26 : -.26;
    this.player.root.rotation.y = this.angle;
    this.player.setAnimation('interact', true);
  }

  setDragging(value: boolean) {
    this.dragging = value;
    if (value) {
      this.angle = this.player.root.rotation.y;
      this.phase = 0;
    }
  }

  turn(radians: number) {
    this.phase = 0;
    this.angle = (this.player.root.rotation.y + radians) % TAU;
    this.player.root.rotation.y = this.angle;
    this.hold = 3;
  }

  update(dt: number) {
    this.player.update(dt);
    const { animator } = this.player.rig;
    if (animator.state === 'interact' && animator.elapsed >= .7) this.player.setAnimation('idle');
    this.hold = Math.max(0, this.hold - dt);
    if (this.dragging || this.hold > 0) return;
    // A slow, front-facing arc makes the face readable for first-time players.
    // Dragging can spin a full turn and fixes the centre of the next idle arc.
    this.phase += dt * .56;
    this.player.root.rotation.y = this.angle + .48 * Math.sin(this.phase);
  }

  dispose() {
    this.root.removeFromParent();
    this.resources.disposeAll();
  }
}
