import * as THREE from 'three';
import type { LightingOverlay, TimeOfDayMode } from '../engine/SceneEngine';
import type { BiomeId } from '../assets/manifest';

export type WeatherMode = 'auto' | 'clear' | 'rain' | 'snow' | 'mist' | 'fireflies';
export type ActiveWeather = 'clear' | 'rain' | 'snow' | 'mist' | 'fireflies';

const TOD_CYCLE: TimeOfDayMode[] = ['auto', 'day', 'sunset', 'twilight', 'night', 'dawn'];
const WEATHER_CYCLE: WeatherMode[] = ['auto', 'clear', 'rain', 'snow', 'mist', 'fireflies'];
const ALL_WEATHERS: ActiveWeather[] = ['clear', 'rain', 'snow', 'mist', 'fireflies'];

interface ParticleItem {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
}

const PARTICLE_COUNT = 220;
const DAY_CYCLE_SECONDS = 90; // full smooth night -> dawn -> day -> sunset -> night flow

export class WeatherAndLightingSystem {
  public readonly group = new THREE.Group();

  private todMode: TimeOfDayMode = 'auto';
  private weatherMode: WeatherMode = 'auto';
  // Start at a random point in the day-night gradient each session
  private cycleClock = Math.random() * DAY_CYCLE_SECONDS;

  private readonly particles: ParticleItem[] = [];
  private readonly rainMesh: THREE.InstancedMesh;
  private readonly snowMesh: THREE.InstancedMesh;
  private readonly rainMat: THREE.MeshBasicMaterial;
  private readonly snowMat: THREE.MeshBasicMaterial;
  private readonly dummy = new THREE.Object3D();

  private weatherDeck: ActiveWeather[] = [];
  private autoWeatherTarget: ActiveWeather;
  private nextWeatherSwitchAt: number;
  private activeWeather: ActiveWeather = 'clear';
  private weatherIntensity = 0;
  private fogScale = 1.0;
  private wetRoadFactor = 0;

  constructor() {
    this.rainMat = new THREE.MeshBasicMaterial({
      color: 0xbae6fd,
      transparent: true,
      opacity: 0,
    });
    this.rainMesh = new THREE.InstancedMesh(
      new THREE.BoxGeometry(0.05, 0.85, 0.05),
      this.rainMat,
      PARTICLE_COUNT
    );
    this.rainMesh.frustumCulled = false;

    this.snowMat = new THREE.MeshBasicMaterial({
      color: 0xf8fafc,
      transparent: true,
      opacity: 0,
    });
    this.snowMesh = new THREE.InstancedMesh(
      new THREE.BoxGeometry(0.18, 0.18, 0.18),
      this.snowMat,
      PARTICLE_COUNT
    );
    this.snowMesh.frustumCulled = false;

    this.group.add(this.rainMesh, this.snowMesh);

    for (let i = 0; i < PARTICLE_COUNT; i++) {
      this.particles.push({
        x: (Math.random() - 0.5) * 38,
        y: Math.random() * 18,
        z: 10 - Math.random() * 44,
        vx: (Math.random() - 0.5) * 1.5,
        vy: -1,
        vz: (Math.random() - 0.5) * 1.5,
      });
    }

    // Shuffle all 5 weather states so none repeat until all 5 have cycled
    this.refillWeatherDeck(null);
    this.autoWeatherTarget = this.weatherDeck.pop()!;
    this.activeWeather = this.autoWeatherTarget;
    this.nextWeatherSwitchAt = performance.now() + 18_000 + Math.random() * 18_000;
  }

  private refillWeatherDeck(avoidFirst: ActiveWeather | null): void {
    const deck = [...ALL_WEATHERS];
    for (let i = deck.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [deck[i], deck[j]] = [deck[j], deck[i]];
    }
    if (avoidFirst && deck[deck.length - 1] === avoidFirst) {
      [deck[0], deck[deck.length - 1]] = [deck[deck.length - 1], deck[0]];
    }
    this.weatherDeck = deck;
  }

