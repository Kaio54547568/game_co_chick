import { Group, Mesh, MeshStandardMaterial, TorusGeometry } from 'three';
import type { ResourceTracker } from '../../core/ResourceTracker';
import {
  anchor, GOLD, IVORY, Joinery, lacquer, RED, step, STONE, TAU, type Paint, type Point,
} from './SonMon3D';

const jade = 0x105447, enamel = 0x188475, wood = 0x552618;

function lattice(b: Joinery, x: number, y: number, z: number, width: number, h: number) {
  b.slab(x, y, z, width + .24, h + .23, .26, wood, .06);
  b.slab(x, y + .12, z + .1, width, h, .13, [0xf5c36b, .94]);
  const face = z + .19;
  for (let i = 1; i < 5; i++) b.slab(x + (i / 5 - .5) * width, y + .09, face, .058, h + .08, .072, wood);
  for (const t of [.2, .78]) b.slab(x, y + t * h + .08, face, width + .05, .077, .09, wood);
  for (const s of [-1, 1]) {
    b.rod([x, y + .24 * h, face], [x + s * .21 * width, y + .54 * h, face], .048, RED, .048, 4, false);
    b.rod([x, y + .83 * h, face], [x + s * .21 * width, y + .54 * h, face], .048, RED, .048, 4, false);
  }
}

function hall(b: Joinery) {
  b.slab(0, -.08, -1.43, 18.3, .56, 5.25, STONE, .5);
  b.slab(0, .48, -1.43, 18.57, .2, 5.44, IVORY, .45);
  b.slab(0, .68, -1.43, 18.14, .18, 5.14, 0xbbb9aa, .37);
  for (let i = 0; i < 4; i++) b.slab(0, 0, 2 - i * .26, 4.88 - i * .08, .215 * (i + 1), .28, IVORY, .044);
  b.slab(0, .86, -1.88, 15.1, 4.54, 3.48, 0x7c3021, .43);
  b.slab(0, 4.88, -1.32, 16.82, .2, 4.24, GOLD, .17);
  b.slab(0, 5.08, -1.32, 17.59, .48, 4.57, wood, .15);
  for (const s of [-1, 1]) {
    for (const x of [1.93, 4.8, 7.83]) b.column(x * s, .86, .48, 4.13, .263, RED);
    for (const x of [3.36, 6.22]) lattice(b, x * s, 1.85, .02, 2.13, 2.22);
    // Recessed double door, gilded lintels, paired bronze ring bosses.
    b.slab(.83 * s, .86, -.035, 1.62, 3.83, .27, wood);
    for (const y of [1.2, 2.66, 4.26]) b.slab(.83 * s, y, .146, 1.55, .11, .09, GOLD);
    for (const x of [.21, 1.45]) b.slab(x * s, 1.19, .14, .082, 3.13, .09, 0xb35929);
    b.rod([s * .42, 2.4, .12], [s * .42, 2.4, .32], .17, [GOLD, .23], .11, 8);
    for (const x of [2.73, 4.25, 5.77, 7.29, 8.81]) {
      b.slab(x * s, .86, 1.02, .16, .93, .17, RED);
      b.drum(x * s, 1.79, 1.02, .152, .16, GOLD, .045, 5);
    }
    for (const y of [1.09, 1.66]) b.slab(5.76 * s, y, 1.02, 6.38, .113, .17, wood);
  }
  b.roof(0, 5.63, -1.28, 19.76, 7.36, 1.88, jade, enamel);
  // Eight-sided upper lantern storey, faceted paper walls and wraparound gallery.
  const corner = (i: number, y: number, scale = 1): Point =>
    [5.46 * scale * Math.cos(i * TAU / 8), y, 2.38 * scale * Math.sin(i * TAU / 8) - 1.28];
  for (let i = 0; i < 8; i++) {
    const [x, y, z] = corner(i, 6.84);
    b.drum(x, y, z, .244, 2.63, RED, .224);
    b.quad(corner(i, 6.67), corner(i + 1, 6.67), corner(i + 1, 9.37), corner(i, 9.37), 0x632d1e);
    b.quad(corner(i + .17, 7.45, 1.02), corner(i + .83, 7.45, 1.02),
      corner(i + .83, 8.99, 1.02), corner(i + .17, 8.99, 1.02), [0xf5c36b, .92]);
    for (const t of [.33, .5, .67]) b.rod(corner(i + t, 7.25, 1.029), corner(i + t, 9.13, 1.029), .064, wood, .064, 4);
    for (const h of [7.32, 9.14]) b.rod(corner(i, h, 1.06), corner(i + 1, h, 1.06), .15, GOLD, .15, 5);
    const [bx, , bz] = corner(i, 0, 1.355);
    b.drum(bx, 9.19, bz, .033, .73, wood, .033, 4);
    b.drum(bx, 8.93, bz, .201, .29, [GOLD, .23], .081, 6);
    b.drum(bx, 8.71, bz, .045, .23, RED, .045, 4);
  }
  b.roof(0, 9.55, -1.28, 14.8, 6.56, 2.05, 0x123a38, enamel, 8);
  b.drum(0, 11.55, -1.28, .56, .43, GOLD, .29);
  for (let i = 0; i < 8; i++) {
    const a = i * TAU / 8;
    b.rod([0, 11.77, -1.28], [.63 * Math.cos(a), 12.39, -1.28 + .63 * Math.sin(a)], .19, [0xffcc64, .42], 0);
  }
  b.drum(0, 11.95, -1.28, .32, 1.19, [GOLD, .55], 0);
}

