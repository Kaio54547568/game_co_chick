import { DoubleSide, Mesh, PlaneGeometry, ShaderMaterial } from 'three';
import type { ResourceTracker } from '../../core/ResourceTracker';
import { anchor, GOLD, IVORY, Joinery, lacquer, RED, step, STONE, TAU, type Point } from './SonMon3D';

function wisdomMist() {
  const mat = new ShaderMaterial({
    name: 'Sương lam', transparent: true, side: DoubleSide, depthWrite: false,
    uniforms: { time: { value: 0 } },
    vertexShader: /* glsl */ `
      varying vec2 st;
      void main() {
        st = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
      }`,
    fragmentShader: /* glsl */ `
      varying vec2 st;
      uniform float time;
      void main() {
        float x = st.x * 10. - time * .43;
        float y = st.y + .073*sin(x * 2.3 - time * .54) + .115*cos(x * .6);
        float mist = exp(-43.*(y-.45)*(y-.45)) * (.76+.22*sin(x*2.));
        float edges = sin(st.x*3.14159)*sin(st.y*3.14159);
        gl_FragColor = vec4(.4, .85, 1., edges * mist * .36);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  mat.forceSinglePass = true;
  return mat;
}

export class MinhTrietCac3D {
  readonly shell;
  readonly root = anchor('minh_triet_cac', 750, 1180);
  private readonly lamps: Mesh[];
  private readonly mist = wisdomMist();

  constructor(tracker: ResourceTracker, material = lacquer(tracker)) {
    const b = new Joinery();
    const azure = 0x2563eb, teal = 0x115174;
    const at = (i: number, y: number, r: number): Point => [r * Math.cos(i * TAU / 6), y, r * Math.sin(i * TAU / 6)];
    const row = (r: number, y: number) => Array.from({ length: 6 }, (_, i) => at(i, y, r));
    // All six open sides are passable. A low inlay replaces a high raised floor.
    b.loft(row(3.33, -.039), row(3.22, .031), STONE);
    b.loft(row(3.14, .032), row(3.11, .046), 0xb8c6bf);
    for (let i = 0; i < 6; i++) {
      const [x, , z] = at(i, .04, 2.82);
      b.column(x, .04, z, 3.96, .171, teal);
      b.rod(at(i, 4.11, 2.85), at(i + 1, 4.11, 2.85), .231, teal);
      b.rod(at(i, 4.36, 2.97), at(i + 1, 4.36, 2.97), .089, [GOLD, .26]);
      b.rod(at(i, 3.58, 2.82), at(i, 4.49, 3.81), .122, 0x4a7e9a, .176, 4);
    }
    b.roof(0, 4.55, 0, 7.84, 7.84, 2.25, azure, 0x38bdf8, 6, 0xefce80);
    b.drum(0, 6.72, 0, .37, .47, GOLD, .135);
    b.drum(0, 7.19, 0, .17, .52, [0x38bdf8, 1.16], 0);

    // The desk sits to the west so the trail arriving from the north-east
    // remains open. Inkstone, bamboo brush, paperweights and unfurled silk.
    b.slab(-.91, .046, -.71, 1.36, .21, .79, STONE, .13);
    b.slab(-.91, .256, -.71, .81, .46, .56, 0xaab1b6, .1);
    b.slab(-.91, .716, -.71, 1.88, .18, .9, IVORY, .074);
    b.slab(-.71, .896, -.71, 1.2, .024, .6, 0xffefcd);
    b.drum(-1.57, .896, -.71, .16, .064, 0x253c4e, .142);
    b.rod([-1.59, .97, -.7], [-1.24, 1.03, -.13], .024, 0x69472e, .041, 5);
    for (const s of [-1, 1]) {
      b.rod([-.71 + s * .54, .96, -1.06], [-.71 + s * .54, .96, -.36], .061, GOLD);
      // Scrolls hang from the rear crossbar above head height.
      const x = 1.02 * s;
      b.slab(x, 2.08, -2.41, .68, 2.02, .043, 0x9c7844);
      b.slab(x, 2.19, -2.37, .57, 1.8, .039, IVORY);
      b.rod([x - .41, 2.08, -2.41], [x + .41, 2.08, -2.41], .06, teal);
      for (let i = 0; i < 5; i++) {
        const y = 3.74 - i * .239;
        b.rod([x - .181, y, -2.34], [x + .176, y + s * .044, -2.34], .034, teal, .024, 4);
        b.rod([x, y + .04, -2.34], [x + .07 * s, y - .146, -2.34], .041, teal, 0, 4);
      }
      b.slab(x + .092, 2.25, -2.34, .139, .14, .023, RED);
    }
    this.shell = b.finish(this.root, 'Minh Triết Các · lục giác đình', material);

    const glimmer = new Joinery();
    glimmer.lantern(0, 0, 0, .315, [0x36caff, 1.78], azure);
    const left = glimmer.finish(this.root, 'Đèn minh triết', material, false);
    const right = left.clone();
    this.root.add(right);
    this.lamps = [left, right];

    const mist = new Mesh(new PlaneGeometry(6.53, 1.14), this.mist);
    mist.position.set(0, .58, 1.33);
    this.root.add(mist);
    this.update(0);
    tracker.track(this.root);
  }

  update(dt: number) {
    const t = this.mist.uniforms.time.value += step(dt);
    this.lamps.forEach((lamp, i) => {
      const phase = t * 1.18 + i * Math.PI;
      lamp.position.set((i ? 1 : -1) * 2.37, 2.97 + .18 * Math.sin(phase), 1.73 + .08 * Math.cos(phase));
      lamp.rotation.z = Math.sin(phase) * .092;
    });
  }
}
