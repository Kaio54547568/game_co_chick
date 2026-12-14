import {
  Bone, BufferGeometry, CircleGeometry, Color, CylinderGeometry, Float32BufferAttribute, Group,
  IcosahedronGeometry, Mesh, MeshBasicMaterial, MeshStandardMaterial, OctahedronGeometry,
  Quaternion, Skeleton, SkinnedMesh, Sphere, SphereGeometry, TorusGeometry, Uint16BufferAttribute,
  Vector3, type ColorRepresentation, type Object3D,
} from 'three';
import type { LevelEnemyConfig } from '../../game/levels/levelConfig';
import { logicalToWorldXZ } from '../core/CoordinateMapper';
import { ResourceTracker } from '../core/ResourceTracker';
import { getWalkHeight } from '../physics/TerrainHeight';
import type { Disposable, EnemyArchetype, QualityLevel, QualityPresetConfig, RigAnimationState } from '../types';
import { CharacterRig3D } from './CharacterRig3D';
import { classifyEnemy, enemyUnitId, MODE_LIGHTS } from './EnemyArchetypeMap';

type Point = [number, number, number];
type Pigment = ColorRepresentation;
type Quality = QualityLevel | QualityPresetConfig;
export interface Enemy3DOptions {
  unitId?: string;
  quality?: Quality;
  combat?: boolean;
  defeated?: boolean;
}

const INK = '#171629', BLACK = '#0d0d1e', BRASS = '#dfaa51', BONE = '#fff2ce';
const SILVER = '#b4ccdc', SCARLET = '#c63238', CLAY = '#bb593a', BRONZE = '#96603d';
const ICE = new Color('#65fcff'), JADE = '#226361', SLATE = new Color('#9cb1ca');
const HALF_PI = Math.PI / 2, TAU = Math.PI * 2;
const SIDES = [-1, 1];
const UP = new Vector3(0, 1, 0);

function signature(key: string): number {
  let hash = 2166136261;
  for (let i = 0; i < key.length; i++) hash = Math.imul(hash ^ key.charCodeAt(i), 16777619);
  return (hash >>> 0) / 4294967296;
}

/**
 * Rigid per-joint batches: every rivet, crest, facial detail and moving shard
 * in the same model goes into ONE indexed, vertex-coloured skinned draw.
 * Only the final geometry goes to the GPU, never the construction primitives.
 */
class Forge {
  private readonly joints: Bone[] = [];
  private readonly pieces: { geometry: BufferGeometry; pigment: Pigment; joint: number }[] = [];
  readonly motions: ((time: number, stride: number, strike: number) => void)[] = [];

  constructor(readonly glow: Color, readonly lacquer: Color) {}

  joint(parent: Object3D, name: string, x = 0, y = 0, z = 0): Bone {
    const joint = new Bone();
    joint.name = name;
    joint.position.set(x, y, z);
    parent.add(joint);
    this.joints.push(joint);
    return joint;
  }

  private add(joint: Bone, paint: Pigment, geometry: BufferGeometry, [x, y, z]: Point): void {
    this.pieces.push({ joint: this.joints.indexOf(joint), pigment: paint, geometry: geometry.translate(x, y, z) });
  }

  orb(joint: Bone, paint: Pigment, at: Point, radii: Point, facet = false): void {
    const g = facet ? new IcosahedronGeometry(1, 0) : new SphereGeometry(1, 9, 6);
    this.add(joint, paint, g.scale(...radii), at);
  }

  gem(joint: Bone, paint: Pigment, at: Point, size: Point, roll = 0, pitch = 0): void {
    this.add(joint, paint, new OctahedronGeometry().scale(...size).rotateX(pitch).rotateZ(roll), at);
  }

  band(joint: Bone, paint: Pigment, at: Point, top: number, bottom: number, height: number, sides = 9): void {
    this.add(joint, paint, new CylinderGeometry(top, bottom, height, sides), at);
  }

  wire(joint: Bone, paint: Pigment, from: Point, to: Point, radius: number, end = radius): void {
    const start = new Vector3(...from), delta = new Vector3(...to).sub(start);
    const mid = start.addScaledVector(delta, .5);
    const section = new CylinderGeometry(end, radius, delta.length(), 6);
    section.applyQuaternion(new Quaternion().setFromUnitVectors(UP, delta.normalize()));
    this.add(joint, paint, section, [mid.x, mid.y, mid.z]);
  }

  hoop(joint: Bone, paint: Pigment, at: Point, radius: number, width: number, pitch = 0, roll = 0): void {
    this.add(joint, paint,
      new TorusGeometry(radius, width, 4, 18).rotateX(pitch).rotateZ(roll), at);
  }

