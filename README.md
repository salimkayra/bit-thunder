# BIT THUNDER

Classic 2D pixel-art Air & Sea combat game featuring radar & heat-seeking dogfights, carrier bomber strikes, and next-gen naval warship PvP — built with HTML5 Canvas, Web Audio synthesis, and native ES modules.

## Theaters & Game Modes

Switch seamlessly between **✈ AIR** and **⚓ SEA** in the top Hangar bar:

- **✈ AIR Theater** (4 Pixel Fighters: `F-86B SABRE`, `MiG-21P FISHBED`, `F-4E PHANTOM II`, `F-14T TOMCAT`):
  - `4v4 SQUADRON`, `FREE-FOR-ALL`, `⚡ OVERPOWERED` (player-only OP), `1v1 ACE DUEL`, `ENDLESS WAVES`, `RADAR ACADEMY` (4-step tutorial).
- **⚓ SEA Theater**:
  - **Carrier Bomber Mode** (4 Carrier Bombers: `A-6B INTRUDER`, `SBD-X DIVE BOMBER`, `A-7E CORSAIR II`, `F/A-18B STRIKE`):
    - Bomb enemy warships with a live **CCIP Bomb Sight**, pop **Flares/Chaff** against enemy SAMs/AA/CIWS, land on your friendly **Blue Aircraft Carrier (`CVN-76`)** to repair & reload bombs/ammo, or **eject (`[C]`)** to parachute and swim/SAR-rescue back to your carrier!
  - **Ship PvP & Naval Academy** (4 Playable Warships: `DDG-51 ARLEIGH`, `CGN-90 KRAKEN`, `FFG-77 VIPER`, `BBG-01 TITAN`):
    - `4v4 FLEET BATTLE`, `1v1 NAVAL DUEL`, `NAVAL FREE-FOR-ALL`, `⚡ SEA OVERPOWERED` (player-only OP), and `NAVAL ACADEMY` (4-step interactive ship tutorial).
    - Full naval arsenal: **Next-Gen Heavy Explosive Cannons** (ballistic arc preview), **Gatling CIWS** (shreds ships/aircraft & physically intercepts inbound missiles), **VLS Anti-Ship Missiles (`ASM-84`)**, **Underwater Acoustic Torpedoes (`MK-48`)**, **Surface/Air CRT Radar + RWR**, and **Chaff / Underwater Nixie Decoys**.

## Project Structure

```text
bit-thunder/
├── index.html               # Active Version 2+ entrypoint, Air/Sea switch & HUD markup
├── styles/main.css          # Retro pixel bezel, CRT scanlines, animations
├── src/                     # Modular ES2020 game engine (Version 2+ Air & Sea)
│   ├── constants.js         # World scale, alpine terrain, air fighters, math utils
│   ├── seaConstants.js      # Sea surface, Blue Carrier CVN-76, 4 warships & 4 carrier bombers
│   ├── audio.js             # Safari/WebKit-hardened Web Audio synthesizer (Air & Naval SFX)
│   ├── sprites.js           # Offscreen pixel-art compiler (fighters, bombers, warships)
│   ├── state.js             # Shared runtime state, entity pools, canvas helpers
│   ├── entities.js          # Aircraft & carrier bomber factory + cockpit mode switches
│   ├── seaEntities.js       # Warship factory, ship radar/RWR, naval weapons & bomb ballistics
│   ├── avionics.js          # SRC/ACM/PD radar, clutter/notch, STT, IR seeker, RWR
│   ├── weapons.js           # Air cannon, AIM-9P IR, AIM-7B SARH, bombs, flares/chaff, ejection
│   ├── combat.js            # Air damage, scoring, win conditions, Radar Academy
│   ├── seaCombat.js         # Naval damage, fleet waves, Sea modes & 4-step Naval Academy
│   ├── scenarios.js         # Air/Sea theater switcher & Air spawn managers
│   ├── ai.js                # Air tactical dogfight, BVR, and evasion AI
│   ├── physics.js           # Aerodynamics, runway & carrier deck repair/rearm, pilots, missiles
│   ├── seaPhysics.js        # Warship helm/AI, auto-CIWS, explosive shells, bombs & torpedoes
│   ├── renderer.js          # Alpine sky, terrain, airbases, sprites & world avionics reticles
│   ├── seaRenderer.js       # Ocean, deep water, CVN-76 carrier, warships, CCIP/ballistic HUD
│   ├── hud.js               # Dynamic Air/Sea Hangar cards, CRT radar/RWR & flight/ship HUD
│   ├── input.js             # Keyboard, mouse-aim, touch & Air/Sea control dispatch
│   └── main.js              # Animation loop & bootstrap
├── prototypes/              # Archived original single-file HTML prototypes
├── scripts/serve.py         # Local Python no-cache HTTP dev server
├── tests/test_game.py       # Static, HTTP server, Air & Sea headless simulation tests
└── requirements-dev.txt     # Local Python dev dependencies (dulwich)
```

