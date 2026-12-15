import {
  CylinderGeometry, DoubleSide, Mesh, MeshBasicMaterial, Raycaster, Vector2, Vector3,
  type Camera, type Object3D,
} from 'three';
import { logicalToWorldXZ } from '../core/CoordinateMapper';
import type { ResourceTracker } from '../core/ResourceTracker';
import { getWalkHeight } from '../physics/TerrainHeight';
import type { Disposable, InteractiveZone3D } from '../types';

type PickSurface = {
  getBoundingClientRect(): Pick<DOMRectReadOnly, 'left' | 'top' | 'width' | 'height'>;
};

// World metres; intentionally distinct from the logical interaction distance.
// The gate spans its arch opening, not the full width of the temple.
const TARGET_SIZE: Record<InteractiveZone3D['type'], [number, number]> = {
  npc: [0.94, 2.7], mob: [1.12, 2.8], training: [1.2, 2.65],
  prop: [1.12, 2.3], landmark: [1.35, 3.1], climax_gate: [4.6, 7],
};

interface PickTarget {
  zone: InteractiveZone3D;
  root?: Object3D;
  hit: Mesh;
}

/**
 * Unit-scoped, CPU-only pick volumes. These never enter the render tree or
 * shadow passes. The input controller passes only taps that began on canvas.
 */
export class RaycastPicker implements Disposable {
  private readonly geometry: CylinderGeometry;
  private readonly material: MeshBasicMaterial;
  private readonly targets = new Map<string, PickTarget>();
  private readonly ray = new Raycaster();
  private readonly ndc = new Vector2();

  constructor(tracker: ResourceTracker) {
    this.geometry = tracker.track(new CylinderGeometry(1, 1, 1, 16));
    this.material = tracker.track(new MeshBasicMaterial({ side: DoubleSide, visible: false }));
    tracker.track(this);
  }

  register(zone: InteractiveZone3D, root?: Object3D): void {
    if (root) root.userData.interactiveZoneId = zone.id;
    const [radius, height] = TARGET_SIZE[zone.type];
    const hit = new Mesh(this.geometry, this.material);
    hit.name = 'pick:' + zone.id;
    hit.userData.interactiveZoneId = zone.id;
    hit.scale.set(radius, height, radius);
    this.targets.set(zone.id, { zone, root, hit });
  }

  /** clientX/clientY are CSS pixels, not the DPR-scaled drawing buffer. */
  pick(
    clientX: number, clientY: number, camera: Camera, canvas: PickSurface, dragDistance = 0,
  ): string | null {
    if (!this.aim(clientX, clientY, camera, canvas, dragDistance)) return null;
    const hits: Mesh[] = [];
    for (const { zone, root, hit } of this.targets.values()) {
      if (root && !isVisible(root)) continue;
      // Read current patrol coordinates, even when the animated rig is batched.
      const { x, z } = logicalToWorldXZ(zone.x, zone.y);
      hit.position.set(x, getWalkHeight(x, z) + hit.scale.y / 2, z);
      hit.updateMatrixWorld();
      hits.push(hit);
    }
    return this.ray.intersectObjects(hits, false)[0]?.object.userData.interactiveZoneId ?? null;
  }

  /** Optional terrain query for diagnostics; no click-to-move side effects. */
  pickGround(
    clientX: number, clientY: number, camera: Camera, canvas: PickSurface,
    terrain: Object3D, dragDistance = 0,
  ): Vector3 | null {
    if (!this.aim(clientX, clientY, camera, canvas, dragDistance)) return null;
    return this.ray.intersectObject(terrain, true)[0]?.point ?? null;
  }

  private aim(x: number, y: number, camera: Camera, canvas: PickSurface, drag: number): boolean {
    const rect = canvas.getBoundingClientRect();
    if (!(drag >= 0 && drag < 8 && rect.width > 0 && rect.height > 0)) return false;
    const u = (x - rect.left) / rect.width;
    const v = (y - rect.top) / rect.height;
    if (!(u >= 0 && u <= 1 && v >= 0 && v <= 1)) return false;
    this.ndc.set(u * 2 - 1, 1 - v * 2);
    camera.updateWorldMatrix(true, false);
    this.ray.setFromCamera(this.ndc, camera);
    return true;
  }

  dispose(): void {
    this.targets.clear();
  }
}

function isVisible(object: Object3D): boolean {
  for (let parent: Object3D | null = object; parent; parent = parent.parent) {
    if (!parent.visible) return false;
  }
  return true;
}
