import * as THREE from 'three';
import type { BiomeId } from '../assets/manifest';
import { hashChunkSeed, mulberry32 } from './rng';

export const BIOME_SPAN_KM = 4.0;
export const BIOME_BLEND_KM = 0.6;

export type RoadStyle =
  | 'highway'
  | 'snowy_pass'
  | 'cobblestone'
  | 'coastal_boardwalk'
  | 'synth_neon'
  | 'scenic_two_lane'
  | 'desert_canyon'
  | 'race_circuit'
  | 'flyover'
  | 'hill_crest'
  | 'offroad'
  | 'beach_road'
  | 'ring_road'
  | 'subway'
  | 'underbridge'
  | 'tunnel'
  | 'causeway'
  | 'hairpin';

export type TerrainProfile =
  | 'rolling'
  | 'alpine'
  | 'canyon'
  | 'coastal'
  | 'beach_cliff'
  | 'circuit';

let currentWorldSeed = Math.floor(Math.random() * 1_000_000) + 1;

export function setWorldSeed(seed: number): void {
  if (Number.isFinite(seed) && seed > 0) {
    currentWorldSeed = Math.floor(seed);
  }
}

export function getWorldSeed(): number {
  return currentWorldSeed;
}

export interface BiomeDefinition {
  id: BiomeId;
  name: string;
  subtitle: string;
  preferredRoads: RoadStyle[];
  terrainProfile: TerrainProfile;
  fogColor: number;
  skyColor: number;
  groundColor: number;
  hillPeakColor: number;
  shoulderColor: number;
  roadColor: number;
  sunColor: number;
  sunIntensity: number;
  hemiSkyColor: number;
  hemiGroundColor: number;
  hemiIntensity: number;
  headlightIntensity: number;
  waterSide?: boolean;
  accentHex: string;
}