  public cycleTimeOfDay(): TimeOfDayMode {
    const idx = TOD_CYCLE.indexOf(this.todMode);
    this.todMode = TOD_CYCLE[(idx + 1) % TOD_CYCLE.length];
    return this.todMode;
  }

  public cycleWeather(): WeatherMode {
    const idx = WEATHER_CYCLE.indexOf(this.weatherMode);
    this.weatherMode = WEATHER_CYCLE[(idx + 1) % WEATHER_CYCLE.length];
    return this.weatherMode;
  }

  public getTimeOfDayMode(): TimeOfDayMode {
    return this.todMode;
  }

  public getWeatherMode(): WeatherMode {
    return this.weatherMode;
  }

  public getActiveWeather(): ActiveWeather {
    return this.activeWeather;
  }

  public getFogScale(): number {
    return this.fogScale;
  }

  public getWetRoadFactor(): number {
    return this.wetRoadFactor;
  }

  public computeLighting(dt: number): LightingOverlay {
    this.cycleClock = (this.cycleClock + dt) % DAY_CYCLE_SECONDS;

    // Continuous 0..1 phase: 0=dawn -> 0.25=noon -> 0.5=sunset -> 0.75=midnight -> 1.0=dawn
    let phase = this.cycleClock / DAY_CYCLE_SECONDS;
    if (this.todMode === 'dawn') phase = 0.02;
    else if (this.todMode === 'day') phase = 0.25;
    else if (this.todMode === 'sunset') phase = 0.50;
    else if (this.todMode === 'twilight') phase = 0.62;
    else if (this.todMode === 'night') phase = 0.78;

    const sunWave = Math.sin(phase * Math.PI * 2); // +1 noon, -1 midnight
    const dayness = THREE.MathUtils.smoothstep(sunWave, -0.55, 0.65);

    const dawnWeight = Math.exp(-Math.pow((phase - 0.0) / 0.08, 2)) +
      Math.exp(-Math.pow((phase - 1.0) / 0.08, 2));
    const sunsetWeight = Math.exp(-Math.pow((phase - 0.5) / 0.09, 2));
    const goldenWeight = Math.min(1, dawnWeight + sunsetWeight);

    const skyTint = new THREE.Color(0x030612)
      .lerp(new THREE.Color(0x93c5fd), dayness)
      .lerp(new THREE.Color(0xfb7185), goldenWeight * 0.65);

    const fogTint = new THREE.Color(0x070b1a)
      .lerp(new THREE.Color(0xdbeafe), dayness)
      .lerp(new THREE.Color(0xfdba74), goldenWeight * 0.6);

    const sunTint = new THREE.Color(0x4338ca)
      .lerp(new THREE.Color(0xfffbeb), dayness)
      .lerp(new THREE.Color(0xfb923c), goldenWeight * 0.85);

    let label = 'Daylight';
    if (phase < 0.1 || phase > 0.92) label = 'Dawn';
    else if (phase < 0.42) label = 'Daylight';
    else if (phase < 0.58) label = 'Sunset';
    else if (phase < 0.68) label = 'Twilight';
    else label = 'Dark Night';

    return {
      mode: this.todMode,
      label: this.todMode === 'auto' ? `Flow (${label})` : label,
      sunElevation: dayness,
      sunAzimuth: phase * Math.PI * 2,
      skyTint,
      fogTint,
      sunTint,
      ambientBoost: THREE.MathUtils.lerp(0.12, 0.72, dayness),
      sunMultiplier: THREE.MathUtils.lerp(0.18, 1.32, dayness),
      nightFactor: 1 - dayness,
    };
  }

