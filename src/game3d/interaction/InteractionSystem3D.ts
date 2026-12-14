import type { LevelEnemyConfig, LevelMapConfig } from '../../game/levels/levelConfig';
import type { CombatEnemy, PropCategory } from '../../types/game';
import { PLAYER_SPAWN_LOGICAL } from '../core/Constants';
import type { Vec2Logical } from '../core/CoordinateMapper';
import type { InteractiveCandidateSummary3D, InteractiveZone3D as Zone } from '../types';

export interface NearInteractiveZone3D {
  near: boolean;
  zone: Zone | null;
  candidates: InteractiveCandidateSummary3D[];
  selectedIndex: number;
}

export type InteractionEvent =
  | ['nearInteractiveZone', NearInteractiveZone3D]
  | ['openDialogue' | 'showNotification', string]
  | ['openTangKinhCac' | 'openTraining']
  | ['openMobCombat' | 'openBossCombat', { enemy: CombatEnemy; encounterId: string }]
  | ['openPropActivity', { unitId: string; propId: string; propName: string; category: PropCategory }];

const TYPE_PRIORITY = { npc: 50, landmark: 45, training: 45, climax_gate: 40, mob: 25, prop: 20 };
const NPC_ICONS: Record<string, string> = {
  bang_chu: '⚔️', bach_khoa_thu_sinh: '🎓', ho_phap_phuong_tu: '📜',
  ho_phap_dang_tran_ha: '⚡', ho_phap_hoang_van: '🎯', ho_phap_nguyet_nguyen: '💎',
};
const PROP_ACTIONS = {
  listening_clue: ['🎧', 'Thính âm'], reading_clue: ['📜', 'Giải mã'],
  dialogue: ['💬', 'Đàm đạo'], quest_clue: ['🗺️', 'Truy vết'], vocab_discovery: ['🔍', 'Khám phá'],
};

function encounterId(zone: Zone): string {
  const id = zone.data?.encounterId;
  return typeof id === 'string' && id ? id : zone.id;
}

/** Logical pixel coordinates. Facing is a unit direction, or (0,0) to disable its bonus. */
export function scoreCandidate(
  zone: Zone, player: Vec2Logical, facing: Vec2Logical, currentId: string | null,
  defeated: ReadonlySet<string>,
): number {
  const dx = zone.x - player.x;
  const dy = zone.y - player.y;
  const distance = Math.hypot(dx, dy);
  if (distance > zone.radius) return -Infinity;
  const dot = distance > 0 ? (dx / distance) * facing.x + (dy / distance) * facing.y : facing.y;
  const priority = zone.type === 'mob' && defeated.has(encounterId(zone)) ? -300 : TYPE_PRIORITY[zone.type];
  return zone.radius - distance + Math.max(0, dot) * 45 + priority + (currentId === zone.id ? 35 : 0);
}

export function combatEnemyFromConfig(e: LevelEnemyConfig): CombatEnemy {
  return {
    id: e.enemyId, name: e.name, title: e.title, spriteKey: e.spritePath, hp: e.hp, maxHp: e.maxHp,
    attack: e.attack, defense: e.defense, xpReward: e.xpReward, isBoss: false,
    combatMode: e.combatMode, learningSkill: e.learningSkill, difficulty: e.difficulty,
    winCondition: e.winCondition, tutorialBriefing: e.tutorialBriefing, requiredQuestionsCount: e.requiredQuestionsCount,
  };
}

