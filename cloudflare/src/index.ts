import { DurableObject } from 'cloudflare:workers';

const TICK_HZ = 15;
const TICK_MS = Math.round(1000 / TICK_HZ);
const PROXIMITY_KM = 0.8;
const MAX_CHAT_LEN = 140;
const STALE_PLAYER_MS = 35_000;

interface PlayerState {
  id: string;
  name: string;
  km: number;
  lane: number;
  speedKmh: number;
  vehicleId: string;
  lastUpdated: number;
}

interface DirectoryPlayer {
  id: string;
  name: string;
  km: number;
  vehicleId: string;
}

interface LeaderboardEntry {
  name: string;
  km: number;
  vehicleId: string;
  online: boolean;
}

type ClientMessage =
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
      leaderboard: LeaderboardEntry[];
    }
  | {
      type: 'chat';
      id: string;
      senderId: string;
      senderName: string;
      text: string;
      km: number;
      scope: 'global' | 'nearby';
      timestamp: number;
    };

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

function sanitizeName(raw: unknown, fallbackId: string): string {
  if (typeof raw !== 'string') return `Driver-${fallbackId.slice(0, 4)}`;
  const cleaned = raw.replace(/[^\w\s-]/g, '').trim().slice(0, 18);
  return cleaned || `Driver-${fallbackId.slice(0, 4)}`;
}

function sanitizeVehicleId(raw: unknown): string {
  if (typeof raw !== 'string') return 'sedan';
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 32);
  return cleaned || 'sedan';
}

export class DriveRoom extends DurableObject<Record<string, never>> {
  private clients = new Map<WebSocket, PlayerState>();
  private bestScores = new Map<string, { name: string; km: number; vehicleId: string }>();
  private tickTimer: ReturnType<typeof setInterval> | null = null;
  private tickCount = 0;
  private worldSeed = Math.floor(Math.random() * 1_000_000) + 1;

  constructor(ctx: DurableObjectState, env: Record<string, never>) {
    super(ctx, env);
    ctx.blockConcurrencyWhile(async () => {
      try {
        ctx.storage.sql.exec(
          `CREATE TABLE IF NOT EXISTS leaderboard (
            key TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            km REAL NOT NULL,
            vehicle_id TEXT NOT NULL
          )`
        );
        const rows = ctx.storage.sql
          .exec<{ key: string; name: string; km: number; vehicle_id: string }>(
            `SELECT key, name, km, vehicle_id FROM leaderboard ORDER BY km DESC LIMIT 30`
          )
          .toArray();
        for (const r of rows) {
          this.bestScores.set(r.key, {
            name: r.name,
            km: r.km,
            vehicleId: r.vehicle_id,
          });
        }
      } catch {
        // Fallback cleanly to in-memory map if SQLite isn't available
      }
    });
  }

  private recordScore(p: PlayerState, persist = false): void {
    const key = p.name.toLowerCase();
    const prev = this.bestScores.get(key);
    if (!prev || p.km > prev.km) {
      this.bestScores.set(key, { name: p.name, km: p.km, vehicleId: p.vehicleId });
      if (persist) {
        try {
          this.ctx.storage.sql.exec(
            `INSERT INTO leaderboard (key, name, km, vehicle_id)
             VALUES (?, ?, ?, ?)
             ON CONFLICT(key) DO UPDATE SET name = excluded.name, km = excluded.km, vehicle_id = excluded.vehicle_id`,
            key,
            p.name,
            p.km,
            p.vehicleId
          );
        } catch {
          // ignore storage write errors
        }
      }
    }
  }

  private sendJson(ws: WebSocket, msg: ServerMessage): void {
    try {
      ws.send(JSON.stringify(msg));
    } catch {
      this.removeClient(ws);
    }
  }

  private ensureLoop(): void {
    if (this.tickTimer !== null || this.clients.size === 0) return;
    this.tickTimer = setInterval(() => {
      this.broadcastTick();
    }, TICK_MS);
  }

  private stopLoopIfEmpty(): void {
    if (this.clients.size === 0 && this.tickTimer !== null) {
      clearInterval(this.tickTimer);
      this.tickTimer = null;
    }
  }

  private removeClient(ws: WebSocket): void {
    this.clients.delete(ws);
    try {
      ws.close();
    } catch {
      // ignore already-closed sockets
    }
    this.stopLoopIfEmpty();
  }

  private broadcastTick(): void {
    const now = Date.now();
    for (const [ws, p] of this.clients.entries()) {
      if (now - p.lastUpdated > STALE_PLAYER_MS) {
        this.removeClient(ws);
      }
    }

    const active = Array.from(this.clients.entries());
    const onlineCount = active.length;
    if (onlineCount === 0) {
      this.stopLoopIfEmpty();
      return;
    }

    const directory: DirectoryPlayer[] = active.map(([, p]) => ({
      id: p.id,
      name: p.name,
      km: p.km,
      vehicleId: p.vehicleId,
    }));

    this.tickCount += 1;
    const persistNow = this.tickCount % 30 === 0; // persist every ~2s
    const onlineNames = new Set(active.map(([, p]) => p.name.toLowerCase()));
    for (const [, p] of active) {
      this.recordScore(p, persistNow);
    }
    const leaderboard: LeaderboardEntry[] = Array.from(this.bestScores.entries())
      .sort((a, b) => b[1].km - a[1].km)
      .slice(0, 15)
      .map(([key, entry]) => ({
        name: entry.name,
        km: entry.km,
        vehicleId: entry.vehicleId,
        online: onlineNames.has(key),
      }));

    for (const [recipientWs, recipient] of active) {
      const nearbyPlayers: PlayerState[] = [];
      for (const [, other] of active) {
        if (other.id === recipient.id) continue;
        if (Math.abs(other.km - recipient.km) <= PROXIMITY_KM) {
          nearbyPlayers.push(other);
        }
      }

      this.sendJson(recipientWs, {
        type: 'world_state',
        serverTime: now,
        onlineCount,
        nearbyPlayers,
        directory,
        leaderboard,
      });
    }
  }

