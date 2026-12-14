import {
  Group, InstancedMesh, Mesh, MeshStandardMaterial, Object3D, PerspectiveCamera, PlaneGeometry,
  RepeatWrapping, Scene, Vector3,
} from 'three';
import type { EquipmentState, Gender } from '../../types/game';
import { EngineLoop } from '../core/EngineLoop';
import { IdleCadence } from '../core/IdleCadence';
import { RendererManager } from '../core/RendererManager';
import { ResourceTracker } from '../core/ResourceTracker';
import type { Disposable, UnitBiomePreset } from '../types';
import { TextureCache3D } from '../vfx/TextureCache3D';
import { AmbientWeather3D } from '../world/AmbientWeather3D';
import { getBiomePreset } from '../world/BiomeCatalog';
import { Joinery, lacquer, SonMon3D, GOLD, IVORY, type Point } from '../world/landmarks/SonMon3D';
import { LightingRig3D } from '../world/LightingRig3D';
import { buildPerimeterMountains3D } from '../world/PerimeterMountains3D';
import { SkyDome3D } from '../world/SkyDome3D';
import { CharacterPreview3D } from './CharacterPreview3D';

const dawn: UnitBiomePreset = {
  ...getBiomePreset('g10-u01'),
  skyTopColor: '#528ebc', skyHorizonColor: '#ff9748', sunColor: '#ffcf87',
  sunDirection: [-.23, .30, -1], sunIntensity: 3.5,
  fogColor: '#ffd09b', fogNear: 24, fogFar: 159,
  weatherKind: 'blossom_petals', weatherDensity: 230, accentEmissiveColor: '#ffab50',
};

/** Receding balustrades flank the gate. One batched mesh for all the rails,
 * one for each pair of hanging silk lamps. */
function garden(tracker: ResourceTracker, origin: Vector3) {
  const group = new Group();
  group.position.copy(origin);
  const rails = new Joinery();
  const material = lacquer(tracker);
  const silk = new Joinery();
  silk.lantern(0, 0, 0, .42, [0xef291d, 1.4], 0xf6a029);
  const lamps: Mesh[] = [];
  for (const side of [-1, 1]) {
    for (let i = 0; i <= 6; i++) {
      const x = side * (8.3 - .28 * i), z = 2 + i * 3;
      rails.slab(x, 0, z, .45, .91, .45, 0x7d7a6a, .085);
      rails.slab(x, .91, z, .51, .11, .51, IVORY, .085);
      rails.drum(x, 1.02, z, .15, .25, GOLD, .04);
      if (i < 6) {
        for (const y of [.32, .76]) {
          rails.rod([x, y, z], [x - side * .28, y, z + 3], .088, y === .32 ? 0x655e51 : 0xd3c199);
        }
      }
      if (i === 1 || i === 4) {
        rails.column(x, 1.02, z, 3.15, .15, 0x562329);
        rails.slab(x - side * .46, 4.16, z, 1.58, .14, .21, 0x562329, .04);
        rails.rod([x, 3.58, z], [x - side * .57, 4.16, z], .066, GOLD);
        const lamp = i === 1 && side === -1 ? silk.finish(group, 'Đăng hoa', material, false) : lamps[0].clone();
        lamp.position.set(x - side, 4.12, z);
        group.add(lamp);
        lamps.push(lamp);
      }
    }
  }
  rails.finish(group, 'Lan can đá', material);
  // Borrow one twisting peach tree in four different orientations. Stylized
  // faceted clusters progress from deep crimson shade to sunlit apricot.
  const tree = new Joinery();
  const trunk: Point[] = [[0, 0, 0], [-.22, 2.5, .12], [.72, 4, .53], [.53, 6.5, .2]];
  for (let i = 0; i < 3; i++) tree.rod(trunk[i], trunk[i + 1], .57 - .15 * i, 0x513435, .4 - .15 * i);
  for (let i = 0; i < 11; i++) {
    const a = i * 2.4, r = 3.2 - .17 * i, y = 4 + .36 * i;
    const x = Math.sin(a) * r, z = Math.cos(a) * r;
    const bend: Point = [x * .75, y - 1.4, z * .74];
    tree.rod(trunk[i < 4 ? 1 : 2], bend, .21, 0x452937, .13);
    tree.rod(bend, [x, y, z], .14, 0x452937, .045);
    for (let j = 0; j < 5; j++) {
      const b = a + j * 2.31, cx = x + Math.sin(b), cz = z + Math.cos(b);
      const h = y + .5 * Math.cos(b * 1.4);
      tree.drum(cx, h - .37, cz, .48, .66, j % 2 ? 0xca5257 : 0xab3145, 1.08, 6);
      tree.drum(cx, h + .29, cz, 1.08, .68, j % 2 ? 0xf18b76 : 0xffba87, .56, 6);
    }
  }
  const trees = new InstancedMesh(tree.geometry(), material, 4);
  const stamp = new Object3D();
  for (let i = 0; i < 4; i++) {
    stamp.position.set((i % 2 ? 1 : -1) * (i < 2 ? 12 : 8), 0, i < 2 ? -.7 : 11);
    stamp.rotation.y = i * 1.6;
    stamp.scale.setScalar([.96, 1.08, .63, .78][i]);
    stamp.updateMatrix();
    trees.setMatrixAt(i, stamp.matrix);
  }
  trees.name = 'Hoa đào';
  group.add(trees);
  tracker.track(group);
  return { group, lamps };
}

