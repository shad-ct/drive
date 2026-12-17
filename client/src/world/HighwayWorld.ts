import * as THREE from 'three';
import {
  BIOME_PROP_MANIFEST,
  PropManifestEntry,
  ROAD_PROP_MANIFEST,
} from '../assets/manifest';
import { loadPropModel, preloadCommonAssets } from '../assets/loader';
import {
  type RoadStyle,
  type TerrainProfile,
  computeBlendedAtmosphere,
  getBiomeSampleAtKm,
  getRoadStyleAtKm,
  getWorldSeed,
} from './biomes';
import { hashChunkSeed, mulberry32 } from './rng';

export const ROAD_HALF_WIDTH = 7.0;
export const LANE_MAX_X = 5.4;
export const CHUNK_LENGTH = 20; // meters
export const CHUNK_KM = CHUNK_LENGTH / 1000; // 0.02 km
export const CHUNKS_BEHIND = 3;
export const CHUNKS_AHEAD = 8;
export const TOTAL_CHUNKS = CHUNKS_BEHIND + CHUNKS_AHEAD + 1;

export function laneToWorldX(lane: number): number {
  return THREE.MathUtils.clamp(lane, -1, 1) * LANE_MAX_X;
}

export function kmToWorldZ(entityKm: number, playerKm: number): number {
  return -(entityKm - playerKm) * 1000;
}

function sampleTerrainHeight(
  distFromRoadEdge: number,
  worldMetersZ: number,
  side: -1 | 1,
  profile: TerrainProfile
): number {
  if (distFromRoadEdge <= 2.2) return 0;
  if (profile === 'coastal' && side > 0 && distFromRoadEdge > 6.5) {
    return -0.35;
  }
  if (profile === 'circuit') {
    const ramp = THREE.MathUtils.clamp((distFromRoadEdge - 10) / 14, 0, 1);
    return ramp * 1.4; // flat infield for grandstands, gentle outer berm
  }

  const ramp = THREE.MathUtils.clamp((distFromRoadEdge - 2.2) / 14, 0, 1);
  const w1 = Math.sin(worldMetersZ * 0.032 + side * 1.4);
  const w2 = Math.cos(worldMetersZ * 0.078 - distFromRoadEdge * 0.09);
  const w3 = Math.sin(worldMetersZ * 0.014 + distFromRoadEdge * 0.05 + side * 2.1);

  let raw = Math.max(0, w1 * 2.2 + w2 * 1.1 + w3 * 2.8 + 1.1);
  if (profile === 'alpine') {
    raw *= 1.45;
  } else if (profile === 'canyon') {
    // Stepped mesa / canyon walls
    raw = raw > 2.4 ? 4.8 : raw * 0.45;
  }
  return raw * ramp * ramp;
}

type ZoneTheme = 'clearing' | 'grove' | 'settlement' | 'ridge';

function pickZoneTheme(chunkIndex: number): ZoneTheme {
  const zoneBucket = Math.floor(chunkIndex / 6);
  const r = mulberry32(hashChunkSeed(zoneBucket, getWorldSeed() ^ 0x777))();
  if (r < 0.25) return 'clearing';
  if (r < 0.55) return 'grove';
  if (r < 0.8) return 'settlement';
  return 'ridge';
}

export interface RoadHazard {
  km: number;
  lane: number;
  radiusX: number;
}

interface PooledChunk {
  group: THREE.Group;
  propsGroup: THREE.Group;
  roadDecorGroup: THREE.Group;
  roadMesh: THREE.Mesh<THREE.BoxGeometry, THREE.MeshStandardMaterial>;
  leftTerrain: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshStandardMaterial>;
  rightTerrain: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshStandardMaterial>;
  shoulderLeft: THREE.Mesh<THREE.BoxGeometry, THREE.MeshStandardMaterial>;
  shoulderRight: THREE.Mesh<THREE.BoxGeometry, THREE.MeshStandardMaterial>;
  waterStrip: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshStandardMaterial>;
  hazards: RoadHazard[];
  assignedIndex: number;
  assignedSeed: number;
  generation: number;
}

const TERRAIN_WIDTH = 44;
const TERRAIN_SEG_X = 8;
const TERRAIN_SEG_Z = 5;

