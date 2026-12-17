import http from 'node:http';
import { randomUUID } from 'node:crypto';
import { WebSocketServer, WebSocket } from 'ws';
import type {
  ClientMessage,
  DirectoryPlayer,
  LeaderboardEntry,
  PlayerState,
  ServerMessage,
} from './types.js';

const PORT = Number(process.env.PORT ?? 8080);
const TICK_HZ = 15;
const TICK_MS = Math.round(1000 / TICK_HZ);
const PROXIMITY_KM = 0.8;
const MAX_CHAT_LEN = 140;
const STALE_PLAYER_MS = 30_000;
const WORLD_SEED = Math.floor(Math.random() * 1_000_000) + 1;

interface ConnectedClient {
  ws: WebSocket;
  player: PlayerState;
  isAlive: boolean;
}

const clients = new Map<string, ConnectedClient>();
const bestScores = new Map<string, { name: string; km: number; vehicleId: string }>();

function recordScore(p: PlayerState): void {
  const key = p.name.toLowerCase();
  const prev = bestScores.get(key);
  if (!prev || p.km >= prev.km) {
    bestScores.set(key, { name: p.name, km: p.km, vehicleId: p.vehicleId });
  }
}

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

function sanitizeName(raw: unknown, fallbackId: string): string {
  if (typeof raw !== 'string') {
    return `Driver-${fallbackId.slice(0, 4)}`;
  }
  const cleaned = raw.replace(/[^\w\s-]/g, '').trim().slice(0, 18);
  return cleaned || `Driver-${fallbackId.slice(0, 4)}`;
}

function sanitizeVehicleId(raw: unknown): string {
  if (typeof raw !== 'string') return 'sedan';
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 32);
  return cleaned || 'sedan';
}

function sendJson(ws: WebSocket, msg: ServerMessage): void {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(msg));
  }
}

const server = http.createServer((req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  if (req.url === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(
      JSON.stringify({
        ok: true,
        players: clients.size,
        tickHz: TICK_HZ,
        proximityKm: PROXIMITY_KM,
      })
    );
    return;
  }
  res.writeHead(200, { 'Content-Type': 'text/plain' });
  res.end('DRIVE WebSocket Server\n');
});

const wss = new WebSocketServer({ server });

wss.on('connection', (ws) => {
  const id = randomUUID().slice(0, 8);
  const initialLane = [-0.65, -0.25, 0.25, 0.65][clients.size % 4];
  const player: PlayerState = {
    id,
    name: `Driver-${id.slice(0, 4)}`,
    km: 0,
    lane: initialLane,
    speedKmh: 72,
    vehicleId: 'sedan',
    lastUpdated: Date.now(),
  };

  const client: ConnectedClient = {
    ws,
    player,
    isAlive: true,
  };
  clients.set(id, client);

  sendJson(ws, {
    type: 'welcome',
    player,
    proximityKm: PROXIMITY_KM,
    tickHz: TICK_HZ,
    worldSeed: WORLD_SEED,
  });

  ws.on('pong', () => {
    client.isAlive = true;
  });

  ws.on('message', (rawData) => {
    let parsed: ClientMessage;
    try {
      parsed = JSON.parse(rawData.toString()) as ClientMessage;
    } catch {
      return;
    }
    if (!parsed || typeof parsed !== 'object') return;

    const now = Date.now();
    client.player.lastUpdated = now;
    client.isAlive = true;

    switch (parsed.type) {
      case 'join': {
        if (parsed.name !== undefined) {
          client.player.name = sanitizeName(parsed.name, id);
        }
        if (parsed.vehicleId !== undefined) {
          client.player.vehicleId = sanitizeVehicleId(parsed.vehicleId);
        }
        if (typeof parsed.km === 'number' && Number.isFinite(parsed.km) && parsed.km >= 0) {
          client.player.km = parsed.km;
        }
        if (typeof parsed.lane === 'number' && Number.isFinite(parsed.lane)) {
          client.player.lane = clamp(parsed.lane, -1, 1);
        }
        break;
      }

      case 'update': {
        if (typeof parsed.km === 'number' && Number.isFinite(parsed.km) && parsed.km >= 0) {
          client.player.km = parsed.km;
        }
        if (typeof parsed.lane === 'number' && Number.isFinite(parsed.lane)) {
          client.player.lane = clamp(parsed.lane, -1, 1);
        }
        if (typeof parsed.speedKmh === 'number' && Number.isFinite(parsed.speedKmh)) {
          client.player.speedKmh = clamp(parsed.speedKmh, 0, 240);
        }
        if (parsed.vehicleId !== undefined) {
          client.player.vehicleId = sanitizeVehicleId(parsed.vehicleId);
        }
        if (parsed.name !== undefined) {
          client.player.name = sanitizeName(parsed.name, id);
        }
        recordScore(client.player);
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
          id: randomUUID().slice(0, 10),
          senderId: client.player.id,
          senderName: client.player.name,
          text,
          km: client.player.km,
          scope,
          timestamp: now,
        };

        for (const other of clients.values()) {
          if (
            scope === 'global' ||
            Math.abs(other.player.km - client.player.km) <= PROXIMITY_KM
          ) {
            sendJson(other.ws, chatMsg);
          }
        }
        break;
      }
    }
  });

  ws.on('close', () => {
    clients.delete(id);
  });

  ws.on('error', () => {
    clients.delete(id);
  });
});

