import {
  BufferGeometry, Color, Float32BufferAttribute, Group, Mesh, MeshStandardMaterial,
} from 'three';
import { logicalToWorldXZ } from '../core/CoordinateMapper';
import { FORK_LANTERNS, PAVED_SURFACES } from '../physics/ExclusionZones';
import { PAVING_HEIGHT_M as PAVING } from '../physics/TerrainHeight';
import type { UnitBiomePreset } from '../types';

export type Point = [number, number, number];

/** Batch the small carved facets directly, avoiding hundreds of draw calls
 * and throwaway primitive geometries. Counterclockwise faces viewed from outside. */
export class Facets {
  private readonly positions: number[] = [];
  private readonly colors: number[] = [];

  triangle(a: Point, b: Point, c: Point, color: Color, cb = color, cc = color) {
    this.positions.push(...a, ...b, ...c);
    this.colors.push(color.r, color.g, color.b, cb.r, cb.g, cb.b, cc.r, cc.g, cc.b);
  }

  quad(a: Point, b: Point, c: Point, d: Point, color: Color, cb = color, cc = color, cd = color) {
    this.triangle(a, b, c, color, cb, cc);
    this.triangle(a, c, d, color, cc, cd);
  }

  geometry(tileSize?: number) {
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new Float32BufferAttribute(this.positions, 3));
    geometry.setAttribute('color', new Float32BufferAttribute(this.colors, 3));
    if (tileSize) {
      // Anchor paving UVs to the entire world, not to each clipped rectangle.
      const uv: number[] = [];
      for (let i = 0; i < this.positions.length; i += 3) {
        uv.push(this.positions[i] / tileSize, -this.positions[i + 2] / tileSize);
      }
      geometry.setAttribute('uv', new Float32BufferAttribute(uv, 2));
    }
    geometry.computeVertexNormals();
    return geometry;
  }
}

const tau = Math.PI * 2;
const granite = new Color('#6b645c');
const shadow = new Color('#433e3c');
const glint = new Color('#baa885');
const bronze = new Color('#d8ad65');
const major = new Set(['sect_plaza', 'seal_courtyard', 'training_courtyard', 'wisdom_courtyard', 'climax_plaza']);

const paving = PAVED_SURFACES.map(p => {
  const min = logicalToWorldXZ(p.centerX - p.width / 2, p.centerY - p.height / 2);
  const max = logicalToWorldXZ(p.centerX + p.width / 2, p.centerY + p.height / 2);
  return { id: p.id, min, max };
});

function fascia(trim: Facets, a: Point, b: Point, curb: boolean) {
  const dx = b[0] - a[0], dz = b[2] - a[2];
  const length = Math.hypot(dx, dz);
  const edge = (p: Point, inset: number, y: number): Point =>
    [p[0] + inset * dz / length, y, p[2] - inset * dx / length];
  const lip = (r: number, y: number, r2: number, y2: number, color: Color) => {
    trim.quad(edge(a, r, y), edge(b, r, y), edge(b, r2, y2), edge(a, r2, y2), color);
  };
  if (curb) {
    lip(0, 0, 0, .11, shadow);
    lip(0, .11, .035, .14, glint);
    lip(.035, .14, .213, .14, granite);
    lip(.213, .14, .25, PAVING, glint);
  } else {
    lip(0, 0, 0, PAVING, granite);
  }
  // A recessed band and a fine brass string follow the two outer verges.
  const inset = curb ? .25 : 0;
  lip(inset, PAVING + .002, inset + .13, PAVING + .002, shadow);
  lip(inset + .13, PAVING + .002, inset + .18, PAVING + .002, bronze);
}

/** Cut at all 22 edge coordinates per axis. Each covered cell gets exactly
 * one top, even at T-junctions; only exposed edges can have a curb. */
function terraces(floor: Facets, trim: Facets) {
  const edges = (axis: 'x' | 'z') => Array.from(
    new Set(paving.flatMap(p => [p.min[axis], p.max[axis]])),
  ).sort((a, b) => a - b);
  const xs = edges('x'), zs = edges('z');
  const cells = zs.slice(1).map((z, j) => xs.slice(1).map((x, i) =>
    paving.find(p => xs[i] >= p.min.x && x <= p.max.x && zs[j] >= p.min.z && z <= p.max.z),
  ));
  function color(x: number, z: number): Color {
    const marble = 1 + .07 * Math.sin(.29 * x + .5 * z) + .08 * Math.cos(.45 * x - .15 * z);
    const south = Math.max(0, Math.min(1, (z - 8) / 28));
    return new Color().setRGB(1, 1 - south * .24, 1 - south * .08).multiplyScalar(marble - .3 * south);
  }
  cells.forEach((row, j) => row.forEach((zone, i) => {
    if (!zone) return;
    const x0 = xs[i], x1 = xs[i + 1], z0 = zs[j], z1 = zs[j + 1];
    const nw: Point = [x0, PAVING, z0], sw: Point = [x0, PAVING, z1];
    const se: Point = [x1, PAVING, z1], ne: Point = [x1, PAVING, z0];
    floor.quad(nw, sw, se, ne, color(x0, z0), color(x0, z1), color(x1, z1), color(x1, z0));
    const curb = major.has(zone.id);
    if (!row[i - 1]) fascia(trim, nw, sw, curb);
    if (!cells[j + 1]?.[i]) fascia(trim, sw, se, curb);
    if (!row[i + 1]) fascia(trim, se, ne, curb);
    if (!cells[j - 1]?.[i]) fascia(trim, ne, nw, curb);
  }));
}

