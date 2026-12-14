import { Group, Mesh, PlaneGeometry, type Object3D } from 'three';
import type { LevelNpcConfig } from '../../game/levels/levelConfig';
import { logicalToWorldXZ } from '../core/CoordinateMapper';
import { ResourceTracker } from '../core/ResourceTracker';
import { getWalkHeight } from '../physics/TerrainHeight';
import type { Disposable, QualityLevel, QualityPresetConfig } from '../types';
import { createGroundAuraMaterial, createVfxClock } from '../vfx/Shaders';
import { Joinery, lacquer, TAU, type Paint, type Point } from '../world/landmarks/SonMon3D';
import { CharacterRig3D } from './CharacterRig3D';

type Quality = QualityLevel | QualityPresetConfig;

export interface Npc3D extends Disposable {
  readonly root: Group;
  readonly rig: CharacterRig3D;
  readonly config: LevelNpcConfig;
  update(dt: number): void;
  setQuality(quality: Quality): void;
}

const GOLD: Paint = [0xffc45a, .2], JADE: Paint = [0x2bd5a6, .49], SILVER: Paint = [0xcbecff, .31];
const INK = 0x201a36, RED = 0xb22034, PAPER = 0xffe8b9;

// Each accessory assembly moves as one piece on a bone. Stroke, gem and
// embroidery vertices share the same material as lacquered architectural trim.
function gem(b: Joinery, [x, y, z]: Point, r: number, h: number, paint: Paint) {
  const rim: Point[] = [[x - r, y, z], [x, y, z + r * .73], [x + r, y, z], [x, y, z - r * .73]];
  b.loft([[x, y - h, z]], rim, paint, false);
  b.loft(rim, [[x, y + h, z]], paint, false);
}

function spectacles(b: Joinery, color: Paint) {
  for (const s of [-1, 1]) {
    const at = (i: number, r: number): Point => {
      const a = TAU * i / 12;
      const x = .083 + Math.cos(a) * r;
      return [s * x, .015 + Math.sin(a) * r * .78, .237 - .16 * x];
    };
    for (let i = 0; i < 12; i++) {
      b.quad(at(i, .062), at(i + 1, .062), at(i + 1, .075), at(i, .075), color);
    }
    b.rod(at(0, .071), [.227 * s, .021, -.03], .009, color, .008, 4);
  }
  b.rod([-.016, .02, .233], [.016, .02, .233], .008, color, .008, 4);
}

function phoenixCrown(b: Joinery) {
  spectacles(b, 0x4c1522);
  b.drum(0, .166, 0, .215, .055, GOLD, .195, 12);
  for (const s of [-1, 1]) {
    for (let i = 0; i < 4; i++) {
      const x = s * (.12 + .064 * i), y = .43 - .05 * i;
      const root: Point = [s * .043 * i, .153, .204 - i * .022];
      const barb: Point = [x * .69, y - .086, .21 - .027 * i];
      b.rod(root, barb, .012, GOLD, .045, 4);
      b.rod(barb, [x, y, .108 - .028 * i], .045, GOLD, .001, 4);
      gem(b, [barb[0], barb[1], barb[2] + .038], .019, .039, i % 2 ? RED : JADE);
    }
    b.rod([s * .27, .247, .055], [s * .27, .044, .055], .005, GOLD, .005, 4);
    gem(b, [s * .27, .03, .055], .029, .055, JADE);
  }
  gem(b, [0, .195, .22], .064, .107, GOLD);
  gem(b, [0, .184, .24], .039, .074, [0xfb2035, .5]);
}

function imperialCape(b: Joinery) {
  const pleat = (i: number, t: number): Point => {
    const u = (i - 6) / 6;
    return [u * (.32 + t * .39), .465 - t * (1.38 - .17 * u * u),
      -.126 - t * (.53 + (i % 2) * .093) + u * u * (.08 + .31 * t)];
  };
  for (let i = 0; i < 12; i++) {
    const j = i + 1;
    b.quad(pleat(i, 0), pleat(j, 0), pleat(j, .935), pleat(i, .935), i % 2 ? 0x99162d : 0xc6263c);
    b.quad(pleat(i, .935), pleat(j, .935), pleat(j, .968), pleat(i, .968), GOLD);
    b.quad(pleat(i, .968), pleat(j, .968), pleat(j, 1), pleat(i, 1), 0x551736);
  }
  for (const edge of [0, 12]) b.rod(pleat(edge, 0), pleat(edge, 1), .02, GOLD, .025, 4);
}

