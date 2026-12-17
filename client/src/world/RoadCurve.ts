import * as THREE from 'three';

export interface HighwaySample {
  s: number;
  x: number;
  y: number;
  groundY: number;
  flyoverLift: number;
  subwayDip: number;
  hairpinFactor: number;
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

const SUBWAY_INTERVAL_KM = 3.2;
const SUBWAY_START_KM = 2.55;
const SUBWAY_DURATION_KM = 0.48;
const SUBWAY_DEPTH_M = 2.2;

const HAIRPIN_INTERVAL_KM = 2.0;
const HAIRPIN_START_KM = 1.25;
const HAIRPIN_DURATION_KM = 0.45;

function smoothWindow(
  km: number,
  startKm: number,
  intervalKm: number,
  durationKm: number,
  rampKm: number
): { val: number; dValDs: number } {
  if (km < startKm) return { val: 0, dValDs: 0 };
  const local = (km - startKm) % intervalKm;
  if (local >= durationKm) return { val: 0, dValDs: 0 };

  if (local < rampKm) {
    const t = local / rampKm;
    return {
      val: t * t * (3 - 2 * t),
      dValDs: (6 * t * (1 - t)) / (rampKm * 1000),
    };
  }
  if (local > durationKm - rampKm) {
    const t = (durationKm - local) / rampKm;
    return {
      val: t * t * (3 - 2 * t),
      dValDs: -(6 * t * (1 - t)) / (rampKm * 1000),
    };
  }
  return { val: 1, dValDs: 0 };
}

export function getFlyoverLift(km: number): { lift: number; slopeDyds: number } {
  const { val, dValDs } = smoothWindow(
    Math.max(0, km),
    FLYOVER_START_KM,
    FLYOVER_INTERVAL_KM,
    FLYOVER_DURATION_KM,
    0.09
  );
  return { lift: FLYOVER_HEIGHT_M * val, slopeDyds: FLYOVER_HEIGHT_M * dValDs };
}

export function getSubwayDip(km: number): { dip: number; slopeDyds: number } {
  const { val, dValDs } = smoothWindow(
    Math.max(0, km),
    SUBWAY_START_KM,
    SUBWAY_INTERVAL_KM,
    SUBWAY_DURATION_KM,
    0.08
  );
  return { dip: SUBWAY_DEPTH_M * val, slopeDyds: -SUBWAY_DEPTH_M * dValDs };
}

export function getHighwayPoint(km: number): HighwaySample {
  const safeKm = Math.max(0, km);
  const s = safeKm * 1000;
  const ws = s % CURVE_PERIOD_M;

  // Base sweeping S-curves
  const k1 = (Math.PI * 2) / 500;
  const k2 = (Math.PI * 2) / 1250;
  const a1 = 22;
  const a2 = 34;

  let x = a1 * Math.sin(ws * k1) + a2 * Math.sin(ws * k2 + 1.1);
  let dxds = a1 * k1 * Math.cos(ws * k1) + a2 * k2 * Math.cos(ws * k2 + 1.1);

  // Tight hairpin switchbacks during hairpin stretches
  const hpWin = smoothWindow(
    safeKm,
    HAIRPIN_START_KM,
    HAIRPIN_INTERVAL_KM,
    HAIRPIN_DURATION_KM,
    0.1
  );
  if (hpWin.val > 0) {
    const kh = (Math.PI * 2) / 160;
    const ah = 24;
    const hx = ah * Math.sin(ws * kh);
    const dhx = ah * kh * Math.cos(ws * kh);
    x += hpWin.val * hx;
    dxds += hpWin.val * dhx + hpWin.dValDs * hx;
  }

  // Rolling uphill & downhill hills
  const e1 = (Math.PI * 2) / 625;
  const e2 = (Math.PI * 2) / 1000;
  const h1 = 12.0;
  const h2 = 6.5;

  const groundY = h1 * Math.sin(ws * e1) + h2 * Math.cos(ws * e2);
  const groundDyds = h1 * e1 * Math.cos(ws * e1) - h2 * e2 * Math.sin(ws * e2);

  const { lift: flyoverLift, slopeDyds: flySlope } = getFlyoverLift(safeKm);
  const { dip: subwayDip, slopeDyds: subSlope } = getSubwayDip(safeKm);
  const y = groundY + flyoverLift - subwayDip;
  const dyds = groundDyds + flySlope + subSlope;

  const theta = Math.atan(dxds);
  const pitch = Math.atan(dyds);

  const len = Math.hypot(dxds, 1);
  const nx = 1 / len;
  const nz = dxds / len;

  return {
    s,
    x,
    y,
    groundY,
    flyoverLift,
    subwayDip,
    hairpinFactor: hpWin.val,
    dxds,
    dyds,
    theta,
    pitch,
    nx,
    nz,
  };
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
