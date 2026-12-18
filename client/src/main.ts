import './style.css';
import * as THREE from 'three';
import { VEHICLE_MANIFEST } from './assets/manifest';
import { LofiAudioPlayer } from './audio/LofiAudio';
import { SceneEngine } from './engine/SceneEngine';
import { ChatBubbleOverlay } from './entities/ChatBubbleManager';
import { PlayerCar } from './entities/PlayerCar';
import { RemoteCarManager } from './entities/RemoteCarManager';
import { type DirectoryPlayer, NetworkClient } from './network/NetworkClient';
import { HudController } from './ui/HudController';
import { HighwayWorld } from './world/HighwayWorld';
import { WeatherAndLightingSystem } from './world/WeatherAndLighting';
import {
  computeBlendedAtmosphere,
  getRoadStyleAtKm,
  setWorldSeed,
} from './world/biomes';

const STORAGE_NAME_KEY = 'lofi_highway_name';
const STORAGE_VEHICLE_KEY = 'lofi_highway_vehicle';

function getSavedDriverName(): string | null {
  const saved = localStorage.getItem(STORAGE_NAME_KEY);
  if (saved && saved.trim()) return saved.trim().slice(0, 18);
  return null;
}

function makeSuggestedName(): string {
  const rand = Math.floor(100 + Math.random() * 900);
  return `Cruiser-${rand}`;
}

function getInitialVehicleId(): string {
  const saved = localStorage.getItem(STORAGE_VEHICLE_KEY);
  if (saved && VEHICLE_MANIFEST.some((v) => v.id === saved)) {
    return saved;
  }
  return 'sedan';
}

