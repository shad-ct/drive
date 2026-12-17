import { VEHICLE_MANIFEST } from '../assets/manifest';
import type { LofiAudioPlayer } from '../audio/LofiAudio';
import type { DirectoryPlayer, LeaderboardEntry } from '../network/NetworkClient';
import {
  BIOME_SPAN_KM,
  type RoadStyle,
  findFirstKmForBiome,
  getBiomeSampleAtKm,
  getRoadStyleAtKm,
} from '../world/biomes';
import { getHighwayPoint, getSplitState } from '../world/RoadCurve';

const ROAD_STYLE_LABELS: Record<RoadStyle, string> = {
  highway: 'Express Highway',
  scenic_two_lane: 'Scenic 2-Lane',
  snowy_pass: 'Snowy Alpine Pass',
  coastal_boardwalk: 'Coastal Boardwalk',
  cobblestone: 'Stone Cobblestone',
  synth_neon: 'Neon Synthway',
  desert_canyon: 'Canyon Highway',
  race_circuit: 'Speedway Circuit',
  flyover: 'Sky Flyover Viaduct',
  hill_crest: 'Hill Crest Route',
  offroad: 'Dirt Offroad Trail',
  beach_road: 'Beach Sand Road',
  ring_road: 'Urban Ring Road',
  subway: 'Subway Metro Trench',
  underbridge: 'Underbridge Pass',
  tunnel: 'Mountain Tunnel',
  causeway: 'Ocean Causeway',
  hairpin: 'Forest Hairpin Bend',
};

export interface HudCallbacks {
  onSelectVehicle: (vehicleId: string) => void;
  onChangeName: (name: string) => void;
  onSendChat: (text: string, scope: 'global' | 'nearby') => void;
  onToggleLights: () => void;
  onCycleTimeOfDay: () => void;
  onCycleWeather: () => void;
  onTeleportKm: (km: number) => void;
  onTeleportPlayer: (target: DirectoryPlayer) => void;
}

export class HudController {
  private readonly hudRootEl = document.getElementById('hud')!;
  private readonly bubbleLayerEl = document.getElementById('bubble-layer')!;
  private readonly zenToastEl = document.getElementById('zen-toast')!;
  private readonly btnZen = document.getElementById('btn-zen')!;

  private readonly nameModalEl = document.getElementById('name-modal')!;
  private readonly nameModalInput = document.getElementById('name-modal-input') as HTMLInputElement;
  private readonly btnNameStart = document.getElementById('btn-name-start')!;

  private readonly biomeNameEl = document.getElementById('biome-name')!;
  private readonly biomeSubEl = document.getElementById('biome-sub')!;
  private readonly biomeDotEl = document.getElementById('biome-dot')!;
  private readonly biomeProgressEl = document.getElementById('biome-progress')!;
  private readonly roadStyleLabelEl = document.getElementById('road-style-label')!;
  private readonly todLabelEl = document.getElementById('tod-label')!;
  private readonly weatherLabelEl = document.getElementById('weather-label')!;
  private readonly btnTod = document.getElementById('btn-tod')!;
  private readonly btnWeather = document.getElementById('btn-weather')!;

  private readonly musicTrackEl = document.getElementById('music-track')!;
  private readonly btnPlay = document.getElementById('btn-play')!;
  private readonly btnNext = document.getElementById('btn-next')!;
  private readonly btnMute = document.getElementById('btn-mute')!;

  private readonly netDotEl = document.getElementById('net-dot')!;
  private readonly netLabelEl = document.getElementById('net-label')!;
  private readonly onlineCountEl = document.getElementById('online-count')!;
  private readonly nearbyCountEl = document.getElementById('nearby-count')!;
  private readonly btnName = document.getElementById('btn-name')!;
  private readonly driverNameLabel = document.getElementById('driver-name-label')!;
  private readonly btnLights = document.getElementById('btn-lights')!;

  private readonly speedValueEl = document.getElementById('speed-value')!;
  private readonly speedBarEl = document.getElementById('speed-bar')!;
  private readonly cruiseMarkerEl = document.getElementById('cruise-marker')!;
  private readonly cruiseValueEl = document.getElementById('cruise-value')!;
  private readonly odometerEl = document.getElementById('km-odometer')!;

