import {
  AdditiveBlending, BufferGeometry, Color, DoubleSide, Float32BufferAttribute, Group,
  Mesh, MeshBasicMaterial, PlaneGeometry, Points, PointsMaterial, RingGeometry, type Object3D,
} from 'three';
import type { CombatEnemy } from '../../types/game';
import type { LevelClimaxConfig } from '../../game/levels/levelConfig';
import { logicalToWorldXZ } from '../core/CoordinateMapper';
import { QUALITY_PRESETS } from '../core/QualityManager';
import { ResourceTracker } from '../core/ResourceTracker';
import { getWalkHeight } from '../physics/TerrainHeight';
import type { QualityLevel, QualityPresetConfig, RigAnimationState } from '../types';
import { createGroundAuraMaterial, createVfxClock } from '../vfx/Shaders';
import { Joinery, lacquer, step, TAU, type Paint, type Point } from '../world/landmarks/SonMon3D';
import { CharacterRig3D } from './CharacterRig3D';

type Quality = QualityLevel | QualityPresetConfig;
type Encounter = LevelClimaxConfig | CombatEnemy;
export interface BossOptions3D { quality?: Quality; combat?: boolean }
const ink = 0x171327, bronze = 0x946047, gold = 0xffc878, red = 0xff194c;
const styles = {
  loan_ngu_kiem_ma: { robe: 0x57112d, glow: 0xff1845, scale: 1.38 },
  vong_tu_quy_vuong: { robe: 0x222348, glow: 0x5dffe0, scale: 1.32 },
  me_am_yeu_co: { robe: 0x55268d, glow: 0xe994ff, scale: 1.33 },
  thien_dien_huyen_su: { robe: 0x33213c, glow: 0xc477ff, scale: 1.36 },
  vo_ngon_ma_ton: { robe: 0x380f27, glow: 0xb654ff, scale: 1.43 },
  climax_elite: { robe: 0x572e97, glow: 0xffc446, scale: 1.21 },
};
export type BossKind = keyof typeof styles;

