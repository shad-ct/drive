import * as THREE from 'three';
import { LIGHTNING_SPEED_THRESHOLD_KMH } from './LightningShockFx';

export const FIRE_SPEED_THRESHOLD_KMH = 150;

const UNIT_BOX = new THREE.BoxGeometry(1, 1, 1);

const FIRE_PALETTE = [0xfef08a, 0xfacc15, 0xf97316, 0xef4444] as const;

interface FireParticle {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
  startScale: number;
  colorStage: number;
}

interface NozzlePair {
  outer: THREE.Mesh;
  inner: THREE.Mesh;
  sideX: number;
}

/**
 * Renders twin rear exhaust flames, trailing fire plumes, embers, and warm
 * tailpipe glow when driving at 150–199 km/h (before 200+ lightning kicks in).
 */
export class ExhaustFireFx {
  public readonly group = new THREE.Group();

  private readonly nozzles: NozzlePair[] = [];
  private readonly outerMat: THREE.MeshBasicMaterial;
  private readonly innerMat: THREE.MeshBasicMaterial;
  private readonly particles: FireParticle[] = [];
  private readonly glowLight: THREE.PointLight | null;
  private spawnAccum = 0;
  private flickerTime = 0;

  constructor(withLight = false) {
    this.outerMat = new THREE.MeshBasicMaterial({
      color: 0xf97316,
      transparent: true,
      opacity: 0.88,
      depthWrite: false,
    });
    this.innerMat = new THREE.MeshBasicMaterial({
      color: 0xfef08a,
      transparent: true,
      opacity: 0.96,
      depthWrite: false,
    });

    for (const sideX of [-0.54, 0.54]) {
      const outer = new THREE.Mesh(UNIT_BOX, this.outerMat);
      outer.visible = false;
      const inner = new THREE.Mesh(UNIT_BOX, this.innerMat);
      inner.visible = false;
      this.group.add(outer, inner);
      this.nozzles.push({ outer, inner, sideX });
    }

    if (withLight) {
      this.glowLight = new THREE.PointLight(0xf97316, 0, 7.5, 2);
      this.glowLight.position.set(0, 0.45, 2.2);
      this.group.add(this.glowLight);
    } else {
      this.glowLight = null;
    }
  }

  public update(dt: number, speedKmh: number): void {
    const absSpeed = Math.abs(speedKmh);
    const active =
      absSpeed >= FIRE_SPEED_THRESHOLD_KMH &&
      absSpeed < LIGHTNING_SPEED_THRESHOLD_KMH;

    // Advance trailing flame puffs & embers
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life += dt;
      if (p.life >= p.maxLife) {
        this.group.remove(p.mesh);
        p.mat.dispose();
        this.particles.splice(i, 1);
        continue;
      }
      p.mesh.position.x += p.vx * dt;
      p.mesh.position.y = Math.max(0.1, p.mesh.position.y + p.vy * dt);
      p.mesh.position.z += p.vz * dt;

      const progress = p.life / p.maxLife;
      const remain = 1 - progress;
      const scale = p.startScale * (0.45 + remain * 0.75);
      p.mesh.scale.set(scale, scale, scale * 1.45);
      p.mat.opacity = 0.9 * remain;

      // Shift hotter yellow -> orange -> red as flame cools
      if (progress > 0.65 && p.colorStage < 2) {
        p.colorStage = 2;
        p.mat.color.setHex(0xdc2626);
      } else if (progress > 0.3 && p.colorStage < 1) {
        p.colorStage = 1;
        p.mat.color.setHex(0xf97316);
      }
    }

    if (!active) {
      this.spawnAccum = 0;
      for (const n of this.nozzles) {
        n.outer.visible = false;
        n.inner.visible = false;
      }
      if (this.glowLight) {
        this.glowLight.intensity = THREE.MathUtils.lerp(
          this.glowLight.intensity,
          0,
          1 - Math.exp(-18 * dt)
        );
      }
      return;
    }

    const heat = THREE.MathUtils.clamp((absSpeed - 150) / 50, 0.25, 1.0);
    const dirSign = speedKmh < 0 ? -1 : 1;
    this.flickerTime += dt * 42;

    // Update attached twin exhaust flame jets
    this.outerMat.color.setHex(Math.random() > 0.28 ? 0xf97316 : 0xef4444);
    this.innerMat.color.setHex(Math.random() > 0.3 ? 0xfef08a : 0xfde047);

    for (let i = 0; i < this.nozzles.length; i++) {
      const n = this.nozzles[i];
      const pulse =
        0.78 +
        0.25 * Math.sin(this.flickerTime + i * 2.1) +
        Math.random() * 0.35;
      const outerLen = (0.75 + heat * 0.95) * pulse;
      const innerLen = outerLen * 0.62;
      const width = 0.24 + heat * 0.1;

      n.outer.visible = true;
      n.outer.scale.set(width, width * 0.9, outerLen);
      n.outer.position.set(
        n.sideX + (Math.random() - 0.5) * 0.04,
        0.28 + (Math.random() - 0.5) * 0.03,
        dirSign * (2.02 + outerLen * 0.5)
      );

      n.inner.visible = true;
      n.inner.scale.set(width * 0.58, width * 0.55, innerLen);
      n.inner.position.set(
        n.sideX + (Math.random() - 0.5) * 0.02,
        0.28,
        dirSign * (2.02 + innerLen * 0.5)
      );
    }

    // Emit trailing fire cubes and hot embers
    const spawnRate = 28 + heat * 24;
    this.spawnAccum += dt * spawnRate;
    while (this.spawnAccum >= 1) {
      this.spawnAccum -= 1;
      this.spawnFlamePuff(heat, dirSign);
    }

    if (this.glowLight) {
      const lightPulse =
        0.65 + 0.35 * Math.sin(this.flickerTime * 0.85) + Math.random() * 0.35;
      this.glowLight.intensity = (1.0 + heat * 1.1) * lightPulse;
    }
  }

  private spawnFlamePuff(heat: number, dirSign: number): void {
    const side = Math.random() < 0.5 ? -0.54 : 0.54;
    const isEmber = Math.random() < 0.35;
    const color = isEmber
      ? 0xfef08a
      : FIRE_PALETTE[Math.floor(Math.random() * 3)];

    const mat = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(UNIT_BOX, mat);
    mesh.position.set(
      side + (Math.random() - 0.5) * 0.14,
      0.24 + Math.random() * 0.12,
      dirSign * (2.15 + Math.random() * 0.35)
    );
    this.group.add(mesh);

    this.particles.push({
      mesh,
      mat,
      vx: (Math.random() - 0.5) * (isEmber ? 2.2 : 0.9),
      vy: (isEmber ? 1.4 : 0.5) + Math.random() * 1.4,
      vz: dirSign * (7.2 + heat * 5.8 + Math.random() * 2.5),
      life: 0,
      maxLife: isEmber ? 0.22 + Math.random() * 0.12 : 0.14 + Math.random() * 0.08,
      startScale: isEmber ? 0.11 : 0.22 + heat * 0.14,
      colorStage: 0,
    });
  }

  public dispose(): void {
    for (const p of this.particles) {
      this.group.remove(p.mesh);
      p.mat.dispose();
    }
    this.particles.length = 0;
    this.outerMat.dispose();
    this.innerMat.dispose();
  }
}

