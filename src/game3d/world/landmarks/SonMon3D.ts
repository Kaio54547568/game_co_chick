import {
  BufferGeometry, Color, DoubleSide, Float32BufferAttribute, Group, Mesh, MeshStandardMaterial,
  PlaneGeometry, Vector3,
} from 'three';
import { logicalToWorldXZ } from '../../core/CoordinateMapper';
import type { ResourceTracker } from '../../core/ResourceTracker';
import { getWalkHeight } from '../../physics/TerrainHeight';
import { createGroundAuraMaterial, createVfxClock } from '../../vfx/Shaders';

// The start-screen flyover uses just this module. The four other halls reuse
// its builder, not vice versa. No Box/Cylinder temporaries or per-piece draws.
export type Point = [number, number, number];
export type Paint = number | [hex: number, emission: number];
export const GOLD = 0xeab056, IVORY = 0xe4d7b8, STONE = 0x878e88, RED = 0x8b1e1e;
export const TAU = Math.PI * 2;

export function anchor(name: string, x: number, y: number, parent?: Group) {
  const node = new Group();
  const world = logicalToWorldXZ(x, y);
  node.position.set(world.x, getWalkHeight(world.x, world.z), world.z);
  if (parent) {
    // Parent is a top-level landmark, unrotated and in map coordinates.
    node.position.sub(parent.position);
    parent.add(node);
  }
  node.name = name;
  return node;
}

export function step(dt: number) {
  return Number.isFinite(dt) ? Math.max(0, Math.min(dt, .05)) : 0;
}

/** One PBR draw per static building, including lacquer, gilding & luminous paper.
 * The additional scalar is local light emission, independent of the sunlight. */
export function lacquer(tracker: ResourceTracker) {
  const material = tracker.track(new MeshStandardMaterial({
    name: 'Sơn son thếp vàng', side: DoubleSide, vertexColors: true,
    roughness: .68, metalness: .09, flatShading: true,
  }));
  material.onBeforeCompile = shader => {
    shader.vertexShader = 'attribute float glow; varying float vGlow;\n' + shader.vertexShader.replace(
      '#include <begin_vertex>', '#include <begin_vertex>\n vGlow = glow;');
    shader.fragmentShader = 'varying float vGlow;\n' + shader.fragmentShader.replace(
      '#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n totalEmissiveRadiance += diffuseColor.rgb * vGlow;');
  };
  material.customProgramCacheKey = () => 'wulin-joinery-v1';
  return material;
}

export class Joinery {
  private positions: number[] = [];
  private colors: number[] = [];
  private glow: number[] = [];
  private indices: number[] = [];
  private color = new Color();

  private vertex([x, y, z]: Point, paint: Paint): number {
    const [color, glow] = typeof paint === 'number' ? [paint, 0] : paint;
    this.color.setHex(color);
    this.positions.push(x, y, z);
    this.colors.push(this.color.r, this.color.g, this.color.b);
    return this.glow.push(glow) - 1;
  }

  quad(a: Point, b: Point, c: Point, d: Point, paint: Paint) {
    const i = this.vertex(a, paint);
    this.vertex(b, paint);
    this.vertex(c, paint);
    this.vertex(d, paint);
    this.indices.push(i, i + 1, i + 2, i, i + 2, i + 3);
  }

  /** Join two profiles. A one-point profile makes a cone or a finial tip. */
  loft(lower: Point[], upper: Point[], paint: Paint, caps = true) {
    const a = lower.map(p => this.vertex(p, paint)), b = upper.map(p => this.vertex(p, paint));
    const n = Math.max(a.length, b.length);
    if (n === 2) {
      this.indices.push(...a, ...b);
      return;
    }
    for (let k = 0; k < n; k++) {
      const j = (k + 1) % n;
      if (a.length > 1) this.indices.push(a[k], a[j], b[k % b.length]);
      if (b.length > 1) this.indices.push(b[k], a[j % a.length], b[j]);
    }
    if (caps) {
      for (let i = 2; i < a.length; i++) this.indices.push(a[0], a[i], a[i - 1]);
      for (let i = 2; i < b.length; i++) this.indices.push(b[0], b[i - 1], b[i]);
    }
  }

