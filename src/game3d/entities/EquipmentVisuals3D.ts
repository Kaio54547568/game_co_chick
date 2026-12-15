import {
  BufferGeometry, Color, Float32BufferAttribute, Mesh, MeshStandardMaterial, Uint16BufferAttribute,
  Vector3, type Bone, type Object3D,
} from 'three';
import type { EquipmentState, InventoryItem } from '../../types/game';
import type { QualityLevel } from '../types';
import type { ResourceTracker } from '../core/ResourceTracker';

type Point = [number, number, number];
// Bottom to top: height, radius X, radius Z, lateral and depth offset.
type Ring = [number, number, number?, number?, number?];

/**
 * Loft elliptic sections into a single indexed mesh. We use the same method
 * for fitted silk, lacquer, tiny jewellery and the skinned costume. The
 * optional detail levels are index suffixes, so changing quality is free.
 */
export class LacquerBatch {
  private readonly positions: number[] = [];
  private readonly colors: number[] = [];
  private readonly jointIndices: number[] = [];
  private readonly jointWeights: number[] = [];
  private readonly faces = { low: [] as number[], medium: [] as number[], high: [] as number[] };
  private readonly color = new Color();
  private readonly point = new Vector3();
  private joint?: Bone;
  private index = 0;
  private tier: QualityLevel = 'low';

  constructor(private readonly bones?: Bone[]) {}

  attach(joint: Bone): this {
    this.joint = joint;
    this.index = this.bones!.indexOf(joint);
    if (this.index < 0) throw new Error('Unbound costume joint: ' + joint.name);
    return this;
  }

  detail(tier: QualityLevel): this {
    this.tier = tier;
    return this;
  }

  private vertex(x: number, y: number, z: number, shade: number) {
    const p = this.point.set(x, y, z);
    if (this.joint) {
      p.applyMatrix4(this.joint.matrixWorld);
      this.jointIndices.push(this.index, 0, 0, 0);
      this.jointWeights.push(1, 0, 0, 0);
    }
    this.positions.push(p.x, p.y, p.z);
    this.colors.push(this.color.r * shade, this.color.g * shade, this.color.b * shade);
  }

  loft(tint: string, rings: Ring[], sides = 8, folds = 0): this {
    this.color.set(tint);
    const indices = this.faces[this.tier];
    let previous = -1;
    let prevCount = 0;
    for (const [y, rx, rz = rx, cx = 0, cz = 0] of rings) {
      const start = this.positions.length / 3;
      const count = rx === 0 ? 1 : sides;
      for (let j = 0; j < count; j++) {
        const a = j * 2 * Math.PI / sides;
        const fold = j % 2 ? 1 - folds : 1;
        this.vertex(cx + Math.sin(a) * rx * fold, y, cz + Math.cos(a) * rz * fold, fold * fold);
      }
      if (previous >= 0) {
        for (let j = 0; j < sides; j++) {
          const next = (j + 1) % sides;
          if (prevCount > 1) indices.push(previous + j, previous + next, start + j % count);
          if (count > 1) indices.push(previous + next % prevCount, start + next, start + j);
        }
      }
      previous = start;
      prevCount = count;
    }
    return this;
  }

  gem(tint: string, [x, y, z]: Point, rx: number, ry = rx, rz = rx, sides = 6): this {
    return this.loft(tint, [[y - ry, 0, 0, x, z], [y, rx, rz, x, z], [y + ry, 0, 0, x, z]], sides);
  }

  // Tapered silk strokes, trim and pins with bevelled ends. A perpendicular
  // basis keeps the radius independent of the incline of the stroke.
  stroke(tint: string, from: Point, to: Point, radius: number, endRadius = radius, sides = 5): this {
    const direction = new Vector3().fromArray(to).sub(new Vector3().fromArray(from)).normalize();
    const u = new Vector3(0, 0, 1);
    if (Math.abs(direction.z) > .96) u.set(1, 0, 0);
    const v = new Vector3().crossVectors(direction, u).normalize();
    u.crossVectors(v, direction);
    const indices = this.faces[this.tier];
    const start = this.positions.length / 3;
    this.color.set(tint);
    for (const p of [from, to]) {
      for (let j = 0; j < sides; j++) {
        const a = j * 2 * Math.PI / sides;
        const radiusAt = p === from ? radius : endRadius;
        const x = radiusAt * Math.cos(a), y = radiusAt * Math.sin(a);
        this.vertex(p[0] + u.x*x + v.x*y, p[1] + u.y*x + v.y*y, p[2] + u.z*x + v.z*y, 1);
      }
    }
    for (let j = 0; j < sides; j++) {
      const a = start + j, b = start + (j + 1) % sides;
      indices.push(a, b, a + sides, b, b + sides, a + sides);
      if (j > 0 && j < sides - 1) indices.push(start, b, a, start + sides, a + sides, b + sides);
    }
    return this;
  }