function fan(b: Joinery) {
  const point = (i: number, r: number): Point => {
    const a = (i - 6) * .156;
    return [Math.sin(a) * r, Math.cos(a) * r, (i % 2) * .033 * r];
  };
  for (let i = 0; i < 12; i++) {
    const j = i + 1;
    b.quad(point(i, .157), point(j, .157), point(j, .51), point(i, .51), i % 2 ? RED : 0xf45244);
    b.quad(point(i, .51), point(j, .51), point(j, .544), point(i, .544), GOLD);
  }
  for (let i = 0; i <= 12; i += 2) b.rod([0, 0, .01], point(i, .55), .007, GOLD, .009, 4);
  gem(b, [0, .32, .032], .105, .15, GOLD);
  gem(b, [0, .32, .082], .065, .102, JADE);
  b.rod([0, 0, 0], [0, -.21, 0], .015, GOLD, .012, 4);
  gem(b, [0, -.21, 0], .035, .063, JADE);
}

// Split-front silk panels taper outwards into an undulating, gold-edged
// train. Leave the rig's own belt, raised embroidery and boots visible.
function silkTrain(b: Joinery, main: number, shade: number, trim: Paint, width: number) {
  const seam = (n: number, t: number): Point => {
    const angle = Math.sign(n) * (.43 + .22 * t) + (Math.PI - .43 - .22 * t) * n / 7;
    const fold = Math.abs(n % 2) * t * .029;
    // Flare quickly below the sash to clear the split knee panels and
    // trailing flap on the underlying animated robe, then taper to the hem.
    const flare = Math.min(1, t / .268) * (1 - t);
    return [Math.sin(angle) * (.252 + width * t + fold + .119 * flare),
      -.017 - t * (.904 + .028 * Math.cos(4 * angle) - .057 * Math.cos(angle)),
      Math.cos(angle) * (.191 + .182 * t + fold + .086 * flare) - .073 * t];
  };
  for (const s of [-1, 1]) {
    for (let i = 1; i < 7; i++) {
      const a = i * s, c = (i + 1) * s;
      const panel = (from: number, to: number, paint: Paint) =>
        b.quad(seam(a, from), seam(c, from), seam(c, to), seam(a, to), paint);
      panel(0, .268, i % 2 ? main : shade);
      panel(.268, .892, i % 2 ? main : shade);
      panel(.892, .928, trim);
      panel(.928, 1, shade);
      if (i === 1) {
        b.rod(seam(a, 0), seam(a, .268), .015, trim, .019, 4);
        b.rod(seam(a, .268), seam(a, 1), .019, trim, .021, 4);
      }
    }
  }
}

function satchel(b: Joinery) {
  b.slab(0, -.24, -.265, .55, .54, .26, 0x644233, .055);
  b.slab(0, .15, -.28, .58, .16, .3, 0x9b6943, .052);
  b.slab(0, .06, -.427, .065, .17, .03, GOLD);
  for (const s of [-1, 1]) {
    b.drum(s * .24, -.134, -.249, .09, .655, PAPER, .09, 8);
    b.drum(s * .24, .43, -.249, .096, .046, GOLD);
    b.drum(s * .24, .52, -.249, .048, .073, 0x633624);
  }
}

function notebook(b: Joinery) {
  // Woven bindings, paired page blocks, red bookmark, alternating ink lines.
  for (const s of [-1, 1]) {
    const page = (x: number, y: number, z = 0): Point => [x * s, y, x * .41 + z];
    b.quad(page(0, -.191), page(.267, -.191), page(.267, .191), page(0, .191), 0x553886);
    b.loft([page(0, -.169, .006), page(.245, -.169, .006), page(.245, -.169, .033), page(0, -.169, .033)],
      [page(0, .169, .006), page(.245, .169, .006), page(.245, .169, .033), page(0, .169, .033)], PAPER);
    for (let i = 0; i < 5; i++) {
      const y = .107 - i * .052;
      b.rod(page(.033, y, .04), page(i % 2 ? .169 : .212, y, .04), .008, i ? INK : RED, .005, 3);
    }
  }
  b.rod([0, .179, .014], [0, -.201, .014], .016, GOLD);
  b.quad([-.011, -.169, .037], [.019, -.169, .037], [.037, -.274, .044], [.01, -.26, .044], RED);
}