  rod(from: Point, to: Point, radius: number, paint: Paint, end = radius, sides = 6, caps = true) {
    const axis = new Vector3(...to).sub(new Vector3(...from)).normalize();
    const u = (Math.abs(axis.y) > .98 ? new Vector3(0, 0, 1) : new Vector3(0, 1, 0)).cross(axis).normalize();
    const v = axis.clone().cross(u);
    const dirs = Array.from({ length: sides }, (_, i) => {
      const t = (i + .5) * TAU / sides;
      return u.clone().multiplyScalar(Math.cos(t)).addScaledVector(v, Math.sin(t));
    });
    const profile = (at: Point, r: number) => r === 0 ? [at] : dirs.map(d =>
      [at[0] + d.x * r, at[1] + d.y * r, at[2] + d.z * r] as Point);
    this.loft(profile(from, radius), profile(to, end), paint, caps);
  }

  drum(x: number, y: number, z: number, radius: number, h: number, paint: Paint, top = radius, n = 8) {
    this.rod([x, y, z], [x, y + h, z], radius, paint, top, n);
  }

  /** Cut the four corners of a horizontal timber or limestone slab. y is the base. */
  slab(x: number, y: number, z: number, w: number, h: number, d: number, paint: Paint, cut = 0) {
    const a = w / 2, b = d / 2, c = Math.min(a * .9, b * .9, cut);
    const edge = c ? [[-a + c, -b], [a - c, -b], [a, -b + c], [a, b - c], [a - c, b],
      [-a + c, b], [-a, b - c], [-a, -b + c]] : [[-a, -b], [a, -b], [a, b], [-a, b]];
    const row = (height: number): Point[] => edge.map(([dx, dz]) => [x + dx, height, z + dz]);
    this.loft(row(y), row(y + h), paint);
  }

