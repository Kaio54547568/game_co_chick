import { Material, Object3D, Scene, ShaderMaterial, Texture } from 'three';
import type { Disposable } from '../types';

function shared(value: object): boolean {
  return 'userData' in value && typeof value.userData === 'object' && value.userData !== null
    && 'shared' in value.userData && value.userData.shared === true;
}

function disposable(value: object): value is Disposable {
  return 'dispose' in value && typeof value.dispose === 'function';
}

/**
 * Own one lifetime (world, level or preview), not the entire application.
 * Track the finished root, or track resources as they are allocated. Assets
 * shared between scopes must be marked userData.shared and disposed by the cache.
 */
export class ResourceTracker implements Disposable {
  private readonly nodes = new Set<Object3D>();
  private readonly resources = new Set<Disposable>();

  get size(): number {
    return this.nodes.size + this.resources.size;
  }

  track<T>(resource: T): T {
    this.collect(resource, new Set());
    return resource;
  }

  private collect(resource: unknown, visited: Set<object>): void {
    if (!resource || typeof resource !== 'object' || resource === this
      || visited.has(resource) || shared(resource)) return;
    visited.add(resource);

    if (Array.isArray(resource)) {
      for (const item of resource) this.collect(item, visited);
      return;
    }
    // Lights, instanced meshes and render targets have their own disposal
    // events in addition to any referenced geometries and materials.
    if (disposable(resource)) this.resources.add(resource);
    if (resource instanceof Object3D) {
      this.nodes.add(resource);
      if ('geometry' in resource) this.collect(resource.geometry, visited);
      if ('material' in resource) this.collect(resource.material, visited);
      if ('skeleton' in resource) this.collect(resource.skeleton, visited);
      if (resource instanceof Scene) {
        this.collect(resource.background, visited);
        this.collect(resource.environment, visited);
        this.collect(resource.overrideMaterial, visited);
      }
      for (const child of resource.children) this.collect(child, visited);
    } else if (resource instanceof Material) {
      // Includes all standard/PBR map properties, even optional extension maps.
      for (const value of Object.values(resource)) {
        if (value instanceof Texture) this.collect(value, visited);
      }
      if (resource instanceof ShaderMaterial) {
        for (const uniform of Object.values(resource.uniforms)) {
          this.collectUniform(uniform.value, visited);
        }
      }
    }
  }

  private collectUniform(value: unknown, visited: Set<object>): void {
    if (value instanceof Texture) {
      this.collect(value, visited);
    } else if (value && typeof value === 'object' && !visited.has(value)
      && (Array.isArray(value) || Object.getPrototypeOf(value) === Object.prototype)) {
      visited.add(value);
      for (const nested of Object.values(value)) this.collectUniform(nested, visited);
    }
  }

  disposeAll(): void {
    // Re-scan at teardown for asynchronous maps and late-added child meshes.
    // The previous registration still covers resources replaced since track().
    const visited = new Set<object>();
    for (const node of this.nodes) this.collect(node, visited);
    for (const resource of this.resources) this.collect(resource, visited);

    // An exception in a custom disposer must not strand the rest of the level.
    let firstError: unknown;
    for (const node of this.nodes) {
      try { node.removeFromParent(); } catch (error) { firstError ??= error; }
    }
    this.nodes.clear();
    for (const resource of this.resources) {
      try {
        if (!shared(resource)) resource.dispose();
      } catch (error) { firstError ??= error; }
    }
    this.resources.clear();
    if (firstError !== undefined) throw firstError;
  }

  dispose(): void {
    this.disposeAll();
  }
}
