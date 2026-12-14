import type { BiomeFamily, UnitBiomePreset, WeatherParticleKind } from '../types';

type Hex = `#${string}`;
type Climate = {
  family: BiomeFamily;
  sky: [zenith: Hex, horizon: Hex, nadir: Hex];
  key: [x: number, y: number, z: number, color: Hex, intensity: number];
  fill: [sky: Hex, ground: Hex, intensity: number];
  fog: [color: Hex, near: number, far: number];
  stone: [terrain: Hex, roughness: number, plaza: Hex];
  leaves: [primary: Hex, secondary: Hex];
  air: [kind: WeatherParticleKind, density: number, accent: Hex, bloom: number];
};

// The palette is in sRGB. Ground colors multiply each level's own albedo,
// not a replacement image; the level config remains the only asset manifest.
function climate(unitId: string, { family, sky, key, fill, fog, stone, leaves, air }: Climate): UnitBiomePreset {
  const sunDirection: UnitBiomePreset['sunDirection'] = [key[0], key[1], key[2]];
  Object.freeze(sunDirection);
  return Object.freeze({
    unitId, family, skyTopColor: sky[0], skyHorizonColor: sky[1], skyBottomColor: sky[2],
    sunDirection, sunColor: key[3], sunIntensity: key[4],
    hemiSkyColor: fill[0], hemiGroundColor: fill[1], hemiIntensity: fill[2],
    fogColor: fog[0], fogNear: fog[1], fogFar: fog[2],
    groundTint: stone[0], groundRoughness: stone[1], plazaStoneTint: stone[2],
    foliagePrimaryColor: leaves[0], foliageSecondaryColor: leaves[1],
    weatherKind: air[0], weatherDensity: air[1], accentEmissiveColor: air[2], bloomStrength: air[3],
  });
}