function brush(b: Joinery) {
  b.drum(0, -.23, 0, .019, .52, 0x98563c, .027);
  b.drum(0, .249, 0, .032, .052, GOLD);
  b.drum(0, .301, 0, .035, .085, PAPER, .02);
  b.drum(0, .386, 0, .02, .067, INK, 0);
  gem(b, [0, -.229, 0], .04, .043, [0xc084fc, .75]);
}

function lotus(b: Joinery, x: number, y: number, z: number) {
  for (let i = -2; i <= 2; i++) {
    const a = i * .56;
    const ray = (r: number): Point => [x + Math.sin(a) * r, y + Math.cos(a) * r, z + .007 * i];
    b.rod(ray(0), ray(.092), .009, i % 2 ? JADE : PAPER, .04, 4);
    b.rod(ray(.092), ray(.167), .04, i % 2 ? JADE : PAPER, 0, 4);
  }
  gem(b, [x, y, z + .026], .036, .057, GOLD);
}

function scroll(b: Joinery) {
  b.slab(0, -.247, 0, .418, .494, .017, [PAPER, .25]);
  for (const side of [-1, 1]) {
    const y = side * .258;
    b.rod([-.238, y, 0], [.238, y, 0], .043, 0x17654c, .043, 8);
    for (const x of [-.24, .24]) gem(b, [x, y, 0], .054, .071, GOLD);
    b.rod([.185 * side, -.254, .013], [.185 * side, .254, .013], .009, GOLD, .009, 4);
  }
  for (let i = 0; i < 5; i++) {
    const y = .167 - .06 * i;
    b.rod([-.128, y, .013], [i % 2 ? .064 : .123, y, .013], .009, 0x147b62, .004, 4);
  }
  gem(b, [.096, -.162, .04], .042, .053, RED);
  gem(b, [-.068, -.161, .056], .063, .077, JADE);
}

function lightningMantle(b: Joinery) {
  for (const s of [-1, 1]) {
    const p = (x: number, y: number, z: number): Point => [s * x, y, z];
    for (let i = 0; i < 3; i++) {
      const x = .48 + .053 * i, y = .528 - .055 * i;
      b.loft([p(.18, y, .132), p(.34, y + .062, 0), p(.18, y, -.15)],
        [p(x, y - .053, .135), p(x + .045, y + .015, 0), p(x, y - .053, -.135)],
        i % 2 ? SILVER : 0x243f7d);
    }
    const bolt: Point[] = [p(.155, .516, .17), p(.323, .392, .184), p(.252, .376, .187), p(.463, .247, .166)];
    for (let i = 0; i < bolt.length - 1; i++) b.rod(bolt[i], bolt[i + 1], .027, SILVER, .007, 4);
  }
}

function runicJian(b: Joinery) {
  // A ridged, tapered blade in four facets. Cyan inlays run along the central spine.
  const ring = (y: number, r: number): Point[] =>
    [[-r, y, 0], [0, y, r * .42], [r, y, 0], [0, y, -r * .42]];
  b.loft(ring(.171, .084), ring(1.084, .05), [0x79bbff, .58], false);
  b.loft(ring(1.084, .05), [[0, 1.28, 0]], SILVER, false);
  b.rod([0, .173, .037], [0, 1.087, .021], .019, [0x1345ac, .23], .007, 4);
  for (let i = 0; i < 4; i++) gem(b, [0, .32 + .146 * i, .044 - i * .002], .026, .056, [0x9ffcff, 1.4]);
  b.drum(0, -.218, 0, .031, .401, INK);
  for (const s of [-1, 1]) {
    b.rod([0, .162, 0], [s * .198, .258, 0], .05, GOLD, .008, 4);
    b.rod([0, .15, 0], [s * .128, .105, 0], .034, SILVER, .001, 4);
  }
  gem(b, [0, .177, .045], .059, .085, [0x1595ff, 1.14]);
  gem(b, [0, -.228, 0], .054, .058, GOLD);
  b.rod([0, -.229, 0], [.053, -.41, 0], .012, RED, .041, 6);
}