/** Raised trigrams and diamond-shaped talismans are three-dimensional;
 * the tilted rings remain readable without any font or external texture. */
function sealRing(parent: Group, material: MeshStandardMaterial, radius: number, color: number, count: number) {
  const pivot = new Group();
  const light: Paint = [color, 1.65];
  const ring = new Mesh(new TorusGeometry(radius, .036, 5, 32), new MeshStandardMaterial({
    color, emissive: color, emissiveIntensity: 1.4, roughness: .32, metalness: .42,
  }));
  const strokes = new Joinery();
  for (let i = 0; i < count; i++) {
    const a = TAU * i / count;
    const at = (r: number, t: number): Point => [r * Math.cos(a) - t * Math.sin(a), r * Math.sin(a) + t * Math.cos(a), 0];
    strokes.rod(at(radius, 0), at(radius + .149, 0), .083, light, 0, 4);
    strokes.rod(at(radius, 0), at(radius - .114, 0), .083, light, 0, 4);
    if (i % 2 === 0) {
      for (const h of [.15, .23]) strokes.rod(at(radius + h, -.084), at(radius + h, .084), .019, light, .019, 4, false);
    }
  }
  strokes.finish(pivot, 'Bát quái', material, false);
  pivot.add(ring);
  parent.add(pivot);
  return pivot;
}

export class TangKinhCac3D {
  readonly shell;
  readonly root = anchor('tang_kinh_cac', 1150, 420);
  readonly seal = anchor('tang_kinh_cac_seal', 1150, 520, this.root);
  private readonly rings: Group[];
  private readonly scroll: Mesh;
  private time = 0;

  constructor(tracker: ResourceTracker, material = lacquer(tracker)) {
    const pavilion = new Joinery();
    hall(pavilion);
    this.shell = pavilion.finish(this.root, 'Tàng Kinh Các · lầu bát giác', material);
    this.seal.userData.interactiveZoneId = this.seal.name;
    const altar = new Joinery();
    // Walk-through seal: inlaid flush with the paving, not a blocking pedestal.
    altar.drum(0, -.008, 0, 1.21, .035, 0x175158, 1.17, 20);
    altar.drum(0, .027, 0, 1.12, .012, [GOLD, .36], 1.1, 20);
    altar.drum(0, .039, 0, 1.04, .018, jade, .99, 20);
    for (let i = 0; i < 12; i++) {
      const a = i * TAU / 12;
      altar.rod([Math.cos(a) * .64, .058, Math.sin(a) * .64],
        [Math.cos(a), .058, Math.sin(a)], .05, [0x5effda, .84], 0, 4);
    }
    altar.finish(this.seal, 'Đài ngọc', material, false);

    const suspension = new Group();
    suspension.position.y = 1.52;
    suspension.rotation.x = -.42;
    this.seal.add(suspension);
    this.rings = [sealRing(suspension, material, 1.08, 0xffbd32, 12),
      sealRing(suspension, material, .74, 0x38edff, 8)];
    const book = new Joinery();
    book.slab(0, -.42, 0, .73, .84, .074, [0x8ffff1, .88]);
    for (const s of [-1, 1]) {
      book.drum(.37 * s, -.58, 0, .086, 1.16, [GOLD, .62]);
      book.drum(.37 * s, .5, 0, .102, .12, [0xffe89f, .72], 0);
      for (let i = 0; i < 3; i++) book.slab(s * .16, -.28 + i * .2, .041, .145, .044, .01, jade);
    }
    this.scroll = book.finish(this.seal, 'Bí điển lơ lửng', material, false);
    this.scroll.rotation.x = -.45;
    this.update(0);
    tracker.track(this.root);
  }

  update(dt: number) {
    this.time += step(dt);
    this.scroll.position.y = 1.52 + Math.sin(this.time * 2.2) * .22;
    this.scroll.rotation.y = .33 * Math.sin(this.time * .92);
    this.rings[0].rotation.set(.31 * Math.sin(this.time * .83), .25, .62 * this.time);
    this.rings[1].rotation.set(-.35, .41 * Math.cos(this.time), -.87 * this.time);
  }
}
