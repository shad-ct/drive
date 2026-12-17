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
import {
  type HighwaySample,
  getHighwayPoint,
  getSplitState,
} from './RoadCurve';
import { hashChunkSeed, mulberry32 } from './rng';

export const ROAD_HALF_WIDTH = 7.0;
export const SPLIT_ROAD_HALF_WIDTH = 4.6;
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
  if (distFromRoadEdge <= 1.6) return 0;

  if (profile === 'beach_cliff') {
    if (side < 0) {
      // Dramatic coastal cliffs rising on the left (-X)
      const ramp = THREE.MathUtils.clamp((distFromRoadEdge - 1.6) / 7, 0, 1);
      const crag =
        Math.sin(worldMetersZ * 0.045) * 1.6 +
        Math.cos(distFromRoadEdge * 0.35) * 0.8 +
        Math.sin(worldMetersZ * 0.11 + distFromRoadEdge * 0.2) * 0.7;
      return (4.5 + Math.max(0, crag * 2.2)) * ramp;
    }
    // Golden beach sloping gently down into ocean surf on the right (+X)
    if (distFromRoadEdge < 9.0) {
      return -0.04 * (distFromRoadEdge - 1.6);
    }
    return -0.42;
  }

  if (profile === 'coastal' && side > 0 && distFromRoadEdge > 6.5) {
    return -0.35;
  }
  if (profile === 'circuit') {
    const ramp = THREE.MathUtils.clamp((distFromRoadEdge - 10) / 14, 0, 1);
    return ramp * 1.4;
  }

  const ramp = THREE.MathUtils.clamp((distFromRoadEdge - 1.8) / 14, 0, 1);
  const w1 = Math.sin(worldMetersZ * 0.032 + side * 1.4);
  const w2 = Math.cos(worldMetersZ * 0.078 - distFromRoadEdge * 0.09);
  const w3 = Math.sin(worldMetersZ * 0.014 + distFromRoadEdge * 0.05 + side * 2.1);

  let raw = Math.max(0, w1 * 2.2 + w2 * 1.1 + w3 * 2.8 + 1.1);
  if (profile === 'alpine') {
    raw *= 1.45;
  } else if (profile === 'canyon') {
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

const ROAD_SEG_Z = 6;
const TERRAIN_WIDTH = 44;
const TERRAIN_SEG_X = 8;
const TERRAIN_SEG_Z = 6;

interface PooledChunk {
  group: THREE.Group;
  propsGroup: THREE.Group;
  roadDecorGroup: THREE.Group;
  roadMeshMain: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
  roadMeshLeft: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
  roadMeshRight: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
  medianMesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
  leftTerrain: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
  rightTerrain: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
  waterStrip: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
  foamStrip: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  assignedIndex: number;
  assignedSeed: number;
  generation: number;
}

function createRibbonGeo(segX: number, segZ: number, withColors = false): THREE.BufferGeometry {
  const geo = new THREE.PlaneGeometry(1, 1, segX, segZ);
  geo.rotateX(-Math.PI / 2);
  if (withColors) {
    const count = geo.attributes.position.count;
    geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
  }
  return geo;
}

export class HighwayWorld {
  public readonly group = new THREE.Group();
  private readonly chunks: PooledChunk[] = [];

  private readonly dashGeo = new THREE.PlaneGeometry(0.22, 2.8);
  private readonly markerPostGeo = new THREE.BoxGeometry(0.22, 0.85, 0.22);

  private readonly dashMat = new THREE.MeshBasicMaterial({ color: 0xf8fafc });
  private readonly centerLineMat = new THREE.MeshBasicMaterial({ color: 0xfacc15 });
  private readonly neonEdgeMat = new THREE.MeshBasicMaterial({ color: 0x22d3ee });
  private readonly neonCenterMat = new THREE.MeshBasicMaterial({ color: 0xe879f9 });
  private readonly woodRailMat = new THREE.MeshStandardMaterial({
    color: 0x92400e,
    roughness: 0.85,
  });
  private readonly snowPoleMat = new THREE.MeshBasicMaterial({ color: 0xf97316 });
  private readonly desertPostMat = new THREE.MeshBasicMaterial({ color: 0xfef08a });
  private readonly curbRedMat = new THREE.MeshBasicMaterial({ color: 0xef4444 });
  private readonly curbWhiteMat = new THREE.MeshBasicMaterial({ color: 0xf8fafc });
  private readonly curbBlockGeo = new THREE.BoxGeometry(0.55, 0.16, 2.4);
  private readonly tireRutMat = new THREE.MeshBasicMaterial({ color: 0x543a22 });
  private readonly sandEdgeMat = new THREE.MeshBasicMaterial({ color: 0xfde68a });
  private readonly concreteMat = new THREE.MeshStandardMaterial({
    color: 0x94a3b8,
    roughness: 0.85,
  });
  private readonly pillarGeo = new THREE.BoxGeometry(1.4, 8.0, 1.4);
  private readonly parapetGeo = new THREE.BoxGeometry(0.35, 0.75, 4.8);
  private readonly hillChevronMat = new THREE.MeshBasicMaterial({ color: 0xf59e0b });

  private wetRoadFactor = 0;

  constructor() {
    this.dashGeo.rotateX(-Math.PI / 2);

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
      const r = THREE.MathUtils.lerp(0.88, 0.24, wetFactor);
      const m = THREE.MathUtils.lerp(0.05, 0.28, wetFactor);
      c.roadMeshMain.material.roughness = r;
      c.roadMeshMain.material.metalness = m;
      c.roadMeshLeft.material.roughness = r;
      c.roadMeshRight.material.roughness = r;
    }
  }

  private createChunk(): PooledChunk {
    const group = new THREE.Group();
    const propsGroup = new THREE.Group();
    const roadDecorGroup = new THREE.Group();
    group.add(propsGroup, roadDecorGroup);

    const makeRoadMat = () =>
      new THREE.MeshStandardMaterial({
        color: 0x1e293b,
        roughness: 0.88,
        metalness: 0.05,
      });

    const roadMeshMain = new THREE.Mesh(createRibbonGeo(2, ROAD_SEG_Z), makeRoadMat());
    roadMeshMain.receiveShadow = true;

    const roadMeshLeft = new THREE.Mesh(createRibbonGeo(2, ROAD_SEG_Z), makeRoadMat());
    roadMeshLeft.receiveShadow = true;
    roadMeshLeft.visible = false;

    const roadMeshRight = new THREE.Mesh(createRibbonGeo(2, ROAD_SEG_Z), makeRoadMat());
    roadMeshRight.receiveShadow = true;
    roadMeshRight.visible = false;

    const medianMat = new THREE.MeshStandardMaterial({
      color: 0x4d7c0f,
      roughness: 0.92,
      flatShading: true,
    });
    const medianMesh = new THREE.Mesh(createRibbonGeo(2, ROAD_SEG_Z), medianMat);
    medianMesh.receiveShadow = true;
    medianMesh.visible = false;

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

    const leftTerrain = new THREE.Mesh(
      createRibbonGeo(TERRAIN_SEG_X, TERRAIN_SEG_Z, true),
      terrainMatL
    );
    leftTerrain.receiveShadow = true;

    const rightTerrain = new THREE.Mesh(
      createRibbonGeo(TERRAIN_SEG_X, TERRAIN_SEG_Z, true),
      terrainMatR
    );
    rightTerrain.receiveShadow = true;

    const waterMat = new THREE.MeshStandardMaterial({
      color: 0x0284c7,
      roughness: 0.25,
      metalness: 0.2,
    });
    const waterStrip = new THREE.Mesh(createRibbonGeo(2, ROAD_SEG_Z), waterMat);
    waterStrip.visible = false;
    waterStrip.receiveShadow = true;

    const foamMat = new THREE.MeshBasicMaterial({
      color: 0xe0f2fe,
      transparent: true,
      opacity: 0.78,
    });
    const foamStrip = new THREE.Mesh(createRibbonGeo(1, ROAD_SEG_Z), foamMat);
    foamStrip.visible = false;

    group.add(
      roadMeshMain,
      roadMeshLeft,
      roadMeshRight,
      medianMesh,
      leftTerrain,
      rightTerrain,
      waterStrip,
      foamStrip
    );

    return {
      group,
      propsGroup,
      roadDecorGroup,
      roadMeshMain,
      roadMeshLeft,
      roadMeshRight,
      medianMesh,
      leftTerrain,
      rightTerrain,
      waterStrip,
      foamStrip,
      assignedIndex: Number.NaN,
      assignedSeed: 0,
      generation: 0,
    };
  }

  /**
   * Maps a normalized ribbon PlaneGeometry (x in [-0.5..0.5], z in [-0.5..0.5])
   * onto the curved, sloped highway chunk around `origin` (chunkCenter).
   */
  private deformRibbon(
    geo: THREE.BufferGeometry,
    chunkStartKm: number,
    origin: HighwaySample,
    getRowSpan: (rowKm: number) => { centerLat: number; halfWidth: number; yOff: number }
  ): void {
    const pos = geo.attributes.position as THREE.BufferAttribute;
    // PlaneGeometry after rotateX(-PI/2): original X in [-0.5..0.5], Z in [-0.5..0.5]
    // Wait: we only deform normalized coordinates, so compute grid u, v from index!
    const segX = (geo as THREE.PlaneGeometry).parameters.widthSegments;
    const segZ = (geo as THREE.PlaneGeometry).parameters.heightSegments;
    const cols = segX + 1;

    for (let iz = 0; iz <= segZ; iz++) {
      // iz = 0 -> back of chunk? PlaneGeometry rows go top (+Y before rotate -> -Z after rotate!) to bottom (+Z)
      const v = iz / segZ; // 0 (far/forward edge: +CHUNK_KM) .. 1 (near/back edge: 0)
      const rowKm = chunkStartKm + (1 - v) * CHUNK_KM;
      const pt = getHighwayPoint(rowKm);
      const { centerLat, halfWidth, yOff } = getRowSpan(rowKm);

      const ds = pt.s - origin.s;
      const cx = pt.x - origin.x;
      const cy = pt.y - origin.y + yOff;
      const cz = -ds;

      for (let ix = 0; ix <= segX; ix++) {
        const u = ix / segX - 0.5; // -0.5 .. +0.5
        const lat = centerLat + u * 2 * halfWidth;
        const idx = iz * cols + ix;
        pos.setXYZ(idx, cx + pt.nx * lat, cy, cz + pt.nz * lat);
      }
    }
    pos.needsUpdate = true;
    geo.computeVertexNormals();
  }

  private deformTerrainSide(
    mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>,
    chunkStartKm: number,
    origin: HighwaySample,
    side: -1 | 1,
    baseColor: THREE.Color,
    peakColor: THREE.Color,
    profile: TerrainProfile
  ): void {
    const geo = mesh.geometry;
    const pos = geo.attributes.position as THREE.BufferAttribute;
    const col = geo.attributes.color as THREE.BufferAttribute;
    const segX = TERRAIN_SEG_X;
    const segZ = TERRAIN_SEG_Z;
    const cols = segX + 1;
    const tempCol = new THREE.Color();
    const cliffRockColor = new THREE.Color(0x64748b);

    for (let iz = 0; iz <= segZ; iz++) {
      const v = iz / segZ;
      const rowKm = chunkStartKm + (1 - v) * CHUNK_KM;
      const pt = getHighwayPoint(rowKm);
      const split = getSplitState(rowKm);
      const roadEdge =
        split.splitGap > 0.02
          ? split.splitOffset + SPLIT_ROAD_HALF_WIDTH
          : ROAD_HALF_WIDTH;

      const ds = pt.s - origin.s;
      const cx = pt.x - origin.x;
      const cz = -ds;

      for (let ix = 0; ix <= segX; ix++) {
        // uFrac from 0 (inner edge at roadEdge) to 1 (outer edge at roadEdge + TERRAIN_WIDTH)
        const uNorm = ix / segX;
        const distFromEdge =
          side < 0 ? (1 - uNorm) * TERRAIN_WIDTH : uNorm * TERRAIN_WIDTH;
        const lat = side * (roadEdge + distFromEdge);

        const h = sampleTerrainHeight(distFromEdge, pt.s, side, profile);
        const idx = iz * cols + ix;
        pos.setXYZ(idx, cx + pt.nx * lat, pt.groundY - origin.y + h - 0.03, cz + pt.nz * lat);

        if (profile === 'beach_cliff' && side < 0) {
          const cliffT = THREE.MathUtils.clamp(h / 9, 0, 1);
          tempCol.copy(cliffRockColor).lerp(peakColor, cliffT * 0.7);
        } else {
          const heightT = THREE.MathUtils.clamp(h / 5.5, 0, 1);
          tempCol.copy(baseColor).lerp(peakColor, heightT);
        }
        col.setXYZ(idx, tempCol.r, tempCol.g, tempCol.b);
      }
    }

    pos.needsUpdate = true;
    col.needsUpdate = true;
    geo.computeVertexNormals();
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

    // Floating-origin + curve tangent alignment
    const origin = getHighwayPoint(playerKm);
    this.group.rotation.y = origin.theta;

    for (const chunk of this.chunks) {
      const ckKm = (chunk.assignedIndex + 0.5) * CHUNK_KM;
      const ckPt = getHighwayPoint(ckKm);
      chunk.group.position.set(
        ckPt.x - origin.x,
        ckPt.y - origin.y,
        -(ckPt.s - origin.s)
      );
    }
  }

  private buildRoadDecor(
    chunk: PooledChunk,
    chunkStartKm: number,
    origin: HighwaySample,
    style: RoadStyle,
    hasSplit: boolean
  ): void {
    while (chunk.roadDecorGroup.children.length > 0) {
      chunk.roadDecorGroup.remove(chunk.roadDecorGroup.children[0]);
    }
    const g = chunk.roadDecorGroup;

    // Sample 4 longitudinal steps across the 20m chunk for dashes, curbs, and posts
    for (let step = 0; step < 4; step++) {
      const km = chunkStartKm + ((step + 0.5) / 4) * CHUNK_KM;
      const pt = getHighwayPoint(km);
      const split = getSplitState(km);
      const cx = pt.x - origin.x;
      const cy = pt.y - origin.y;
      const cz = -(pt.s - origin.s);

      const addMark = (lat: number, mesh: THREE.Object3D, yAdd = 0.025) => {
        mesh.position.set(cx + pt.nx * lat, cy + yAdd, cz + pt.nz * lat);
        mesh.rotation.set(pt.pitch, -pt.theta, 0, 'YXZ');
        g.add(mesh);
      };

      const branches =
        hasSplit && split.splitGap > 0.02
          ? [
              { center: -split.splitOffset, halfW: SPLIT_ROAD_HALF_WIDTH },
              { center: split.splitOffset, halfW: SPLIT_ROAD_HALF_WIDTH },
            ]
          : [{ center: 0, halfW: ROAD_HALF_WIDTH }];

      for (const br of branches) {
        if (style === 'highway' || style === 'scenic_two_lane') {
          const mat = style === 'highway' ? this.centerLineMat : this.centerLineMat;
          addMark(br.center, new THREE.Mesh(this.dashGeo, mat));
          if (!hasSplit && style === 'highway') {
            addMark(-br.halfW * 0.5, new THREE.Mesh(this.dashGeo, this.dashMat));
            addMark(br.halfW * 0.5, new THREE.Mesh(this.dashGeo, this.dashMat));
          }
        } else if (style === 'snowy_pass') {
          addMark(br.center, new THREE.Mesh(this.dashGeo, this.centerLineMat));
          if (step % 2 === 0) {
            addMark(
              br.center - br.halfW - 0.35,
              new THREE.Mesh(this.markerPostGeo, this.snowPoleMat),
              0.45
            );
            addMark(
              br.center + br.halfW + 0.35,
              new THREE.Mesh(this.markerPostGeo, this.snowPoleMat),
              0.45
            );
          }
        } else if (style === 'coastal_boardwalk') {
          if (step % 2 === 0) {
            addMark(
              br.center - br.halfW - 0.3,
              new THREE.Mesh(this.markerPostGeo, this.woodRailMat),
              0.42
            );
            addMark(
              br.center + br.halfW + 0.3,
              new THREE.Mesh(this.markerPostGeo, this.woodRailMat),
              0.42
            );
          }
        } else if (style === 'synth_neon') {
          addMark(br.center, new THREE.Mesh(this.dashGeo, this.neonCenterMat));
          addMark(br.center - br.halfW + 0.3, new THREE.Mesh(this.dashGeo, this.neonEdgeMat));
          addMark(br.center + br.halfW - 0.3, new THREE.Mesh(this.dashGeo, this.neonEdgeMat));
        } else if (style === 'desert_canyon') {
          addMark(br.center, new THREE.Mesh(this.dashGeo, this.centerLineMat));
          if (step % 2 === 0) {
            addMark(
              br.center - br.halfW - 0.4,
              new THREE.Mesh(this.markerPostGeo, this.desertPostMat),
              0.38
            );
            addMark(
              br.center + br.halfW + 0.4,
              new THREE.Mesh(this.markerPostGeo, this.desertPostMat),
              0.38
            );
          }
        } else if (style === 'race_circuit') {
          addMark(br.center, new THREE.Mesh(this.dashGeo, this.dashMat));
          const mat = step % 2 === 0 ? this.curbRedMat : this.curbWhiteMat;
          addMark(br.center - br.halfW + 0.3, new THREE.Mesh(this.curbBlockGeo, mat), 0.04);
          addMark(br.center + br.halfW - 0.3, new THREE.Mesh(this.curbBlockGeo, mat), 0.04);
        } else if (style === 'offroad') {
          // Twin dirt tire ruts + rustic wooden edge posts
          addMark(br.center - 1.6, new THREE.Mesh(this.dashGeo, this.tireRutMat));
          addMark(br.center + 1.6, new THREE.Mesh(this.dashGeo, this.tireRutMat));
          if (step % 2 === 0) {
            addMark(
              br.center - br.halfW - 0.3,
              new THREE.Mesh(this.markerPostGeo, this.woodRailMat),
              0.35
            );
            addMark(
              br.center + br.halfW + 0.3,
              new THREE.Mesh(this.markerPostGeo, this.woodRailMat),
              0.35
            );
          }
        } else if (style === 'beach_road') {
          // Sandy beach drift edges + white dashes + coastal bollards
          addMark(br.center, new THREE.Mesh(this.dashGeo, this.dashMat));
          addMark(br.center - br.halfW + 0.35, new THREE.Mesh(this.dashGeo, this.sandEdgeMat));
          addMark(br.center + br.halfW - 0.35, new THREE.Mesh(this.dashGeo, this.sandEdgeMat));
        } else if (style === 'hill_crest') {
          addMark(br.center, new THREE.Mesh(this.dashGeo, this.centerLineMat));
          if (step % 2 === 0) {
            addMark(
              br.center - br.halfW - 0.35,
              new THREE.Mesh(this.markerPostGeo, this.hillChevronMat),
              0.42
            );
            addMark(
              br.center + br.halfW + 0.35,
              new THREE.Mesh(this.markerPostGeo, this.hillChevronMat),
              0.42
            );
          }
        } else if (style === 'flyover') {
          addMark(br.center, new THREE.Mesh(this.dashGeo, this.centerLineMat));
        }

        // Elevated Sky Flyover viaduct piers & concrete parapets
        if (pt.flyoverLift > 0.6) {
          addMark(
            br.center - br.halfW + 0.15,
            new THREE.Mesh(this.parapetGeo, this.concreteMat),
            0.35
          );
          addMark(
            br.center + br.halfW - 0.15,
            new THREE.Mesh(this.parapetGeo, this.concreteMat),
            0.35
          );
          if (step === 1) {
            const pillar = new THREE.Mesh(this.pillarGeo, this.concreteMat);
            addMark(br.center, pillar, -4.0);
          }
        }
      }
    }
  }

  private populateChunk(chunk: PooledChunk, chunkIndex: number, worldSeed: number): void {
    chunk.assignedIndex = chunkIndex;
    chunk.assignedSeed = worldSeed;
    chunk.generation += 1;
    const gen = chunk.generation;

    while (chunk.propsGroup.children.length > 0) {
      chunk.propsGroup.remove(chunk.propsGroup.children[0]);
    }

    const chunkStartKm = Math.max(0, chunkIndex * CHUNK_KM);
    const chunkKm = chunkStartKm + 0.5 * CHUNK_KM;
    const origin = getHighwayPoint(chunkKm);
    const atmo = computeBlendedAtmosphere(chunkKm);
    const { primary, next, blendFactor } = getBiomeSampleAtKm(chunkKm);
    const roadStyle = getRoadStyleAtKm(chunkKm);

    const splitStart = getSplitState(chunkStartKm);
    const splitMid = getSplitState(chunkKm);
    const splitEnd = getSplitState(chunkStartKm + CHUNK_KM);
    const hasSplit =
      splitStart.splitGap > 0.02 || splitMid.splitGap > 0.02 || splitEnd.splitGap > 0.02;

    const activeStyle: RoadStyle = origin.flyoverLift > 0.8 ? 'flyover' : roadStyle;

    const roadColors: Record<RoadStyle, number> = {
      highway: 0x1f2937,
      scenic_two_lane: 0x374151,
      snowy_pass: 0x334155,
      coastal_boardwalk: 0x7c5434,
      cobblestone: 0x4b4744,
      synth_neon: 0x090d1a,
      desert_canyon: 0x52392c,
      race_circuit: 0x1e293b,
      flyover: 0x475569,
      hill_crest: 0x334155,
      offroad: 0x7c5836,
      beach_road: 0x8c826b,
    };
    const roadHex = roadColors[activeStyle];
    const roadRoughness = THREE.MathUtils.lerp(0.88, 0.24, this.wetRoadFactor);
    const roadMetalness = THREE.MathUtils.lerp(0.05, 0.28, this.wetRoadFactor);
    chunk.roadMeshMain.material.roughness = roadRoughness;
    chunk.roadMeshMain.material.metalness = roadMetalness;
    chunk.roadMeshLeft.material.roughness = roadRoughness;
    chunk.roadMeshLeft.material.metalness = roadMetalness;
    chunk.roadMeshRight.material.roughness = roadRoughness;
    chunk.roadMeshRight.material.metalness = roadMetalness;

    if (!hasSplit) {
      chunk.roadMeshMain.visible = true;
      chunk.roadMeshLeft.visible = false;
      chunk.roadMeshRight.visible = false;
      chunk.medianMesh.visible = false;
      chunk.roadMeshMain.material.color.setHex(roadHex);
      this.deformRibbon(chunk.roadMeshMain.geometry, chunkStartKm, origin, () => ({
        centerLat: 0,
        halfWidth: ROAD_HALF_WIDTH,
        yOff: 0,
      }));
    } else {
      chunk.roadMeshMain.visible = false;
      chunk.roadMeshLeft.visible = true;
      chunk.roadMeshRight.visible = true;
      chunk.roadMeshLeft.material.color.setHex(roadHex);
      chunk.roadMeshRight.material.color.setHex(roadHex);

      this.deformRibbon(chunk.roadMeshLeft.geometry, chunkStartKm, origin, (km) => {
        const sp = getSplitState(km);
        return { centerLat: -sp.splitOffset, halfWidth: SPLIT_ROAD_HALF_WIDTH, yOff: 0 };
      });
      this.deformRibbon(chunk.roadMeshRight.geometry, chunkStartKm, origin, (km) => {
        const sp = getSplitState(km);
        return { centerLat: sp.splitOffset, halfWidth: SPLIT_ROAD_HALF_WIDTH, yOff: 0 };
      });

      const showMedian = splitMid.splitOffset > SPLIT_ROAD_HALF_WIDTH + 0.4;
      chunk.medianMesh.visible = showMedian;
      if (showMedian) {
        chunk.medianMesh.material.color.copy(atmo.groundColor);
        this.deformRibbon(chunk.medianMesh.geometry, chunkStartKm, origin, (km) => {
          const sp = getSplitState(km);
          const medHalf = Math.max(0.2, sp.splitOffset - SPLIT_ROAD_HALF_WIDTH);
          return { centerLat: 0, halfWidth: medHalf, yOff: 0.08 };
        });
      }
    }

    this.buildRoadDecor(chunk, chunkStartKm, origin, activeStyle, hasSplit);

    const terrainProfile = primary.terrainProfile;
    const isCoastal = Boolean(primary.waterSide || (blendFactor > 0.35 && next.waterSide));

    this.deformTerrainSide(
      chunk.leftTerrain,
      chunkStartKm,
      origin,
      -1,
      atmo.groundColor,
      atmo.hillPeakColor,
      terrainProfile
    );
    this.deformTerrainSide(
      chunk.rightTerrain,
      chunkStartKm,
      origin,
      1,
      atmo.groundColor,
      atmo.hillPeakColor,
      terrainProfile
    );

    chunk.waterStrip.visible = isCoastal;
    chunk.foamStrip.visible = terrainProfile === 'beach_cliff';
    if (isCoastal) {
      this.deformRibbon(chunk.waterStrip.geometry, chunkStartKm, origin, (km) => {
        const sp = getSplitState(km);
        const pt = getHighwayPoint(km);
        const edge =
          sp.splitGap > 0.02
            ? sp.splitOffset + SPLIT_ROAD_HALF_WIDTH
            : ROAD_HALF_WIDTH;
        return { centerLat: edge + 28, halfWidth: 20, yOff: -0.15 - pt.flyoverLift };
      });
    }
    if (terrainProfile === 'beach_cliff') {
      this.deformRibbon(chunk.foamStrip.geometry, chunkStartKm, origin, (km) => {
        const sp = getSplitState(km);
        const pt = getHighwayPoint(km);
        const edge =
          sp.splitGap > 0.02
            ? sp.splitOffset + SPLIT_ROAD_HALF_WIDTH
            : ROAD_HALF_WIDTH;
        return { centerLat: edge + 8.6, halfWidth: 0.9, yOff: -0.1 - pt.flyoverLift };
      });
    }

    const rng = mulberry32(hashChunkSeed(chunkIndex, worldSeed ^ 0x101));
    const zone = pickZoneTheme(chunkIndex);

    // Helper to place props strictly aligned to the road curve + terrain height
    const placeAlongRoad = (
      entry: PropManifestEntry,
      km: number,
      lat: number,
      yOffset: number,
      rotY: number,
      scale: number
    ) => {
      const pt = getHighwayPoint(km);
      const x = pt.x - origin.x + pt.nx * lat;
      const y = pt.groundY - origin.y + yOffset;
      const z = -(pt.s - origin.s) + pt.nz * lat;
      this.spawnChunkProp(chunk, gen, entry, {
        x,
        y,
        z,
        rotY: rotY - pt.theta,
        scale,
      });
    };

    // Streetlights or racing gantries
    if (roadStyle === 'race_circuit' && Math.abs(chunkIndex) % 4 === 0 && !hasSplit && origin.flyoverLift < 0.5) {
      placeAlongRoad(ROAD_PROP_MANIFEST.overheadLights, chunkKm, 0, 0, 0, 1.55);
    } else if (
      origin.flyoverLift < 0.5 &&
      (roadStyle === 'highway' || roadStyle === 'synth_neon' || primary.id === 'suburban') &&
      Math.abs(chunkIndex) % 2 === 0
    ) {
      const side = Math.abs(chunkIndex) % 4 === 0 ? -1 : 1;
      const edge =
        splitMid.splitGap > 0.02
          ? splitMid.splitOffset + SPLIT_ROAD_HALF_WIDTH
          : ROAD_HALF_WIDTH;
      placeAlongRoad(
        ROAD_PROP_MANIFEST.lightPostModern,
        chunkKm,
        side * (edge + 1.35),
        0,
        side < 0 ? Math.PI / 2 : -Math.PI / 2,
        1
      );
    }

    // Highway milestone billboard every 50 chunks (1.0 km)
    if (chunkIndex > 0 && chunkIndex % 50 === 0) {
      const edge =
        splitMid.splitGap > 0.02
          ? splitMid.splitOffset + SPLIT_ROAD_HALF_WIDTH
          : ROAD_HALF_WIDTH;
      placeAlongRoad(ROAD_PROP_MANIFEST.billboard, chunkKm + 0.004, edge + 2.8, 0, -Math.PI / 3, 1.15);
    }

    // Median island trees/rocks inside 2-road splits
    if (hasSplit && splitMid.splitOffset > SPLIT_ROAD_HALF_WIDTH + 1.6) {
      const pool = BIOME_PROP_MANIFEST[primary.id];
      if (pool && pool.length > 0) {
        const entry = pool[Math.floor(rng() * pool.length)];
        const medMax = splitMid.splitOffset - SPLIT_ROAD_HALF_WIDTH - 1.2;
        const medLat = (rng() - 0.5) * 2 * Math.max(0.2, medMax);
        placeAlongRoad(entry, chunkKm, medLat, 0.08, rng() * Math.PI * 2, 0.9);
      }
    }

    // Biome props along curved roadsides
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

      const propKm = chunkStartKm + (0.1 + rng() * 0.8) * CHUNK_KM;
      const propPt = getHighwayPoint(propKm);
      const propSplit = getSplitState(propKm);
      const roadEdge =
        propSplit.splitGap > 0.02
          ? propSplit.splitOffset + SPLIT_ROAD_HALF_WIDTH
          : ROAD_HALF_WIDTH;

      const side: -1 | 1 = rng() < 0.5 ? -1 : 1;
      const maxOffset = isCoastal && side > 0 ? 6.5 : 22;
      const distFromEdge = 2.4 + rng() * (maxOffset - 2.4);
      const lat = side * (roadEdge + distFromEdge);
      const terrainY = sampleTerrainHeight(distFromEdge, propPt.s, side, terrainProfile) - 0.1;

      const rotY =
        zone === 'settlement' && entry.fallbackKind === 'building'
          ? side < 0
            ? Math.PI / 2
            : -Math.PI / 2
          : rng() * Math.PI * 2;
      const [sMin, sMax] = entry.scaleJitter ?? [0.95, 1.2];
      const scale = sMin + rng() * (sMax - sMin);

      placeAlongRoad(entry, propKm, lat, terrainY, rotY, scale);
    }

    if (primary.id === 'surreal' && rng() < 0.55) {
      const surrealPool = BIOME_PROP_MANIFEST.surreal;
      const entry = surrealPool[Math.floor(rng() * surrealPool.length)];
      const side = rng() < 0.5 ? -1 : 1;
      placeAlongRoad(
        entry,
        chunkKm,
        side * (ROAD_HALF_WIDTH + 6 + rng() * 14),
        2.5 + rng() * 3.5,
        rng() * Math.PI * 2,
        1.15
      );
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
