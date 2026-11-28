# BIT THUNDER

Classic 2D pixel-art **Air, Sea & Ground** combat game featuring radar & heat-seeking dogfights, carrier & ground bomber strikes, next-gen naval warship PvP with manual Emergency C-RAM, and rough-terrain armored tank combat with predictive ballistic radar — built with HTML5 Canvas, Web Audio synthesis, and native ES modules.

## Theaters & Game Modes

Switch seamlessly between **✈ AIR**, **⚓ SEA**, and **🛡 GROUND** in the top Hangar bar:

- **✈ AIR Theater** (4 Pixel Fighters: `F-86B SABRE`, `MiG-21P FISHBED`, `F-4E PHANTOM II`, `F-14T TOMCAT`):
  - `4v4 SQUADRON`, `FREE-FOR-ALL`, `⚡ OVERPOWERED` (player-only OP), `1v1 ACE DUEL`, `ENDLESS WAVES`, `RADAR ACADEMY` (4-step tutorial).
- **⚓ SEA Theater**:
  - **Carrier Bomber Mode** (4 Carrier Bombers: `A-6B INTRUDER`, `SBD-X DIVE BOMBER`, `A-7E CORSAIR II`, `F/A-18B STRIKE`):
    - Rebalanced for smooth bombing runs: live **CCIP Bomb Sight** with splash radius ring & `✓ DROP NOW!` lock cue, **Flares/Chaff (`[F]`)** against enemy SAMs/AA, forgiving landing & fast rearm/repair on your **Blue Aircraft Carrier (`CVN-76`)**, and parachute **ejection (`[C]`)** with SAR rescue back to the carrier.
  - **Ship PvP & Naval Academy** (4 Playable Warships: `DDG-51 ARLEIGH`, `CGN-90 KRAKEN`, `FFG-77 VIPER`, `BBG-01 TITAN`):
    - `4v4 FLEET BATTLE`, `1v1 NAVAL DUEL`, `NAVAL FREE-FOR-ALL`, `⚡ SEA OVERPOWERED` (player-only OP), and `NAVAL ACADEMY` (4-step interactive ship tutorial).
    - Full naval arsenal: **Next-Gen Heavy Explosive Cannons** with **Predictive Radar Fire-Control (`AIM EL XX°` + moving-target lead pipper)**, **Manual Emergency C-RAM (`[T]`)** (20 ammo, strictly captain-activated, uses **4 ammo per intercepted missile** for up to 5 emergency saves), **Gatling CIWS (`[G]`)**, **VLS Anti-Ship Missiles (`ASM-84`)**, **Underwater Acoustic Torpedoes (`MK-48`)**, **CRT Radar + RWR**, and **Chaff / Nixie Decoys (`[F]`)**.
- **🛡 GROUND Theater**:
  - **2 Ground Plane Strike Modes** (both include **Flares/Chaff (`[F]`)**, CCIP bomb sight, Blue Airbase runway repair/rearm & `[C]` ejection):
    - `CONVOY STRIKE`: Bomb rolling enemy supply convoy waves while fighting off airborne fighter escorts and convoy AAA gun trucks.
    - `BASE BOMBING`: Destroy 5 fortified Red Military Base structures (Command HQ, Fuel Depot, Bunkers, Airbase Radar) defended by **Anti-Air SAM Missile Launchers** and **Anti-Air Flak Guns (AAA)**.
  - **Tank Combat & Tank Academy on Rough Terrain** (4 Playable Pixel Tanks: `M1A2 ABRAMS`, `T-90M PRORYV`, `LEO-2A7V`, `M3A4 BRADLEY`):
    - `4v4 TANK BATTLE`, `1v1 TANK DUEL`, `TANK FREE-FOR-ALL` (∞ lives), `⚡ TANK OVERPOWERED` (player-only OP), and `TANK ACADEMY` (4-step interactive tank tutorial).
    - Rough multi-ridge battlefield terrain with slope physics, **Explosive Main Cannons** paired with **Predictive Radar Fire-Control** (computes moving target speed/direction, `AIM EL XX°`, and automatically switches to high-angle arcs over hills), **Coaxial MG (`[G]`)**, **1–2 Top-Attack Anti-Tank Guided Missiles (`ATGM`, `[X]`/`[E]`)**, **Battlefield Radar + RWR**, and **IR Flares / Thermal Smoke (`[F]`)**.

## Project Structure

