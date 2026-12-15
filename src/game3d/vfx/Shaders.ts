import {
  AdditiveBlending, BackSide, Color, DoubleSide, MeshStandardMaterial, NormalBlending,
  ShaderMaterial, Vector3, type ColorRepresentation, type MeshStandardMaterialParameters,
} from 'three';

/** Pass a single clock to all effects of one scene. Advance once per clamped simulation step. */
export interface VfxClock { value: number }
export const createVfxClock = (): VfxClock => ({ value: 0 });

// In a linear render target both chunks are identity; on a direct render they
// perform the same tone mapping and display conversion as the composer.
const output = /* glsl */ `
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
`;
const noise = /* glsl */ `
  float hash21(vec2 p) {
    vec3 q = fract(p.xyx * vec3(.1031, .1030, .0973));
    q += dot(q, q.yzx + 33.33);
    return fract((q.x + q.y) * q.z);
  }
  float noise2(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f*f*(3.0 - 2.0*f);
    return mix(mix(hash21(i), hash21(i+vec2(1,0)), f.x),
               mix(hash21(i+vec2(0,1)), hash21(i+vec2(1,1)), f.x), f.y);
  }
`;

export interface WindOptions extends MeshStandardMaterialParameters {
  speed?: number;
  strength?: number;
  uTime?: VfxClock;
}

/** Anchor at local y=0. Use an instance's world offset for spatially coherent gusts. */
export function createWindFoliageMaterial(options: WindOptions = {}): MeshStandardMaterial {
  const { speed = 1.45, strength = .018, uTime = createVfxClock(), ...surface } = options;
  const material = new MeshStandardMaterial({ roughness: .86, ...surface });
  material.userData.uTime = uTime;
  material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, { uTime, uSpeed: { value: speed }, uStrength: { value: strength } });
    shader.vertexShader = 'uniform float uTime, uSpeed, uStrength;\n' + shader.vertexShader.replace(
      '#include <begin_vertex>', /* glsl */ `
      #include <begin_vertex>
      vec4 windPoint = vec4(position, 1.0);
      #ifdef USE_INSTANCING
        windPoint = instanceMatrix * windPoint;
      #endif
      vec3 windWorld = (modelMatrix * windPoint).xyz;
      float phase = uTime * uSpeed + dot(windWorld.xz, vec2(.4, .3));
      float sway = pow(max(0.0, position.y), 1.6) * uStrength;
      transformed.xz += sway * vec2(sin(phase), .4 * sin(phase * 1.3 + .75));
    `);
  };
  material.customProgramCacheKey = () => 'wulin-wind-v1';
  return material;
}

