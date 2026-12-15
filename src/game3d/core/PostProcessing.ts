import { Vector2, type Camera, type Scene, type WebGLRenderer } from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { FXAAShader } from 'three/addons/shaders/FXAAShader.js';
import type { Disposable } from '../types';
import { ResourceTracker } from './ResourceTracker';

/** One HDR chain per active renderer, never one per level. */
export class PostProcessing implements Disposable {
  private readonly resources = new ResourceTracker();
  private readonly composer: EffectComposer;
  private readonly scenePass: RenderPass;
  private readonly bloom: UnrealBloomPass;
  private readonly fxaa: ShaderPass;

  constructor(renderer: WebGLRenderer, scene: Scene, camera: Camera, strength: number) {
    this.composer = this.resources.track(new EffectComposer(renderer));
    this.scenePass = this.resources.track(new RenderPass(scene, camera));
    const size = renderer.getDrawingBufferSize(new Vector2());
    // Keep the sky, stone and cloth clear; soften only bright lanterns and qi.
    this.bloom = this.resources.track(new UnrealBloomPass(size, strength, 0.34, 1.0));
    // r170 disposes the other bloom materials but omits the high-pass filter.
    this.resources.track({ dispose: () => this.bloom.materialHighPassFilter.dispose() });
    // Blur only samples colour. Do not allocate unused depth on eleven targets.
    for (const target of [this.bloom.renderTargetBright,
      ...this.bloom.renderTargetsHorizontal, ...this.bloom.renderTargetsVertical]) {
      target.depthBuffer = false;
    }
    this.composer.addPass(this.scenePass);
    this.composer.addPass(this.bloom);
    this.composer.addPass(this.resources.track(new OutputPass()));
    // Canvas MSAA doesn't affect offscreen targets. Smooth 1x silhouettes in
    // display space, skipping the extra pass on higher-density screens.
    this.fxaa = this.resources.track(new ShaderPass(FXAAShader));
    this.composer.addPass(this.fxaa);
    this.composer.setPixelRatio(1);
    this.resize(renderer);
  }

  resize(renderer: WebGLRenderer): void {
    const { x, y } = renderer.getDrawingBufferSize(new Vector2());
    // Actual pixels avoid fractional render target sizes on e.g. DPR 1.25.
    this.composer.setSize(x, y);
    // The five-level glow pyramid only needs low frequencies. Keep silhouettes,
    // shading and FXAA at the original size, but bound the bloom-only targets
    // even on high-DPI displays. r170 halves this input once per mip level.
    const scale = Math.min(.8, Math.sqrt(460_800 / (x * y)));
    this.bloom.setSize(Math.max(32, Math.round(x * scale)), Math.max(32, Math.round(y * scale)));
    this.fxaa.enabled = renderer.getPixelRatio() < 1.25;
    this.fxaa.uniforms.resolution.value.set(1 / x, 1 / y);
  }

  render(scene: Scene, camera: Camera, strength: number, dt: number): void {
    this.scenePass.scene = scene;
    this.scenePass.camera = camera;
    this.bloom.strength = strength;
    this.composer.render(dt);
  }

  dispose(): void {
    this.resources.disposeAll();
  }
}
