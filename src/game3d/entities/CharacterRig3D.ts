import {
  Bone, CircleGeometry, Float32BufferAttribute, Group, Mesh, MeshBasicMaterial, MeshStandardMaterial,
  Skeleton, SkinnedMesh, Sphere, Vector3, type BufferGeometry, type Object3D,
} from 'three';
import type { EquipmentState, Gender } from '../../types/game';
import { ResourceTracker } from '../core/ResourceTracker';
import type { Disposable, QualityLevel, QualityPresetConfig, RigAnimationState } from '../types';
import { EquipmentVisuals3D, LacquerBatch } from './EquipmentVisuals3D';
import { RigAnimator3D } from './RigAnimator3D';

export interface RigPalette {
  robe: string;
  inner: string;
  accent: string;
  gold: string;
  hair: string;
  skin: string;
}

export interface CharacterRigOptions {
  gender?: Gender;
  palette?: Partial<RigPalette>;
  hair?: 'topknot' | 'twin' | 'cap' | 'plain';
  quality?: QualityLevel | QualityPresetConfig;
  equipment?: EquipmentState;
  combat?: boolean;
}

const colors: Record<Gender, RigPalette> = {
  male: { robe: '#1e3a4c', inner: '#f0e6d2', accent: '#10b981', gold: '#e6b349', skin: '#f4be92', hair: '#231e31' },
  female: { robe: '#b91c1c', inner: '#fdf2e9', accent: '#59caa0', gold: '#f59e0b', skin: '#ffcfad', hair: '#29182e' },
};

function contactShadow() {
  const disk = new CircleGeometry(.62, 16).rotateX(-Math.PI/2);
  const rgba: number[] = [];
  for (let i = 0; i < disk.getAttribute('position').count; i++) {
    rgba.push(.017, .01, .029, i ? 0 : 1);
  }
  disk.setAttribute('color', new Float32BufferAttribute(rgba, 4));
  const shadow = new Mesh(disk, new MeshBasicMaterial({
    vertexColors: true, transparent: true, depthWrite: false, opacity: .56,
    polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
  }));
  shadow.name = 'blobShadow';
  shadow.position.y = .02;
  shadow.scale.z = .74;
  return shadow;
}

/**
 * Local +Z is forward; ground contact is y=0. One draw for every fitted
 * surface. The bones remain ordinary Object3D anchors for stage decorations.
 * Track the assembled root OR call dispose(), not both.
 */
export class CharacterRig3D implements Disposable {
  readonly root = new Group();
  private readonly tracker = new ResourceTracker();
  private readonly bones: Bone[] = [];
  readonly blobShadow = contactShadow();
  readonly hips = this.joint(this.root, 'hips', 0,.95,0);
  readonly robeSkirt = this.joint(this.hips, 'robeSkirt');
  readonly sashTail = this.joint(this.hips, 'sashTail', -.21,.165,-.144);
  readonly sashTip = this.joint(this.sashTail, 'sashTip', -.061,-.34,-.095);
  readonly leftLeg = this.joint(this.hips, 'leftLeg', -.158,0,0);
  readonly rightLeg = this.joint(this.hips, 'rightLeg', .158,0,0);
  readonly leftKnee = this.joint(this.leftLeg, 'leftKnee', 0,-.44,0);
  readonly rightKnee = this.joint(this.rightLeg, 'rightKnee', 0,-.44,0);
  readonly leftFoot = this.joint(this.leftKnee, 'leftFoot', 0,-.408,0);
  readonly rightFoot = this.joint(this.rightKnee, 'rightFoot', 0,-.408,0);
  readonly torso = this.joint(this.hips, 'torso', 0,.1,0);
  readonly headGroup = this.joint(this.torso, 'headGroup', 0,.74,0);
  readonly hairGroup = this.joint(this.headGroup, 'hairGroup');
  readonly hatOptional = this.socket(this.headGroup, 'hatOptional', 0,.169,0);
  readonly leftShoulder = this.joint(this.torso, 'leftShoulder', -.328,.465,0);
  readonly rightShoulder = this.joint(this.torso, 'rightShoulder', .328,.465,0);
  readonly leftForearm = this.joint(this.leftShoulder, 'leftForearm', 0,-.296,0);
  readonly rightForearm = this.joint(this.rightShoulder, 'rightForearm', 0,-.296,0);
  readonly leftHandSocket = this.socket(this.leftForearm, 'leftHandSocket', 0,-.31,0);
  readonly rightHandSocket = this.socket(this.rightForearm, 'rightHandSocket', 0,-.31,0);
  readonly backSocket = this.socket(this.torso, 'backSocket', 0,.24,-.19);
  readonly waistSocket = this.socket(this.torso, 'waistSocket', -.166,.105,.213);
  readonly orbitSocket = this.socket(this.torso, 'orbitSocket', 0,.63,0);
  readonly body: SkinnedMesh<BufferGeometry, MeshStandardMaterial>;
  readonly equipment: EquipmentVisuals3D;
  readonly animator: RigAnimator3D;
  private disposed = false;

