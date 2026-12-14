import {
  AdditiveBlending, BufferGeometry, CircleGeometry, DoubleSide, Float32BufferAttribute,
  Group, InstancedMesh, Mesh, Object3D, PlaneGeometry, Points, ShaderMaterial,
} from 'three';
import type { ResourceTracker } from '../../core/ResourceTracker';
import { createBossBarrierMaterial, createVfxClock, type VfxClock } from '../../vfx/Shaders';
import { anchor, GOLD, Joinery, lacquer, step, TAU, type Paint, type Point } from './SonMon3D';

const onyx = 0x1a1420, basalt = 0x33293f, edge = 0x504059;
const fissure: Paint = [0xff194a, 1.36];
const arcane: Paint = [0xb04aff, 1.37];

function sanctum(b: Joinery) {
  b.slab(0, -.08, -1.55, 21.75, .44, 6.26, onyx, .61);
  b.slab(0, .36, -1.55, 21.18, .24, 5.86, edge, .58);
  b.slab(0, .6, -1.55, 20.81, .17, 5.51, basalt, .43);
  b.drum(0, 7.86, -.28, .76, 1.63, edge, 1.29, 6);
  b.drum(0, 9.49, -.28, 1.25, .18, [GOLD, .28], .91, 6);
  for (const side of [-1, 1]) {
    // Broken, inward-leaning stelae. Iron fins punctuate the silhouette.
    const x = side * 5.44;
    b.slab(x, .76, -.28, 3.28, .66, 2.83, edge, .41);
    b.slab(x, 1.42, -.28, 3.03, .22, 2.71, onyx, .31);
    b.slab(x, 1.64, -.28, 2.98, .083, 2.69, arcane, .29);
    b.rod([x, 1.7, -.28], [x * .95, 7.64, -.28], 1.5, basalt, 1.18, 8);
    b.drum(.95 * x, 6.95, -.28, 1.57, .53, edge, 1.4);
    b.drum(.95 * x, 7.48, -.28, 1.4, .21, onyx, 1.73);
    b.rod([x, 7.55, -.28], [x * 1.25, 11.95, -.42], 1.42, onyx, 0, 6);
    b.rod([x, 7.68, -.28], [x * 1.56, 10.02, -.48], .83, basalt, 0, 5);
    b.rod([x * .91, 7.52, -.28], [0, 8.81, -.28], 1.45, basalt, 1.19, 7);
    b.rod([x * .96, 8.32, -.28], [0, 9.22, -.28], .92, onyx, .94, 7);
    for (const face of [-1, 1]) {
      const p = (dx: number, y: number): Point => [x + dx * side, y, -.28 + face * (1.53 - y * .039)];
      const crack = [p(-.02, 1.81), p(-.36, 3.1), p(.14, 3.66), p(-.46, 4.85), p(-.18, 5.49), p(-.28, 6.96)];
      for (let i = 1; i < crack.length; i++) b.rod(crack[i - 1], crack[i], .073, fissure, i % 2 ? .043 : .091, 4);
      b.rod(p(-.33, 3.1), p(-.71, 3.69), .054, arcane, 0, 4);
      b.rod(p(-.17, 5.49), p(.26, 5.98), .076, arcane, 0, 4);
      b.rod([x * .91, 7.36, -.28 + face * 1.39], [0, 8.71, -.28 + face * 1.19], .09, arcane);
      b.rod([x * .89, 7.05, -.28 + face * 1.37], [0, 8.41, -.28 + face * 1.17], .048, fissure);
    }

    const tx = side * 8.75;
    b.drum(tx, .77, -2.28, 1.59, .57, edge, 1.22);
    b.drum(tx, 1.34, -2.28, 1.11, 2.55, onyx, .84);
    for (const y of [1.61, 3.38]) b.drum(tx, y, -2.28, 1.25, .21, edge, 1.14);
    b.drum(tx, 3.81, -2.28, .67, .79, 0x706278, .92, 7);
    b.drum(tx, 4.6, -2.28, 1.31, 1.14, edge, 1.16, 7);
    b.drum(tx, 5.74, -2.28, 1.16, .52, basalt, .57, 7);
    for (const s of [-1, 1]) {
      // Broad brow, luminous eyes, cheek plates and curled horns.
      for (const face of [-1, 1]) {
        b.rod([tx + s * .14, 4.84, -2.28 + face * 1.07], [tx + s * .81, 5.22, -2.28 + face * .91], .148, fissure, .071, 5);
        b.rod([tx + s * .11, 5.16, -2.28 + face * 1.13], [tx + s * .97, 5.56, -2.28 + face * .87], .213, onyx, .174, 5);
        b.rod([tx + s * .54, 4.64, -2.28 + face * .87], [tx + s * .33, 3.53, -2.28 + face * .95], .21, 0xcebbb1, 0, 5);
      }
      b.rod([tx + s * .66, 5.41, -2.28], [tx + s * 1.6, 6.76, -2.28], .51, onyx, .33);
      b.rod([tx + s * 1.6, 6.76, -2.28], [tx + s * 1.42, 8.08, -2.28], .34, edge, 0);
    }
    for (let i = 0; i < 3; i++) {
      const dx = side * (6.22 + i * 1.74);
      b.rod([dx, .75, -.03], [dx - side * .32, 4.78 + i * .82, -.12], .87, basalt, .52, 5);
      b.rod([dx - side * .32, 4.76 + i * .82, -.12], [dx + side * .19, 5.98 + i * .84, -.49], .52, onyx, 0, 5);
    }
  }
}

