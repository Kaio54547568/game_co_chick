import { CanvasTexture, DataTexture, SRGBColorSpace, TextureLoader, type Texture } from 'three';
import type { Disposable, QualityPresetConfig } from '../types';

export type TextureScope = 'unit' | 'shared';
type Quality = Pick<QualityPresetConfig, 'anisotropy'>;
type Loader = Pick<TextureLoader, 'loadAsync'>;
type Ticket = Promise<Texture | null>;

interface Entry {
  pending: Ticket;
  texture?: Texture;
  unit?: Ticket;
  shared?: Ticket;
}

/**
 * One cache per renderer. Register the cache with the engine's ResourceTracker,
 * not with a unit. Both scopes borrow a single read-only texture for a given URL.
 * A unit awaiting a download after clearUnit() receives null, even if the next
 * unit has requested that same image. Only this cache disposes the originals.
 */
export class TextureCache3D implements Disposable {
  private readonly entries = new Map<string, Entry>();
  private readonly retired: Ticket = Promise.resolve(null);
  private disposed = false;
  private generation = 0;
  private anisotropy = 1;

  constructor(quality: Quality = { anisotropy: 4 }, private readonly loader: Loader = new TextureLoader()) {
    this.setQuality(quality);
  }

  get size(): number { return this.entries.size; }

  setQuality({ anisotropy }: Quality): void {
    if (this.disposed || !Number.isFinite(anisotropy)) return;
    this.anisotropy = Math.max(1, Math.floor(anisotropy));
    for (const entry of this.entries.values()) {
      if (entry.texture && entry.texture.anisotropy !== this.anisotropy) {
        entry.texture.anisotropy = this.anisotropy;
        entry.texture.needsUpdate = true;
      }
    }
  }

  load(path: string, scope: TextureScope = 'unit'): Ticket {
    if (this.disposed) return this.retired;
    let entry = this.entries.get(path);
    if (!entry) {
      entry = { pending: this.retired };
      this.entries.set(path, entry);
      entry.pending = this.fetch(path, entry);
    }
    const generation = this.generation;
    return entry[scope] ??= entry.pending.then(texture =>
      this.disposed || (scope === 'unit' && generation !== this.generation) ? null : texture,
    );
  }

  /** A caller needing custom UV transforms owns its own material map, not the cache's sampler settings. */
  async loadClone(path: string, scope: TextureScope = 'unit'): Ticket {
    const generation = this.generation;
    const source = await this.load(path, scope);
    if (!source || this.disposed || (scope === 'unit' && generation !== this.generation)) return null;
    const clone = source.clone();
    clone.userData.shared = false;
    return clone;
  }

  private async fetch(path: string, entry: Entry): Ticket {
    let texture: Texture;
    try {
      texture = await this.loader.loadAsync(path);
    } catch {
      // A synchronous failure (e.g. no DOM) must still let load() register its scope.
      await Promise.resolve();
      if (this.disposed || (!entry.shared && !entry.unit)) {
        this.entries.delete(path);
        return null;
      }
      texture = stoneFallback();
    }
    if (this.disposed || (!entry.shared && !entry.unit)) {
      this.entries.delete(path);
      texture.dispose();
      return null;
    }
    texture.userData.shared = true;
    texture.colorSpace = SRGBColorSpace;
    texture.anisotropy = this.anisotropy;
    texture.needsUpdate = true;
    entry.texture = texture;
    return texture;
  }

  clearUnit(): void {
    this.generation++;
    for (const [path, entry] of this.entries) {
      entry.unit = undefined;
      if (!entry.shared && entry.texture) {
        this.entries.delete(path);
        entry.texture.dispose();
      }
      // Keep unresolved downloads until completion. Switching back before
      // completion reuses that request, but never the previous unit's ticket.
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const entry of this.entries.values()) entry.texture?.dispose();
    this.entries.clear();
  }
}

function stoneFallback(): Texture {
  if (typeof document !== 'undefined') {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 128;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = '#74796b';
      ctx.fillRect(0, 0, 128, 128);
      for (let i = 0; i < 4; i++) {
        for (let j = -1; j < 2; j++) {
          const x = j * 64 + (i % 2) * 32;
          ctx.fillStyle = (i + j) % 2 ? '#b6baa4' : '#aeaf9f';
          ctx.fillRect(x, i * 32, 63, 31);
          ctx.fillStyle = '#d5d2bd';
          ctx.fillRect(x + 1, i * 32 + 1, 61, 1);
        }
      }
      return new CanvasTexture(canvas);
    }
  }
  return new DataTexture(new Uint8Array([182, 186, 164, 255]), 1, 1);
}
