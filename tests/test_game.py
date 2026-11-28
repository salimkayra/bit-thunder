"""Automated static, HTTP server, ES module, and headless simulation tests for Bit Thunder."""

from __future__ import annotations

import json
import pathlib
import re
import subprocess
import tempfile
import threading
import unittest
import urllib.parse
import urllib.request

from scripts.serve import create_server

PROJECT_ROOT = pathlib.Path(__file__).resolve().parent.parent
PROTOTYPES_DIR = PROJECT_ROOT / "prototypes"
SRC_DIR = PROJECT_ROOT / "src"
INDEX_HTML = PROJECT_ROOT / "index.html"
MAIN_CSS = PROJECT_ROOT / "styles" / "main.css"
V2_PROTOTYPE = PROTOTYPES_DIR / "bit_thunder_classic_2d_pixel_radar_missile_dogfight_(v2).html"
ALL_PROTOTYPES = sorted(PROTOTYPES_DIR.glob("*.html"))
ALL_SRC_MODULES = sorted(SRC_DIR.glob("*.js"))


def extract_inline_script(html_path: pathlib.Path) -> tuple[str, str]:
    text = html_path.read_text(encoding="utf-8")
    match = re.search(r"<script>\s*(.*?)\s*</script>", text, re.S)
    if not match:
        raise AssertionError(f"No inline <script> block found in {html_path.name}")
    html_part = text[: match.start()]
    return html_part, match.group(1)


class TestStaticIntegrity(unittest.TestCase):
    def test_prototypes_and_modular_files_exist(self) -> None:
        self.assertGreaterEqual(len(ALL_PROTOTYPES), 3)
        self.assertTrue(V2_PROTOTYPE.exists())
        self.assertTrue(INDEX_HTML.exists())
        self.assertTrue(MAIN_CSS.exists())
        self.assertGreaterEqual(len(ALL_SRC_MODULES), 10)

    def test_javascript_syntax_with_node(self) -> None:
        for html_path in ALL_PROTOTYPES:
            with self.subTest(file=html_path.name):
                _, js = extract_inline_script(html_path)
                with tempfile.NamedTemporaryFile("w", suffix=".js", encoding="utf-8", delete=True) as tf:
                    tf.write(js)
                    tf.flush()
                    res = subprocess.run(
                        ["node", "--check", tf.name],
                        capture_output=True,
                        text=True,
                        check=False,
                    )
                self.assertEqual(res.returncode, 0, msg=f"Syntax error in {html_path.name}: {res.stderr}")

        for mod_path in ALL_SRC_MODULES:
            with self.subTest(module=mod_path.name):
                res = subprocess.run(
                    ["node", "--check", str(mod_path)],
                    capture_output=True,
                    text=True,
                    check=False,
                )
                self.assertEqual(res.returncode, 0, msg=f"Syntax error in {mod_path.name}: {res.stderr}")

    def test_dom_ids_exist_for_all_lookups(self) -> None:
        for html_path in ALL_PROTOTYPES:
            with self.subTest(file=html_path.name):
                html_part, js = extract_inline_script(html_path)
                html_ids = set(re.findall(r"""id=["']([^"']+)["']""", html_part))
                js_ids = set(re.findall(r"""getElementById\(\s*["']([^"']+)["']\s*\)""", js))
                missing = sorted(js_ids - html_ids)
                self.assertEqual(missing, [], msg=f"Missing DOM IDs in {html_path.name}: {missing}")

        index_html = INDEX_HTML.read_text(encoding="utf-8")
        index_ids = set(re.findall(r"""id=["']([^"']+)["']""", index_html))
        all_src_js = "\n".join(p.read_text(encoding="utf-8") for p in ALL_SRC_MODULES)
        src_ids = set(re.findall(r"""getElementById\(\s*["']([^"']+)["']\s*\)""", all_src_js))
        self.assertEqual(sorted(src_ids - index_ids), [], msg="Missing DOM IDs in modular index.html")

    def test_modular_sprites_and_modes_consistent(self) -> None:
        index_html = INDEX_HTML.read_text(encoding="utf-8")
        constants_js = (SRC_DIR / "constants.js").read_text(encoding="utf-8")
        sea_constants_js = (SRC_DIR / "seaConstants.js").read_text(encoding="utf-8")
        hud_js = (SRC_DIR / "hud.js").read_text(encoding="utf-8")
        all_src_js = "\n".join(p.read_text(encoding="utf-8") for p in ALL_SRC_MODULES)

        arts = re.findall(r"id:\s*'(\w+)'.*?art:\s*\[(.*?)\]", constants_js, re.S)
        self.assertEqual(len(arts), 4)
        valid_chars = set(".OBLDCGYN")
        for aircraft_id, block in arts:
            rows = re.findall(r"'([^']+)'", block)
            self.assertEqual(len(rows), 10, msg=f"{aircraft_id} height mismatch")
            self.assertEqual({len(r) for r in rows}, {24}, msg=f"{aircraft_id} row width mismatch")
            unknown = set("".join(rows)) - valid_chars
            self.assertEqual(unknown, set(), msg=f"{aircraft_id} unknown sprite pixels: {unknown}")

        # Verify 4 Warships (14x36) and 4 Carrier Bombers (10x24) in seaConstants.js
        sea_arts = re.findall(r"id:\s*'(\w+)'.*?art:\s*\[(.*?)\]", sea_constants_js, re.S)
        self.assertEqual(len(sea_arts), 8)
        ship_chars = set(".OBLDSWYR")
        for vessel_id, block in sea_arts[:4]:
            rows = re.findall(r"'([^']+)'", block)
            self.assertEqual(len(rows), 14, msg=f"Ship {vessel_id} height mismatch")
            self.assertEqual({len(r) for r in rows}, {36}, msg=f"Ship {vessel_id} width mismatch")
            self.assertEqual(set("".join(rows)) - ship_chars, set(), msg=f"Ship {vessel_id} unknown pixels")
        for bomber_id, block in sea_arts[4:]:
            rows = re.findall(r"'([^']+)'", block)
            self.assertEqual(len(rows), 10, msg=f"Bomber {bomber_id} height mismatch")
            self.assertEqual({len(r) for r in rows}, {24}, msg=f"Bomber {bomber_id} width mismatch")
            self.assertEqual(set("".join(rows)) - valid_chars, set(), msg=f"Bomber {bomber_id} unknown pixels")

        # Verify 4 Tanks (12x28) in groundConstants.js
        ground_constants_js = (SRC_DIR / "groundConstants.js").read_text(encoding="utf-8")
        tank_arts = re.findall(r"id:\s*'(\w+)'.*?art:\s*\[(.*?)\]", ground_constants_js, re.S)
        self.assertEqual(len(tank_arts), 4)
        tank_chars = set(".OBLDTWYR")
        for tank_id, block in tank_arts:
            rows = re.findall(r"'([^']+)'", block)
            self.assertEqual(len(rows), 12, msg=f"Tank {tank_id} height mismatch")
            self.assertEqual({len(r) for r in rows}, {28}, msg=f"Tank {tank_id} width mismatch")
            self.assertEqual(set("".join(rows)) - tank_chars, set(), msg=f"Tank {tank_id} unknown pixels")

        html_modes = set(re.findall(r'data-mode="([^"]+)"', index_html))
        hud_modes = set(re.findall(r"\{\s*id:\s*'([^']+)',\s*title:", hud_js))
        js_modes = set(re.findall(r"selectedMode\s*===\s*'([^']+)'", all_src_js))
        self.assertTrue(html_modes.issubset(hud_modes))
        self.assertEqual(hud_modes, js_modes)


