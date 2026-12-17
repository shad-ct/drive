import * as THREE from 'three';

export interface HighwaySample {
  s: number;
  x: number;
  y: number;
  groundY: number;
  flyoverLift: number;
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

const CURVE_PERIOD_M = 20000;

export const FORK_INTERVAL_KM = 3.5;
export const FORK_START_OFFSET_KM = 1.8;
export const FORK_DURATION_KM = 0.65;

const FLYOVER_INTERVAL_KM = 2.4;
const FLYOVER_START_KM = 0.75;
const FLYOVER_DURATION_KM = 0.48;
const FLYOVER_HEIGHT_M = 6.0;

export function getFlyoverLift(km: number): { lift: number; slopeDyds: number } {
  const safeKm = Math.max(0, km);
  if (safeKm < FLYOVER_START_KM) return { lift: 0, slopeDyds: 0 };

  const local = (safeKm - FLYOVER_START_KM) % FLYOVER_INTERVAL_KM;
  if (local >= FLYOVER_DURATION_KM) return { lift: 0, slopeDyds: 0 };

  const rampKm = 0.09; // 90m smooth viaduct ramp
  if (local < rampKm) {
    const t = local / rampKm;
    const smooth = t * t * (3 - 2 * t);
    const dSmoothDt = 6 * t * (1 - t);
    return {
      lift: FLYOVER_HEIGHT_M * smooth,
      slopeDyds: (FLYOVER_HEIGHT_M * dSmoothDt) / (rampKm * 1000),
    };
  }
  if (local > FLYOVER_DURATION_KM - rampKm) {
    const t = (FLYOVER_DURATION_KM - local) / rampKm;
    const smooth = t * t * (3 - 2 * t);
    const dSmoothDt = 6 * t * (1 - t);
    return {
      lift: FLYOVER_HEIGHT_M * smooth,
      slopeDyds: -(FLYOVER_HEIGHT_M * dSmoothDt) / (rampKm * 1000),
    };
  }
  return { lift: FLYOVER_HEIGHT_M, slopeDyds: 0 };
}

export function getHighwayPoint(km: number): HighwaySample {
  const s = Math.max(0, km) * 1000;
  const ws = s % CURVE_PERIOD_M;

  // Sweeping S-curves
  const k1 = (Math.PI * 2) / 500;
  const k2 = (Math.PI * 2) / 1250;
  const a1 = 22;
  const a2 = 34;

  const x = a1 * Math.sin(ws * k1) + a2 * Math.sin(ws * k2 + 1.1);
  const dxds =
    a1 * k1 * Math.cos(ws * k1) + a2 * k2 * Math.cos(ws * k2 + 1.1);

  // Rolling uphill & downhill hills
  const e1 = (Math.PI * 2) / 625;
  const e2 = (Math.PI * 2) / 1000;
  const h1 = 12.0;
  const h2 = 6.5;

  const groundY = h1 * Math.sin(ws * e1) + h2 * Math.cos(ws * e2);
  const groundDyds = h1 * e1 * Math.cos(ws * e1) - h2 * e2 * Math.sin(ws * e2);

  const { lift: flyoverLift, slopeDyds } = getFlyoverLift(km);
  const y = groundY + flyoverLift;
  const dyds = groundDyds + slopeDyds;

  const theta = Math.atan(dxds);
  const pitch = Math.atan(dyds);

  const len = Math.hypot(dxds, 1);
  const nx = 1 / len;
  const nz = dxds / len;

  return { s, x, y, groundY, flyoverLift, dxds, dyds, theta, pitch, nx, nz };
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

  const rampKm = 0.14;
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
