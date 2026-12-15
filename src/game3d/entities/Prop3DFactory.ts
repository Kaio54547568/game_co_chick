import {
  BufferGeometry, Color, CylinderGeometry, DoubleSide, Float32BufferAttribute, Group, Mesh,
  MeshBasicMaterial, MeshStandardMaterial, OctahedronGeometry, PlaneGeometry, RingGeometry,
  SphereGeometry, Vector3, type Camera,
} from 'three';
import type { LevelPropConfig } from '../../game/levels/levelConfig';
import type { PropCategory } from '../../types/game';
import { logicalToWorldXZ } from '../core/CoordinateMapper';
import type { ResourceTracker } from '../core/ResourceTracker';
import { getWalkHeight, PAVING_HEIGHT_M } from '../physics/TerrainHeight';
import { createGroundAuraMaterial, createVfxClock } from '../vfx/Shaders';
import { TextureCache3D } from '../vfx/TextureCache3D';

export interface Prop3D {
  readonly root: Group;
  readonly ready: Promise<void>;
  update(dt: number, camera?: Camera): void;
  setCompleted(completed: boolean): void;
}

const STONE = '#73695e', SLATE = '#393f49', BRONZE = '#b86c33';
const GOLD = '#f8c567', WOOD = '#702e23', LACQUER = '#341d22';
const GEM: Record<PropCategory, string> = {
  vocab_discovery: '#27e5a9', reading_clue: '#67cdff', listening_clue: '#49edef',
  dialogue: '#ffb652', quest_clue: '#bf98fa', decoration: '#d66941',
};
const TAU = Math.PI * 2;
const DISCOVERY = '#05b283';

/** Bake each rigid assembly to a single faceted mesh, not a draw per ornament.
 * The primitives are CPU templates only; release each one as soon as copied. */
class Carving {
  private readonly positions: number[] = [];
  private readonly colors: number[] = [];

  inlay(shape: BufferGeometry, hex: string, x = 0, y = 0, z = 0) {
    const p = shape.getAttribute('position');
    const color = new Color(hex);
    const index = shape.index;
    for (let i = 0; i < (index?.count ?? p.count); i++) {
      const j = index ? index.getX(i) : i;
      this.positions.push(p.getX(j) + x, p.getY(j) + y, p.getZ(j) + z);
      this.colors.push(color.r, color.g, color.b);
    }
    shape.dispose();
  }

  drum(bottom: number, top: number, low: number, high: number, color: string, x = 0, z = 0, sides = 8) {
    this.inlay(new CylinderGeometry(top, bottom, high - low, sides, 1, false, Math.PI / sides),
      color, x, (low + high) / 2, z);
  }

  finish() {
    const mesh = new BufferGeometry();
    mesh.setAttribute('position', new Float32BufferAttribute(this.positions, 3));
    mesh.setAttribute('color', new Float32BufferAttribute(this.colors, 3));
    mesh.computeVertexNormals();
    return mesh;
  }
}

