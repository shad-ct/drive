# DRIVE

A minimalist, real-time online multiplayer 3D web driving game built with **Three.js**, **TypeScript**, **Vite**, and **Node.js (`ws`)**.

Cruise forever down one shared highway measured in kilometers (`km`), weave through 10 randomized low-poly places and 8 changing road styles, experience flowing day/night lighting and dynamic weather, swap between 10 vehicles with distinct speeds and handling, chat globally or with nearby drivers, and teleport to any kilometer or player.

---

## Features

- **Real-Time Multiplayer (`ws`)**: 15 Hz tick loop with `±0.8 km` spatial interest management for nearby vehicles, smooth client-side interpolation, and a live driver directory.
- **Global & Nearby Chat + Speech Bubbles**: Chat globally across the whole highway (with `[km]` badges) or toggle `NEARBY` (`±0.8 km`); messages from nearby cars also pop up as 3D-projected floating speech bubbles.
- **Teleport to KM or Driver (`G`)**: Jump to any kilometer, quick-warp to any place, or warp straight behind another online driver (also supports `/tp <km>` and `/tp <name>` in chat).
- **10 Vehicles with Unique Stats (`V`)**: Hot-swap between 10 Kenney vehicles (`135 km/h` Camper Van up to `225 km/h` Synth Future) with distinct top speeds, acceleration, and steering handling.
- **10 Randomized Places & 8 Road Styles**: Seeded 4 km highway stretches featuring **Snowy Mountain Pass**, **Pine Forest**, **Golden Autumn Woods**, **Red Rock Canyon**, **Suburban Coast**, **Pirate Cove / Docks**, **Medieval Valley**, **Midnight Circuit**, **Enchanted Glade**, and **Surreal Lofi Drift**, paired with highways, snowy passes, wooden boardwalks, cobblestones, canyon roads, synth neon strips, and racing curbs.
- **Flowing Day/Night & Dynamic Weather (`T` / `Y`)**: Smooth gradient transitions from dark night through dawn, daylight, golden sunset, and twilight, plus flowing rain, snow, mist, and fireflies.
- **Headlights (`L`), Crashes & Pure Ride Zen Mode (`F`)**: Toggle headlights at night, trigger arcade collision physics with sparks & camera shake, or press `F` for fullscreen Pure Ride mode with all HUD elements hidden.
- **Lofi Synth & Road Audio (`M`)**: Built-in procedural Web Audio lofi chord/beat generator (with optional `.mp3` playlist support via `client/public/audio/tracks.json`) and speed/rain-reactive ambience.

---

## Controls

| Key | Action |
| --- | --- |
| `W` / `↑` | Increase cruise speed |
| `S` / `↓` | Slow down / brake |
| `A` / `D` or `←` / `→` | Steer across lanes |
| `V` | Open Vehicle Garage |
| `G` | Open Teleport (KM & Online Drivers) |
| `L` | Toggle headlights |
| `T` / `Y` | Cycle Time-of-Day / Weather |
| `F` | Toggle Pure Ride fullscreen mode |
| `M` | Mute / unmute audio |
| `Enter` | Open / send chat |

---

## Project Structure

```text
drive/
├── client/                  # Vite + TypeScript + Three.js frontend
│   ├── public/assets/       # Cherry-picked Kenney .glb models + colormap.png
│   └── src/
│       ├── assets/          # Manifest & GLTFLoader with primitive fallbacks
│       ├── audio/           # Procedural lofi synth + road/rain ambience
│       ├── engine/          # OrthographicCamera + RenderPixelatedPass + OutputPass
│       ├── entities/        # PlayerCar, RemoteCarManager, ChatBubbleManager
│       ├── network/         # WebSocket client
│       ├── ui/              # Minimalist HUD, Garage, Teleport, Name prompt
│       └── world/           # Floating-origin chunk pool, 10 places, weather/lighting
├── server/                  # Node.js + TypeScript + ws WebSocket server
│   └── src/
│       ├── index.ts         # 15 Hz proximity loop, global chat, teleport directory
│       └── types.ts
├── render.yaml              # Render blueprint for WebSocket backend
└── vercel.json              # Vercel config for frontend
```

---

## Local Development

```bash
npm install
npm run dev
```

- Frontend runs on `http://localhost:5173` (proxying `/ws` to `ws://localhost:8080`).
- WebSocket server runs on `http://localhost:8080` (`GET /health` for status).

### Typecheck & Build

```bash
npm run typecheck
npm run build
```

---

## Deployment

### Option 1: All-in-One on Cloudflare Workers + Durable Objects (`cf` CLI)
Hosts **both** the Vite frontend static assets and the stateful WebSocket Durable Object (`DriveRoom`) at one edge URL:

```bash
cd cloudflare
npm install
NODE_OPTIONS="--import ./strip-ts-hook.mjs" npx cf build
npx cf deploy --prebuilt --mode production
```

### Option 2: Vercel (Frontend) + Render or Cloudflare (Backend)
- **Backend (Render)**: Deploy using `render.yaml` (`rootDir: server`, `buildCommand: npm install && npm run build`, `startCommand: npm start`).
- **Frontend (Vercel)**: Deploy with `vercel.json` (`buildCommand: npm run build --workspace=client`, `outputDirectory: client/dist`) and set environment variable `VITE_WS_URL=wss://<your-backend-host>/ws`.

---

## Credits

- 3D Low-Poly Kits by [Kenney.nl](https://kenney.nl) (CC0).

