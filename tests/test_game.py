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


if __name__ == "__main__":
    unittest.main()
