import {
  Box3, BufferAttribute, DynamicDrawUsage, Frustum, Matrix4, Mesh, Vector3, type Camera,
} from 'three';

// Adjacent triangles in procedural meshes tend to belong to one roof, stair,
// ornament or ridge. A chunk must include *every corner* of every triangle:
// checking only the centre can punch holes at the edge of the screen.
const CHUNK = 32 * 3;

class StaticBatch {
  private readonly bounds: Box3[] = [];
  private readonly chunks: (Uint16Array | Uint32Array)[] = [];
  private readonly index: BufferAttribute;
  private readonly visible: Uint8Array;

  constructor(private readonly mesh: Mesh) {
    const { geometry } = mesh;
    const position = geometry.getAttribute('position');
    if (!geometry.index) {
      const Index = position.count < 65535 ? Uint16Array : Uint32Array;
      const buffer = new Index(position.count);
      for (let i = 0; i < buffer.length; i++) buffer[i] = i;
      geometry.setIndex(new BufferAttribute(buffer, 1));
    }
    this.index = geometry.index!.setUsage(DynamicDrawUsage);
    const source = this.index.array.slice() as Uint16Array | Uint32Array;
    mesh.updateWorldMatrix(true, false);
    const point = new Vector3();
    for (let i = 0; i < source.length; i += CHUNK) {
      const box = new Box3();
      const end = Math.min(i + CHUNK, source.length);
      this.chunks.push(source.subarray(i, end));
      for (let j = i; j < end; j++) {
        box.expandByPoint(point.fromBufferAttribute(position, source[j]).applyMatrix4(mesh.matrixWorld));
      }
      this.bounds.push(box.expandByScalar(.02));
    }
    this.visible = new Uint8Array(this.bounds.length).fill(1);
  }

  cull(view: Frustum, shadows: boolean): void {
    // An off-screen eave can still cast a shadow onto a visible courtyard.
    const keepAll = shadows && this.mesh.castShadow;
    let changed = false;
    for (let i = 0; i < this.bounds.length; i++) {
      const show = keepAll || view.intersectsBox(this.bounds[i]) ? 1 : 0;
      if (this.visible[i] !== show) {
        this.visible[i] = show;
        changed = true;
      }
    }
    if (!changed) return;
    let count = 0;
    for (let i = 0; i < this.bounds.length; i++) {
      if (!this.visible[i]) continue;
      const chunk = this.chunks[i];
      this.index.array.set(chunk, count);
      count += chunk.length;
    }
    this.mesh.geometry.setDrawRange(0, count);
    if (count) this.index.needsUpdate = true;
  }
}

/**
 * Opt-in only: static, opaque, uniquely owned triangle batches with no other
 * draw-range users. Keep the original single draw and vertex buffers. Only
 * rewrite the preallocated index buffer when a cluster crosses a clip plane.
 */
export class StaticBatches {
  private readonly batches: StaticBatch[] = [];
  private readonly projection = new Matrix4();
  private readonly previous = new Matrix4();
  private readonly view = new Frustum();
  private lastShadows?: boolean;

  add(...meshes: Mesh[]): void {
    for (const mesh of meshes) this.batches.push(new StaticBatch(mesh));
    this.lastShadows = undefined;
  }

  /** Quality may recover just after a camera update, before the shadow pass. */
  restoreCasters(): void {
    if (this.lastShadows !== false) return;
    this.lastShadows = true;
    for (const batch of this.batches) batch.cull(this.view, true);
  }

  /** Call after camera matrices are current, before either render pass. */
  update(camera: Camera, shadows: boolean): void {
    this.projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    if (shadows === this.lastShadows && this.previous.equals(this.projection)) return;
    this.lastShadows = shadows;
    this.previous.copy(this.projection);
    this.view.setFromProjectionMatrix(this.projection);
    for (const batch of this.batches) batch.cull(this.view, shadows);
  }
}