  private readonly chatFeedEl = document.getElementById('chat-feed')!;
  private readonly chatInputWrap = document.getElementById('chat-input-wrap')!;
  public readonly chatInput = document.getElementById('chat-input') as HTMLInputElement;
  private readonly btnChatScope = document.getElementById('btn-chat-scope')!;
  private readonly btnChatSend = document.getElementById('btn-chat-send')!;

  private readonly garageDrawer = document.getElementById('garage-drawer')!;
  private readonly garageGrid = document.getElementById('garage-grid')!;
  private readonly btnGarage = document.getElementById('btn-garage')!;
  private readonly btnGarageClose = document.getElementById('btn-garage-close')!;

  private readonly teleportDrawer = document.getElementById('teleport-drawer')!;
  private readonly btnTeleport = document.getElementById('btn-teleport')!;
  private readonly btnTeleportClose = document.getElementById('btn-teleport-close')!;
  private readonly tpKmInput = document.getElementById('tp-km-input') as HTMLInputElement;
  private readonly btnTpKm = document.getElementById('btn-tp-km')!;
  private readonly btnTpBeach = document.getElementById('btn-tp-beach')!;
  private readonly tpBiomeGrid = document.getElementById('tp-biome-grid')!;
  private readonly tpDriversList = document.getElementById('tp-drivers-list')!;

  private readonly leaderboardDrawer = document.getElementById('leaderboard-drawer')!;
  private readonly btnLeaderboard = document.getElementById('btn-leaderboard')!;
  private readonly btnLeaderboardClose = document.getElementById('btn-leaderboard-close')!;
  private readonly leaderboardList = document.getElementById('leaderboard-list')!;

  private readonly crashFlashEl = document.getElementById('crash-flash')!;
  private crashFlashTimer: number | null = null;

  private readonly audio: LofiAudioPlayer;
  private readonly callbacks: HudCallbacks;
  private currentVehicleId = 'sedan';
  private garageOpen = false;
  private teleportOpen = false;
  private leaderboardOpen = false;
  private zenMode = false;
  private zenToastTimer: number | null = null;
  private chatScope: 'global' | 'nearby' = 'global';
  private directory: DirectoryPlayer[] = [];
  private leaderboard: LeaderboardEntry[] = [];
  private selfId = 'local-player';
  private lastDirectoryRender = 0;
  private lastLeaderboardRender = 0;