export const BIOMES: BiomeDefinition[] = [
  {
    id: 'snow',
    name: 'Snowy Mountain Pass',
    subtitle: 'Alpine peaks • Warm cabins',
    preferredRoads: ['snowy_pass', 'tunnel', 'hill_crest', 'flyover'],
    terrainProfile: 'alpine',
    fogColor: 0x89b4e0,
    skyColor: 0x5c8fc4,
    groundColor: 0xeaf4ff,
    hillPeakColor: 0xbfe0ff,
    shoulderColor: 0x94a3b8,
    roadColor: 0x283548,
    sunColor: 0xfff7ed,
    sunIntensity: 1.5,
    hemiSkyColor: 0xe0f2fe,
    hemiGroundColor: 0x64748b,
    hemiIntensity: 1.0,
    headlightIntensity: 2.2,
    accentHex: '#7dd3fc',
  },
  {
    id: 'forest',
    name: 'Pine Forest',
    subtitle: 'Evergreen ridges • Hairpin switchbacks',
    preferredRoads: ['hairpin', 'offroad', 'scenic_two_lane', 'underbridge'],
    terrainProfile: 'rolling',
    fogColor: 0xa89268,
    skyColor: 0x7a7459,
    groundColor: 0x3b7a4a,
    hillPeakColor: 0x265c36,
    shoulderColor: 0x6b705c,
    roadColor: 0x27272a,
    sunColor: 0xfde047,
    sunIntensity: 1.6,
    hemiSkyColor: 0xfef08a,
    hemiGroundColor: 0x1b4332,
    hemiIntensity: 0.95,
    headlightIntensity: 1.8,
    accentHex: '#4ade80',
  },
  {
    id: 'autumn',
    name: 'Golden Autumn Woods',
    subtitle: 'Amber oaks • Harvest fields',
    preferredRoads: ['scenic_two_lane', 'cobblestone', 'highway'],
    terrainProfile: 'rolling',
    fogColor: 0xd99b66,
    skyColor: 0xb36a42,
    groundColor: 0x8c5a2b,
    hillPeakColor: 0xd97706,
    shoulderColor: 0x78716c,
    roadColor: 0x292524,
    sunColor: 0xfef08a,
    sunIntensity: 1.6,
    hemiSkyColor: 0xfde68a,
    hemiGroundColor: 0x7c2d12,
    hemiIntensity: 0.95,
    headlightIntensity: 1.7,
    accentHex: '#fb923c',
  },
  {
    id: 'desert',
    name: 'Red Rock Canyon',
    subtitle: 'Terracotta mesas • Cacti',
    preferredRoads: ['desert_canyon', 'offroad', 'hill_crest'],
    terrainProfile: 'canyon',
    fogColor: 0xe3a876,
    skyColor: 0xc97b49,
    groundColor: 0xd99b52,
    hillPeakColor: 0xb45309,
    shoulderColor: 0xa16207,
    roadColor: 0x453229,
    sunColor: 0xfffbeb,
    sunIntensity: 1.7,
    hemiSkyColor: 0xfef3c7,
    hemiGroundColor: 0x9a3412,
    hemiIntensity: 1.0,
    headlightIntensity: 1.5,
    accentHex: '#f59e0b',
  },
  {
    id: 'beach',
    name: 'Pacific Beach Cliffs',
    subtitle: 'Ocean surf • Causeway & cliff curves',
    preferredRoads: ['beach_road', 'causeway', 'coastal_boardwalk', 'hairpin'],
    terrainProfile: 'beach_cliff',
    fogColor: 0x7dd3fc,
    skyColor: 0x38bdf8,
    groundColor: 0xfde68a,
    hillPeakColor: 0x4d7c0f,
    shoulderColor: 0xd6d3d1,
    roadColor: 0x334155,
    sunColor: 0xfffbeb,
    sunIntensity: 1.7,
    hemiSkyColor: 0xe0f2fe,
    hemiGroundColor: 0xca8a04,
    hemiIntensity: 1.05,
    headlightIntensity: 1.5,
    waterSide: true,
    accentHex: '#22d3ee',
  },
  {
    id: 'suburban',
    name: 'Suburban Coast',
    subtitle: 'Ring roads • Underpasses & metro',
    preferredRoads: ['ring_road', 'underbridge', 'subway', 'highway'],
    terrainProfile: 'rolling',
    fogColor: 0xd994b8,
    skyColor: 0xa66fa1,
    groundColor: 0x5ea85b,
    hillPeakColor: 0x458b49,
    shoulderColor: 0xb8c0cc,
    roadColor: 0x334155,
    sunColor: 0xfecdd3,
    sunIntensity: 1.55,
    hemiSkyColor: 0xfde68a,
    hemiGroundColor: 0x3f6212,
    hemiIntensity: 1.0,
    headlightIntensity: 1.6,
    accentHex: '#f472b6',
  },
  {
    id: 'pirate',
    name: 'Pirate Cove / Docks',
    subtitle: 'Turquoise bay • Causeway & ships',
    preferredRoads: ['causeway', 'coastal_boardwalk', 'beach_road'],
    terrainProfile: 'coastal',
    fogColor: 0x67b8d6,
    skyColor: 0x3895ba,
    groundColor: 0xf2d096,
    hillPeakColor: 0x65a30d,
    shoulderColor: 0xa88b68,
    roadColor: 0x5c4632,
    sunColor: 0xfef9c3,
    sunIntensity: 1.65,
    hemiSkyColor: 0xbae6fd,
    hemiGroundColor: 0xb45309,
    hemiIntensity: 1.05,
    headlightIntensity: 1.4,
    waterSide: true,
    accentHex: '#38bdf8',
  },
  {
    id: 'medieval',
    name: 'Medieval Valley',
    subtitle: 'Violet twilight • Stone tunnels & keeps',
    preferredRoads: ['cobblestone', 'tunnel', 'underbridge'],
    terrainProfile: 'alpine',
    fogColor: 0x7e68ad,
    skyColor: 0x584487,
    groundColor: 0x4d7349,
    hillPeakColor: 0x64748b,
    shoulderColor: 0x78716c,
    roadColor: 0x44403c,
    sunColor: 0xe9d5ff,
    sunIntensity: 1.45,
    hemiSkyColor: 0xddd6fe,
    hemiGroundColor: 0x292524,
    hemiIntensity: 0.95,
    headlightIntensity: 2.2,
    accentHex: '#c084fc',
  },
  {
    id: 'speedway',
    name: 'Midnight Circuit',
    subtitle: 'Grandstands • Ring road & circuit',
    preferredRoads: ['race_circuit', 'ring_road', 'underbridge'],
    terrainProfile: 'circuit',
    fogColor: 0x64748b,
    skyColor: 0x334155,
    groundColor: 0x4d7c0f,
    hillPeakColor: 0x3f6212,
    shoulderColor: 0xef4444,
    roadColor: 0x1e293b,
    sunColor: 0xf8fafc,
    sunIntensity: 1.55,
    hemiSkyColor: 0xe2e8f0,
    hemiGroundColor: 0x1e293b,
    hemiIntensity: 1.0,
    headlightIntensity: 2.2,
    accentHex: '#ef4444',
  },
  {
    id: 'mushroom',
    name: 'Enchanted Glade',
    subtitle: 'Giant mushrooms • Mystic stone',
    preferredRoads: ['cobblestone', 'scenic_two_lane', 'synth_neon'],
    terrainProfile: 'rolling',
    fogColor: 0x5eead4,
    skyColor: 0x0f766e,
    groundColor: 0x15803d,
    hillPeakColor: 0x0d9488,
    shoulderColor: 0x6d28d9,
    roadColor: 0x1e293b,
    sunColor: 0xfde047,
    sunIntensity: 1.5,
    hemiSkyColor: 0x99f6e4,
    hemiGroundColor: 0x064e3b,
    hemiIntensity: 1.0,
    headlightIntensity: 2.1,
    accentHex: '#2dd4bf',
  },
  {
    id: 'surreal',
    name: 'Surreal Lofi Drift',
    subtitle: 'Neon synth • Subway & sky flyover',
    preferredRoads: ['synth_neon', 'subway', 'flyover'],
    terrainProfile: 'circuit',
    fogColor: 0x3d246c,
    skyColor: 0x231347,
    groundColor: 0x2a1e5c,
    hillPeakColor: 0x701a75,
    shoulderColor: 0x6d28d9,
    roadColor: 0x0f172a,
    sunColor: 0xf5d0fe,
    sunIntensity: 1.4,
    hemiSkyColor: 0xc084fc,
    hemiGroundColor: 0x0f172a,
    hemiIntensity: 0.95,
    headlightIntensity: 2.6,
    accentHex: '#e879f9',
  },
];