  bind(root: Group): SkinnedMesh<BufferGeometry, MeshStandardMaterial> {
    root.updateMatrixWorld(true);
    const pos: number[] = [], normals: number[] = [], colors: number[] = [], indices: number[] = [];
    const bones: number[] = [], weights: number[] = [], intensity: number[] = [];
    const tint = new Color();
    for (const { geometry: g, pigment, joint } of this.pieces) {
      const offset = pos.length / 3;
      g.applyMatrix4(this.joints[joint].matrixWorld);
      const { position, normal } = g.attributes;
      tint.set(pigment);
      const glow = pigment === this.glow || pigment === ICE;
      for (let i = 0; i < position.count; i++) {
        pos.push(position.getX(i), position.getY(i), position.getZ(i));
        normals.push(normal.getX(i), normal.getY(i), normal.getZ(i));
        colors.push(tint.r, tint.g, tint.b);
        bones.push(joint, 0, 0, 0);
        weights.push(1, 0, 0, 0);
        intensity.push(glow ? 1 : 0);
      }
      if (g.index) {
        for (let i = 0; i < g.index.count; i++) indices.push(offset + g.index.getX(i));
      } else {
        for (let i = 0; i < position.count; i++) indices.push(offset + i);
      }
      g.dispose();
    }
    this.pieces.length = 0;
    const geometry = new BufferGeometry();
    geometry.setIndex(indices);
    geometry.setAttribute('position', new Float32BufferAttribute(pos, 3));
    geometry.setAttribute('normal', new Float32BufferAttribute(normals, 3));
    geometry.setAttribute('color', new Float32BufferAttribute(colors, 3));
    geometry.setAttribute('skinIndex', new Uint16BufferAttribute(bones, 4));
    geometry.setAttribute('skinWeight', new Float32BufferAttribute(weights, 4));
    geometry.setAttribute('qi', new Float32BufferAttribute(intensity, 1));
    const material = new MeshStandardMaterial({
      vertexColors: true, roughness: .58, metalness: .28, emissive: 0xffffff, emissiveIntensity: 1.45,
    });
    // The qi channel acts like a scalar emissive map without one texture
    // per encounter. Keep Three's physical lighting, fog and skinning intact.
    material.onBeforeCompile = shader => {
      shader.vertexShader = 'attribute float qi; varying float vQi;\n' + shader.vertexShader
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvQi = qi;');
      shader.fragmentShader = 'varying float vQi;\n' + shader.fragmentShader
        .replace('#include <emissivemap_fragment>',
          '#include <emissivemap_fragment>\ntotalEmissiveRadiance *= vQi * diffuseColor.rgb;');
    };
    material.customProgramCacheKey = () => 'wulin-qi-inlay';
    const mesh = new SkinnedMesh(geometry, material);
    mesh.name = 'Trận văn · articulated inlay';
    root.add(mesh);
    mesh.bind(new Skeleton(this.joints));
    // Conservative local bounds include all moving equipment and a leap.
    mesh.boundingSphere = new Sphere(new Vector3(0, 1.4, 0), 2.6);
    mesh.receiveShadow = true;
    return mesh;
  }
}