  constructor(options: CharacterRigOptions = {}) {
    const gender = options.gender ?? 'male';
    const palette = { ...colors[gender], ...options.palette };
    this.root.name = 'CharacterRig3D';
    this.root.updateMatrixWorld(true);
    const batch = new LacquerBatch(this.bones);
    tailor(batch, this, palette, gender === 'female');
    portrait(batch, this, palette, gender === 'female', options.hair ?? (gender === 'female' ? 'twin' : 'topknot'));
    this.body = new SkinnedMesh(batch.finish(), new MeshStandardMaterial({
      name: 'Gấm lụa', vertexColors: true, roughness: .68, metalness: .045, emissiveIntensity: 0,
    }));
    this.body.name = 'Võ phục';
    this.body.bind(new Skeleton(this.bones));
    // Include airborne attacks. Avoid calculating all deformed vertices on
    // first render or inadvertently culling the hero half way through a leap.
    this.body.boundingSphere = new Sphere(new Vector3(0,1.28,0), 2.04);
    this.root.add(this.body, this.blobShadow);
    this.tracker.track(this.root);
    this.equipment = new EquipmentVisuals3D(this, this.tracker, options.combat);
    this.animator = new RigAnimator3D(this, options.combat);
    this.setQuality(options.quality ?? 'high');
    if (options.equipment) this.setEquipment(options.equipment);
  }

  private joint(parent: Object3D, name: string, x = 0, y = 0, z = 0) {
    const bone = new Bone();
    bone.position.set(x,y,z);
    bone.name = name;
    parent.add(bone);
    this.bones.push(bone);
    return bone;
  }

  private socket(parent: Object3D, name: string, x: number, y: number, z: number) {
    const group = new Group();
    group.position.set(x,y,z);
    group.name = name;
    parent.add(group);
    return group;
  }

  setEquipment(state: EquipmentState): void {
    if (!this.disposed) this.equipment.setEquipment(state);
  }

  setCombat(active: boolean): void {
    this.equipment.setCombat(active);
    this.animator.combat = active;
  }

  setQuality(quality: QualityLevel | QualityPresetConfig): void {
    const level = typeof quality === 'string' ? quality : quality.level;
    this.body.castShadow = this.body.receiveShadow =
      typeof quality === 'string' ? quality !== 'low' : quality.shadowsEnabled;
    const geometry = this.body.geometry;
    geometry.setDrawRange(0, geometry.userData.indexCounts[level]);
    this.equipment.setQuality(level);
  }

  setAnimation(state: RigAnimationState, restart = false): void {
    this.animator.setState(state, restart);
  }

  update(dt: number): void {
    if (this.disposed || !Number.isFinite(dt) || dt <= 0) return;
    dt = Math.min(dt,.05);
    this.animator.update(dt);
    this.equipment.update(dt, this.animator.aura);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.tracker.disposeAll();
  }
}