  finish(): BufferGeometry {
    const geometry = new BufferGeometry();
    const { low, medium, high } = this.faces;
    geometry.setIndex(low.concat(medium, high));
    geometry.setAttribute('position', new Float32BufferAttribute(this.positions, 3));
    geometry.setAttribute('color', new Float32BufferAttribute(this.colors, 3));
    if (this.bones) {
      geometry.setAttribute('skinIndex', new Uint16BufferAttribute(this.jointIndices, 4));
      geometry.setAttribute('skinWeight', new Float32BufferAttribute(this.jointWeights, 4));
    }
    geometry.computeVertexNormals();
    geometry.userData.indexCounts = {
      low: low.length, medium: low.length + medium.length, high: geometry.index!.count,
    };
    return geometry;
  }
}

type Sockets = {
  rightHandSocket: Object3D;
  backSocket: Object3D;
  waistSocket: Object3D;
  orbitSocket: Object3D;
};

const GOLD = '#ffcf63', INK = '#17233b', JADE = '#36edc6', RED = '#ed3d41';

function jian() {
  const a = new LacquerBatch();
  // Local +Y points along the blade. A four-sided section defines a bright
  // central ridge, with a darker jade fuller and a lotus-shaped guard.
  a.loft('#bdfbff', [[.13, .056, .023], [1.21, .043, .014], [1.38, 0]], 4)
    .stroke('#57cfdc', [0,.14,.023], [0,1.17,.015], .01, .003, 4)
    .stroke(INK, [0,-.18,0], [0,.14,0], .031, .031, 8)
    .gem(GOLD, [0,-.17,0], .054, .05, .045)
    .gem(GOLD, [0,.13,0], .115, .105, .045)
    .gem(JADE, [0,.126,.04], .043, .058, .021)
    .stroke(RED, [0,-.17,0], [.056,-.21,.052], .009)
    .stroke(RED, [.056,-.21,.052], [.091,-.252,.157], .015, .027);
  for (const s of [-1,1]) {
    a.stroke(GOLD, [0,.127,0], [s*.185,.19,0], .04, .012)
      .gem(JADE, [s*.14,.166,.015], .025, .028, .02)
      .detail('medium').stroke(GOLD, [s*.05,.12,0], [s*.12,.08,0], .025, .004)
      .detail('low');
  }
  a.detail('high');
  for (let i = 0; i < 5; i++) {
    const y = -.14 + i*.054;
    a.stroke(GOLD, [0,y,0], [0,y+.012,0], .032, .032, 6);
  }
  return a.finish();
}

function sheath() {
  const a = new LacquerBatch();
  a.loft('#15334b', [[.158,.071,.042], [1.29,.054,.037], [1.395,0]], 6)
    .loft(GOLD, [[.171,.073,.045], [.226,.073,.045]], 6)
    .loft(GOLD, [[1.25,.057,.042], [1.308,.055,.041], [1.4,0]], 6);
  for (const s of [-1,1]) {
    a.stroke('#33b29d', [0,.225,s*.042], [0,1.25,s*.038], .011,.007,4)
      .detail('medium')
      .gem(GOLD, [0,1.07,s*.04], .036,.073,.01,4)
      .gem(JADE, [0,1.07,s*.05], .018,.043,.008,4)
      .detail('low');
  }
  return a.finish();
}

function jadePendant() {
  const a = new LacquerBatch();
  a.stroke(RED, [0,0,0], [0,-.121,0], .009)
    .gem(GOLD, [0,-.10,0], .032)
    .gem(JADE, [0,-.19,0], .074, .094, .042, 8)
    .gem('#036460', [0,-.19,.033], .032, .048, .02)
    .gem(GOLD, [0,-.19,.047], .015, .025, .01)
    .stroke(RED, [0,-.26,0], [0,-.36,0], .012, .027)
    .detail('medium');
  for (const s of [-1,1]) {
    a.stroke(GOLD, [0,-.10,0], [s*.074,-.19,0], .008)
      .stroke(GOLD, [s*.074,-.19,0], [0,-.28,0], .008);
  }
  return a.finish();
}

function secretManual() {
  const a = new LacquerBatch();
  // Open antiquarian scroll with two capped rollers and raised gold seal.
  a.loft('#ffe2a3', [[-.126,0],[-.126,.139,.014],[.126,.139,.014],[.126,0]], 8);
  for (const s of [-1,1]) {
    a.gem(GOLD, [0,0,s*.014], .054, .076, .009)
      .gem(RED, [0,0,s*.021], .026, .04, .006)
      .detail('medium');
    for (let i = 0; i < 3; i++) {
      const x = (i % 2 ? -1 : 1) * (.061 + .014*i);
      a.stroke('#895443', [x,.075,s*.012], [x,-.056+i*.01,s*.012], .004,.003,4);
    }
    a.detail('low');
  }
  for (const s of [-1,1]) {
    a.stroke(INK, [s*.127,-.171,0], [s*.127,.171,0], .034, .034, 8);
    for (const t of [-1,1]) {
      a.gem(GOLD, [s*.127,t*.175,0], .046, .042, .046)
        .stroke(GOLD, [s*.127,t*.118,0], [0,t*.118,.022], .009);
    }
  }
  return a.finish();
}

type Relic = Mesh<BufferGeometry, MeshStandardMaterial>;