function martial(f: Forge, rig: CharacterRig3D, kind: EnemyArchetype, id: string): void {
  const helm = f.joint(rig.headGroup, 'Mặt nạ');
  const chest = f.joint(rig.torso, 'Hộ tâm');
  const hand = f.joint(rig.rightHandSocket, 'Pháp khí');
  const elite = kind === 'elite_guardian', archer = kind === 'ranged';
  const trim = elite ? BRASS : f.lacquer;
  hand.rotation.set(archer ? .246 : .352, archer ? -.711 : 0, archer ? -.42 : -.548);
  f.orb(helm, INK, [0, -.05, .154], [.218, .135, .127]);
  for (const s of SIDES) {
    f.gem(helm, f.glow, [s * .091, .018, .267], [.064, .021, .021], s * .23);
    f.wire(helm, trim, [s * .16, -.065, .22], [s * .052, -.127, .243], .014);
  }
  f.band(chest, elite ? SCARLET : f.lacquer, [0, .483, 0], .25, .31, .113, 12);
  f.gem(chest, BRASS, [0, .383, .217], [.113, .149, .046]);
  f.gem(chest, f.glow, [0, .383, .253], [.067, .092, .027]);
  if (archer) {
    f.orb(helm, f.lacquer, [0, .039, -.062], [.305, .321, .297]);
    f.orb(helm, INK, [0, .038, .13], [.228, .206, .099]);
    f.hoop(helm, BRASS, [0, .022, .142], .229, .016);
    f.gem(helm, f.glow, [0, .22, .19], [.044, .064, .044]);
    // Recurved bamboo bow, pulled string and two singing motes.
    for (const s of SIDES) {
      const tip: Point = [.085, .805 * s, -.135];
      f.wire(hand, BRASS, [0, 0, 0], [.09, .32 * s, .13], .038, .052);
      f.wire(hand, f.lacquer, [.09, .32 * s, .13], [.115, .667 * s, -.14], .054, .032);
      f.wire(hand, BRASS, [.115, .667 * s, -.14], tip, .032, .013);
      f.wire(hand, f.glow, tip, [.035, 0, -.28], .007);
      f.gem(hand, f.glow, [.112, .46 * s, .076], [.045, .084, .05], 0, -.54 * s);
    }
    const lantern = f.joint(rig.leftHandSocket, 'Đăng lung', 0, -.254);
    f.wire(lantern, BRASS, [0, .07, 0], [0, .254, 0], .013);
    f.orb(lantern, id === 'lantern_archer' ? SCARLET : f.lacquer, [0, 0, 0], [.127, .169, .127]);
    f.hoop(lantern, f.glow, [0, 0, 0], .128, .021, HALF_PI);
    f.band(lantern, BRASS, [0, -.138, 0], .087, .07, .056);
    f.motions.push(t => { lantern.rotation.z = .16 * Math.sin(t * 3); });
    return;
  }
  if (elite) {
    f.orb(helm, INK, [0, .105, -.045], [.285, .22, .27]);
    f.band(helm, BRASS, [0, .112, 0], .301, .307, .046);
    f.gem(helm, SCARLET, [0, .203, .254], [.072, .15, .055]);
    for (const s of SIDES) {
      f.wire(helm, BRASS, [s * .21, .105, .052], [s * .385, .23, .05], .091, .057);
      f.wire(helm, BRASS, [s * .385, .23, .05], [s * .389, .456, -.04], .057, 0);
      for (let i = 0; i < 3; i++) {
        f.gem(chest, i === 1 ? BRASS : SCARLET, [s * (.329 + .034 * i), .54 - .069 * i, 0],
          [.265, .114, .256], s * .36);
      }
      f.gem(chest, f.glow, [s * .41, .531, .195], [.052, .093, .052], s * .31);
      f.gem(hand, SILVER, [.018, 1.05, .139 * s], [.057, .254, .097], 0, s * .38);
    }
  } else {
    // Woven conical nón; split pennants trail the stride rather than the camera.
    f.band(helm, id === 'broom_raider' ? '#bd8747' : INK, [0, .246, 0], .059, .492, .238, 16);
    f.band(helm, BRASS, [0, .12, 0], .493, .511, .024, 16);
    for (let i = 0; i < 10; i++) {
      const a = i * TAU / 10;
      f.wire(helm, BRONZE, [.05 * Math.cos(a), .367, .05 * Math.sin(a)],
        [.492 * Math.cos(a), .13, .492 * Math.sin(a)], .009);
    }
    const tails = f.joint(chest, 'Khăn lụa', 0, .46, -.205);
    for (const s of SIDES)
      f.gem(tails, s > 0 ? SCARLET : f.lacquer, [.132 * s, -.19, -.295], [.081, .438, .026], s * .39, .936);
    f.motions.push(t => { tails.rotation.y = .23 * Math.sin(5 * t); });
  }
  f.wire(hand, INK, [0, -.855, 0], [0, .997, 0], .032);
  f.band(hand, BRASS, [0, .868, 0], .082, .043, .128);
  if (id === 'broom_raider') {
    for (let i = -3; i <= 3; i++)
      f.wire(hand, i % 2 ? BRASS : BONE, [0, .91, .011 * i], [.016 * i, 1.33, .055 * i], .018, .04);
    f.band(hand, SCARLET, [0, 1.017, 0], .103, .092, .08);
  } else {
    f.gem(hand, SILVER, [0, 1.108, 0], [.046, .316, .096]);
    f.gem(hand, f.glow, [.044, 1.095, 0], [.024, .205, .042]);
  }
}