  override async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === '/health') {
      return new Response(
        JSON.stringify({
          ok: true,
          players: this.clients.size,
          tickHz: TICK_HZ,
          proximityKm: PROXIMITY_KM,
          worldSeed: this.worldSeed,
        }),
        {
          headers: {
            'Content-Type': 'application/json',
            'Access-Control-Allow-Origin': '*',
          },
        }
      );
    }

    const upgrade = request.headers.get('Upgrade');
    if (!upgrade || upgrade.toLowerCase() !== 'websocket') {
      return new Response('DRIVE WebSocket Server (Upgrade: websocket required)', {
        status: 426,
      });
    }

    const pair = new WebSocketPair();
    const [clientWs, serverWs] = Object.values(pair) as [WebSocket, WebSocket];
    serverWs.accept();

    const id = crypto.randomUUID().slice(0, 8);
    const initialLane = [-0.65, -0.25, 0.25, 0.65][this.clients.size % 4];
    const player: PlayerState = {
      id,
      name: `Driver-${id.slice(0, 4)}`,
      km: 0,
      lane: initialLane,
      speedKmh: 72,
      vehicleId: 'sedan',
      lastUpdated: Date.now(),
    };

    this.clients.set(serverWs, player);
    this.ensureLoop();

    this.sendJson(serverWs, {
      type: 'welcome',
      player,
      proximityKm: PROXIMITY_KM,
      tickHz: TICK_HZ,
      worldSeed: this.worldSeed,
    });

    serverWs.addEventListener('message', (event) => {
      const current = this.clients.get(serverWs);
      if (!current) return;

      let parsed: ClientMessage;
      try {
        parsed = JSON.parse(String(event.data)) as ClientMessage;
      } catch {
        return;
      }
      if (!parsed || typeof parsed !== 'object') return;

      const now = Date.now();
      current.lastUpdated = now;

      switch (parsed.type) {
        case 'join': {
          if (parsed.name !== undefined) {
            current.name = sanitizeName(parsed.name, current.id);
          }
          if (parsed.vehicleId !== undefined) {
            current.vehicleId = sanitizeVehicleId(parsed.vehicleId);
          }
          if (typeof parsed.km === 'number' && Number.isFinite(parsed.km) && parsed.km >= 0) {
            current.km = parsed.km;
          }
          if (typeof parsed.lane === 'number' && Number.isFinite(parsed.lane)) {
            current.lane = clamp(parsed.lane, -1, 1);
          }
          break;
        }
        case 'update': {
          if (typeof parsed.km === 'number' && Number.isFinite(parsed.km) && parsed.km >= 0) {
            current.km = parsed.km;
          }
          if (typeof parsed.lane === 'number' && Number.isFinite(parsed.lane)) {
            current.lane = clamp(parsed.lane, -1, 1);
          }
          if (typeof parsed.speedKmh === 'number' && Number.isFinite(parsed.speedKmh)) {
            current.speedKmh = clamp(parsed.speedKmh, 0, 240);
          }
          if (parsed.vehicleId !== undefined) {
            current.vehicleId = sanitizeVehicleId(parsed.vehicleId);
          }
          if (parsed.name !== undefined) {
            current.name = sanitizeName(parsed.name, current.id);
          }
          break;
        }
        case 'chat': {
          if (typeof parsed.text !== 'string') return;
          const text = parsed.text.replace(/\s+/g, ' ').trim().slice(0, MAX_CHAT_LEN);
          if (!text) return;

          const scope: 'global' | 'nearby' =
            parsed.scope === 'nearby' ? 'nearby' : 'global';

          const chatMsg: ServerMessage = {
            type: 'chat',
            id: crypto.randomUUID().slice(0, 10),
            senderId: current.id,
            senderName: current.name,
            text,
            km: current.km,
            scope,
            timestamp: now,
          };

          for (const [otherWs, other] of this.clients.entries()) {
            if (
              scope === 'global' ||
              Math.abs(other.km - current.km) <= PROXIMITY_KM
            ) {
              this.sendJson(otherWs, chatMsg);
            }
          }
          break;
        }
      }
    });

    serverWs.addEventListener('close', () => {
      const leaving = this.clients.get(serverWs);
      if (leaving) this.recordScore(leaving, true);
      this.removeClient(serverWs);
    });

    serverWs.addEventListener('error', () => {
      this.removeClient(serverWs);
    });

    return new Response(null, { status: 101, webSocket: clientWs });
  }
}

export default {
  async fetch(
    request: Request,
    _env: unknown,
    ctx: ExecutionContext & {
      exports: { DriveRoom: DurableObjectNamespace<DriveRoom> };
    }
  ): Promise<Response> {
    const url = new URL(request.url);

    if (
      url.pathname === '/ws' ||
      url.pathname === '/health' ||
      request.headers.get('Upgrade')?.toLowerCase() === 'websocket'
    ) {
      const stub = ctx.exports.DriveRoom.getByName('main');
      return stub.fetch(request);
    }

    return new Response('DRIVE Cloudflare Worker\n', {
      status: 200,
      headers: { 'Content-Type': 'text/plain' },
    });
  },
};

