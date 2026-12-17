export type VehicleFallbackStyle = 'sedan' | 'sports' | 'van' | 'truck' | 'racer';

export interface VehicleManifestEntry {
  id: string;
  name: string;
  kit: 'car-kit' | 'toy-car-kit';
  path: string;
  targetLength: number;
  rotationY: number;
  accentColor: number;
  style: VehicleFallbackStyle;
  topSpeedKmh: number;
  accelRate: number;
  handling: number;
  tierLabel: string;
}

export type PropFallbackKind =
  | 'pine'
  | 'tree'
  | 'palm'
  | 'building'
  | 'tower'
  | 'rock'
  | 'crystal'
  | 'lamp'
  | 'prop';

export interface PropManifestEntry {
  id: string;
  path: string;
  targetHeight: number;
  rotationY?: number;
  fallbackKind: PropFallbackKind;
  fallbackColor: number;
  scaleJitter?: [number, number];
}

export const VEHICLE_MANIFEST: VehicleManifestEntry[] = [
  {
    id: 'van',
    name: 'Chill Camper Van',
    kit: 'car-kit',
    path: '/assets/vehicles/car-kit/van.glb',
    targetLength: 4.5,
    rotationY: Math.PI,
    accentColor: 0x98c379,
    style: 'van',
    topSpeedKmh: 135,
    accelRate: 1.8,
    handling: 1.1,
    tierLabel: '135 km/h • Chill',
  },
  {
    id: 'truck',
    name: 'Highway Pickup',
    kit: 'car-kit',
    path: '/assets/vehicles/car-kit/truck.glb',
    targetLength: 4.5,
    rotationY: Math.PI,
    accentColor: 0xd19a66,
    style: 'truck',
    topSpeedKmh: 145,
    accelRate: 2.1,
    handling: 1.15,
    tierLabel: '145 km/h • Heavy',
  },
  {
    id: 'sedan',
    name: 'Midnight Sedan',
    kit: 'car-kit',
    path: '/assets/vehicles/car-kit/sedan.glb',
    targetLength: 4.2,
    rotationY: Math.PI,
    accentColor: 0x6c9bd2,
    style: 'sedan',
    topSpeedKmh: 160,
    accelRate: 2.4,
    handling: 1.3,
    tierLabel: '160 km/h • Balanced',
  },
  {
    id: 'taxi',
    name: 'Night Taxi',
    kit: 'car-kit',
    path: '/assets/vehicles/car-kit/taxi.glb',
    targetLength: 4.2,
    rotationY: Math.PI,
    accentColor: 0xf4c44e,
    style: 'sedan',
    topSpeedKmh: 165,
    accelRate: 2.6,
    handling: 1.38,
    tierLabel: '165 km/h • Nimble',
  },
  {
    id: 'suv-luxury',
    name: 'Cruiser SUV',
    kit: 'car-kit',
    path: '/assets/vehicles/car-kit/suv-luxury.glb',
    targetLength: 4.4,
    rotationY: Math.PI,
    accentColor: 0x56b6c2,
    style: 'van',
    topSpeedKmh: 170,
    accelRate: 2.45,
    handling: 1.28,
    tierLabel: '170 km/h • Smooth',
  },
  {
    id: 'hatchback-sports',
    name: 'Hot Hatch',
    kit: 'car-kit',
    path: '/assets/vehicles/car-kit/hatchback-sports.glb',
    targetLength: 3.9,
    rotationY: Math.PI,
    accentColor: 0xe5c07b,
    style: 'sedan',
    topSpeedKmh: 178,
    accelRate: 2.9,
    handling: 1.55,
    tierLabel: '178 km/h • Agile',
  },
  {
    id: 'vehicle-vintage-racer',
    name: 'Vintage Roadster',
    kit: 'toy-car-kit',
    path: '/assets/vehicles/toy-car-kit/vehicle-vintage-racer.glb',
    targetLength: 3.9,
    rotationY: 0,
    accentColor: 0x7bc6a4,
    style: 'racer',
    topSpeedKmh: 185,
    accelRate: 2.8,
    handling: 1.6,
    tierLabel: '185 km/h • Classic',
  },
  {
    id: 'sedan-sports',
    name: 'Lo-Fi Coupe',
    kit: 'car-kit',
    path: '/assets/vehicles/car-kit/sedan-sports.glb',
    targetLength: 4.2,
    rotationY: Math.PI,
    accentColor: 0xe06c75,
    style: 'sports',
    topSpeedKmh: 195,
    accelRate: 3.2,
    handling: 1.52,
    tierLabel: '195 km/h • Sport',
  },
  {
    id: 'vehicle-racer',
    name: 'Toy Racer',
    kit: 'toy-car-kit',
    path: '/assets/vehicles/toy-car-kit/vehicle-racer.glb',
    targetLength: 3.8,
    rotationY: 0,
    accentColor: 0xff6b6b,
    style: 'racer',
    topSpeedKmh: 205,
    accelRate: 3.5,
    handling: 1.72,
    tierLabel: '205 km/h • Turbo',
  },
  {
    id: 'race-future',
    name: 'Synth Future',
    kit: 'car-kit',
    path: '/assets/vehicles/car-kit/race-future.glb',
    targetLength: 4.4,
    rotationY: Math.PI,
    accentColor: 0xc678dd,
    style: 'sports',
    topSpeedKmh: 225,
    accelRate: 3.9,
    handling: 1.68,
    tierLabel: '225 km/h • Hyper',
  },
];