function colossus(f: Forge, body: Bone, id: string): void {
  const urn = /water_jar|heirloom/.test(id), drum = id === 'bronze_drum_guardian';
  const plate = id === 'heirloom_mimic' ? BONE : urn ? CLAY : (drum || id === 'construct') ? BRONZE : '#414158';
  const edge = urn ? JADE : BRASS;
  const mechanical = id === 'construct' || id === 'compass_golem' || drum;
  if (urn) {
    f.orb(body, plate, [0, 0, 0], [.66, .716, .575]);
    f.band(body, plate, [0, .579, 0], .388, .314, .17);
    f.band(body, edge, [0, .681, 0], .427, .427, .08);
    f.band(body, BLACK, [0, .729, 0], .369, .378, .023);
    for (const y of [-.34, -.29, .275]) f.hoop(body, edge, [0, y, 0], .565, .028, HALF_PI);
  } else {
    f.band(body, plate, [0, 0, 0], .607, .392, 1, 8);
    f.band(body, f.lacquer, [0, -.33, 0], .508, .46, .164);
    f.band(body, edge, [0, .451, 0], .622, .61, .079);
    f.orb(body, INK, [0, .654, .093], [.352, .352, .33], true);
    if (mechanical) {
      // Stacked bronze roof-tiles distinguish a ritual construct from
      // the bruiser that patrols the neighbouring lane in every unit.
      f.band(body, BRONZE, [0, .806, .07], .345, .486, .118, 8);
      f.band(body, JADE, [0, .924, .07], .176, .369, .153, 8);
      f.gem(body, f.glow, [0, 1.061, .07], [.106, .201, .106]);
      for (const s of SIDES) {
        f.wire(body, JADE, [s * .368, .396, .108], [s * .774, .709, .068], .128, .081);
        f.wire(body, BRASS, [s * .774, .709, .068], [s * .909, .968, .061], .083, 0);
        for (let i = 0; i < 3; i++)
          f.gem(body, i % 2 ? BRONZE : JADE, [.513 * s, .29 - .148 * i, .335], [.257, .173, .071], .29 * s);
      }
    } else f.band(body, plate, [0, .837, .07], .221, .4, .192, 8);
  }
  const maskY = urn ? .315 : .64;
  for (const s of SIDES) {
    f.gem(body, f.glow, [s * .136, maskY, urn ? .513 : .391], [.104, .043, .056], s * .24);
    const leg = f.joint(body, 'Trụ đá', .256 * s, -.398);
    f.band(leg, INK, [0, -.308, 0], .206, .151, .68);
    f.band(leg, plate, [0, -.797, 0], .209, .241, .42, 7);
    f.band(leg, edge, [0, -.642, 0], .218, .223, .069);
    f.orb(leg, plate, [0, -1.02, .072], [.274, .18, .329], true);
    const arm = f.joint(body, 'Giáp thạch', .648 * s, .323);
    f.orb(arm, plate, [0, 0, 0], [.377, .372, .43], true);
    f.gem(arm, edge, [.058 * s, .16, .239], [.257, .24, .143], -.48 * s);
    f.wire(arm, INK, [0, -.017, 0], [.16 * s, -.685, .115], .142);
    f.band(arm, plate, [.168 * s, -.65, .136], .249, .32, .485, 7);
    f.band(arm, edge, [.168 * s, -.792, .136], .298, .33, .092, 7);
    f.orb(arm, f.lacquer, [.168 * s, -.971, .136], [.296, .247, .269], true);
    f.gem(arm, f.glow, [.168 * s, -.62, .405], [.092, .172, .046]);
    f.motions.push((t, stride, strike) => {
      leg.rotation.x = s * stride * .365;
      const lift = Math.max(0, s * Math.sin(2 * t * 8.5)) * .062;
      leg.scale.y = (1 + Math.abs(stride) * (.046 - lift)) / Math.cos(leg.rotation.x);
      arm.rotation.x = -s * stride * .294 - strike * 1.43;
    });
  }
  // Raised Đông Sơn sun motif and illuminated heart.
  const front = urn ? .579 : .526;
  f.hoop(body, edge, [0, -.014, front], .253, .034);
  for (let i = 0; i < 8; i++) {
    const a = i * Math.PI / 4;
    f.gem(body, i % 2 ? edge : f.glow, [.151 * Math.sin(a), .151 * Math.cos(a) - .014, front],
      [.04, .101, .031], -a);
  }
  f.orb(body, f.glow, [0, -.014, front], [.104, .104, .104], true);
}