/** A single small opening scene, not a hidden copy of the playable world.
 * No EventBus, game state, combat, labels, or independent preview rAF. */
export class StartBackdrop3D implements Disposable {
  private readonly resources = new ResourceTracker();
  private readonly view: RendererManager;
  private readonly loop: EngineLoop;
  private readonly idle = new IdleCadence(30);
  private dragging = false;
  private readonly scene = new Scene();
  private readonly camera = new PerspectiveCamera(42, 1, .3, 380);
  private readonly figure: CharacterPreview3D;
  private readonly motion = window.matchMedia('(prefers-reduced-motion: reduce)');
  private readonly gate: SonMon3D;
  private readonly sky: SkyDome3D;
  private readonly petals: AmbientWeather3D;
  private readonly lamps: Mesh[];
  private readonly lights: LightingRig3D;
  private width = 0;
  private height = 0;
  private readonly focus = new Vector3();
  private disposed = false;
  private ready = false;

  constructor(private readonly host: HTMLElement, gender: Gender, gear: EquipmentState | undefined,
    private readonly show: (visible: boolean) => void) {
    this.view = new RendererManager(host, {
      labels: false, bloom: false, maxPixelRatio: 1.5, onResize: (width, height) => this.resize(width, height),
      onDetail: detail => {
        this.petals.setQuality(detail);
        this.lights.setQuality(detail);
      },
    });
    try {
      const preset = this.view.preset;
      this.sky = this.resources.track(new SkyDome3D(this.scene, dawn));
      this.gate = new SonMon3D(this.resources);
      const origin = this.gate.root.position;
      const { group, lamps } = garden(this.resources, origin);
      this.lamps = lamps;
      const mountains = this.resources.track(buildPerimeterMountains3D(dawn));
      mountains.position.copy(origin);
      mountains.scale.set(.8, .66, .74);
      mountains.rotation.y = -.11;
      const lights = this.lights = this.resources.track(new LightingRig3D(this.scene, dawn, preset));
      lights.update(this.focus.copy(origin).add(new Vector3(0, 2, 12)));
      // Only the masonry casts. Freeze the sun map after the first pass:
      // the figure uses its own contact shadow and the pendants are emissive.
      lights.sun.shadow.autoUpdate = false;
      lights.rim.intensity = 1.55;
      lights.rim.color.set('#ffeac5');
      this.petals = this.resources.track(new AmbientWeather3D(this.scene, dawn, preset));
      this.figure = this.resources.track(new CharacterPreview3D(gender, gear, preset.level));
      const floor = this.resources.track(new Mesh(new PlaneGeometry(200, 200),
        new MeshStandardMaterial({ color: 0xc3bcad, roughness: .85 })));
      floor.rotation.x = -Math.PI / 2;
      floor.position.copy(origin);
      floor.renderOrder = 200;
      floor.receiveShadow = true;
      this.scene.add(this.gate.root, group, mountains, this.figure.root, floor);
      const cache = this.resources.track(new TextureCache3D(preset));
      void cache.loadClone('/assets/game/world/ground/courtyard_stone.png').then(map => {
        if (!map) return;
        if (this.disposed) { map.dispose(); return; }
        map.wrapS = map.wrapT = RepeatWrapping;
        map.repeat.set(46, 46);
        map.needsUpdate = true;
        floor.material.map = this.resources.track(map);
        floor.material.needsUpdate = true;
        this.invalidate();
      });

      this.loop = new EngineLoop((dt, elapsed) => {
        if (this.motion.matches) return;
        this.sky.update(dt);
        this.gate.update(dt);
        this.figure.update(dt);
        this.lamps.forEach((lamp, i) => lamp.rotation.z = .105 * Math.sin(1.22 * elapsed + i));
        this.petals.update(dt, this.focus);
      }, dt => this.render(dt));
      this.view.bindLoop(this.loop);
      this.view.canvas.addEventListener('webglcontextlost', this.onLost);
      this.view.canvas.addEventListener('webglcontextrestored', this.onRestored);
      this.motion.addEventListener('change', this.invalidate);
      this.loop.start();
    } catch (error) {
      this.dispose();
      throw error;
    }
  }

