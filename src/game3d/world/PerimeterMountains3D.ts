import { Color, Mesh, MeshStandardMaterial } from 'three';
import type { UnitBiomePreset } from '../types';
import { Facets, type Point } from './RoadPlazaBuilder3D';

const tau = 2 * Math.PI;
const sides = 10;
const levels = [
  [-.12, 1.52], [.29, .91], [.42, .72], [.74, .56], [.93, .31],
] as const;

/** Folded limestone faces with staggered shoulders and tilted summits.
 * Keep the skyline stable between lessons; only the aerial palette changes. */
export function buildPerimeterMountains3D(biome: UnitBiomePreset) {
  const facets = new Facets();
  const mist = new Color(biome.fogColor);
  const moss = new Color('#355849').lerp(new Color(biome.foliagePrimaryColor), .27);
  const slate = new Color('#243c40').lerp(new Color(biome.skyTopColor), .13);
  const point = (a: number, r: number, y: number): Point => [Math.sin(a) * r, y, Math.cos(a) * r];
  // Continuous far ridge closes the gaps behind the playable terrain,
  // including high-angle tactical views near the world bounds.
  const ridge = (k: number, high: boolean) => point(tau * k / 80, high ? 157 : 97,
    high ? 18 + 6 * Math.sin(k * 1.9) + 3 * Math.cos(k * 1.3) : -4);
  const haze = slate.clone().lerp(mist, .32);
  for (let k = 0; k < 80; k++) {
    facets.quad(ridge(k, false), ridge(k, true), ridge(k + 1, true), ridge(k + 1, false),
      slate, haze, haze, slate);
  }

  for (let i = 0; i < 22; i++) {
    const a = tau * i / 22 + Math.sin(i * 12.1) * .032;
    const r = 110 + 24 * Math.abs(Math.sin(a)) + 11 * Math.sin(i * 2.3) ** 2;
    const [x, , z] = point(a, r, 0);
    const height = 21 + 33 * (.5 + .5 * Math.sin(2.37 * i + .25));
    const width = 12 + 10 * Math.cos(i * 3.78) ** 2;
    const lean = Math.sin(i * .75) * width * .46;
    const peak: Point = [x + lean, height, z + .24 * width];
    let previous: Point[] = [];
    let previousColors: Color[] = [];
    levels.forEach(([elevation, radius], tier) => {
      const ring: Point[] = [], colors: Color[] = [];
      for (let k = 0; k < sides; k++) {
        const angle = tau * k / sides + i * .9 + tier * .09;
        const cleft = .18 * Math.sin(k * 11.24 + i * 2.8);
        const skirt = width * radius * (1 + cleft + .14 * Math.cos(k * 4 + tier * 5 + i));
        const h = elevation + .052 * Math.cos(i * 2.8 + k * 3.5 + tier * .6);
        ring.push([x + lean * elevation + Math.sin(angle) * skirt, height * h,
          z + elevation * width * .24 + Math.cos(angle) * skirt]);
        colors.push(slate.clone().lerp(moss, tier === 2 || tier === 4 ? .8 : .29)
          .multiplyScalar(.94 + cleft).lerp(mist, .38 * h * h));
      }
      for (let k = 0; k < sides; k++) {
        const next = (k + 1) % sides;
        if (tier > 0) {
          facets.quad(previous[k], previous[next], ring[next], ring[k],
            previousColors[k], previousColors[next], colors[next], colors[k]);
        }
        if (tier === levels.length - 1) {
          facets.triangle(ring[k], ring[next], peak, colors[k], colors[next], haze);
        }
      }
      previous = ring;
      previousColors = colors;
    });
  }
  const mountains = new Mesh(facets.geometry(), new MeshStandardMaterial({
    vertexColors: true, roughness: .97, flatShading: true,
  }));
  mountains.name = 'Trùng điệp · hai mươi hai đỉnh đá vôi';
  mountains.renderOrder = 300; // behind terrain, before the infinite sky
  mountains.raycast = () => {};
  return mountains;
}
