import type { RigAnimationState } from '../types';
import type { CharacterRig3D } from './CharacterRig3D';

const TAU = Math.PI * 2;

function smooth(value: number): number {
  const x = Math.max(0, Math.min(1, value));
  return x*x*(3-2*x);
}

const clips: Partial<Record<RigAnimationState, number>> = {
  attack_slash: .45, attack_crit: .65, hit_react: .35,
};

/**
 * Amplitude envelopes rather than lerping the final joint angles let fast
 * strides keep their full range at 30 Hz. Attacks use authored time curves;
 * torso rotation never writes to the gameplay heading on the outer root.
 */
export class RigAnimator3D {
  private clip: RigAnimationState = 'idle';
  private time = 0;
  private localTime = 0;
  private phase = 0;
  private gait = 0;
  private run = 0;
  private salute = 0;
  private win = 0;
  private kneel = 0;
  private ready = 0;
  private recoil = 0;
  private lastFlash = false;
  aura = 1;

  constructor(private readonly rig: CharacterRig3D, public combat = false) {
    this.ready = combat ? 1 : 0;
    this.pose(0);
  }

  get state(): RigAnimationState { return this.clip; }
  get elapsed(): number { return this.localTime; }

  setState(next: RigAnimationState, restart = false): void {
    if (next === this.clip && !restart) return;
    this.clip = next;
    this.localTime = 0;
  }

  update(dt: number): void {
    if (!Number.isFinite(dt) || dt <= 0) return;
    dt = Math.min(dt, .05);
    this.time += dt;
    this.localTime += dt;
    const duration = clips[this.clip];
    if (duration && this.localTime + 1e-8 >= duration) this.setState('idle');
    this.pose(dt);
  }

