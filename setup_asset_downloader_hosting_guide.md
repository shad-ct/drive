# Setup, Asset Downloader & Hosting Guide

## 1. Automated Command to Download All 11 Kenney Packs

Kenney.nl uses dynamic URLs for its `.zip` files, so a plain static URL will 404. The scripts below automatically grab the exact `.zip` download link from each of your 11 pages, download them, and unzip them into `./raw-assets/<kit-name>`.

### macOS / Linux / Git Bash (Recommended)
Run this single command in your terminal:

```bash
mkdir -p raw-assets && cd raw-assets && for kit in racing-kit hexagon-kit nature-kit holiday-kit tower-defense-kit city-kit-suburban pirate-kit platformer-kit car-kit toy-car-kit road-block-kit; do echo "Fetching $kit..."; url=$(curl -s "https://kenney.nl/assets/$kit" | grep -oE 'https://kenney\.nl/media/pages/assets/[^"]+\.zip' | head -n 1); if [ -n "$url" ]; then curl -L "$url" -o "$kit.zip" && unzip -qo "$kit.zip" -d "$kit" && rm "$kit.zip"; else echo "Could not find zip for $kit"; fi; done && cd ..
```

### Windows (PowerShell)
Run this in PowerShell:

```powershell
New-Item -ItemType Directory -Force -Path "raw-assets" | Out-Null
Set-Location "raw-assets"
$kits = @("racing-kit","hexagon-kit","nature-kit","holiday-kit","tower-defense-kit","city-kit-suburban","pirate-kit","platformer-kit","car-kit","toy-car-kit","road-block-kit")
foreach ($kit in $kits) {
    Write-Host "Fetching $kit..."
    $html = (Invoke-WebRequest -Uri "https://kenney.nl/assets/$kit" -UseBasicParsing).Content
    if ($html -match 'https://kenney\.nl/media/pages/assets/[^"]+\.zip') {
        $zipUrl = $matches[0]
        Invoke-WebRequest -Uri $zipUrl -OutFile "$kit.zip"
        Expand-Archive -Path "$kit.zip" -DestinationPath $kit -Force
        Remove-Item "$kit.zip"
    } else {
        Write-Host "Could not find zip for $kit"
    }
}
Set-Location ..
```

> **Next step after downloading:** Only copy the `.glb` files (found inside each pack's `Models/GLB format/` folder) that you actually want into your project's `client/public/assets/` folder so your web app stays fast.

---

## 2. Everything You Need for Hosting (Free / Low-Cost Stack)

Because this is a real-time multiplayer web game, you need **two** things hosted:
1. **The Frontend (Static Web App + `.glb` assets + Lofi MP3s)**
2. **The Multiplayer Server (Persistent WebSocket Server)**

### Recommended Stack (Start for $0/month)

| Component | Recommended Service | Free Tier / Cost | Why? |
| :--- | :--- | :--- | :--- |
| **Frontend (Client)** | **Vercel** or **Cloudflare Pages** | Free | Instant global CDN, auto-deploys from GitHub, fast `.glb` delivery. |
| **Multiplayer Server** | **Render**, **Fly.io**, or **Railway** | Free – $5/mo | Vercel *cannot* host persistent WebSockets. Fly.io/Render keep a Node.js `ws` server alive 24/7. |
| **Audio / Large Assets** | **Cloudflare R2** (optional) | Free (10GB) | If you add lots of Lofi tracks, R2 has zero egress fees. |
| **Domain Name** | **Cloudflare Registrar** or **Porkbun** | ~$10/year | Optional; e.g., `endlessdrive.fm` or `lofiroad.gg`. |
| **Database** | **None needed for MVP** | $0 | All player positions & chat live in server RAM. Add Redis/Supabase later only if you want persistent km leaderboards or accounts. |

### Deployment Checklist
- **HTTPS / WSS:** Browsers block insecure `ws://` connections from `https://` sites. Both Render and Fly.io give you automatic `wss://` (secure WebSockets).
- **CORS:** Allow your frontend domain in your Node server's WebSocket/HTTP config.
- **Asset Optimization:** Keep total initial `.glb` downloads under **10–15 MB** and compress Lofi MP3s to **128 kbps** so players drop onto the road in under 3 seconds.