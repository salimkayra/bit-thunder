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

```bash
# Activate the local Python virtual environment (or invoke .venv/bin/python directly)
source .venv/bin/activate

# Run the full automated test suite
.venv/bin/python -m unittest discover -s tests -v

# Start the local dev server (defaults to http://127.0.0.1:8000 -> /index.html)
.venv/bin/python scripts/serve.py
```

## Git & SDLC Workflow

- Follow **Conventional Commits** (`feat:`, `fix:`, `refactor:`, `test:`, `chore:`, `docs:`) with small, atomic commits.
- Keep original prototype builds untouched under `prototypes/`; develop active gameplay under `index.html`, `styles/`, and `src/`.
- Run `.venv/bin/python -m unittest discover -s tests -v` before every commit.
- Note: `.git/` is a standard Git repository on branch `main`. If system `git` is not yet installed on Rocky Linux, run `sudo dnf install -y git` (or use `.venv/bin/dulwich` in the meantime).