export class HighwayWorld {
  public readonly group = new THREE.Group();
  private readonly chunks: PooledChunk[] = [];

  private readonly roadGeo = new THREE.BoxGeometry(ROAD_HALF_WIDTH * 2, 0.2, CHUNK_LENGTH);
  private readonly shoulderGeo = new THREE.BoxGeometry(1.1, 0.28, CHUNK_LENGTH);
  private readonly waterGeo = new THREE.PlaneGeometry(38, CHUNK_LENGTH);
  private readonly dashGeo = new THREE.PlaneGeometry(0.22, 4.4);
  private readonly solidCenterGeo = new THREE.PlaneGeometry(0.18, CHUNK_LENGTH);
  private readonly edgeLineGeo = new THREE.PlaneGeometry(0.24, CHUNK_LENGTH);
  private readonly plankSeamGeo = new THREE.PlaneGeometry(ROAD_HALF_WIDTH * 2 - 0.6, 0.16);
  private readonly railPostGeo = new THREE.BoxGeometry(0.24, 0.85, 0.24);
  private readonly railBarGeo = new THREE.BoxGeometry(0.14, 0.16, CHUNK_LENGTH);

  private readonly dashMat = new THREE.MeshBasicMaterial({ color: 0xf8fafc });
  private readonly centerLineMat = new THREE.MeshBasicMaterial({ color: 0xfacc15 });
  private readonly edgeLineMat = new THREE.MeshBasicMaterial({ color: 0xe2e8f0 });
  private readonly neonEdgeMat = new THREE.MeshBasicMaterial({ color: 0x22d3ee });
  private readonly neonCenterMat = new THREE.MeshBasicMaterial({ color: 0xe879f9 });
  private readonly plankSeamMat = new THREE.MeshBasicMaterial({ color: 0x3b2a1e });
  private readonly cobbleSeamMat = new THREE.MeshBasicMaterial({ color: 0x57534e });
  private readonly woodRailMat = new THREE.MeshStandardMaterial({
    color: 0x92400e,
    roughness: 0.85,
  });
  private readonly snowPoleMat = new THREE.MeshBasicMaterial({ color: 0xf97316 });
  private readonly stoneWallMat = new THREE.MeshStandardMaterial({
    color: 0x94a3b8,
    roughness: 0.9,
  });
  private readonly desertPostMat = new THREE.MeshBasicMaterial({ color: 0xfef08a });
  private readonly curbRedMat = new THREE.MeshBasicMaterial({ color: 0xef4444 });
  private readonly curbWhiteMat = new THREE.MeshBasicMaterial({ color: 0xf8fafc });
  private readonly curbBlockGeo = new THREE.BoxGeometry(0.6, 0.16, 2.5);

  private wetRoadFactor = 0;

  constructor() {
    this.waterGeo.rotateX(-Math.PI / 2);
    this.dashGeo.rotateX(-Math.PI / 2);
    this.solidCenterGeo.rotateX(-Math.PI / 2);
    this.edgeLineGeo.rotateX(-Math.PI / 2);
    this.plankSeamGeo.rotateX(-Math.PI / 2);

    for (let i = 0; i < TOTAL_CHUNKS; i++) {
      const chunk = this.createChunk();
      this.chunks.push(chunk);
      this.group.add(chunk.group);
    }

    const allProps: PropManifestEntry[] = [
      ...Object.values(ROAD_PROP_MANIFEST),
      ...Object.values(BIOME_PROP_MANIFEST).flat(),
    ];
    void preloadCommonAssets(allProps);
  }

  public forceRebuild(): void {
    for (const c of this.chunks) {
      c.assignedIndex = Number.NaN;
    }
  }

  public setWetRoad(wetFactor: number): void {
    this.wetRoadFactor = wetFactor;
    for (const c of this.chunks) {
      c.roadMesh.material.roughness = THREE.MathUtils.lerp(0.88, 0.24, wetFactor);
      c.roadMesh.material.metalness = THREE.MathUtils.lerp(0.05, 0.28, wetFactor);
    }
  }

