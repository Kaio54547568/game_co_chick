import {
  AdditiveBlending, BufferGeometry, Color, DynamicDrawUsage, Float32BufferAttribute,
  Group, InstancedMesh, Matrix4, Mesh, MeshStandardMaterial, ShaderMaterial, Vector3,
} from 'three';
import { logicalToWorldXZ, type Vec2Logical } from '../core/CoordinateMapper';
import { CLIMAX_BRAZIERS, FORK_LANTERNS, RED_LANTERNS } from '../physics/ExclusionZones';
import { getWalkHeight, PAVING_HEIGHT_M } from '../physics/TerrainHeight';
import type { QualityPresetConfig } from '../types';
import { createBrazierFlameMaterial, createVfxClock, type VfxClock } from '../vfx/Shaders';
import { Facets, FORK_RISE, type Point } from './RoadPlazaBuilder3D';

const tau = Math.PI * 2;
const charcoal = new Color('#271d21'), lacquer = new Color('#542717');
const silk = new Color('#dc2424'), vermilion = new Color('#9b1024');
const gold = new Color('#eeb552'), bronze = new Color('#9e5827'), tarnish = new Color('#395752');
const stone = new Color('#716967'), edge = new Color('#b6a884'), slate = new Color('#454743');
const locked = '#a855f7', unlocked = '#10b981';
type Anchor = { x: number; y: number; z: number };
const anchor = ({ x: lx, y: ly }: Vec2Logical): Anchor => {
  const { x, z } = logicalToWorldXZ(lx, ly);
  return { x, y: getWalkHeight(x, z), z };
};
const braziers = CLIMAX_BRAZIERS.map(anchor);
const forks = FORK_LANTERNS.map(anchor);
const posts = RED_LANTERNS.map(anchor);

// Height, radius, finish, optional rise on the alternating roof corners.
type Course = [number, number, Color, number?];
class Metalwork extends Facets {
  origin: Anchor = { x: 0, y: 0, z: 0 };

  /** Carved profiles built in place, including lips that curl back into a vessel. */
  profile(sides: number, courses: Course[], cx = 0, cz = 0) {
    const { x, y, z } = this.origin;
    const point = (i: number, [h, r, , up = 0]: Course): Point => {
      const a = (i + .5) * tau / sides;
      return [x + cx + r * Math.sin(a), y + h + (i % 2) * up, z + cz + r * Math.cos(a)];
    };
    for (let j = 1; j < courses.length; j++) {
      const lower = courses[j - 1], upper = courses[j];
      for (let i = 0; i < sides; i++) {
        const a = point(i, lower), b = point(i + 1, lower);
        const c = point(i + 1, upper), d = point(i, upper);
        if (lower[1]) this.triangle(a, b, c, upper[2]);
        if (upper[1]) this.triangle(a, c, d, upper[2]);
      }
    }
  }

  /** Faceted bent stems for handles, brackets, lattice bars and animal feet. */
  stem(points: Point[], radius: number, finish: Color, sides = 4) {
    const { x, y, z } = this.origin;
    const path = points.map(([u, v, w]) => new Vector3(x + u, y + v, z + w));
    const axis = new Vector3(0, 0, 1);
    const begin = path[1].clone().sub(path[0]).normalize();
    if (Math.abs(axis.dot(begin)) > .88) axis.set(1, 0, 0);
    let previous: Point[] = [];
    for (let j = 0; j < path.length; j++) {
      const center = path[j];
      const dir = (path[j + 1] ?? center).clone().sub(path[j - 1] ?? center).normalize();
      const tangent = dir.clone().cross(axis).normalize();
      axis.crossVectors(tangent, dir);
      const ring: Point[] = [];
      for (let k = 0; k < sides; k++) {
        const a = tau * k / sides;
        ring.push(center.clone().addScaledVector(tangent, radius * Math.sin(a))
          .addScaledVector(axis, radius * Math.cos(a)).toArray());
      }
      if (j > 0) for (let k = 0; k < sides; k++) {
        const next = (k + 1) % sides;
        this.quad(previous[k], previous[next], ring[next], ring[k], finish);
      }
      previous = ring;
    }
  }
}