/** Make mutable copies; patrols must move their Zone, never the curriculum configuration. */
export function buildInteractionZones(level: LevelMapConfig): Zone[] {
  const zones: Zone[] = [];
  for (const p of level.props) {
    if (p.category === 'decoration') continue;
    const [icon, action] = PROP_ACTIONS[p.category ?? 'vocab_discovery'];
    zones.push({
      id: 'prop_' + p.id, name: p.name, type: 'prop', x: p.x, y: p.y, radius: 95,
      icon, prompt: '[E] ' + action + ' ' + p.name, data: { propId: p.id, category: p.category },
    });
  }
  for (const npc of level.npcs) {
    zones.push({
      id: npc.id, name: npc.name, type: 'npc', x: npc.x, y: npc.y, radius: 140,
      icon: NPC_ICONS[npc.id], prompt: 'Nói chuyện với ' + npc.name,
    });
  }
  for (const e of level.enemies) {
    zones.push({
      id: e.encounterId, name: e.name, type: 'mob', x: e.x, y: e.y, radius: 100,
      icon: '⚔️', prompt: '[E] Quyết đấu ' + e.name,
      data: { enemy: combatEnemyFromConfig(e), encounterId: e.encounterId },
    });
  }
  const { climax } = level;
  zones.push({
    id: 'climax_gate', name: climax.hasRealBoss ? 'Ma Giáo Cấm Địa' : 'Phong Ấn Trận Đỉnh Điểm',
    type: 'climax_gate', x: climax.x, y: climax.y, radius: 160, icon: '⚡',
    prompt: '[E] Tiến vào ' + (climax.hasRealBoss ? 'Cấm Địa Quyết Chiến Boss' : 'Phong Ấn Trận Đỉnh Điểm'),
    data: { climax },
  }, {
    id: 'tang_kinh_cac_seal', name: 'Tàng Kinh Các', type: 'landmark', x: 1150, y: 520,
    radius: 105, icon: '📚', prompt: '[E] Tra cứu Tàng Kinh Các & Bí Điển',
  }, {
    id: 'training_dummy', name: 'Cọc Luyện Công', type: 'training', x: 2700, y: 760,
    radius: 105, icon: '🎯', prompt: '[E] Luyện Công (Cọc Gỗ Võ Luyện Đài)',
  });
  return zones;
}

function emptySelection(): NearInteractiveZone3D {
  return { near: false, zone: null, candidates: [], selectedIndex: -1 };
}

/**
 * The engine owns input and subscriptions. Inject eventBus here for output only.
 * Call update after moving patrol zones and before handling E, Tab/Q or taps.
 */
export class InteractionSystem3D {
  private player: Vec2Logical = { ...PLAYER_SPAWN_LOGICAL };
  private defeated = new Set<string>();
  private manualId: string | null = null;
  private active: Zone | null = null;
  private candidates: Zone[] = [];
  private state = emptySelection();
  private movementLocked = false;
  private progress = 0;
  private config?: LevelMapConfig;
  private allZones: Zone[] = [];

  constructor(private readonly bus?: { emit(...args: InteractionEvent): void }) {}

  get level() { return this.config; }
  get zones(): readonly Zone[] { return this.allZones; }
  get currentNearZone() { return this.active; }
  get candidateZones(): readonly Zone[] { return this.candidates; }
  get manualSelectedZoneId() { return this.manualId; }
  get selection() { return this.state; }
  get locked() { return this.movementLocked; }
  get unitProgress() { return this.progress; }

  loadLevel(level: LevelMapConfig, progress = 0, defeated: readonly string[] = []): void {
    this.config = level;
    this.player = { ...PLAYER_SPAWN_LOGICAL };
    this.setUnitProgress(progress);
    this.defeated = new Set(defeated);
    this.setZones(buildInteractionZones(level));
  }

  setZones(zones: readonly Zone[]): void {
    this.allZones = [...zones];
    this.manualId = null;
    this.active = null;
    this.candidates = [];
    this.state = emptySelection();
    this.bus?.emit('nearInteractiveZone', this.state);
  }

  setUnitProgress(progress: number): void {
    this.progress = Number.isFinite(progress) ? Math.min(100, Math.max(0, progress)) : 0;
  }

  setLocked(locked: boolean): void {
    this.movementLocked = locked;
  }

  setDefeatedEnemyIds(ids: readonly string[]): void {
    this.defeated = new Set(ids);
    this.publish(this.active);
  }

  isDefeated(zone: Zone): boolean {
    if (zone.type === 'climax_gate') return !!this.config && this.defeated.has(this.config.climax.encounterId);
    return zone.type === 'mob' && this.defeated.has(encounterId(zone));
  }

  promptFor(zone: Zone): string {
    if (!this.isDefeated(zone)) {
      if (zone.type === 'climax_gate' && this.progress < 70) return 'Xem điều kiện mở cổng';
      return zone.prompt;
    }
    if (zone.type === 'climax_gate') return (this.config?.climax.enemy.name ?? zone.name) + ' [Đã bị trảm sát]';
    return zone.name + ' [Đã bị hạ]';
  }

  update(player: Vec2Logical, facing: Vec2Logical): NearInteractiveZone3D {
    this.player.x = player.x;
    this.player.y = player.y;
    if (this.locked) return this.state;
    const ranked: { zone: Zone; score: number }[] = [];
    for (const zone of this.allZones) {
      const score = scoreCandidate(zone, player, facing, this.active?.id ?? null, this.defeated);
      if (score > -Infinity) ranked.push({ zone, score });
    }
    ranked.sort((a, b) => b.score - a.score);
    this.candidates = ranked.map(entry => entry.zone);
    const requested = this.manualId && this.candidates.find(zone => zone.id === this.manualId);
    if (!requested) this.manualId = null;
    this.publish(requested || this.candidates[0] || null);
    return this.state;
  }