  public updateWeather(
    dt: number,
    _biomeId: BiomeId,
    _km: number,
    playerSpeedKmh: number
  ): void {
    const now = performance.now();

    if (this.weatherMode !== 'auto') {
      this.activeWeather = this.weatherMode;
    } else {
      if (now >= this.nextWeatherSwitchAt) {
        if (this.weatherDeck.length === 0) {
          this.refillWeatherDeck(this.autoWeatherTarget);
        }
        this.autoWeatherTarget = this.weatherDeck.pop()!;
        this.nextWeatherSwitchAt = now + 18_000 + Math.random() * 20_000;
      }
      this.activeWeather = this.autoWeatherTarget;
    }

    const wantParticles =
      this.activeWeather === 'rain' ||
      this.activeWeather === 'snow' ||
      this.activeWeather === 'fireflies';

    // Smooth gradual fade-in/out so weather flows naturally
    this.weatherIntensity = THREE.MathUtils.lerp(
      this.weatherIntensity,
      wantParticles ? 1 : 0,
      1 - Math.exp(-0.9 * dt)
    );

    const targetFog =
      this.activeWeather === 'mist'
        ? 0.56
        : this.activeWeather === 'rain' || this.activeWeather === 'snow'
          ? 0.76
          : 1.0;
    this.fogScale = THREE.MathUtils.lerp(this.fogScale, targetFog, 1 - Math.exp(-0.8 * dt));

    const targetWet = this.activeWeather === 'rain' ? 1 : 0;
    this.wetRoadFactor = THREE.MathUtils.lerp(
      this.wetRoadFactor,
      targetWet,
      1 - Math.exp(-0.7 * dt)
    );

    const speedMetersPerSec = playerSpeedKmh / 3.6;

    this.rainMesh.visible =
      this.activeWeather === 'rain' && this.weatherIntensity > 0.03;
    this.snowMesh.visible =
      (this.activeWeather === 'snow' || this.activeWeather === 'fireflies') &&
      this.weatherIntensity > 0.03;

    this.rainMat.opacity = 0.65 * this.weatherIntensity;
    this.snowMat.opacity = 0.85 * this.weatherIntensity;
    this.snowMat.color.setHex(
      this.activeWeather === 'fireflies' ? 0xfef08a : 0xf8fafc
    );

    if (!this.rainMesh.visible && !this.snowMesh.visible) {
      return;
    }

    for (let i = 0; i < PARTICLE_COUNT; i++) {
      const p = this.particles[i];
      if (this.activeWeather === 'rain') {
        p.y -= 24 * dt;
        p.z += speedMetersPerSec * dt * 0.75;
        p.x -= 2.5 * dt;
      } else if (this.activeWeather === 'snow') {
        p.y -= 4.2 * dt;
        p.x += Math.sin(p.y + i) * 1.4 * dt;
        p.z += speedMetersPerSec * dt * 0.45;
      } else if (this.activeWeather === 'fireflies') {
        p.y += Math.sin(now * 0.002 + i) * 0.8 * dt;
        p.x += Math.cos(now * 0.0015 + i) * 1.1 * dt;
        p.z += speedMetersPerSec * dt * 0.3;
      }

      if (p.y < 0.2 || p.y > 18 || p.z > 12 || p.z < -36 || Math.abs(p.x) > 22) {
        p.x = (Math.random() - 0.5) * 38;
        p.y =
          this.activeWeather === 'fireflies'
            ? 0.6 + Math.random() * 5
            : 14 + Math.random() * 4;
        p.z = 8 - Math.random() * 42;
      }

      this.dummy.position.set(p.x, p.y, p.z);
      if (this.activeWeather === 'rain') {
        this.dummy.rotation.set(0.22, 0, 0.08);
        this.dummy.scale.set(1, 1, 1);
        this.dummy.updateMatrix();
        this.rainMesh.setMatrixAt(i, this.dummy.matrix);
      } else {
        const s = this.activeWeather === 'fireflies' ? 0.75 : 1;
        this.dummy.rotation.set(0, p.y, 0);
        this.dummy.scale.setScalar(s);
        this.dummy.updateMatrix();
        this.snowMesh.setMatrixAt(i, this.dummy.matrix);
      }
    }

    if (this.activeWeather === 'rain') {
      this.rainMesh.instanceMatrix.needsUpdate = true;
    } else {
      this.snowMesh.instanceMatrix.needsUpdate = true;
    }
  }
}
