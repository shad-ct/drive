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

export const ROAD_HALF_WIDTH = 7.0;
export const SPLIT_ROAD_HALF_WIDTH = 4.6;
export const SPLIT_MAX_OFFSET = 10.5;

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

function posMod(n: number, m: number): number {
  return ((n % m) + m) % m;
}

function smoothWindow(
  km: number,
  startKm: number,
  intervalKm: number,
  durationKm: number,
  rampKm: number
): { val: number; dValDs: number } {
  const local = posMod(km - startKm, intervalKm);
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
    km,
    FLYOVER_START_KM,
    FLYOVER_INTERVAL_KM,
    FLYOVER_DURATION_KM,
    0.09
  );
  return { lift: FLYOVER_HEIGHT_M * val, slopeDyds: FLYOVER_HEIGHT_M * dValDs };
}

export function getSubwayDip(km: number): { dip: number; slopeDyds: number } {
  const { val, dValDs } = smoothWindow(
    km,
    SUBWAY_START_KM,
    SUBWAY_INTERVAL_KM,
    SUBWAY_DURATION_KM,
    0.08
  );
  return { dip: SUBWAY_DEPTH_M * val, slopeDyds: -SUBWAY_DEPTH_M * dValDs };
}

export function getHighwayPoint(km: number): HighwaySample {
  const s = km * 1000;
  const ws = posMod(s, CURVE_PERIOD_M);

  const k1 = (Math.PI * 2) / 500;
  const k2 = (Math.PI * 2) / 1250;
  const a1 = 22;
  const a2 = 34;

  let x = a1 * Math.sin(ws * k1) + a2 * Math.sin(ws * k2 + 1.1);
  let dxds = a1 * k1 * Math.cos(ws * k1) + a2 * k2 * Math.cos(ws * k2 + 1.1);

  const hpWin = smoothWindow(
    km,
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

  const e1 = (Math.PI * 2) / 625;
  const e2 = (Math.PI * 2) / 1000;
  const h1 = 12.0;
  const h2 = 6.5;

  const groundY = h1 * Math.sin(ws * e1) + h2 * Math.cos(ws * e2);
  const groundDyds = h1 * e1 * Math.cos(ws * e1) - h2 * e2 * Math.sin(ws * e2);

  const { lift: flyoverLift, slopeDyds: flySlope } = getFlyoverLift(km);
  const { dip: subwayDip, slopeDyds: subSlope } = getSubwayDip(km);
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
  const local = posMod(km - FORK_START_OFFSET_KM, FORK_INTERVAL_KM);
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

  if (gap <= 0.001) {
    return { splitGap: 0, splitOffset: 0, inForkZone: false };
  }

  const baseOffset = ROAD_HALF_WIDTH - SPLIT_ROAD_HALF_WIDTH;
  return {
    splitGap: gap,
    splitOffset: baseOffset + gap * (SPLIT_MAX_OFFSET - baseOffset),
    inForkZone: gap > 0.01,
  };
}

export function getOuterRoadEdgeAt(km: number): number {
  const sp = getSplitState(km);
  return sp.inForkZone ? sp.splitOffset + SPLIT_ROAD_HALF_WIDTH : ROAD_HALF_WIDTH;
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