function post(body: Metalwork, shared: boolean, sign: number) {
  // The central wooden post emerges from the finial of its stone counterpart.
  // One footprint, two lanterns, no interpenetrating bases or hidden windows.
  body.profile(8, [
    ...(shared ? [[1.99, .115, lacquer]] as Course[] : [
      [0, .37, slate], [.16, .36, stone], [.23, .25, edge], [.29, .15, slate],
      [.41, .14, bronze], [.43, .102, gold],
    ] as Course[]),
    [2.19, .094, lacquer], [2.24, .125, gold], [2.3, .11, bronze],
    [2.67, .106, lacquer], [2.75, .16, bronze], [2.8, .1, gold], [2.93, 0, gold],
  ]);
  body.stem([[-.24 * sign, 2.61, 0], [.36 * sign, 2.6, 0], [.87 * sign, 2.69, 0],
    [1.07 * sign, 2.8, 0], [1.13 * sign, 2.92, 0]], .066, charcoal, 5);
  body.stem([[0, 2.25, 0], [.26 * sign, 2.49, 0], [.55 * sign, 2.62, 0]], .04, bronze);
  body.stem([[.8 * sign, 2.69, 0], [.8 * sign, 2.51, 0]], .025, gold);
}

function paperLantern() {
  const model = new Metalwork();
  // Local origin is at the hook, so the gilded cord, tassel and the lantern
  // move as a single pendulum. The octagonal ribs wrap the brightest fold.
  model.profile(8, [
    [-1.08, .058, gold], [-.84, .03, gold], [-.79, .08, vermilion],
    [-.74, .046, gold], [-.72, .17, charcoal], [-.67, .18, gold],
    [-.59, .27, vermilion], [-.46, .31, silk], [-.28, .31, silk],
    [-.16, .26, silk], [-.09, .16, vermilion], [-.05, .18, gold], [0, 0, charcoal],
  ]);
  for (let k = 0; k < 8; k++) {
    const a = (k + .5) * tau / 8;
    const rib = (h: number, r: number): Point => [r * Math.sin(a), h, r * Math.cos(a)];
    model.stem([rib(-.68, .18), rib(-.49, .314), rib(-.285, .314), rib(-.09, .17)], .018, lacquer, 3);
  }
  const material = new MeshStandardMaterial({
    vertexColors: true, emissive: '#ff6b2b', emissiveIntensity: .43, metalness: .08, roughness: .59,
  });
  // Light only the crimson paper, not the enclosing ribs or gold fittings.
  material.onBeforeCompile = shader => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <emissivemap_fragment>', `
      #include <emissivemap_fragment>
      totalEmissiveRadiance *= smoothstep(.17,.7,vColor.r - 2. * vColor.g);
    `);
  };
  material.customProgramCacheKey = () => 'wulin-paper-lamp-v1';
  const lanterns = new InstancedMesh(model.geometry(), material, posts.length);
  lanterns.instanceMatrix.setUsage(DynamicDrawUsage);
  lanterns.name = 'Đèn lồng lụa đỏ';
  lanterns.castShadow = true;
  return lanterns;
}

function stoneLamp(body: Metalwork) {
  body.profile(8, [
    [0, .52, slate], [.075, .5, stone], [.19, .27, edge], [.28, .21, slate],
    [.64, .18, stone], [.77, .39, slate], [.8, .48, edge], [.89, .43, stone], [.89, 0, slate],
  ]);
  for (const x of [-.229, .229]) for (const z of [-.229, .229]) {
    body.stem([[x, .87, z], [x, 1.36, z]], .057, slate);
  }
  body.profile(8, [
    [1.33, 0, slate], [1.33, .41, slate], [1.37, .62, slate, .095],
    [1.42, .61, edge, .105], [1.53, .31, stone], [1.68, .129, slate],
    [1.73, .16, edge], [1.81, .08, bronze], [1.97, 0, gold],
  ]);
}

function cauldron(body: Metalwork) {
  body.profile(8, [[-.085, .74, slate], [.07, .74, slate], [.15, .65, stone], [.15, 0, edge]]);
  for (let k = 0; k < 3; k++) {
    const a = tau * k / 3;
    const leg = (h: number, r: number): Point => [r * Math.sin(a), h, r * Math.cos(a)];
    body.stem([leg(.18, .59), leg(.22, .495), leg(.53, .34), leg(.74, .45)], .09, bronze, 5);
    body.stem([leg(.6, .385), leg(.68, .48), leg(.79, .53)], .045, gold);
  }
  body.profile(10, [
    [.56, 0, bronze], [.59, .33, bronze], [.72, .5, tarnish], [.87, .61, bronze],
    [.92, .62, gold], [1.05, .58, tarnish], [1.18, .505, bronze], [1.24, .63, gold],
    [1.29, .65, bronze], [1.31, .55, gold], [1.14, .43, charcoal], [1.13, 0, charcoal],
  ]);
  for (const side of [-1, 1]) {
    body.stem([[side * .53, .97, 0], [side * .76, 1.13, 0], [side * .82, 1.38, 0],
      [side * .66, 1.44, 0], [side * .55, 1.24, 0]], .06, gold, 5);
  }
}

/** Two intersecting folded veils per brazier, one flame draw for the avenue.
 * The shader consumes ordinary UVs, not instanceMatrix. The foot of every
 * veil is at local y=0 so changing the height never lifts it out of the bowl. */
function fire(clock: VfxClock) {
  const xyz: number[] = [], uv: number[] = [], triangles: number[] = [];
  braziers.forEach(({ x, z }, i) => {
    for (const angle of [.5, .5 + Math.PI / 2]) {
      const n = xyz.length / 3;
      const dx = .79 * Math.cos(angle + .19 * i), dz = .79 * Math.sin(angle + .19 * i);
      const h = 1.82 + .21 * Math.sin(i * 9.1 + angle);
      xyz.push(x - dx, 0, z - dz, x + dx, 0, z + dz, x + dx, h, z + dz, x - dx, h, z - dz);
      uv.push(0, 0, 1, 0, 1, 1, 0, 1);
      triangles.push(n, n + 1, n + 2, n, n + 2, n + 3);
    }
  });
  const model = new BufferGeometry();
  model.setAttribute('position', new Float32BufferAttribute(xyz, 3));
  model.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  model.setIndex(triangles);
  model.computeVertexNormals();
  const flames = new Mesh(model, createBrazierFlameMaterial(locked, clock));
  flames.name = 'Lửa đỉnh đồng';
  flames.position.y = PAVING_HEIGHT_M + 1.14;
  return flames;
}

/** One additive batch for camera-facing lantern glows, spill on the stone,
 * and a persistent pool of tiny rising embers. No extra lights/shadow passes. */
function makeLightPool(clock: VfxClock) {
  const center: number[] = [], info: number[] = [], uv: number[] = [], faces: number[] = [];
  function quad(x: number, y: number, z: number, radius: number, kind: number, phase = 0) {
    const n = center.length / 3;
    for (let i = 0; i < 4; i++) {
      center.push(x, y, z);
      info.push(radius, kind, phase);
    }
    uv.push(-1, -1, 1, -1, 1, 1, -1, 1);
    faces.push(n, n + 1, n + 2, n, n + 2, n + 3);
  }
  posts.forEach(({ x, y, z }, i) => {
    const side = i % 2 ? -1 : 1;
    quad(x + side * .8, y + 2.12, z, 1.31, 0);
    quad(x + side * .8, y + .013, z, 2.3, 1);
  });
  for (const { x, y, z } of forks) {
    quad(x, y + FORK_RISE + 1.1, z, 1.22, 0);
    quad(x, y + .013, z, 2.35, 1);
  }
  for (const { x, y, z } of braziers) {
    quad(x, y + 1.65, z, 1.77, 2);
    quad(x, y + .013, z, 2.95, 3);
  }
  const permanent = faces.length;
  const particles = 13;
  for (let n = 0; n < particles; n++) {
    braziers.forEach(({ x, y, z }, i) =>
      quad(x, y + 1.31, z, .047, 4, ((n * 5) % particles) / particles + i * .241));
  }

  const model = new BufferGeometry();
  model.setAttribute('position', new Float32BufferAttribute(center, 3));
  model.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  model.setAttribute('aLight', new Float32BufferAttribute(info, 3));
  model.setIndex(faces);
  const material = new ShaderMaterial({
    uniforms: { uTime: clock, uColor: { value: new Color(locked) }, uLift: { value: 1 } },
    transparent: true, depthWrite: false, blending: AdditiveBlending,
    vertexShader: /* glsl */ `
      attribute vec3 aLight;
      uniform float uTime, uLift;
      uniform vec3 uColor;
      varying vec2 vUv;
      varying vec3 vTint;
      varying float vPower;
      void main() {
        float radius = aLight.x, kind = aLight.y, phase = aLight.z;
        vec3 p = position;
        vUv = uv;
        vTint = kind < 1.5 ? vec3(1.,.41,.06) : uColor;
        vPower = .29 + .038 * sin(2.8*uTime + p.x + p.z);
        bool floorSpot = kind == 1. || kind == 3.;
        if (floorSpot) {
          p.xz += vec2(uv.x,-uv.y) * radius;
          vPower *= .6;
        } else if (kind > 3.5) {
          float age = fract(phase + uTime * (.44 + .25 * fract(phase * 3.6)));
          float a = phase * 49. + age * 2.;
          p.xz += (.19 + age * .38) * vec2(cos(a), sin(a)) + vec2(.24 * age,0.);
          p.y += age * 2.2 * uLift;
          vPower = 1. - age * age;
          radius *= (1. - .54 * age);
          vTint = 2. * vTint + vec3(.42,.3,.14);
        }
        vec4 eye = modelViewMatrix * vec4(p,1.);
        if (!floorSpot) eye.xy += uv * radius;
        gl_Position = projectionMatrix * eye;
        vPower *= 1. - smoothstep(38., 87., -eye.z);
      }`,
    fragmentShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vTint;
      varying float vPower;
      void main() {
        float falloff = max(0., 1.-dot(vUv,vUv));
        gl_FragColor = vec4(vTint, vPower * falloff * falloff * falloff);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new Mesh(model, material);
  mesh.name = 'Quầng đèn · tàn lửa';
  return {
    mesh,
    setQuality(q: QualityPresetConfig) {
      const sparks = Math.ceil(particles * q.particleMultiplier);
      model.setDrawRange(0, permanent + sparks * braziers.length * 6);
    },
  };
}

export function buildLanternsAndBraziers3D(quality: QualityPresetConfig) {
  const root = new Group();
  root.name = 'Thạch đăng · đỉnh đồng';
  const clock = createVfxClock();
  const bodyMaterial = new MeshStandardMaterial({ vertexColors: true, roughness: .61, metalness: .31 });
  const glow = makeLightPool(clock);
  const flames = fire(clock);
  const lanterns = paperLantern();
  const insert = new Metalwork();
  insert.profile(8, [[.88, .142, gold], [1.1, .208, gold], [1.34, .134, gold]]);
  const cores = new InstancedMesh(insert.geometry(), new MeshStandardMaterial({
    vertexColors: true, emissive: '#fbbf24', emissiveIntensity: 1.4,
  }), forks.length);
  cores.name = 'Tim đèn';
  const matrix = new Matrix4();
  const stone = new Metalwork();
  stoneLamp(stone);
  const pillars = new InstancedMesh(stone.geometry(), bodyMaterial, forks.length);
  pillars.name = 'Thạch đăng';
  forks.forEach(({ x, y, z }, i) => {
    matrix.makeTranslation(x, y + FORK_RISE, z);
    pillars.setMatrixAt(i, matrix);
    cores.setMatrixAt(i, matrix);
  });
  const vessel = new Metalwork();
  cauldron(vessel);
  const vases = new InstancedMesh(vessel.geometry(), bodyMaterial, braziers.length);
  vases.name = 'Đỉnh đồng';
  braziers.forEach(({ x, y, z }, i) => {
    matrix.makeRotationY(i * Math.PI);
    matrix.setPosition(x, y, z);
    vases.setMatrixAt(i, matrix);
  });
  // Mirrored brackets and the shorter center post share one static batch.
  const frames = new Metalwork();
  posts.forEach(({ x, y, z }, i) => {
    frames.origin = { x, y, z };
    post(frames, forks.some(fork => fork.x === x && fork.z === z), i % 2 ? -1 : 1);
  });
  const supports = new Mesh(frames.geometry(), bodyMaterial);
  supports.name = 'Cột đèn sơn son';
  for (const body of [supports, pillars, vases]) {
    body.castShadow = body.receiveShadow = true;
    root.add(body);
  }
  root.add(lanterns, cores, flames, glow.mesh);
  glow.setQuality(quality);

  function update(dt: number) {
    if (!Number.isFinite(dt)) return;
    clock.value += Math.min(.05, Math.max(0, dt));
    const t = clock.value;
    cores.material.emissiveIntensity = 1.35 + Math.sin(t * 2.8) * .28;
    posts.forEach(({ x, y, z }, i) => {
      const swing = Math.sin(t * 1.84 + i * 1.23) * .095 + Math.sin(t * 3.11 + i) * .031;
      matrix.makeRotationZ(swing);
      matrix.setPosition(x + (i % 2 ? -.8 : .8), y + 2.51, z);
      lanterns.setMatrixAt(i, matrix);
    });
    lanterns.instanceMatrix.needsUpdate = true;
  }
  update(0);

  function setUnlocked(open: boolean) {
    const hue = open ? unlocked : locked;
    flames.material.uniforms.uColor.value.set(hue);
    flames.scale.y = open ? 1.46 : 1;
    glow.mesh.material.uniforms.uColor.value.set(hue);
    glow.mesh.material.uniforms.uLift.value = flames.scale.y;
  }
  return { root, update, setUnlocked, setQuality: glow.setQuality };
}
