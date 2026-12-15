import {
  ACESFilmicToneMapping, BufferGeometry, InstancedMesh, Light, Material, PCFSoftShadowMap,
  PerspectiveCamera, ShaderMaterial, SkinnedMesh, SRGBColorSpace, Texture,
  WebGLRenderer, type Camera, type Scene,
} from 'three';
import { CSS2DRenderer } from 'three/addons/renderers/CSS2DRenderer.js';
import type { Disposable, EnginePerformanceStats, QualityLevel, QualityPresetConfig } from '../types';
import type { EngineLoop } from './EngineLoop';
import { FrameBudget, type Pressure } from './FrameBudget';
import { PostProcessing } from './PostProcessing';
import { QualityManager, QUALITY_PRESETS } from './QualityManager';

// Pass only the last stable tier between the start scene, world and arena.
// A duel should not pay several full-cost frames to rediscover a slow GPU.
// Nothing is persisted to the learner's profile or graphics settings.
const recentBudget = new WeakMap<Document, { level: QualityLevel; pressure: Pressure }>();

export interface RendererOptions {
  quality?: QualityLevel;
  /** Disable for portrait previews or combat scenes that have no CSS2DObjects. */
  labels?: boolean;
  bloom?: boolean;
  alpha?: boolean;
  maxPixelRatio?: number;
  /** Called on automatic changes, including a budget inherited from another scene. */
  onDetail?: (preset: QualityPresetConfig) => void;
  onResize?: (width: number, height: number) => void;
}

/**
 * Own the canvas, compositor and label container but not the scene or loop.
 * The host supplies a positioned container. A perspective camera's aspect is
 * maintained automatically; use onResize for an orthographic/custom frustum.
 */
export class RendererManager implements Disposable {
  readonly renderer: WebGLRenderer;
  readonly labelRenderer?: CSS2DRenderer;
  readonly quality: QualityManager;
  readonly canvas: HTMLCanvasElement;
  private readonly observer?: ResizeObserver;
  private readonly notice: HTMLDivElement;
  private budget: FrameBudget;
  private appliedDetail: QualityLevel;
  private post?: PostProcessing;
  private currentScene?: Scene;
  private loop?: EngineLoop;
  private contextLost = false;
  private disposed = false;
  private canBloom = false;
  private bloomStrength?: number;
  private width = 0;
  private height = 0;

  constructor(private readonly parent: HTMLElement, private readonly options: RendererOptions = {}) {
    this.quality = new QualityManager(options.quality);
    this.appliedDetail = this.preset.level;
    const recent = recentBudget.get(parent.ownerDocument);
    this.budget = new FrameBudget(this.preset.level, recent?.level === this.preset.level ? recent.pressure : 0);
    this.renderer = new WebGLRenderer({
      // MSAA on the default framebuffer cannot smooth the HDR scene; FXAA
      // already does that before presentation. Keep MSAA on the direct vista.
      antialias: this.preset.antialias && options.bloom === false && this.budget.pressure < 2,
      powerPreference: 'high-performance',
      alpha: options.alpha ?? false,
    });
    this.canvas = this.renderer.domElement;
    Object.assign(this.canvas.style, {
      display: 'block', position: 'absolute', inset: '0', width: '100%', height: '100%', touchAction: 'none',
    });
    this.configure();
    this.parent.appendChild(this.canvas);
    if (options.labels !== false) {
      this.labelRenderer = new CSS2DRenderer();
      const overlay = this.labelRenderer.domElement;
      Object.assign(overlay.style, {
        position: 'absolute', inset: '0', pointerEvents: 'none', zIndex: '2',
        fontFamily: '"Be Vietnam Pro", sans-serif',
      });
      this.parent.appendChild(overlay);
    }

    this.notice = document.createElement('div');
    this.notice.setAttribute('role', 'status');
    this.notice.textContent = 'Đang khôi phục cảnh 3D…';
    this.notice.hidden = true;
    Object.assign(this.notice.style, {
      position: 'absolute', inset: '45% auto auto 50%', transform: 'translate(-50%, -50%)',
      padding: '10px 18px', background: 'rgba(16,34,40,0.9)', color: '#ffe5a7', zIndex: '3',
      borderRadius: '18px', font: '500 14px "Be Vietnam Pro", sans-serif', pointerEvents: 'none',
    });
    this.parent.appendChild(this.notice);
    this.canvas.addEventListener('webglcontextlost', this.onLost);
    this.canvas.addEventListener('webglcontextrestored', this.onRestored);
    window.addEventListener('resize', this.resize);
    if (typeof ResizeObserver !== 'undefined') {
      this.observer = new ResizeObserver(this.resize);
      this.observer.observe(parent);
    }
    this.resize();
  }