// Eight trigrams in broken and unbroken brass strokes encircle a carved lotus.
function medallion(trim: Facets, id: string, radius: number, enamel: Color) {
  const p = PAVED_SURFACES.find(surface => surface.id === id)!;
  const { x, z } = logicalToWorldXZ(p.centerX, p.centerY);
  const polar = (angle: number, r: number): Point => [
    x + radius * r * Math.sin(angle), PAVING + .004, z + radius * r * Math.cos(angle),
  ];
  const rim = (a: number, b: number, inner: number, outer: number, c: Color) =>
    trim.quad(polar(a, inner), polar(a, outer), polar(b, outer), polar(b, inner), c);
  const petal = enamel.clone().lerp(bronze, .35);
  for (let i = 0; i < 48; i++) {
    const a = tau * i / 48, b = tau * (i + 1) / 48;
    rim(a, b, .96, 1, i % 6 === 0 ? enamel : bronze);
    rim(a, b, .602, .635, bronze);
    rim(a, b, .637, .655, shadow);
  }
  for (let k = 0; k < 8; k++) {
    const angle = k * tau / 8;
    const point = (r: number, da = 0) => polar(angle + da, r);
    const root = point(.07), tip = point(.565), l = point(.35, -.32), r = point(.35, .32);
    trim.triangle(root, l, tip, bronze, petal, glint);
    trim.triangle(root, tip, r, petal, glint, enamel);
    trim.triangle(point(.4, .393), point(.565, .21), point(.565, .575), bronze);
    for (let row = 0; row < 3; row++) {
      const distance = .705 + .078 * row;
      const bar = (u: number, v: number) =>
        trim.quad(point(distance, u), point(distance + .039, u),
          point(distance + .039, v), point(distance, v), bronze);
      if (k & (1 << row)) bar(-.23, .23);
      else { bar(-.23, -.045); bar(.045, .23); }
    }
  }
}

/** Two octagonal low risers form each thạch đăng landing, not a wall
 * across the walking lane. The top doubles as the lamp's ground plane. */
export const FORK_RISE = .12;
function stairLandings(trim: Facets) {
  for (const fork of FORK_LANTERNS) {
    const { x, z } = logicalToWorldXZ(fork.x, fork.y);
    const ring = (i: number, r: number, h: number): Point =>
      [x + r * Math.sin((i + .5) * tau / 8), PAVING + h, z + r * Math.cos((i + .5) * tau / 8)];
    for (let i = 0; i < 8; i++) {
      const bevel = (r0: number, y0: number, r1: number, y1: number, color: Color) =>
        trim.quad(ring(i, r0, y0), ring(i + 1, r0, y0), ring(i + 1, r1, y1), ring(i, r1, y1), color);
      bevel(1.12, 0, 1.09, .06, shadow);
      bevel(1.09, .06, .78, .06, granite);
      bevel(.78, .06, .74, FORK_RISE, glint);
      trim.triangle(ring(i, .74, FORK_RISE), ring(i + 1, .74, FORK_RISE), ring(i, 0, FORK_RISE), granite);
    }
  }
}

export function buildRoadPlazas3D(biome: UnitBiomePreset) {
  const root = new Group();
  root.name = 'Đường đá · ' + PAVED_SURFACES.length + ' khu';
  const floor = new Facets(), trim = new Facets();
  terraces(floor, trim);
  stairLandings(trim);
  const jewel = new Color(biome.accentEmissiveColor);
  medallion(trim, 'seal_courtyard', 5.2, jewel);
  medallion(trim, 'training_courtyard', 6.6, new Color('#a03930'));
  medallion(trim, 'wisdom_courtyard', 4.7, new Color('#2f817f'));
  medallion(trim, 'climax_plaza', 8.6, new Color('#652350'));
  const material = new MeshStandardMaterial({
    vertexColors: true, color: biome.plazaStoneTint, roughness: .84, metalness: .045,
  });
  // Suppress the repeated painted shafts of sunlight baked into the old
  // 2D asset. The moving key light now supplies the highlights and shadows.
  material.onBeforeCompile = shader => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>', `
      #include <map_fragment>
      #ifdef USE_MAP
        float baked = smoothstep(.13,.62,sampledDiffuseColor.r);
        diffuseColor.rgb *= 1. - baked * vec3(.61,.48,.23);
      #endif
    `);
  };
  material.customProgramCacheKey = () => 'wulin-paving-v1';
  const pavingMesh = new Mesh(floor.geometry(4), material);
  pavingMesh.name = 'Phiến đá xanh';
  const carvings = new Mesh(trim.geometry(), new MeshStandardMaterial({
    vertexColors: true, roughness: .68, metalness: .27,
    polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
  }));
  carvings.name = 'Hoa sen · bát quái · bậc thềm';
  // Opaque scenery and the inset bronze trim can reject shaded paving first.
  pavingMesh.renderOrder = 100;
  pavingMesh.receiveShadow = carvings.receiveShadow = true;
  root.add(pavingMesh, carvings);
  return { root, material };
}
