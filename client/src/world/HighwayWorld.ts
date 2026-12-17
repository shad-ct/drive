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
  ROAD_HALF_WIDTH,
  SPLIT_ROAD_HALF_WIDTH,
  getHighwayPoint,
  getOuterRoadEdgeAt,
  getSplitState,
} from './RoadCurve';
import { hashChunkSeed, mulberry32 } from './rng';

export { ROAD_HALF_WIDTH, SPLIT_ROAD_HALF_WIDTH };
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

interface SeaCreature {
  mesh: THREE.Group;
  baseX: number;
  baseY: number;
  baseZ: number;
  phase: number;
  speed: number;
  kind: 'dolphin' | 'fin' | 'fish';
}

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
  waterStripLeft: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
  foamStrip: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  seaCreatures: SeaCreature[];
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
  private readonly parapetGeo = new THREE.BoxGeometry(0.35, 0.75, 5.25);
  private readonly hillChevronMat = new THREE.MeshBasicMaterial({ color: 0xf59e0b });

  // Tunnel, Subway, Underbridge, Ring Road & Hairpin geometries/materials
  private readonly tunnelWallGeo = new THREE.BoxGeometry(0.75, 2.3, 5.35);
  private readonly tunnelRibGeo = new THREE.BoxGeometry(15.2, 0.5, 0.75);
  private readonly tunnelLampGeo = new THREE.BoxGeometry(1.8, 0.22, 0.45);
  private readonly tunnelWallMat = new THREE.MeshStandardMaterial({
    color: 0x334155,
    roughness: 0.9,
  });
  private readonly tunnelLampMat = new THREE.MeshBasicMaterial({ color: 0xfef08a });
  private readonly subwayWallMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    roughness: 0.75,
  });
  private readonly subwayStripMat = new THREE.MeshBasicMaterial({ color: 0x22d3ee });
  private readonly subwayStripGeo = new THREE.BoxGeometry(0.14, 0.18, 5.25);
  private readonly crossBridgeGeo = new THREE.BoxGeometry(36, 1.3, 4.2);
  private readonly crossBridgePierGeo = new THREE.BoxGeometry(1.5, 5.6, 2.2);
  private readonly jerseyBarrierGeo = new THREE.BoxGeometry(0.45, 0.65, 5.25);
  private readonly chevronBoardGeo = new THREE.BoxGeometry(0.95, 0.7, 0.15);
  private readonly chevronMat = new THREE.MeshBasicMaterial({ color: 0xef4444 });

  // Animated sea creature materials/geometries
  private readonly dolphinMat = new THREE.MeshStandardMaterial({
    color: 0x60a5fa,
    roughness: 0.4,
    flatShading: true,
  });
  private readonly finMat = new THREE.MeshStandardMaterial({
    color: 0x334155,
    roughness: 0.5,
    flatShading: true,
  });
  private readonly fishMat = new THREE.MeshBasicMaterial({ color: 0xfbbf24 });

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

    const waterStripLeft = new THREE.Mesh(createRibbonGeo(2, ROAD_SEG_Z), waterMat);
    waterStripLeft.visible = false;
    waterStripLeft.receiveShadow = true;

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
      waterStripLeft,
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
      waterStripLeft,
      foamStrip,
      seaCreatures: [],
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
      const roadEdge = getOuterRoadEdgeAt(rowKm);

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

  public update(playerKm: number, timeSec = 0): void {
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

      // Animate swimming dolphins, dorsal fins & fish pods in water
      for (const sc of chunk.seaCreatures) {
        const t = timeSec * sc.speed + sc.phase;
        if (sc.kind === 'dolphin') {
          const arc = Math.sin(t);
          sc.mesh.position.set(
            sc.baseX + Math.cos(t * 0.4) * 1.8,
            sc.baseY + Math.max(-0.4, arc * 1.6),
            sc.baseZ + Math.sin(t * 0.5) * 2.2
          );
          sc.mesh.rotation.x = Math.cos(t) * 0.55;
        } else if (sc.kind === 'fin') {
          sc.mesh.position.set(
            sc.baseX + Math.sin(t * 0.7) * 3.0,
            sc.baseY + Math.sin(t * 2.2) * 0.12,
            sc.baseZ + Math.cos(t * 0.7) * 3.0
          );
          sc.mesh.rotation.y = -t * 0.7;
        } else {
          sc.mesh.position.set(
            sc.baseX + Math.sin(t * 1.3) * 1.5,
            sc.baseY + Math.sin(t * 3.0) * 0.08,
            sc.baseZ + Math.cos(t * 1.1) * 1.5
          );
          sc.mesh.rotation.y = t * 1.2;
        }
      }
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

      // Compute exact world position + branch tangent (accounting for curves & fork angle)
      const ptA = getHighwayPoint(km - 0.002);
      const spA = getSplitState(km - 0.002);
      const ptB = getHighwayPoint(km + 0.002);
      const spB = getSplitState(km + 0.002);

      const addBranchMark = (
        brSign: -1 | 0 | 1,
        localLat: number,
        mesh: THREE.Object3D,
        yAdd = 0.025
      ) => {
        const lat = brSign === 0 ? localLat : brSign * split.splitOffset + localLat;
        const latA = brSign === 0 ? localLat : brSign * spA.splitOffset + localLat;
        const latB = brSign === 0 ? localLat : brSign * spB.splitOffset + localLat;

        const dx = ptB.x + ptB.nx * latB - (ptA.x + ptA.nx * latA);
        const dy = ptB.y - ptA.y;
        const dz = -(ptB.s - ptA.s) + (ptB.nz * latB - ptA.nz * latA);
        const horiz = Math.max(0.001, Math.hypot(dx, dz));
        const yaw = Math.atan2(-dx, -dz);
        const pitch = Math.atan2(dy, horiz);

        mesh.position.set(cx + pt.nx * lat, cy + yAdd, cz + pt.nz * lat);
        mesh.rotation.set(pitch, yaw, 0, 'YXZ');
        g.add(mesh);
      };

      const isSplit = hasSplit && split.inForkZone;
      const medianOpen = isSplit && split.splitOffset > SPLIT_ROAD_HALF_WIDTH + 0.85;

      const branches: Array<{
        sign: -1 | 0 | 1;
        halfW: number;
        drawLeft: boolean;
        drawRight: boolean;
      }> = isSplit
        ? [
            {
              sign: -1,
              halfW: SPLIT_ROAD_HALF_WIDTH,
              drawLeft: true,
              drawRight: medianOpen,
            },
            {
              sign: 1,
              halfW: SPLIT_ROAD_HALF_WIDTH,
              drawLeft: medianOpen,
              drawRight: true,
            },
          ]
        : [{ sign: 0, halfW: ROAD_HALF_WIDTH, drawLeft: true, drawRight: true }];

      for (const br of branches) {
        const s = br.sign;
        if (style === 'highway' || style === 'scenic_two_lane') {
          addBranchMark(s, 0, new THREE.Mesh(this.dashGeo, this.centerLineMat));
          if (!isSplit && style === 'highway') {
            addBranchMark(s, -br.halfW * 0.5, new THREE.Mesh(this.dashGeo, this.dashMat));
            addBranchMark(s, br.halfW * 0.5, new THREE.Mesh(this.dashGeo, this.dashMat));
          }
        } else if (style === 'snowy_pass') {
          addBranchMark(s, 0, new THREE.Mesh(this.dashGeo, this.centerLineMat));
          if (step % 2 === 0) {
            if (br.drawLeft) {
              addBranchMark(
                s,
                -br.halfW - 0.35,
                new THREE.Mesh(this.markerPostGeo, this.snowPoleMat),
                0.45
              );
            }
            if (br.drawRight) {
              addBranchMark(
                s,
                br.halfW + 0.35,
                new THREE.Mesh(this.markerPostGeo, this.snowPoleMat),
                0.45
              );
            }
          }
        } else if (style === 'coastal_boardwalk') {
          if (step % 2 === 0) {
            if (br.drawLeft) {
              addBranchMark(
                s,
                -br.halfW - 0.3,
                new THREE.Mesh(this.markerPostGeo, this.woodRailMat),
                0.42
              );
            }
            if (br.drawRight) {
              addBranchMark(
                s,
                br.halfW + 0.3,
                new THREE.Mesh(this.markerPostGeo, this.woodRailMat),
                0.42
              );
            }
          }
        } else if (style === 'synth_neon') {
          addBranchMark(s, 0, new THREE.Mesh(this.dashGeo, this.neonCenterMat));
          if (br.drawLeft) {
            addBranchMark(s, -br.halfW + 0.3, new THREE.Mesh(this.dashGeo, this.neonEdgeMat));
          }
          if (br.drawRight) {
            addBranchMark(s, br.halfW - 0.3, new THREE.Mesh(this.dashGeo, this.neonEdgeMat));
          }
        } else if (style === 'desert_canyon') {
          addBranchMark(s, 0, new THREE.Mesh(this.dashGeo, this.centerLineMat));
          if (step % 2 === 0) {
            if (br.drawLeft) {
              addBranchMark(
                s,
                -br.halfW - 0.4,
                new THREE.Mesh(this.markerPostGeo, this.desertPostMat),
                0.38
              );
            }
            if (br.drawRight) {
              addBranchMark(
                s,
                br.halfW + 0.4,
                new THREE.Mesh(this.markerPostGeo, this.desertPostMat),
                0.38
              );
            }
          }
        } else if (style === 'race_circuit') {
          addBranchMark(s, 0, new THREE.Mesh(this.dashGeo, this.dashMat));
          const mat = step % 2 === 0 ? this.curbRedMat : this.curbWhiteMat;
          if (br.drawLeft) {
            addBranchMark(s, -br.halfW + 0.3, new THREE.Mesh(this.curbBlockGeo, mat), 0.04);
          }
          if (br.drawRight) {
            addBranchMark(s, br.halfW - 0.3, new THREE.Mesh(this.curbBlockGeo, mat), 0.04);
          }
        } else if (style === 'offroad') {
          addBranchMark(s, -1.6, new THREE.Mesh(this.dashGeo, this.tireRutMat));
          addBranchMark(s, 1.6, new THREE.Mesh(this.dashGeo, this.tireRutMat));
          if (step % 2 === 0) {
            if (br.drawLeft) {
              addBranchMark(
                s,
                -br.halfW - 0.3,
                new THREE.Mesh(this.markerPostGeo, this.woodRailMat),
                0.35
              );
            }
            if (br.drawRight) {
              addBranchMark(
                s,
                br.halfW + 0.3,
                new THREE.Mesh(this.markerPostGeo, this.woodRailMat),
                0.35
              );
            }
          }
        } else if (style === 'beach_road') {
          addBranchMark(s, 0, new THREE.Mesh(this.dashGeo, this.dashMat));
          if (br.drawLeft) {
            addBranchMark(s, -br.halfW + 0.35, new THREE.Mesh(this.dashGeo, this.sandEdgeMat));
          }
          if (br.drawRight) {
            addBranchMark(s, br.halfW - 0.35, new THREE.Mesh(this.dashGeo, this.sandEdgeMat));
          }
        } else if (style === 'hill_crest') {
          addBranchMark(s, 0, new THREE.Mesh(this.dashGeo, this.centerLineMat));
          if (step % 2 === 0) {
            if (br.drawLeft) {
              addBranchMark(
                s,
                -br.halfW - 0.35,
                new THREE.Mesh(this.markerPostGeo, this.hillChevronMat),
                0.42
              );
            }
            if (br.drawRight) {
              addBranchMark(
                s,
                br.halfW + 0.35,
                new THREE.Mesh(this.markerPostGeo, this.hillChevronMat),
                0.42
              );
            }
          }
        } else if (style === 'flyover') {
          addBranchMark(s, 0, new THREE.Mesh(this.dashGeo, this.centerLineMat));
        } else if (style === 'ring_road') {
          if (!isSplit) {
            addBranchMark(s, 0, new THREE.Mesh(this.jerseyBarrierGeo, this.concreteMat), 0.3);
            addBranchMark(s, -br.halfW * 0.52, new THREE.Mesh(this.dashGeo, this.dashMat));
            addBranchMark(s, br.halfW * 0.52, new THREE.Mesh(this.dashGeo, this.dashMat));
          } else {
            addBranchMark(s, 0, new THREE.Mesh(this.dashGeo, this.centerLineMat));
          }
        } else if (style === 'causeway') {
          addBranchMark(s, 0, new THREE.Mesh(this.dashGeo, this.centerLineMat));
          if (br.drawLeft) {
            addBranchMark(s, -br.halfW + 0.25, new THREE.Mesh(this.parapetGeo, this.concreteMat), 0.3);
          }
          if (br.drawRight) {
            addBranchMark(s, br.halfW - 0.25, new THREE.Mesh(this.parapetGeo, this.concreteMat), 0.3);
          }
        } else if (style === 'tunnel') {
          addBranchMark(s, 0, new THREE.Mesh(this.dashGeo, this.centerLineMat));
          if (br.drawLeft) {
            const isOuter = !isSplit || s < 0;
            addBranchMark(
              s,
              -br.halfW - 0.25,
              isOuter
                ? new THREE.Mesh(this.tunnelWallGeo, this.tunnelWallMat)
                : new THREE.Mesh(this.jerseyBarrierGeo, this.tunnelWallMat),
              isOuter ? 1.1 : 0.3
            );
          }
          if (br.drawRight) {
            const isOuter = !isSplit || s > 0;
            addBranchMark(
              s,
              br.halfW + 0.25,
              isOuter
                ? new THREE.Mesh(this.tunnelWallGeo, this.tunnelWallMat)
                : new THREE.Mesh(this.jerseyBarrierGeo, this.tunnelWallMat),
              isOuter ? 1.1 : 0.3
            );
          }
          if (!isSplit && step % 2 === 0) {
            addBranchMark(s, 0, new THREE.Mesh(this.tunnelRibGeo, this.tunnelWallMat), 2.4);
            addBranchMark(s, 0, new THREE.Mesh(this.tunnelLampGeo, this.tunnelLampMat), 2.08);
          }
        } else if (style === 'subway') {
          addBranchMark(s, 0, new THREE.Mesh(this.dashGeo, this.neonEdgeMat));
          if (br.drawLeft) {
            const isOuter = !isSplit || s < 0;
            addBranchMark(
              s,
              -br.halfW - 0.25,
              isOuter
                ? new THREE.Mesh(this.tunnelWallGeo, this.subwayWallMat)
                : new THREE.Mesh(this.jerseyBarrierGeo, this.subwayWallMat),
              isOuter ? 1.05 : 0.3
            );
            addBranchMark(s, -br.halfW + 0.2, new THREE.Mesh(this.subwayStripGeo, this.subwayStripMat), 0.72);
          }
          if (br.drawRight) {
            const isOuter = !isSplit || s > 0;
            addBranchMark(
              s,
              br.halfW + 0.25,
              isOuter
                ? new THREE.Mesh(this.tunnelWallGeo, this.subwayWallMat)
                : new THREE.Mesh(this.jerseyBarrierGeo, this.subwayWallMat),
              isOuter ? 1.05 : 0.3
            );
            addBranchMark(s, br.halfW - 0.2, new THREE.Mesh(this.subwayStripGeo, this.subwayStripMat), 0.72);
          }
          if (!isSplit && step === 2) {
            addBranchMark(s, 0, new THREE.Mesh(this.tunnelRibGeo, this.subwayWallMat), 2.35);
          }
        } else if (style === 'underbridge') {
          addBranchMark(s, 0, new THREE.Mesh(this.dashGeo, this.centerLineMat));
          if (!isSplit && step === 1) {
            addBranchMark(s, 0, new THREE.Mesh(this.crossBridgeGeo, this.concreteMat), 5.3);
            addBranchMark(s, -br.halfW - 1.4, new THREE.Mesh(this.crossBridgePierGeo, this.concreteMat), 2.7);
            addBranchMark(s, br.halfW + 1.4, new THREE.Mesh(this.crossBridgePierGeo, this.concreteMat), 2.7);
          }
        } else if (style === 'hairpin') {
          addBranchMark(s, 0, new THREE.Mesh(this.dashGeo, this.centerLineMat));
          if (step % 2 === 0) {
            const signSide = pt.dxds >= 0 ? -1 : 1;
            if (!isSplit || (signSide < 0 ? br.drawLeft : br.drawRight)) {
              const chevron = new THREE.Mesh(this.chevronBoardGeo, this.chevronMat);
              addBranchMark(s, signSide * (br.halfW + 0.8), chevron, 1.1);
            }
          }
        }

        // Elevated Sky Flyover viaduct piers & concrete parapets
        if (pt.flyoverLift > 0.6) {
          if (br.drawLeft) {
            addBranchMark(
              s,
              -br.halfW + 0.15,
              new THREE.Mesh(this.parapetGeo, this.concreteMat),
              0.35
            );
          }
          if (br.drawRight) {
            addBranchMark(
              s,
              br.halfW - 0.15,
              new THREE.Mesh(this.parapetGeo, this.concreteMat),
              0.35
            );
          }
          if (step === 1) {
            const pillar = new THREE.Mesh(this.pillarGeo, this.concreteMat);
            addBranchMark(s, 0, pillar, -4.0);
          }
        }
      }
    }
  }

  private populateChunk(chunk: PooledChunk, chunkIndex: number, worldSeed: number): void {
    chunk.assignedIndex = chunkIndex;
    chunk.assignedSeed = worldSeed;
    chunk.generation += 1;
    chunk.seaCreatures = [];
    const gen = chunk.generation;

    while (chunk.propsGroup.children.length > 0) {
      chunk.propsGroup.remove(chunk.propsGroup.children[0]);
    }

    const chunkStartKm = chunkIndex * CHUNK_KM;
    const chunkKm = chunkStartKm + 0.5 * CHUNK_KM;
    const origin = getHighwayPoint(chunkKm);
    const atmo = computeBlendedAtmosphere(chunkKm);
    const { primary, next, blendFactor } = getBiomeSampleAtKm(chunkKm);
    const roadStyle = getRoadStyleAtKm(chunkKm);

    const splitStart = getSplitState(chunkStartKm);
    const splitMid = getSplitState(chunkKm);
    const splitEnd = getSplitState(chunkStartKm + CHUNK_KM);
    const hasSplit =
      splitStart.inForkZone || splitMid.inForkZone || splitEnd.inForkZone;

    const activeStyle: RoadStyle =
      origin.flyoverLift > 0.8
        ? 'flyover'
        : origin.subwayDip > 0.6
          ? 'subway'
          : origin.hairpinFactor > 0.35
            ? 'hairpin'
            : roadStyle;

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
      ring_road: 0x1e293b,
      subway: 0x111827,
      underbridge: 0x293548,
      tunnel: 0x1f2937,
      causeway: 0x475569,
      hairpin: 0x374151,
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
        if (!sp.inForkZone) {
          return { centerLat: -2.4, halfWidth: SPLIT_ROAD_HALF_WIDTH, yOff: 0 };
        }
        return { centerLat: -sp.splitOffset, halfWidth: SPLIT_ROAD_HALF_WIDTH, yOff: 0 };
      });
      this.deformRibbon(chunk.roadMeshRight.geometry, chunkStartKm, origin, (km) => {
        const sp = getSplitState(km);
        if (!sp.inForkZone) {
          return { centerLat: 2.4, halfWidth: SPLIT_ROAD_HALF_WIDTH, yOff: 0.004 };
        }
        const yOff = sp.splitOffset < SPLIT_ROAD_HALF_WIDTH + 0.15 ? 0.004 : 0;
        return { centerLat: sp.splitOffset, halfWidth: SPLIT_ROAD_HALF_WIDTH, yOff };
      });

      const showMedian =
        Math.max(splitStart.splitOffset, splitMid.splitOffset, splitEnd.splitOffset) >
        SPLIT_ROAD_HALF_WIDTH + 0.35;
      chunk.medianMesh.visible = showMedian;
      if (showMedian) {
        chunk.medianMesh.material.color.copy(atmo.groundColor);
        this.deformRibbon(chunk.medianMesh.geometry, chunkStartKm, origin, (km) => {
          const sp = getSplitState(km);
          const open = sp.splitOffset > SPLIT_ROAD_HALF_WIDTH + 0.35;
          const medHalf = open ? Math.max(0.2, sp.splitOffset - SPLIT_ROAD_HALF_WIDTH) : 0.15;
          return { centerLat: 0, halfWidth: medHalf, yOff: open ? 0.08 : -0.35 };
        });
      }
    }

    this.buildRoadDecor(chunk, chunkStartKm, origin, activeStyle, hasSplit);

    const terrainProfile = primary.terrainProfile;
    const isCauseway = activeStyle === 'causeway';
    const isCoastal = Boolean(
      isCauseway || primary.waterSide || (blendFactor > 0.35 && next.waterSide)
    );

    chunk.leftTerrain.visible = !isCauseway;
    chunk.rightTerrain.visible = !isCauseway;

    if (!isCauseway) {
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
    }

    chunk.waterStrip.visible = isCoastal;
    chunk.waterStripLeft.visible = isCauseway;
    chunk.foamStrip.visible = terrainProfile === 'beach_cliff' && !isCauseway;
    if (isCoastal) {
      this.deformRibbon(chunk.waterStrip.geometry, chunkStartKm, origin, (km) => {
        const pt = getHighwayPoint(km);
        const edge = getOuterRoadEdgeAt(km);
        const span = isCauseway ? 28 : 20;
        const center = isCauseway ? edge + 24 : edge + 28;
        return { centerLat: center, halfWidth: span, yOff: -0.25 - pt.flyoverLift };
      });
    }
    if (isCauseway) {
      this.deformRibbon(chunk.waterStripLeft.geometry, chunkStartKm, origin, (km) => {
        const pt = getHighwayPoint(km);
        const edge = getOuterRoadEdgeAt(km);
        return { centerLat: -(edge + 24), halfWidth: 28, yOff: -0.25 - pt.flyoverLift };
      });
    }
    if (chunk.foamStrip.visible) {
      this.deformRibbon(chunk.foamStrip.geometry, chunkStartKm, origin, (km) => {
        const pt = getHighwayPoint(km);
        const edge = getOuterRoadEdgeAt(km);
        return { centerLat: edge + 8.6, halfWidth: 0.9, yOff: -0.1 - pt.flyoverLift };
      });
    }

    const rng = mulberry32(hashChunkSeed(chunkIndex, worldSeed ^ 0x101));

    // Animated swimming sea creatures (dolphins, dorsal fins, golden fish pods) in ocean/causeway water
    if (isCoastal && rng() < 0.72) {
      const creatureCount = isCauseway ? 3 : 2;
      const roadEdge = getOuterRoadEdgeAt(chunkKm);
      for (let ci = 0; ci < creatureCount; ci++) {
        const side: -1 | 1 = isCauseway ? (rng() < 0.5 ? -1 : 1) : 1;
        const dist = (isCauseway ? 5 : 11) + rng() * 16;
        const lat = side * (roadEdge + dist);
        const baseX = origin.nx * lat;
        const baseZ = origin.nz * lat + (rng() - 0.5) * 14;
        const baseY = -0.18 - origin.flyoverLift;

        const roll = rng();
        const kind: SeaCreature['kind'] =
          roll < 0.38 ? 'dolphin' : roll < 0.72 ? 'fin' : 'fish';
        const cGroup = new THREE.Group();

        if (kind === 'dolphin') {
          const body = new THREE.Mesh(
            new THREE.BoxGeometry(0.5, 0.45, 1.45),
            this.dolphinMat
          );
          const fin = new THREE.Mesh(
            new THREE.ConeGeometry(0.22, 0.45, 4),
            this.dolphinMat
          );
          fin.position.set(0, 0.38, 0);
          cGroup.add(body, fin);
        } else if (kind === 'fin') {
          const fin = new THREE.Mesh(
            new THREE.ConeGeometry(0.24, 0.7, 4),
            this.finMat
          );
          fin.position.y = 0.28;
          cGroup.add(fin);
        } else {
          for (let f = 0; f < 3; f++) {
            const fish = new THREE.Mesh(
              new THREE.BoxGeometry(0.22, 0.14, 0.42),
              this.fishMat
            );
            fish.position.set((f - 1) * 0.55, 0.12, (f % 2) * 0.45);
            cGroup.add(fish);
          }
        }

        cGroup.position.set(baseX, baseY, baseZ);
        chunk.propsGroup.add(cGroup);
        chunk.seaCreatures.push({
          mesh: cGroup,
          baseX,
          baseY,
          baseZ,
          phase: rng() * Math.PI * 2,
          speed: 1.5 + rng() * 1.4,
          kind,
        });
      }
    }
    const zone = pickZoneTheme(chunkIndex);

    // Helper to place props strictly aligned to the road curve + terrain height,
    // guaranteeing no wide GLB model ever overflows onto the road surface.
    const placeAlongRoad = (
      entry: PropManifestEntry,
      km: number,
      lat: number,
      yOffset: number,
      rotY: number,
      scale: number,
      minClearanceFromRoadEdge?: {
        side: -1 | 1;
        roadEdge: number;
        minGap: number;
        maxHalfExtent?: number;
      }
    ) => {
      const pt = getHighwayPoint(km);
      this.spawnChunkProp(
        chunk,
        gen,
        entry,
        {
          pt,
          origin,
          lat,
          yOffset,
          rotY: rotY - pt.theta,
          scale,
        },
        minClearanceFromRoadEdge
      );
    };

    // Streetlights or racing gantries
    if (
      roadStyle === 'race_circuit' &&
      Math.abs(chunkIndex) % 4 === 0 &&
      !hasSplit &&
      origin.flyoverLift < 0.5
    ) {
      placeAlongRoad(ROAD_PROP_MANIFEST.overheadLights, chunkKm, 0, 0, 0, 1.55);
    } else if (
      origin.flyoverLift < 0.5 &&
      !isCauseway &&
      activeStyle !== 'tunnel' &&
      activeStyle !== 'subway' &&
      (roadStyle === 'highway' ||
        roadStyle === 'ring_road' ||
        roadStyle === 'synth_neon' ||
        primary.id === 'suburban') &&
      Math.abs(chunkIndex) % 2 === 0
    ) {
      const side: -1 | 1 = Math.abs(chunkIndex) % 4 === 0 ? -1 : 1;
      const edge = getOuterRoadEdgeAt(chunkKm);
      placeAlongRoad(
        ROAD_PROP_MANIFEST.lightPostModern,
        chunkKm,
        side * (edge + 2.0),
        0,
        side < 0 ? Math.PI / 2 : -Math.PI / 2,
        1,
        { side, roadEdge: edge, minGap: 1.5 }
      );
    }

    // Highway milestone billboard every 50 chunks (1.0 km)
    if (chunkIndex > 0 && chunkIndex % 50 === 0 && activeStyle !== 'tunnel' && activeStyle !== 'subway') {
      const edge = getOuterRoadEdgeAt(chunkKm);
      placeAlongRoad(
        ROAD_PROP_MANIFEST.billboard,
        chunkKm + 0.004,
        edge + 3.6,
        0,
        -Math.PI / 3,
        1.15,
        { side: 1, roadEdge: edge, minGap: 2.2 }
      );
    }

    // Median island trees/rocks inside 2-road splits (only when median is wide enough)
    const medianHalf = splitMid.splitOffset - SPLIT_ROAD_HALF_WIDTH;
    if (
      hasSplit &&
      medianHalf > 3.6 &&
      activeStyle !== 'tunnel' &&
      activeStyle !== 'subway'
    ) {
      const pool = BIOME_PROP_MANIFEST[primary.id];
      const smallProps = pool?.filter(
        (p) => p.fallbackKind !== 'building' && p.fallbackKind !== 'tower'
      );
      if (smallProps && smallProps.length > 0) {
        const entry = smallProps[Math.floor(rng() * smallProps.length)];
        const medMax = Math.max(0.2, medianHalf - 3.0);
        const medLat = (rng() - 0.5) * 2 * medMax;
        placeAlongRoad(entry, chunkKm, medLat, 0.08, rng() * Math.PI * 2, 0.85, {
          side: medLat >= 0 ? 1 : -1,
          roadEdge: -medianHalf,
          minGap: 0,
          maxHalfExtent: medianHalf - Math.abs(medLat) - 1.1,
        });
      }
    }

    const maxChunkSplitEdge = Math.max(
      getOuterRoadEdgeAt(chunkStartKm),
      getOuterRoadEdgeAt(chunkKm),
      getOuterRoadEdgeAt(chunkStartKm + CHUNK_KM)
    );

    // Suburban neighborhood rows: houses lined up side-by-side along both sides of the street
    if (
      primary.id === 'suburban' &&
      !isCauseway &&
      activeStyle !== 'tunnel' &&
      activeStyle !== 'subway'
    ) {
      const subPool = BIOME_PROP_MANIFEST.suburban;
      const houses = subPool.filter((p) => p.fallbackKind === 'building');
      const trees = subPool.filter((p) => p.fallbackKind === 'tree');
      if (houses.length > 0) {
        for (const side of [-1, 1] as const) {
          if (rng() < 0.15) continue; // occasional small park/gap
          const houseDist = 4.6 + rng() * 1.4;
          for (const frac of [0.16, 0.5, 0.84]) {
            const hKm = chunkStartKm + frac * CHUNK_KM;
            const hPt = getHighwayPoint(hKm);
            const hEdge = Math.max(maxChunkSplitEdge, getOuterRoadEdgeAt(hKm));
            const house = houses[Math.floor(rng() * houses.length)];
            const hY =
              sampleTerrainHeight(houseDist, hPt.s, side, terrainProfile) - 0.1;
            placeAlongRoad(
              house,
              hKm,
              side * (hEdge + houseDist),
              hY,
              side < 0 ? Math.PI / 2 : -Math.PI / 2,
              1.05,
              { side, roadEdge: hEdge, minGap: 2.2 }
            );
          }
          // Add yard trees behind the house row
          if (trees.length > 0 && rng() < 0.85) {
            const tKm = chunkStartKm + (0.25 + rng() * 0.5) * CHUNK_KM;
            const tPt = getHighwayPoint(tKm);
            const tDist = 11.5 + rng() * 4.5;
            const tY =
              sampleTerrainHeight(tDist, tPt.s, side, terrainProfile) - 0.1;
            placeAlongRoad(
              trees[Math.floor(rng() * trees.length)],
              tKm,
              side * (maxChunkSplitEdge + tDist),
              tY,
              rng() * Math.PI * 2,
              1.0,
              { side, roadEdge: maxChunkSplitEdge, minGap: 2.2 }
            );
          }
        }
      }
    }

    // Biome props along curved roadsides (skip dense land props on open-water causeways & inside tunnels/subways)
    let propCount =
      isCauseway || activeStyle === 'tunnel' || activeStyle === 'subway'
        ? 0
        : primary.id === 'suburban'
          ? 2
          : 3;
    if (propCount > 0) {
      if (zone === 'clearing') propCount = 1 + Math.floor(rng() * 2);
      else if (zone === 'grove') propCount = 5 + Math.floor(rng() * 3);
      else if (zone === 'settlement') propCount = 3 + Math.floor(rng() * 2);
      else if (zone === 'ridge') propCount = 4 + Math.floor(rng() * 3);
    }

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
      const roadEdge = Math.max(maxChunkSplitEdge, getOuterRoadEdgeAt(propKm));

      const side: -1 | 1 = rng() < 0.5 ? -1 : 1;
      const maxOffset = isCoastal && side > 0 ? 7.5 : 24;
      const distFromEdge = 3.6 + rng() * (maxOffset - 3.6);
      const lat = side * (roadEdge + distFromEdge);
      const terrainY =
        sampleTerrainHeight(distFromEdge, propPt.s, side, terrainProfile) - 0.1;

      const rotY =
        zone === 'settlement' && entry.fallbackKind === 'building'
          ? side < 0
            ? Math.PI / 2
            : -Math.PI / 2
          : rng() * Math.PI * 2;
      const [sMin, sMax] = entry.scaleJitter ?? [0.95, 1.2];
      const scale = sMin + rng() * (sMax - sMin);

      placeAlongRoad(entry, propKm, lat, terrainY, rotY, scale, {
        side,
        roadEdge,
        minGap: 2.0,
      });
    }

    if (primary.id === 'surreal' && rng() < 0.55) {
      const surrealPool = BIOME_PROP_MANIFEST.surreal;
      const entry = surrealPool[Math.floor(rng() * surrealPool.length)];
      const side: -1 | 1 = rng() < 0.5 ? -1 : 1;
      placeAlongRoad(
        entry,
        chunkKm,
        side * (maxChunkSplitEdge + 6 + rng() * 14),
        2.5 + rng() * 3.5,
        rng() * Math.PI * 2,
        1.15,
        { side, roadEdge: maxChunkSplitEdge, minGap: 3.5 }
      );
    }
  }

  private spawnChunkProp(
    chunk: PooledChunk,
    gen: number,
    entry: PropManifestEntry,
    transform: {
      pt: HighwaySample;
      origin: HighwaySample;
      lat: number;
      yOffset: number;
      rotY: number;
      scale: number;
    },
    clearance?: {
      side: -1 | 1;
      roadEdge: number;
      minGap: number;
      maxHalfExtent?: number;
    }
  ): void {
    void loadPropModel(entry).then((model) => {
      if (chunk.generation !== gen) return;
      const halfExtent = ((model.userData.halfExtent as number | undefined) ?? 1.5) * transform.scale;

      if (clearance?.maxHalfExtent !== undefined && halfExtent > clearance.maxHalfExtent) {
        return; // Skip if prop doesn't fit cleanly inside split median
      }

      let safeLat = transform.lat;
      if (clearance && clearance.roadEdge > 0) {
        const minAbsLat = clearance.roadEdge + clearance.minGap + halfExtent;
        if (Math.abs(safeLat) < minAbsLat) {
          safeLat = clearance.side * minAbsLat;
        }
      }

      const { pt, origin } = transform;
      const x = pt.x - origin.x + pt.nx * safeLat;
      const y = pt.groundY - origin.y + transform.yOffset;
      const z = -(pt.s - origin.s) + pt.nz * safeLat;

      model.position.set(x, y, z);
      model.rotation.y = transform.rotY;
      model.scale.setScalar(transform.scale);
      chunk.propsGroup.add(model);
    });
  }
}
