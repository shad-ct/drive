import * as THREE from 'three';

export const LIGHTNING_SPEED_THRESHOLD_KMH = 200;

const UNIT_BOX = new THREE.BoxGeometry(1, 1, 1);
const Z_AXIS = new THREE.Vector3(0, 0, 1);
const TMP_DIR = new THREE.Vector3();

const SHOCK_COLORS = [0x38bdf8, 0xe0f2fe, 0x7dd3fc, 0xffffff, 0xa855f7] as const;

interface ActiveBolt {
  obj: THREE.Object3D;
  mat: THREE.MeshBasicMaterial;
  vz: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  baseOpacity: number;
  isSpark: boolean;
}

/**
 * Renders low-poly jagged electric lightning bolts, chassis shock arcs, and
 * high-voltage sparks around/behind vehicles moving at 200+ km/h.
 */
export class LightningShockFx {
  public readonly group = new THREE.Group();

  private readonly active: ActiveBolt[] = [];
  private readonly glowLight: THREE.PointLight | null;
  private spawnAccum = 0;
  private flickerPhase = 0;

  constructor(withLight = false) {
    if (withLight) {
      this.glowLight = new THREE.PointLight(0x38bdf8, 0, 8.5, 2);
      this.glowLight.position.set(0, 0.55, 1.5);
      this.group.add(this.glowLight);
    } else {
      this.glowLight = null;
    }
  }

  public update(dt: number, speedKmh: number): void {
    const absSpeed = Math.abs(speedKmh);
    const energized = absSpeed >= LIGHTNING_SPEED_THRESHOLD_KMH;

    // Advance and fade existing shock bolts & sparks
    for (let i = this.active.length - 1; i >= 0; i--) {
      const b = this.active[i];
      b.life += dt;
      if (b.life >= b.maxLife) {
        this.group.remove(b.obj);
        b.mat.dispose();
        this.active.splice(i, 1);
        continue;
      }
      b.obj.position.x += b.vx * dt;
      b.obj.position.y = Math.max(0.08, b.obj.position.y + b.vy * dt);
      b.obj.position.z += b.vz * dt;

      const remain = 1 - b.life / b.maxLife;
      // High-frequency electric strobe flicker
      const strobe = Math.random() > 0.22 ? 1.0 : 0.3;
      b.mat.opacity = b.baseOpacity * remain * strobe;
    }

    if (!energized) {
      this.spawnAccum = 0;
      if (this.glowLight) {
        this.glowLight.intensity = THREE.MathUtils.lerp(
          this.glowLight.intensity,
          0,
          1 - Math.exp(-18 * dt)
        );
      }
      return;
    }

    const overdrive = THREE.MathUtils.clamp((absSpeed - 200) / 25, 0.25, 1.0);
    const spawnRate = 26 + overdrive * 22;
    this.spawnAccum += dt * spawnRate;
    while (this.spawnAccum >= 1) {
      this.spawnAccum -= 1;
      this.spawnShockBurst(overdrive, speedKmh < 0 ? -1 : 1);
    }

    if (this.glowLight) {
      this.flickerPhase += dt * 48;
      const pulse =
        0.55 +
        0.45 * Math.sin(this.flickerPhase) * Math.cos(this.flickerPhase * 1.7) +
        Math.random() * 0.65;
      this.glowLight.intensity = (1.1 + overdrive * 1.4) * pulse;
      this.glowLight.color.setHex(Math.random() > 0.3 ? 0x38bdf8 : 0xbae6fd);
    }
  }

  private spawnShockBurst(overdrive: number, dirSign: number): void {
    // 1. Rear exhaust/tire lightning arc
    this.spawnRearBolt(overdrive, dirSign);

    // 2. Occasional chassis flank shock arc hugging the car sides
    if (Math.random() < 0.45 + overdrive * 0.25) {
      this.spawnChassisArc(overdrive);
    }

    // 3. Crisp high-voltage sparks flying off the rear
    if (Math.random() < 0.7) {
      this.spawnElectricSpark(overdrive, dirSign);
    }
  }

