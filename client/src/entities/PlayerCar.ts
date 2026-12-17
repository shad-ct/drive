import * as THREE from 'three';
import { getVehicleEntry } from '../assets/manifest';
import { loadVehicleModel } from '../assets/loader';
import { laneToWorldX } from '../world/HighwayWorld';
import { getHighwayPoint, getSplitState } from '../world/RoadCurve';
import {
  LIGHTNING_SPEED_THRESHOLD_KMH,
  LightningShockFx,
} from './LightningShockFx';
import { FIRE_SPEED_THRESHOLD_KMH, ExhaustFireFx } from './ExhaustFireFx';

export const MIN_SPEED_KMH = -50;
export const DEFAULT_CRUISE_KMH = 72;

export function laneToSplitLateralMeters(lane: number, km: number): number {
  const split = getSplitState(km);
  if (split.splitGap <= 0.02) {
    return laneToWorldX(lane);
  }
  const branch = lane < 0 ? -1 : 1;
  // Map [-1..-0.05] -> [-1..+1] on Left branch, [+0.05..+1] -> [-1..+1] on Right branch
  const localNorm =
    branch < 0
      ? THREE.MathUtils.clamp((lane + 0.525) / 0.475, -1, 1)
      : THREE.MathUtils.clamp((lane - 0.525) / 0.475, -1, 1);
  const splitLat = branch * split.splitOffset + localNorm * 3.3;
  return THREE.MathUtils.lerp(laneToWorldX(lane), splitLat, split.splitGap);
}

interface TrailParticle {
  mesh: THREE.Mesh;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
  baseScale: number;
}

export class PlayerCar {
  public readonly group = new THREE.Group();
  private readonly bodyMount = new THREE.Group();
  private readonly fxGroup = new THREE.Group();

  private readonly headlightLeft: THREE.SpotLight;
  private readonly headlightRight: THREE.SpotLight;
  private readonly beamMeshL: THREE.Mesh;
  private readonly beamMeshR: THREE.Mesh;
  private readonly beamMat: THREE.MeshBasicMaterial;
  private readonly frontLensL: THREE.Mesh;
  private readonly frontLensR: THREE.Mesh;
  private readonly frontLensMat: THREE.MeshBasicMaterial;
  private readonly tailLeftMat: THREE.MeshBasicMaterial;
  private readonly tailRightMat: THREE.MeshBasicMaterial;
  private readonly revLeftMat: THREE.MeshBasicMaterial;
  private readonly revRightMat: THREE.MeshBasicMaterial;

  public km = 0;
  public lane = 0.25;
  public speedKmh = DEFAULT_CRUISE_KMH;
  public targetSpeedKmh = DEFAULT_CRUISE_KMH;
  public maxSpeedKmh = 160;
  public accelRate = 2.4;
  public handling = 1.3;
  public vehicleId = 'sedan';
  public headlightsOn = true;

  private lateralVelocity = 0;
  private crashSpin = 0;
  private crashCooldown = 0;
  private loadSeq = 0;
  private elapsed = 0;
  private biomeHeadlightIntensity = 1.8;

  private readonly particles: TrailParticle[] = [];
  private readonly sparkGeo = new THREE.BoxGeometry(0.18, 0.18, 0.18);
  private readonly puffGeo = new THREE.BoxGeometry(0.28, 0.24, 0.28);
  private readonly lightningFx = new LightningShockFx(true);
  private readonly exhaustFireFx = new ExhaustFireFx(true);
  private trailSpawnAccum = 0;