function sparks(color: string, radius: number) {
  const a = new LacquerBatch();
  for (let i = 0; i < 8; i++) {
    a.detail(i < 3 ? 'low' : i < 5 ? 'medium' : 'high');
    const angle = i * 2.39996;
    const s = .006 + (i % 3) * .003;
    a.gem(color, [Math.cos(angle)*radius, radius*(i/3.5-1), Math.sin(angle)*radius], s, s*2.6, s, 4);
  }
  return a.finish();
}

/** One lazy allocation per occupied slot. Swaps retain at most three relics;
 * no scene disposal/reload is required to move one between sockets. */
export class EquipmentVisuals3D {
  private weapon?: Relic;
  private scabbard?: Relic;
  private pendant?: Relic;
  private manual?: Relic;
  private elapsed = 0;
  private quality: QualityLevel = 'high';

  constructor(
    private readonly rig: Sockets,
    private readonly tracker: ResourceTracker,
    private combat = false,
  ) {}

  private relic(geometry: BufferGeometry, glow: string, intensity: number): Relic {
    const material = new MeshStandardMaterial({
      vertexColors: true, roughness: .34, metalness: .28, emissive: glow, emissiveIntensity: intensity,
    });
    return this.tracker.track(new Mesh(geometry, material));
  }

  private enchantment(relic: Relic, color: string, radius: number) {
    const stars = this.relic(sparks(color, radius), color, 1.7);
    stars.name = 'Linh khí';
    relic.add(stars);
  }

  private assign(relic: Relic | undefined, item: InventoryItem | null) {
    if (!relic) return;
    relic.visible = !!item;
    relic.name = item?.id ?? '';
    relic.userData.itemId = item?.id;
    relic.userData.displayName = item?.name;
  }

  setEquipment(equipment: EquipmentState): void {
    if (equipment.weapon && !this.weapon) {
      this.weapon = this.relic(jian(), '#55d6ef', .13);
      this.scabbard = this.relic(sheath(), '#26ad96', .067);
      this.scabbard.name = 'Vỏ kiếm';
      this.weapon.add(this.scabbard);
      this.mountSword();
    }
    if (equipment.accessory && !this.pendant) {
      this.pendant = this.relic(jadePendant(), '#05fad5', .25);
      this.enchantment(this.pendant, JADE, .122);
      this.rig.waistSocket.add(this.pendant);
    }
    if (equipment.manual && !this.manual) {
      this.manual = this.relic(secretManual(), '#ffc757', .29);
      this.enchantment(this.manual, GOLD, .219);
      this.rig.orbitSocket.add(this.manual);
      this.manual.position.x = .76;
    }
    this.assign(this.weapon, equipment.weapon);
    this.assign(this.pendant, equipment.accessory);
    this.assign(this.manual, equipment.manual);
    this.setQuality(this.quality);
    this.update(0);
  }

  private mountSword() {
    const blade = this.weapon;
    if (!blade) return;
    const socket = this.combat ? this.rig.rightHandSocket : this.rig.backSocket;
    socket.add(blade);
    if (this.scabbard) this.scabbard.visible = !this.combat;
    if (this.combat) {
      blade.position.set(0,0,0);
      blade.rotation.set(Math.PI/2,0,0);
    } else {
      blade.position.set(.34,.36,-.184);
      blade.rotation.set(0,0,Math.PI-.61);
    }
  }

  setCombat(combat: boolean): void {
    if (this.combat === combat) return;
    this.combat = combat;
    this.mountSword();
  }

  setQuality(level: QualityLevel): void {
    this.quality = level;
    for (const relic of [this.weapon, this.pendant, this.manual]) {
      relic?.traverse(node => {
        if (node instanceof Mesh) node.geometry.setDrawRange(0, node.geometry.userData.indexCounts[level]);
      });
    }
  }

  update(dt: number, glow = 1): void {
    this.elapsed += dt;
    const t = this.elapsed;
    if (this.weapon?.visible) this.weapon.material.emissiveIntensity = (.15 + .07*Math.sin(3*t))*glow;
    if (this.pendant?.visible) {
      this.pendant.rotation.z = .13*Math.sin(3.3*t);
      this.pendant.material.emissiveIntensity = (.28 + .11*Math.sin(3*t))*glow;
      const stars = this.pendant.children[0];
      stars.position.y = -.18 + .035*Math.sin(4*t);
      stars.rotation.y = 2*t;
      stars.scale.setScalar(glow);
    }
    if (this.manual?.visible) {
      this.rig.orbitSocket.rotation.y = .92*t;
      this.manual.position.y = .075*Math.sin(t*2.75);
      this.manual.rotation.set(.16, .43 + .22*Math.sin(2*t) - .68*this.rig.orbitSocket.rotation.y, -.14);
      this.manual.material.emissiveIntensity = (.33 + .12*Math.sin(2*t))*glow;
      const stars = this.manual.children[0];
      stars.position.y = .073*Math.sin(3*t);
      stars.rotation.y = 1.6*t;
      stars.scale.setScalar(glow);
    }
  }
}