  geometry() {
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(this.positions, 3));
    g.setAttribute('color', new Float32BufferAttribute(this.colors, 3));
    g.setAttribute('glow', new Float32BufferAttribute(this.glow, 1));
    g.setIndex(this.indices);
    g.computeVertexNormals();
    g.computeBoundingSphere();
    return g;
  }

  finish(parent: Group, name: string, material: MeshStandardMaterial, shadow = true) {
    const mesh = new Mesh(this.geometry(), material);
    mesh.name = name;
    mesh.castShadow = shadow;
    mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  }

  column(x: number, y: number, z: number, height: number, r: number, paint: Paint, foot = IVORY) {
    const scale = Math.min(r, height / 7);
    this.drum(x, y, z, r * 1.64, scale * .65, STONE, r * 1.55);
    this.drum(x, y + scale * .65, z, r * 1.46, scale, foot, r * 1.24);
    this.drum(x, y + scale * 1.65, z, r * 1.35, scale * .32, GOLD);
    this.drum(x, y + scale * 1.97, z, r, height - scale * 2.37, paint, r * .9);
    this.drum(x, y + height - scale * 1.5, z, r * 1.06, scale * .23, GOLD);
    this.drum(x, y + height - scale * .4, z, r * 1.25, scale * .4, GOLD, r * 1.72);
    this.slab(x, y + height, z, r * 4.6, scale * .48, r * 2.8, paint, .05);
  }

  /** Hipped roof: concentric sloped tile courses meet a horizontal spine (or
   * polygonal apex). Swept gables curl upwards near the end of each course. */
  roof(x: number, y: number, z: number, w: number, depth: number, h: number,
       tile: number, glaze: number, sides = 4, trim = GOLD) {
    const hip = sides === 4;
    const rim = hip ? [[-1, -1], [1, -1], [1, 1], [-1, 1]] :
      Array.from({ length: sides }, (_, i) => [Math.cos(i * TAU / sides), Math.sin(i * TAU / sides)]);
    const ridge = hip ? Math.max(.1, (w - depth * .72) / 2) : 0;
    const lift = Math.min(.93, .35 * h);
    const flash: Paint = [trim, .19];
    for (let k = 0; k < sides; k++) {
      const [a, b] = rim[k], [c, d] = rim[(k + 1) % sides];
      const span = Math.hypot((c - a) * w, (d - b) * depth) * .5;
      const columns = Math.max(6, Math.ceil(span * 1.09) * 2);
      const at = (s: number, t: number, drop = 0): Point => {
        const dx = a + (c - a) * s, dz = b + (d - b) * s;
        const roll = Math.round(s * columns) % 2 === 0 ? 0 : .055 * t;
        return [x + dx * (ridge * (1 - t) + w * .5 * t),
          y + h * (1 - t) ** 2 + lift * t ** 2 * (s * 2 - 1) ** 4 - drop + roll, z + dz * depth * .5 * t];
      };
      for (let i = 0; i < columns; i++) {
        const u = i / columns, v = (i + 1) / columns;
        const color = i % 2 ? new Color(tile).lerp(new Color(glaze), .51).getHex() : tile;
        for (let course = 0; course < 4; course++) {
          const t = course / 4, next = t + .25;
          const join = course === 0 || course === 3 ? t : t + .015;
          if (join !== t) this.quad(at(u, t), at(v, t), at(v, join), at(u, join), 0x252126);
          // The sides converge to a single point at a hip, not a zero-area quad.
          if (course === 0 && (!hip || a === c)) {
            this.loft([at(u, 0)], [at(u, next), at(v, next)], color, false);
          } else {
            this.quad(at(u, join), at(v, join), at(v, next), at(u, next), color);
          }
        }
        this.quad(at(u, 1), at(v, 1), at(v, 1, .1), at(u, 1, .1), flash);
        this.quad(at(u, 1, .1), at(v, 1, .1), at(v, 1, .32), at(u, 1, .32), 0x4c2522);
        this.quad(at(u, 1, .32), at(v, 1, .32), at(v, 1, .38), at(u, 1, .38), trim);
      }
      // A raised ceramic ridge along each hip ends in a gilded, recurved đầu đao.
      for (let i = 0; i < 4; i++) this.rod(at(0, i / 4), at(0, (i + 1) / 4), .101, trim, .108, 5, false);
      const end = at(0, 1);
      const bend: Point = [end[0] + .32 * a, end[1] + .37, end[2] + .32 * b];
      this.rod(end, bend, .16, flash, .102, 5);
      this.rod(bend, [bend[0] + .09 * a, bend[1] + .59, bend[2] + .09 * b], .108, flash, 0, 5);
    }
    if (hip) {
      this.rod([x - ridge, y + h, z], [x + ridge, y + h, z], .17, trim);
      for (const sign of [-1, 1]) {
        this.rod([x + sign * ridge, y + h, z], [x + sign * (ridge + .52), y + h + .56, z], .19, flash, 0);
      }
    }
  }

  lantern(x: number, y: number, z: number, r: number, paint: Paint, tassel: number) {
    this.drum(x, y - .72 * r, z, .055, .72 * r, 0x442121, .033, 5);
    this.drum(x, y - .94 * r, z, .73 * r, .28 * r, GOLD);
    this.drum(x, y - 1.42 * r, z, r, .48 * r, paint, .67 * r);
    this.drum(x, y - 2.45 * r, z, .88 * r, 1.03 * r, paint, r);
    this.drum(x, y - 2.72 * r, z, .67 * r, .27 * r, paint, .88 * r);
    this.drum(x, y - 2.94 * r, z, .76 * r, .22 * r, GOLD);
    this.drum(x, y - 3.92 * r, z, .19 * r, .98 * r, tassel, .075 * r, 5);
    for (const side of [-1, 1]) {
      this.rod([x + r * .62 * side, y - 1.05 * r, z + r * .45],
        [x + r * .62 * side, y - 2.6 * r, z + r * .45], .023, GOLD, .023, 4, false);
    }
  }
}

function nghê(b: Joinery, x: number, z: number, side: number) {
  b.slab(x, 0, z, 1.65, .2, 1.48, STONE, .19);
  b.slab(x, .2, z, 1.34, .6, 1.17, 0xabb3aa, .13);
  b.slab(x, .8, z, 1.58, .21, 1.42, IVORY, .17);
  b.drum(x, 1, z, .57, .97, STONE, .38);
  b.drum(x, 1.83, z + .05, .42, .56, 0xafb7ae, .65);
  b.drum(x, 2.39, z + .05, .65, .27, 0xcccdbb, .36);
  b.slab(x, 1.99, z + .46, .67, .23, .45, IVORY, .12);
  b.slab(x, 2.19, z + .63, .28, .13, .13, 0x564f46, .035);
  for (const s of [-1, 1]) {
    b.rod([x + .34 * s, 1.02, z + .37], [x + .28 * s, 1.78, z + .12], .174, IVORY);
    b.rod([x + .32 * s, 2.41, z], [x + .53 * s, 2.82, z], .19, STONE, 0);
    b.rod([x + s * .25, 2.36, z + .45], [x + s * .27, 2.39, z + .55], .08, [GOLD, .45], .05);
  }
  b.rod([x, 1.18, z], [x + side * .54, 1.57, z - .5], .12, 0x9fa59b);
  b.rod([x + side * .54, 1.57, z - .5], [x + side * .69, 2.02, z - .51], .16, IVORY, .06);
}