function effect(name: string, color: ColorRepresentation, uTime: VfxClock, fragment: string) {
  const mat = new ShaderMaterial({
    name,
    uniforms: { uTime, uColor: { value: new Color(color) }, uOpacity: { value: 1 } },
    transparent: true, side: DoubleSide, depthWrite: false, blending: AdditiveBlending,
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vNormalV, vView;
      void main() {
        vUv = uv;
        vNormalV = normalMatrix * normal;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vView = -mv.xyz;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vNormalV, vView;
      uniform float uTime, uOpacity;
      uniform vec3 uColor;
      ${fragment}
    `,
  });
  mat.forceSinglePass = true;
  return mat;
}

/** A plane standing on its lower UV edge. The foot stays still while the plume folds in the wind. */
export function createBrazierFlameMaterial(color: ColorRepresentation = '#a855f7', time = createVfxClock()) {
  return effect('Lửa thiêng', color, time, /* glsl */ `
    ${noise}
    void main() {
      vec2 p = vec2(vUv.x * 2.0 - 1.0, vUv.y);
      float t = uTime * 2.2;
      float curl = noise2(vec2(p.x * 2.3, p.y * 3.5 - t));
      float tongue = noise2(vec2(p.x * 5.5 + curl, p.y * 4.0 - t * 1.5));
      p.x += p.y * (.14 * sin(5.5 * p.y - t) + .36 * (curl - .5));
      float width = (.37 + .28 * sin(3.14159 * sqrt(p.y))) * (1.0-p.y);
      float field = width - abs(p.x) + (.13*curl + .28*tongue - .21) * p.y;
      float veil = smoothstep(-.31, .08, field);
      float core = smoothstep(.11, .46, field) * (1.0-p.y);
      float alpha = veil * smoothstep(.0, .08, p.y) * (1.0 - smoothstep(.68, 1.0, p.y));
      vec3 light = uColor * (.60 + 1.9 * veil) + vec3(1.65, 1.28, .73) * core;
      // Direct rendering adds in display space. Keep the fringe chromatic
      // even against a bright sky; the composer adds in HDR instead.
      #ifdef TONE_MAPPING
        light = uColor*uColor*(.45+.35*veil) + vec3(.92,.65,.46)*core*core;
        alpha *= .78;
      #endif
      gl_FragColor = vec4(light, alpha * uOpacity);
      ${output}
    }`);
}

export function createBossBarrierMaterial(unlocked = false, time = createVfxClock()) {
  const mat = effect('Kết giới', '#b249ff', time, /* glsl */ `
    uniform float uDissolve;
    ${noise}
    void main() {
      vec2 p = vUv - .5;
      vec2 tiling = vec2(1.73205, 1.0);
      vec2 cellA = mod(p*vec2(15.0,11.0), tiling)-tiling*.5;
      vec2 cellB = mod(p*vec2(15.0,11.0)+tiling*.5, tiling)-tiling*.5;
      vec2 cell = abs(dot(cellA,cellA) < dot(cellB,cellB) ? cellA : cellB);
      float d = .50 - max(dot(cell, vec2(.866025,.50)), cell.y);
      float wire = 1.0 - smoothstep(.008, .033+fwidth(d), d);
      float rim = 1.0 - abs(dot(normalize(vNormalV), normalize(vView)));
      float wave = .5 + .5 * sin(32.0*length(p) - 4.0*uTime);
      float band = fract(p.y*3.0 - .46*uTime + .18*sin(p.x*14.0));
      float rune = smoothstep(.78, 1.0, band) * smoothstep(.15,.65,abs(sin(p.x*74.0)));
      float front = noise2(p*8.0)*.42 + (.5 + p.y)*.58 - uDissolve*1.16;
      float mask = smoothstep(-.13, .0, front);
      float edge = 1.0 - smoothstep(.0,.11,abs(front));
      vec3 glow = mix(uColor, vec3(1.0, .045,.32), wave*.48);
      vec3 rgb = glow * (.42 + wire + wave*.3 + rim*rim + rune) + edge*vec3(.73,1.5,1.15);
      gl_FragColor = vec4(rgb, mask * clamp(.30 + .52*wire + .28*rune + rim*rim + edge, .0, 1.0) * uOpacity);
      ${output}
    }`);
  mat.uniforms.uDissolve = { value: unlocked ? 1 : 0 };
  return mat;
}

/** Full UV square (PlaneGeometry or CircleGeometry); lotus seal with a counter-rotating sun drum. */
export function createGroundAuraMaterial(color: ColorRepresentation = '#f5c365', time = createVfxClock()) {
  return effect('Ấn hoa sen', color, time, /* glsl */ `
    float stroke(float d, float w) {
      return 1.0-smoothstep(w, w + max(.002, fwidth(d)), abs(d));
    }
    void main() {
      vec2 p = vUv*2.0 - 1.0;
      float r = length(p);
      float a = atan(p.y, p.x + .00001);
      float petal = .30 + .34 * abs(cos(a*4.0 - uTime*.50));
      float lotus = stroke(r - petal, .008) * smoothstep(.28,.46,r);
      float circles = stroke(r-.72,.009) + stroke(r-.88,.014) + .5*stroke(r-.925,.004);
      float mark = abs(fract((a + uTime*.21)*3.819719)-.5);
      float diamonds = stroke(abs(r-.8) + .18*mark-.044, .005);
      float pulse = .82 + .18*sin(uTime*2.2);
      float glow = .26 * exp(-48.0*(r-.78)*(r-.78)) + .10*(1.0-smoothstep(.0,.65,r));
      float power = (circles + .8*diamonds + .55*lotus + glow) * pulse;
      vec3 pigment = 1.3*uColor + vec3(.21,.15,.05)*diamonds;
      #ifdef TONE_MAPPING
        pigment *= uColor * .68;
        power *= .88;
      #endif
      gl_FragColor = vec4(pigment,
        clamp(power,0.0,1.0) * uOpacity * (1.0-smoothstep(.94,1.0,r)));
      ${output}
    }`);
}

/** A quiet pond surface; two scales of drifting capillary ripples need no reflection pass. */
export function createWaterMaterial(color: ColorRepresentation = '#267c83', time = createVfxClock()) {
  const mat = effect('Mặt hồ', color, time, /* glsl */ `
    ${noise}
    void main() {
      vec2 p = vUv * vec2(8., 19.);
      float n = noise2(p + vec2(.22,-.15)*uTime);
      float wave = noise2(p * vec2(1.7,3.3) + vec2(n*2.0, .33*uTime));
      float silver = smoothstep(.75,.98,wave) * (.48+.5*n);
      float fresnel = 1.0-abs(dot(normalize(vNormalV),normalize(vView)));
      gl_FragColor = vec4(uColor*(.72+.42*n) + vec3(.58,.85,.88)*(silver+.33*fresnel*fresnel), .87*uOpacity);
      ${output}
    }`);
  mat.blending = NormalBlending;
  return mat;
}

export function createSkyDomeMaterial(
  top: ColorRepresentation, horizon: ColorRepresentation, bottom: ColorRepresentation,
  sunDir: Vector3 | readonly [number, number, number], uTime = createVfxClock(),
) {
  const dir = sunDir instanceof Vector3 ? sunDir.clone() : new Vector3(...sunDir);
  if (dir.lengthSq() < .0001) dir.set(.45,.52,-.71);
  return new ShaderMaterial({
    name: 'Mây ngàn', side: BackSide, depthWrite: false,
    uniforms: {
      uTime, uTop: { value: new Color(top) }, uHorizon: { value: new Color(horizon) },
      uBottom: { value: new Color(bottom) }, uSunDir: { value: dir.normalize() },
      uSunColor: { value: new Color('#fff2c7') },
    },
    vertexShader: /* glsl */ `
      varying vec3 vRay;
      void main() {
        vRay = mat3(modelMatrix)*position;
        vec4 clip = projectionMatrix * vec4(mat3(viewMatrix) * vRay, 1.0);
        gl_Position = clip.xyww;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uTop, uHorizon, uBottom, uSunDir, uSunColor;
      uniform float uTime;
      varying vec3 vRay;
      ${noise}
      void main() {
        vec3 ray = normalize(vRay);
        float above = pow(max(ray.y,0.0), .55);
        vec3 sky = mix(uBottom, uHorizon, smoothstep(-.4, .0, ray.y));
        sky = mix(sky, uTop, above);
        float c = clamp(dot(ray,uSunDir),.0,1.0);
        float disc = smoothstep(.9982,.99885,c);
        sky += uSunColor*(disc*2.7 + .48*pow(c,28.0) + .55*pow(c,200.0));
        vec2 p = ray.xz / (.24+max(.0,ray.y)) * vec2(1.8,3.2) + vec2(uTime*.029, .0);
        float wisps = noise2(p) + .34*noise2(p*2.35 + uTime*.021);
        float cloud = smoothstep(.63, 1.17, wisps)*smoothstep(.0,.13,ray.y);
        sky = mix(sky, .7*uHorizon+.3*uSunColor, cloud*.52);
        gl_FragColor = vec4(sky, 1.0);
        ${output}
      }`,
  });
}