// Six unit-specific sprites are not the shared character names. Resolve the
// art family, not a new CombatEnemy: names, phases, stats and IDs stay intact.
const variants = new Map<string, [BossKind, number]>([
  ['balance_phantom', ['thien_dien_huyen_su', 0x66e5ff]],
  ['lost_trail_warlord', ['loan_ngu_kiem_ma', 0xff7c32]],
  ['hollow_city_engine', ['vo_ngon_ma_ton', 0x40f8fc]],
  ['marsh_devourer', ['vong_tu_quy_vuong', 0xaff04c]],
  ['smoke_sovereign', ['vong_tu_quy_vuong', 0x80ffc1]],
  ['false_intellect', ['thien_dien_huyen_su', 0xff569a]],
]);
function identity(input: Encounter): [BossKind, number] {
  const enemy = 'enemy' in input ? input.enemy : input;
  const real = 'enemy' in input ? input.hasRealBoss : enemy.isBoss ?? !enemy.id.startsWith('climax_');
  if (!real) return ['climax_elite', styles.climax_elite.glow];
  const stem = enemy.spriteKey.split(/[?#]/)[0].split('/').pop()?.replace(/\.png$/i, '');
  for (const key of [stem, enemy.id]) {
    if (!key) continue;
    const variant = variants.get(key);
    if (variant) return variant;
    if (Object.prototype.hasOwnProperty.call(styles, key)) {
      const kind = key as BossKind;
      return [kind, styles[kind].glow];
    }
  }
  return ['loan_ngu_kiem_ma', styles.loan_ngu_kiem_ma.glow];
}

const sides = [-1, 1];
const hex = (c: number) => '#' + new Color(c).getHexString();
const ringPoint = (a: number, r: number, z = 0): Point => [Math.cos(a) * r, Math.sin(a) * r, z];
function gem(b: Joinery, x: number, y: number, z: number, w: number, h: number, color: Paint) {
  const rim: Point[] = [[x - w, y, z], [x, y + h, z], [x + w, y, z], [x, y - h, z]];
  b.loft(rim, [[x, y, z + w * .65]], color, false);
  b.loft([[x, y, z - w * .65]], rim, color, false);
}

/** One draw per rigid part, including its gilded edges, inset stones and runes. */
class Regalia {
  readonly metal;
  readonly outburst = new Group();
  readonly animate: Array<(time: number, rage: number, orbit: number) => void> = [];
  constructor(readonly rig: CharacterRig3D, readonly glow: number,
    readonly kind: BossKind, readonly tracker: ResourceTracker) {
    this.metal = lacquer(tracker);
    this.metal.roughness = .48;
    this.metal.metalness = .22;
    this.outburst.name = 'Cuồng Nộ';
    rig.torso.add(this.outburst);
  }
  attach(parts: Joinery, parent: Object3D, name: string, casts = false) {
    const mesh = new Mesh(parts.geometry(), this.metal);
    mesh.name = name;
    mesh.castShadow = casts;
    mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  }
}

function vestments(r: Regalia) {
  const { kind, rig, glow } = r;
  const lady = kind === 'me_am_yeu_co', lord = kind === 'vo_ngon_ma_ton';
  const jade = kind === 'vong_tu_quy_vuong', elite = kind === 'climax_elite';
  const mask = kind === 'thien_dien_huyen_su';
  const mantle = new Joinery(), crown = new Joinery();
  const silk = styles[kind].robe;
  const broad = lord ? .73 : lady ? .45 : .57;

  // Pleated, split tails. Deliberately uneven torn hems on the demon clans.
  for (let i = 0; i < 10; i++) {
    const position = (j: number, lower: boolean): Point => {
      const u = (j - 5) / 5;
      return lower ? [u * broad * 1.4, -.88 + Math.abs(u) * .21 + (j % 2 ? .17 : 0),
      -.52 + u * u * .31 - .08 * (j % 2)] : [u * broad * .76, .47, -.22 + u * u * .11];
    };
    mantle.quad(position(i, false), position(i + 1, false), position(i + 1, true), position(i, true), i % 3 ? silk : ink);
    if (i % 3 === 0) mantle.rod(position(i, false), position(i, true), .014, bronze, .006, 4);
  }
  for (const s of sides) {
    // Raised shoulder fans, layered lamellar plates and curling gold trim.
    const x = s * broad;
    for (let i = 0; i < 3; i++) {
      const y = .33 + .075 * i, tip = y + .06 + i * (lady ? .019 : .052);
      const edge: Point = [x * (1 + .07 * i), tip, -.045];
      const inner: Point = [s * .165, y, .14];
      mantle.loft([inner, [s * .18, y, -.17], [x * .83, y - .041, .02]], [edge], i === 1 ? bronze : ink);
      mantle.rod(inner, edge, .026, i === 2 ? gold : bronze, .01, 4);
    }
    mantle.rod([s * .29, .46, .14], [0, .19, .223], .041, gold, .016, 5);
    mantle.rod([s * .29, .41, .145], [0, .14, .235], .016, [glow, .55], .012, 4);
    gem(mantle, s * .372, .428, .143, .062, .092, [glow, .63]);
    if (!lady) {
      const horn: Point = [s * (lord ? .385 : .333), .27, -.038];
      crown.rod([s * .163, .09, .018], horn, .098, elite ? gold : bronze, .059);
      crown.rod(horn, [s * (lord ? .265 : .41), lord ? .64 : .458, -.095], .066, lord ? ink : gold, 0);
    }
    // Jade death mask, gilded veil or an exposed face with lotus drops.
    if (jade || mask || lord) {
      const shell = jade ? 0x5fb5a0 : mask ? 0xffedd8 : 0x20162b;
      crown.loft([[0, -.2, .218], [s * .19, -.031, .176], [s * .20, .137, .136], [0, .168, .209]],
        [[s * .052, .012, .264]], shell);
      crown.rod([s * .028, .013, .261], [s * .173, .065, .205], .029, ink, .011, 5);
      crown.rod([s * .039, .02, .274], [s * .144, .057, .229], .015, [glow, 2.7], .007, 5);
      if (jade) crown.rod([s * .057, -.091, .251], [s * .042, -.226, .243], .031, 0xffeabd, 0);
    } else {
      crown.rod([s * .22, .059, .04], [s * .25, -.14, .083], .012, gold, .009, 5);
      gem(crown, s * .25, -.16, .083, .038, .06, [glow, .9]);
    }
  }
  crown.drum(0, .114, -.018, .253, .055, bronze, .247, 12);
  for (let i = -2; i <= 2; i++) {
    const h = (jade || lord ? .49 : lady ? .287 : .37) - .048 * Math.abs(i);
    crown.rod([i * .082, .149, .175], [i * .109, h, .054], .049, i % 2 ? bronze : gold, .011, 5);
    gem(crown, i * .109, h, .054, .025, .047, [glow, .76]);
  }
  gem(crown, 0, .144, .237, .061, .093, gold);
  gem(crown, 0, .144, .259, .041, .071, [glow, 2.36]);
  gem(mantle, 0, .21, .235, .117, .166, gold);
  gem(mantle, 0, .21, .26, .087, .132, [glow, 1.16]);
  r.attach(mantle, rig.torso, 'Áo choàng · giáp vảy', true);
  r.attach(crown, rig.headGroup, 'Miện · ngọc ấn', true);
}

function blades(r: Regalia) {
  const blade = new Joinery();
  const section = (y: number, w: number): Point[] => [[-w, y, 0], [0, y, .047], [w, y, 0], [0, y, -.047]];
  blade.loft(section(0, .112), section(.91, .085), 0x44213f);
  blade.loft(section(.91, .085), [[0, 1.24, 0]], bronze);
  blade.drum(0, -.372, 0, .039, .38, ink);
  gem(blade, 0, -.39, 0, .074, .111, [r.glow, .85]);
  for (const s of sides) {
    blade.rod([0, 0, 0], [s * .236, .106, 0], .064, gold, .012);
    blade.rod([s * .109, .066, 0], [s * .082, .91, 0], .014, [r.glow, 1.28], .009, 4);
    blade.rod([0, .044, s * .047], [0, 1.21, s * .014], .028, [0xff3774, 1.69], .009, 4);
  }
  gem(blade, 0, .04, .049, .058, .128, [0xf883ff, 1.67]);
  const swords = r.attach(blade, r.rig.torso, 'Tam kiếm · 1');
  const hot = lacquer(r.tracker);
  hot.emissive.setHex(0x8e0b4a);
  swords.material = hot;
  for (let i = 0; i < 3; i++) {
    const sword = i ? swords.clone() : swords;
    sword.name = 'Tam kiếm · ' + (i + 1);
    if (i) r.rig.torso.add(sword);
    r.animate.push((t, rage, orbit) => {
      const a = i * TAU / 3 + orbit * .57;
      // The three orbit centres form a fan. A single circular orbit hides
      // the lower blade entirely behind the cape when approaching the gate.
      const side = i - 1;
      sword.position.set(.714 * side + .164 * Math.cos(a), (side ? .145 : .404) + .114 * Math.sin(a), -.537 + .109 * Math.cos(a));
      sword.rotation.set(.054 * Math.cos(a), .26 * Math.sin(a), -.461 * side + .118 * Math.sin(a));
      hot.emissiveIntensity = .05 + rage * (1.48 + .42 * Math.sin(t * 9));
    });
  }
  const jagged = new Joinery();
  for (let i = 0; i < 24; i++) {
    const a = i * TAU / 24;
    jagged.loft([ringPoint(a, .91), ringPoint(a + .25, .96), ringPoint(a + .12, 1.06, .085)],
      [ringPoint(a + .31, i % 2 ? 1.28 : 1.15)], ink);
    jagged.rod(ringPoint(a, .948), ringPoint(a + .25, .961), .022, [red, 2.26], .007, 4);
  }
  const halo = r.attach(jagged, r.outburst, 'Hắc khí');
  halo.position.set(0, .24, -.64);
  r.animate.push((_t, _rage, orbit) => { halo.rotation.z = -orbit * .49; });
}

function spirits(r: Regalia) {
  for (const s of sides) {
    const lamp = new Joinery();
    lamp.drum(0, -.17, 0, .12, .17, [r.glow, 1.39], .179);
    lamp.drum(0, 0, 0, .179, .17, [r.glow, .86], .12);
    for (const y of [-.2, .16]) lamp.drum(0, y, 0, .152, .043, bronze, .137);
    for (let i = 0; i < 6; i++) {
      const a = i * TAU / 6;
      const p = (radius: number, y: number): Point => [radius * Math.sin(a), y, radius * Math.cos(a)];
      lamp.rod(p(.125, -.17), p(.179, 0), .012, ink, .014, 4);
      lamp.rod(p(.179, 0), p(.125, .17), .014, ink, .012, 4);
    }
    lamp.drum(0, -.421, 0, .049, .217, [r.glow, .42], .022);
    gem(lamp, 0, .22, 0, .058, .083, gold);
    const light = r.attach(lamp, r.rig.torso, 'Quỷ đăng');
    r.animate.push((t, rage) => {
      light.position.set(s * (.87 + .077 * Math.cos(t)), .271 + s * .147 * Math.sin(t * 1.71), .027 + .16 * s * Math.cos(t * 1.4));
      light.rotation.set(.071 * Math.sin(t), s * t, s * .108 * Math.sin(t * 2));
      light.scale.setScalar(1 + .23 * rage);
    });
  }
  const scrolls = new Joinery(), flames = new Joinery();
  for (let i = 0; i < 9; i++) {
    const a = i * TAU / 9, y = (i % 3 - 1) * .18;
    const p = (u: number, v: number, d = 1.062): Point =>
      [Math.sin(a + u) * d, y + v, Math.cos(a + u) * d];
    scrolls.quad(p(-.092, -.152), p(.062, -.112), p(.092, .162), p(-.075, .151), 0xffd9a2);
    scrolls.rod(p(-.075, .151), p(.092, .162), .017, [red, 1.7], .012, 4);
    for (const dir of [-1, 1]) {
      const d = 1.062 + .006 * dir;
      scrolls.rod(p(-.051, .062, d), p(.052, .071, d), .012, 0x871832, .009, 4);
      scrolls.rod(p(.012, .106, d), p(-.023, -.075, d), .012, ink, .005, 4);
      scrolls.rod(p(-.041, -.013, d), p(.052, -.051, d), .014, ink, .006, 4);
    }
    const fire = (u: number, v: number): Point => [.216 * Math.sin(a + u), v, .216 * Math.cos(a + u)];
    flames.rod(fire(0, 0), fire(.24, .168), .067, [r.glow, 1.35], .046);
    flames.rod(fire(.24, .168), fire(.19, .29 + .14 * Math.abs(Math.sin(a))), .053, [0xc8fff9, 1.87], 0);
  }
  const scroll = r.attach(scrolls, r.outburst, 'Tàn tự');
  const fire = r.attach(flames, r.rig.headGroup, 'Quỷ hỏa');
  fire.position.y = .197;
  r.animate.push((t, rage, orbit) => {
    scroll.rotation.set(.26 + .048 * Math.sin(t), orbit * 1.5, .241);
    scroll.position.y = -.024 + .19 * Math.sin(t * 2.4);
    fire.visible = rage > .015;
    fire.scale.set(1, rage * (.94 + .25 * Math.sin(9 * t)), 1);
    fire.rotation.y = orbit;
  });
}

function ballad(r: Regalia) {
  const lute = new Joinery();
  // Rounded pear-shaped soundboard with a rose, frets and four strings.
  function rib(y: number, width: number): Point[] {
    return Array.from({ length: 12 }, (_, i) => [width * Math.cos(i * TAU / 12), y, .071 * Math.sin(i * TAU / 12)]);
  }
  const profile = [[-.26, .069], [-.2, .182], [-.097, .205], [.046, .184], [.271, .07], [.358, .038]];
  for (let i = 1; i < profile.length; i++) {
    const [y, w] = profile[i], [py, pw] = profile[i - 1];
    lute.loft(rib(py, pw), rib(y, w), i % 2 ? 0xf9bf64 : 0xd18b43, false);
    for (const s of sides) lute.rod([s * pw, py, 0], [s * w, y, 0], .015, 0x7d315f, .015, 4);
  }
  lute.drum(0, .303, 0, .056, .459, 0x642458, .04);
  for (let i = 0; i < 8; i++) {
    const y = .298 + i * .052, w = i < 6 ? .049 : .105;
    lute.rod([-w, y, .051], [w, y, .051], .011, gold, .011, 4);
  }
  gem(lute, 0, .786, 0, .071, .104, [r.glow, .95]);
  gem(lute, 0, -.063, .078, .104, .119, 0x6a2048);
  gem(lute, 0, -.063, .093, .067, .091, [0xd44bff, .66]);
  for (let i = 0; i < 4; i++) lute.rod([(i - 1.5) * .031, -.191, .13], [(i - 1.5) * .02, .734, .065], .005, [0xfff4cd, .63], .004, 4);
  const instrument = r.attach(lute, r.rig.torso, 'Tỳ bà · tứ huyền', true);
  instrument.position.set(.178, -.019, .41);
  instrument.rotation.z = .55;
  const violet = new Color(0xbd6afe);
  for (const s of sides) {
    // Folded silk follows a pair of mirrored, tapered figure-eight curves.
    const ribbon = new Joinery();
    const point = (u: number, edge: number): Point => {
      const a = u * TAU * 1.214, w = .103 * Math.sin(u * Math.PI);
      return [s * (.306 + .725 * Math.sin(u * Math.PI) + .247 * Math.sin(a) + w * edge),
      .49 + .47 * Math.sin(a) - 1.22 * u, -.27 + .327 * Math.cos(a) + w * edge * Math.sin(a)];
    };
    for (let i = 0; i < 32; i++) {
      const a = i / 32, b = (i + 1) / 32;
      ribbon.quad(point(a, -1), point(b, -1), point(b, 1), point(a, 1), [0xe7cdfb, .434]);
      ribbon.rod(point(a, 1), point(b, 1), .014, [0xffffff, .91], .012, 4, false);
    }
    const silk = r.attach(ribbon, r.rig.torso, 'Phi thiên lụa');
    const dye = lacquer(r.tracker);
    const electric = new Color(s > 0 ? 0x4ffaff : 0xff287c);
    silk.material = dye;
    r.animate.push((t, rage) => {
      dye.color.lerpColors(violet, electric, rage);
      silk.rotation.set(.157 * Math.sin(t * 1.91 + s), s * .221 * Math.sin(t * 1.54), s * .083 * Math.cos(t * 2 + s));
    });
  }
  const wave = new RingGeometry(.951, 1, 48);
  for (let i = 0; i < 3; i++) {
    const tone = new MeshBasicMaterial({
      color: i % 2 ? 0x66ecff : 0xff86e9, blending: AdditiveBlending,
      side: DoubleSide, transparent: true, depthWrite: false
    });
    tone.forceSinglePass = true;
    const pulse = new Mesh(wave, tone);
    pulse.name = 'Dư âm';
    pulse.rotation.x = -1.31;
    r.outburst.add(pulse);
    r.animate.push((t, rage) => {
      const k = (t * .76 + i / 3) % 1;
      pulse.scale.setScalar(.27 + k * 1.22);
      pulse.position.y = .241 - k * .62;
      tone.opacity = rage * (1 - k) * .86;
    });
  }
}

// Four painted expressions: hỉ, nộ, ai and the dark unpainted void.
function operaMask(mood: number): Joinery {
  const mask = new Joinery();
  const shell = [0xfde3b2, 0xa12945, 0xb7daff, 0x392352][mood];
  const pigment = mood === 3 ? 0xfc7aff : 0x39172e;
  mask.loft([[-.128, .111, 0], [0, .147, 0], [.128, .111, 0], [.113, -.036, 0], [0, -.166, 0], [-.113, -.036, 0]],
    [[0, .007, .095]], [shell, .27]);
  for (const s of sides) {
    mask.rod([s * .016, .025, .091], [s * .105, mood === 2 ? -.013 : .063, .037], .022, pigment, .014, 5);
    mask.rod([s * .033, .016, .096], [s * .083, mood === 2 ? 0 : .033, .061], .01, [mood === 1 ? 0xffe961 : 0xae54ff, 1.86], .009, 5);
    mask.rod([0, -.084, .059], [s * .06, mood === 0 ? -.037 : -.092, .04], .009, pigment, .006, 4);
    mask.rod([s * .094, .092, 0], [s * .148, .198, -.021], .035, gold, 0);
  }
  gem(mask, 0, .09, .062, .024, .035, [0xff83c3, 1.3]);
  return mask;
}

function illusions(r: Regalia) {
  // All masks and rays move with the same articulated head, so the third eye
  // remains the focal point even during a full spinning attack.
  const rays = new Joinery();
  const halo = new Group(), plane = new Group();
  plane.position.set(0, .144, .287);
  // Scale after orbiting to keep all eight masks inside the duel shot.
  plane.scale.y = .706;
  plane.add(halo);
  r.rig.headGroup.add(plane);
  for (let i = 0; i < 8; i++) {
    const a = i * TAU / 8;
    const mask = r.attach(operaMask(Math.floor(i / 2)), halo, 'Huyễn diện · ' + i);
    mask.position.set(Math.cos(a) * 1.04, Math.sin(a) * 1.04, -.079);
    rays.rod([0, 0, 0], mask.position.toArray(), .011, [i % 2 ? red : 0xaa4dff, 2], .004, 4);
    r.animate.push((_t, rage) => {
      const size = i % 2 ? rage : 1;
      mask.visible = size > .015;
      mask.scale.set(size * 1.12, size * 1.34, size * 1.12);
      mask.rotation.set(0, -.21 * Math.cos(a), -halo.rotation.z);
    });
  }
  const laser = r.attach(rays, halo, 'Thiên nhãn');
  let previousOrbit = 0, spin = 0;
  r.animate.unshift((_t, rage, orbit) => {
    // Integrate angular speed rather than multiplying total elapsed time:
    // long pauses between questions must not make the masks jump at phase 2.
    spin = rage > 0 ? spin + rage * (orbit - previousOrbit) * .55 : 0;
    previousOrbit = orbit;
    halo.rotation.z = Math.PI / 4 + .087 * Math.sin(orbit) + spin;
    laser.visible = rage > .25;
  });
}

function eclipse(r: Regalia) {
  for (const s of sides) {
    const feathers = new Joinery();
    for (let i = 0; i < 10; i++) {
      const u = i / 9;
      const root: Point = [s * (.19 + u * .15), .42 - u * .25, 0];
      const elbow: Point = [s * (.94 - u * .31), .77 - u * .88, -.21];
      const tip: Point = [s * (1.61 - .76 * u + .07 * (i % 2)), 1.04 - 1.92 * u, -.32 - u * .08];
      const fold: Point = [elbow[0], elbow[1] - .138, -.08];
      feathers.loft([root, elbow, fold], [tip], i % 2 ? 0x1a1125 : 0x35203b);
      feathers.rod(root, elbow, .04, i % 3 ? bronze : gold, .02, 4);
      feathers.rod(elbow, tip, .021, i % 3 ? [r.glow, .64] : gold, 0, 4);
    }
    const wing = r.attach(feathers, r.rig.torso, 'Cánh mực', true);
    wing.position.z = -.195;
    r.animate.push((t, rage) => {
      wing.rotation.y = s * (.16 + .14 * Math.sin(t * 1.72) - .22 * rage);
      wing.rotation.z = s * (.079 * Math.cos(t * 1.71) + .128 * rage);
    });
  }
  const disc = new Joinery(), cracks = new Joinery();
  disc.rod([0, 0, 0], [0, 0, .028], .84, 0x0d0714, .84, 36);
  for (let i = 0; i < 36; i++) {
    const a = i * TAU / 36;
    disc.rod(ringPoint(a, .848, .044), ringPoint(a + TAU / 36, .848, .044), .035, [red, 2.42], .022, 4, false);
    if (i % 6 === 0) {
      const p = ringPoint(a + .11, 1.13, .091), q = ringPoint(a + .017, 1.19, .099);
      cracks.rod(ringPoint(a, .67, .044), p, .026, [red, 2.94], .021, 4);
      cracks.rod(p, q, .022, [red, 3], .018, 4);
      cracks.rod(q, ringPoint(a + .17, 1.53, .12), .018, [red, 2.95], 0, 4);
    }
  }
  const halo = r.attach(disc, r.outburst, 'Nhật thực');
  const bolts = r.attach(cracks, r.outburst, 'Huyết lôi');
  bolts.position.set(0, .407, -.683);
  halo.position.copy(bolts.position);
  r.animate.push((t, _rage, orbit) => {
    bolts.rotation.z = orbit * .224;
    bolts.visible = Math.sin(15 * t) + Math.cos(23 * t) > -.37;
  });
  for (let i = 0; i < 6; i++) {
    const seal = new Joinery();
    const radius = .931 + i * .056;
    for (let j = 0; j < 24; j++) {
      if ((j + i) % 4 === 0) continue;
      const a = j * TAU / 24, b = (j + 1) * TAU / 24;
      seal.quad(ringPoint(a, radius), ringPoint(b, radius), ringPoint(b, radius + .022), ringPoint(a, radius + .022), [gold, 1.12]);
      if (j % 4 === 1) seal.rod(ringPoint(a, radius - .057), ringPoint(a, radius + .07), .012, gold, .014, 4);
    }
    const orbiting = r.attach(seal, r.outburst, 'Tàn ấn · ' + (i + 1));
    orbiting.position.set(0, .407, -.604 + .031 * i);
    orbiting.rotation.x = .22 * Math.cos(i);
    r.animate.push((_t, _rage, orbit) => { orbiting.rotation.z = (i % 2 ? -1 : 1) * orbit * (.28 + .04 * i); });
  }
}

function sentinel(r: Regalia) {
  for (const s of sides) {
    const haft = new Joinery();
    haft.drum(0, -.74, 0, .032, 1.709, 0x4c2649);
    for (const h of [-.72, .59, .79, .921]) haft.drum(0, h, 0, .049, .046, [gold, .31]);
    gem(haft, 0, 1.092, 0, .096, .259, gold);
    gem(haft, 0, 1.097, .04, .053, .167, [0xc974ff, 2.4]);
    for (const j of sides) {
      haft.rod([0, .881, 0], [j * .154, 1.055, 0], .036, bronze, 0, 5);
      haft.rod([0, .828, 0], [j * .085, .602, -.039], .028, [0xd67dff, .7], .013, 5);
    }
    const spear = r.attach(haft, s > 0 ? r.rig.rightHandSocket : r.rig.leftHandSocket, 'Trấn thương', true);
    spear.rotation.z = -s * .19;
    if (r.rig.animator.combat) spear.rotation.x = s < 0 ? 1.675 : .969;
  }
}

const buildSignature: Record<BossKind, (r: Regalia) => void> = {
  loan_ngu_kiem_ma: blades, vong_tu_quy_vuong: spirits, me_am_yeu_co: ballad,
  thien_dien_huyen_su: illusions, vo_ngon_ma_ton: eclipse, climax_elite: sentinel,
};

/** Purely visual: the combat overlay is the sole authority for phase and HP.
 * The level or arena tracker owns the returned actor, not its descendants. */
export class Boss3D {
  readonly root = new Group();
  readonly kind: BossKind;
  readonly rig: CharacterRig3D;
  readonly enemy: CombatEnemy;
  private readonly clock = createVfxClock();
  private readonly tracker = new ResourceTracker();
  private readonly regalia: Regalia;
  private readonly aura;
  private readonly embers;
  private readonly sparks = new Float32BufferAttribute(new Float32Array(54 * 3), 3);
  private readonly hue: Color;
  private readonly crimson = new Color(red);
  private multiplier = 1;
  private rage = 0;
  private orbit = 0;
  private current: 1 | 2 = 1;
  private disposed = false;

  constructor(input: Encounter, options: BossOptions3D = {}) {
    const [kind, glow] = identity(input);
    const combat = options.combat ?? !('enemy' in input);
    this.kind = kind;
    this.enemy = 'enemy' in input ? input.enemy : input;
    this.root.name = this.enemy.name;
    this.root.userData.bossKind = kind;
    this.root.userData.spriteKey = this.enemy.spriteKey;
    this.root.userData.enemyId = this.enemy.id;
    const base = new Group();
    this.root.add(base);
    if (!combat && 'enemy' in input) {
      const { x, z } = logicalToWorldXZ(input.x, input.y);
      // Feet on top of the raised, north-facing plinth in MaGiaoCamDia3D.
      // Keep the actual interaction anchor at the authored gate coordinates.
      this.root.position.set(x, getWalkHeight(x, z) + .77, z);
      this.root.rotation.y = Math.PI;
      this.root.userData.interactiveZoneId = 'climax_gate';
      base.position.z = 2.35;
    }
    const musician = kind === 'me_am_yeu_co';
    this.hue = new Color(glow);
    this.rig = new CharacterRig3D({
      gender: musician ? 'female' : 'male', hair: musician ? 'twin' : kind === 'loan_ngu_kiem_ma' ? 'topknot' : 'plain',
      palette: {
        robe: hex(styles[kind].robe), inner: '#291b36', accent: hex(glow), gold: '#d3a25e',
        skin: musician ? '#f7c9c8' : '#b098a7', hair: '#171323'
      },
      quality: options.quality, combat,
    });
    // The stance remains left-facing; cheat the upper silhouette slightly
    // toward the audience so paired wings and masks read in side-on duels.
    if (combat) this.rig.root.rotation.y = .503;
    if (musician) this.rig.blobShadow.visible = false;
    this.regalia = new Regalia(this.rig, glow, kind, this.tracker);
    vestments(this.regalia);
    buildSignature[kind](this.regalia);
    this.aura = createGroundAuraMaterial(glow, this.clock);
    const seal = new Mesh(new PlaneGeometry(3.5, 3.5).rotateX(-Math.PI / 2), this.aura);
    seal.position.y = .026;
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', this.sparks);
    this.embers = new Points(geometry, new PointsMaterial({
      size: .125, color: glow, transparent: true, opacity: .83, depthWrite: false, blending: AdditiveBlending,
    }));
    this.embers.material.onBeforeCompile = shader => {
      shader.fragmentShader = shader.fragmentShader.replace('#include <map_particle_fragment>', `
        vec2 uvSpark = gl_PointCoord * 2.0 - 1.0;
        float dSpark = length(uvSpark * vec2(1.4,1.0));
        diffuseColor.a *= 1.0 - smoothstep(.12,1.0,dSpark);
        diffuseColor.rgb += vec3(.95,.48,.16) * (1.0 - smoothstep(.02,.45,dSpark));
      `);
    };
    this.embers.material.customProgramCacheKey = () => 'wulin-spark-v1';
    this.embers.name = 'Tàn lửa';
    base.add(this.rig.root, seal, this.embers);
    this.tracker.track(this.root);
    this.setQuality(options.quality ?? 'high');
    this.setBossPhase(this.enemy.bossPhase ?? 1, true);
    geometry.computeBoundingSphere();
    if (geometry.boundingSphere) geometry.boundingSphere.radius = 4;
  }

  get phase() { return this.current; }

  setPhase(phase: number, immediate = false) {
    if (this.disposed) return;
    this.current = phase >= 2 && this.kind !== 'climax_elite' ? 2 : 1;
    this.root.userData.phase = this.current;
    if (immediate) {
      this.rage = this.current - 1;
      this.update(0);
    }
  }
  setBossPhase(phase: number, immediate = false) { this.setPhase(phase, immediate); }
  setAnimation(state: RigAnimationState, restart = false) {
    if (!this.disposed) this.rig.setAnimation(state, restart);
  }
  setQuality(quality: Quality) {
    if (this.disposed) return;
    const preset = typeof quality === 'string' ? QUALITY_PRESETS[quality] : quality;
    this.multiplier = preset.particleMultiplier;
    this.rig.setQuality(preset);
    this.embers.geometry.setDrawRange(0, Math.round((9 + 45 * this.rage) * this.multiplier));
  }

  update(delta: number) {
    if (this.disposed) return;
    const dt = step(delta);
    const t = this.clock.value += dt;
    this.rig.update(dt);
    const speed = dt * 1.8;
    const rage = this.rage += Math.max(-speed, Math.min(speed, this.current - 1 - this.rage));
    const orbit = this.orbit += dt * (.87 + rage * 2.42);
    const burst = this.regalia.outburst;
    burst.visible = rage > .005;
    burst.scale.setScalar(.765 + .235 * rage);
    this.rig.root.scale.setScalar(styles[this.kind].scale * (1 + rage * .12));
    if (this.kind === 'me_am_yeu_co') this.rig.root.position.y = .217 + .084 * Math.sin(t * 1.92);
    const aura = this.aura.uniforms;
    aura.uColor.value.lerpColors(this.hue, this.crimson, rage);
    const life = this.rig.animator.aura;
    aura.uOpacity.value = (.47 + rage * .45) * life;
    this.embers.material.opacity = .83 * life;
    this.regalia.metal.emissive.copy(this.crimson);
    this.regalia.metal.emissiveIntensity = rage * (.064 + .038 * Math.sin(t * 5.34));
    for (const animate of this.regalia.animate) animate(t, rage, orbit);
    const count = Math.round((9 + 45 * rage) * this.multiplier);
    this.embers.geometry.setDrawRange(0, count);
    this.embers.material.color.copy(aura.uColor.value);
    for (let i = 0; i < count; i++) {
      const a = i * 2.4 + orbit * .47, age = (i * .433 + orbit * .18) % 1;
      const radius = (1 - age * .28) * (.83 + .35 * Math.cos(i * 1.83));
      this.sparks.setXYZ(i, Math.cos(a) * radius, age * (2.16 + rage * 1.63), Math.sin(a) * radius);
    }
    this.sparks.needsUpdate = true;
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.regalia.animate.length = 0;
    this.tracker.disposeAll();
  }
}

export function createBoss3D(input: Encounter, options?: BossOptions3D) {
  return new Boss3D(input, options);
}
