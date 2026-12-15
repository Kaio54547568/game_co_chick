import type { Mesh } from 'three';
import type { ResourceTracker } from '../../core/ResourceTracker';
import { TRAINING_DUMMY } from '../../physics/ExclusionZones';
import { anchor, GOLD, IVORY, Joinery, lacquer, RED, step, STONE, TAU, type Point } from './SonMon3D';

const teak = 0x783c21;
const cedar = 0x48251c;

function dojo(b: Joinery) {
  b.slab(0, -.08, -1.97, 17.7, .42, 4.87, STONE, .38);
  b.slab(0, .34, -1.97, 17.26, .24, 4.71, 0xb18656, .24);
  b.slab(0, 0, .72, 5.45, .29, .73, IVORY, .08);
  for (const z of [-3.75, -.32]) {
    b.slab(0, 4.86, z, 17.26, .58, .64, cedar, .085);
    b.slab(0, 5.44, z, 17.9, .17, .84, GOLD, .09);
    for (const x of [-7.85, -3.9, 3.9, 7.85]) b.column(x, .58, z, 4.33, .264, teak);
  }
  b.roof(0, 5.81, -1.97, 18.99, 6.58, 2.33, 0x41342e, 0x63412c, 4, 0xb97945);
  for (const s of [-1, 1]) {
    b.rod([s * 3.9, 3.84, -.32], [s * 2.42, 5, -.32], .145, teak, .22, 4);
    b.rod([s * 7.85, 3.84, -.32], [s * 6.38, 5, -.32], .145, teak, .22, 4);
    // Long silk training banners, inked brushstrokes, vermilion seals.
    const x = 3.12 * s;
    b.slab(x, 1.95, .05, .93, 2.97, .06, 0xb83927);
    b.slab(x, 2.13, .09, .76, 2.64, .036, IVORY);
    b.rod([x - .56, 1.94, .05], [x + .56, 1.94, .05], .071, GOLD);
    for (const h of [2.92, 3.97]) {
      const ink = 0x312024;
      b.rod([x - .21, h + .21, .131], [x + .23, h + .29, .131], .058, ink, .023, 4);
      b.rod([x - .22, h - .04, .131], [x + .19, h + .07, .131], .043, ink, .034, 4);
      b.rod([x - s * .11, h + .37, .132], [x + s * .08, h - .24, .132], .071, ink, .041, 4);
      b.rod([x, h, .134], [x - s * .27, h - .34, .134], .052, ink, 0, 4);
    }
    b.slab(x + .14, 2.23, .132, .17, .16, .017, RED);
    // Paired racks, steel practice blades alternating with long pennons.
    for (const h of [.88, 2.09]) b.slab(5.89 * s, h, -1.09, 3.04, .16, .24, cedar);
    for (const offset of [-1.33, 1.33]) b.slab(5.89 * s + offset, .58, -1.09, .16, 1.83, .18, teak);
    for (let j = 0; j < 5; j++) {
      const x = (4.99 + j * .44) * s;
      const h = j % 2 ? 2.71 : 3.39;
      b.rod([x, .7, -.89], [x, h, -.89], .052, j % 2 ? 0xbdcfcf : teak, .048, 5);
      b.rod([x, h, -.89], [x, h + .44, -.89], .133, 0xe9f0e6, 0, 4);
      if (j % 2) b.slab(x, 1.42, -.89, .43, .085, .16, GOLD);
      else b.rod([x, h, -.89], [x + s * .14, h - .47, -.82], .11, 0xb62619, 0, 5);
    }
  }
}

// Cluster integral to the rear wall, not scattered vegetation: joined into
// the pavilion's one static draw, all stems inside its existing footprint.
function bamboo(b: Joinery) {
  for (let i = 0; i < 24; i++) {
    const x = -9.32 + i * .81, z = -4.48 + .36 * Math.cos(i * 2.61);
    const lean = Math.sin(i * 2.13) * 1.34, height = 7.2 + Math.sin(i * 53) * 2.57 + (i % 4);
    const stalk = (t: number): Point => [x + lean * t, height * t, z + .46 * t];
    b.rod(stalk(0), stalk(1), .12, i % 2 ? 0x40764a : 0x235d44, .053, 5);
    for (const t of [.34, .55, .71, .86, .967]) {
      b.rod(stalk(t), stalk(t + .008), .126, 0x89ae60, .112, 5, false);
      for (const s of [-1, 1]) {
        const [a, h, d] = stalk(t);
        const spread = 1.09 + .42 * Math.sin(i * .92 + t * 9 + s);
        b.quad([a, h, d], [a + s * spread * .5, h + .41, d - .17],
          [a + s * spread, h + .32, d + .16], [a + s * spread * .5, h + .27, d + .21],
          s === 1 ? 0x6b9b48 : 0x308752);
        b.quad([a, h, d], [a + .43 * s, h + .32, d + .32],
          [a + .91 * s, h + .13, d + .72], [a + .49 * s, h + .12, d + .51], 0x397c4d);
      }
    }
  }
}