  private readonly invalidate = () => {
    this.idle.reset();
    this.loop?.resume('still');
  };

  private readonly onLost = () => {
    this.ready = false;
    this.show(false);
  };

  private readonly onRestored = () => {
    this.lights.sun.shadow.needsUpdate = true;
    this.invalidate();
  };

  private resize(width: number, height: number) {
    this.width = width;
    this.height = height;
    const center = Number(getComputedStyle(this.host).getPropertyValue('--hero-x')) || .5;
    this.camera.setViewOffset(width, height, width * (.5 - center), -.02 * height, width, height);
    this.invalidate();
  }

  private render(dt: number): void | false {
    if (this.disposed || !this.height || !this.width) return;
    try {
      const sample = this.idle.sample(dt, !this.dragging && !this.motion.matches);
      if (sample === null) return false;
      const aspect = this.view.aspect;
      const origin = this.gate.root.position;
      const yaw = .085 * Math.sin(this.loop.elapsed * .11);
      const distance = Math.max(32, 27 / aspect);
      const orbit = 7;
      const player = this.figure.root;
      player.position.set(origin.x, origin.y + .183, origin.z + distance - orbit);
      player.rotation.y = yaw;
      this.camera.position.set(player.position.x + orbit * Math.sin(yaw),
        origin.y + 1.83, player.position.z + orbit * Math.cos(yaw));
      this.camera.rotation.set(0, yaw, 0);
      this.focus.copy(player.position);
      this.focus.y = 1.3;
      this.petals.update(0, this.focus);
      this.view.render(this.scene, this.camera, sample);
      if (!this.ready) {
        this.ready = true;
        this.show(true);
      }
      if (this.motion.matches) this.loop.pause('still');
    } catch (error) {
      // The HTML controls and original painting are never part of WebGL.
      this.show(false);
      this.dispose();
      console.warn('Không thể vẽ cảnh Sơn Môn.', error);
    }
  }

  setAvatar(gender: Gender, gear?: EquipmentState) {
    if (this.disposed) return;
    this.figure.setAvatar(gender, gear);
    this.invalidate();
  }

  setDragging(active: boolean) {
    this.dragging = active;
    this.figure.setDragging(active);
  }
  turn(radians: number) {
    if (this.disposed) return;
    this.figure.turn(radians);
    this.invalidate();
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.loop?.dispose();
    this.motion.removeEventListener('change', this.invalidate);
    this.view.canvas.removeEventListener('webglcontextlost', this.onLost);
    this.view.canvas.removeEventListener('webglcontextrestored', this.onRestored);
    try { this.resources.disposeAll(); }
    finally { this.view.dispose(); }
  }
}
