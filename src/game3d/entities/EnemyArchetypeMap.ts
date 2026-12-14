import type { LevelEnemyConfig } from '../../game/levels/levelConfig';
import type { CombatMode } from '../../types/game';
import type { EnemyArchetype } from '../types';

const AUTOMATA_UNITS = new Set(['g10-u05', 'g10-u08', 'g11-u03', 'g12-u06', 'g12-u07']);

// IDs take precedence: the generated English concepts often contain a list
// of motifs *shared* by every enemy in a unit (e.g. "water spirits").
const BY_ID = new Map<string, EnemyArchetype>([
  ['scout', 'raider'], ['broom_raider', 'raider'], ['sword_disciple', 'raider'],
  ['ranged', 'ranged'], ['lantern_archer', 'ranged'],
  ['elite', 'elite_guardian'], ['steward_elite', 'elite_guardian'],
  ['brute', 'golem'], ['water_jar_golem', 'golem'], ['bronze_drum_guardian', 'golem'],
  ['compass_golem', 'golem'], ['heirloom_mimic', 'golem'],
  ['spirit', 'spirit'], ['fever_miasma', 'spirit'], ['rumor_swarm', 'spirit'],
  ['smoke_wraith', 'wraith'], ['false_certificate_wraith', 'wraith'],
  ['crossroads_illusion', 'wraith'], ['harbor_junk_spirit', 'wraith'], ['sail_spirit', 'wraith'],
  ['basket_mimic', 'beast'], ['heat_tide_beast', 'beast'], ['isolation_chain_beast', 'beast'],
  ['invasive_root_predator', 'beast'], ['memory_chimera', 'beast'], ['recycling_crab', 'beast'],
  ['traffic_serpent', 'beast'], ['tool_mimic', 'beast'], ['snare_beast', 'beast'],
  ['ink_phoenix', 'beast'], ['transit_drone', 'cyber_construct'], ['data_core', 'cyber_construct'],
]);

export const MODE_LIGHTS: Readonly<Record<CombatMode, string>> = {
  lost_word: '#40ffbb', unseal: '#ffbd39', listening_pursuit: '#33e6ff',
  deception_pierce: '#ca78ff', escort_dialogue: '#5398ff', triple_combo: '#ff4166',
  standard: '#ffdb9b',
};

export function enemyUnitId(enemy: LevelEnemyConfig): string {
  return enemy.encounterId.split('_enc_')[0];
}

export function classifyEnemy(enemy: LevelEnemyConfig, unitId = enemyUnitId(enemy)): EnemyArchetype {
  const id = enemy.enemyId.toLowerCase();
  if (id === 'construct') return AUTOMATA_UNITS.has(unitId) ? 'cyber_construct' : 'golem';
  const exact = BY_ID.get(id);
  if (exact) return exact;

  const text = (id + ' ' + enemy.concept.toLowerCase().split('motifs:')[0]).replace(/_/g, ' ');
  if (/automaton|robot|drone|cyber|\bbot\b/.test(text)) return 'cyber_construct';
  if (/golem|titan|giant|colossus|construct/.test(text)) return 'golem';
  if (/elite|guardian|warden|champion|commander/.test(text)) return 'elite_guardian';
  if (/archer|flute|sound|siren|broadcaster|sniper|marksman/.test(text)) return 'ranged';
  if (/wraith|mist demon|ghost|phantom|shadow|illusion/.test(text)) return 'wraith';
  if (/beast|wolf|serpent|dragon|bird|creature|phoenix/.test(text)) return 'beast';
  if (/spirit|nature|eco|smog|pollution|climate|toxic/.test(text)) return 'spirit';
  if (/bandit|thief|pirate|mercenary|scout|disciple|raider/.test(text)) return 'raider';
  if (/stone|iron|heavy|brute/.test(text)) return 'golem';
  switch (enemy.combatMode) {
    case 'listening_pursuit': return 'ranged';
    case 'triple_combo': return 'elite_guardian';
    case 'deception_pierce': return 'wraith';
    case 'escort_dialogue': return 'spirit';
    case 'unseal': return 'golem';
    default: return 'raider';
  }
}