```text
bit-thunder/
├── index.html               # Active entrypoint, 3-way Air/Sea/Ground switch & HUD markup
├── styles/main.css          # Retro pixel bezel, CRT scanlines, animations
├── src/                     # Modular ES2020 game engine (Air, Sea & Ground)
│   ├── constants.js         # World scale, alpine terrain, air fighters, math utils
│   ├── seaConstants.js      # Sea surface, Blue Carrier CVN-76, 4 warships & 4 carrier bombers
│   ├── groundConstants.js   # Rough multi-ridge ground terrain, Blue/Red bases & 4 tanks
│   ├── ballistics.js        # Predictive Radar Fire-Control solver (Ships & Tanks, over-ridge arcs)
│   ├── audio.js             # Safari/WebKit-hardened Web Audio synthesizer
│   ├── sprites.js           # Offscreen pixel-art compiler (fighters, bombers, warships, tanks)
│   ├── state.js             # Shared runtime state, entity pools, canvas helpers
│   ├── entities.js          # Aircraft & bomber factory + cockpit mode switches
│   ├── seaEntities.js       # Warship factory, ship radar/RWR, C-RAM toggle, naval weapons
│   ├── groundEntities.js    # Tank & ground target factories, tank radar/RWR, ATGM/HE/flares
│   ├── avionics.js          # SRC/ACM/PD radar, clutter/notch, STT, IR seeker, RWR
│   ├── weapons.js           # Air cannon, AIM-9P IR, AIM-7B SARH, bombs, flares/chaff, ejection
│   ├── combat.js            # Air damage, scoring, win conditions, Radar Academy
│   ├── seaCombat.js         # Naval damage, fleet waves, Sea modes & 4-step Naval Academy
│   ├── groundCombat.js      # Tank/target damage, Convoy/Base strikes, Tank modes & Tank Academy
│   ├── scenarios.js         # 3-way Air/Sea/Ground theater switcher & Air spawn managers
│   ├── ai.js                # Air tactical dogfight, BVR, and evasion AI
│   ├── physics.js           # Aerodynamics, runway/carrier rearm, pilots, IR/SARH/ASM/SAM/ATGM
│   ├── seaPhysics.js        # Warship helm/AI, manual Emergency C-RAM, explosive shells & torpedoes
│   ├── groundPhysics.js     # Rough-terrain tank physics/AI, convoy/base SAM+AAA, shells & bombs
│   ├── renderer.js          # Alpine sky, terrain, airbases, sprites & world avionics reticles
│   ├── seaRenderer.js       # Ocean, CVN-76 carrier, warships, CCIP & Ship Predictive FCC HUD
│   ├── groundRenderer.js    # Rough terrain, Red Base, convoys, slope-tilted tanks & Tank FCC HUD
│   ├── hud.js               # Dynamic Air/Sea/Ground Hangar cards, CRT radar/RWR & HUD
│   ├── input.js             # Keyboard, mouse-aim, touch & Air/Sea/Ground control dispatch
│   └── main.js              # Animation loop & bootstrap
├── prototypes/              # Archived original single-file HTML prototypes
├── scripts/serve.py         # Local Python no-cache HTTP dev server
├── tests/test_game.py       # Static, HTTP server, Air, Sea & Ground headless simulation tests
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

### Air Combat, Carrier Bomber & Ground Strike Modes (Convoy Strike / Base Bombing)
| Key / Input | Action |
| --- | --- |
| `↑` / `↓` or `W` / `S` | Throttle & 110% WEP Afterburner |
| `←` / `→` or `A` / `D` | Pitch / 360° Loop (Classic KB steering) |
| `M` | Toggle Steering (`Classic KB` vs `Mouse-Aim`) |
| `Space` (or Left Click in Mouse-Aim) | Fire Cannon |
| `R` | Acquire / Cycle Radar STT Lock (planes, enemy ships, convoy/base targets) |
| `V` | Cycle Radar Mode (`SRC` / `ACM` / `PD` / `OFF`) |
| `/` or `[` / `]` | Cycle Radar Range (`4 km` / `8 km` / `16 km`) |
| `Q` | Swap Active Weapon (`IR` / `SARH`, or `HE BOMBS` / `IR` on bombers) |
| `X` (`B` direct bomb, `Z` IR, `E` SARH) | Drop Strike/Naval Bomb or Fire Missile |
| `F` | Deploy Flares & Chaff (decoys enemy IR & SAM missiles) |
| `C` | Eject Parachute (`Enter` quick-ferry to Barn / SAR rescue to Carrier) |
| `H` / `Esc` | Toggle Manual (pauses game) / Return to Hangar Menu |

### Sea Mode — Ship PvP & Naval Academy
| Key / Input | Action |
| --- | --- |
| `←` / `→` or `A` / `D` | Warship Helm (Port / Starboard Propulsion) |
| `↑` / `↓` or `W` / `S` | Main Explosive Cannon Elevation (follow radar `AIM EL XX°`, or Mouse `[M]`) |
| `Space` (or Left Click in Mouse-Aim) | Fire Next-Gen Heavy Explosive Cannon |
| `G` (hold) | Fire Rotary Gatling CIWS (shreds close ships & intercepts missiles) |
| `T` | **Toggle Emergency C-RAM ON/OFF** (20 ammo total, 4 ammo per missile intercept — emergency only!) |
| `R` | Acquire / Cycle Naval Radar STT Lock (enables Predictive Ballistic Fire-Control) |
| `V` / `/` | Cycle Radar Mode (`SRC`/`ACM`/`PD`/`OFF`) / Range (`4`/`8`/`16 km`) |
| `Q` | Swap Secondary Weapon (`ASM-84 Missile` / `MK-48 Torpedo`) |
| `X` (`E` direct ASM, `Z` direct Torpedo) | Launch Anti-Ship Missile or Underwater Torpedo |
| `F` | Deploy Aerial Chaff & Underwater Nixie Torpedo Decoy |

### Ground Mode — Tank Combat & Tank Academy
| Key / Input | Action |
| --- | --- |
| `←` / `→` or `A` / `D` | Drive Tank Forward / Reverse Across Rough Terrain |
| `↑` / `↓` or `W` / `S` | Main Cannon Elevation (match radar `AIM EL XX°`, or Mouse `[M]`) |
| `Space` (or Left Click in Mouse-Aim) | Fire Explosive Main Tank Shell (HE) |
| `G` (hold) | Fire Coaxial Machine Gun |
| `R` | Acquire / Cycle Tank Radar Lock (computes moving target lead & `AIM EL XX°`, including over hills!) |
| `V` / `/` | Cycle Radar Mode (`SRC`/`ACM`/`PD`/`OFF`) / Range (`4`/`8`/`16 km`) |
| `X` (or `E`) | Launch Top-Attack Anti-Tank Guided Missile (`ATGM`, 1–2 per tank) |
| `F` | Deploy IR Flares & Thermal Smoke (decoys inbound ATGMs & breaks radar locks) |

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