function beast(f: Forge, body: Bone, id: string): void {
  const phoenix = id === 'ink_phoenix';
  const winged = phoenix || id === 'memory_chimera', crab = /crab|heat_tide/.test(id);
  const wicker = id === 'basket_mimic', hide = wicker ? '#bc7035' : crab ? '#9d3131' : INK;
  f.orb(body, hide, [0, 0, 0], [.528, .498, .783]);
  if (wicker) {
    f.band(body, hide, [0, -.054, -.066], .626, .45, .755, 12);
    for (let i = 0; i < 5; i++)
      f.hoop(body, i % 2 ? BRASS : BRONZE, [0, -.315 + i * .153, -.066], .484 + i * .035, .034, HALF_PI);
  }
  const head = f.joint(body, 'Lân', 0, .095, .558);
  f.orb(head, hide, [0, 0, .14], [.465, .445, .42], true);
  if (phoenix) {
    f.wire(head, BRASS, [0, -.045, .427], [0, -.212, .976], .189, 0);
    for (let i = -1; i <= 1; i++)
      f.gem(head, i ? f.glow : BRASS, [i * .133, .483, -.107], [.089, .456, .104], -.321 * i, -.597);
  } else {
    f.orb(head, f.lacquer, [0, -.108, .512], [.302, .172, .246], true);
    f.gem(head, BLACK, [0, -.061, .696], [.172, .097, .105]);
  }
  f.gem(head, BRASS, [0, .253, .426], [.093, .182, .05]);
  f.motions.push((t, _stride, strike) => { head.rotation.x = .062 * Math.sin(t * 2) - strike * .374; });
  for (const s of SIDES) {
    f.gem(head, INK, [.17 * s, .128, .454], [.153, .086, .076], s * .311);
    f.gem(head, f.glow, [.174 * s, .136, .511], [.117, .048, .046], s * .311);
    if (!phoenix) {
      f.gem(head, BONE, [.225 * s, -.208, .565], [.051, .166, .049], -.254 * s);
      f.wire(head, BRASS, [.248 * s, .215, .113], [.423 * s, .511, .028], .137, .081);
      f.wire(head, f.glow, [.423 * s, .511, .028], [.49 * s, .692, -.262], .083, 0);
    }
    for (const end of phoenix ? [0] : SIDES) {
      const leg = f.joint(body, 'Móng vuốt', s * .32, -.065, .434 * end);
      f.orb(leg, f.lacquer, [s * .084, -.21, 0], [.189, .314, .22], true);
      f.wire(leg, hide, [.095 * s, -.369, 0], [.123 * s, -.688, .058], .096, .158);
      f.orb(leg, INK, [.123 * s, -.728, .07], [.195, .12, .202], true);
      for (const toe of SIDES)
        f.wire(leg, BRASS, [.124 * s + .066 * toe, -.743, .191], [.124 * s + .069 * toe, -.794, .318], .051, 0);
      f.motions.push((_t, stride) => { leg.rotation.x = stride * s * (end || 1) * .455; });
    }
    if (winged) {
      const wing = f.joint(body, 'Dực', s * .323, .231, -.105);
      for (let i = 0; i < 5; i++) {
        f.gem(wing, i % 2 ? f.lacquer : BONE, [.46 * s, .39 - i * .097, -.166 * i],
          [.176, .871 - i * .041, .079], -s * (.716 + i * .152), -.106 * i);
      }
      f.motions.push(t => { wing.rotation.z = .218 * s * Math.sin(t * 4.2); });
    } else if (crab) {
      const claw = f.joint(body, 'Giáp càng', s * .506, 0, .175);
      f.wire(claw, BRONZE, [0, 0, 0], [.427 * s, .153, .266], .096, .112);
      f.orb(claw, hide, [.474 * s, .185, .407], [.268, .23, .25], true);
      for (const pin of SIDES)
        f.wire(claw, BRASS, [.47 * s, .165 + .127 * pin, .531], [.41 * s, .222 + .12 * pin, .952], .102, 0);
      f.motions.push((t, _, attack) => { claw.rotation.x = .138 * Math.cos(t * 3.6) - attack; });
    } else {
      for (let i = 0; i < 4; i++)
        f.gem(body, i % 2 ? BRASS : f.lacquer, [.212 * s, .395 - .041 * i, .319 - i * .257],
          [.11, .376, .102], -.43 * s, -.767);
    }
  }
  const tail = f.joint(body, 'Đuôi', 0, 0, -.58);
  if (phoenix) {
    for (let i = -2; i <= 2; i++)
      f.gem(tail, i % 2 ? BRASS : f.lacquer, [i * .165, .314 + .083 * Math.abs(i), -.443], [.127, .888, .124], -.27 * i, -.781);
  }
  f.wire(tail, hide, [0, 0, 0], [0, .433, -.597], .117, .047);
  f.gem(tail, f.glow, [0, .528, -.651], [.084, .268, .112], 0, -.315);
  f.motions.push(t => { tail.rotation.y = .554 * Math.sin(t * 3.53); });
}