  private pose(dt: number): void {
    const r = this.rig;
    const k = 1 - Math.exp(-12*dt);
    const t = this.time;
    const state = this.clip;
    const moving = state === 'walk' || state === 'sprint';
    this.gait += (Number(moving) - this.gait)*k;
    this.run += (Number(state === 'sprint') - this.run)*k;
    this.salute += (Number(state === 'interact') - this.salute)*k;
    this.win += (Number(state === 'victory') - this.win)*k;
    this.kneel += (Number(state === 'defeat') - this.kneel)*k;
    this.ready += (Number(this.combat && state === 'idle') - this.ready)*k;
    this.phase = (this.phase + dt*(8.5+4*this.run)) % TAU;

    const { gait, run, win, salute, kneel, ready } = this;
    const wave = Math.sin(this.phase);
    const breath = Math.sin(t*2.2);
    const drift = Math.sin(t*3.1);
    const stride = wave*gait;
    const swing = stride*(.55 + .3*run);
    const slash = state === 'attack_slash';
    const crit = state === 'attack_crit';
    const hit = state === 'hit_react';
    const progress = this.localTime / (clips[state] ?? 1);
    // Coil, cut, recover. The terminal angle of the pirouette is exactly
    // 2π, equivalent to the neutral yaw and independent of input direction.
    const wind = slash || crit ? smooth(progress/.26) - smooth((progress-.26)/.27) : 0;
    const cut = slash || crit ? smooth((progress-.26)/.29) - smooth((progress-.6)/.4) : 0;
    const spin = crit ? TAU*smooth((progress-.08)/.57) : 0;
    const lift = crit ? Math.sin(progress*Math.PI) : 0;
    const leap = .7*lift;
    const stagger = hit ? smooth(progress/.22) * (1-smooth((progress-.25)/.75)) : 0;
    this.recoil += (stagger - this.recoil)*(1-Math.exp(-35*dt));
    const recoil = this.recoil;
    const ease = (1-gait)*(1-kneel);
    // Bend into the heel strike, then rise on the passing foot. The absolute
    // phase doubles the cadence without a foot floating above each long stride.
    const bob = breath*.03*ease + (gait-Math.abs(stride))*(.027-run*.018) - stride*stride*(.082+.066*run);
    r.hips.position.y = .95 + bob + leap + win*(.033+.027*Math.sin(t*7)) - kneel*kneel*.439 - ready*.016;
    r.hips.rotation.y = spin + stride*.062;
    r.torso.rotation.set(
      .24*run + .29*salute + kneel*.68 - .32*recoil + .24*cut - .13*wind - win*.098 + .048*ready,
      -.08*stride + .61*wind - .99*cut - .21*ready + .055*breath*ease,
      -.09*wind + .12*cut + .087*recoil,
      'YXZ',
    );
    r.headGroup.rotation.set(
      -.19*run + .13*salute + .19*kneel - .09*win + .02*breath,
      .065*drift*ease - .32*wind + .45*cut + .18*ready,
      .019*drift,
    );
    r.hairGroup.rotation.x = .006*drift + .044*run;
    r.robeSkirt.rotation.set(.083*gait + .24*run - .33*kneel, .11*stride, .029*drift + .025*stride);
    r.robeSkirt.scale.y = 1 - .337*kneel;
    r.sashTail.rotation.set(.205 + .086*drift + .33*gait + .37*run + .51*kneel, -.07*wave*gait, -.1+.156*drift);
    r.sashTip.rotation.set(.13*Math.sin(t*3.1-1.17) + .24*gait + kneel*.69, .18*stride, .18*Math.sin(t*3.1-.88));

    const stepL = Math.max(0, Math.cos(this.phase))*gait;
    const stepR = Math.max(0, -Math.cos(this.phase))*gait;
    const liftKnee = .42 + run*.43;
    r.leftLeg.rotation.set(-swing - stepL*.31 - ready*.29 - .17*cut - kneel*1.57 - lift*.6, 0, -.031 - ready*.075);
    r.rightLeg.rotation.set(swing - stepR*.31 + .15*ready + .17*cut - .461*kneel + lift*.35, 0, .031 + ready*.075);
    r.leftKnee.rotation.x = .034 + stepL*liftKnee + .2*ready + .36*lift + 1.54*kneel;
    r.rightKnee.rotation.x = .034 + stepR*liftKnee + .11*ready + .41*lift + 2.13*kneel;
    r.leftFoot.rotation.y = -.115;
    r.rightFoot.rotation.y = .115;
    r.leftFoot.rotation.x = -r.leftLeg.rotation.x - r.leftKnee.rotation.x + .27*stepL;
    r.rightFoot.rotation.x = -r.rightLeg.rotation.x - r.rightKnee.rotation.x + .27*stepR + kneel*.28;
    // Keep both planted boots on the floor while the hips breathe.
    const legLength = 1 + (breath*.03*ease + win*(.033+.027*Math.sin(t*7)))/.848;
    r.leftLeg.scale.y = r.rightLeg.scale.y = legLength;

    const arm = .45*stride + .037*drift*ease;
    const spread = .118 + .089*gait + .024*breath;
    r.leftShoulder.rotation.set(
      arm - .93*salute - .46*ready - .59*recoil - .38*kneel + .35*cut,
      .675*salute + .1*ready,
      -spread*(1-salute) - .38*win - .85*wind - .38*cut - .48*lift,
      'YXZ',
    );
    r.rightShoulder.rotation.set(
      -arm + .59*run - .93*salute - .36*ready - .5*recoil - 1.45*win - .28*kneel
        - (crit ? 2.02 : 1.19)*wind - (crit ? .85 : 1.08)*cut,
      -.675*salute + .77*wind - .49*cut,
      spread*(1-salute) + .235*win + .26*wind + .19*cut,
      'YXZ',
    );
    r.leftForearm.rotation.x = -.176 - .414*gait - 1.344*salute - .85*ready - 1.51*recoil - .39*kneel;
    r.rightForearm.rotation.x = -.165 - .38*gait + .38*run - 1.344*salute - .445*ready - 1.38*recoil - .085*win - .22*wind - .31*cut;
    // Correct the drawn blade for the moving wrist, without rotating the
    // shoulders twice. Accessories attached by NPC factories retain idle yaw.
    r.rightHandSocket.rotation.x = .25*ready + .54*recoil + 1.44*cut + .48*wind + .16*win;
    r.rightHandSocket.rotation.y = .39*wind - .39*cut;
    this.aura = Math.max(0, 1-kneel);
    r.blobShadow.material.opacity = .56 - .305*lift;
    if (hit) {
      const white = 1 - smooth(progress/.31);
      r.body.material.emissive.setRGB(1,.05+.86*white,.034+.84*white);
      r.body.material.emissiveIntensity = 1.27*(1-smooth(progress));
      this.lastFlash = true;
    } else if (this.lastFlash) {
      r.body.material.emissiveIntensity = 0;
      this.lastFlash = false;
    }
  }
}