  constructor(initialVehicleId = 'sedan') {
    this.vehicleId = initialVehicleId;
    this.group.add(this.bodyMount);
    this.group.add(this.fxGroup);
    this.fxGroup.add(this.exhaustFireFx.group, this.lightningFx.group);

    this.headlightLeft = this.createHeadlight(-0.62);
    this.headlightRight = this.createHeadlight(0.62);
    this.group.add(this.headlightLeft, this.headlightLeft.target);
    this.group.add(this.headlightRight, this.headlightRight.target);

    this.beamMat = new THREE.MeshBasicMaterial({
      color: 0xfef08a,
      transparent: true,
      opacity: 0.18,
      depthWrite: false,
    });
    const beamGeo = new THREE.ConeGeometry(2.3, 11, 8, 1, true);
    beamGeo.rotateX(Math.PI / 2);
    this.beamMeshL = new THREE.Mesh(beamGeo, this.beamMat);
    this.beamMeshL.position.set(-0.6, 0.16, -7.2);
    this.beamMeshR = new THREE.Mesh(beamGeo, this.beamMat);
    this.beamMeshR.position.set(0.6, 0.16, -7.2);
    this.bodyMount.add(this.beamMeshL, this.beamMeshR);

    this.frontLensMat = new THREE.MeshBasicMaterial({ color: 0xfef9c3 });
    const lensGeo = new THREE.BoxGeometry(0.28, 0.14, 0.08);
    this.frontLensL = new THREE.Mesh(lensGeo, this.frontLensMat);
    this.frontLensL.position.set(-0.6, 0.56, -2.06);
    this.frontLensR = new THREE.Mesh(lensGeo, this.frontLensMat);
    this.frontLensR.position.set(0.6, 0.56, -2.06);
    this.bodyMount.add(this.frontLensL, this.frontLensR);

    this.tailLeftMat = new THREE.MeshBasicMaterial({ color: 0xef4444 });
    this.tailRightMat = new THREE.MeshBasicMaterial({ color: 0xef4444 });
    const tailGeo = new THREE.BoxGeometry(0.32, 0.14, 0.08);
    const tailL = new THREE.Mesh(tailGeo, this.tailLeftMat);
    tailL.position.set(-0.62, 0.56, 2.08);
    const tailR = new THREE.Mesh(tailGeo, this.tailRightMat);
    tailR.position.set(0.62, 0.56, 2.08);

    // Bright white reverse lights on rear (+Z)
    this.revLeftMat = new THREE.MeshBasicMaterial({ color: 0x475569 });
    this.revRightMat = new THREE.MeshBasicMaterial({ color: 0x475569 });
    const revGeo = new THREE.BoxGeometry(0.18, 0.12, 0.08);
    const revL = new THREE.Mesh(revGeo, this.revLeftMat);
    revL.position.set(-0.34, 0.56, 2.08);
    const revR = new THREE.Mesh(revGeo, this.revRightMat);
    revR.position.set(0.34, 0.56, 2.08);
    this.bodyMount.add(tailL, tailR, revL, revR);

    this.group.position.set(laneToWorldX(this.lane), 0, 0);
    this.setVehicle(initialVehicleId);
  }

  private createHeadlight(xOffset: number): THREE.SpotLight {
    const light = new THREE.SpotLight(0xfff3c4, 2.4, 52, Math.PI / 4.2, 0.52, 0.9);
    light.position.set(xOffset, 0.72, -1.9);
    light.target.position.set(xOffset * 1.35, 0, -18);
    light.castShadow = false;
    return light;
  }

  public setVehicle(vehicleId: string): void {
    this.vehicleId = vehicleId;
    const stats = getVehicleEntry(vehicleId);
    this.maxSpeedKmh = stats.topSpeedKmh;
    this.accelRate = stats.accelRate;
    this.handling = stats.handling;
    this.targetSpeedKmh = Math.min(this.targetSpeedKmh, this.maxSpeedKmh);

    const seq = ++this.loadSeq;
    void loadVehicleModel(vehicleId).then((model) => {
      if (seq !== this.loadSeq) return;
      const toRemove = this.bodyMount.children.filter(
        (c) => c.userData.isVehicleMesh === true
      );
      for (const child of toRemove) {
        this.bodyMount.remove(child);
      }
      model.userData.isVehicleMesh = true;
      this.bodyMount.add(model);
    });
  }

  public toggleHeadlights(): boolean {
    this.headlightsOn = !this.headlightsOn;
    this.applyHeadlightState();
    return this.headlightsOn;
  }

  public setHeadlightIntensity(intensity: number): void {
    this.biomeHeadlightIntensity = intensity;
    this.applyHeadlightState();
  }

  private applyHeadlightState(): void {
    const on = this.headlightsOn;
    this.headlightLeft.intensity = on ? this.biomeHeadlightIntensity : 0;
    this.headlightRight.intensity = on ? this.biomeHeadlightIntensity : 0;
    this.beamMeshL.visible = on;
    this.beamMeshR.visible = on;
    this.beamMat.opacity = on
      ? THREE.MathUtils.clamp(this.biomeHeadlightIntensity * 0.1, 0.08, 0.25)
      : 0;
    this.frontLensMat.color.setHex(on ? 0xfef9c3 : 0x334155);
  }

  public canCrash(): boolean {
    return this.crashCooldown <= 0;
  }

  public triggerCrash(pushLaneDir: number, severity = 1.0): void {
    if (this.crashCooldown > 0) return;
    this.crashCooldown = 0.75;

    const dir =
      pushLaneDir === 0 ? (Math.random() < 0.5 ? -1 : 1) : Math.sign(pushLaneDir);
    this.lateralVelocity = dir * (1.8 + severity * 0.9);
    this.speedKmh = Math.max(
      12,
      this.speedKmh * (0.45 - 0.1 * Math.min(1, severity))
    );
    this.crashSpin = dir * (0.45 + severity * 0.25);

    this.spawnCrashSparks(14);
  }