function flute(b: Joinery) {
  b.drum(0, -.378, 0, .041, .987, 0xe99c41, .048, 9);
  for (const y of [-.382, -.299, .144, .483, .571]) b.drum(0, y, 0, .05, .029, 0x813524);
  for (const y of [-.379, .604]) b.drum(0, y, 0, .054, .028, GOLD);
  for (const y of [-.23, -.154, .214, .29, .366, .434, .53]) {
    b.rod([0, y, .036], [0, y, .047], .018, INK, .018, 7);
  }
  // A knotted red cord and a cast bronze bell.
  b.rod([0, -.298, 0], [-.122, -.483, .035], .011, RED, .012, 4);
  gem(b, [-.124, -.472, .035], .036, .054, JADE);
  b.drum(-.124, -.612, .035, .081, .112, 0xd27821, .031);
  b.drum(-.124, -.631, .035, .088, .031, GOLD);
  gem(b, [-.124, -.646, .035], .026, .04, GOLD);
}

function moonMirror(b: Joinery) {
  const ray = (angle: number, r: number, z: number): Point =>
    [Math.cos(angle) * r, Math.sin(angle) * r, z];
  b.rod([0, 0, -.054], [0, 0, .014], .23, 0x38638b, .24, 24);
  b.rod([0, 0, .013], [0, 0, .027], .231, SILVER, .218, 24);
  b.rod([0, 0, .026], [0, 0, .032], .205, [0x337bb6, .58], .198, 24);
  // The illuminated limb tapers towards both horns; open space frames the star.
  for (let i = 0; i < 18; i++) {
    const a = .24 * Math.PI + i * Math.PI * 1.52 / 18;
    const next = a + Math.PI * 1.52 / 18;
    const inner = (t: number) => .181 - .083 * Math.sin(Math.PI * t / 18);
    b.quad(ray(a, .181, .039), ray(next, .181, .039), ray(next, inner(i + 1), .06), ray(a, inner(i), .06),
      [0xdbfbff, 1.26]);
  }
  for (let i = 0; i < 8; i++) gem(b, ray(TAU * i / 8, .24, .018), .03, .04, GOLD);
  gem(b, [.054, .021, .07], .049, .107, [0x86eeff, 1.55]);
  b.rod([-.032, .022, .071], [.14, .022, .071], .009, SILVER, .012, 4);
  gem(b, [0, -.323, .014], .034, .076, [0x67cbff, 1.19]);
}

const COSTUMES = {
  bang_chu: {
    gender: 'female', hair: 'plain', palette: { robe: '#a61129', inner: '#ffe5ac', accent: '#581429', gold: '#ffcb65' },
  },
  bach_khoa_thu_sinh: {
    gender: 'male', hair: 'cap', palette: { robe: '#493978', inner: '#f9ebd9', accent: '#9968db', gold: '#e3c084' },
  },
  ho_phap_phuong_tu: {
    gender: 'female', hair: 'plain', palette: { robe: '#127962', inner: '#fff8cf', accent: '#9acc73', gold: '#fadc91' },
  },
  ho_phap_dang_tran_ha: {
    gender: 'male', hair: 'topknot', palette: { robe: '#193770', inner: '#f8f4e4', accent: '#447acc', gold: '#c6defb' },
  },
  ho_phap_hoang_van: {
    gender: 'female', hair: 'plain', palette: { robe: '#f29526', inner: '#fff1cb', accent: '#a04420', gold: '#ffcf62', hair: '#522821' },
  },
  ho_phap_nguyet_nguyen: {
    gender: 'female', hair: 'twin', palette: { robe: '#95cced', inner: '#f6faff', accent: '#3685b3', gold: '#e5f7ff' },
  },
} as const;

type TeacherId = keyof typeof COSTUMES;
function isTeacher(id: string): id is TeacherId {
  return Object.prototype.hasOwnProperty.call(COSTUMES, id);
}

