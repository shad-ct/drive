import * as THREE from 'three';

export interface HighwaySample {
  s: number;
  x: number;
  y: number;
  dxds: number;
  dyds: number;
  theta: number;
  pitch: number;
  nx: number;
  nz: number;
}

export interface RoadSplitState {
  /** 0 = single merged highway, 1 = full twin split roads */
  splitGap: number;
  /** Lateral offset (meters) of each split road centerline from main axis */
  splitOffset: number;
  /** True during the entry fork apron where player chooses left vs right */
  inForkZone: boolean;
}

// Period-safe wrap so sin/cos never lose precision even at very large km
const CURVE_PERIOD_M = 20000;

export const FORK_INTERVAL_KM = 3.5;
export const FORK_START_OFFSET_KM = 1.8;
export const FORK_DURATION_KM = 0.65;

export function getHighwayPoint(km: number): HighwaySample {
  const s = Math.max(0, km) * 1000;
  const ws = s % CURVE_PERIOD_M;

  // Sweeping S-curves (gentle enough for crisp isometric readability)
  const k1 = (Math.PI * 2) / 500; // 500m wavelength
  const k2 = (Math.PI * 2) / 1250; // 1250m wavelength
  const a1 = 22;
  const a2 = 34;

  const x = a1 * Math.sin(ws * k1) + a2 * Math.sin(ws * k2 + 1.1);
  const dxds =
    a1 * k1 * Math.cos(ws * k1) + a2 * k2 * Math.cos(ws * k2 + 1.1);

  // Rolling uphill & downhill elevation
  const e1 = (Math.PI * 2) / 625;
  const e2 = (Math.PI * 2) / 1000;
  const h1 = 8.5;
  const h2 = 5.5;

  const y = h1 * Math.sin(ws * e1) + h2 * Math.cos(ws * e2);
  const dyds = h1 * e1 * Math.cos(ws * e1) - h2 * e2 * Math.sin(ws * e2);

  const theta = Math.atan(dxds);
  const pitch = Math.atan(dyds);

  const len = Math.hypot(dxds, 1);
  const nx = 1 / len;
  const nz = dxds / len;

  return { s, x, y, dxds, dyds, theta, pitch, nx, nz };
}

export function getSplitState(km: number): RoadSplitState {
  const safeKm = Math.max(0, km);
  if (safeKm < FORK_START_OFFSET_KM) {
    return { splitGap: 0, splitOffset: 0, inForkZone: false };
  }

  const shifted = safeKm - FORK_START_OFFSET_KM;
  const local = shifted % FORK_INTERVAL_KM;
  if (local >= FORK_DURATION_KM) {
    return { splitGap: 0, splitOffset: 0, inForkZone: false };
  }

  const rampKm = 0.14; // 140m smooth split & merge
  let gap = 1;
  if (local < rampKm) {
    gap = THREE.MathUtils.smoothstep(local / rampKm, 0, 1);
  } else if (local > FORK_DURATION_KM - rampKm) {
    gap = THREE.MathUtils.smoothstep((FORK_DURATION_KM - local) / rampKm, 0, 1);
  }

  return {
    splitGap: gap,
    splitOffset: gap * 10.5,
    inForkZone: gap > 0.05,
  };
}

/**
 * Computes a position at (targetKm, lateralMeters) in the local curve frame
 * relative to playerOrigin (playerKm), before rotating the world root by playerOrigin.theta.
 */
export function highwayOffsetRelative(
  targetKm: number,
  lateralMeters: number,
  origin: HighwaySample,
  out = new THREE.Vector3()
): THREE.Vector3 {
  const pt = getHighwayPoint(targetKm);
  const ds = pt.s - origin.s;
  out.set(
    pt.x - origin.x + pt.nx * lateralMeters,
    pt.y - origin.y,
    -ds + pt.nz * lateralMeters
  );
  return out;
}