export const ROAD_PROP_MANIFEST: Record<string, PropManifestEntry> = {
  lightPostModern: {
    id: 'lightPostModern',
    path: '/assets/road/racing-kit/lightPostModern.glb',
    targetHeight: 6.5,
    fallbackKind: 'lamp',
    fallbackColor: 0x9aa4b2,
  },
  lightPostLarge: {
    id: 'lightPostLarge',
    path: '/assets/road/racing-kit/lightPostLarge.glb',
    targetHeight: 7.0,
    fallbackKind: 'lamp',
    fallbackColor: 0x8b95a5,
  },
  overheadLights: {
    id: 'overheadLights',
    path: '/assets/road/racing-kit/overheadLights.glb',
    targetHeight: 6.8,
    fallbackKind: 'lamp',
    fallbackColor: 0xfef08a,
  },
  barrierRed: {
    id: 'barrierRed',
    path: '/assets/road/racing-kit/barrierRed.glb',
    targetHeight: 1.1,
    fallbackKind: 'prop',
    fallbackColor: 0xd9534f,
  },
  barrierWhite: {
    id: 'barrierWhite',
    path: '/assets/road/racing-kit/barrierWhite.glb',
    targetHeight: 1.1,
    fallbackKind: 'prop',
    fallbackColor: 0xe2e8f0,
  },
  billboard: {
    id: 'billboard',
    path: '/assets/road/racing-kit/billboard.glb',
    targetHeight: 5.5,
    fallbackKind: 'prop',
    fallbackColor: 0x475569,
  },
};

export type BiomeId =
  | 'snow'
  | 'forest'
  | 'autumn'
  | 'desert'
  | 'beach'
  | 'suburban'
  | 'pirate'
  | 'medieval'
  | 'speedway'
  | 'mushroom'
  | 'surreal';