function sparringBorder(b: Joinery) {
  // The central Bagua comes from RoadPlazaBuilder3D. Almost flush stone lip:
  // stepping onto the arena never changes collision nor hides players' feet.
  const at = (i: number, r: number, h: number): Point => [Math.cos(i * TAU / 48) * r, h, Math.sin(i * TAU / 48) * r];
  for (let i = 0; i < 48; i++) {
    const marker = i % 6 === 0;
    const y = marker ? .078 : .038;
    b.quad(at(i, 7.57, .006), at(i + 1, 7.57, .006), at(i + 1, 7.69, y), at(i, 7.69, y), 0x956338);
    b.quad(at(i, 7.69, y), at(i + 1, 7.69, y), at(i + 1, 7.94, y), at(i, 7.94, y),
      marker ? GOLD : i % 2 ? 0xe0ca93 : 0xb1a98e);
    b.quad(at(i, 7.94, y), at(i + 1, 7.94, y), at(i + 1, 8.01, 0), at(i, 8.01, 0), STONE);
    if (marker) b.rod(at(i + .5, 7.83, y), at(i + .5, 7.35, .025), .064, RED, 0, 4);
  }
}

export class TrucLamDojo3D {
  readonly shell;
  readonly root = anchor('truc_lam', 2550, 660);
  readonly dummy = anchor(TRAINING_DUMMY.id, TRAINING_DUMMY.x, TRAINING_DUMMY.y, this.root);
  private readonly trunk: Mesh;
  private strikeTime = 3;

  constructor(tracker: ResourceTracker, material = lacquer(tracker)) {
    const frame = new Joinery();
    dojo(frame);
    bamboo(frame);
    this.shell = frame.finish(this.root, 'Trúc Lâm · võ đường', material);
    const court = anchor('vo_luyen_dai', 2550, 780, this.root);
    const border = new Joinery();
    sparringBorder(border);
    border.finish(court, 'Võ Luyện Đài · vành đá', material, false);
    this.dummy.userData.interactiveZoneId = this.dummy.name;
    const stand = new Joinery();
    for (const s of [-1, 1]) {
      stand.rod([-.76, .2, -.76 * s], [.76, .2, .76 * s], .248, cedar, .248, 4);
      stand.rod([0, .8, 0], [.7 * s, .2, -.7], .108, teak, .108, 4);
    }
    stand.drum(0, .24, 0, .48, .29, 0x43413e, .43);
    stand.finish(this.dummy, 'Mộc nhân · chân đế', material);
    const post = new Joinery();
    post.drum(0, 0, 0, .348, 2.32, 0x995027, .31, 10);
    post.drum(0, 2.32, 0, .31, .066, 0xdcac68, .26, 10);
    for (let i = 0; i < 9; i++) post.drum(0, .41 + i * .062, 0, i % 2 ? .352 : .365, .062,
      i % 2 ? 0xbd8442 : 0xdfad68);
    post.drum(0, 1.89, 0, .357, .24, [0xe12c1d, .14]);
    for (const s of [-1, 1]) {
      post.rod([0, 1.46, 0], [s * .76, 1.67, .83], .125, 0xb46c35, .096, 8);
      post.rod([0, 2.02, -.21], [.87, 1.84 + s * .16, -.34 + s * .15], .124, RED, 0, 4);
    }
    post.rod([0, 1.14, 0], [0, .88, 1.13], .113, 0xb7753e, .092, 8);
    this.trunk = post.finish(this.dummy, 'Mộc nhân · thân xoay', material);
    this.trunk.position.y = .45;
    tracker.track(this.root);
  }

  triggerStrikeWobble() {
    this.strikeTime = 0;
  }

  update(dt: number) {
    if (this.strikeTime >= 3) return;
    const t = this.strikeTime = Math.min(3, this.strikeTime + step(dt));
    const swing = t < 3 ? Math.exp(-4.3 * t) * Math.sin(t * 19) : 0;
    this.trunk.rotation.set(-.23 * swing, .49 * swing, .089 * swing);
  }
}