export class SonMon3D {
  readonly shell;
  readonly root = anchor('son_mon', 450, 420);
  private readonly pendants: Mesh[] = [];
  private readonly clock = createVfxClock();

  constructor(tracker: ResourceTracker, material = lacquer(tracker)) {
    const b = new Joinery();
    // The plinth runs north from the visual anchor to match the surveyed collider.
    b.slab(0, -.08, -1.72, 21.34, .55, 4.36, STONE, .35);
    b.slab(0, .47, -1.72, 21.6, .32, 4.57, IVORY, .25);
    for (let i = 0; i < 4; i++) {
      b.slab(0, 0, 1.63 - i * .32, 7.3 - i * .12, .2 * (i + 1), .34,
        i % 2 ? 0xb5b4a4 : 0xcdc8ad, .055);
    }
    for (const s of [-1, 1]) {
      b.column(s * 4.27, .79, -.57, 6.1, .58, RED);
      b.column(s * 9.45, .79, -.79, 4.13, .48, RED);
      b.slab(s * 6.92, 4.86, -.81, 6.05, .55, 1.68, RED, .14);
      b.slab(s * 6.92, 5.41, -.81, 6.35, .16, 1.97, GOLD);
      b.roof(7.65 * s, 5.65, -.91, 6.83, 5.08, 2.02, 0x2c4a43, 0x40695b);
      for (const side of [-1, 1]) {
        b.rod([s * 4.27, 5.04, -.53], [s * 4.27 + side * 1.42, 6.52, -.53], .22, 0xb73523, .29, 4);
        b.rod([s * 9.45, 3.46, -.77], [s * 9.45 + side * 1.08, 5.08, -.77], .18, 0xb73523, .25, 4);
      }
      nghê(b, 5.57 * s, 1.04, s);
    }
    b.slab(0, 6.32, -.46, 10.3, .83, 1.56, RED, .15);
    b.slab(0, 7.15, -.46, 10.58, .32, 1.85, GOLD, .18);
    b.slab(0, 7.47, -.46, 10.76, .43, 2.06, 0x65201c, .17);
    b.roof(0, 7.95, -.82, 11.92, 6.16, 2.38, 0x2c4a43, 0x40695b);
    // Hoành phi: gilt frame, lacquer panel and an eight-ray Đông Sơn sun.
    b.slab(0, 5.65, .54, 4.5, 1.69, .34, [GOLD, .31], .12);
    b.slab(0, 5.76, .66, 4.26, 1.47, .24, 0x321d20);
    b.rod([0, 6.49, .77], [0, 6.49, .88], .27, [0xffdf75, .85], .31, 10);
    for (let i = 0; i < 8; i++) {
      const x = Math.cos(i * TAU / 8), y = Math.sin(i * TAU / 8);
      b.rod([x * .23, 6.49 + y * .23, .86], [x * .62, 6.49 + y * .62, .86], .112, [GOLD, .62], 0, 4);
    }
    for (const s of [-1, 1]) {
      for (let i = 0; i < 3; i++) {
        b.slab(s * (1.39 + .08 * i), 6.19 + i * .24, .8, 1.04 - i * .2, .07, .06, [GOLD, .45]);
      }
    }
    this.shell = b.finish(this.root, 'Tam quan · nghê đá và hoành phi', material);
    const silk = new Joinery();
    silk.lantern(0, 0, 0, .57, [0xf63918, .96], 0xffc956);
    const pendant = silk.finish(this.root, 'Đèn lồng', material, false);
    const twin = pendant.clone();
    this.root.add(twin);
    pendant.position.set(-3.2, 6.34, .23);
    twin.position.set(3.2, 6.34, .23);
    this.pendants.push(pendant, twin);

    const aura = anchor('Trận pháp bình an', 550, 560, this.root);
    const glow = createGroundAuraMaterial('#62efac', this.clock);
    glow.uniforms.uOpacity.value = .55;
    const rune = new Mesh(new PlaneGeometry(7.3, 7.3), glow);
    rune.rotation.x = -Math.PI / 2;
    rune.position.y = .016;
    aura.add(rune);
    tracker.track(this.root);
  }

  update(dt: number) {
    this.clock.value += step(dt);
    this.pendants.forEach((lamp, i) => {
      lamp.rotation.z = Math.sin(this.clock.value * 1.65 + i * .83) * .092;
    });
  }
}