function portal(clock: VfxClock, crown: boolean, boss: boolean) {
  const mat = new ShaderMaterial({
    name: crown ? 'Mắt trận' : 'Linh môn', side: DoubleSide, depthWrite: false, transparent: true,
    uniforms: { t: clock, open: { value: 0 }, cleansed: { value: 0 },
      isCrown: { value: crown }, boss: { value: boss } },
    vertexShader: /* glsl */ `
      varying vec2 st;
      void main() {
        st = uv * 2. - 1.;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
      }`,
    fragmentShader: /* glsl */ `
      varying vec2 st;
      uniform float t, open, cleansed;
      uniform bool isCrown, boss;
      void main() {
        float r = length(st);
        float a = atan(st.y, st.x + .00001);
        float angle = a + r*4.2 - t*mix(.8,.17,cleansed);
        float arms = abs(sin(3.*angle + .42*sin(6.*r-t)));
        float light = pow(arms,7.)*(1.-smoothstep(.35,1.13,r)) + .45*abs(sin(19.*r-2.*t));
        float haze = .14+light*.75 + .45*smoothstep(.5,.94,r);
        vec3 ink = isCrown && boss ? vec3(.84,.014,.084) : vec3(.16,.028,.38);
        vec3 bright = mix(vec3(.001,.65,.25),vec3(1.,.58,.14),cleansed);
        vec3 shade = mix(ink, bright, open);
        vec3 rgb = shade*haze + vec3(.025,.012,.037);
        float rim = 1.-smoothstep(.01,.045,abs(r-.86));
        if (isCrown && !boss) {
          float rune = 1.-smoothstep(.016,.039,abs(r-.57-.19*cos(a*6.+t)));
          rgb += vec3(1.4,.74,.21) * rune;
        }
        rgb += vec3(1.1,.75,.25) * (rim*.73+open*pow(arms,28.)*max(0.,.95-r));
        float shape = isCrown ? r : max(abs(st.x), max(-st.y, length(vec2(st.x*.59, max(0.,st.y)))));
        gl_FragColor = vec4(rgb, (1.-smoothstep(.945,1.,shape))*.94);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  mat.forceSinglePass = true;
  return mat;
}

function sparks(clock: VfxClock) {
  const seeds = new Float32Array(3 * 52);
  for (let i = 0; i < 52; i++) {
    seeds.set([Math.sin(i * 27.73) * 3.52, ((i * 37) % 52) / 52, Math.cos(i * 61.51)], i * 3);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(seeds, 3));
  const material = new ShaderMaterial({
    name: 'Linh khí', blending: AdditiveBlending, transparent: true, depthWrite: false,
    uniforms: { t: clock, alpha: { value: 0 } },
    vertexShader: /* glsl */ `
      uniform float t;
      varying float pulse;
      void main() {
        float age = fract(position.y + t*(.142+.039*position.z));
        vec3 p = vec3(position.x+.25*sin(t+age*8.), age*6.75, position.z);
        vec4 mv = modelViewMatrix * vec4(p,1.);
        pulse = sin(age*3.14159);
        gl_Position = projectionMatrix*mv;
        gl_PointSize = clamp(91. * pulse / max(1., -mv.z), 1., 12.);
      }`,
    fragmentShader: /* glsl */ `
      uniform float alpha;
      varying float pulse;
      void main() {
        float d = length(gl_PointCoord-.5);
        gl_FragColor = vec4(1.52,1.23,.34,alpha*pulse*(1.-smoothstep(.01,.5,d)));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const points = new Points(geometry, material);
  geometry.computeBoundingSphere();
  if (geometry.boundingSphere) geometry.boundingSphere.radius = 8;
  points.position.set(0, .78, -.17);
  return points;
}

function bindings() {
  const b = new Joinery();
  for (const slope of [-1, 1]) {
    for (let i = -9; i <= 9; i++) {
      const t = i * .49;
      const link = (j: number): Point => {
        const angle = TAU * j / 8, u = t + .314 * Math.cos(angle);
        const v = .18 * Math.sin(angle);
        return [u, u * slope * .53 + v * (i % 2 ? .41 : 1), v * (i % 2 ? 1 : .24) + slope * .086];
      };
      for (let j = 0; j < 8; j++) b.rod(link(j), link(j + 1), .064, i % 2 ? 0x643c62 : 0xaa8897, .068, 4, false);
    }
  }
  return b;
}

export class MaGiaoCamDia3D {
  readonly shell;
  readonly root: Group;
  private readonly clock = createVfxClock();
  private readonly barrier = new Mesh(new PlaneGeometry(8.49, 6.76), createBossBarrierMaterial(false, this.clock));
  private readonly field: Mesh<PlaneGeometry, ShaderMaterial>;
  private readonly crown: Mesh<CircleGeometry, ShaderMaterial>;
  private readonly chains: Mesh;
  private readonly pieces: InstancedMesh;
  private readonly pose = new Object3D();
  private readonly shards: Mesh[] = [];
  private readonly spirits = sparks(this.clock);
  private opening = 0;
  private target = 0;
  private purified = false;

  constructor(tracker: ResourceTracker, hasRealBoss: boolean, material = lacquer(tracker), x = 1600, y = 1720) {
    this.root = anchor('ma_giao_cam_dia', x, y);
    this.root.userData.interactiveZoneId = 'climax_gate';
    const arch = new Joinery();
    sanctum(arch);
    this.shell = arch.finish(this.root, 'Ma Giáo Cấm Địa · trấn môn', material);
    this.field = new Mesh(new PlaneGeometry(8.56, 7.58), portal(this.clock, false, hasRealBoss));
    this.crown = new Mesh(new CircleGeometry(1.9, 36), portal(this.clock, true, hasRealBoss));
    this.field.position.set(0, 4.48, -.27);
    this.barrier.position.set(0, 4.09, -.26);
    this.crown.position.set(0, 10.55, -.27);
    this.field.renderOrder = 1;
    this.crown.renderOrder = 1;
    this.barrier.renderOrder = 2;
    this.spirits.renderOrder = 3;
    this.root.add(this.field, this.barrier, this.crown, this.spirits);

    // Keep the chains and the fracture visible from either side of the arch.
    this.chains = bindings().finish(this.root, 'Xích phong ấn', material, false);
    this.chains.position.set(0, 4.1, -.28);
    const seal = new Joinery();
    const p = (angle: number, r: number, z: number): Point => [Math.cos(angle) * r, Math.sin(angle) * r, z];
    const wedge = (z: number) => [p(-.504, .09, z), p(.504, .09, z), p(.504, 1.05, z), p(-.504, 1.05, z)];
    seal.loft(wedge(-.35), wedge(.35), onyx);
    for (const s of [-1, 1]) {
      const z = s * .369;
      seal.rod(p(0, .14, z), p(0, .78, z), .109, fissure, 0, 4);
      seal.rod(p(-.50, .95, z), p(.50, .95, z), .076, [GOLD, .83], .076, 5);
    }
    this.pieces = new InstancedMesh(seal.geometry(), material, 6);
    this.pieces.name = 'Mảnh phong ấn';
    this.pieces.position.set(0, 4.1, -.28);
    this.root.add(this.pieces);

    if (hasRealBoss) {
      const obsidian = new Joinery();
      obsidian.drum(0, -1.68, 0, 0, 1.99, basalt, .482, 5);
      obsidian.drum(0, .31, 0, .482, .93, edge, 0, 5);
      obsidian.drum(0, .18, 0, .495, .14, fissure, .49, 5);
      const shard = obsidian.finish(this.root, 'Hắc thạch', material, false);
      const twin = shard.clone();
      this.root.add(twin);
      this.shards.push(shard, twin);
    }
    this.setUnlocked(false, false, true);
    tracker.track(this.root);
  }

  setUnlocked(unlocked: boolean, isDefeated: boolean, immediate = false) {
    this.target = unlocked || isDefeated ? 1 : 0;
    this.purified = isDefeated;
    if (immediate) this.opening = this.target;
    this.update(0);
  }

  update(dt: number) {
    const delta = step(dt);
    const time = this.clock.value += delta;
    const rate = delta * 1.12;
    const open = this.opening += Math.max(-rate, Math.min(rate, this.target - this.opening));
    this.barrier.material.uniforms.uDissolve.value = open;
    this.barrier.visible = this.chains.visible = open < 1;
    this.chains.rotation.z = Math.sin(time * .55) * .113 + open * 1.74;
    this.chains.scale.setScalar(1 - open);
    this.pieces.visible = open < 1;
    if (this.pieces.visible) {
      this.pieces.rotation.z = time * .35;
      const previous = this.pieces.userData.open;
      if (previous !== open) {
        for (let i = 0; i < this.pieces.count; i++) {
          const angle = i * TAU / 6;
          this.pose.rotation.set(open * 4, i * open * 1.42, angle);
          this.pose.position.set(open * 3.43 * Math.cos(angle), open * 3.24 * Math.sin(angle), open * (i % 2 ? 1 : -1));
          this.pose.scale.setScalar(1 - open * open);
          this.pose.updateMatrix();
          this.pieces.setMatrixAt(i, this.pose.matrix);
        }
        this.pieces.instanceMatrix.needsUpdate = true;
        this.pieces.computeBoundingSphere();
        this.pieces.userData.open = open;
      }
    }
    for (const surface of [this.field, this.crown]) {
      surface.material.uniforms.open.value = open;
      surface.material.uniforms.cleansed.value = this.purified ? 1 : 0;
    }
    this.spirits.visible = open > 0;
    this.spirits.material.uniforms.alpha.value = open * (this.purified ? .46 : 1);
    this.shards.forEach((shard, i) => {
      shard.visible = !this.purified;
      shard.position.set(i ? 2.79 : -2.79, 11.18 + .36 * Math.sin(time * 1.55 + i * Math.PI), -.39);
      shard.rotation.set(.08, time * .69, i ? -.28 : .28);
    });
  }
}
