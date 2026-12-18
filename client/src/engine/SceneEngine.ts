import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPixelatedPass } from 'three/examples/jsm/postprocessing/RenderPixelatedPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import type { BlendedBiomeAtmosphere } from '../world/biomes';

export type TimeOfDayMode = 'auto' | 'day' | 'sunset' | 'twilight' | 'night' | 'dawn';

export interface LightingOverlay {
  mode: TimeOfDayMode;
  label: string;
  sunElevation: number; // 0..1
  sunAzimuth: number;
  skyTint: THREE.Color;
  fogTint: THREE.Color;
  sunTint: THREE.Color;
  ambientBoost: number;
  sunMultiplier: number;
  nightFactor: number; // 0 day .. 1 deep night
}

/**
 * Isometric / angled top-down Three.js engine using EffectComposer +
 * RenderPixelatedPass + OutputPass for crisp, vibrant sRGB pixel 3D rendering.
 */
export class SceneEngine {
  public readonly scene: THREE.Scene;
  public readonly camera: THREE.OrthographicCamera;
  public readonly renderer: THREE.WebGLRenderer;

  private readonly ambientLight: THREE.AmbientLight;
  private readonly hemiLight: THREE.HemisphereLight;
  private readonly sunLight: THREE.DirectionalLight;
  private readonly fog: THREE.Fog;

  private readonly composer: EffectComposer;
  private readonly pixelPass: RenderPixelatedPass;
  private readonly outputPass: OutputPass;

  private readonly orthoHalfHeight = 9.8;
  private readonly cameraOffset = new THREE.Vector3(12.5, 16.5, 15.0);
  private readonly lookAheadOffset = new THREE.Vector3(0, 0.5, -9.0);
  private readonly currentLookTarget = new THREE.Vector3(0, 0.5, -9.0);

  private shakeIntensity = 0;

  constructor(container: HTMLElement) {
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x5282b8);
    this.fog = new THREE.Fog(0x7aa4cf, 62, 124);
    this.scene.fog = this.fog;

    const w = Math.max(1, window.innerWidth);
    const h = Math.max(1, window.innerHeight);
    const aspect = w / h;
    const viewHalfHeight = this.getViewHalfHeight(w, h);

    this.camera = new THREE.OrthographicCamera(
      -viewHalfHeight * aspect,
      viewHalfHeight * aspect,
      viewHalfHeight,
      -viewHalfHeight,
      0.5,
      220
    );
    this.camera.position.copy(this.cameraOffset);
    this.camera.lookAt(this.lookAheadOffset);