function bootstrap(): void {
  const canvasRoot = document.getElementById('canvas-root')!;
  const bubbleLayer = document.getElementById('bubble-layer')!;

  const engine = new SceneEngine(canvasRoot);
  const world = new HighwayWorld();
  engine.scene.add(world.group);

  const weatherSys = new WeatherAndLightingSystem();
  engine.scene.add(weatherSys.group);

  const savedName = getSavedDriverName();
  const suggestedName = makeSuggestedName();
  let driverName = savedName ?? suggestedName;
  const initialVehicle = getInitialVehicleId();

  const playerCar = new PlayerCar(initialVehicle);
  engine.scene.add(playerCar.group);

  const remoteCars = new RemoteCarManager();
  engine.scene.add(remoteCars.group);

  const bubbles = new ChatBubbleOverlay(bubbleLayer);

  const audio = new LofiAudioPlayer(() => {
    hud.syncAudioUi();
  });

  let onlineCount = 1;
  let nearbyCount = 0;
  let isOnline = false;
  let latestDirectory: DirectoryPlayer[] = [];

  function warpToKm(targetKm: number, label?: string): void {
    playerCar.km = targetKm;
    world.update(playerCar.km);
    engine.triggerShake(0.3);
    hud.appendChatMessage(
      null,
      label
        ? `Warped to ${label} (${playerCar.km.toFixed(2)} km).`
        : `Warped to ${playerCar.km.toFixed(2)} km.`
    );
    network.sendUpdate({
      km: playerCar.km,
      lane: playerCar.lane,
      speedKmh: playerCar.speedKmh,
      vehicleId: playerCar.vehicleId,
      name: driverName,
    });
  }

  const network = new NetworkClient(
    {
      onStatusChange: (connected) => {
        isOnline = connected;
        if (!connected) {
          remoteCars.clear();
          latestDirectory = [];
          onlineCount = 1;
          nearbyCount = 0;
          hud.setDirectory([]);
          hud.appendChatMessage(
            null,
            'Offline solo mode — reconnecting to DRIVE server...'
          );
        } else {
          hud.appendChatMessage(
            null,
            'Connected to DRIVE! Global chat & teleport are online.'
          );
        }
        hud.setNetworkStatus(connected, onlineCount, nearbyCount);
      },
      onWelcome: (welcomePlayer, worldSeed) => {
        network.playerId = welcomePlayer.id;
        hud.setSelfId(welcomePlayer.id);
        setWorldSeed(worldSeed);
        world.forceRebuild();
        world.update(playerCar.km);
        hud.setNetworkStatus(true, onlineCount, nearbyCount);
      },
      onWorldState: (online, nearbyPlayers, directory, leaderboard) => {
        onlineCount = online;
        nearbyCount = nearbyPlayers.length;
        latestDirectory = directory;
        remoteCars.syncFromServer(nearbyPlayers);
        hud.setDirectory(directory);
        hud.setLeaderboard(leaderboard);
        hud.setNetworkStatus(true, onlineCount, nearbyCount);
      },
      onChat: (msg) => {
        const isNearby = Math.abs(msg.km - playerCar.km) <= 0.8;
        const badge =
          msg.scope === 'nearby'
            ? '[NEAR]'
            : `[${msg.km.toFixed(1)}km]`;
        hud.appendChatMessage(msg.senderName, msg.text, badge);

        if (msg.senderId === network.playerId || isNearby) {
          bubbles.showBubble(msg.senderId, msg.senderName, msg.text, 5000);
        }
      },
    },
    () => ({
      name: driverName,
      km: playerCar.km,
      lane: playerCar.lane,
      speedKmh: playerCar.speedKmh,
      vehicleId: playerCar.vehicleId,
    })
  );

  const hud = new HudController(audio, driverName, initialVehicle, {
    onSelectVehicle: (vehicleId) => {
      localStorage.setItem(STORAGE_VEHICLE_KEY, vehicleId);
      playerCar.setVehicle(vehicleId);
      network.sendUpdate({
        km: playerCar.km,
        lane: playerCar.lane,
        speedKmh: playerCar.speedKmh,
        vehicleId,
        name: driverName,
      });
    },
    onChangeName: (nextName) => {
      driverName = nextName;
      localStorage.setItem(STORAGE_NAME_KEY, nextName);
      network.sendUpdate({
        km: playerCar.km,
        lane: playerCar.lane,
        speedKmh: playerCar.speedKmh,
        vehicleId: playerCar.vehicleId,
        name: driverName,
      });
    },
    onSendChat: (text, scope) => {
      // Support /tp <km> or /tp <driverName> directly from chat
      if (text.toLowerCase().startsWith('/tp ')) {
        const arg = text.slice(4).trim();
        const kmNum = Number(arg);
        if (arg !== '' && Number.isFinite(kmNum)) {
          warpToKm(kmNum);
          return;
        }
        const match = latestDirectory.find((p) =>
          p.name.toLowerCase().includes(arg.toLowerCase())
        );
        if (match && match.id !== network.playerId) {
          warpToKm(Math.max(0, match.km - 0.015), match.name);
        } else {
          hud.appendChatMessage(null, `Driver '${arg}' not found.`);
        }
        return;
      }

      const sentOnline = network.sendChat(text, scope);
      if (!sentOnline) {
        hud.appendChatMessage(
          driverName,
          text,
          `[${playerCar.km.toFixed(1)}km]`
        );
        bubbles.showBubble(network.playerId, driverName, text, 5000);
      }
    },
    onToggleLights: () => {
      const on = playerCar.toggleHeadlights();
      hud.setLightsState(on);
    },
    onCycleTimeOfDay: () => {
      weatherSys.cycleTimeOfDay();
    },
    onCycleWeather: () => {
      weatherSys.cycleWeather();
    },
    onTeleportKm: (km) => {
      warpToKm(km);
    },
    onTeleportPlayer: (target) => {
      warpToKm(target.km - 0.012, target.name);
      remoteCars.update(0.016, playerCar.km);
    },
  });

  network.connect();

  if (!savedName) {
    hud.showNamePrompt(suggestedName, (chosenName) => {
      driverName = chosenName;
      localStorage.setItem(STORAGE_NAME_KEY, chosenName);
      network.sendUpdate({
        km: playerCar.km,
        lane: playerCar.lane,
        speedKmh: playerCar.speedKmh,
        vehicleId: playerCar.vehicleId,
        name: driverName,
      });
      if (!audio.isPlaying() && !audio.isMuted()) {
        audio.play();
      }
    });
  }

  const keys = new Set<string>();
  let audioAutoStarted = false;

  // Touch buttons share the exact same input state as keyboard controls.
  document.querySelectorAll<HTMLElement>('[data-control]').forEach((button) => {
    const control = button.dataset.control!;
    const press = (event: Event) => {
      event.preventDefault();
      keys.add(control);
      button.classList.add('pressed');
      if (!audioAutoStarted && !audio.isPlaying() && !audio.isMuted()) {
        audioAutoStarted = true;
        void audio.play();
      }
    };
    const release = (event: Event) => {
      event.preventDefault();
      keys.delete(control);
      button.classList.remove('pressed');
    };
    button.addEventListener('pointerdown', press, { passive: false });
    button.addEventListener('pointerup', release, { passive: false });
    button.addEventListener('pointercancel', release, { passive: false });
    button.addEventListener('pointerleave', release, { passive: false });
  });
  document.getElementById('touch-garage')?.addEventListener('click', () => hud.toggleGarage());
  document.getElementById('touch-zen')?.addEventListener('click', () => hud.toggleZenMode());
  document.getElementById('touch-zen-exit')?.addEventListener('click', () => hud.setZenMode(false));
  document.getElementById('touch-weather')?.addEventListener('click', () => weatherSys.cycleWeather());
  document.getElementById('touch-time')?.addEventListener('click', () => weatherSys.cycleTimeOfDay());
  document.getElementById('touch-lights')?.addEventListener('click', () => {
    const on = playerCar.toggleHeadlights();
    hud.setLightsState(on);
  });
  document.getElementById('touch-radio-play')?.addEventListener('click', () => audio.togglePlay());
  document.getElementById('touch-radio-next')?.addEventListener('click', () => audio.nextTrack());
  document.getElementById('touch-radio-mute')?.addEventListener('click', () => audio.toggleMute());
  document.getElementById('touch-chat')?.addEventListener('click', () => hud.toggleMobileChat());

  window.addEventListener('keydown', (e) => {
    if (hud.isTypingInInput() || hud.isNameModalOpen()) return;

    if (e.key === 'f' || e.key === 'F') {
      e.preventDefault();
      hud.toggleZenMode();
      return;
    }

    if (e.key === 'Enter') {
      e.preventDefault();
      hud.focusChat();
      return;
    }

    if (e.key === 'v' || e.key === 'V') {
      e.preventDefault();
      hud.toggleGarage();
      return;
    }

    if (e.key === 'g' || e.key === 'G') {
      e.preventDefault();
      hud.toggleTeleport();
      return;
    }

    if (e.key === 'b' || e.key === 'B') {
      e.preventDefault();
      hud.toggleLeaderboard();
      return;
    }

    if (e.key === 'l' || e.key === 'L') {
      e.preventDefault();
      const on = playerCar.toggleHeadlights();
      hud.setLightsState(on);
      return;
    }

    if (e.key === 't' || e.key === 'T') {
      e.preventDefault();
      weatherSys.cycleTimeOfDay();
      return;
    }

    if (e.key === 'y' || e.key === 'Y') {
      e.preventDefault();
      weatherSys.cycleWeather();
      return;
    }

    if (e.key === 'Escape') {
      if (hud.isGarageOpen()) hud.setGarageOpen(false);
      if (hud.isTeleportOpen()) hud.setTeleportOpen(false);
      if (hud.isLeaderboardOpen()) hud.setLeaderboardOpen(false);
      return;
    }

    if (e.key === 'm' || e.key === 'M') {
      e.preventDefault();
      audio.toggleMute();
      return;
    }

    if (
      !audioAutoStarted &&
      ['w', 'a', 's', 'd', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(
        e.key
      )
    ) {
      audioAutoStarted = true;
      if (!audio.isPlaying() && !audio.isMuted()) {
        audio.play();
      }
    }

    keys.add(e.key.toLowerCase());
  });

  window.addEventListener('keyup', (e) => {
    keys.delete(e.key.toLowerCase());
  });

  window.addEventListener('blur', () => {
    keys.clear();
  });

  const blendedAtmo = computeBlendedAtmosphere(0);
  const playerBubbleWorldPos = new THREE.Vector3();

  let lastTime = performance.now();
  let lastNetSend = 0;
  let lastHudSync = 0;

  function triggerImpact(pushDir: number, severity: number): void {
    playerCar.triggerCrash(pushDir, severity);
    engine.triggerShake(0.65 * severity);
    audio.playCrashSound();
    hud.triggerCrashFlash();
  }

  function frame(now: number): void {
    requestAnimationFrame(frame);

    const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
    lastTime = now;

    const typing = hud.isTypingInInput() || hud.isNameModalOpen();
    const throttle =
      !typing && (keys.has('w') || keys.has('arrowup')) ? 1 : 0;
    const brake =
      !typing && (keys.has('s') || keys.has('arrowdown')) ? 1 : 0;
    const steerLeft =
      !typing && (keys.has('a') || keys.has('arrowleft')) ? -1 : 0;
    const steerRight =
      !typing && (keys.has('d') || keys.has('arrowright')) ? 1 : 0;

    const currentRoad = getRoadStyleAtKm(playerCar.km);
    const trailSurface: 'smoke' | 'dust' | 'spray' =
      weatherSys.getActiveWeather() === 'rain' || currentRoad === 'causeway'
        ? 'spray'
        : currentRoad === 'offroad' ||
            currentRoad === 'beach_road' ||
            currentRoad === 'desert_canyon'
          ? 'dust'
          : 'smoke';

    const { hitWall } = playerCar.update(
      dt,
      {
        throttle,
        brake,
        steer: steerLeft + steerRight,
      },
      trailSurface
    );

    if (hitWall) {
      engine.triggerShake(0.45);
      audio.playCrashSound();
      hud.triggerCrashFlash();
    }

    world.update(playerCar.km, now / 1000);
    computeBlendedAtmosphere(playerCar.km, blendedAtmo);

    // Update Time-of-Day lighting & Weather
    const lighting = weatherSys.computeLighting(dt);
    weatherSys.updateWeather(
      dt,
      blendedAtmo.primary.id,
      playerCar.km,
      playerCar.speedKmh
    );
    world.setWetRoad(weatherSys.getWetRoadFactor());

    engine.applyAtmosphere(blendedAtmo, lighting, weatherSys.getFogScale());
    const nightHeadlightBoost = 1 + lighting.nightFactor * 2.1;
    playerCar.setHeadlightIntensity(
      blendedAtmo.headlightIntensity * nightHeadlightBoost
    );

    // Update remote players
    remoteCars.update(dt, playerCar.km);

    // Collision detection against nearby online players
    if (playerCar.canCrash()) {
      const px = playerCar.group.position.x;
      for (const other of remoteCars.getColliders()) {
        if (Math.abs(other.worldZ) < 3.6 && Math.abs(other.worldX - px) < 1.85) {
          const pushDir = px >= other.worldX ? 1 : -1;
          triggerImpact(pushDir, 1.0);
          remoteCars.bumpCar(other.id, -pushDir);
          break;
        }
      }
    }

    engine.updateCameraFollow(playerCar.group.position.x, dt);
    audio.updateSpeedAndWeather(
      Math.abs(playerCar.speedKmh),
      weatherSys.getActiveWeather() === 'rain'
    );

    engine.render();

    playerBubbleWorldPos.set(playerCar.group.position.x, 2.35, 0);
    bubbles.update(
      engine,
      { id: network.playerId, worldPos: playerBubbleWorldPos },
      remoteCars.getVisibleAnchors()
    );

    if (isOnline && now - lastNetSend >= 66) {
      lastNetSend = now;
      network.sendUpdate({
        km: playerCar.km,
        lane: playerCar.lane,
        speedKmh: playerCar.speedKmh,
        vehicleId: playerCar.vehicleId,
        name: driverName,
      });
    }

    if (now - lastHudSync >= 100) {
      lastHudSync = now;
      hud.updateTelemetry(
        playerCar.km,
        playerCar.speedKmh,
        playerCar.targetSpeedKmh,
        playerCar.maxSpeedKmh
      );
      const wMode = weatherSys.getWeatherMode();
      const wActive = weatherSys.getActiveWeather();
      hud.setAtmosphereLabels(
        lighting.label,
        wMode === 'auto' ? `Auto (${wActive})` : wActive
      );

      if (!isOnline) {
        hud.setNetworkStatus(false, 1, 0);
        hud.setDirectory([]);
      }
    }
  }

  requestAnimationFrame(frame);
}

bootstrap();