function wraith(f: Forge, body: Bone, id: string): void {
  const shroud = id === 'false_certificate_wraith' ? '#dacbb4' : '#343054';
  f.orb(body, shroud, [0, .321, -.075], [.393, .506, .392]);
  f.orb(body, BLACK, [0, .255, .167], [.298, .34, .194]);
  f.band(body, f.lacquer, [0, -.092, 0], .331, .496, .255, 8);
  f.gem(body, BRASS, [0, -.173, .444], [.091, .154, .066]);
  for (const s of SIDES) {
    f.gem(body, f.glow, [.116 * s, .317, .355], [.079, .033, .027], s * .278);
    const sleeve = f.joint(body, 'Lụa khói', s * .351, -.135);
    f.gem(sleeve, shroud, [.156 * s, -.255, 0], [.225, .626, .255], s * .401, .22);
    f.wire(sleeve, f.lacquer, [0, 0, 0], [.235 * s, -.306, .289], .127, .183);
    for (let i = -1; i <= 1; i++) {
      const x = s * .231 + i * .062;
      f.wire(sleeve, f.glow, [x, -.314, .29], [x, -.441, .529], .042, 0);
    }
    f.motions.push((t, _, strike) => { sleeve.rotation.x = .138 * Math.sin(t * 3) - strike * .879; });
  }
  const swirl = f.joint(body, 'Xoáy âm', 0, -.18);
  for (let i = 0; i < 5; i++) {
    const a = TAU * i / 5;
    f.wire(swirl, i % 2 ? f.lacquer : INK, [.204 * Math.sin(a), 0, .204 * Math.cos(a)],
      [.21 * Math.cos(a), -.946 + .037 * i, -.21 * Math.sin(a)], .229, .009);
    f.gem(swirl, i % 2 ? f.glow : shroud, [.768 * Math.sin(a), -.301 + .178 * i, .768 * Math.cos(a)],
      [.055, .132, .064], .334);
  }
  f.motions.push(t => { swirl.rotation.y = t * 1.58; });
}

function elemental(f: Forge, body: Bone, cyber: boolean): void {
  f.orb(body, INK, [0, 0, 0], [.493, .535, .464], true);
  f.hoop(body, BRASS, [0, 0, .387], .253, .05);
  f.orb(body, cyber ? ICE : f.glow, [0, 0, .401], [.194, .225, .169], true);
  f.gem(body, BONE, [0, 0, .579], [.044, .13, .027]);
  const wheel = f.joint(body, 'Tinh luân');
  f.hoop(wheel, f.glow, [0, 0, 0], .905, .019, HALF_PI, cyber ? .227 : .684);
  f.hoop(wheel, cyber ? ICE : BRASS, [0, 0, 0], .725, .022, HALF_PI, -.632);
  const n = cyber ? 6 : 8;
  for (let i = 0; i < n; i++) {
    const a = TAU * i / n;
    const vane = f.joint(wheel, 'Lá bùa');
    vane.rotation.y = a;
    if (cyber) {
      f.wire(vane, JADE, [0, 0, .338], [0, .198, .61], .064, .04);
      f.wire(vane, BRONZE, [0, .198, .61], [0, -.109, .831], .039, .098);
      f.orb(vane, INK, [0, -.109, .831], [.113, .141, .112], true);
      f.gem(vane, ICE, [0, -.128, .923], [.066, .112, .044]);
      f.wire(vane, BRASS, [0, -.109, .846], [0, -.55, .748], .08, 0);
    } else {
      const y = i % 2 ? .311 : -.267;
      f.gem(vane, i % 2 ? f.lacquer : JADE, [0, y, .788], [.164, .358, .103], .424, .322);
      f.gem(vane, f.glow, [.031, y, .878], [.047, .233, .02], .424, .322);
    }
  }
  for (const s of SIDES) {
    f.band(body, cyber ? BRONZE : f.lacquer, [0, .466 * s, 0], .251, .291, .148);
    f.gem(body, f.glow, [0, .698 * s, 0], [.096, .239, .096]);
  }
  f.motions.push(t => { wheel.rotation.y = t * (cyber ? 1.424 : -.926); });
}