  private spawnRearBolt(overdrive: number, dirSign: number): void {
    const side = Math.random() < 0.5 ? -1 : 1;
    const startX = side * (0.52 + Math.random() * 0.35);
    const startY = 0.22 + Math.random() * 0.32;
    const startZ = dirSign * (1.85 + Math.random() * 0.25);

    const points: THREE.Vector3[] = [new THREE.Vector3(startX, startY, startZ)];
    const segCount = 3 + Math.floor(Math.random() * 2);
    const reach = 2.0 + overdrive * 2.2 + Math.random() * 1.1;

    for (let s = 1; s <= segCount; s++) {
      const f = s / segCount;
      points.push(
        new THREE.Vector3(
          startX + side * f * (0.25 + Math.random() * 0.45) + (Math.random() - 0.5) * 0.68,
          THREE.MathUtils.clamp(startY + (Math.random() - 0.35) * 0.65, 0.12, 1.15),
          startZ + dirSign * f * reach
        )
      );
    }

    // Add a short jagged fork branch half the time
    let fork: [THREE.Vector3, THREE.Vector3] | undefined;
    if (Math.random() < 0.5 && points.length >= 3) {
      const root = points[1];
      fork = [
        root,
        new THREE.Vector3(
          root.x + side * (0.3 + Math.random() * 0.5),
          THREE.MathUtils.clamp(root.y + (Math.random() - 0.4) * 0.55, 0.1, 1.1),
          root.z + dirSign * (0.55 + Math.random() * 0.75)
        ),
      ];
    }

    this.addSegmentedBolt(points, fork, {
      thickness: 0.065 + overdrive * 0.03,
      vz: dirSign * (5.0 + overdrive * 4.5),
      maxLife: 0.075 + Math.random() * 0.065,
      baseOpacity: 0.95,
    });
  }

  private spawnChassisArc(overdrive: number): void {
    const side = Math.random() < 0.5 ? -1 : 1;
    const baseX = side * (0.9 + Math.random() * 0.22);
    const zStart = -1.35 + Math.random() * 0.8;
    const zEnd = 1.35 + Math.random() * 0.65;
    const segCount = 3;

    const points: THREE.Vector3[] = [];
    for (let s = 0; s <= segCount; s++) {
      const f = s / segCount;
      points.push(
        new THREE.Vector3(
          baseX + (Math.random() - 0.5) * 0.32,
          0.32 + Math.random() * 0.52,
          THREE.MathUtils.lerp(zStart, zEnd, f)
        )
      );
    }

    this.addSegmentedBolt(points, undefined, {
      thickness: 0.05 + overdrive * 0.02,
      vz: 0.4,
      maxLife: 0.065 + Math.random() * 0.055,
      baseOpacity: 0.9,
    });
  }

  private spawnElectricSpark(overdrive: number, dirSign: number): void {
    const side = Math.random() < 0.5 ? -1 : 1;
    const color = SHOCK_COLORS[Math.floor(Math.random() * SHOCK_COLORS.length)];
    const mat = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.95,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(UNIT_BOX, mat);
    mesh.scale.set(0.08, 0.08, 0.35 + overdrive * 0.28);
    mesh.position.set(
      side * (0.55 + Math.random() * 0.45),
      0.2 + Math.random() * 0.45,
      dirSign * (1.8 + Math.random() * 0.5)
    );
    this.group.add(mesh);
    this.active.push({
      obj: mesh,
      mat,
      vx: side * (1.2 + Math.random() * 2.4),
      vy: 0.8 + Math.random() * 2.2,
      vz: dirSign * (9.5 + overdrive * 7.5),
      life: 0,
      maxLife: 0.14 + Math.random() * 0.1,
      baseOpacity: 0.95,
      isSpark: true,
    });
  }

  private addSegmentedBolt(
    points: THREE.Vector3[],
    fork: [THREE.Vector3, THREE.Vector3] | undefined,
    opts: { thickness: number; vz: number; maxLife: number; baseOpacity: number }
  ): void {
    const color = SHOCK_COLORS[Math.floor(Math.random() * SHOCK_COLORS.length)];
    const mat = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: opts.baseOpacity,
      depthWrite: false,
    });
    const boltGroup = new THREE.Group();

    const attachSegment = (a: THREE.Vector3, b: THREE.Vector3, widthScale: number) => {
      TMP_DIR.subVectors(b, a);
      const len = TMP_DIR.length();
      if (len < 0.01) return;
      const seg = new THREE.Mesh(UNIT_BOX, mat);
      seg.position.copy(a).add(b).multiplyScalar(0.5);
      seg.scale.set(widthScale, widthScale, len);
      seg.quaternion.setFromUnitVectors(Z_AXIS, TMP_DIR.normalize());
      boltGroup.add(seg);
    };

    for (let i = 0; i < points.length - 1; i++) {
      attachSegment(points[i], points[i + 1], opts.thickness);
    }
    if (fork) {
      attachSegment(fork[0], fork[1], opts.thickness * 0.72);
    }

    this.group.add(boltGroup);
    this.active.push({
      obj: boltGroup,
      mat,
      vx: (Math.random() - 0.5) * 0.8,
      vy: (Math.random() - 0.5) * 0.4,
      vz: opts.vz,
      life: 0,
      maxLife: opts.maxLife,
      baseOpacity: opts.baseOpacity,
      isSpark: false,
    });
  }

  public dispose(): void {
    for (const b of this.active) {
      this.group.remove(b.obj);
      b.mat.dispose();
    }
    this.active.length = 0;
  }
}