function buildShuffledDeck(cycleIndex: number, seed: number): number[] {
  const deck = BIOMES.map((_, i) => i);
  const rng = mulberry32(hashChunkSeed(cycleIndex, seed ^ 0x51f2));
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  return deck;
}

function getBiomeIndexForBlock(blockIndex: number): number {
  const n = BIOMES.length;
  const cycleIndex = Math.floor(blockIndex / n);
  const posInCycle = ((blockIndex % n) + n) % n;
  const deck = buildShuffledDeck(cycleIndex, currentWorldSeed);

  // Prevent boundary repeat between end of previous cycle and start of this cycle
  if (posInCycle === 0) {
    const prevDeck = buildShuffledDeck(cycleIndex - 1, currentWorldSeed);
    if (deck[0] === prevDeck[n - 1]) {
      [deck[0], deck[1]] = [deck[1], deck[0]];
    }
  } else if (posInCycle === 1) {
    const prevDeck = buildShuffledDeck(cycleIndex - 1, currentWorldSeed);
    if (deck[0] === prevDeck[n - 1]) {
      [deck[0], deck[1]] = [deck[1], deck[0]];
    }
  }

  return deck[posInCycle];
}

export function getRoadStyleAtKm(km: number): RoadStyle {
  const { primary } = getBiomeSampleAtKm(km);
  const stretch = Math.floor(km / 0.6);
  const r = mulberry32(hashChunkSeed(stretch, currentWorldSeed ^ 0x99a3))();
  if (r < 0.72) {
    const idx = Math.floor(
      mulberry32(hashChunkSeed(stretch, currentWorldSeed ^ 0x23b1))() *
        primary.preferredRoads.length
    );
    return primary.preferredRoads[idx];
  }
  const all: RoadStyle[] = [
    'highway',
    'snowy_pass',
    'cobblestone',
    'coastal_boardwalk',
    'synth_neon',
    'scenic_two_lane',
    'desert_canyon',
    'race_circuit',
    'flyover',
    'hill_crest',
    'offroad',
    'beach_road',
    'ring_road',
    'subway',
    'underbridge',
    'tunnel',
    'causeway',
    'hairpin',
  ];
  return all[Math.floor(r * all.length) % all.length];
}

