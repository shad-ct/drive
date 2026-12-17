export interface PlayerState {
  id: string;
  name: string;
  km: number;
  lane: number;
  speedKmh: number;
  vehicleId: string;
  lastUpdated: number;
}

export interface DirectoryPlayer {
  id: string;
  name: string;
  km: number;
  vehicleId: string;
}

export interface LeaderboardEntry {
  name: string;
  km: number;
  vehicleId: string;
  online: boolean;
}

export interface ChatBroadcast {
  type: 'chat';
  id: string;
  senderId: string;
  senderName: string;
  text: string;
  km: number;
  scope: 'global' | 'nearby';
  timestamp: number;
}

type ServerMessage =
  | {
      type: 'welcome';
      player: PlayerState;
      proximityKm: number;
      tickHz: number;
      worldSeed: number;
    }
  | {
      type: 'world_state';
      serverTime: number;
      onlineCount: number;
      nearbyPlayers: PlayerState[];
      directory: DirectoryPlayer[];
      leaderboard?: LeaderboardEntry[];
    }
  | ChatBroadcast;

export interface NetworkCallbacks {
  onStatusChange: (connected: boolean) => void;
  onWelcome: (player: PlayerState, worldSeed: number) => void;
  onWorldState: (
    onlineCount: number,
    nearbyPlayers: PlayerState[],
    directory: DirectoryPlayer[],
    leaderboard: LeaderboardEntry[]
  ) => void;
  onChat: (msg: ChatBroadcast) => void;
}

export class NetworkClient {
  private ws: WebSocket | null = null;
  private reconnectTimer: number | null = null;
  private isDisposed = false;
  private connected = false;
  public playerId = 'local-player';

  private readonly callbacks: NetworkCallbacks;
  private readonly getLocalState: () => {
    name: string;
    km: number;
    lane: number;
    speedKmh: number;
    vehicleId: string;
  };

  constructor(
    callbacks: NetworkCallbacks,
    getLocalState: () => {
      name: string;
      km: number;
      lane: number;
      speedKmh: number;
      vehicleId: string;
    }
  ) {
    this.callbacks = callbacks;
    this.getLocalState = getLocalState;
  }

  private resolveWsUrl(): string {
    const envUrl = import.meta.env.VITE_WS_URL as string | undefined;
    if (envUrl && envUrl.trim().length > 0) {
      const trimmed = envUrl.trim();
      if (trimmed.startsWith('https://')) return `wss://${trimmed.slice(8)}`;
      if (trimmed.startsWith('http://')) return `ws://${trimmed.slice(7)}`;
      return trimmed;
    }
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${proto}//${window.location.host}/ws`;
  }

  public connect(): void {
    if (this.isDisposed) return;
    if (
      this.ws &&
      (this.ws.readyState === WebSocket.OPEN ||
        this.ws.readyState === WebSocket.CONNECTING)
    ) {
      return;
    }

    const url = this.resolveWsUrl();
    let socket: WebSocket;
    try {
      socket = new WebSocket(url);
    } catch {
      this.handleDisconnect();
      return;
    }

    this.ws = socket;

    socket.addEventListener('open', () => {
      this.connected = true;
      this.callbacks.onStatusChange(true);
      const st = this.getLocalState();
      this.sendRaw({
        type: 'join',
        name: st.name,
        vehicleId: st.vehicleId,
        km: st.km,
        lane: st.lane,
      });
    });

    socket.addEventListener('message', (event) => {
      let msg: ServerMessage;
      try {
        msg = JSON.parse(String(event.data)) as ServerMessage;
      } catch {
        return;
      }
      if (!msg || typeof msg !== 'object') return;

      switch (msg.type) {
        case 'welcome':
          this.playerId = msg.player.id;
          this.callbacks.onWelcome(msg.player, msg.worldSeed ?? 1);
          break;
        case 'world_state':
          this.callbacks.onWorldState(
            msg.onlineCount,
            msg.nearbyPlayers,
            msg.directory ?? [],
            msg.leaderboard ?? []
          );
          break;
        case 'chat':
          this.callbacks.onChat(msg);
          break;
      }
    });

    socket.addEventListener('close', () => {
      this.handleDisconnect();
    });

    socket.addEventListener('error', () => {
      if (
        socket.readyState === WebSocket.OPEN ||
        socket.readyState === WebSocket.CONNECTING
      ) {
        socket.close();
      } else {
        this.handleDisconnect();
      }
    });
  }

  private handleDisconnect(): void {
    this.connected = false;
    this.ws = null;
    this.callbacks.onStatusChange(false);

    if (!this.isDisposed && this.reconnectTimer === null) {
      this.reconnectTimer = window.setTimeout(() => {
        this.reconnectTimer = null;
        this.connect();
      }, 6000);
    }
  }

  public isConnected(): boolean {
    return this.connected && this.ws?.readyState === WebSocket.OPEN;
  }

  public sendUpdate(state: {
    km: number;
    lane: number;
    speedKmh: number;
    vehicleId: string;
    name: string;
  }): void {
    if (!this.isConnected()) return;
    this.sendRaw({
      type: 'update',
      ...state,
    });
  }

  public sendChat(text: string, scope: 'global' | 'nearby' = 'global'): boolean {
    if (!this.isConnected()) return false;
    this.sendRaw({ type: 'chat', text, scope });
    return true;
  }

  private sendRaw(payload: unknown): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(payload));
    }
  }

  public dispose(): void {
    this.isDisposed = true;
    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.ws?.close();
    this.ws = null;
  }
}