  private createTerrainGeometry(): THREE.PlaneGeometry {
    const geo = new THREE.PlaneGeometry(
      TERRAIN_WIDTH,
      CHUNK_LENGTH,
      TERRAIN_SEG_X,
      TERRAIN_SEG_Z
    );
    geo.rotateX(-Math.PI / 2);
    const count = geo.attributes.position.count;
    const colors = new Float32Array(count * 3);
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    return geo;
  }

  private createChunk(): PooledChunk {
    const group = new THREE.Group();
    const propsGroup = new THREE.Group();
    const roadDecorGroup = new THREE.Group();
    group.add(propsGroup, roadDecorGroup);

    const roadMat = new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      roughness: 0.88,
      metalness: 0.05,
    });
    const roadMesh = new THREE.Mesh(this.roadGeo, roadMat);
    roadMesh.position.y = -0.1;
    roadMesh.receiveShadow = true;
    group.add(roadMesh);

    const terrainMatL = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.92,
      flatShading: true,
    });
    const terrainMatR = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.92,
      flatShading: true,
    });

    const leftTerrain = new THREE.Mesh(this.createTerrainGeometry(), terrainMatL);
    leftTerrain.position.set(-ROAD_HALF_WIDTH - TERRAIN_WIDTH / 2, -0.02, 0);
    leftTerrain.receiveShadow = true;
    group.add(leftTerrain);

    const rightTerrain = new THREE.Mesh(this.createTerrainGeometry(), terrainMatR);
    rightTerrain.position.set(ROAD_HALF_WIDTH + TERRAIN_WIDTH / 2, -0.02, 0);
    rightTerrain.receiveShadow = true;
    group.add(rightTerrain);

    const shoulderMatL = new THREE.MeshStandardMaterial({
      color: 0x94a3b8,
      roughness: 0.85,
    });
    const shoulderMatR = shoulderMatL.clone();

    const shoulderLeft = new THREE.Mesh(this.shoulderGeo, shoulderMatL);
    shoulderLeft.position.set(-ROAD_HALF_WIDTH - 0.55, 0.02, 0);
    shoulderLeft.receiveShadow = true;
    group.add(shoulderLeft);

    const shoulderRight = new THREE.Mesh(this.shoulderGeo, shoulderMatR);
    shoulderRight.position.set(ROAD_HALF_WIDTH + 0.55, 0.02, 0);
    shoulderRight.receiveShadow = true;
    group.add(shoulderRight);

    const waterMat = new THREE.MeshStandardMaterial({
      color: 0x0284c7,
      roughness: 0.25,
      metalness: 0.2,
    });
    const waterStrip = new THREE.Mesh(this.waterGeo, waterMat);
    waterStrip.position.set(ROAD_HALF_WIDTH + 28, -0.06, 0);
    waterStrip.visible = false;
    waterStrip.receiveShadow = true;
    group.add(waterStrip);

    return {
      group,
      propsGroup,
      roadDecorGroup,
      roadMesh,
      leftTerrain,
      rightTerrain,
      shoulderLeft,
      shoulderRight,
      waterStrip,
      hazards: [],
      assignedIndex: Number.NaN,
      assignedSeed: 0,
      generation: 0,
    };
  }

  private buildRoadMarkings(chunk: PooledChunk, style: RoadStyle): void {
    while (chunk.roadDecorGroup.children.length > 0) {
      chunk.roadDecorGroup.remove(chunk.roadDecorGroup.children[0]);
    }
    const g = chunk.roadDecorGroup;

    if (style === 'highway') {
      chunk.roadMesh.material.color.setHex(0x1f2937);
      for (const x of [-ROAD_HALF_WIDTH + 0.35, ROAD_HALF_WIDTH - 0.35]) {
        const edge = new THREE.Mesh(this.edgeLineGeo, this.edgeLineMat);
        edge.position.set(x, 0.012, 0);
        g.add(edge);
      }
      for (const zOff of [-5, 5]) {
        const cDash = new THREE.Mesh(this.dashGeo, this.centerLineMat);
        cDash.position.set(0, 0.014, zOff);
        g.add(cDash);
        for (const lx of [-ROAD_HALF_WIDTH * 0.5, ROAD_HALF_WIDTH * 0.5]) {
          const lDash = new THREE.Mesh(this.dashGeo, this.dashMat);
          lDash.position.set(lx, 0.014, zOff);
          g.add(lDash);
        }
      }
    } else if (style === 'scenic_two_lane') {
      chunk.roadMesh.material.color.setHex(0x374151);
      // Double yellow center line, no outer lane dashes
      for (const cx of [-0.18, 0.18]) {
        const line = new THREE.Mesh(this.solidCenterGeo, this.centerLineMat);
        line.position.set(cx, 0.014, 0);
        g.add(line);
      }
      for (const x of [-ROAD_HALF_WIDTH + 0.4, ROAD_HALF_WIDTH - 0.4]) {
        const edge = new THREE.Mesh(this.edgeLineGeo, this.edgeLineMat);
        edge.position.set(x, 0.012, 0);
        g.add(edge);
      }
    } else if (style === 'snowy_pass') {
      chunk.roadMesh.material.color.setHex(0x334155);
      for (const zOff of [-5, 5]) {
        const cDash = new THREE.Mesh(this.dashGeo, this.centerLineMat);
        cDash.position.set(0, 0.014, zOff);
        g.add(cDash);
      }
      // Alpine orange snow markers along both shoulders
      for (const sx of [-ROAD_HALF_WIDTH - 0.45, ROAD_HALF_WIDTH + 0.45]) {
        for (const sz of [-6, 4]) {
          const pole = new THREE.Mesh(this.railPostGeo, this.snowPoleMat);
          pole.position.set(sx, 0.45, sz);
          g.add(pole);
        }
      }
    } else if (style === 'coastal_boardwalk') {
      chunk.roadMesh.material.color.setHex(0x7c5434);
      for (let z = -8; z <= 8; z += 2.6) {
        const seam = new THREE.Mesh(this.plankSeamGeo, this.plankSeamMat);
        seam.position.set(0, 0.012, z);
        g.add(seam);
      }
      // Wooden bridge guardrails
      for (const sx of [-ROAD_HALF_WIDTH - 0.35, ROAD_HALF_WIDTH + 0.35]) {
        const rail = new THREE.Mesh(this.railBarGeo, this.woodRailMat);
        rail.position.set(sx, 0.55, 0);
        g.add(rail);
        for (const sz of [-7, 0, 7]) {
          const post = new THREE.Mesh(this.railPostGeo, this.woodRailMat);
          post.position.set(sx, 0.42, sz);
          g.add(post);
        }
      }
    } else if (style === 'cobblestone') {
      chunk.roadMesh.material.color.setHex(0x4b4744);
      for (let z = -8; z <= 8; z += 3.2) {
        const seam = new THREE.Mesh(this.plankSeamGeo, this.cobbleSeamMat);
        seam.position.set(0, 0.012, z);
        g.add(seam);
      }
      for (const sx of [-ROAD_HALF_WIDTH - 0.45, ROAD_HALF_WIDTH + 0.45]) {
        const wall = new THREE.Mesh(this.railBarGeo, this.stoneWallMat);
        wall.scale.set(2.2, 2.5, 1);
        wall.position.set(sx, 0.25, 0);
        g.add(wall);
      }
    } else if (style === 'synth_neon') {
      chunk.roadMesh.material.color.setHex(0x090d1a);
      for (const x of [-ROAD_HALF_WIDTH + 0.35, ROAD_HALF_WIDTH - 0.35]) {
        const edge = new THREE.Mesh(this.edgeLineGeo, this.neonEdgeMat);
        edge.position.set(x, 0.014, 0);
        g.add(edge);
      }
      for (const zOff of [-6, 0, 6]) {
        const cDash = new THREE.Mesh(this.dashGeo, this.neonCenterMat);
        cDash.scale.set(1, 0.7, 1);
        cDash.position.set(0, 0.014, zOff);
        g.add(cDash);
      }
    } else if (style === 'desert_canyon') {
      chunk.roadMesh.material.color.setHex(0x52392c);
      for (const zOff of [-5, 5]) {
        const cDash = new THREE.Mesh(this.dashGeo, this.centerLineMat);
        cDash.position.set(0, 0.014, zOff);
        g.add(cDash);
      }
      for (const sx of [-ROAD_HALF_WIDTH - 0.45, ROAD_HALF_WIDTH + 0.45]) {
        for (const sz of [-5, 5]) {
          const post = new THREE.Mesh(this.railPostGeo, this.desertPostMat);
          post.scale.set(0.7, 0.8, 0.7);
          post.position.set(sx, 0.35, sz);
          g.add(post);
        }
      }
    } else if (style === 'race_circuit') {
      chunk.roadMesh.material.color.setHex(0x1e293b);
      for (const zOff of [-5, 5]) {
        const cDash = new THREE.Mesh(this.dashGeo, this.dashMat);
        cDash.position.set(0, 0.014, zOff);
        g.add(cDash);
      }
      // Red & white alternating FIA racing curbs on both edges
      for (let i = 0; i < 8; i++) {
        const z = -8.75 + i * 2.5;
        const mat = i % 2 === 0 ? this.curbRedMat : this.curbWhiteMat;
        for (const sx of [-ROAD_HALF_WIDTH + 0.3, ROAD_HALF_WIDTH - 0.3]) {
          const curb = new THREE.Mesh(this.curbBlockGeo, mat);
          curb.position.set(sx, 0.02, z);
          g.add(curb);
        }
      }
    }
  }

  private sculptTerrainSide(
    mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshStandardMaterial>,
    chunkIndex: number,
    side: -1 | 1,
    baseColor: THREE.Color,
    peakColor: THREE.Color,
    profile: TerrainProfile
  ): void {
    const pos = mesh.geometry.attributes.position as THREE.BufferAttribute;
    const col = mesh.geometry.attributes.color as THREE.BufferAttribute;
    const chunkStartMeters = chunkIndex * CHUNK_LENGTH;
    const tempCol = new THREE.Color();

    for (let i = 0; i < pos.count; i++) {
      const localX = pos.getX(i);
      const localZ = pos.getZ(i);
      const distFromRoadEdge =
        side < 0 ? TERRAIN_WIDTH / 2 - localX : TERRAIN_WIDTH / 2 + localX;
      const worldMetersZ = chunkStartMeters + (CHUNK_LENGTH / 2 - localZ);

      const h = sampleTerrainHeight(distFromRoadEdge, worldMetersZ, side, profile);
      pos.setY(i, h);

      const heightT = THREE.MathUtils.clamp(h / 5.5, 0, 1);
      tempCol.copy(baseColor).lerp(peakColor, heightT);
      col.setXYZ(i, tempCol.r, tempCol.g, tempCol.b);
    }

    pos.needsUpdate = true;
    col.needsUpdate = true;
    mesh.geometry.computeVertexNormals();
  }

  public update(playerKm: number): void {
    const baseChunk = Math.floor(playerKm / CHUNK_KM);
    const minChunk = baseChunk - CHUNKS_BEHIND;
    const maxChunk = baseChunk + CHUNKS_AHEAD;
    const seed = getWorldSeed();

    const used = new Set<number>();
    const freeChunks: PooledChunk[] = [];

    for (const chunk of this.chunks) {
      if (
        chunk.assignedSeed === seed &&
        Number.isFinite(chunk.assignedIndex) &&
        chunk.assignedIndex >= minChunk &&
        chunk.assignedIndex <= maxChunk &&
        !used.has(chunk.assignedIndex)
      ) {
        used.add(chunk.assignedIndex);
      } else {
        freeChunks.push(chunk);
      }
    }

    for (let idx = minChunk; idx <= maxChunk; idx++) {
      if (used.has(idx)) continue;
      const chunk = freeChunks.pop();
      if (!chunk) break;
      this.populateChunk(chunk, idx, seed);
    }

    for (const chunk of this.chunks) {
      const chunkCenterKm = (chunk.assignedIndex + 0.5) * CHUNK_KM;
      chunk.group.position.z = kmToWorldZ(chunkCenterKm, playerKm);
    }
  }

  public getNearbyHazards(playerKm: number): RoadHazard[] {
    const out: RoadHazard[] = [];
    for (const c of this.chunks) {
      for (const h of c.hazards) {
        if (Math.abs(h.km - playerKm) < 0.03) {
          out.push(h);
        }
      }
    }
    return out;
  }

  private populateChunk(chunk: PooledChunk, chunkIndex: number, worldSeed: number): void {
    chunk.assignedIndex = chunkIndex;
    chunk.assignedSeed = worldSeed;
    chunk.generation += 1;
    chunk.hazards = [];
    const gen = chunk.generation;

    while (chunk.propsGroup.children.length > 0) {
      chunk.propsGroup.remove(chunk.propsGroup.children[0]);
    }

    const chunkKm = Math.max(0, (chunkIndex + 0.5) * CHUNK_KM);
    const atmo = computeBlendedAtmosphere(chunkKm);
    const { primary, next, blendFactor } = getBiomeSampleAtKm(chunkKm);
    const roadStyle = getRoadStyleAtKm(chunkKm);

    this.buildRoadMarkings(chunk, roadStyle);
    chunk.roadMesh.material.roughness = THREE.MathUtils.lerp(0.88, 0.24, this.wetRoadFactor);
    chunk.shoulderLeft.material.color.copy(atmo.shoulderColor);
    chunk.shoulderRight.material.color.copy(atmo.shoulderColor);

    const isCoastal = Boolean(primary.waterSide || (blendFactor > 0.35 && next.waterSide));
    chunk.waterStrip.visible = isCoastal;
    const terrainProfile = primary.terrainProfile;

    this.sculptTerrainSide(
      chunk.leftTerrain,
      chunkIndex,
      -1,
      atmo.groundColor,
      atmo.hillPeakColor,
      terrainProfile
    );
    this.sculptTerrainSide(
      chunk.rightTerrain,
      chunkIndex,
      1,
      atmo.groundColor,
      atmo.hillPeakColor,
      terrainProfile
    );

    const rng = mulberry32(hashChunkSeed(chunkIndex, worldSeed ^ 0x101));
    const zone = pickZoneTheme(chunkIndex);

    // Overhead racing gantries on speedway / race_circuit stretches
    if (roadStyle === 'race_circuit' && Math.abs(chunkIndex) % 4 === 0) {
      this.spawnChunkProp(chunk, gen, ROAD_PROP_MANIFEST.overheadLights, {
        x: 0,
        z: 0,
        rotY: 0,
        scale: 1.55,
      });
    }

    // Streetlights on highway/suburban/synth stretches
    if (
      (roadStyle === 'highway' || roadStyle === 'synth_neon' || primary.id === 'suburban') &&
      Math.abs(chunkIndex) % 2 === 0
    ) {
      const side = Math.abs(chunkIndex) % 4 === 0 ? -1 : 1;
      this.spawnChunkProp(chunk, gen, ROAD_PROP_MANIFEST.lightPostModern, {
        x: side * (ROAD_HALF_WIDTH + 1.35),
        z: 0,
        rotY: side < 0 ? Math.PI / 2 : -Math.PI / 2,
        scale: 1,
      });
    }

    // Highway milestone billboard every 50 chunks (1.0 km)
    if (chunkIndex > 0 && chunkIndex % 50 === 0) {
      this.spawnChunkProp(chunk, gen, ROAD_PROP_MANIFEST.billboard, {
        x: ROAD_HALF_WIDTH + 3.0,
        z: -4,
        rotY: -Math.PI / 3,
        scale: 1.15,
      });
    }

    // Occasional roadside barrier hazard on outer shoulder
    if (chunkIndex > 3 && rng() < 0.14) {
      const side = rng() < 0.5 ? -1 : 1;
      const lane = side * 0.88;
      const barrier =
        rng() < 0.5 ? ROAD_PROP_MANIFEST.barrierRed : ROAD_PROP_MANIFEST.barrierWhite;
      this.spawnChunkProp(chunk, gen, barrier, {
        x: laneToWorldX(lane),
        z: 0,
        rotY: 0,
        scale: 1.15,
      });
      chunk.hazards.push({
        km: chunkKm,
        lane,
        radiusX: 1.1,
      });
    }

    let propCount = 3;
    if (zone === 'clearing') propCount = 1 + Math.floor(rng() * 2);
    else if (zone === 'grove') propCount = 5 + Math.floor(rng() * 3);
    else if (zone === 'settlement') propCount = 3 + Math.floor(rng() * 2);
    else if (zone === 'ridge') propCount = 4 + Math.floor(rng() * 3);

    for (let i = 0; i < propCount; i++) {
      const useNextBiome = blendFactor > 0 && rng() < blendFactor;
      const biomeId = useNextBiome ? next.id : primary.id;
      const pool = BIOME_PROP_MANIFEST[biomeId];
      if (!pool || pool.length === 0) continue;

      let entry: PropManifestEntry;
      if (zone === 'settlement') {
        const buildings = pool.filter(
          (p) => p.fallbackKind === 'building' || p.fallbackKind === 'tower'
        );
        entry =
          buildings.length > 0 && rng() < 0.65
            ? buildings[Math.floor(rng() * buildings.length)]
            : pool[Math.floor(rng() * pool.length)];
      } else if (zone === 'grove') {
        const trees = pool.filter(
          (p) =>
            p.fallbackKind === 'pine' ||
            p.fallbackKind === 'tree' ||
            p.fallbackKind === 'palm'
        );
        entry =
          trees.length > 0 && rng() < 0.8
            ? trees[Math.floor(rng() * trees.length)]
            : pool[Math.floor(rng() * pool.length)];
      } else if (zone === 'ridge') {
        const rocks = pool.filter(
          (p) =>
            p.fallbackKind === 'rock' ||
            p.fallbackKind === 'crystal' ||
            p.fallbackKind === 'tower'
        );
        entry =
          rocks.length > 0 && rng() < 0.7
            ? rocks[Math.floor(rng() * rocks.length)]
            : pool[Math.floor(rng() * pool.length)];
      } else {
        entry = pool[Math.floor(rng() * pool.length)];
      }

      const side: -1 | 1 = rng() < 0.5 ? -1 : 1;
      const maxOffset = isCoastal && side > 0 ? 6.2 : 24;
      const distFromEdge = 2.6 + rng() * (maxOffset - 2.6);
      const x = side * (ROAD_HALF_WIDTH + distFromEdge);
      const z = (rng() - 0.5) * (CHUNK_LENGTH - 3);
      const worldMetersZ = chunkIndex * CHUNK_LENGTH + (CHUNK_LENGTH / 2 - z);
      const terrainY = Math.max(
        0,
        sampleTerrainHeight(distFromEdge, worldMetersZ, side, terrainProfile) - 0.08
      );

      const rotY =
        zone === 'settlement' && entry.fallbackKind === 'building'
          ? side < 0
            ? Math.PI / 2
            : -Math.PI / 2
          : rng() * Math.PI * 2;
      const [sMin, sMax] = entry.scaleJitter ?? [0.95, 1.2];
      const scale = sMin + rng() * (sMax - sMin);

      this.spawnChunkProp(chunk, gen, entry, {
        x,
        y: terrainY,
        z,
        rotY,
        scale,
      });
    }

    if (primary.id === 'surreal' && rng() < 0.55) {
      const surrealPool = BIOME_PROP_MANIFEST.surreal;
      const entry = surrealPool[Math.floor(rng() * surrealPool.length)];
      const side = rng() < 0.5 ? -1 : 1;
      this.spawnChunkProp(chunk, gen, entry, {
        x: side * (ROAD_HALF_WIDTH + 6 + rng() * 14),
        y: 2.5 + rng() * 3.5,
        z: (rng() - 0.5) * 14,
        rotY: rng() * Math.PI * 2,
        scale: 1.15,
      });
    }
  }

  private spawnChunkProp(
    chunk: PooledChunk,
    gen: number,
    entry: PropManifestEntry,
    transform: { x: number; y?: number; z: number; rotY: number; scale: number }
  ): void {
    void loadPropModel(entry).then((model) => {
      if (chunk.generation !== gen) return;
      model.position.set(transform.x, transform.y ?? 0, transform.z);
      model.rotation.y = transform.rotY;
      model.scale.setScalar(transform.scale);
      chunk.propsGroup.add(model);
    });
  }
}
