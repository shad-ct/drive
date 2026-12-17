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

export type ClientMessage =
  | {
      type: 'join';
      name?: string;
      vehicleId?: string;
      km?: number;
      lane?: number;
    }
  | {
      type: 'update';
      km: number;
      lane: number;
      speedKmh: number;
      vehicleId: string;
      name?: string;
    }
  | {
      type: 'chat';
      text: string;
      scope?: 'global' | 'nearby';
    };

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

export type ServerMessage =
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
      leaderboard: LeaderboardEntry[];
    }
  | ChatBroadcast;