// Three rigid batches (head, dress, artifact) for most teachers. Only the
// scholar needs an extra independent draw for his levitating notebook.
function costume(id: TeacherId, rig: CharacterRig3D, tracker: ResourceTracker) {
  const material = lacquer(tracker);
  // RigAnimator3D supplies breathing, planted feet and sleeve sway. Give each
  // pose a different elbow bend *after* that frame's base pose, keeping all
  // held props clear of the wide cuffs without disturbing non-idle clips.
  const present = (side: 'left' | 'right', bend: number, spread: number, pitch: number) => {
    if (rig.animator.state !== 'idle') return;
    const shoulder = side === 'left' ? rig.leftShoulder : rig.rightShoulder;
    const forearm = side === 'left' ? rig.leftForearm : rig.rightForearm;
    shoulder.rotation.z = side === 'left' ? -spread : spread;
    shoulder.rotation.x = -pitch;
    forearm.rotation.x = -bend;
  };
  const glance = (yaw: number, pitch: number, roll = 0) => {
    if (rig.animator.state === 'idle') rig.headGroup.rotation.set(pitch, yaw, roll);
  };
  const attach = (socket: Object3D, label: string, art: (batch: Joinery) => void) => {
    const batch = new Joinery();
    art(batch);
    const part = new Mesh(batch.geometry(), material);
    part.name = label;
    part.receiveShadow = true;
    socket.add(part);
    return part;
  };

  switch (id) {
    case 'bang_chu': {
      attach(rig.headGroup, 'Phượng quan', phoenixCrown);
      rig.sashTail.scale.setScalar(.54); // tuck the sash underneath the long cape
      const cape = attach(rig.torso, 'Áo choàng Hồng Y', imperialCape);
      const paperFan = attach(rig.rightHandSocket, 'Quạt ngọc Tông Chủ', fan);
      return (t: number) => {
        glance(-.104 + .118 * Math.sin(t * .91), -.06 + .047 * Math.sin(t * 1.04));
        present('right', .97, .176, .24 + .077 * Math.sin(t * 1.53));
        present('left', .42, .28, -.065);
        cape.rotation.x = .042 * Math.sin(t * 1.84);
        paperFan.rotation.set(1.43, -.09 + .25 * Math.sin(t * 1.53), -.64 + .144 * Math.sin(t * 2.3));
      };
    }
    case 'bach_khoa_thu_sinh': {
      attach(rig.headGroup, 'Kính thư sinh', b => spectacles(b, GOLD));
      attach(rig.torso, 'Tráp sách', satchel);
      const pen = attach(rig.rightHandSocket, 'Bút lông', brush);
      const book = attach(rig.root, 'Sổ tay Bách Khoa', notebook);
      return (t: number) => {
        const reading = .5 + .5 * Math.sin(t * 1.22);
        glance(-.396 * reading, .243 * reading);
        present('right', .844, .225, .122);
        present('left', 1.02, .43, .106);
        book.position.set(-.686, 1.42 + .077 * Math.sin(t * 2.11), .32);
        book.rotation.set(-.48, .35 + .12 * Math.sin(t * 1.7), .111);
        pen.rotation.set(1.28, .02, -.446 + .182 * Math.sin(t * 3.54));
      };
    }
    case 'ho_phap_phuong_tu': {
      attach(rig.headGroup, 'Trâm ngọc', b => lotus(b, -.196, .105, .127));
      attach(rig.torso, 'Đai sen', b => {
        silkTrain(b, 0x197858, 0x3b9864, GOLD, .186);
        lotus(b, -.146, -.054, .202);
      });
      const roll = attach(rig.root, 'Từ vựng cổ thư', scroll);
      return (t: number) => {
        glance(.122 + .142 * Math.sin(t * 1.23), .065, -.052);
        present('right', .93, .248, .143);
        roll.position.set(.685, 1.476 + .054 * Math.sin(t * 2.49), .381);
        roll.rotation.set(-.33, -.25, -.116 + .097 * Math.sin(t * 1.45));
      };
    }
    case 'ho_phap_dang_tran_ha': {
      attach(rig.headGroup, 'Kính Hộ Pháp', b => spectacles(b, INK));
      attach(rig.torso, 'Giáp sấm', lightningMantle);
      const sword = attach(rig.rightHandSocket, 'Kiếm phù văn', runicJian);
      return (t: number) => {
        glance(-.094 + .099 * Math.sin(t * .87), -.039);
        present('right', .705, .31, .146);
        present('left', .468, .169, -.25);
        sword.rotation.set(.999, .245 * Math.sin(t * 2.47), -.368 + .051 * Math.sin(t * 1.63));
      };
    }
    case 'ho_phap_hoang_van': {
      attach(rig.headGroup, 'Trâm chuông', b => {
        spectacles(b, 0x6a2d17);
        for (const s of [-1, 1]) {
          b.rod([s * .201, .193, .015], [s * .265, -.025, .022], .009, GOLD, .007, 4);
          b.drum(s * .265, -.124, .022, .048, .098, GOLD, .012);
          gem(b, [s * .265, -.13, .022], .023, .041, RED);
        }
      });
      attach(rig.torso, 'Dải lụa đồng', b => silkTrain(b, 0xf18822, 0xd35914, GOLD, .252));
      const pipe = attach(rig.rightHandSocket, 'Tiêu trúc', flute);
      return (t: number) => {
        glance(-.084, .046 * Math.cos(t * 3.05), .085 * Math.sin(t * 3.05));
        present('right', 1.05, .156, .214 + .097 * Math.sin(t * 2.20));
        present('left', .62, .341, .188);
        pipe.rotation.set(1.496, .094, -.55 + .184 * Math.sin(t * 3.05));
      };
    }
    case 'ho_phap_nguyet_nguyen': {
      attach(rig.headGroup, 'Nguyệt châu', b => {
        for (let i = -3; i <= 3; i++) {
          const a = i * .35;
          gem(b, [.231 * Math.sin(a), .128 + .047 * Math.abs(i), .209 * Math.cos(a)], .036, i ? .044 : .085, SILVER);
        }
      });
      attach(rig.torso, 'Áo ánh trăng', b => silkTrain(b, 0xc9ebff, 0x8abfe5, SILVER, .216));
      const moon = attach(rig.root, 'Gương Minh Triết', moonMirror);
      return (t: number) => {
        glance(-.174 + .164 * Math.cos(t * 1.32), .048, .061);
        present('left', .885, .36, .207);
        present('right', .395, .26, -.159);
        moon.position.set(-.721 + .046 * Math.cos(t * 1.73), 1.558 + .09 * Math.sin(t * 1.73), .359);
        moon.rotation.set(-.33, .15 + .415 * Math.sin(t * 1.25), -.235 + .084 * Math.cos(t * 2));
      };
    }
  }
}