  get preset() { return this.quality.preset; }
  get adaptive(): boolean { return this.budget.pressure > 0; }
  get aspect(): number { return this.height ? this.width / this.height : 1; }

  bindLoop(loop: EngineLoop): void {
    this.loop = loop;
    if (this.contextLost) loop.pause('context');
  }

  private configure(): void {
    const renderer = this.renderer;
    renderer.outputColorSpace = SRGBColorSpace;
    renderer.toneMapping = ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    const shadows = QUALITY_PRESETS[this.budget.detail].shadowsEnabled;
    if (renderer.shadowMap.enabled !== shadows) {
      renderer.shadowMap.enabled = shadows;
      // The post chain may be unsupported. Also invalidate direct-to-canvas
      // shader variants when a previously active shadow map is bypassed.
      this.currentScene?.traverse(node => {
        if (!shadows && node instanceof Light && node.shadow?.map) {
          node.shadow.dispose();
          node.shadow.map = node.shadow.mapPass = null;
          node.shadow.needsUpdate = true;
        }
        if (!('material' in node)) return;
        const materials = Array.isArray(node.material) ? node.material : [node.material];
        for (const material of materials) if (material instanceof Material) material.needsUpdate = true;
      });
    }
    renderer.shadowMap.type = PCFSoftShadowMap;
    renderer.shadowMap.needsUpdate = true;
    // Count the entire frame including shadows and post passes, not just the final quad.
    renderer.info.autoReset = false;
    // Even the five-level scaled bloom chain costs 14–15 additional draws
    // and full-size HDR buffers. Drop it before sacrificing moving shadows.
    this.canBloom = !this.adaptive && this.preset.bloomEnabled && this.options.bloom !== false && !this.options.alpha &&
      (renderer.extensions.has('EXT_color_buffer_float') || renderer.extensions.has('EXT_color_buffer_half_float'));
    if (!this.canBloom) this.releasePost();
  }

  /** Update lighting, foliage and particle budgets in the level using the new preset. */
  setQuality(level: QualityLevel, persist = true): void {
    if (this.disposed) return;
    this.quality.setQuality(level, persist);
    this.budget = new FrameBudget(level);
    this.appliedDetail = level;
    recentBudget.delete(this.parent.ownerDocument);
    if (this.contextLost) return;
    this.configure();
    this.resize();
  }

  /** Biome values describe high quality. Medium attenuates the same art direction. */
  setBloomStrength(strength?: number): void {
    this.bloomStrength = strength !== undefined && Number.isFinite(strength)
      ? Math.min(2, Math.max(0, strength)) : undefined;
  }

  readonly resize = (): void => {
    if (this.disposed || this.contextLost) return;
    const width = this.parent.clientWidth;
    const height = this.parent.clientHeight;
    if (!width || !height) {
      this.width = this.height = 0;
      return;
    }
    // Bound full-screen HDR storage on high-DPI monitors and tablet rotations.
    const ratio = this.budget.pixelRatio(width, height, Math.min(
      window.devicePixelRatio || 1, this.preset.maxPixelRatio, this.options.maxPixelRatio ?? Infinity,
      this.renderer.capabilities.maxTextureSize / Math.max(width, height),
    ));
    if (this.width === width && this.height === height && this.renderer.getPixelRatio() === ratio) return;
    this.width = width;
    this.height = height;
    this.renderer.setDrawingBufferSize(width, height, ratio);
    this.labelRenderer?.setSize(width, height);
    this.post?.resize(this.renderer);
    this.options.onResize?.(width, height);
  };

  render(scene: Scene, camera: Camera, dt = 0): void {
    if (this.disposed || this.contextLost || !this.width || !this.height) return;
    if (this.budget.observe(dt)) {
      recentBudget.set(this.parent.ownerDocument, { level: this.preset.level, pressure: this.budget.pressure });
      this.configure();
      this.resize();
    }
    if (this.appliedDetail !== this.budget.detail) {
      this.appliedDetail = this.budget.detail;
      this.options.onDetail?.(QUALITY_PRESETS[this.appliedDetail]);
    }
    if (camera instanceof PerspectiveCamera && camera.aspect !== this.aspect) {
      camera.aspect = this.aspect;
      camera.updateProjectionMatrix();
    }
    this.currentScene = scene;
    this.renderer.info.reset();
    const strength = this.bloomStrength === undefined ? this.preset.bloomStrength
      : this.bloomStrength * this.preset.bloomStrength / QUALITY_PRESETS.high.bloomStrength;
    if (this.canBloom && strength > 0) {
      this.post ??= new PostProcessing(this.renderer, scene, camera, strength);
      this.post.render(scene, camera, strength, dt);
    } else {
      this.renderer.render(scene, camera);
    }
    if (this.labelRenderer) {
      // WebGLRenderer already updated this exact scene, including every
      // skinned bone. CSS2DRenderer must project it, not traverse it again
      // to recompute world transforms for hundreds of unrelated meshes.
      const auto = scene.matrixWorldAutoUpdate;
      scene.matrixWorldAutoUpdate = false;
      try { this.labelRenderer.render(scene, camera); }
      finally { scene.matrixWorldAutoUpdate = auto; }
    }
  }