class TestLocalDevServer(unittest.TestCase):
    def setUp(self) -> None:
        self.server = create_server(host="127.0.0.1", port=0, quiet=True)
        self.port = self.server.server_address[1]
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()

    def tearDown(self) -> None:
        self.server.shutdown()
        self.server.server_close()
        self.thread.join(timeout=2)

    def test_root_redirects_to_modular_index_with_no_cache(self) -> None:
        url = f"http://127.0.0.1:{self.port}/"
        with urllib.request.urlopen(url, timeout=3) as resp:
            body = resp.read()
            self.assertEqual(resp.status, 200)
            self.assertTrue(resp.url.endswith("/index.html"))
            self.assertIn("text/html", resp.headers.get("Content-Type", ""))
            self.assertIn("no-store", resp.headers.get("Cache-Control", ""))
            self.assertIn(b'src="./src/main.js"', body)

    def test_static_assets_and_modules_served(self) -> None:
        for rel, expected_mime in [
            ("styles/main.css", "text/css"),
            ("src/main.js", "javascript"),
            ("src/constants.js", "javascript"),
        ]:
            with self.subTest(asset=rel):
                url = f"http://127.0.0.1:{self.port}/{rel}"
                with urllib.request.urlopen(url, timeout=3) as resp:
                    self.assertEqual(resp.status, 200)
                    self.assertIn(expected_mime, resp.headers.get("Content-Type", "").lower())

    def test_all_prototypes_served(self) -> None:
        for html_path in ALL_PROTOTYPES:
            with self.subTest(file=html_path.name):
                rel = html_path.relative_to(PROJECT_ROOT).as_posix()
                url = f"http://127.0.0.1:{self.port}/{urllib.parse.quote(rel)}"
                with urllib.request.urlopen(url, timeout=3) as resp:
                    self.assertEqual(resp.status, 200)
                    self.assertEqual(len(resp.read()), html_path.stat().st_size)


