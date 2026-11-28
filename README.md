# BIT THUNDER

Classic 2D pixel-art radar & missile dogfight flight game built with HTML5 Canvas, Web Audio synthesis, and native ES modules.

## Project Structure

```text
bit-thunder/
├── index.html               # Active Version 2+ entrypoint & HUD markup
├── styles/main.css          # Retro pixel bezel, CRT scanlines, animations
├── src/                     # Modular ES2020 game engine (Version 2+)
│   ├── constants.js         # World scale, terrain heightmap, aircraft specs, math utils
│   ├── audio.js             # Safari/WebKit-hardened Web Audio synthesizer
│   ├── sprites.js           # Offscreen pixel-art sprite compiler & clouds
│   ├── state.js             # Shared runtime state, entity pools, canvas helpers
│   ├── entities.js          # Aircraft factory & cockpit mode switches
│   ├── avionics.js          # SRC/ACM/PD radar, clutter/notch, STT, IR seeker, RWR
│   ├── weapons.js           # Cannon, AIM-9P IR, AIM-7B SARH, countermeasures, ejection
│   ├── combat.js            # Damage model, scoring, win conditions, Radar Academy
│   ├── scenarios.js         # Mode setup & squadron spawn managers
│   ├── ai.js                # Tactical dogfight, BVR, and evasion AI
│   ├── physics.js           # 2D aerodynamics, runway repair, pilots, P-N missiles
│   ├── renderer.js          # Sky, terrain, airbases, sprites, avionics reticles
│   ├── hud.js               # CRT radar/RWR scopes, flight telemetry, damage doll
│   ├── input.js             # Keyboard, mouse-aim, and touch bindings
│   └── main.js              # Animation loop & bootstrap
├── prototypes/              # Archived original single-file HTML prototypes
├── scripts/serve.py         # Local Python no-cache HTTP dev server
├── tests/test_game.py       # Static, HTTP server, and headless simulation tests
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

| Key / Input | Action |
| --- | --- |
| `↑` / `↓` or `W` / `S` | Throttle & 110% WEP Afterburner |
| `←` / `→` or `A` / `D` | Pitch / 360° Loop (Classic KB steering) |
| `M` | Toggle Steering (`Classic KB` vs `Mouse-Aim`) |
| `Space` (or Left Click in Mouse-Aim) | Fire Cannon |
| `R` | Acquire / Cycle Radar STT Lock |
| `V` | Cycle Radar Mode (`SRC` / `ACM` / `PD` / `OFF`) |
| `/` or `[` / `]` | Cycle Radar Range (`4 km` / `8 km` / `16 km`) |
| `Q` | Swap Active Missile (`AIM-9P IR` / `AIM-7B SARH`) |
| `X` | Fire Active Missile (`Z` direct IR, `E` direct SARH) |
| `F` | Deploy Flares & Chaff |
| `C` | Eject Parachute (`Enter` quick-ferry to Barn on ground) |
| `H` | Toggle Pilot & Radar Manual (pauses game) |
| `Esc` | Close Manual or Return to Hangar Menu |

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