function contactShadow(): Mesh<CircleGeometry, MeshBasicMaterial> {
  const circle = new CircleGeometry(.88, 18).rotateX(-HALF_PI);
  const colors: number[] = [];
  for (let i = 0; i < circle.attributes.position.count; i++) colors.push(.02, .009, .038, i ? 0 : 1);
  circle.setAttribute('color', new Float32BufferAttribute(colors, 4));
  const disk = new Mesh(circle, new MeshBasicMaterial({
    vertexColors: true, depthWrite: false, transparent: true, opacity: .57,
  }));
  disk.name = 'blobShadow';
  disk.position.y = .018;
  return disk;
}

function inscribe(f: Forge, parent: Object3D, y: number, z: number): void {
  const coin = f.joint(parent, 'Ấn phù', 0, y, z);
  f.hoop(coin, BRASS, [0, 0, 0], .379, .022);
  f.hoop(coin, f.glow, [0, 0, 0], .326, .012);
  for (let i = 0; i < 4; i++) {
    const a = i * HALF_PI;
    f.gem(coin, f.glow, [.38 * Math.sin(a), .38 * Math.cos(a), 0], [.042, .099, .024], -a);
  }
  f.motions.push(t => {
    coin.rotation.z = .31 * t;
    coin.position.y = y + .047 * Math.sin(2 * t);
  });
}

/** A standalone world or duel fighter. Track the enemy OR its assembled
 * root in a level tracker; do not tear down both independently. */
export class Enemy3D implements Disposable {
  readonly root = new Group();
  readonly archetype: EnemyArchetype;
  readonly rig?: CharacterRig3D;
  private readonly scope = new ResourceTracker();
  private readonly forge: Forge;
  private readonly surface: SkinnedMesh<BufferGeometry, MeshStandardMaterial>;
  private readonly shadow: Mesh<CircleGeometry, MeshBasicMaterial>;
  private readonly body?: Bone;
  private readonly elevation: number;
  private dead = false;
  private disposed = false;
  private fade = 0;
  private shadows = false;
  private time: number;
  private state: RigAnimationState = 'idle';
  private elapsed = 0;

  constructor(readonly config: LevelEnemyConfig, options: Enemy3DOptions = {}) {
    const unit = options.unitId ?? enemyUnitId(config);
    const kind = this.archetype = classifyEnemy(config, unit);
    const mode = config.combatMode ?? 'standard';
    const hash = signature(unit + ':' + mode);
    const glow = new Color(MODE_LIGHTS[mode]).offsetHSL((hash - .5) * .044, 0, 0);
    const lacquer = new Color().setHSL(hash, .58, .29).lerp(glow, .16);
    const f = this.forge = new Forge(glow, lacquer);
    this.time = TAU * signature(config.encounterId);
    this.root.name = 'Enemy3D:' + config.encounterId;
    Object.assign(this.root.userData, {
      archetype: kind, spritePath: config.spritePath, combatMode: mode, unitId: unit,
      interactiveZoneId: config.encounterId, encounterId: config.encounterId,
    });
    this.elevation = kind === 'beast' ? .92 : kind === 'golem' ? 1.61 : 1.327;
    if (kind === 'raider' || kind === 'ranged' || kind === 'elite_guardian') {
      const elite = kind === 'elite_guardian';
      const rig = this.rig = new CharacterRig3D({
        hair: 'plain', quality: options.quality, combat: options.combat,
        palette: {
          robe: elite ? '#61172e' : INK, inner: BLACK, gold: elite ? BRASS : BRONZE,
          accent: '#' + lacquer.getHexString(), skin: '#494052', hair: BLACK,
        },
      });
      this.root.add(rig.root);
      rig.root.scale.setScalar(elite ? 1.102 : .99);
      martial(f, rig, kind, config.enemyId);
      inscribe(f, rig.torso, .66, -.295);
      this.shadow = rig.blobShadow;
    } else {
      const body = this.body = f.joint(this.root, 'Linh phách', 0, this.elevation);
      switch (kind) {
        case 'golem': colossus(f, body, config.enemyId); break;
        case 'beast': beast(f, body, config.enemyId); break;
        case 'wraith': wraith(f, body, config.enemyId); break;
        case 'spirit': case 'cyber_construct': elemental(f, body, kind === 'cyber_construct'); break;
      }
      inscribe(f, body, kind === 'beast' ? .688 : .426, kind === 'beast' ? -.037 : -.413);
      this.shadow = contactShadow();
      this.root.add(this.shadow);
    }
    this.surface = f.bind(this.root);
    if (!options.combat) {
      const { x, z } = logicalToWorldXZ(config.x, config.y);
      this.root.position.set(x, getWalkHeight(x, z), z);
    }
    this.scope.track(this.root);
    this.setQuality(options.quality ?? 'medium');
    this.setDefeated(options.defeated ?? false, true);
  }