def run_node_module_test(script_body: str) -> dict:
    """Execute an ES module test snippet in Node with minimal DOM stubs."""
    index_html = INDEX_HTML.read_text(encoding="utf-8")
    html_ids = sorted(set(re.findall(r"""id=["']([^"']+)["']""", index_html)))

    harness = f"""
import {{ pathToFileURL }} from 'node:url';

const htmlIds = {json.dumps(html_ids)};

function makeCtx2d() {{
  return {{
    calls: [],
    imageSmoothingEnabled: true,
    webkitImageSmoothingEnabled: true,
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    globalAlpha: 1,
    font: '',
    textAlign: 'left',
    textBaseline: 'alphabetic',
    save() {{}}, restore() {{}}, translate() {{}}, rotate() {{}}, scale() {{}},
    beginPath() {{}}, closePath() {{}}, moveTo() {{}}, lineTo() {{}}, arc() {{}},
    fill() {{}}, stroke() {{}}, fillRect() {{}}, strokeRect() {{}}, clearRect() {{}},
    fillText(txt, x, y) {{ this.calls.push(['fillText', txt, x, y]); }},
    drawImage() {{}},
    setLineDash(dash) {{ this.calls.push(['setLineDash', dash]); }},
    createLinearGradient() {{ return {{ addColorStop() {{}} }}; }},
  }};
}}

function makeEl(id = '', tag = 'div') {{
  const classes = new Set();
  const children = [];
  const listeners = {{}};
  const ctx2d = makeCtx2d();
  const el = {{
    id,
    tagName: tag.toUpperCase(),
    width: 1280,
    height: 720,
    dataset: {{}},
    style: {{}},
    textContent: '',
    innerHTML: '',
    className: '',
    children,
    parentNode: null,
    get firstElementChild() {{ return children[0] || makeEl('child'); }},
    classList: {{
      add(...cs) {{ cs.forEach((c) => classes.add(c)); }},
      remove(...cs) {{ cs.forEach((c) => classes.delete(c)); }},
      contains(c) {{ return classes.has(c); }},
    }},
    appendChild(child) {{ child.parentNode = el; children.push(child); return child; }},
    removeChild(child) {{ const idx = children.indexOf(child); if (idx >= 0) children.splice(idx, 1); }},
    addEventListener(ev, fn) {{ (listeners[ev] = listeners[ev] || []).push(fn); }},
    setAttribute() {{}},
    getContext() {{ return ctx2d; }},
    _listeners: listeners,
    _ctx2d: ctx2d,
  }};
  return el;
}}

const elements = new Map();
for (const id of htmlIds) {{
  elements.set(id, makeEl(id, id.includes('canvas') ? 'canvas' : 'div'));
}}
for (const parentId of ['radar-stt-strip', 'row-ir', 'row-sarh']) {{
  if (elements.has(parentId)) {{
    elements.get(parentId).appendChild(makeEl(parentId + '-child', 'span'));
  }}
}}
for (const hiddenId of ['help-modal', 'flight-hud', 'gameover-modal', 'hud-alert-banner', 'academy-banner', 'touch-ui']) {{
  if (elements.has(hiddenId)) {{
    elements.get(hiddenId).classList.add('hidden');
  }}
}}
const modePills = ['dogfight', 'ffa', 'overpowered', 'duel', 'survival', 'academy'].map((m) => {{
  const b = makeEl('mode-' + m, 'button');
  b.dataset.mode = m;
  return b;
}});

globalThis.requestAnimationFrame = () => 1;
if (typeof globalThis.navigator === 'undefined') {{
  globalThis.navigator = {{ maxTouchPoints: 0 }};
}}
globalThis.document = {{
  readyState: 'loading',
  documentElement: {{ clientWidth: 1280, clientHeight: 720 }},
  getElementById(id) {{
    if (!elements.has(id)) throw new Error('Missing element: ' + id);
    return elements.get(id);
  }},
  createElement(tag) {{ return makeEl('', tag); }},
  querySelectorAll(sel) {{
    if (sel === '#mode-grid .mode-pill') return modePills;
    return [];
  }},
}};
globalThis.window = {{
  innerWidth: 1280,
  innerHeight: 720,
  visualViewport: null,
  AudioContext: null,
  webkitAudioContext: null,
  addEventListener() {{}},
}};

const mod = (rel) => import(pathToFileURL({json.dumps(str(PROJECT_ROOT))} + '/' + rel).href);
{script_body}
"""
    res = subprocess.run(
        ["node", "--input-type=module", "-e", harness],
        capture_output=True,
        text=True,
        check=False,
    )
    if res.returncode != 0:
        raise AssertionError(f"Node module test failed (rc={res.returncode}):\n{res.stderr}")
    return json.loads(res.stdout.strip())


