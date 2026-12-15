import { describe, expect, it, vi } from 'vitest';
import {
  CircleGeometry, Color, DataTexture, Group, Mesh, MeshStandardMaterial, Scene, ShaderMaterial,
  SRGBColorSpace, Texture, Vector3, WebGLRenderTarget,
} from 'three';
import { ResourceTracker } from '../../src/game3d/core/ResourceTracker';
import { ParticleSystem3D } from '../../src/game3d/vfx/ParticleSystem3D';
import {
  createBossBarrierMaterial, createBrazierFlameMaterial, createGroundAuraMaterial,
  createSkyDomeMaterial, createVfxClock, createWaterMaterial, createWindFoliageMaterial,
} from '../../src/game3d/vfx/Shaders';
import { SlashRibbon3D } from '../../src/game3d/vfx/SlashRibbon3D';
import { TextureCache3D } from '../../src/game3d/vfx/TextureCache3D';

describe('resource ownership', () => {
  it('releases nested groups, material arrays, late maps and shader uniforms exactly once over 30 units', async () => {
    const scene = new Scene();
    const levels = new ResourceTracker(), engine = new ResourceTracker();
    const cache = engine.track(new TextureCache3D(undefined, { loadAsync: async () => new Texture() }));
    const shared = (await cache.load('/stone', 'shared'))!;
    const disposeShared = vi.spyOn(shared, 'dispose');
    for (let unit = 0; unit < 30; unit++) {
      const root = new Group(), nested = new Group();
      const texture = new Texture(), late = new Texture(), geometry = new CircleGeometry(1);
      const cached = (await cache.load('/art/' + unit))!;
      const release = vi.spyOn(cached, 'dispose');
      const surface = new MeshStandardMaterial({ map: cached, emissiveMap: shared });
      const shader = new ShaderMaterial({ uniforms: { layers: { value: [{ mask: texture }, shared] } } });
      const calls = [geometry, surface, shader, texture, late].map(value => vi.spyOn(value, 'dispose'));
      nested.add(new Mesh(geometry, [surface, shader]), new Mesh(geometry, surface));
      scene.add(levels.track(root.add(nested)));
      surface.alphaMap = late;
      surface.normalMap = texture;
      levels.track(surface);
      levels.disposeAll();
      levels.disposeAll();
      expect(levels.size).toBe(0);
      expect(scene.children).toHaveLength(0);
      for (const dispose of calls) expect(dispose).toHaveBeenCalledTimes(1);
      expect(release).not.toHaveBeenCalled();
      cache.clearUnit();
      expect(release).toHaveBeenCalledTimes(1);
      expect(cache.size).toBe(1);
      expect(disposeShared).not.toHaveBeenCalled();
    }
    engine.dispose();
    expect(engine.size).toBe(0);
    expect(disposeShared).toHaveBeenCalledTimes(1);
    expect(cache.size).toBe(0);
  });

  it('continues cleaning render targets after an earlier disposer fails', () => {
    const tracker = new ResourceTracker();
    tracker.track({ dispose() { throw new Error('controlled'); } });
    const target = tracker.track(new WebGLRenderTarget(4, 4));
    const released = vi.spyOn(target, 'dispose');
    expect(() => tracker.disposeAll()).toThrow('controlled');
    expect(released).toHaveBeenCalledOnce();
    expect(tracker.size).toBe(0);
  });
});

describe('texture leases', () => {
  function pending() {
    let resolve!: (texture: Texture) => void;
    const request = new Promise<Texture>(done => { resolve = done; });
    const loadAsync = vi.fn(() => request);
    const cache = new TextureCache3D({ anisotropy: 1 }, { loadAsync });
    const texture = new Texture();
    return { cache, loadAsync, complete: () => resolve(texture), texture, dispose: vi.spyOn(texture, 'dispose') };
  }

  it('reuses an in-flight image across rapid changes without attaching stale results', async () => {
    const { cache, loadAsync, complete, texture, dispose } = pending();
    const old = cache.load('moon');
    expect(cache.load('moon')).toBe(old);
    cache.clearUnit();
    const current = cache.load('moon');
    const shared = cache.load('moon', 'shared');
    cache.setQuality({ anisotropy: 8 });
    complete();
    expect(await old).toBeNull();
    expect(await current).toBe(texture);
    expect(await shared).toBe(texture);
    expect(texture.colorSpace).toBe(SRGBColorSpace);
    expect(texture.anisotropy).toBe(8);
    expect(loadAsync).toHaveBeenCalledTimes(1);
    cache.clearUnit();
    expect(dispose).not.toHaveBeenCalled();
    cache.setQuality({ anisotropy: 4 });
    expect(texture.anisotropy).toBe(4);
    const clone = (await cache.loadClone('moon'))!;
    clone.repeat.set(20, 16);
    expect(clone.userData.shared).toBe(false);
    expect(texture.repeat.x).toBe(1);
    clone.dispose();
    cache.dispose();
    cache.dispose();
    expect(dispose).toHaveBeenCalledOnce();
  });

  it.each(['clearUnit', 'dispose'] as const)('drops late images after %s', async method => {
    const { cache, complete, dispose } = pending();
    const request = cache.load('mountains');
    cache[method]();
    complete();
    expect(await request).toBeNull();
    expect(cache.size).toBe(0);
    expect(dispose).toHaveBeenCalledOnce();
    cache.dispose();
    expect(await cache.load('closed')).toBeNull();
  });

  it('uses a valid fallback even without a DOM', async () => {
    const cache = new TextureCache3D(undefined, { loadAsync: async () => { throw new Error('decode error'); } });
    const texture = await cache.load('unreadable');
    expect(texture).toBeInstanceOf(DataTexture);
    expect(texture?.colorSpace).toBe(SRGBColorSpace);
    cache.dispose();
  });
});