  get defeated(): boolean { return this.dead; }

  setQuality(quality: Quality): void {
    this.shadows = typeof quality === 'string' ? quality !== 'low' : quality.shadowsEnabled;
    this.rig?.setQuality(quality);
    this.surface.receiveShadow = this.shadows;
    this.surface.castShadow = this.shadows && !this.dead;
    if (this.rig) this.rig.body.castShadow = this.surface.castShadow;
  }

  setAnimation(state: RigAnimationState, restart = false): void {
    if (this.dead || this.disposed || (this.state === state && !restart)) return;
    this.state = state;
    this.elapsed = 0;
    this.rig?.setAnimation(state, restart);
  }

  /** World defeat freezes motion and desaturates over 380 ms. For loaded
   * saves use immediate=true; the arena's kneeling 'defeat' is independent. */
  setDefeated(defeated: boolean, immediate = false): void {
    if (this.disposed || (this.dead === defeated && !immediate)) return;
    this.dead = defeated;
    this.root.userData.defeated = defeated;
    this.surface.castShadow = this.shadows && !defeated;
    if (this.rig) this.rig.body.castShadow = this.surface.castShadow;
    if (immediate || !defeated) this.fade = defeated ? 1 : 0;
    this.applyFade();
  }

  private applyFade(): void {
    const f = this.fade;
    this.shadow.material.opacity = .56 * (1 - f * .85);
    const shade = (m: MeshStandardMaterial) => {
      m.transparent = this.dead;
      m.depthWrite = !this.dead;
      m.opacity = f >= 1 ? .32 : 1 - .68 * f;
      m.color.set(0xffffff).lerp(SLATE, f);
      m.emissiveIntensity = 0;
      if (f === 0 || f === 1) {
        // Replace the painted surface with a neutral slate silhouette.
        m.vertexColors = f === 0;
        m.needsUpdate = true;
      }
    };
    shade(this.surface.material);
    this.surface.material.emissiveIntensity = this.dead ? 0 : 1.45;
    if (this.rig) shade(this.rig.body.material);
  }

  update(delta: number): void {
    if (this.disposed || !Number.isFinite(delta) || delta <= 0) return;
    const dt = Math.min(.05, delta);
    if (this.dead) {
      if (this.fade < 1) {
        this.fade = Math.min(1, this.fade + dt / .38);
        this.applyFade();
      }
      return;
    }
    this.rig?.update(dt);
    this.time += dt;
    this.elapsed += dt;
    const t = this.time, state = this.state;
    const walk = state === 'walk' || state === 'sprint';
    const stride = walk ? Math.sin(t * (state === 'sprint' ? 12.5 : 8.5)) : 0;
    const crit = state === 'attack_crit';
    const attack = state === 'attack_slash' || crit;
    if ((attack && this.elapsed >= (crit ? .65 : .45)) || (state === 'hit_react' && this.elapsed >= .35)) {
      this.state = 'idle';
    }
    const strike = attack ? Math.sin(Math.PI * Math.min(1, this.elapsed / (crit ? .65 : .45))) : 0;
    const recoil = state === 'hit_react' ? Math.sin(Math.PI * Math.min(1, this.elapsed / .35)) : 0;
    const fall = state === 'defeat' ? Math.min(1, this.elapsed / .55) : 0;
    if (this.body) {
      const floating = this.archetype !== 'golem' && this.archetype !== 'beast';
      const bob = floating ? Math.sin(t * 2.285) * .102 : Math.abs(stride) * .054 + Math.sin(t * 2) * .009;
      this.body.position.y = this.elevation + bob + (crit ? strike * .512 : 0) - fall * .28;
      this.body.rotation.y = .074 * stride + strike * .178;
      this.body.rotation.x = strike * .233 - recoil * .317 + fall * .47;
      this.body.rotation.z = (floating ? Math.sin(t * 2) * .081 : .021 * stride) + fall * .145;
    }
    for (const animate of this.forge.motions) animate(t, stride, strike);
    this.surface.material.emissiveIntensity = (1.4 + .247 * Math.sin(t * 2.4) + strike + recoil * 2) * (1 - fall);
    this.surface.material.color.setRGB(1 + 1.6 * recoil, 1 - .4 * recoil, 1 - .4 * recoil);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.scope.disposeAll();
  }
}

export function createEnemy3D(config: LevelEnemyConfig, options?: Enemy3DOptions): Enemy3D {
  return new Enemy3D(config, options);
}