function pedestal(category: PropCategory) {
  const base = new Carving();
  const gem = GEM[category];
  base.drum(.64, .59, -.03, .11, SLATE);
  base.drum(.59, .51, .11, .17, STONE);
  base.drum(.51, .5, .17, .22, BRONZE);

  switch (category) {
    case 'vocab_discovery':
      // A lotus bowl opening around a jade core and an amber lip.
      base.drum(.44, .32, .22, .49, '#135758');
      base.drum(.32, .41, .49, .72, gem);
      for (let i = 0; i < 8; i++) {
        const a = i * TAU / 8;
        base.inlay(new OctahedronGeometry(1).scale(.125, .285, .095).rotateX(.48).rotateY(a),
          i % 2 ? '#087c63' : '#4fb480', .39 * Math.sin(a), .51, .39 * Math.cos(a));
      }
      base.drum(.46, .61, .72, .83, '#ff9d38');
      base.drum(.61, .56, .83, .9, GOLD);
      break;
    case 'reading_clue':
      // A stone bookrest with capped ivory scrolls and a blue seal.
      base.drum(.38, .34, .22, .68, STONE);
      base.drum(.34, .52, .68, .77, SLATE);
      base.drum(.52, .57, .77, .88, gem);
      for (const side of [-1, 1]) {
        const x = side * .44;
        base.drum(.122, .122, .21, .77, '#ffebbe', x, .08);
        base.drum(.135, .135, .41, .49, WOOD, x, .08);
        base.drum(.095, .095, .77, .98, BRONZE, x, .08);
        base.inlay(new OctahedronGeometry(.106), gem, x, .99, .08);
      }
      base.inlay(new OctahedronGeometry(1).scale(.135, .195, .09), gem, 0, .46, .35);
      break;
    case 'listening_clue':
      // Twin arches and a suspended flared bronze bell.
      for (const x of [-.426, .426]) base.drum(.069, .045, .22, .87, WOOD, x);
      base.drum(.55, .5, .8, .9, GOLD);
      base.drum(.19, .09, .66, .8, BRONZE);
      base.drum(.23, .19, .41, .66, '#d48a36');
      base.drum(.3, .23, .34, .41, GOLD);
      base.inlay(new OctahedronGeometry(.085), gem, 0, .31, 0);
      break;
    case 'dialogue':
      // A lacquer tea table, lidded teapot, and two celadon cups.
      for (const x of [-.27, .27]) {
        for (const z of [-.24, .24]) base.drum(.079, .063, .22, .59, LACQUER, x, z, 5);
        base.drum(.058, .11, .69, .812, '#b8e3ce', x, .16);
        base.drum(.105, .105, .81, .816, '#ad582a', x, .16);
      }
      base.drum(.51, .59, .57, .65, WOOD);
      base.drum(.59, .59, .65, .694, GOLD);
      base.inlay(new SphereGeometry(.16, 8, 5).scale(1, .8, 1), '#4f988d', 0, .79, -.13);
      base.inlay(new CylinderGeometry(.034, .063, .213, 6).rotateZ(-.9), '#7ed0b4', .168, .847, -.13);
      base.drum(.12, .056, .894, .94, BRONZE, 0, -.13);
      break;
    case 'quest_clue':
      base.drum(.44, .32, .22, .68, STONE);
      base.drum(.32, .59, .68, .79, BRONZE);
      base.drum(.59, .59, .79, .855, SLATE);
      base.inlay(new RingGeometry(.43, .53, 16).rotateX(-Math.PI / 2), GOLD, 0, .86);
      for (let i = 0; i < 8; i++) {
        const a = i * TAU / 8;
        base.inlay(new OctahedronGeometry(1).scale(.04, .035, .105).rotateY(a),
          i % 2 ? GOLD : gem, .405 * Math.sin(a), .88, .405 * Math.cos(a));
      }
      break;
    case 'decoration':
      for (const side of [-1, 1]) base.drum(.1, .08, .2, .68, WOOD, side * .31);
      base.drum(.48, .68, .51, .64, LACQUER);
  }
  return base.finish();
}

function frameGeometry(gem: string) {
  const frame = new Carving();
  // Round wooden battens, gilded inner fillets and jade corner clasps.
  for (const side of [-1, 1]) {
    frame.inlay(new CylinderGeometry(.052, .052, 1.91, 6), LACQUER, .894 * side);
    frame.inlay(new CylinderGeometry(.064, .064, 2.05, 6).rotateZ(Math.PI / 2), WOOD, 0, .894 * side);
    frame.inlay(new CylinderGeometry(.018, .018, 1.71, 4), GOLD, .844 * side);
    frame.inlay(new CylinderGeometry(.018, .018, 1.71, 4).rotateZ(Math.PI / 2), GOLD, 0, .844 * side);
    for (const y of [-.894, .894]) {
      const sign = Math.sign(y);
      frame.inlay(new CylinderGeometry(.022, .022, .28, 4).rotateZ(side * sign * Math.PI / 4),
        GOLD, .799 * side, .799 * sign, .032);
      frame.inlay(new OctahedronGeometry(.134), GOLD, .894 * side, y);
      frame.inlay(new OctahedronGeometry(1).scale(.067, .067, .166), gem, .894 * side, y);
    }
    // Silk knots and a pair of short tassels sit outside the picture.
    frame.inlay(new CylinderGeometry(.015, .015, .128, 4), GOLD, .978 * side, -.974);
    frame.inlay(new OctahedronGeometry(.052), gem, .978 * side, -1.05);
    frame.inlay(new CylinderGeometry(.057, .019, .157, 5), WOOD, .978 * side, -1.151);
  }
  frame.inlay(new OctahedronGeometry(1).scale(.167, .163, .101), gem, 0, .946);
  return frame.finish();
}

function motesGeometry(category: PropCategory) {
  const motes = new Carving();
  for (let i = 0; i < 11; i++) {
    const a = i * TAU / 11;
    const s = i % 3 === 0 ? .055 : .032;
    motes.inlay(new OctahedronGeometry(s).scale(1, 1.5, 1),
      i % 2 ? '#fff5c4' : GEM[category], 1.04 * Math.cos(a), 1.52 + .46 * Math.sin(2 * a), 1.04 * Math.sin(a));
  }
  if (category === 'quest_clue') {
    for (const sign of [1, -1]) {
      motes.inlay(new OctahedronGeometry(1).scale(.066, .032, .183), sign > 0 ? '#ff4b2a' : '#c7f8ff',
        0, .917, sign * .157);
    }
  } else if (category === 'listening_clue') {
    for (const r of [.67, .85]) {
      motes.inlay(new RingGeometry(r, r + .014, 24).rotateX(-Math.PI / 2 + .135), GEM[category], 0, r - .19);
    }
  }
  return motes.finish();
}

