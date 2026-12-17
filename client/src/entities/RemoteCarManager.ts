import * as THREE from 'three';
import { loadVehicleModel } from '../assets/loader';
import { getHighwayPoint, highwayOffsetRelative } from '../world/RoadCurve';
import { laneToSplitLateralMeters } from './PlayerCar';
import { LightningShockFx } from './LightningShockFx';
import { ExhaustFireFx } from './ExhaustFireFx';
import type { PlayerState } from '../network/NetworkClient';

export interface VisibleCarAnchor {
  id: string;
  name: string;
  worldPos: THREE.Vector3;
}

export interface CarCollider {
  id: string;
  name: string;
  km: number;
  lane: number;
  worldX: number;
  worldZ: number;
}

interface RemoteCarEntity {
  id: string;
  name: string;
  vehicleId: string;
  group: THREE.Group;
  bodyMount: THREE.Group;
  currentKm: number;
  targetKm: number;
  currentLane: number;
  targetLane: number;
  speedKmh: number;
  lastSeenMs: number;
  loadSeq: number;
  bumpOffsetLane: number;
  exhaustFireFx: ExhaustFireFx;
  lightningFx: LightningShockFx;
}

const UP_AXIS = new THREE.Vector3(0, 1, 0);

export class RemoteCarManager {
  public readonly group = new THREE.Group();
  private readonly cars = new Map<string, RemoteCarEntity>();
  private readonly tmpOffset = new THREE.Vector3();

  public syncFromServer(players: PlayerState[]): void {
    const now = performance.now();
    const seenIds = new Set<string>();

    for (const p of players) {
      seenIds.add(p.id);
      let car = this.cars.get(p.id);
      if (!car) {
        car = this.createCarEntity(
          p.id,
          p.name,
          p.vehicleId,
          p.km,
          p.lane,
          p.speedKmh
        );
        this.cars.set(p.id, car);
      } else {
        car.name = p.name;
        car.targetKm = p.km;
        car.targetLane = p.lane;
        car.speedKmh = p.speedKmh;
        car.lastSeenMs = now;
        if (car.vehicleId !== p.vehicleId) {
          this.swapVehicleMesh(car, p.vehicleId);
        }
      }
    }

    for (const [id, car] of this.cars.entries()) {
      if (!seenIds.has(id)) {
        car.exhaustFireFx.dispose();
        car.lightningFx.dispose();
        this.group.remove(car.group);
        this.cars.delete(id);
      }
    }
  }

  public clear(): void {
    for (const car of this.cars.values()) {
      car.exhaustFireFx.dispose();
      car.lightningFx.dispose();
      this.group.remove(car.group);
    }
    this.cars.clear();
  }

  public bumpCar(carId: string, pushLaneDir: number): void {
    const car = this.cars.get(carId);
    if (!car) return;
    car.bumpOffsetLane = Math.sign(pushLaneDir || 1) * 0.25;
  }

  public update(dt: number, playerKm: number): void {
    const alphaPos = 1 - Math.exp(-8.5 * dt);
    const origin = getHighwayPoint(playerKm);

    for (const car of this.cars.values()) {
      car.targetKm += (car.speedKmh / 3600) * dt;
      car.bumpOffsetLane *= Math.exp(-6 * dt);

      const prevLane = car.currentLane;
      car.currentKm = THREE.MathUtils.lerp(car.currentKm, car.targetKm, alphaPos);
      car.currentLane = THREE.MathUtils.lerp(
        car.currentLane,
        THREE.MathUtils.clamp(car.targetLane + car.bumpOffsetLane, -0.92, 0.92),
        alphaPos
      );

      const laneDelta = (car.currentLane - prevLane) / Math.max(dt, 0.001);
      const latMeters = laneToSplitLateralMeters(car.currentLane, car.currentKm);
      const pt = getHighwayPoint(car.currentKm);

      highwayOffsetRelative(car.currentKm, latMeters, origin, this.tmpOffset);
      this.tmpOffset.applyAxisAngle(UP_AXIS, origin.theta);
      car.group.position.copy(this.tmpOffset);

      car.group.rotation.set(pt.pitch, origin.theta - pt.theta, 0, 'YXZ');
      car.bodyMount.rotation.y = THREE.MathUtils.lerp(
        car.bodyMount.rotation.y,
        THREE.MathUtils.clamp(-laneDelta * 0.14, -0.25, 0.25),
        1 - Math.exp(-10 * dt)
      );
      car.exhaustFireFx.update(dt, car.speedKmh);
      car.lightningFx.update(dt, car.speedKmh);
    }
  }

  private createCarEntity(
    id: string,
    name: string,
    vehicleId: string,
    km: number,
    lane: number,
    speedKmh: number
  ): RemoteCarEntity {
    const group = new THREE.Group();
    const bodyMount = new THREE.Group();
    const exhaustFireFx = new ExhaustFireFx(false);
    const lightningFx = new LightningShockFx(false);
    group.add(bodyMount);
    group.add(exhaustFireFx.group, lightningFx.group);

    const tailMat = new THREE.MeshBasicMaterial({ color: 0xef4444 });
    const tailGeo = new THREE.BoxGeometry(0.28, 0.12, 0.08);
    const tL = new THREE.Mesh(tailGeo, tailMat);
    tL.position.set(-0.58, 0.54, 2.05);
    const tR = new THREE.Mesh(tailGeo, tailMat);
    tR.position.set(0.58, 0.54, 2.05);
    bodyMount.add(tL, tR);

    this.group.add(group);

    const entity: RemoteCarEntity = {
      id,
      name,
      vehicleId,
      group,
      bodyMount,
      currentKm: km,
      targetKm: km,
      currentLane: lane,
      targetLane: lane,
      speedKmh,
      lastSeenMs: performance.now(),
      loadSeq: 0,
      bumpOffsetLane: 0,
      exhaustFireFx,
      lightningFx,
    };

    this.swapVehicleMesh(entity, vehicleId);
    return entity;
  }

  private swapVehicleMesh(car: RemoteCarEntity, vehicleId: string): void {
    car.vehicleId = vehicleId;
    const seq = ++car.loadSeq;
    void loadVehicleModel(vehicleId).then((model) => {
      if (seq !== car.loadSeq) return;
      const old = car.bodyMount.children.filter((c) => c.userData.isVehicleMesh === true);
      for (const c of old) car.bodyMount.remove(c);
      model.userData.isVehicleMesh = true;
      car.bodyMount.add(model);
    });
  }

  public getColliders(): CarCollider[] {
    const out: CarCollider[] = [];
    for (const car of this.cars.values()) {
      out.push({
        id: car.id,
        name: car.name,
        km: car.currentKm,
        lane: car.currentLane,
        worldX: car.group.position.x,
        worldZ: car.group.position.z,
      });
    }
    return out;
  }

  public getVisibleAnchors(): VisibleCarAnchor[] {
    const anchors: VisibleCarAnchor[] = [];
    for (const car of this.cars.values()) {
      anchors.push({
        id: car.id,
        name: car.name,
        worldPos: new THREE.Vector3(
          car.group.position.x,
          car.group.position.y + 2.25,
          car.group.position.z
        ),
      });
    }
    return anchors;
  }

  public getCarCount(): number {
    return this.cars.size;
  }
}