function tailor(a: LacquerBatch, r: CharacterRig3D, p: RigPalette, feminine: boolean) {
  const { robe, inner, accent, gold, skin } = p;
  const leather = '#302338', ink = '#1c192e';
  const silk = feminine ? inner : accent;
  const w = feminine ? .202 : .223;
  a.attach(r.torso)
    .loft(robe, [[-.061,.251,.165], [.102,w,.146], [.39,.292,.176], [.46,.334,.151], [.523,.145,.105], [.53,0]], 10)
    .loft(skin, [[.48,.103], [.633,.083]], 8)
    .loft(inner, [[.312,0,0,0,.179], [.456,.169,.09,0,.106], [.53,.121,.104,0,.055], [.53,0]], 8)
    .loft(accent, [[-.008,.258,.2], [.109,.246,.173]], 10)
    .loft(gold, [[.093,.25,.178], [.117,.25,.178]], 10)
    .loft(gold, [[-.017,.261,.205], [.004,.261,.205]], 10)
    .gem(gold, [0,.048,.19], .093,.075,.04,4)
    .gem('#105647', [0,.048,.215], .048,.044,.028,4)
    .detail('medium')
    .gem(gold, [-.073,.228,.19], .031,.043,.017)
    .gem(accent, [-.073,.228,.204], .017,.024,.01)
    .detail('low');
  // The higher collar overlaps the other flap, as in a giao lĩnh tunic.
  for (const side of [-1,1]) {
    const d = side > 0 ? .014 : 0;
    a.stroke(silk, [side*.137,.506,.108+d],
      side > 0 ? [-.142,.122,.131] : [.007,.301,.16], .054,.041,6)
      .stroke(gold, [side*.17,.50,.135+d],
        side > 0 ? [-.115,.112,.168] : [-.029,.253,.195], .012,.009,4)
      .detail('medium')
      .stroke(inner, [side*.11,.521,.134+d], [0,.318,.204+d], .014,.009,4)
      .stroke(gold, [0,.5,-.12], [side*.215,.408,-.138], .009,.016,4)
      .detail('low');
  }

  // Flared split robe follows each thigh; the longer back and front flaps
  // have their own pivot to float out behind the runner.
  a.attach(r.robeSkirt)
    .loft(robe, [[-.291,.318,.214], [-.123,.302,.212], [.102,.248,.166]], 12,.072)
    .loft(robe, [[-.636,.275,.049,0,-.241], [-.18,.328,.093,0,-.154], [.094,.216,.068,0,-.103]], 8)
    .loft(gold, [[-.645,.281,.05,0,-.244], [-.62,.288,.051,0,-.241]], 8)
    .loft(silk, [[-.522,0,0,0,.218], [-.409,.141,.034,0,.221], [.094,.107,.035,0,.163]], 6)
    .gem(gold, [0,-.368,.251], .028,.056,.011,4);
  for (const side of [-1,1]) {
    a.attach(r.robeSkirt).detail('medium').stroke(gold, [side*.09,.094,.182], [side*.123,-.4,.235], .009,.013,4)
      .stroke(gold, [side*.123,-.4,.235], [0,-.525,.222], .013,.01,4)
      .detail('high');
    for (let i = 0; i < 3; i++) {
      const x = side*(.031+i*.031);
      a.stroke(gold, [0,-.398,.253], [x,-.246-i*.042,.249-i*.008], .012,.002,4);
    }
    a.detail('low').attach(side < 0 ? r.leftLeg : r.rightLeg)
      .loft(ink, [[-.502,.081,.093], [-.316,.115,.139], [.023,.12,.153]], 6)
      .loft(robe, [[-.474,.191,.196,side*.034,-.035], [.084,.128,.159]], 8,.068)
      .loft(gold, [[-.481,.192,.2,side*.034,-.035], [-.457,.191,.2,side*.033,-.034]], 8,.068)
      .detail('medium')
      .loft(silk, [[-.44,.19,.199,side*.033,-.032], [-.397,.181,.194,side*.032,-.03]], 8,.065)
      .detail('low').attach(side < 0 ? r.leftKnee : r.rightKnee)
      .loft(leather, [[-.423,.084,.098], [-.176,.097,.108], [.033,.108,.127], [.063,0]], 7)
      .loft(gold, [[-.135,.102,.119], [-.111,.11,.125]], 7)
      .attach(side < 0 ? r.leftFoot : r.rightFoot)
      .loft(ink, [[-.102,0,0,0,.053], [-.098,.109,.186,0,.058], [-.024,.113,.193,0,.061],
        [.034,.085,.117,0,.011],[.053,0]], 8)
      .detail('medium')
      .loft(gold, [[-.079,.113,.192,0,.058], [-.065,.114,.195,0,.062]],8)
      .gem(gold, [0,-.015,.219], .029,.038,.033,4);

    a.detail('low').attach(side < 0 ? r.leftShoulder : r.rightShoulder)
      .loft(robe, [[-.329,.133,.147], [-.084,.118,.15], [.031,.119,.136], [.055,0]], 8)
      .loft(silk, [[-.087,.135,.161], [.012,.151,.173], [.069,.125,.126], [.107,0]], 8)
      .loft(gold, [[-.097,.139,.164],[-.076,.141,.164]], 8)
      .detail('medium')
      .gem(gold, [0,-.022,.163], .052,.057,.023,4)
      .gem(accent, [0,-.022,.177], .028,.035,.02,4)
      .detail('high')
      .stroke(gold, [0,.057,.119], [side*.123,.024,.102], .015,.022,4)
      .stroke(gold, [side*.123,.024,.102], [side*.169,.089,.085], .022,.004,4);

    a.detail('low').attach(side < 0 ? r.leftForearm : r.rightForearm)
      .loft(robe, [[-.188,.147,.162,0,-.036], [-.07,.123,.147,0,-.009], [.03,.125,.146], [.06,0]], 8,.058)
      .loft(silk, [[-.216,.153,.169,0,-.044], [-.171,.153,.169,0,-.033]], 8)
      .loft(gold, [[-.225,.156,.169,0,-.044], [-.208,.157,.172,0,-.044]], 8)
      .loft(inner, [[-.243,0], [-.232,.098], [-.222,.151,.163,0,-.044]], 8)
      .loft(leather, [[-.274,.075], [-.179,.087]], 7)
      .loft(skin, [[-.397,0], [-.353,.075,.085], [-.288,.074,.079], [-.257,.055]], 7)
      .detail('medium')
      .gem(skin, [-side*.063,-.311,.045], .03,.054,.039)
      .loft(gold, [[-.275,.079], [-.256,.079]],7);
  }

  a.detail('low').attach(r.sashTail)
    .loft(accent, [[-.353,.067,.023,-.061,-.095], [-.154,.074,.022,-.042,-.075], [.009,.054,.031]], 5)
    .attach(r.sashTip)
    .loft(accent, [[-.418,0,0,-.042,-.122], [-.326,.066,.021,-.035,-.097], [.009,.067,.023]], 5)
    .detail('medium')
    .loft(gold, [[-.328,.068,.024,-.036,-.097], [-.296,.068,.024,-.031,-.089]], 5);
}

