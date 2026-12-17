# Architecture: Endless Lofi Highway (`km.drive`)

## 1. Core Concept
A minimalist, browser-based, endless multiplayer driving experience. Players cruise forever along **one single shared highway** measured in kilometers (`km`), accompanied by lofi music, seamlessly transitioning through stylized low-poly biomes, switching vehicles on the fly, and chatting with random strangers passing by.

---

## 2. Visual & Rendering Pipeline (Three.js)
To achieve the crisp retro low-poly look:
- **Camera:** `THREE.OrthographicCamera` positioned at an isometric/angled top-down offset following the player's car smoothly (`lerp`).
- **Pixelation Pass:** Render the scene to a low-resolution `THREE.WebGLRenderTarget` (e.g., `320px–480px` vertical resolution, `NearestFilter`) or use Three.js `EffectComposer` + `RenderPixelatedPass` for razor-sharp pixels, real-time directional shadows, and subtle atmospheric fog.
- **Lighting:** Soft directional sunlight/moonlight + hemisphere fill light whose colors smoothly interpolate as the player crosses biome boundaries.

---

## 3. World & Infinite Road System
- **1D-to-3D Coordinate System:**
  - Every entity's world position is defined by `(km, laneOffset)`.
  - `km` is the distance along the infinite highway (e.g., `14.328 km`).
  - `laneOffset` is the lateral position across the road width (`-1.0` left shoulder to `+1.0` right shoulder).
- **Floating Origin:** To prevent floating-point jitter at large `km` values (e.g., `5000 km`), the player's car stays near `z = 0` in Three.js world space, while road chunks, props, and other players are positioned relative to `(entity.km - player.km) * 1000`.
- **Modular Road & Chunk Pooling:**
  - A pool of road segments (e.g., 15–20 chunks ahead and 5 behind) recycles seamlessly as `player.km` increases.
  - Roadside props are placed deterministically using a **seeded PRNG** keyed by `chunkIndex`, so **every player sees the exact same trees, rocks, and landmarks at the exact same `km`**.
  - Repeated props use `THREE.InstancedMesh` to keep draw calls minimal.

---

## 4. Biome System (Repeating Every 18 km)
Each biome spans **3 km** with a **0.5 km** smooth lighting/fog/prop blend zone:

| Distance (`km % 18`) | Biome Name | Kenney Asset Kit(s) | Atmosphere |
| :--- | :--- | :--- | :--- |
| `0 – 3 km` | **Snowy Mountain Pass** | `holiday-kit`, `nature-kit` | Cool slate-blue fog, warm cabin/headlight glow |
| `3 – 6 km` | **Pine Forest** | `nature-kit` | Deep evergreen, golden dusk light |
| `6 – 9 km` | **Suburban Coast** | `city-kit-suburban` | Pastel sunset, streetlights, houses |
| `9 – 12 km` | **Pirate Cove / Docks** | `pirate-kit` | Ocean blue edge, palms, piers |
| `12 – 15 km` | **Medieval Valley** | `tower-defense-kit` | Misty purple twilight, stone towers |
| `15 – 18 km` | **Surreal Lofi Drift** | `hexagon-kit`, `platformer-kit` | Dreamy synth/night sky, floating geometric blocks |

---

## 5. Multiplayer & Proximity Chat Architecture
- **Stack:** Node.js + `ws` (native WebSockets) — lightweight, low latency.
- **Server State (In-Memory):**
  ```ts
  interface PlayerState {
    id: string;
    name: string;
    km: number;
    lane: number;
    speedKmh: number;
    vehicleId: string;
    lastUpdated: number;
  }
  ```
- **Spatial Interest Management (Proximity Filtering):**
  - The server ticks at **15–20 Hz**.
  - For each player, the server only broadcasts state updates for other players within **`±0.8 km`** of their current `km`.
  - This allows hundreds of concurrent players on the same infinite road with minimal bandwidth.
- **Client Interpolation:** Remote cars smoothly interpolate `(km, lane)` between server ticks so movement never stutters.
- **Proximity Text Chat:**
  - Pressing `Enter` opens a minimal translucent chat input.
  - Messages are broadcast to players within `±0.8 km` and appear both in a fading corner feed and as a **floating pixel speech bubble** above the sender's car for 5 seconds.

---

## 6. Controls, Audio & Minimal UI
- **Controls:**
  - `W` / `Up`: Accelerate (cruise control holds your target speed so you can chill and type!)
  - `S` / `Down`: Brake / slow down
  - `A` / `D` or `Left` / `Right`: Steer smoothly across lanes
  - `V`: Cycle / open minimal Vehicle Garage drawer (`car-kit` & `toy-car-kit`)
  - `M`: Mute / switch Lofi track
  - `Enter`: Chat
- **HUD (Minimalist):**
  - Bottom-right: Retro analog/pixel speedometer + `km` odometer.
  - Top-left: Current biome name + tiny Lofi player (`Track Name | Play/Pause | Next`).
  - Top-right: Online count + nearby strangers indicator.

---

## 7. Project Folder Structure
```text
endless-lofi-highway/
├── client/                  # Vite + TypeScript + Three.js
│   ├── public/
│   │   ├── assets/
│   │   │   ├── vehicles/    # Cherry-picked .glb from car-kit & toy-car-kit
│   │   │   ├── road/        # Cherry-picked .glb from road-block-kit & racing-kit
│   │   │   └── biomes/      # Subfolders per biome (.glb)
│   │   └── audio/           # Lofi .mp3 loops
│   ├── src/
│   │   ├── main.ts
│   │   ├── engine/          # Three.js scene, orthographic camera, pixel pass
│   │   ├── world/           # Road chunk pool, seeded biome generator
│   │   ├── entities/        # Player car, remote interpolated cars, chat bubbles
│   │   ├── network/         # WebSocket client
│   │   ├── audio/           # Lofi playlist & subtle speed-based wind/road hum
│   │   └── ui/              # Minimal HUD, speedometer, vehicle switcher, chat
│   └── package.json
├── server/                  # Node.js + TypeScript + ws
│   ├── src/
│   │   ├── index.ts         # WebSocket server, 15Hz proximity broadcast loop
│   │   └── types.ts
│   └── package.json
└── ARCHITECTURE.md
```