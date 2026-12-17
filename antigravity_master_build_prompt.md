
You are building **Endless Lofi Highway**, a minimalist, real-time online multiplayer 3D web driving game. Read `ARCHITECTURE.md` in the workspace root carefully and follow it strictly.

### Core Vision & Aesthetic
- A chill, infinite drive along **one single shared highway** measured in kilometers (`km`).
- Visual style: Low-poly 3D rendered through an **angled top-down `THREE.OrthographicCamera`** with a **crisp pixelation post-processing pass** (`RenderPixelatedPass` or low-res `WebGLRenderTarget` with `NearestFilter`), directional shadows, and atmospheric fog.
- Chill lofi music playing in the background with a minimal HUD.

### Assets
- The user has downloaded Kenney 3D kits into `./raw-assets/` (`.glb` files inside each kit's `Models/GLB format/` folder):
  - Vehicles: `car-kit`, `toy-car-kit`
  - Road/Props: `road-block-kit`, `racing-kit`
  - Biomes: `holiday-kit`, `nature-kit`, `city-kit-suburban`, `pirate-kit`, `tower-defense-kit`, `hexagon-kit`, `platformer-kit`
- **Important:** Create a clean asset manifest (`client/src/assets/manifest.ts`) and a helper script or fallback system:
  - Load `.glb` models from `client/public/assets/...` using `GLTFLoader`.
  - If a `.glb` file is missing during initial testing, gracefully fall back to clean stylized low-poly Three.js primitives (boxes/cones) so the game is **100% playable immediately** even before all `.glb` files are copied over.

### Step-by-Step Build Requirements

1. **Scaffold Monorepo:**
   - `client/`: Vite + TypeScript + `three` (`@types/three`).
   - `server/`: Node.js + TypeScript + `ws` (`@types/ws`).
   - Include root `package.json` scripts to run both client and server concurrently (`npm run dev`).

2. **Three.js Engine & Pixel Shader (`client/src/engine/`):**
   - Set up `THREE.OrthographicCamera` angled like an isometric top-down racer, smoothly following the player.
   - Implement a crisp pixelation post-processing pass (target ~360p–480p pixel density) with dynamic shadows and headlights on the car.
   - Handle window resizing cleanly.

3. **Infinite Road & Seeded Biomes (`client/src/world/`):**
   - Implement a **floating-origin** system where `player.km` increases infinitely without floating-point jitter.
   - Pool and recycle road chunks ahead and behind the player.
   - Implement the 6-biome cycle from `ARCHITECTURE.md` (switching every 3 km) with smooth fog/light color interpolation and **deterministic seeded prop placement** (so all online players see the same roadside trees/buildings at the same `km`).

4. **Driving Physics & Vehicle Switching (`client/src/entities/`):**
   - Smooth arcade cruise-control feel: `W`/`S` adjusts target cruise speed (0 to 160 km/h) so players can relax, listen to music, and type in chat without stopping.
   - `A`/`D` steers smoothly across the highway lanes with subtle car body tilt/rotation.
   - Vehicle switcher (`V` key or HUD button) allowing players to hot-swap between at least 6 vehicles (sports car, sedan, van, pickup, toy racer, etc.) and syncing `vehicleId` to other players.

5. **Real-Time Multiplayer & Proximity Chat (`server/` & `client/src/network/`):**
   - Build the WebSocket server with a 15 Hz tick loop.
   - Implement **proximity filtering**: only send players and chat messages within `±0.8 km` of each player.
   - Smoothly interpolate remote players' `(km, lane)` positions on the client.
   - Display incoming chat messages both in a minimal fading corner log and as **floating HTML/CSS speech bubbles** projected above the sender's 3D car.
   - Include a "solo/offline fallback" mode so if the WebSocket server isn't reachable, the game still runs smoothly with optional AI ghost cruisers.

6. **Lofi Audio & Minimalist UI (`client/src/audio/` & `client/src/ui/`):**
   - Build a clean Web Audio / HTML5 Audio lofi player (with a built-in Web Audio procedural chill ambient chord/lo-fi synth fallback if no `.mp3` files are present yet, plus easy `.mp3` playlist support).
   - Minimalist retro UI: bottom-right speedometer + `km` counter, top-left biome & music widget, top-right online/nearby counter, bottom-left translucent chat.

### Execution Plan
Start by scaffolding the project structure, then build the server, then the Three.js core + road/biomes, then multiplayer + chat, then UI + audio. Verify that `npm run dev` runs with zero TypeScript errors and that the game renders and drives smoothly in the browser.