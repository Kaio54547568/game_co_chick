import type { CameraMode, QualityLevel, QualityPresetConfig } from '../types';

// Graphics preferences are independent of curriculum progress and save slots.
export const GRAPHICS_SETTINGS_KEY = 'global_success_wulin_3d_settings_v1';

export interface GraphicsSettings {
  quality: QualityLevel;
  cameraMode: CameraMode;
  showFps: boolean;
}

export const QUALITY_PRESETS: Readonly<Record<QualityLevel, Readonly<QualityPresetConfig>>> = Object.freeze({
  low: Object.freeze({
    level: 'low', maxPixelRatio: 1, shadowsEnabled: false, shadowMapSize: 512,
    bloomEnabled: false, bloomStrength: 0, particleMultiplier: 0.35,
    foliageMultiplier: 0.4, antialias: false, anisotropy: 1,
  }),
  medium: Object.freeze({
    level: 'medium', maxPixelRatio: 1.5, shadowsEnabled: true, shadowMapSize: 1024,
    bloomEnabled: true, bloomStrength: 0.32, particleMultiplier: 0.7,
    foliageMultiplier: 0.75, antialias: true, anisotropy: 4,
  }),
  high: Object.freeze({
    level: 'high', maxPixelRatio: 2, shadowsEnabled: true, shadowMapSize: 2048,
    bloomEnabled: true, bloomStrength: 0.45, particleMultiplier: 1,
    foliageMultiplier: 1, antialias: true, anisotropy: 8,
  }),
});

export function detectDefaultQuality(): QualityLevel {
  if (typeof window === 'undefined') return 'high';
  const mobile = window.innerWidth < 768 || window.matchMedia?.('(pointer: coarse)').matches;
  if (!mobile) return 'high';
  const cores = window.navigator.hardwareConcurrency;
  return cores > 0 && cores <= 4 ? 'low' : 'medium';
}

function validSettings(value: unknown): GraphicsSettings {
  const data = value && typeof value === 'object' ? value : {};
  const quality = 'quality' in data ? data.quality : undefined;
  const mode = 'cameraMode' in data ? data.cameraMode : undefined;
  return {
    quality: quality === 'low' || quality === 'medium' || quality === 'high'
      ? quality : detectDefaultQuality(),
    cameraMode: mode === 'tactical' || mode === 'thirdPerson' ? mode : 'isometric3d',
    showFps: 'showFps' in data && data.showFps === true,
  };
}

export function readGraphicsSettings(): GraphicsSettings {
  try {
    if (typeof window !== 'undefined') {
      const raw = window.localStorage.getItem(GRAPHICS_SETTINGS_KEY);
      if (raw) return validSettings(JSON.parse(raw));
    }
  } catch { /* Private browsing, blocked storage or an invalid old value. */ }
  return validSettings(null);
}

export function saveGraphicsSettings(patch: Partial<GraphicsSettings>): GraphicsSettings {
  const next = validSettings({ ...readGraphicsSettings(), ...patch });
  try {
    if (typeof window !== 'undefined') window.localStorage.setItem(GRAPHICS_SETTINGS_KEY, JSON.stringify(next));
  } catch { /* A full or disabled storage area must never block play. */ }
  return next;
}

export class QualityManager {
  constructor(private current: QualityLevel = readGraphicsSettings().quality) {}

  get level(): QualityLevel { return this.current; }
  get preset(): Readonly<QualityPresetConfig> { return QUALITY_PRESETS[this.current]; }

  setQuality(level: QualityLevel, persist = true): void {
    this.current = level;
    if (persist) saveGraphicsSettings({ quality: level });
  }
}
