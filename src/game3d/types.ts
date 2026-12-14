// Frozen cross-wave API. Keep exports in sync with the migration contract, §3.
import type { Gender, EquipmentState } from '../types/game';

export type QualityLevel = 'low' | 'medium' | 'high';
export type CameraMode = 'isometric3d' | 'thirdPerson' | 'tactical';

export interface Game3DInitialState {
  gender: Gender;
  unitId?: string;
  unitProgress?: number;
  defeatedEnemyIds?: string[];
  movementLocked?: boolean;
  equipment?: EquipmentState;
  quality?: QualityLevel;
  cameraMode?: CameraMode;
}

export interface Game3DHandle {
  destroy(): void;
  getStats(): EnginePerformanceStats;
  setQuality(level: QualityLevel): void;
  setCameraMode(mode: CameraMode): void;
  getCurrentUnitId(): string;
}

export interface EnginePerformanceStats {
  fps: number;
  drawCalls: number;
  triangles: number;
  geometries: number;
  textures: number;
}

export interface QualityPresetConfig {
  level: QualityLevel;
  maxPixelRatio: number;
  shadowsEnabled: boolean;
  shadowMapSize: 512 | 1024 | 2048;
  bloomEnabled: boolean;
  bloomStrength: number;
  particleMultiplier: number; // 0.35 | 0.7 | 1.0
  foliageMultiplier: number;  // 0.4 | 0.75 | 1.0
  antialias: boolean;
  anisotropy: number;
}

export interface InteractiveZone3D {
  id: string;
  name: string;
  type: 'npc' | 'landmark' | 'mob' | 'climax_gate' | 'training' | 'prop';
  x: number; // Logical X (0..3200)
  y: number; // Logical Y (0..2000)
  radius: number; // Logical radius (px)
  prompt: string;
  icon?: string;
  data?: Record<string, unknown>;
}

export interface InteractiveCandidateSummary3D {
  id: string;
  name: string;
  type: string;
  icon: string;
  prompt: string;
  isSelected: boolean;
}

export interface ColliderRectLogical {
  id: string;
  centerX: number; // Logical center X
  centerY: number; // Logical center Y
  width: number;   // Logical width
  height: number;  // Logical height
}

export interface ColliderCircleLogical {
  id: string;
  x: number;
  y: number;
  radius: number;
}

export type WeatherParticleKind =
  | 'blossom_petals'
  | 'bamboo_leaves'
  | 'fireflies'
  | 'golden_dust'
  | 'embers'
  | 'rain_mist'
  | 'digital_glyphs'
  | 'ink_wisps'
  | 'lantern_sparks';

export type BiomeFamily =
  | 'courtyard_dawn'
  | 'eco_forest'
  | 'lantern_festival'
  | 'misty_mountain'
  | 'cyber_wuxia'
  | 'crimson_dusk'
  | 'ancient_heritage'
  | 'autumn_scholar'
  | 'obsidian_sanctum';

export interface UnitBiomePreset {
  unitId: string;
  family: BiomeFamily;
  skyTopColor: string;
  skyHorizonColor: string;
  skyBottomColor: string;
  sunDirection: [number, number, number];
  sunColor: string;
  sunIntensity: number;
  hemiSkyColor: string;
  hemiGroundColor: string;
  hemiIntensity: number;
  fogColor: string;
  fogNear: number;
  fogFar: number;
  groundTint: string;
  groundRoughness: number;
  plazaStoneTint: string;
  foliagePrimaryColor: string;
  foliageSecondaryColor: string;
  accentEmissiveColor: string;
  weatherKind: WeatherParticleKind;
  weatherDensity: number; // base count at high quality (60..240)
  bloomStrength: number;
}

export type RigAnimationState =
  | 'idle'
  | 'walk'
  | 'sprint'
  | 'interact'
  | 'attack_slash'
  | 'attack_crit'
  | 'hit_react'
  | 'victory'
  | 'defeat';

export type EnemyArchetype =
  | 'raider'
  | 'wraith'
  | 'golem'
  | 'beast'
  | 'ranged'
  | 'spirit'
  | 'elite_guardian'
  | 'cyber_construct';

export type Combat3DActionEvent =
  | { type: 'intro' }
  | { type: 'player_attack'; isCrit: boolean; combo: number; damage: number }
  | { type: 'enemy_attack'; damage: number }
  | { type: 'tactical_buff'; buff: 'shield' | 'weaken' | 'atk_boost' }
  | { type: 'boss_phase2' }
  | { type: 'victory' }
  | { type: 'defeat' };

export interface Disposable {
  dispose(): void;
}