  private spawnCrashSparks(count: number): void {
    for (let i = 0; i < count; i++) {
      const isSmoke = i % 3 === 0;
      const mat = new THREE.MeshBasicMaterial({
        color: isSmoke ? 0x94a3b8 : i % 2 === 0 ? 0xfacc15 : 0xf97316,
        transparent: true,
        opacity: 1,
      });
      const mesh = new THREE.Mesh(this.sparkGeo, mat);
      mesh.position.set(
        (Math.random() - 0.5) * 1.4,
        0.5 + Math.random() * 0.5,
        (Math.random() - 0.5) * 1.8
      );
      this.fxGroup.add(mesh);
      this.particles.push({
        mesh,
        vx: (Math.random() - 0.5) * 10,
        vy: 3 + Math.random() * 5,
        vz: (Math.random() - 0.5) * 8,
        life: 0,
        maxLife: isSmoke ? 0.65 : 0.45,
        baseScale: 1,
      });
    }
  }

  private spawnSpeedTrail(surface: 'smoke' | 'dust' | 'spray', speedNorm: number): void {
    const color =
      surface === 'dust'
        ? 0xd6b48c
        : surface === 'spray'
          ? 0xbae6fd
          : speedNorm > 0.85
            ? 0xe2e8f0
            : 0x94a3b8;

    for (const side of [-0.62, 0.62]) {
      const mat = new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity: 0.55,
      });
      const mesh = new THREE.Mesh(this.puffGeo, mat);
      mesh.position.set(
        side + (Math.random() - 0.5) * 0.18,
        0.22 + Math.random() * 0.12,
        2.15 + Math.random() * 0.25
      );
      this.fxGroup.add(mesh);
      this.particles.push({
        mesh,
        vx: side * (0.4 + Math.random() * 0.6),
        vy: 0.6 + Math.random() * 0.8,
        vz: 4.5 + speedNorm * 6.5,
        life: 0,
        maxLife: 0.38 + speedNorm * 0.22,
        baseScale: 0.55 + speedNorm * 0.65,
      });
    }
  }

  public update(
    dt: number,
    input: { throttle: number; brake: number; steer: number },
    trailSurface: 'smoke' | 'dust' | 'spray' = 'smoke'
  ): { hitWall: boolean } {
    this.elapsed += dt;
    if (this.crashCooldown > 0) {
      this.crashCooldown = Math.max(0, this.crashCooldown - dt);
    }

    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life += dt;
      if (p.life >= p.maxLife) {
        this.fxGroup.remove(p.mesh);
        (p.mesh.material as THREE.Material).dispose();
        this.particles.splice(i, 1);
        continue;
      }
      if (p.baseScale === 1) {
        p.vy -= 14 * dt;
      }
      p.mesh.position.x += p.vx * dt;
      p.mesh.position.y = Math.max(0.1, p.mesh.position.y + p.vy * dt);
      p.mesh.position.z += p.vz * dt;
      const t = 1 - p.life / p.maxLife;
      const scale =
        p.baseScale === 1 ? t : p.baseScale * (0.7 + (1 - t) * 1.1);
      p.mesh.scale.setScalar(scale);
      (p.mesh.material as THREE.MeshBasicMaterial).opacity =
        (p.baseScale === 1 ? 1 : 0.55) * t;
    }

    const cruiseRate = 55 + (this.maxSpeedKmh - 135) * 0.35;
    if (input.throttle > 0) {
      this.targetSpeedKmh = Math.min(
        this.maxSpeedKmh,
        this.targetSpeedKmh + cruiseRate * dt * input.throttle
      );
    }
    if (input.brake > 0) {
      this.targetSpeedKmh = Math.max(
        MIN_SPEED_KMH,
        this.targetSpeedKmh - cruiseRate * 1.45 * dt * input.brake
      );
    }

    const rate =
      Math.abs(this.speedKmh) < Math.abs(this.targetSpeedKmh)
        ? this.accelRate
        : 3.8;
    this.speedKmh = THREE.MathUtils.lerp(
      this.speedKmh,
      this.targetSpeedKmh,
      1 - Math.exp(-rate * dt)
    );
    if (Math.abs(this.speedKmh) < 0.25 && this.targetSpeedKmh === 0) {
      this.speedKmh = 0;
    }

    this.km += (this.speedKmh / 3600) * dt;

    const absSpeed = Math.abs(this.speedKmh);
    const speedFactor = THREE.MathUtils.clamp(absSpeed / 45, 0.25, 1.0);
    const desiredLatVel = input.steer * this.handling * speedFactor;
    if (this.crashCooldown < 0.45) {
      this.lateralVelocity = THREE.MathUtils.lerp(
        this.lateralVelocity,
        desiredLatVel,
        1 - Math.exp(-10 * dt)
      );
    }

    const prevLane = this.lane;
    this.lane += this.lateralVelocity * dt;
    let hitWall = false;

    const split = getSplitState(this.km);
    if (split.splitGap > 0.38) {
      // Median island is open: keep player cleanly inside Left ([-0.96, -0.1]) or Right ([+0.1, +0.96]) branch
      const branch = prevLane < 0 ? -1 : 1;
      if (branch < 0 && this.lane > -0.1) {
        this.lane = -0.1;
        this.lateralVelocity = Math.min(0, this.lateralVelocity);
      } else if (branch > 0 && this.lane < 0.1) {
        this.lane = 0.1;
        this.lateralVelocity = Math.max(0, this.lateralVelocity);
      }
    }

    if (Math.abs(this.lane) > 0.98) {
      const side = Math.sign(this.lane);
      this.lane = side * 0.96;
      if (
        Math.abs(this.speedKmh) > 40 &&
        Math.abs(this.lateralVelocity) > 0.35 &&
        this.canCrash()
      ) {
        this.triggerCrash(-side, 0.65);
        hitWall = true;
      } else {
        this.lateralVelocity *= -0.35;
      }
    }

    this.group.position.x = laneToSplitLateralMeters(this.lane, this.km);

    // Slope pitch (uphill/downhill) + steering yaw/roll
    const roadPt = getHighwayPoint(this.km);
    this.crashSpin *= Math.exp(-6 * dt);
    const dirSign = this.speedKmh < -1 ? -1 : 1;
    const targetYaw = -dirSign * this.lateralVelocity * 0.16 + this.crashSpin;
    const targetRoll = -this.lateralVelocity * 0.09;
    const speedNorm = Math.abs(this.speedKmh) / Math.max(1, this.maxSpeedKmh);
    const absSpeedKmh = Math.abs(this.speedKmh);
    const isLightningSpeed = absSpeedKmh >= LIGHTNING_SPEED_THRESHOLD_KMH;
    const isFireSpeed =
      !isLightningSpeed && absSpeedKmh >= FIRE_SPEED_THRESHOLD_KMH;

    // 200+ km/h -> electric lightning; 150-199 km/h -> rear exhaust fire; <150 -> smoke/dust/spray
    this.exhaustFireFx.update(dt, this.speedKmh);
    this.lightningFx.update(dt, this.speedKmh);
    if (isLightningSpeed || isFireSpeed) {
      this.trailSpawnAccum = 0;
    } else if (Math.abs(this.speedKmh) > 60 || this.speedKmh < -22) {
      const spawnRate = 12 + speedNorm * 26;
      this.trailSpawnAccum += dt * spawnRate;
      while (this.trailSpawnAccum >= 1) {
        this.trailSpawnAccum -= 1;
        this.spawnSpeedTrail(trailSurface, speedNorm);
      }
    } else {
      this.trailSpawnAccum = 0;
    }

    const bobY =
      Math.abs(this.speedKmh) > 1
        ? Math.sin(this.elapsed * (12 + speedNorm * 14)) * 0.018 * speedNorm
        : 0;

    this.bodyMount.rotation.x = THREE.MathUtils.lerp(
      this.bodyMount.rotation.x,
      roadPt.pitch,
      1 - Math.exp(-8 * dt)
    );
    this.bodyMount.rotation.y = THREE.MathUtils.lerp(
      this.bodyMount.rotation.y,
      targetYaw,
      1 - Math.exp(-12 * dt)
    );
    this.bodyMount.rotation.z = THREE.MathUtils.lerp(
      this.bodyMount.rotation.z,
      targetRoll,
      1 - Math.exp(-12 * dt)
    );
    this.bodyMount.position.y = bobY;

    const reversing = this.speedKmh < -1 || this.targetSpeedKmh < -1;
    const braking =
      !reversing && (input.brake > 0 || this.targetSpeedKmh < this.speedKmh - 4);
    this.tailLeftMat.color.setHex(braking ? 0xff6b6b : 0xb91c1c);
    this.tailRightMat.color.setHex(braking ? 0xff6b6b : 0xb91c1c);
    this.revLeftMat.color.setHex(reversing ? 0xf8fafc : 0x475569);
    this.revRightMat.color.setHex(reversing ? 0xf8fafc : 0x475569);

    return { hitWall };
  }
}