/**
 * Level scoped: track the returned handle, add its root at the scene origin.
 * InteractionSystem3D owns dialogue and WorldLabels3D owns hover portraits.
 * No duplicate DOM labels, texture loading or EventBus listeners here.
 */
export function createNpc3D(config: LevelNpcConfig, quality: Quality = 'medium'): Npc3D {
  const id = config.id;
  if (!isTeacher(id)) throw new Error('Unknown NPC: ' + id);
  const tracker = new ResourceTracker();
  const rig = new CharacterRig3D({ ...COSTUMES[id], quality });
  const root = rig.root;
  const { x, z } = logicalToWorldXZ(config.x, config.y);
  root.position.set(x, getWalkHeight(x, z), z);
  root.name = config.name;
  root.userData.interactiveZoneId = id;
  root.userData.portraitPath = config.portraitPath;
  root.userData.spriteKey = config.spriteKey;

  const animate = costume(id, rig, tracker);
  const time = createVfxClock();
  time.value = ((config.x * 7 + config.y * 13) % 119) * .047;
  const seal = new Mesh(new PlaneGeometry(2.05, 2.05), createGroundAuraMaterial(config.elementColor, time));
  seal.name = 'Ấn hộ pháp: ' + id;
  seal.rotation.x = -Math.PI / 2;
  seal.position.y = .037; // Above paving and contact shadow, below the selection reticle.
  seal.renderOrder = 1;
  root.add(seal);
  animate(time.value);
  tracker.track(root);

  let disposed = false;
  return {
    root, rig, config,
    update(dt) {
      if (disposed || !Number.isFinite(dt) || dt <= 0) return;
      const delta = Math.min(dt, .05);
      rig.update(delta);
      time.value += delta;
      animate(time.value);
    },
    setQuality(next) {
      if (!disposed) rig.setQuality(next);
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      tracker.disposeAll();
    },
  };
}