## Local Setup & Testing

### 1. First-Time Setup (Fresh Clone)

Requires **Python 3.9+** and **Node.js 20+** (for syntax and headless module tests):

```bash
python3 -m venv .venv
.venv/bin/pip install -r requirements-dev.txt
```

### 2. Run Automated Tests

```bash
.venv/bin/python -m unittest discover -s tests -v
```

### 3. Run Local Dev Server

```bash
# Default: http://127.0.0.1:8000 (redirects / -> /index.html)
.venv/bin/python scripts/serve.py

# Custom host, port, or default entry file
.venv/bin/python scripts/serve.py --host 0.0.0.0 --port 8080
.venv/bin/python scripts/serve.py --entry "prototypes/bit_thunder_classic_2d_pixel_radar_missile_dogfight_(v2).html"
```

When the server starts, it prints direct URLs for the active modular build (`index.html`) and every archived file in `prototypes/`. All responses disable browser caching (`Cache-Control: no-store`) so edits appear immediately on reload.

## In-Game Controls

### Air Combat & Carrier Bomber Mode
| Key / Input | Action |
| --- | --- |
| `↑` / `↓` or `W` / `S` | Throttle & 110% WEP Afterburner |
| `←` / `→` or `A` / `D` | Pitch / 360° Loop (Classic KB steering) |
| `M` | Toggle Steering (`Classic KB` vs `Mouse-Aim`) |
| `Space` (or Left Click in Mouse-Aim) | Fire Cannon |
| `R` | Acquire / Cycle Radar STT Lock (targets planes & enemy ships) |
| `V` | Cycle Radar Mode (`SRC` / `ACM` / `PD` / `OFF`) |
| `/` or `[` / `]` | Cycle Radar Range (`4 km` / `8 km` / `16 km`) |
| `Q` | Swap Active Weapon (`IR` / `SARH`, or `HE BOMBS` / `IR` on bombers) |
| `X` (`B` direct bomb, `Z` IR, `E` SARH) | Drop Naval Bomb (Bomber) / Fire Missile (Fighter) |
| `F` | Deploy Flares & Chaff |
| `C` | Eject Parachute (`Enter` quick-ferry to Barn / SAR rescue to Carrier) |
| `H` / `Esc` | Toggle Manual (pauses game) / Return to Hangar Menu |

### Sea Mode — Ship PvP & Naval Academy
| Key / Input | Action |
| --- | --- |
| `←` / `→` or `A` / `D` | Warship Helm (Port / Starboard Propulsion) |
| `↑` / `↓` or `W` / `S` | Main Explosive Cannon Elevation (or use Mouse-Aim `[M]`) |
| `Space` (or Left Click in Mouse-Aim) | Fire Next-Gen Heavy Explosive Cannon |
| `G` (hold) | Fire Rotary Gatling CIWS (shreds close ships & intercepts missiles) |
| `R` | Acquire / Cycle Naval Radar STT Lock |
| `V` / `/` | Cycle Radar Mode (`SRC`/`ACM`/`PD`/`OFF`) / Range (`4`/`8`/`16 km`) |
| `Q` | Swap Secondary Weapon (`ASM-84 Missile` / `MK-48 Torpedo`) |
| `X` (`E` direct ASM, `Z` direct Torpedo) | Launch Anti-Ship Missile or Underwater Torpedo |
| `F` | Deploy Aerial Chaff & Underwater Nixie Torpedo Decoy |

## Git & SDLC Workflow

- Follow **Conventional Commits** (`feat:`, `fix:`, `refactor:`, `test:`, `chore:`, `docs:`) with small, atomic commits.
- Keep original prototype builds untouched under `prototypes/`; develop active gameplay under `index.html`, `styles/`, and `src/`.
- Run `.venv/bin/python -m unittest discover -s tests -v` before every commit.
- `.git/` is a standard Git repository on branch `main`:
  - Install native Git on Rocky Linux anytime with `sudo dnf install -y git` and use `git status`, `git log`, `git diff`, etc.
  - Without system `git`, use Dulwich from `.venv`:
    ```bash
    .venv/bin/dulwich status
    .venv/bin/dulwich log --name-status
    ```