    this.renderer = new THREE.WebGLRenderer({
      antialias: false,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(w, h);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.18;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    container.appendChild(this.renderer.domElement);

    // Vibrant 3-point atmospheric lighting
    this.ambientLight = new THREE.AmbientLight(0xffffff, 0.55);
    this.scene.add(this.ambientLight);

    this.hemiLight = new THREE.HemisphereLight(0xdbeafe, 0x64748b, 0.95);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(0xfffbeb, 1.55);
    this.sunLight.position.set(22, 34, 14);
    this.sunLight.target.position.set(0, 0, -10);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(1024, 1024);
    this.sunLight.shadow.camera.near = 5;
    this.sunLight.shadow.camera.far = 110;
    this.sunLight.shadow.camera.left = -36;
    this.sunLight.shadow.camera.right = 36;
    this.sunLight.shadow.camera.top = 44;
    this.sunLight.shadow.camera.bottom = -44;
    this.sunLight.shadow.bias = -0.0005;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    // Crisp pixelated pass + proper sRGB OutputPass (higher clarity on vehicles)
    this.composer = new EffectComposer(this.renderer);
    const pixelSize = this.computePixelSize(h);
    this.pixelPass = new RenderPixelatedPass(pixelSize, this.scene, this.camera, {
      normalEdgeStrength: 0.14,
      depthEdgeStrength: 0.2,
    });
    this.outputPass = new OutputPass();
    this.composer.addPass(this.pixelPass);
    this.composer.addPass(this.outputPass);
    this.composer.setSize(w, h);

    window.addEventListener('resize', this.handleResize);
  }

  private computePixelSize(height: number): number {
    // Crisp ~540p pixel density so vehicles remain razor-sharp while preserving retro pixel edges
    return Math.max(1, Math.min(2, Math.round(height / 540)));
  }

  private getViewHalfHeight(width: number, height: number): number {
    return width / height < 0.8 ? 15.2 : this.orthoHalfHeight;
  }

  private isMobileViewport(): boolean {
    return window.innerWidth / Math.max(1, window.innerHeight) < 0.8;
  }

  public handleResize = (): void => {
    const w = Math.max(1, window.innerWidth);
    const h = Math.max(1, window.innerHeight);
    const aspect = w / h;
    const viewHalfHeight = this.getViewHalfHeight(w, h);

    this.camera.left = -viewHalfHeight * aspect;
    this.camera.right = viewHalfHeight * aspect;
    this.camera.top = viewHalfHeight;
    this.camera.bottom = -viewHalfHeight;
    this.camera.updateProjectionMatrix();

    this.renderer.setSize(w, h);
    this.pixelPass.setPixelSize(this.computePixelSize(h));
    this.composer.setSize(w, h);
  };

  public triggerShake(amount: number): void {
    this.shakeIntensity = Math.min(1.4, Math.max(this.shakeIntensity, amount));
  }

  public applyAtmosphere(
    atmo: BlendedBiomeAtmosphere,
    lighting: LightingOverlay,
    fogScale = 1.0
  ): void {
    // At deep night, heavily darken sky & fog so headlights truly illuminate the highway
    const skyMix = THREE.MathUtils.lerp(0.45, 0.9, lighting.nightFactor);
    const fogMix = THREE.MathUtils.lerp(0.45, 0.88, lighting.nightFactor);
    const sky = atmo.skyColor.clone().lerp(lighting.skyTint, skyMix);
    const fogCol = atmo.fogColor.clone().lerp(lighting.fogTint, fogMix);
    const sunCol = atmo.sunColor.clone().lerp(lighting.sunTint, 0.6);

    this.fog.color.copy(fogCol);
    this.fog.near = 52 * fogScale * (1 - lighting.nightFactor * 0.25);
    this.fog.far = 114 * fogScale * (1 - lighting.nightFactor * 0.2);

    if (this.scene.background instanceof THREE.Color) {
      this.scene.background.copy(sky);
    }

    this.ambientLight.intensity = lighting.ambientBoost;
    this.hemiLight.color
      .copy(atmo.hemiSkyColor)
      .lerp(lighting.skyTint, THREE.MathUtils.lerp(0.35, 0.85, lighting.nightFactor));
    this.hemiLight.groundColor
      .copy(atmo.hemiGroundColor)
      .lerp(new THREE.Color(0x050814), lighting.nightFactor * 0.8);
    this.hemiLight.intensity =
      atmo.hemiIntensity * THREE.MathUtils.lerp(1.0, 0.24, lighting.nightFactor);

    this.sunLight.color.copy(sunCol);
    this.sunLight.intensity = atmo.sunIntensity * lighting.sunMultiplier;

    const r = 34;
    const elevAngle = 0.25 + lighting.sunElevation * 0.95;
    this.sunLight.position.set(
      Math.cos(lighting.sunAzimuth) * r,
      Math.sin(elevAngle) * 42,
      Math.sin(lighting.sunAzimuth) * r - 10
    );
  }

  public updateCameraFollow(playerWorldX: number, dt: number): void {
    const followX = playerWorldX * 0.88;
    const desiredPosX = followX + this.cameraOffset.x;
    const desiredLookX = followX;

    const alpha = 1 - Math.exp(-6.5 * dt);
    const mobile = this.isMobileViewport();
    const cameraXOffset = mobile ? 9.0 : this.cameraOffset.x;
    const cameraY = mobile ? 17.5 : this.cameraOffset.y;
    const cameraZ = mobile ? 15.5 : this.cameraOffset.z;
    const mobileDesiredPosX = followX + cameraXOffset;
    this.camera.position.x = THREE.MathUtils.lerp(
      this.camera.position.x,
      mobile ? mobileDesiredPosX : desiredPosX,
      alpha
    );
    this.camera.position.y = cameraY;
    this.camera.position.z = cameraZ;

    if (this.shakeIntensity > 0.005) {
      this.camera.position.x += (Math.random() - 0.5) * this.shakeIntensity;
      this.camera.position.y += (Math.random() - 0.5) * this.shakeIntensity * 0.6;
      this.shakeIntensity *= Math.exp(-8 * dt);
    } else {
      this.shakeIntensity = 0;
    }

    this.currentLookTarget.x = THREE.MathUtils.lerp(
      this.currentLookTarget.x,
      desiredLookX,
      alpha
    );
    this.currentLookTarget.y = this.lookAheadOffset.y;
    this.currentLookTarget.z = this.lookAheadOffset.z;
    this.camera.lookAt(this.currentLookTarget);
  }

  public projectToScreen(
    worldPos: THREE.Vector3,
    out: { x: number; y: number; visible: boolean }
  ): void {
    const projected = worldPos.clone().project(this.camera);
    const visible =
      projected.z >= -1 &&
      projected.z <= 1 &&
      projected.x >= -1.15 &&
      projected.x <= 1.15 &&
      projected.y >= -1.15 &&
      projected.y <= 1.15;

    out.x = (projected.x * 0.5 + 0.5) * window.innerWidth;
    out.y = (-projected.y * 0.5 + 0.5) * window.innerHeight;
    out.visible = visible;
  }

  public render(): void {
    this.composer.render();
  }

  public dispose(): void {
    window.removeEventListener('resize', this.handleResize);
    this.pixelPass.dispose();
    this.outputPass.dispose();
    this.composer.dispose();
    this.renderer.dispose();
  }
}