  getStats(fps = this.loop?.fps ?? 0): EnginePerformanceStats {
    const { render, memory } = this.renderer.info;
    return {
      fps, drawCalls: render.calls, triangles: render.triangles,
      geometries: memory.geometries, textures: memory.textures,
    };
  }

  private releasePost(): void {
    this.post?.dispose();
    this.post = undefined;
  }

  /**
   * In r170, old buffer/texture disposal listeners otherwise try to delete
   * invalid GL handles from the restored context. Invalidate only those GPU
   * bindings while the context is lost. Keep the graph, typed arrays, cached
   * images and game state intact: Three reuploads them on the next render.
   */
  private invalidateBindings(scene: Scene): void {
    const bindings = new Set<Disposable>();
    const collectTexture = (value: unknown): void => {
      if (value instanceof Texture && !value.isRenderTargetTexture) bindings.add(value);
      else if (Array.isArray(value)) value.forEach(collectTexture);
    };
    const collectMaterial = (value: unknown): void => {
      if (Array.isArray(value)) value.forEach(collectMaterial);
      if (!(value instanceof Material)) return;
      for (const map of Object.values(value)) if (map instanceof Texture) bindings.add(map);
      // onBeforeCompile can inject samplers into stock materials, such as the
      // terrain's uEarth. Three r170 stores those only in the compiled uniforms.
      const compiled = this.renderer.properties.get(value);
      const uniforms = value instanceof ShaderMaterial ? value.uniforms :
        compiled && typeof compiled === 'object' && 'uniforms' in compiled ? compiled.uniforms : null;
      if (uniforms && typeof uniforms === 'object') {
        for (const uniform of Object.values(uniforms)) {
          if (uniform && typeof uniform === 'object' && 'value' in uniform) collectTexture(uniform.value);
        }
      }
    };
    collectTexture(scene.background);
    collectTexture(scene.environment);
    scene.traverse(node => {
      if ('geometry' in node && node.geometry instanceof BufferGeometry) bindings.add(node.geometry);
      if ('material' in node) collectMaterial(node.material);
      // The skinning sampler is owned by Skeleton, not the material uniforms.
      // Retire its old GL binding without clearing the live bone transforms.
      if (node instanceof SkinnedMesh) collectTexture(node.skeleton?.boneTexture);
      if (node instanceof InstancedMesh) {
        // InstancedMesh.dispose() also discards the CPU morph texture reference.
        collectTexture(node.morphTexture);
        node.dispatchEvent({ type: 'dispose' });
      }
      if (node instanceof Light) node.shadow?.dispose();
    });
    for (const binding of bindings) binding.dispose();
  }

  private readonly onLost = (event: Event): void => {
    event.preventDefault();
    this.contextLost = true;
    this.loop?.pause('context');
    this.releasePost();
    if (this.currentScene) this.invalidateBindings(this.currentScene);
    if (this.labelRenderer) this.labelRenderer.domElement.hidden = true;
    this.notice.hidden = false;
  };

  private readonly onRestored = (): void => {
    // Three has reinitialised the GL state. Discard previous dimensions so the
    // viewport is reapplied; allocate fresh post targets lazily on first draw.
    this.contextLost = false;
    this.width = this.height = 0;
    this.configure();
    this.resize();
    this.notice.hidden = true;
    if (this.labelRenderer) this.labelRenderer.domElement.hidden = false;
    this.loop?.resume('context');
  };

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.observer?.disconnect();
    window.removeEventListener('resize', this.resize);
    this.canvas.removeEventListener('webglcontextlost', this.onLost);
    this.canvas.removeEventListener('webglcontextrestored', this.onRestored);
    this.releasePost();
    this.renderer.dispose();
    if (!this.contextLost && this.renderer.extensions.has('WEBGL_lose_context')) {
      this.renderer.forceContextLoss();
    }
    this.labelRenderer?.domElement.remove();
    this.canvas.remove();
    this.notice.remove();
    this.loop = undefined;
    this.currentScene = undefined;
  }
}