  constructor(
    audio: LofiAudioPlayer,
    initialName: string,
    initialVehicleId: string,
    callbacks: HudCallbacks
  ) {
    this.audio = audio;
    this.callbacks = callbacks;
    this.currentVehicleId = initialVehicleId;
    this.driverNameLabel.textContent = initialName;

    this.btnPlay.addEventListener('click', () => this.audio.togglePlay());
    this.btnNext.addEventListener('click', () => this.audio.nextTrack());
    this.btnMute.addEventListener('click', () => this.audio.toggleMute());

    this.btnLights.addEventListener('click', () => this.callbacks.onToggleLights());
    this.btnTod.addEventListener('click', () => this.callbacks.onCycleTimeOfDay());
    this.btnWeather.addEventListener('click', () => this.callbacks.onCycleWeather());
    this.btnZen.addEventListener('click', () => this.toggleZenMode());

    document.addEventListener('fullscreenchange', () => {
      if (!document.fullscreenElement && this.zenMode) {
        this.setZenMode(false, false);
      }
    });

    this.btnGarage.addEventListener('click', () => this.toggleGarage());
    this.btnGarageClose.addEventListener('click', () => this.setGarageOpen(false));

    this.btnTeleport.addEventListener('click', () => this.toggleTeleport());
    this.btnTeleportClose.addEventListener('click', () => this.setTeleportOpen(false));

    this.btnLeaderboard.addEventListener('click', () => this.toggleLeaderboard());
    this.btnLeaderboardClose.addEventListener('click', () =>
      this.setLeaderboardOpen(false)
    );

    this.btnTpBeach.addEventListener('click', () => {
      const beachKm = findFirstKmForBiome('beach');
      this.callbacks.onTeleportKm(beachKm);
      this.setTeleportOpen(false);
    });

    this.btnTpKm.addEventListener('click', () => {
      const val = Number(this.tpKmInput.value);
      if (Number.isFinite(val) && val >= 0) {
        this.callbacks.onTeleportKm(val);
        this.setTeleportOpen(false);
      }
    });

    this.tpKmInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        const val = Number(this.tpKmInput.value);
        if (Number.isFinite(val) && val >= 0) {
          this.callbacks.onTeleportKm(val);
          this.setTeleportOpen(false);
        }
      }
    });

    this.btnName.addEventListener('click', () => {
      const next = window.prompt(
        'Driver callsign:',
        this.driverNameLabel.textContent ?? ''
      );
      if (next && next.trim()) {
        const cleaned = next.trim().slice(0, 18);
        this.driverNameLabel.textContent = cleaned;
        this.callbacks.onChangeName(cleaned);
      }
    });

    this.btnChatScope.addEventListener('click', () => {
      this.chatScope = this.chatScope === 'global' ? 'nearby' : 'global';
      this.btnChatScope.textContent = this.chatScope.toUpperCase();
      this.btnChatScope.classList.toggle('active', this.chatScope === 'global');
    });

    this.btnChatSend.addEventListener('click', () => this.submitChat());

    this.chatInput.addEventListener('focus', () => {
      this.chatInputWrap.classList.add('focused');
    });
    this.chatInput.addEventListener('blur', () => {
      this.chatInputWrap.classList.remove('focused');
    });
    this.chatInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        e.stopPropagation();
        this.submitChat();
        this.chatInput.blur();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        this.chatInput.blur();
      }
    });

    this.renderGarage();
    this.renderBiomeTeleportButtons();
    this.syncAudioUi();
  }

  private submitChat(): void {
    const text = this.chatInput.value.trim();
    if (text) {
      this.callbacks.onSendChat(text, this.chatScope);
    }
    this.chatInput.value = '';
  }

  public isTypingInInput(): boolean {
    return (
      document.activeElement === this.chatInput ||
      document.activeElement === this.tpKmInput ||
      document.activeElement === this.nameModalInput
    );
  }

  public isNameModalOpen(): boolean {
    return !this.nameModalEl.classList.contains('hidden');
  }

  public showNamePrompt(suggestedName: string, onSubmit: (name: string) => void): void {
    this.nameModalEl.classList.remove('hidden');
    this.nameModalInput.value = '';
    this.nameModalInput.placeholder = suggestedName;
    window.setTimeout(() => this.nameModalInput.focus(), 40);

    let submitted = false;
    const finish = () => {
      if (submitted) return;
      submitted = true;
      const val = (this.nameModalInput.value || suggestedName).trim().slice(0, 18);
      const finalName = val || suggestedName;
      this.driverNameLabel.textContent = finalName;
      this.nameModalEl.classList.add('hidden');
      onSubmit(finalName);
    };

    this.btnNameStart.addEventListener('click', finish, { once: true });
    this.nameModalInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        e.stopPropagation();
        finish();
      }
    });
  }

  public toggleZenMode(): void {
    this.setZenMode(!this.zenMode, true);
  }

  public setZenMode(enabled: boolean, manageFullscreen = true): void {
    this.zenMode = enabled;
    if (enabled) {
      this.setGarageOpen(false);
      this.setTeleportOpen(false);
      this.setLeaderboardOpen(false);
      if (document.activeElement instanceof HTMLElement) {
        document.activeElement.blur();
      }
    }
    this.hudRootEl.classList.toggle('zen-hidden', enabled);
    this.bubbleLayerEl.classList.toggle('zen-hidden', enabled);

    if (manageFullscreen) {
      if (enabled && !document.fullscreenElement) {
        void document.documentElement.requestFullscreen?.().catch(() => {});
      } else if (!enabled && document.fullscreenElement) {
        void document.exitFullscreen?.().catch(() => {});
      }
    }

    if (this.zenToastTimer !== null) {
      clearTimeout(this.zenToastTimer);
      this.zenToastTimer = null;
    }
    if (enabled) {
      this.zenToastEl.classList.add('visible');
      this.zenToastTimer = window.setTimeout(() => {
        this.zenToastEl.classList.remove('visible');
      }, 2000);
    } else {
      this.zenToastEl.classList.remove('visible');
    }
  }

  public focusChat(): void {
    this.chatInput.focus();
  }

  public toggleGarage(): void {
    this.setGarageOpen(!this.garageOpen);
  }

  public setGarageOpen(open: boolean): void {
    this.garageOpen = open;
    if (open) {
      this.setTeleportOpen(false);
      this.setLeaderboardOpen(false);
    }
    this.garageDrawer.classList.toggle('hidden', !open);
  }

  public isGarageOpen(): boolean {
    return this.garageOpen;
  }

  public toggleTeleport(): void {
    this.setTeleportOpen(!this.teleportOpen);
  }

  public setTeleportOpen(open: boolean): void {
    this.teleportOpen = open;
    if (open) {
      this.setGarageOpen(false);
      this.setLeaderboardOpen(false);
      this.renderTeleportDrivers();
    }
    this.teleportDrawer.classList.toggle('hidden', !open);
  }

  public isTeleportOpen(): boolean {
    return this.teleportOpen;
  }

  public toggleLeaderboard(): void {
    this.setLeaderboardOpen(!this.leaderboardOpen);
  }

  public setLeaderboardOpen(open: boolean): void {
    this.leaderboardOpen = open;
    if (open) {
      this.setGarageOpen(false);
      this.setTeleportOpen(false);
      this.renderLeaderboard();
    }
    this.leaderboardDrawer.classList.toggle('hidden', !open);
  }

  public isLeaderboardOpen(): boolean {
    return this.leaderboardOpen;
  }

  public setSelfId(id: string): void {
    this.selfId = id;
  }

  public setDirectory(directory: DirectoryPlayer[]): void {
    this.directory = directory;
    if (this.teleportOpen) {
      const now = performance.now();
      if (now - this.lastDirectoryRender > 750) {
        this.lastDirectoryRender = now;
        this.renderTeleportDrivers();
      }
    }
  }

  public setLeaderboard(entries: LeaderboardEntry[]): void {
    this.leaderboard = entries;
    if (this.leaderboardOpen) {
      const now = performance.now();
      if (now - this.lastLeaderboardRender > 750) {
        this.lastLeaderboardRender = now;
        this.renderLeaderboard();
      }
    }
  }

  public refreshTeleportBiomes(): void {
    this.renderBiomeTeleportButtons();
  }

  private renderBiomeTeleportButtons(): void {
    this.tpBiomeGrid.innerHTML = '';
    for (let idx = 0; idx < 11; idx++) {
      const km = idx * BIOME_SPAN_KM + 0.15;
      const sample = getBiomeSampleAtKm(km);
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn-chip';
      btn.textContent = `${idx * BIOME_SPAN_KM}km • ${sample.primary.id}`;
      if (sample.primary.id === 'beach') {
        btn.classList.add('active');
      }
      btn.addEventListener('click', () => {
        this.callbacks.onTeleportKm(km);
        this.setTeleportOpen(false);
      });
      this.tpBiomeGrid.appendChild(btn);
    }
  }

  private renderLeaderboard(): void {
    this.leaderboardList.innerHTML = '';
    if (this.leaderboard.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'tp-driver-row';
      empty.textContent = 'Connect online to record and view top drivers.';
      this.leaderboardList.appendChild(empty);
      return;
    }

    this.leaderboard.forEach((entry, idx) => {
      const row = document.createElement('div');
      row.className = 'tp-driver-row';

      const left = document.createElement('div');
      left.style.display = 'flex';
      left.style.alignItems = 'center';
      left.style.gap = '6px';

      const rank = document.createElement('span');
      rank.className = 'lb-rank';
      rank.textContent = idx === 0 ? '#1' : `#${idx + 1}`;

      const info = document.createElement('div');
      info.className = 'tp-driver-info';

      const nameRow = document.createElement('span');
      const dot = document.createElement('span');
      dot.className = `lb-online-dot ${entry.online ? 'live' : ''}`;
      nameRow.appendChild(dot);
      nameRow.appendChild(document.createTextNode(entry.name));

      const kmRow = document.createElement('span');
      kmRow.className = 'tp-driver-km';
      kmRow.textContent = `${entry.km.toFixed(2)} km • ${entry.vehicleId}`;

      info.append(nameRow, kmRow);
      left.append(rank, info);
      row.appendChild(left);

      const onlineTarget = this.directory.find(
        (d) =>
          d.name.toLowerCase() === entry.name.toLowerCase() &&
          d.id !== this.selfId
      );
      if (onlineTarget) {
        const warpBtn = document.createElement('button');
        warpBtn.type = 'button';
        warpBtn.className = 'btn-chip accent';
        warpBtn.textContent = 'Warp';
        warpBtn.addEventListener('click', () => {
          this.callbacks.onTeleportPlayer(onlineTarget);
          this.setLeaderboardOpen(false);
        });
        row.appendChild(warpBtn);
      }

      this.leaderboardList.appendChild(row);
    });
  }

  private renderTeleportDrivers(): void {
    this.tpDriversList.innerHTML = '';
    const others = this.directory.filter((d) => d.id !== this.selfId);
    if (others.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'tp-driver-row';
      empty.textContent = 'No other drivers online right now.';
      this.tpDriversList.appendChild(empty);
      return;
    }
    for (const d of others) {
      const row = document.createElement('div');
      row.className = 'tp-driver-row';

      const info = document.createElement('div');
      info.className = 'tp-driver-info';
      const nameSpan = document.createElement('span');
      nameSpan.textContent = d.name;
      const kmSpan = document.createElement('span');
      kmSpan.className = 'tp-driver-km';
      kmSpan.textContent = `${d.km.toFixed(2)} km • ${d.vehicleId}`;
      info.append(nameSpan, kmSpan);

      const warpBtn = document.createElement('button');
      warpBtn.type = 'button';
      warpBtn.className = 'btn-chip accent';
      warpBtn.textContent = 'Warp';
      warpBtn.addEventListener('click', () => {
        const latest = this.directory.find((x) => x.id === d.id) ?? d;
        this.callbacks.onTeleportPlayer(latest);
        this.setTeleportOpen(false);
      });

      row.append(info, warpBtn);
      this.tpDriversList.appendChild(row);
    }
  }

  public setLightsState(on: boolean): void {
    this.btnLights.textContent = on ? 'Lights: ON [L]' : 'Lights: OFF [L]';
    this.btnLights.classList.toggle('active', on);
  }

  public setAtmosphereLabels(todLabel: string, weatherLabel: string): void {
    this.todLabelEl.textContent = todLabel;
    this.weatherLabelEl.textContent = weatherLabel;
  }

  public triggerCrashFlash(): void {
    this.crashFlashEl.classList.add('active');
    if (this.crashFlashTimer !== null) {
      clearTimeout(this.crashFlashTimer);
    }
    this.crashFlashTimer = window.setTimeout(() => {
      this.crashFlashEl.classList.remove('active');
    }, 450);
  }

  private renderGarage(): void {
    this.garageGrid.innerHTML = '';
    for (const v of VEHICLE_MANIFEST) {
      const card = document.createElement('button');
      card.type = 'button';
      card.className = `vehicle-card ${v.id === this.currentVehicleId ? 'selected' : ''}`;

      const swatch = document.createElement('span');
      swatch.className = 'vehicle-swatch';
      swatch.style.background = `#${v.accentColor.toString(16).padStart(6, '0')}`;

      const meta = document.createElement('div');
      meta.className = 'vehicle-meta';

      const title = document.createElement('span');
      title.className = 'vehicle-title';
      title.textContent = v.name;

      const kit = document.createElement('span');
      kit.className = 'vehicle-kit';
      kit.textContent = v.tierLabel;

      meta.append(title, kit);
      card.append(swatch, meta);

      card.addEventListener('click', () => {
        this.currentVehicleId = v.id;
        this.callbacks.onSelectVehicle(v.id);
        this.renderGarage();
        this.setGarageOpen(false);
      });

      this.garageGrid.appendChild(card);
    }
  }

  public syncAudioUi(): void {
    const track = this.audio.getCurrentTrack();
    this.musicTrackEl.textContent = track.title;
    this.btnPlay.textContent = this.audio.isPlaying() ? 'Pause' : 'Play';
    this.btnPlay.classList.toggle('active', this.audio.isPlaying());
    this.btnMute.textContent = this.audio.isMuted() ? 'Unmute [M]' : 'Mute [M]';
    this.btnMute.classList.toggle('active', this.audio.isMuted());
  }

  public setNetworkStatus(
    connected: boolean,
    onlineCount: number,
    nearbyCount: number
  ): void {
    this.netDotEl.classList.toggle('online', connected);
    this.netLabelEl.textContent = connected ? 'ONLINE • GLOBAL' : 'SOLO FALLBACK';
    this.onlineCountEl.textContent = String(connected ? onlineCount : 1);
    this.nearbyCountEl.textContent = String(nearbyCount);
  }

  public updateTelemetry(
    km: number,
    speedKmh: number,
    targetSpeedKmh: number,
    maxSpeedKmh = 160
  ): void {
    this.speedValueEl.textContent = String(Math.round(speedKmh));
    this.cruiseValueEl.textContent = String(Math.round(targetSpeedKmh));
    const speedPct = Math.min(100, Math.max(0, (speedKmh / maxSpeedKmh) * 100));
    const cruisePct = Math.min(100, Math.max(0, (targetSpeedKmh / maxSpeedKmh) * 100));
    this.speedBarEl.style.width = `${speedPct.toFixed(1)}%`;
    this.cruiseMarkerEl.style.left = `${cruisePct.toFixed(1)}%`;

    this.odometerEl.textContent = `${km.toFixed(2).padStart(7, '0')} km`;

    const { primary, localKm } = getBiomeSampleAtKm(km);
    const progressPct = (localKm / BIOME_SPAN_KM) * 100;

    this.biomeNameEl.textContent = primary.name;
    this.biomeSubEl.textContent = primary.subtitle;
    this.biomeDotEl.style.background = primary.accentHex;
    this.biomeDotEl.style.color = primary.accentHex;
    this.biomeProgressEl.style.width = `${progressPct.toFixed(1)}%`;
    this.biomeProgressEl.style.background = primary.accentHex;

    const pt = getHighwayPoint(km);
    const split = getSplitState(km);
    const styleKey: RoadStyle =
      pt.flyoverLift > 0.8
        ? 'flyover'
        : pt.subwayDip > 0.6
          ? 'subway'
          : pt.hairpinFactor > 0.35
            ? 'hairpin'
            : getRoadStyleAtKm(km);
    const splitTag = split.splitGap > 0.35 ? ' • 2-Way Split' : '';
    this.roadStyleLabelEl.textContent = `Road: ${ROAD_STYLE_LABELS[styleKey]}${splitTag}`;
  }

  public appendChatMessage(
    senderName: string | null,
    text: string,
    metaBadge?: string
  ): void {
    const line = document.createElement('div');
    line.className = senderName ? 'chat-line' : 'chat-line system';

    if (metaBadge) {
      const badge = document.createElement('span');
      badge.className = 'chat-scope';
      badge.textContent = metaBadge;
      line.appendChild(badge);
    }

    if (senderName) {
      const author = document.createElement('span');
      author.className = 'chat-author';
      author.textContent = `${senderName}:`;
      line.appendChild(author);
    }
    const body = document.createElement('span');
    body.textContent = text;
    line.appendChild(body);

    this.chatFeedEl.appendChild(line);
    while (this.chatFeedEl.children.length > 8) {
      this.chatFeedEl.removeChild(this.chatFeedEl.firstChild!);
    }
    this.chatFeedEl.scrollTop = this.chatFeedEl.scrollHeight;

    window.setTimeout(() => {
      line.style.opacity = '0.3';
    }, 14000);
    window.setTimeout(() => {
      line.remove();
    }, 24000);
  }
}