// Each lesson is art-directed independently, including the sun's azimuth.
// No palette rotation or topic-independent family defaults.
const lessons: Record<string, Climate> = {
  // Khối 10
  'g10-u01': { // Family Life · bếp sớm Sơn Môn
    family: 'courtyard_dawn', sky: ['#649dda', '#ffd5a0', '#bca08d'],
    key: [-.74,.65,.48, '#ffe1ac', 3.1], fill: ['#e1efff', '#f2b79c', 1.85],
    fog: ['#f2cfab', 33, 159], stone: ['#fff0db', .81, '#fff6e3'], leaves: ['#3e855c', '#b6c466'],
    air: ['golden_dust', 126, '#ffbb52', .34],
  },
  'g10-u02': { // Humans and the Environment · vườn trúc
    family: 'eco_forest', sky: ['#2d9de0', '#d0f6ed', '#80ad97'],
    key: [.56,1,.28, '#fff2cb', 2.74], fill: ['#d5f6ff', '#93c592', 1.87],
    fog: ['#b4ded9', 37, 167], stone: ['#def5d2', .89, '#f5ffee'], leaves: ['#14734c', '#88cb63'],
    air: ['bamboo_leaves', 168, '#76efba', .27],
  },
  'g10-u03': { // Music · đêm hội sân đình
    family: 'lantern_festival', sky: ['#281b68', '#cc789f', '#4a3458'],
    key: [.56,.85,-.4, '#debaff', 2.3], fill: ['#a5baff', '#ffa27b', 2.07],
    fog: ['#a17199', 26, 143], stone: ['#eddbff', .52, '#f1e6ff'], leaves: ['#405189', '#e17493'],
    air: ['lantern_sparks', 195, '#ff9942', .49],
  },
  'g10-u04': { // For a Better Community · sân đào
    family: 'courtyard_dawn', sky: ['#609fdb', '#ffe3dc', '#baac9e'],
    key: [.42,1,.7, '#ffedcf', 2.66], fill: ['#dfedff', '#efb8ab', 1.78],
    fog: ['#f6ded4', 35, 171], stone: ['#fff2e9', .8, '#fff8f3'], leaves: ['#508965', '#f3aeb4'],
    air: ['blossom_petals', 154, '#ff97a7', .31],
  },
  'g10-u05': { // Inventions · đồng đỏ và lôi phù
    family: 'cyber_wuxia', sky: ['#1e467b', '#75d6de', '#39596d'],
    key: [-.62,.58,.44, '#ffc595', 2.91], fill: ['#bceaff', '#da9075', 1.9],
    fog: ['#7ec2cf', 30, 151], stone: ['#bdeafa', .47, '#cdeaf5'], leaves: ['#19716c', '#d5844c'],
    air: ['digital_glyphs', 112, '#27ebff', .4],
  },
  'g10-u06': { // Gender Equality · hoàng hôn hổ phách
    family: 'autumn_scholar', sky: ['#8a455e', '#ffac5b', '#a76552'],
    key: [.87,.5,-.38, '#ffc276', 3.72], fill: ['#fae2cb', '#e5a395', 1.98],
    fog: ['#efac83', 32, 152], stone: ['#ffeddd', .72, '#fff6db'], leaves: ['#af3f34', '#ed9f48'],
    air: ['blossom_petals', 184, '#68ecb5', .39],
  },
  'g10-u07': { // Viet Nam and International Organisations · lễ phục
    family: 'ancient_heritage', sky: ['#286fc9', '#fff5d4', '#a2b0ad'],
    key: [-.53,1,-.18, '#ffedb4', 3.14], fill: ['#d8ebff', '#e5be94', 1.66],
    fog: ['#e5e1cf', 41, 181], stone: ['#fff2cf', .7, '#fff8d9'], leaves: ['#2c6857', '#a8aa59'],
    air: ['golden_dust', 140, '#ffd052', .33],
  },
  'g10-u08': { // New Ways to Learn · thư các lưu quang
    family: 'cyber_wuxia', sky: ['#152b60', '#35b9b5', '#1d4456'],
    key: [.65,.75,.61, '#abffff', 2.45], fill: ['#b1ceff', '#a594db', 2.27],
    fog: ['#51a7ac', 29, 141], stone: ['#cee6fd', .49, '#e0faff'], leaves: ['#1c6969', '#60d4bf'],
    air: ['digital_glyphs', 152, '#48ffec', .43],
  },
  'g10-u09': { // Protecting the Environment · mưa ngọc
    family: 'misty_mountain', sky: ['#52839a', '#c1dad0', '#73908d'],
    key: [-.32,1,.14, '#f2ffff', 1.78], fill: ['#e4f9ff', '#9abbad', 2.24],
    fog: ['#abcac2', 19, 107], stone: ['#b5d1bf', .31, '#c4d8d6'], leaves: ['#194d42', '#618b5e'],
    air: ['rain_mist', 235, '#94edd5', .24],
  },
  'g10-u10': { // Ecotourism · nắng cuối rừng
    family: 'eco_forest', sky: ['#338782', '#ffd684', '#7f9674'],
    key: [.94,.52,.33, '#ffd289', 3.36], fill: ['#c5f9ea', '#b7b96b', 1.86],
    fog: ['#cfcd91', 25, 132], stone: ['#eff5c4', .75, '#f2fae4'], leaves: ['#17653e', '#9eba3e'],
    air: ['fireflies', 180, '#77ff8b', .39],
  },

  // Khối 11
  'g11-u01': { // A Long and Healthy Life · sương dược viên
    family: 'courtyard_dawn', sky: ['#5ea6bf', '#ffe5ad', '#8fb39f'],
    key: [-.64,.66,-.33, '#ffdc9d', 3.12], fill: ['#dbf6ff', '#bad4a2', 1.81],
    fog: ['#d8e5cd', 21, 139], stone: ['#e8ffd6', .83, '#f5fbe7'], leaves: ['#227a58', '#abc765'],
    air: ['blossom_petals', 109, '#f5bb84', .32],
  },
  'g11-u02': { // The Generation Gap · vườn phong cũ
    family: 'autumn_scholar', sky: ['#8494b7', '#ffc27a', '#b37f57'],
    key: [.75,.77,.34, '#ffd294', 3.02], fill: ['#e9edff', '#faba8f', 1.72],
    fog: ['#ebc08e', 31, 153], stone: ['#ffe6ca', .83, '#fff3dd'], leaves: ['#b54428', '#f89835'],
    air: ['bamboo_leaves', 184, '#ffa247', .29],
  },
  'g11-u03': { // Cities of the Future · ngọc đô
    family: 'cyber_wuxia', sky: ['#100e43', '#25779a', '#172442'],
    key: [-.44,.63,.57, '#8affea', 2.58], fill: ['#a4bbff', '#b58fdd', 2.04],
    fog: ['#396e97', 30, 157], stone: ['#c0ccff', .34, '#c8e4ff'], leaves: ['#235c82', '#18cdac'],
    air: ['digital_glyphs', 208, '#20ffd3', .5],
  },
  'g11-u04': { // ASEAN and Viet Nam · hội sen
    family: 'lantern_festival', sky: ['#643e91', '#ff9a94', '#a45774'],
    key: [-.26,.58,-.79, '#ffd097', 3.21], fill: ['#ffdefb', '#ed8e74', 1.91],
    fog: ['#e8939b', 25, 137], stone: ['#ffdfeb', .61, '#fff3e4'], leaves: ['#346c67', '#e68697'],
    air: ['lantern_sparks', 170, '#ffc351', .42],
  },
  'g11-u05': { // Global Warming · tro tàn
    family: 'crimson_dusk', sky: ['#792733', '#ff8235', '#903b2d'],
    key: [.84,.38,-.55, '#ff9f52', 4.31], fill: ['#ffcba8', '#ed8568', 2.15],
    fog: ['#db7e53', 20, 110], stone: ['#ffd2b8', .95, '#ffe5cd'], leaves: ['#62382d', '#c56d2f'],
    air: ['embers', 218, '#ff5b21', .46],
  },
  'g11-u06': { // Preserving our Heritage · hoàng thành Huế
    family: 'ancient_heritage', sky: ['#77446c', '#ffbb68', '#97725c'],
    key: [-.64,.48,-.69, '#ffc06a', 3.86], fill: ['#ffebcc', '#de9981', 2.13],
    fog: ['#e5ac76', 28, 149], stone: ['#efddb0', .76, '#fdf2cc'], leaves: ['#425e37', '#aaaa4f'],
    air: ['golden_dust', 189, '#ffc542', .42],
  },
  'g11-u07': { // Education Options · sân học
    family: 'autumn_scholar', sky: ['#4287c2', '#fbe9c1', '#acb3c0'],
    key: [.46,.94,-.47, '#fff0cc', 2.91], fill: ['#daeaff', '#cfb58d', 1.79],
    fog: ['#e0dfd4', 39, 170], stone: ['#fff9e7', .69, '#f6f6f8'], leaves: ['#907131', '#dfb450'],
    air: ['golden_dust', 92, '#fdd26e', .26],
  },
  'g11-u08': { // Becoming Independent · đỉnh mây
    family: 'misty_mountain', sky: ['#336ba8', '#deefff', '#aac5d9'],
    key: [-.55,.88,.75, '#fffadf', 3.07], fill: ['#d6edff', '#9eb1cb', 1.74],
    fog: ['#bed5ee', 36, 176], stone: ['#dee9f9', .82, '#eff5ff'], leaves: ['#28505d', '#85a499'],
    air: ['bamboo_leaves', 126, '#acd9ff', .28],
  },
  'g11-u09': { // Social Issues · trú mưa
    family: 'obsidian_sanctum', sky: ['#292446', '#917ca9', '#443e5b'],
    key: [.3,.77,.67, '#cec7ff', 1.84], fill: ['#b7c7ff', '#db9e95', 2.13],
    fog: ['#786d91', 21, 114], stone: ['#c3bddc', .27, '#d4d2e4'], leaves: ['#3f475e', '#776e8a'],
    air: ['rain_mist', 220, '#ffac62', .41],
  },
  'g11-u10': { // The Ecosystem · đom đóm kỳ ảo
    family: 'eco_forest', sky: ['#122f52', '#26987c', '#163d3c'],
    key: [-.78,.89,.22, '#99ebff', 2.38], fill: ['#aae8e9', '#7eb9a9', 1.97],
    fog: ['#357f73', 20, 125], stone: ['#b1eacc', .61, '#caedec'], leaves: ['#116051', '#44b385'],
    air: ['fireflies', 240, '#8eff7b', .51],
  },

  // Khối 12
  'g12-u01': { // Life Stories We Admire · hào khí
    family: 'ancient_heritage', sky: ['#4e638b', '#ffbe83', '#927a72'],
    key: [.49,.51,-.83, '#ffcc91', 3.66], fill: ['#f1e4e4', '#dc9e74', 2.04],
    fog: ['#e1c1a2', 27, 150], stone: ['#ffe0bd', .84, '#ffeacc'], leaves: ['#6d7542', '#c29652'],
    air: ['golden_dust', 146, '#e99243', .37],
  },
  'g12-u02': { // A Multicultural World · đèn thổ cẩm
    family: 'lantern_festival', sky: ['#37266f', '#fe8065', '#784554'],
    key: [-.85,.49,.25, '#ffc587', 3.47], fill: ['#decdff', '#ed9d79', 2.04],
    fog: ['#d9847b', 29, 145], stone: ['#ffdaec', .57, '#f2e5ff'], leaves: ['#226467', '#e35848'],
    air: ['lantern_sparks', 188, '#ffb647', .46],
  },
  'g12-u03': { // Green Living · mầm xuân
    family: 'eco_forest', sky: ['#57bbee', '#e1ffec', '#9dc892'],
    key: [-.38,1,.41, '#fff9dc', 2.75], fill: ['#d6fbff', '#abdc9d', 1.79],
    fog: ['#caf0d9', 42, 182], stone: ['#e3ffd4', .77, '#f1ffed'], leaves: ['#26895c', '#9ad74b'],
    air: ['blossom_petals', 178, '#d9ffbd', .28],
  },
  'g12-u04': { // Urbanisation · đồng hun
    family: 'crimson_dusk', sky: ['#443052', '#e88e62', '#80504c'],
    key: [.78,.54,.57, '#ffaa67', 3.29], fill: ['#ddd2fa', '#ec9971', 1.94],
    fog: ['#bc8068', 23, 128], stone: ['#f7dac4', .59, '#ffe6d5'], leaves: ['#64504c', '#ba6a49'],
    air: ['embers', 142, '#ff853f', .37],
  },
  'g12-u05': { // The World of Work · sân luyện võ
    family: 'autumn_scholar', sky: ['#446795', '#e9dbbf', '#8e94a7'],
    key: [.65,.82,-.12, '#ffdfae', 2.91], fill: ['#dde9ff', '#c6ac99', 1.98],
    fog: ['#c1c2c6', 38, 173], stone: ['#f1e8df', .79, '#e5ebf5'], leaves: ['#454e5e', '#be8f45'],
    air: ['golden_dust', 98, '#dea54b', .25],
  },
  'g12-u06': { // Artificial Intelligence · huyền cơ
    family: 'cyber_wuxia', sky: ['#0d092b', '#5647af', '#211848'],
    key: [.48,.72,-.58, '#7aeaff', 2.81], fill: ['#abaeff', '#bb8bec', 2.3],
    fog: ['#51418b', 28, 144], stone: ['#c7b6fc', .32, '#d4dfff'], leaves: ['#343688', '#965ef7'],
    air: ['digital_glyphs', 232, '#41eeff', .55],
  },
  'g12-u07': { // The World of Mass Media · bão mực
    family: 'obsidian_sanctum', sky: ['#181335', '#bd3455', '#3b1d43'],
    key: [-.35,.85,.57, '#ff8799', 2.78], fill: ['#a7c6ff', '#dc839a', 2.45],
    fog: ['#8a415f', 23, 134], stone: ['#dec4ef', .44, '#dedcff'], leaves: ['#4a305e', '#d54565'],
    air: ['ink_wisps', 138, '#fd2857', .51],
  },
  'g12-u08': { // Wildlife Conservation · rừng thượng nguồn
    family: 'misty_mountain', sky: ['#317a85', '#c5f1be', '#689888'],
    key: [-.49,.79,-.42, '#f9ffd7', 2.47], fill: ['#ccf7f7', '#a6c784', 1.96],
    fog: ['#97c6ad', 22, 120], stone: ['#cbe9c0', .85, '#edffdd'], leaves: ['#1a6451', '#6baa44'],
    air: ['fireflies', 162, '#b8ff6a', .35],
  },
  'g12-u09': { // Career Paths · đường chân trời
    family: 'courtyard_dawn', sky: ['#578bd3', '#ffdc86', '#bfaf8c'],
    key: [.61,.78,.74, '#ffe0a3', 3.16], fill: ['#e2f3ff', '#f7c491', 1.72],
    fog: ['#ebd9af', 43, 185], stone: ['#fff6d8', .75, '#fff7e1'], leaves: ['#557748', '#d2be54'],
    air: ['bamboo_leaves', 130, '#ffce4b', .31],
  },
  'g12-u10': { // Lifelong Learning · thiên hà kim mặc
    family: 'obsidian_sanctum', sky: ['#130a39', '#995db8', '#3f2853'],
    key: [-.52,.55,-.8, '#ffdc8f', 3.37], fill: ['#cac6ff', '#bb89d6', 2.28],
    fog: ['#90629d', 31, 164], stone: ['#e8d7ff', .46, '#f1e6ff'], leaves: ['#523b85', '#cc9c4e'],
    air: ['ink_wisps', 192, '#ffd05a', .52],
  },
};

export const BIOME_CATALOG: Readonly<Record<string, UnitBiomePreset>> = Object.freeze(
  Object.fromEntries(Object.entries(lessons).map(([unitId, row]) => [unitId, climate(unitId, row)])),
);

/** Unknown IDs indicate a config error. Never silently paint a different lesson. */
export function getBiomePreset(unitId: string): UnitBiomePreset {
  if (!Object.prototype.hasOwnProperty.call(BIOME_CATALOG, unitId)) {
    throw new RangeError(`Unknown Wulin biome: ${unitId}`);
  }
  return BIOME_CATALOG[unitId];
}

/** Combat stage accessor (Doc 06). */
export const BiomeCatalog = Object.freeze({ getBiome: getBiomePreset });