// 15 Hz proximity state + global teleport directory broadcast loop
const tickInterval = setInterval(() => {
  const now = Date.now();
  const activeClients = Array.from(clients.values());
  const onlineCount = activeClients.length;

  const directory: DirectoryPlayer[] = activeClients.map((c) => ({
    id: c.player.id,
    name: c.player.name,
    km: c.player.km,
    vehicleId: c.player.vehicleId,
  }));

  const onlineNames = new Set(activeClients.map((c) => c.player.name.toLowerCase()));
  for (const c of activeClients) {
    recordScore(c.player);
  }
  const leaderboard: LeaderboardEntry[] = Array.from(bestScores.entries())
    .sort((a, b) => b[1].km - a[1].km)
    .slice(0, 15)
    .map(([key, entry]) => ({
      name: entry.name,
      km: entry.km,
      vehicleId: entry.vehicleId,
      online: onlineNames.has(key),
    }));

  for (const recipient of activeClients) {
    if (recipient.ws.readyState !== WebSocket.OPEN) continue;

    const nearbyPlayers: PlayerState[] = [];
    for (const other of activeClients) {
      if (other.player.id === recipient.player.id) continue;
      if (Math.abs(other.player.km - recipient.player.km) <= PROXIMITY_KM) {
        nearbyPlayers.push(other.player);
      }
    }

    sendJson(recipient.ws, {
      type: 'world_state',
      serverTime: now,
      onlineCount,
      nearbyPlayers,
      directory,
      leaderboard,
    });
  }
}, TICK_MS);

// Heartbeat cleanup every 15s
const heartbeatInterval = setInterval(() => {
  const now = Date.now();
  for (const [id, client] of clients.entries()) {
    if (!client.isAlive || now - client.player.lastUpdated > STALE_PLAYER_MS) {
      client.ws.terminate();
      clients.delete(id);
      continue;
    }
    client.isAlive = false;
    if (client.ws.readyState === WebSocket.OPEN) {
      client.ws.ping();
    }
  }
}, 15_000);

server.listen(PORT, () => {
  console.log(
    `[server] DRIVE WS listening on :${PORT} (${TICK_HZ}Hz, ±${PROXIMITY_KM}km proximity, global chat + teleport)`
  );
});

process.on('SIGINT', () => {
  clearInterval(tickInterval);
  clearInterval(heartbeatInterval);
  wss.close(() => {
    server.close(() => process.exit(0));
  });
});