export interface BlendedBiomeAtmosphere {
  primary: BiomeDefinition;
  next: BiomeDefinition;
  blendFactor: number;
  fogColor: THREE.Color;
  skyColor: THREE.Color;
  groundColor: THREE.Color;
  hillPeakColor: THREE.Color;
  shoulderColor: THREE.Color;
  roadColor: THREE.Color;
  sunColor: THREE.Color;
  sunIntensity: number;
  hemiSkyColor: THREE.Color;
  hemiGroundColor: THREE.Color;
  hemiIntensity: number;
  headlightIntensity: number;
}

const cA = new THREE.Color();
const cB = new THREE.Color();

function lerpColor(hexA: number, hexB: number, t: number, out: THREE.Color): THREE.Color {
  cA.setHex(hexA);
  cB.setHex(hexB);
  return out.copy(cA).lerp(cB, t);
}

export function getBiomeSampleAtKm(km: number): {
  primary: BiomeDefinition;
  next: BiomeDefinition;
  blendFactor: number;
  localKm: number;
} {
  const blockIdx = Math.floor(km / BIOME_SPAN_KM);
  const idx = getBiomeIndexForBlock(blockIdx);
  const nextIdx = getBiomeIndexForBlock(blockIdx + 1);
  const localKm = km - blockIdx * BIOME_SPAN_KM;

  const blendStart = BIOME_SPAN_KM - BIOME_BLEND_KM;
  const blendFactor =
    localKm > blendStart
      ? Math.min(1, Math.max(0, (localKm - blendStart) / BIOME_BLEND_KM))
      : 0;

  return {
    primary: BIOMES[idx],
    next: BIOMES[nextIdx],
    blendFactor,
    localKm,
  };
}

export function computeBlendedAtmosphere(
  km: number,
  out?: BlendedBiomeAtmosphere
): BlendedBiomeAtmosphere {
  const { primary, next, blendFactor } = getBiomeSampleAtKm(km);
  const t = blendFactor * blendFactor * (3 - 2 * blendFactor);

  const target: BlendedBiomeAtmosphere = out ?? {
    primary,
    next,
    blendFactor,
    fogColor: new THREE.Color(),
    skyColor: new THREE.Color(),
    groundColor: new THREE.Color(),
    hillPeakColor: new THREE.Color(),
    shoulderColor: new THREE.Color(),
    roadColor: new THREE.Color(),
    sunColor: new THREE.Color(),
    sunIntensity: 1,
    hemiSkyColor: new THREE.Color(),
    hemiGroundColor: new THREE.Color(),
    hemiIntensity: 1,
    headlightIntensity: 1,
  };

  target.primary = primary;
  target.next = next;
  target.blendFactor = blendFactor;

  lerpColor(primary.fogColor, next.fogColor, t, target.fogColor);
  lerpColor(primary.skyColor, next.skyColor, t, target.skyColor);
  lerpColor(primary.groundColor, next.groundColor, t, target.groundColor);
  lerpColor(primary.hillPeakColor, next.hillPeakColor, t, target.hillPeakColor);
  lerpColor(primary.shoulderColor, next.shoulderColor, t, target.shoulderColor);
  lerpColor(primary.roadColor, next.roadColor, t, target.roadColor);
  lerpColor(primary.sunColor, next.sunColor, t, target.sunColor);
  lerpColor(primary.hemiSkyColor, next.hemiSkyColor, t, target.hemiSkyColor);
  lerpColor(primary.hemiGroundColor, next.hemiGroundColor, t, target.hemiGroundColor);

  target.sunIntensity = THREE.MathUtils.lerp(primary.sunIntensity, next.sunIntensity, t);
  target.hemiIntensity = THREE.MathUtils.lerp(primary.hemiIntensity, next.hemiIntensity, t);
  target.headlightIntensity = THREE.MathUtils.lerp(
    primary.headlightIntensity,
    next.headlightIntensity,
    t
  );

  return target;
}