describe('bounded duel effects', () => {
  const pos = new Vector3(1, 2, 3);

  it('wraps the circular pool without reallocating or reviving particles on quality switches', () => {
    const pool = new ParticleSystem3D({ particleMultiplier: .35 }, () => .5);
    const positions = pool.points.geometry.getAttribute('position');
    pool.emitBurst(pos, 280, 0xffbb11);
    pool.emitAmbientSwirl(new Vector3(17, 2, 1));
    expect(pool.activeCount).toBe(280);
    expect(positions.getX(0)).toBe(17);
    pool.setQuality({ particleMultiplier: 1 });
    pool.emitBurst(pos, 800, 0xffffff);
    expect(pool.activeCount).toBe(800);
    pool.setQuality({ particleMultiplier: .7 });
    pool.setQuality({ particleMultiplier: 1 });
    expect(pool.activeCount).toBe(560);
    expect(pool.points.geometry.getAttribute('position')).toBe(positions);
    pool.clear();
    pool.emitFootstepDust(pos);
    expect(pool.activeCount).toBe(4);
    pool.setPaused(true);
    pool.emitBurst(pos, 2, 0xff9900);
    pool.update(1);
    expect(pool.activeCount).toBe(4);
    expect(pool.points.material.uniforms.uTime.value).toBe(0);
    pool.setPaused(false);
    pool.update(1);
    expect(pool.points.material.uniforms.uTime.value).toBe(.05);
    for (let frame = 0; frame < 20; frame++) pool.update(.05);
    expect(pool.activeCount).toBe(0);
    expect(pool.points.visible).toBe(false);
    const scene = new Scene().add(pool.points);
    const dispose = vi.spyOn(pool.points.geometry, 'dispose');
    pool.dispose();
    pool.dispose();
    expect(scene.children).toHaveLength(0);
    expect(dispose).toHaveBeenCalledOnce();
  });

  it('shows a curved ribbon only during its wipe and reuses its mesh on a second hit', () => {
    const slash = new SlashRibbon3D();
    const scene = new Scene().add(slash.mesh);
    const { material, geometry } = slash.mesh;
    const release = vi.spyOn(material, 'dispose');
    expect(slash.active).toBe(false);
    slash.play(pos, 0xffcc33, .2, 1.4);
    expect(slash.active).toBe(true);
    slash.update(1);
    expect(material.uniforms.uProgress.value).toBeCloseTo(.25);
    expect(material.uniforms.uColor.value).toEqual(new Color(0xffcc33));
    slash.play(pos, '#abcdef', .1);
    expect(slash.mesh.geometry).toBe(geometry);
    expect(material.uniforms.uProgress.value).toBe(0);
    slash.update(.05);
    slash.update(.05);
    expect(slash.active).toBe(false);
    slash.dispose();
    slash.dispose();
    slash.play(pos);
    expect(slash.active).toBe(false);
    expect(release).toHaveBeenCalledOnce();
    expect(scene.children).toHaveLength(0);
  });

  it('shares a scene clock and respects the renderer output pipeline', () => {
    const time = createVfxClock();
    const barrier = createBossBarrierMaterial(false, time);
    const open = createBossBarrierMaterial(true, time);
    const wind = createWindFoliageMaterial({ uTime: time });
    const materials = [barrier, open, createBrazierFlameMaterial(0xffbb00, time),
      createGroundAuraMaterial(0x33ccaa, time), createWaterMaterial(0x456789, time),
      createSkyDomeMaterial(0x001122, 0xffcc00, 0x777799, [1, 2, 3], time)];
    expect(barrier.uniforms.uDissolve.value).toBe(0);
    expect(open.uniforms.uDissolve.value).toBe(1);
    expect(wind.userData.uTime).toBe(time);
    for (const material of materials) {
      expect(material.uniforms.uTime).toBe(time);
      expect(material.fragmentShader).toContain('#include <tonemapping_fragment>');
      expect(material.fragmentShader).toContain('#include <colorspace_fragment>');
      material.dispose();
    }
    wind.dispose();
  });
});
