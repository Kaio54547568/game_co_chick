import { WorldEngine3D, type WorldOptions3D } from './WorldEngine3D';
import type { Game3DHandle } from './types';

export type { Game3DHandle, Game3DInitialState, EnginePerformanceStats } from './types';
export type { WorldOptions3D } from './WorldEngine3D';

/** An unsupported browser must never cause a save reset. The shell can offer a
 * retry or non-3D study menu through onWebGLFallback, even on the initial mount. */
export function createGame3D(parent: HTMLElement, options: WorldOptions3D): Game3DHandle {
  try {
    return new WorldEngine3D(parent, options);
  } catch (error) {
    if (!options.onWebGLFallback) throw error;
    options.onWebGLFallback(error);
    return {
      destroy() {},
      setQuality() {},
      setCameraMode() {},
      getCurrentUnitId: () => options.unitId ?? 'g10-u01',
      getStats: () => ({ fps: 0, drawCalls: 0, triangles: 0, geometries: 0, textures: 0 }),
    };
  }
}
