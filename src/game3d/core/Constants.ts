export const LOGICAL_MAP_WIDTH = 3200;
export const LOGICAL_MAP_HEIGHT = 2000;
export const WORLD_SCALE = 0.05; // 20 logical pixels = 1.0 Three.js meter

// Resulting 3D World Span:
// X in [-80, +80] (160 meters East-West)
// Z in [-50, +50] (100 meters North-South)
// Y = Up (+Y is sky; 0.0 is standard courtyard ground level)
export const WORLD_WIDTH_M = LOGICAL_MAP_WIDTH * WORLD_SCALE;   // 160
export const WORLD_DEPTH_M = LOGICAL_MAP_HEIGHT * WORLD_SCALE;  // 100

// Gameplay speeds in logical px/s (preserve original travel times)
export const PLAYER_WALK_SPEED_PX = 320;   // 16.0 m/s
export const PLAYER_SPRINT_SPEED_PX = 420; // 21.0 m/s
export const ENEMY_PATROL_SPEED_PX = 27;   // 0.45 px/frame * 60fps = 1.35 m/s
export const PLAYER_COLLIDER_RADIUS_PX = 26;
export const PLAYER_SPAWN_LOGICAL = { x: 450, y: 560 } as const;