  selectInteractiveZone(id: string): void {
    if (this.locked) return;
    const match = this.candidates.find(zone => zone.id === id);
    if (!match) return;
    this.manualId = id;
    this.publish(match);
  }

  cycleNextCandidate(): void {
    if (this.locked || this.candidates.length < 2) return;
    const next = (this.state.selectedIndex + 1) % this.candidates.length;
    this.selectInteractiveZone(this.candidates[next].id);
  }

  handleEntityPointerClick(id: string): void {
    if (this.locked) return;
    const zone = this.allZones.find(candidate => candidate.id === id);
    if (!zone) return;
    this.manualId = id;
    this.publish(zone);
    if (this.within(zone, 1.6)) this.activate(zone);
    else this.bus?.emit('showNotification', 'Đi gần ' + zone.name + ' hơn một chút nhé.');
  }

  triggerCurrentInteraction(): void {
    // A previous out-of-range tap must not grant keyboard or BottomNav access.
    if (!this.locked && this.active && this.within(this.active, 1)) this.activate(this.active);
  }

  private within(zone: Zone, factor: number): boolean {
    return Math.hypot(zone.x - this.player.x, zone.y - this.player.y) <= zone.radius * factor;
  }

  private publish(zone: Zone | null): void {
    this.active = zone;
    const previous = this.state;
    if (!zone) {
      if (!previous.near) return;
      this.state = emptySelection();
    } else {
      const prompt = this.promptFor(zone);
      // Avoid forcing a React update every frame while a stationary target is selected.
      if (previous.zone?.id === zone.id && previous.zone.prompt === prompt
        && previous.zone.x === zone.x && previous.zone.y === zone.y
        && previous.candidates.length === this.candidates.length
        && this.candidates.every((z, i) => previous.candidates[i].id === z.id
          && previous.candidates[i].prompt === this.promptFor(z))) return;
      const candidates = this.candidates.map(z => ({
        id: z.id, name: z.name, type: z.type, icon: z.icon || '✨',
        prompt: this.promptFor(z), isSelected: z.id === zone.id,
      }));
      this.state = { near: true, zone: { ...zone, prompt }, candidates, selectedIndex: this.candidates.indexOf(zone) };
    }
    this.bus?.emit('nearInteractiveZone', this.state);
  }

  private activate(zone: Zone): void {
    if (!this.bus || this.locked) return;
    switch (zone.type) {
      case 'npc':
        this.bus.emit('openDialogue', zone.id);
        return;
      case 'training':
        if (zone.id === 'training_dummy') this.bus.emit('openTraining');
        return;
      case 'landmark':
        if (zone.id === 'tang_kinh_cac_seal') this.bus.emit('openTangKinhCac');
        return;
      case 'mob': {
        const id = encounterId(zone);
        if (this.isDefeated(zone)) {
          this.bus.emit('showNotification', zone.name + ' đã bị tiêu diệt! Không thể đánh lại để nhận thêm thưởng.');
          return;
        }
        const enemy = this.config?.enemies.find(e => e.encounterId === id);
        if (enemy) this.bus.emit('openMobCombat', { enemy: combatEnemyFromConfig(enemy), encounterId: id });
        return;
      }
      case 'climax_gate': {
        const climax = this.config?.climax;
        if (!climax) return;
        if (this.progress < 70) {
          this.bus.emit('showNotification', 'Học đến 70% để mở trận cuối (hiện có ' + Math.round(this.progress) + '%).');
        } else if (this.isDefeated(zone)) {
          this.bus.emit('showNotification', 'Bạn đã xong trận cuối rồi!');
        } else {
          this.bus.emit('openBossCombat', { enemy: climax.enemy, encounterId: climax.encounterId });
        }
        return;
      }
      case 'prop': {
        const prop = this.config?.props.find(p => 'prop_' + p.id === zone.id || p.id === zone.data?.propId);
        if (!this.config || !prop || prop.category === 'decoration') return;
        this.bus.emit('openPropActivity', {
          unitId: this.config.unitId, propId: prop.id, propName: zone.name,
          category: prop.category ?? 'vocab_discovery',
        });
      }
    }
  }
}