export const BIOME_PROP_MANIFEST: Record<BiomeId, PropManifestEntry[]> = {
  snow: [
    { id: 'tree-snow-a', path: '/assets/biomes/snow/holiday-kit/tree-snow-a.glb', targetHeight: 6.5, fallbackKind: 'pine', fallbackColor: 0xdbeafe, scaleJitter: [0.85, 1.3] },
    { id: 'tree-snow-b', path: '/assets/biomes/snow/holiday-kit/tree-snow-b.glb', targetHeight: 5.8, fallbackKind: 'pine', fallbackColor: 0xc7d2fe, scaleJitter: [0.85, 1.25] },
    { id: 'tree-decorated-snow', path: '/assets/biomes/snow/holiday-kit/tree-decorated-snow.glb', targetHeight: 6.2, fallbackKind: 'pine', fallbackColor: 0x93c5fd, scaleJitter: [0.9, 1.15] },
    { id: 'snowman', path: '/assets/biomes/snow/holiday-kit/snowman.glb', targetHeight: 2.3, fallbackKind: 'prop', fallbackColor: 0xf8fafc },
    { id: 'lantern', path: '/assets/biomes/snow/holiday-kit/lantern.glb', targetHeight: 2.4, fallbackKind: 'lamp', fallbackColor: 0xfbbf24 },
    { id: 'rocks-large', path: '/assets/biomes/snow/holiday-kit/rocks-large.glb', targetHeight: 2.6, fallbackKind: 'rock', fallbackColor: 0x94a3b8, scaleJitter: [0.8, 1.4] },
    { id: 'cabin-roof-snow', path: '/assets/biomes/snow/holiday-kit/cabin-roof-snow.glb', targetHeight: 4.5, fallbackKind: 'building', fallbackColor: 0x92400e },
    { id: 'reindeer', path: '/assets/biomes/snow/holiday-kit/reindeer.glb', targetHeight: 2.2, fallbackKind: 'prop', fallbackColor: 0xb45309 },
    { id: 'candy-cane-red', path: '/assets/biomes/snow/holiday-kit/candy-cane-red.glb', targetHeight: 2.8, fallbackKind: 'prop', fallbackColor: 0xef4444 },
    { id: 'snow-detail-crystal-large', path: '/assets/biomes/snow/tower-defense-kit/snow-detail-crystal-large.glb', targetHeight: 3.4, fallbackKind: 'crystal', fallbackColor: 0x7dd3fc },
  ],
  forest: [
    { id: 'tree_pineTallA', path: '/assets/biomes/forest/nature-kit/tree_pineTallA.glb', targetHeight: 8.5, fallbackKind: 'pine', fallbackColor: 0x2d6a4f, scaleJitter: [0.85, 1.3] },
    { id: 'tree_pineTallB', path: '/assets/biomes/forest/nature-kit/tree_pineTallB.glb', targetHeight: 8.0, fallbackKind: 'pine', fallbackColor: 0x1b4332, scaleJitter: [0.85, 1.25] },
    { id: 'tree_pineDefaultA', path: '/assets/biomes/forest/nature-kit/tree_pineDefaultA.glb', targetHeight: 6.5, fallbackKind: 'pine', fallbackColor: 0x40916c, scaleJitter: [0.8, 1.2] },
    { id: 'tree_oak', path: '/assets/biomes/forest/nature-kit/tree_oak.glb', targetHeight: 6.8, fallbackKind: 'tree', fallbackColor: 0x52b788, scaleJitter: [0.85, 1.2] },
    { id: 'rock_largeA', path: '/assets/biomes/forest/nature-kit/rock_largeA.glb', targetHeight: 2.4, fallbackKind: 'rock', fallbackColor: 0x6b7280, scaleJitter: [0.8, 1.4] },
    { id: 'rock_tallA', path: '/assets/biomes/forest/nature-kit/rock_tallA.glb', targetHeight: 4.0, fallbackKind: 'rock', fallbackColor: 0x4b5563 },
    { id: 'log_stack', path: '/assets/biomes/forest/nature-kit/log_stack.glb', targetHeight: 1.6, fallbackKind: 'prop', fallbackColor: 0x92400e },
    { id: 'tent_detailedClosed', path: '/assets/biomes/forest/nature-kit/tent_detailedClosed.glb', targetHeight: 2.6, fallbackKind: 'prop', fallbackColor: 0xd97706 },
    { id: 'campfire_stones', path: '/assets/biomes/forest/nature-kit/campfire_stones.glb', targetHeight: 1.4, fallbackKind: 'prop', fallbackColor: 0xf97316 },
  ],
  autumn: [
    { id: 'tree_oak_fall', path: '/assets/biomes/autumn/nature-kit/tree_oak_fall.glb', targetHeight: 7.0, fallbackKind: 'tree', fallbackColor: 0xf59e0b, scaleJitter: [0.85, 1.25] },
    { id: 'tree_cone_fall', path: '/assets/biomes/autumn/nature-kit/tree_cone_fall.glb', targetHeight: 6.8, fallbackKind: 'pine', fallbackColor: 0xea580c, scaleJitter: [0.85, 1.2] },
    { id: 'tree_detailed_fall', path: '/assets/biomes/autumn/nature-kit/tree_detailed_fall.glb', targetHeight: 7.4, fallbackKind: 'tree', fallbackColor: 0xdc2626 },
    { id: 'tree_tall_fall', path: '/assets/biomes/autumn/nature-kit/tree_tall_fall.glb', targetHeight: 8.2, fallbackKind: 'tree', fallbackColor: 0xd97706 },
    { id: 'crops_wheatStageB', path: '/assets/biomes/autumn/nature-kit/crops_wheatStageB.glb', targetHeight: 2.0, fallbackKind: 'prop', fallbackColor: 0xfbbf24 },
    { id: 'crop_pumpkin', path: '/assets/biomes/autumn/nature-kit/crop_pumpkin.glb', targetHeight: 1.4, fallbackKind: 'prop', fallbackColor: 0xf97316 },
    { id: 'log_stackLarge', path: '/assets/biomes/autumn/nature-kit/log_stackLarge.glb', targetHeight: 2.2, fallbackKind: 'prop', fallbackColor: 0x78350f },
    { id: 'fence_planks', path: '/assets/biomes/autumn/nature-kit/fence_planks.glb', targetHeight: 1.8, fallbackKind: 'prop', fallbackColor: 0x92400e },
  ],
  desert: [
    { id: 'cactus_tall', path: '/assets/biomes/desert/nature-kit/cactus_tall.glb', targetHeight: 5.2, fallbackKind: 'pine', fallbackColor: 0x4d7c0f, scaleJitter: [0.85, 1.3] },
    { id: 'cactus_short', path: '/assets/biomes/desert/nature-kit/cactus_short.glb', targetHeight: 3.2, fallbackKind: 'pine', fallbackColor: 0x65a30d },
    { id: 'cliff_block_rock', path: '/assets/biomes/desert/nature-kit/cliff_block_rock.glb', targetHeight: 5.5, fallbackKind: 'rock', fallbackColor: 0xc2410c, scaleJitter: [0.9, 1.35] },
    { id: 'rock_tallE', path: '/assets/biomes/desert/nature-kit/rock_tallE.glb', targetHeight: 4.8, fallbackKind: 'rock', fallbackColor: 0xd97706 },
    { id: 'rock_largeD', path: '/assets/biomes/desert/nature-kit/rock_largeD.glb', targetHeight: 3.2, fallbackKind: 'rock', fallbackColor: 0xb45309 },
    { id: 'statue_obelisk', path: '/assets/biomes/desert/nature-kit/statue_obelisk.glb', targetHeight: 6.2, fallbackKind: 'tower', fallbackColor: 0xd6d3d1 },
    { id: 'sand-rocks', path: '/assets/biomes/desert/hexagon-kit/sand-rocks.glb', targetHeight: 3.5, fallbackKind: 'rock', fallbackColor: 0xeab308 },
  ],
  beach: [
    { id: 'tree_palm', path: '/assets/biomes/pirate/nature-kit/tree_palm.glb', targetHeight: 7.2, fallbackKind: 'palm', fallbackColor: 0x4ade80, scaleJitter: [0.85, 1.3] },
    { id: 'tree_palmTall', path: '/assets/biomes/pirate/nature-kit/tree_palmTall.glb', targetHeight: 8.6, fallbackKind: 'palm', fallbackColor: 0x22c55e, scaleJitter: [0.9, 1.25] },
    { id: 'tree_palmBend', path: '/assets/biomes/pirate/nature-kit/tree_palmBend.glb', targetHeight: 6.8, fallbackKind: 'palm', fallbackColor: 0x86efac },
    { id: 'cliff_block_rock', path: '/assets/biomes/desert/nature-kit/cliff_block_rock.glb', targetHeight: 5.5, fallbackKind: 'rock', fallbackColor: 0x94a3b8, scaleJitter: [0.9, 1.3] },
    { id: 'water-rocks', path: '/assets/biomes/pirate/hexagon-kit/water-rocks.glb', targetHeight: 3.2, fallbackKind: 'rock', fallbackColor: 0x64748b },
    { id: 'canoe', path: '/assets/biomes/pirate/nature-kit/canoe.glb', targetHeight: 1.4, fallbackKind: 'prop', fallbackColor: 0xb45309 },
  ],
  suburban: [
    { id: 'building-type-a', path: '/assets/biomes/suburban/city-kit-suburban/building-type-a.glb', targetHeight: 6.2, fallbackKind: 'building', fallbackColor: 0xfca5a5 },
    { id: 'building-type-b', path: '/assets/biomes/suburban/city-kit-suburban/building-type-b.glb', targetHeight: 6.4, fallbackKind: 'building', fallbackColor: 0xa5b4fc },
    { id: 'building-type-c', path: '/assets/biomes/suburban/city-kit-suburban/building-type-c.glb', targetHeight: 6.5, fallbackKind: 'building', fallbackColor: 0xfcd34d },
    { id: 'building-type-d', path: '/assets/biomes/suburban/city-kit-suburban/building-type-d.glb', targetHeight: 6.0, fallbackKind: 'building', fallbackColor: 0x86efac },
    { id: 'building-type-f', path: '/assets/biomes/suburban/city-kit-suburban/building-type-f.glb', targetHeight: 6.8, fallbackKind: 'building', fallbackColor: 0x93c5fd },
    { id: 'building-type-h', path: '/assets/biomes/suburban/city-kit-suburban/building-type-h.glb', targetHeight: 6.3, fallbackKind: 'building', fallbackColor: 0xf9a8d4 },
    { id: 'building-type-k', path: '/assets/biomes/suburban/city-kit-suburban/building-type-k.glb', targetHeight: 5.8, fallbackKind: 'building', fallbackColor: 0xfdba74 },
    { id: 'building-type-r', path: '/assets/biomes/suburban/city-kit-suburban/building-type-r.glb', targetHeight: 6.6, fallbackKind: 'building', fallbackColor: 0xc4b5fd },
    { id: 'tree-large', path: '/assets/biomes/suburban/city-kit-suburban/tree-large.glb', targetHeight: 5.5, fallbackKind: 'tree', fallbackColor: 0x65a30d, scaleJitter: [0.85, 1.2] },
    { id: 'tree-small', path: '/assets/biomes/suburban/city-kit-suburban/tree-small.glb', targetHeight: 3.8, fallbackKind: 'tree', fallbackColor: 0x84cc16 },
    { id: 'fence', path: '/assets/biomes/suburban/city-kit-suburban/fence.glb', targetHeight: 1.4, fallbackKind: 'prop', fallbackColor: 0xf1f5f9 },
  ],
  pirate: [
    { id: 'tree_palm', path: '/assets/biomes/pirate/nature-kit/tree_palm.glb', targetHeight: 6.8, fallbackKind: 'palm', fallbackColor: 0x4ade80, scaleJitter: [0.85, 1.25] },
    { id: 'tree_palmTall', path: '/assets/biomes/pirate/nature-kit/tree_palmTall.glb', targetHeight: 8.0, fallbackKind: 'palm', fallbackColor: 0x22c55e, scaleJitter: [0.9, 1.2] },
    { id: 'tree_palmBend', path: '/assets/biomes/pirate/nature-kit/tree_palmBend.glb', targetHeight: 6.5, fallbackKind: 'palm', fallbackColor: 0x86efac },
    { id: 'building-dock', path: '/assets/biomes/pirate/hexagon-kit/building-dock.glb', targetHeight: 3.8, fallbackKind: 'building', fallbackColor: 0xb45309 },
    { id: 'building-port', path: '/assets/biomes/pirate/hexagon-kit/building-port.glb', targetHeight: 4.5, fallbackKind: 'building', fallbackColor: 0x92400e },
    { id: 'unit-ship', path: '/assets/biomes/pirate/hexagon-kit/unit-ship.glb', targetHeight: 4.2, fallbackKind: 'prop', fallbackColor: 0x78350f },
    { id: 'unit-ship-large', path: '/assets/biomes/pirate/hexagon-kit/unit-ship-large.glb', targetHeight: 5.5, fallbackKind: 'prop', fallbackColor: 0x78350f },
    { id: 'barrel', path: '/assets/biomes/pirate/platformer-kit/barrel.glb', targetHeight: 1.5, fallbackKind: 'prop', fallbackColor: 0xa16207 },
    { id: 'chest', path: '/assets/biomes/pirate/platformer-kit/chest.glb', targetHeight: 1.4, fallbackKind: 'prop', fallbackColor: 0xf59e0b },
  ],
  medieval: [
    { id: 'tower-round-bottom-a', path: '/assets/biomes/medieval/tower-defense-kit/tower-round-bottom-a.glb', targetHeight: 6.5, fallbackKind: 'tower', fallbackColor: 0x94a3b8 },
    { id: 'tower-round-roof-a', path: '/assets/biomes/medieval/tower-defense-kit/tower-round-roof-a.glb', targetHeight: 7.5, fallbackKind: 'tower', fallbackColor: 0x7c3aed },
    { id: 'tower-square-bottom-a', path: '/assets/biomes/medieval/tower-defense-kit/tower-square-bottom-a.glb', targetHeight: 6.8, fallbackKind: 'tower', fallbackColor: 0x64748b },
    { id: 'building-castle', path: '/assets/biomes/medieval/hexagon-kit/building-castle.glb', targetHeight: 6.8, fallbackKind: 'tower', fallbackColor: 0x94a3b8 },
    { id: 'building-mill', path: '/assets/biomes/medieval/hexagon-kit/building-mill.glb', targetHeight: 5.5, fallbackKind: 'building', fallbackColor: 0xb45309 },
    { id: 'building-village', path: '/assets/biomes/medieval/hexagon-kit/building-village.glb', targetHeight: 4.5, fallbackKind: 'building', fallbackColor: 0xd97706 },
    { id: 'detail-tree-large', path: '/assets/biomes/medieval/tower-defense-kit/detail-tree-large.glb', targetHeight: 5.8, fallbackKind: 'tree', fallbackColor: 0x3b5249, scaleJitter: [0.85, 1.25] },
    { id: 'detail-rocks-large', path: '/assets/biomes/medieval/tower-defense-kit/detail-rocks-large.glb', targetHeight: 2.5, fallbackKind: 'rock', fallbackColor: 0x475569 },
    { id: 'wood-structure', path: '/assets/biomes/medieval/tower-defense-kit/wood-structure.glb', targetHeight: 3.4, fallbackKind: 'prop', fallbackColor: 0x78350f },
  ],
  speedway: [
    { id: 'grandStand', path: '/assets/biomes/speedway/racing-kit/grandStand.glb', targetHeight: 6.0, fallbackKind: 'building', fallbackColor: 0xef4444 },
    { id: 'grandStandCovered', path: '/assets/biomes/speedway/racing-kit/grandStandCovered.glb', targetHeight: 7.0, fallbackKind: 'building', fallbackColor: 0x3b82f6 },
    { id: 'bannerTowerRed', path: '/assets/biomes/speedway/racing-kit/bannerTowerRed.glb', targetHeight: 7.5, fallbackKind: 'tower', fallbackColor: 0xef4444 },
    { id: 'bannerTowerGreen', path: '/assets/biomes/speedway/racing-kit/bannerTowerGreen.glb', targetHeight: 7.5, fallbackKind: 'tower', fallbackColor: 0x22c55e },
    { id: 'pitsGarage', path: '/assets/biomes/speedway/racing-kit/pitsGarage.glb', targetHeight: 5.5, fallbackKind: 'building', fallbackColor: 0xe2e8f0 },
    { id: 'flagCheckers', path: '/assets/biomes/speedway/racing-kit/flagCheckers.glb', targetHeight: 3.5, fallbackKind: 'prop', fallbackColor: 0xf8fafc },
    { id: 'tent', path: '/assets/biomes/speedway/racing-kit/tent.glb', targetHeight: 3.8, fallbackKind: 'prop', fallbackColor: 0x38bdf8 },
  ],
  mushroom: [
    { id: 'mushroom_redGroup', path: '/assets/biomes/mushroom/nature-kit/mushroom_redGroup.glb', targetHeight: 3.6, fallbackKind: 'crystal', fallbackColor: 0xef4444, scaleJitter: [0.9, 1.4] },
    { id: 'mushroom_tanGroup', path: '/assets/biomes/mushroom/nature-kit/mushroom_tanGroup.glb', targetHeight: 3.4, fallbackKind: 'crystal', fallbackColor: 0xfbbf24, scaleJitter: [0.9, 1.35] },
    { id: 'tree_fat', path: '/assets/biomes/mushroom/nature-kit/tree_fat.glb', targetHeight: 7.2, fallbackKind: 'tree', fallbackColor: 0x14b8a6 },
    { id: 'statue_ring', path: '/assets/biomes/mushroom/nature-kit/statue_ring.glb', targetHeight: 5.5, fallbackKind: 'tower', fallbackColor: 0xa855f7 },
    { id: 'flower_purpleA', path: '/assets/biomes/mushroom/nature-kit/flower_purpleA.glb', targetHeight: 1.8, fallbackKind: 'prop', fallbackColor: 0xd946ef },
    { id: 'mushrooms', path: '/assets/biomes/mushroom/platformer-kit/mushrooms.glb', targetHeight: 2.6, fallbackKind: 'crystal', fallbackColor: 0xf43f5e },
    { id: 'heart', path: '/assets/biomes/mushroom/platformer-kit/heart.glb', targetHeight: 2.2, fallbackKind: 'crystal', fallbackColor: 0xfb7185 },
    { id: 'hedge', path: '/assets/biomes/mushroom/platformer-kit/hedge.glb', targetHeight: 2.5, fallbackKind: 'prop', fallbackColor: 0x10b981 },
  ],
  surreal: [
    { id: 'building-wizard-tower', path: '/assets/biomes/surreal/hexagon-kit/building-wizard-tower.glb', targetHeight: 7.5, fallbackKind: 'tower', fallbackColor: 0xc084fc },
    { id: 'stone-mountain', path: '/assets/biomes/surreal/hexagon-kit/stone-mountain.glb', targetHeight: 5.5, fallbackKind: 'crystal', fallbackColor: 0x818cf8 },
    { id: 'block-moving-blue', path: '/assets/biomes/surreal/platformer-kit/block-moving-blue.glb', targetHeight: 2.4, fallbackKind: 'crystal', fallbackColor: 0x38bdf8 },
    { id: 'block-grass-hexagon', path: '/assets/biomes/surreal/platformer-kit/block-grass-hexagon.glb', targetHeight: 3.0, fallbackKind: 'crystal', fallbackColor: 0xf472b6 },
    { id: 'star', path: '/assets/biomes/surreal/platformer-kit/star.glb', targetHeight: 2.4, fallbackKind: 'crystal', fallbackColor: 0xfef08a },
    { id: 'jewel', path: '/assets/biomes/surreal/platformer-kit/jewel.glb', targetHeight: 2.5, fallbackKind: 'crystal', fallbackColor: 0x2dd4bf },
    { id: 'coin-gold', path: '/assets/biomes/surreal/platformer-kit/coin-gold.glb', targetHeight: 2.2, fallbackKind: 'crystal', fallbackColor: 0xfacc15 },
    { id: 'enemy-ufo-a', path: '/assets/biomes/surreal/tower-defense-kit/enemy-ufo-a.glb', targetHeight: 3.2, fallbackKind: 'crystal', fallbackColor: 0x38bdf8 },
    { id: 'enemy-ufo-b', path: '/assets/biomes/surreal/tower-defense-kit/enemy-ufo-b.glb', targetHeight: 3.2, fallbackKind: 'crystal', fallbackColor: 0xe879f9 },
  ],
};

export function getVehicleEntry(vehicleId: string): VehicleManifestEntry {
  return (
    VEHICLE_MANIFEST.find((v) => v.id === vehicleId) ?? VEHICLE_MANIFEST[0]
  );
}