function portrait(
  a: LacquerBatch, r: CharacterRig3D, p: RigPalette, feminine: boolean, style: CharacterRigOptions['hair'],
) {
  const { skin, hair, accent, gold, robe } = p;
  const ribbon = feminine ? robe : accent;
  a.detail('low').attach(r.headGroup)
    .loft(skin, [[-.205,0,0,0,.048], [-.162,.113,.129,0,.034], [-.078,.192,.181,0,.023],
      [.05,.209,.209,0,.001], [.154,.172,.174],[.203,0]], 12)
    .gem(skin, [0,-.03,.204], .017,.025,.022,5)
    .stroke(feminine ? '#b2595f' : '#8f4d40', [-.042,-.09,.198], [.042,-.087,.198], .007,.006,4);
  for (const side of [-1,1]) {
    a.gem(skin, [side*.202,-.027,-.007], .036,.069,.039)
      .loft('#241b2b', [[-.022,0,0,side*.082,.195], [-.011,.026,.014,side*.082,.195],
        [.015,.032,.018,side*.082,.195], [.041,.029,.016,side*.082,.195], [.048,0,0,side*.082,.195]], 6)
      .gem('#fff5d9', [side*.075,.029,.211], .008,.01,.006,5)
      .stroke(hair, [side*.037,.069,.208], [side*.131,.078,.168], .01,.006,5)
      .detail('medium')
      .stroke(hair, [side*.047,.036,.204], [side*.133,.047,.17], .009,.006,4)
      .gem('#784337', [side*.083,-.006,.207], .012,.006,.004,5)
      .gem('#ef967e', [side*.122,-.043,.169], .038,.013,.013,6)
      .detail('low');
    if (feminine) {
      a.stroke(gold, [side*.219,-.061,.006], [side*.226,-.129,.011], .008,.007,4)
        .gem(accent,[side*.226,-.148,.011], .02,.032,.019);
    }
  }
  // Mid-parted fringe, side strands and a tapered brush of hair at the nape.
  a.attach(r.hairGroup)
    .loft(hair, [[-.187,.124,.081,0,-.109], [-.065,.208,.13,0,-.097], [.09,.233,.198,0,-.038],
      [.175,.206,.211,0,-.017], [.228,.127,.144,0,-.029], [.251,0,0,0,-.038]],12);
  for (const s of [-1,1]) {
    a.loft(hair, [[-.136,0,0,s*.173,.131], [.072,.054,.076,s*.179,.11],
      [.131,.096,.082,s*.109,.121], [.192,.096,.064,s*.078,.096], [.233,0,0,s*.045,.012]],7)
      .detail('medium')
      .stroke('#49324a', [s*.033,.193,.145], [s*.163,.121,.184], .014,.005,5)
      .detail('low');
    if (feminine) {
      a.loft(hair, [[-.58,0,0,s*.13,-.238], [-.418,.092,.049,s*.123,-.199],
        [-.107,.106,.087,s*.106,-.134],[.039,.084,.096,s*.124,-.094]],7);
    }
  }
  if (style === 'cap') {
    a.loft(robe, [[.092,.227,.221], [.156,.236,.221], [.269,.172,.161], [.277,0]],10)
      .loft(gold, [[.099,.235,.228], [.119,.237,.229]],10)
      .gem(gold, [0,.152,.213], .041,.06,.027,4);
  } else if (style === 'topknot') {
    a.loft(gold, [[.202,.096,.08,0,-.058], [.266,.089,.086,0,-.057]],8)
      .loft(hair, [[.243,.078,.073,0,-.058], [.307,.107,.105,0,-.063], [.355,.075,.077,0,-.058], [.377,0,0,0,-.054]],9)
      .stroke(gold, [-.174,.22,-.042], [.182,.294,-.042], .013,.015)
      .gem(accent, [.167,.294,-.042], .039,.041,.032);
  } else if (style === 'twin') {
    for (const s of [-1,1]) {
      a.loft(hair, [[.091,0,0,s*.153,-.04],[.162,.108,.102,s*.175,-.068],[.26,.107,.089,s*.169,-.065],
        [.31,.068,.064,s*.15,-.059],[.326,0,0,s*.15,-.056]],8)
        .stroke(gold,[s*.108,.198,.017],[s*.257,.261,.017],.013,.011)
        .gem(gold,[s*.196,.204,.052],.053,.059,.029)
        .gem(accent,[s*.196,.205,.078],.026,.031,.02)
        .detail('medium')
        .stroke(gold,[s*.239,.213,.021],[s*.292,.235,.029],.011,.006)
        .gem(accent,[s*.27,.267,.019],.022)
        .detail('low');
    }
  }
  if (style === 'twin' || style === 'topknot') {
    for (const s of [-1,1]) {
      const width = style === 'twin' ? .195 : .045;
      a.loft(ribbon, [[-.53,0,0,s*(width+.138),-.39],[-.45,.042,.016,s*(width+.113),-.38],
        [-.145,.033,.017,s*(width+.071),-.29],[.079,.038,.021,s*width,-.194],[.229,.023,.019,s*width,-.086]],5)
        .detail('medium').loft(gold, [[-.45,.044,.018,s*(width+.113),-.38],
          [-.428,.043,.019,s*(width+.11),-.373]],5).detail('low');
    }
  }
}