/** Scope to one level. The caller owns the texture cache and the level tracker;
 * the interaction layer owns prompts, ray targets and curriculum completion. */
export class Prop3DFactory {
  private readonly cache?: TextureCache3D;

  constructor(private readonly tracker: ResourceTracker, cache?: TextureCache3D) {
    this.cache = cache ?? (typeof document === 'undefined' ? undefined : tracker.track(new TextureCache3D()));
  }

  create(prop: LevelPropConfig): Prop3D {
    const category = prop.category ?? 'vocab_discovery';
    const interactive = category !== 'decoration';
    const { x, z } = logicalToWorldXZ(prop.x, prop.y);
    const y = getWalkHeight(x, z);
    const root = new Group();
    root.position.set(x, y, z);
    root.name = 'Cổ vật · ' + prop.name;
    root.userData.propId = prop.id;
    root.userData.category = category;
    if (interactive) root.userData.interactiveZoneId = 'prop_' + prop.id;
    const surface = new MeshStandardMaterial({ vertexColors: true, roughness: .65, metalness: .16 });
    const altar = new Mesh(pedestal(category), surface);
    altar.name = 'Bệ thờ';
    altar.castShadow = altar.receiveShadow = true;
    root.add(altar);

    const display = new Group();
    display.position.y = interactive ? 2.08 : 1.59;
    const frame = new Mesh(frameGeometry(GEM[category]), surface);
    frame.castShadow = frame.receiveShadow = true;
    display.add(frame);
    const art = new Mesh(new PlaneGeometry(1.8, 1.8), new MeshBasicMaterial({
      alphaTest: .25, side: DoubleSide, toneMapped: false,
    }));
    art.name = prop.path;
    art.visible = false;
    display.add(art);
    root.add(display);
    const ready = this.cache?.load(prop.path, 'unit').then(map => {
      if (!map || !display.parent) return;
      art.material.map = map;
      art.material.needsUpdate = true;
      art.visible = true;
    }) ?? Promise.resolve();

    const clock = createVfxClock();
    const aura = interactive ? createGroundAuraMaterial(DISCOVERY, clock) : null;
    const orbit = interactive ? new Mesh(motesGeometry(category), new MeshBasicMaterial({
      vertexColors: true, side: DoubleSide, toneMapped: false,
    })) : null;
    if (aura && orbit) {
      aura.uniforms.uOpacity.value = .75;
      const seal = new Mesh(new PlaneGeometry(2.83, 2.83).rotateX(-Math.PI / 2), aura);
      // The eastern shrine stands half a metre off a raised avenue: clear both surfaces.
      seal.position.y = Math.max(y, PAVING_HEIGHT_M) - y + .021;
      seal.name = 'Ấn khám phá';
      orbit.name = 'Linh khí';
      root.add(seal, orbit);
    }
    this.tracker.track(root);
    const eye = new Vector3();
    const phase = (x + z) * .53;
    return {
      root, ready,
      setCompleted(completed) {
        if (!aura || !orbit) return;
        root.userData.completed = completed;
        aura.uniforms.uColor.value.set(completed ? '#e0ae5e' : DISCOVERY);
        aura.uniforms.uOpacity.value = completed ? .48 : .75;
        orbit.material.color.set(completed ? '#f5c489' : '#ffffff');
      },
      update(dt, camera) {
        if (!orbit) return;
        if (Number.isFinite(dt)) clock.value += Math.min(.05, Math.max(0, dt));
        const t = clock.value;
        display.position.y = 2.08 + .14 * Math.sin(2 * t + phase);
        orbit.rotation.y = phase + t * (root.userData.completed ? .37 : .87);
        if (camera) {
          camera.getWorldPosition(eye);
          const dx = eye.x - x, dz = eye.z - z;
          display.rotation.order = 'YXZ';
          display.rotation.y = Math.atan2(dx, dz);
          display.rotation.x = -Math.min(.88, Math.max(0, Math.atan2(eye.y - y - display.position.y, Math.hypot(dx, dz))));
        } else {
          display.rotation.y = .19 * Math.sin(.73 * t + phase);
        }
      },
    };
  }
}