class TestModularSimulation(unittest.TestCase):
    def test_modular_v2_boots_and_simulates_all_modes(self) -> None:
        summary = run_node_module_test(
            """
const { initGame, stepFrame } = await mod('src/main.js');
const { state } = await mod('src/state.js');
const { startMission } = await mod('src/scenarios.js');

initGame();
for (let f = 0; f < 20; f++) stepFrame(0.016);

const summary = { menuPlanes: state.planes.length };
for (const mode of ['dogfight', 'ffa', 'overpowered', 'duel', 'survival', 'academy']) {
  state.selectedMode = mode;
  startMission();
  for (let f = 0; f < 60; f++) stepFrame(0.016);
  summary[mode] = {
    gameState: state.gameState,
    planeCount: state.planes.length,
    aliveCount: state.planes.filter((p) => p.alive).length,
    playerAlive: Boolean(state.playerPlane && state.playerPlane.alive),
    playerOp: Boolean(state.playerPlane && state.playerPlane.isOverpowered),
    aiOpCount: state.planes.filter((p) => !p.isPlayer && p.isOverpowered).length,
    nanPositions: state.planes.filter((p) => Number.isNaN(p.x) || Number.isNaN(p.y)).length,
  };
}
console.log(JSON.stringify(summary));
"""
        )
        self.assertGreaterEqual(summary["menuPlanes"], 8)
        for mode in ("dogfight", "ffa", "overpowered", "duel", "survival", "academy"):
            with self.subTest(mode=mode):
                info = summary[mode]
                self.assertEqual(info["nanPositions"], 0)
                self.assertEqual(info["aiOpCount"], 0, msg="AI must never be OP")
                if mode == "overpowered":
                    self.assertTrue(info["playerOp"])
                else:
                    self.assertFalse(info["playerOp"])

    def test_terrain_symmetry_and_radar_clutter_logic(self) -> None:
        result = run_node_module_test(
            """
const { WORLD_W, BASE_Y, terrainHeights, hasLineOfSight } = await mod('src/constants.js');
const { createPlane } = await mod('src/entities.js');
const { evaluateRadarDetection } = await mod('src/avionics.js');
const { state, resetEntities } = await mod('src/state.js');

let maxAsym = 0;
for (let x = 0; x <= WORLD_W; x += 25) {
  maxAsym = Math.max(maxAsym, Math.abs(terrainHeights[x] - terrainHeights[WORLD_W - x]));
}

resetEntities();
state.selectedMode = 'dogfight';
const scanner = createPlane({ defId: 'mig21', team: 'blue', isPlayer: true, x: 4000, y: BASE_Y - 1200, angle: 0.25, airborne: true });
const lowTarget = createPlane({ defId: 'sabre', team: 'red', x: 5200, y: BASE_Y - 80, angle: Math.PI, airborne: true });
// Ensure clear LOS above valley
scanner.x = 6800; scanner.y = BASE_Y - 900; scanner.angle = 0.35;
lowTarget.x = 7600; lowTarget.y = BASE_Y - 40; lowTarget.vx = -350; lowTarget.vy = 0;

scanner.radarModeIdx = 0; // SRC
const srcRes = evaluateRadarDetection(scanner, lowTarget);
scanner.radarModeIdx = 2; // PD
const pdRes = evaluateRadarDetection(scanner, lowTarget);

console.log(JSON.stringify({ maxAsym, srcRes, pdRes, losClear: hasLineOfSight(6800, BASE_Y - 900, 7600, BASE_Y - 40) }));
"""
        )
        self.assertEqual(result["maxAsym"], 0)
        self.assertTrue(result["losClear"])
        self.assertFalse(result["srcRes"]["detected"])
        self.assertEqual(result["srcRes"]["reason"], "CLUTTER")
        self.assertTrue(result["pdRes"]["detected"])

    def test_destroyed_planes_are_pruned_from_pool(self) -> None:
        result = run_node_module_test(
            """
const { state, resetEntities } = await mod('src/state.js');
const { createPlane } = await mod('src/entities.js');
const { destroyPlane } = await mod('src/combat.js');
const { updatePlanes } = await mod('src/physics.js');

resetEntities();
state.gameState = 'PLAYING';
state.selectedMode = 'dogfight';
const p1 = createPlane({ defId: 'sabre', team: 'blue', isPlayer: true, x: 3000, y: 2000, airborne: true });
const p2 = createPlane({ defId: 'mig21', team: 'red', x: 5000, y: 2000, airborne: true });
const beforeCount = state.planes.length;
destroyPlane(p2, p1, 'CANNON');
updatePlanes(0.016);
console.log(JSON.stringify({ beforeCount, afterCount: state.planes.length, remainingIds: state.planes.map((p) => p.id) }));
"""
        )
        self.assertEqual(result["beforeCount"], 2)
        self.assertEqual(result["afterCount"], 1)

    def test_academy_lesson_1_respawns_drone_if_destroyed_early(self) -> None:
        result = run_node_module_test(
            """
const scheduled = [];
globalThis.setTimeout = (fn, ms) => { scheduled.push({ fn, ms }); return scheduled.length; };

const { state } = await mod('src/state.js');
const { startMission } = await mod('src/scenarios.js');
const { destroyPlane } = await mod('src/combat.js');

state.selectedMode = 'academy';
startMission();
const drone = state.planes.find((p) => p.team === 'red' && p.alive);
destroyPlane(drone, state.playerPlane, 'CANNON');
const timerCount = scheduled.length;
scheduled.forEach((t) => t.fn());
const respawnedDrone = state.planes.find((p) => p.team === 'red' && p.alive);
console.log(JSON.stringify({
  step: state.match.academyStep,
  timerCount,
  respawned: Boolean(respawnedDrone),
  callsign: respawnedDrone ? respawnedDrone.callsign : null,
}));
"""
        )
        self.assertEqual(result["step"], 1)
        self.assertGreaterEqual(result["timerCount"], 1)
        self.assertTrue(result["respawned"])
        self.assertEqual(result["callsign"], "DRONE-1")

    def test_world_avionics_reticles_restored(self) -> None:
        result = run_node_module_test(
            """
const { state, initCanvases, resetEntities } = await mod('src/state.js');
const { createPlane } = await mod('src/entities.js');
const { drawWorldAvionicsReticles } = await mod('src/renderer.js');

initCanvases();
resetEntities();
state.gameState = 'PLAYING';
state.selectedMode = 'dogfight';
const player = createPlane({ defId: 'tomcat', team: 'blue', isPlayer: true, x: 3000, y: 2000, angle: 0, airborne: true });
const enemy = createPlane({ defId: 'mig21', team: 'red', x: 3800, y: 2000, angle: Math.PI, airborne: true });
player.radarModeIdx = 1; // ACM
player.radarTarget = enemy;
player.irLockedTarget = enemy;
player.irState = 2;

state.skyCtx.calls.length = 0;
drawWorldAvionicsReticles(player, 2400, 1600);
const sttLabel = state.skyCtx.calls.find((c) => c[0] === 'fillText' && String(c[1]).startsWith('STT '));
const acmDash = state.skyCtx.calls.find((c) => c[0] === 'setLineDash' && Array.isArray(c[1]) && c[1][0] === 6);
console.log(JSON.stringify({ sttLabel: sttLabel ? sttLabel[1] : null, hasAcmDash: Boolean(acmDash) }));
"""
        )
        self.assertEqual(result["sttLabel"], "STT 1.0km")
        self.assertTrue(result["hasAcmDash"])

    def test_key_repeat_does_not_double_toggle_actions(self) -> None:
        result = run_node_module_test(
            """
const { state } = await mod('src/state.js');
const { startMission } = await mod('src/scenarios.js');
const { handleKeyDown } = await mod('src/input.js');

state.selectedMode = 'dogfight';
startMission();
const initialWep = state.playerPlane.activeWeapon;
handleKeyDown({ code: 'KeyQ', repeat: false });
const afterFirstPress = state.playerPlane.activeWeapon;
handleKeyDown({ code: 'KeyQ', repeat: true });
const afterRepeat = state.playerPlane.activeWeapon;

handleKeyDown({ code: 'KeyH', repeat: false });
const pausedAfterH = state.isPausedForHelp;
handleKeyDown({ code: 'KeyH', repeat: true });
const pausedAfterRepeatH = state.isPausedForHelp;

console.log(JSON.stringify({ initialWep, afterFirstPress, afterRepeat, pausedAfterH, pausedAfterRepeatH }));
"""
        )
        self.assertEqual(result["initialWep"], "IR")
        self.assertEqual(result["afterFirstPress"], "SARH")
        self.assertEqual(result["afterRepeat"], "SARH")
        self.assertTrue(result["pausedAfterH"])
        self.assertTrue(result["pausedAfterRepeatH"])

    def test_op_radar_cone_and_mode_edge_cases(self) -> None:
        result = run_node_module_test(
            """
const { BASES } = await mod('src/constants.js');
const { state, resetEntities } = await mod('src/state.js');
const { createPlane } = await mod('src/entities.js');
const { getRadarConeHalfRad } = await mod('src/avionics.js');
const { ejectPilot } = await mod('src/weapons.js');
const { updatePlanes, updatePilots } = await mod('src/physics.js');

resetEntities();
state.gameState = 'PLAYING';
state.selectedMode = 'overpowered';

const opPlayer = createPlane({ defId: 'sabre', team: 'blue', isPlayer: true, isOverpowered: true, callsign: 'OMEGA-1', x: 3000, y: 2000, airborne: true });
const aiAttemptOp = createPlane({ defId: 'sabre', team: 'red', isPlayer: false, isOverpowered: true, callsign: 'FAKE-OP', x: 4000, y: 2000, airborne: true });
const opConeDeg = Math.round(getRadarConeHalfRad(opPlayer, 'PD') * 180 / Math.PI);
const opAcmDeg = Math.round(getRadarConeHalfRad(opPlayer, 'ACM') * 180 / Math.PI);

// Barn recovery in OP mode preserves OMEGA-1 callsign
ejectPilot(opPlayer);
state.playerPilot.onGround = true;
state.playerPilot.x = BASES.blue.hangarX;
updatePilots(0.016);
const recoveredCallsign = state.playerPlane.callsign;
const recoveredOp = state.playerPlane.isOverpowered;

// FFA AI cannot land/repair on Blue runway
resetEntities();
state.gameState = 'PLAYING';
state.selectedMode = 'ffa';
const ffaAi = createPlane({ defId: 'sabre', team: 'ffa_99', x: BASES.blue.x1 + 200, y: BASES.blue.y - 5, angle: 0, airborne: true });
ffaAi.vy = 20;
ffaAi.spawnGrace = 0;
updatePlanes(0.016);

console.log(JSON.stringify({
  aiIsOp: aiAttemptOp.isOverpowered,
  opConeDeg,
  opAcmDeg,
  recoveredCallsign,
  recoveredOp,
  ffaLandedOnBlueRunway: ffaAi.onGround,
  ffaAliveAfterCrash: ffaAi.alive,
}));
"""
        )
        self.assertFalse(result["aiIsOp"])
        self.assertEqual(result["opConeDeg"], 78)
        self.assertEqual(result["opAcmDeg"], 34)
        self.assertEqual(result["recoveredCallsign"], "OMEGA-1")
        self.assertTrue(result["recoveredOp"])
        self.assertFalse(result["ffaLandedOnBlueRunway"])
        self.assertFalse(result["ffaAliveAfterCrash"])

    def test_air_to_sea_switch_and_all_sea_modes_simulate(self) -> None:
        summary = run_node_module_test(
            """
const { initGame, stepFrame } = await mod('src/main.js');
const { state } = await mod('src/state.js');
const { setTheater, startActiveMission } = await mod('src/scenarios.js');

initGame();
setTheater('SEA');
for (let f = 0; f < 15; f++) stepFrame(0.016);
const seaMenuShips = state.ships.filter((s) => s.alive).length;

const modes = ['sea_bomber', 'sea_dogfight', 'sea_duel', 'sea_ffa', 'sea_overpowered', 'sea_academy'];
const out = { theaterAfterSwitch: state.theater, seaMenuShips };
for (const m of modes) {
  state.selectedMode = m;
  startActiveMission();
  for (let f = 0; f < 60; f++) stepFrame(0.016);
  out[m] = {
    shipCount: state.ships.length,
    planeCount: state.planes.length,
    playerShipAlive: Boolean(state.playerShip && state.playerShip.alive),
    playerShipOp: Boolean(state.playerShip && state.playerShip.isOverpowered),
    aiShipOpCount: state.ships.filter((s) => !s.isPlayer && s.isOverpowered).length,
    playerPlaneBomber: Boolean(state.playerPlane && state.playerPlane.isBomber),
    bomberBombs: state.playerPlane ? state.playerPlane.bombAmmo : 0,
    nanCount:
      state.ships.filter((s) => Number.isNaN(s.x) || Number.isNaN(s.y)).length +
      state.planes.filter((p) => Number.isNaN(p.x) || Number.isNaN(p.y)).length,
  };
}
setTheater('AIR');
out.theaterAfterReturn = state.theater;
console.log(JSON.stringify(out));
"""
        )
        self.assertEqual(summary["theaterAfterSwitch"], "SEA")
        self.assertEqual(summary["theaterAfterReturn"], "AIR")
        self.assertGreaterEqual(summary["seaMenuShips"], 8)

        self.assertTrue(summary["sea_bomber"]["playerPlaneBomber"])
        self.assertGreater(summary["sea_bomber"]["bomberBombs"], 0)
        self.assertGreaterEqual(summary["sea_bomber"]["shipCount"], 3)

        for mode in ("sea_dogfight", "sea_duel", "sea_ffa", "sea_overpowered", "sea_academy"):
            with self.subTest(mode=mode):
                info = summary[mode]
                self.assertEqual(info["nanCount"], 0)
                self.assertEqual(info["aiShipOpCount"], 0, msg="AI warships must never be OP")
                self.assertTrue(info["playerShipAlive"])
                if mode == "sea_overpowered":
                    self.assertTrue(info["playerShipOp"])
                else:
                    self.assertFalse(info["playerShipOp"])

    def test_bomber_bombing_carrier_rearm_and_ejection_rescue(self) -> None:
        result = run_node_module_test(
            """
const { CARRIER_BLUE, SEA_SURFACE_Y } = await mod('src/seaConstants.js');
const { state } = await mod('src/state.js');
const { setTheater, startActiveMission } = await mod('src/scenarios.js');
const { dropBomberBomb } = await mod('src/seaEntities.js');
const { ejectPilot } = await mod('src/weapons.js');
const { updatePlanes, updatePilots } = await mod('src/physics.js');
const { updateSeaProjectiles } = await mod('src/seaPhysics.js');

setTheater('SEA');
state.selectedMode = 'sea_bomber';
state.selectedBomberId = 'intruder';
startActiveMission();

const bomber = state.playerPlane;
const initialBombs = bomber.bombAmmo;
const targetShip = state.ships.find((s) => s.team === 'red' && s.alive);
targetShip.hp = 100;
targetShip.spawnGrace = 0;

// Position bomber directly above enemy ship and drop a bomb
bomber.x = targetShip.x;
bomber.y = SEA_SURFACE_Y - 120;
bomber.vx = 0;
bomber.vy = 0;
const dropped = dropBomberBomb(bomber);
for (let f = 0; f < 90; f++) updateSeaProjectiles(0.016);
const shipSunk = !targetShip.alive;
const scoreAfterBomb = state.match.blueScore;

// Empty bombs + damage bomber, then touch down gently on Blue Carrier to reload
bomber.bombAmmo = 0;
bomber.cmAmmo = 2;
bomber.hp = 40;
bomber.x = CARRIER_BLUE.x;
bomber.y = CARRIER_BLUE.deckY - 12;
bomber.angle = 0;
bomber.speed = 90;
bomber.vx = 90;
bomber.vy = 20;
bomber.throttle = 0;
for (let f = 0; f < 90; f++) updatePlanes(0.016);
const reloadedBombs = bomber.bombAmmo;
const reloadedCm = bomber.cmAmmo;
const repairedHp = bomber.hp;
const onCarrierDeck = bomber.onGround;

// Test parachute ejection & SAR rescue back to Blue Carrier
bomber.onGround = false;
bomber.y = SEA_SURFACE_Y - 300;
ejectPilot(bomber);
const isCarrierPilot = Boolean(state.playerPilot && state.playerPilot.isCarrierPilot);
state.playerPilot.onGround = true;
state.keys['Enter'] = true;
updatePilots(0.016);
state.keys['Enter'] = false;

console.log(JSON.stringify({
  dropped,
  initialBombs,
  shipSunk,
  scoreAfterBomb,
  onCarrierDeck,
  reloadedBombs,
  reloadedCm,
  repairedHp,
  hpMax: bomber.hpMax,
  isCarrierPilot,
  rescuedFreshBomber: Boolean(state.playerPlane && state.playerPlane !== bomber && state.playerPlane.isBomber && state.playerPlane.alive),
}));
"""
        )
        self.assertTrue(result["dropped"])
        self.assertEqual(result["initialBombs"], 12)
        self.assertTrue(result["shipSunk"])
        self.assertEqual(result["scoreAfterBomb"], 1)
        self.assertTrue(result["onCarrierDeck"])
        self.assertEqual(result["reloadedBombs"], 12)
        self.assertEqual(result["reloadedCm"], 36)
        self.assertEqual(result["repairedHp"], result["hpMax"])
        self.assertTrue(result["isCarrierPilot"])
        self.assertTrue(result["rescuedFreshBomber"])

    def test_ship_weapons_radar_ciws_and_naval_academy(self) -> None:
        result = run_node_module_test(
            """
const scheduled = [];
globalThis.setTimeout = (fn, ms) => { scheduled.push({ fn, ms }); return scheduled.length; };

const { SEA_SURFACE_Y, SHIP_DEFS } = await mod('src/seaConstants.js');
const { state, resetEntities } = await mod('src/state.js');
const {
  createShip,
  lockOrCycleShipTarget,
  fireShipCannon,
  fireShipMissile,
  fireShipTorpedo,
  fireShipGatling,
} = await mod('src/seaEntities.js');
const { setTheater, startActiveMission } = await mod('src/scenarios.js');
const { destroyShip } = await mod('src/seaCombat.js');
const { updateShips, updateSeaProjectiles } = await mod('src/seaPhysics.js');
const { updateProjectilesAndMissiles } = await mod('src/physics.js');

// Verify all 4 ships spawn and Titan fires 3-shell HE salvo
resetEntities();
state.theater = 'SEA';
state.gameState = 'PLAYING';
state.selectedMode = 'sea_dogfight';
const spawnedIds = SHIP_DEFS.map((d, i) => createShip({ defId: d.id, team: 'blue', x: 1200 + i * 300 }).def.id);
const titan = state.ships.find((s) => s.def.id === 'titan');
fireShipCannon(titan);
const titanBurstShells = state.shells.length;

// Test Radar Lock, ASM launch, Torpedo hit, and CIWS missile intercept
resetEntities();
state.theater = 'SEA';
state.gameState = 'PLAYING';
state.selectedMode = 'sea_duel';
const pShip = createShip({ defId: 'arleigh', team: 'blue', isPlayer: true, x: 3000, facing: 1 });
const eShip = createShip({ defId: 'viper', team: 'red', x: 3450, facing: -1 });
eShip.spawnGrace = 0;
lockOrCycleShipTarget(pShip);
const lockedEnemy = pShip.radarTarget === eShip;
const asmFired = fireShipMissile(pShip);
const torpFired = fireShipTorpedo(pShip);

// Step torpedo until it strikes enemy ship keel
for (let f = 0; f < 160; f++) updateSeaProjectiles(0.016);
const enemyDamagedByTorp = eShip.hp < eShip.hpMax;

// CIWS Gatling intercepts an incoming enemy missile mid-air
state.missiles.length = 0;
state.bullets.length = 0;
state.missiles.push({
  id: 9999,
  type: 'ASM',
  team: 'red',
  shooter: eShip,
  target: pShip,
  x: pShip.x + 120,
  y: SEA_SURFACE_Y - 36,
  vx: -300,
  vy: 0,
  angle: Math.PI,
  speed: 300,
  maxSpeed: 600,
  accel: 100,
  turnRate: 3,
  vlsTimer: 0,
  life: 5,
  lostLock: false,
  smokeAcc: 0,
});
pShip.gatlingCooldown = 0;
fireShipGatling(pShip, 0);
state.bullets[state.bullets.length - 1].x = pShip.x + 115;
state.bullets[state.bullets.length - 1].y = SEA_SURFACE_Y - 36;
updateProjectilesAndMissiles(0.016);
const missileInterceptedByCiws = state.missiles.length === 0;

// Destroyed ship is pruned from state.ships
destroyShip(eShip, pShip, 'HE SHELL');
updateShips(0.016);
const shipsAfterPrune = state.ships.length;

// Naval Academy Lesson 1 early destruction respawns TARGET-1 cleanly (no soft-lock!)
setTheater('SEA');
state.selectedMode = 'sea_academy';
startActiveMission();
const target1 = state.ships.find((s) => s.team === 'red' && s.alive);
destroyShip(target1, state.playerShip, 'HE SHELL');
scheduled.forEach((t) => t.fn());
const respawnedTarget1 = state.ships.find((s) => s.team === 'red' && s.alive);

console.log(JSON.stringify({
  spawnedCount: spawnedIds.length,
  titanBurstShells,
  lockedEnemy,
  asmFired,
  torpFired,
  enemyDamagedByTorp,
  missileInterceptedByCiws,
  shipsAfterPrune,
  academyStep: state.match.academyStep,
  academyTargetRespawned: Boolean(respawnedTarget1 && respawnedTarget1.callsign === 'TARGET-1'),
}));
"""
        )
        self.assertEqual(result["spawnedCount"], 4)
        self.assertEqual(result["titanBurstShells"], 3)
        self.assertTrue(result["lockedEnemy"])
        self.assertTrue(result["asmFired"])
        self.assertTrue(result["torpFired"])
        self.assertTrue(result["enemyDamagedByTorp"])
        self.assertTrue(result["missileInterceptedByCiws"])
        self.assertEqual(result["shipsAfterPrune"], 1)
        self.assertEqual(result["academyStep"], 1)
        self.assertTrue(result["academyTargetRespawned"])

    def test_predictive_ballistic_fire_control_calculator(self) -> None:
        result = run_node_module_test(
            """
const { solvePredictiveBallisticAim } = await mod('src/ballistics.js');

const muzzleX = 2000;
const muzzleY = 3130;
const speed = 820;
const gravity = 240;

// Stationary target vs receding target vs approaching target
const stationary = solvePredictiveBallisticAim({
  muzzleX, muzzleY, targetX: 4000, targetY: 3148, targetVx: 0, speed, gravity, currentElevRad: 0.2, shooterFacing: 1
});
const receding = solvePredictiveBallisticAim({
  muzzleX, muzzleY, targetX: 4000, targetY: 3148, targetVx: 110, speed, gravity, currentElevRad: 0.2, shooterFacing: 1
});
const approaching = solvePredictiveBallisticAim({
  muzzleX, muzzleY, targetX: 4000, targetY: 3148, targetVx: -110, speed, gravity, currentElevRad: 0.2, shooterFacing: 1
});

// Verify projectile launched at receding.aimAngle actually lands on moving target position!
let x = muzzleX;
let y = muzzleY;
let vx = Math.cos(receding.aimAngle) * speed;
let vy = Math.sin(receding.aimAngle) * speed;
let tx = 4000;
const dt = 0.005;
for (let step = 0; step < 2000; step++) {
  vy += gravity * dt;
  x += vx * dt;
  y += vy * dt;
  tx += 110 * dt;
  if (y >= 3148 && step > 10) break;
}

console.log(JSON.stringify({
  stationaryElev: stationary.elevDeg,
  recedingElev: receding.elevDeg,
  approachingElev: approaching.elevDeg,
  recedingLeadAhead: receding.leadX > 4000,
  approachingLeadCloser: approaching.leadX < 4000,
  impactMissPx: Math.abs(x - tx),
  cueHasElev: receding.cueText.includes('EL '),
}));
"""
        )
        self.assertGreater(result["recedingElev"], result["stationaryElev"])
        self.assertLess(result["approachingElev"], result["stationaryElev"])
        self.assertTrue(result["recedingLeadAhead"])
        self.assertTrue(result["approachingLeadCloser"])
        self.assertLess(result["impactMissPx"], 25)
        self.assertTrue(result["cueHasElev"])

    def test_emergency_cram_manual_activation_and_four_ammo_cost(self) -> None:
        result = run_node_module_test(
            """
const { SEA_SURFACE_Y } = await mod('src/seaConstants.js');
const { state, resetEntities } = await mod('src/state.js');
const { createShip, toggleShipCRAM } = await mod('src/seaEntities.js');
const { runEmergencyCRAM } = await mod('src/seaPhysics.js');
const { handleKeyDown } = await mod('src/input.js');

resetEntities();
state.theater = 'SEA';
state.gameState = 'PLAYING';
state.selectedMode = 'sea_duel';
const ship = createShip({ defId: 'arleigh', team: 'blue', isPlayer: true, x: 3000, facing: 1 });
state.playerShip = ship;

const spawnInbound = (id) => state.missiles.push({
  id,
  type: 'ASM',
  team: 'red',
  shooter: null,
  target: ship,
  x: ship.x + 300,
  y: SEA_SURFACE_Y - 40,
  vx: -300,
  vy: 0,
  angle: Math.PI,
  speed: 300,
  maxSpeed: 600,
  accel: 100,
  turnRate: 3,
  vlsTimer: 0,
  life: 5,
  lostLock: false,
  smokeAcc: 0,
});

const initialActive = ship.cramActive;
const initialAmmo = ship.cramAmmo;

// Must NOT intercept while C-RAM is OFF
spawnInbound(1);
const firedWhileOff = runEmergencyCRAM(ship, 0.016);
const missilesStillPresentWhileOff = state.missiles.length;

// Manually activate via [T] key
handleKeyDown({ code: 'KeyT', repeat: false });
const activeAfterT = ship.cramActive;
const firedOnceArmed = runEmergencyCRAM(ship, 0.016);
const ammoAfterFirst = ship.cramAmmo;

// Intercept 4 more missiles (total 5 intercepts = 20 ammo), then verify auto-disarm and 6th missile passes
for (let k = 2; k <= 5; k++) {
  spawnInbound(k);
  ship.cramCooldown = 0;
  runEmergencyCRAM(ship, 0.016);
}
const ammoAfterFive = ship.cramAmmo;
const activeAfterDepleted = ship.cramActive;
const rearmAttempt = toggleShipCRAM(ship);
spawnInbound(6);
ship.cramCooldown = 0;
const firedSixth = runEmergencyCRAM(ship, 0.016);

console.log(JSON.stringify({
  initialActive,
  initialAmmo,
  firedWhileOff,
  missilesStillPresentWhileOff,
  activeAfterT,
  firedOnceArmed,
  ammoAfterFirst,
  ammoAfterFive,
  activeAfterDepleted,
  rearmAttempt,
  firedSixth,
}));
"""
        )
        self.assertFalse(result["initialActive"])
        self.assertEqual(result["initialAmmo"], 20)
        self.assertFalse(result["firedWhileOff"])
        self.assertEqual(result["missilesStillPresentWhileOff"], 1)
        self.assertTrue(result["activeAfterT"])
        self.assertTrue(result["firedOnceArmed"])
        self.assertEqual(result["ammoAfterFirst"], 16)
        self.assertEqual(result["ammoAfterFive"], 0)
        self.assertFalse(result["activeAfterDepleted"])
        self.assertFalse(result["rearmAttempt"])
        self.assertFalse(result["firedSixth"])


if __name__ == "__main__":
    unittest.main()
