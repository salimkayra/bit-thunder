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

        # Verify 4 Warships + 2 Submarines + Independence X (14x36) and 4 Carrier Bombers (10x24) in seaConstants.js
        sea_arts = re.findall(r"id:\s*'(\w+)'.*?art:\s*\[(.*?)\]", sea_constants_js, re.S)
        self.assertEqual(len(sea_arts), 11)
        ship_chars = set(".OBLDSWYR")
        for vessel_id, block in sea_arts[:4] + sea_arts[8:]:
            rows = re.findall(r"'([^']+)'", block)
            self.assertEqual(len(rows), 14, msg=f"Ship {vessel_id} height mismatch")
            self.assertEqual({len(r) for r in rows}, {36}, msg=f"Ship {vessel_id} width mismatch")
            self.assertEqual(set("".join(rows)) - ship_chars, set(), msg=f"Ship {vessel_id} unknown pixels")
        for bomber_id, block in sea_arts[4:8]:
            rows = re.findall(r"'([^']+)'", block)
            self.assertEqual(len(rows), 10, msg=f"Bomber {bomber_id} height mismatch")
            self.assertEqual({len(r) for r in rows}, {24}, msg=f"Bomber {bomber_id} width mismatch")
            self.assertEqual(set("".join(rows)) - valid_chars, set(), msg=f"Bomber {bomber_id} unknown pixels")

        # Verify special aircraft sprites in entities.js (A-10 Warthog, Seaplane, Sea Hawk Plane = 3 sprites, 10x24)
        entities_js = (SRC_DIR / "entities.js").read_text(encoding="utf-8")
        special_air_arts = re.findall(r"id:\s*'(\w+)'.*?art:\s*\[(.*?)\]", entities_js, re.S)
        self.assertEqual(len(special_air_arts), 3)
        for sp_id, block in special_air_arts:
            rows = re.findall(r"'([^']+)'", block)
            self.assertEqual(len(rows), 10, msg=f"Special plane {sp_id} height mismatch")
            self.assertEqual({len(r) for r in rows}, {24}, msg=f"Special plane {sp_id} width mismatch")
            self.assertEqual(set("".join(rows)) - valid_chars, set(), msg=f"Special plane {sp_id} unknown pixels")

        # Verify Ground Vehicles (4 Tanks + 2 AA Vehicles + 2 Artillery + 1 M142 HIMARS = 9 sprites, 12x28) in groundConstants.js
        ground_constants_js = (SRC_DIR / "groundConstants.js").read_text(encoding="utf-8")
        tank_arts = re.findall(r"id:\s*'(\w+)'.*?art:\s*\[(.*?)\]", ground_constants_js, re.S)
        self.assertEqual(len(tank_arts), 9)
        tank_chars = set(".OBLDTWYR")
        for tank_id, block in tank_arts:
            rows = re.findall(r"'([^']+)'", block)
            self.assertEqual(len(rows), 12, msg=f"Tank {tank_id} height mismatch")
            self.assertEqual({len(r) for r in rows}, {28}, msg=f"Tank {tank_id} width mismatch")
            self.assertEqual(set("".join(rows)) - tank_chars, set(), msg=f"Tank {tank_id} unknown pixels")

        # Verify 4 Helicopters (12x28) in heliConstants.js and Ground/Heli SVG logos in index.html
        heli_constants_js = (SRC_DIR / "heliConstants.js").read_text(encoding="utf-8")
        heli_arts = re.findall(r"id:\s*'(\w+)'.*?art:\s*\[(.*?)\]", heli_constants_js, re.S)
        self.assertEqual(len(heli_arts), 4)
        heli_chars = set(".OBLDCGSR")
        for heli_id, block in heli_arts:
            rows = re.findall(r"'([^']+)'", block)
            self.assertEqual(len(rows), 12, msg=f"Heli {heli_id} height mismatch")
            self.assertEqual({len(r) for r in rows}, {28}, msg=f"Heli {heli_id} width mismatch")
            self.assertEqual(set("".join(rows)) - heli_chars, set(), msg=f"Heli {heli_id} unknown pixels")
        self.assertIn('id="btn-theater-ground"', index_html)
        self.assertIn('id="btn-theater-heli"', index_html)
        self.assertIn('id="btn-theater-combined"', index_html)
        self.assertIn('id="lobby-modal"', index_html)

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

    def test_multiplayer_lobby_http_api_and_eight_player_cap(self) -> None:
        from scripts import serve as serve_mod

        with serve_mod._LOBBIES_LOCK:
            serve_mod._LOBBIES.clear()

        base = f"http://127.0.0.1:{self.port}"

        # 1. Create a PRIVATE lobby — must be hidden from GET /api/lobbies and skipped by Quick Play!
        priv_req = urllib.request.Request(
            f"{base}/api/lobbies",
            data=json.dumps({
                "hostName": "SECRET-HOST",
                "modeId": "duel",
                "teamMode": "TEAMS",
                "visibility": "PRIVATE",
            }).encode("utf-8"),
            headers={"Content-Type": "application/json"},
            method="POST",
        )
        with urllib.request.urlopen(priv_req, timeout=3) as resp:
            self.assertEqual(resp.status, 201)
            priv_lobby = json.loads(resp.read().decode("utf-8"))
        priv_code = priv_lobby["code"]
        self.assertEqual(priv_lobby["visibility"], "PRIVATE")

        # Public listing must NOT include private lobby
        with urllib.request.urlopen(f"{base}/api/lobbies", timeout=3) as resp:
            listed = json.loads(resp.read().decode("utf-8"))
        self.assertEqual([l["code"] for l in listed["lobbies"]], [])

        # Quick Play (createIfNone=False) must NOT join the PRIVATE lobby -> 404 NO_PUBLIC_LOBBIES
        qp_empty_req = urllib.request.Request(
            f"{base}/api/lobbies/quickplay",
            data=json.dumps({"name": "QP-PILOT", "createIfNone": False}).encode("utf-8"),
            headers={"Content-Type": "application/json"},
            method="POST",
        )
        with self.assertRaises(urllib.error.HTTPError) as qp_ctx:
            urllib.request.urlopen(qp_empty_req, timeout=3)
        self.assertEqual(qp_ctx.exception.code, 404)

        # Direct invite-code lookup still resolves PRIVATE lobby
        with urllib.request.urlopen(f"{base}/api/lobbies/{priv_code}", timeout=3) as resp:
            self.assertEqual(resp.status, 200)
            self.assertEqual(json.loads(resp.read().decode("utf-8"))["code"], priv_code)

        # 2. Create two PUBLIC lobbies — Quick Play joins a random open PUBLIC lobby, never PRIVATE!
        pub_codes = []
        for idx in (1, 2):
            create_req = urllib.request.Request(
                f"{base}/api/lobbies",
                data=json.dumps({
                    "hostName": f"HOST-{idx}",
                    "modeId": "combined_8v8",
                    "teamMode": "TEAMS",
                    "visibility": "PUBLIC",
                }).encode("utf-8"),
                headers={"Content-Type": "application/json"},
                method="POST",
            )
            with urllib.request.urlopen(create_req, timeout=3) as resp:
                self.assertEqual(resp.status, 201)
                created = json.loads(resp.read().decode("utf-8"))
            self.assertEqual(created["visibility"], "PUBLIC")
            self.assertEqual(created["maxPlayers"], 8)
            pub_codes.append(created["code"])

        with urllib.request.urlopen(f"{base}/api/lobbies", timeout=3) as resp:
            listed_pub = json.loads(resp.read().decode("utf-8"))
        self.assertEqual(set(l["code"] for l in listed_pub["lobbies"]), set(pub_codes))
        self.assertNotIn(priv_code, [l["code"] for l in listed_pub["lobbies"]])

        qp_req = urllib.request.Request(
            f"{base}/api/lobbies/quickplay",
            data=json.dumps({"name": "QUICK-JOINER", "createIfNone": False}).encode("utf-8"),
            headers={"Content-Type": "application/json"},
            method="POST",
        )
        with urllib.request.urlopen(qp_req, timeout=3) as resp:
            self.assertEqual(resp.status, 200)
            qp_data = json.loads(resp.read().decode("utf-8"))
        self.assertTrue(qp_data["matched"])
        self.assertIn(qp_data["lobby"]["code"], pub_codes)
        self.assertNotEqual(qp_data["lobby"]["code"], priv_code)
        self.assertEqual(qp_data["lobby"]["visibility"], "PUBLIC")

        # Toggle second public lobby to PRIVATE via /visibility endpoint -> disappears from public list
        vis_req = urllib.request.Request(
            f"{base}/api/lobbies/{pub_codes[1]}/visibility",
            data=json.dumps({"visibility": "PRIVATE"}).encode("utf-8"),
            headers={"Content-Type": "application/json"},
            method="POST",
        )
        with urllib.request.urlopen(vis_req, timeout=3) as resp:
            self.assertEqual(resp.status, 200)
            self.assertEqual(json.loads(resp.read().decode("utf-8"))["visibility"], "PRIVATE")
        with urllib.request.urlopen(f"{base}/api/lobbies", timeout=3) as resp:
            after_hide = [l["code"] for l in json.loads(resp.read().decode("utf-8"))["lobbies"]]
        self.assertEqual(after_hide, [pub_codes[0]])

        # 3. Fill first PUBLIC lobby to max 8 players & verify 9th is rejected with HTTP 409 LOBBY_FULL
        code = pub_codes[0]
        with urllib.request.urlopen(f"{base}/api/lobbies/{code}", timeout=3) as resp:
            current_count = len(json.loads(resp.read().decode("utf-8"))["players"])
        for i in range(current_count + 1, 9):
            join_req = urllib.request.Request(
                f"{base}/api/lobbies/{code}/join",
                data=json.dumps({"name": f"ALLY-{i}"}).encode("utf-8"),
                headers={"Content-Type": "application/json"},
                method="POST",
            )
            with urllib.request.urlopen(join_req, timeout=3) as resp:
                self.assertEqual(resp.status, 200)
                updated = json.loads(resp.read().decode("utf-8"))
                self.assertEqual(len(updated["players"]), i)

        overflow_req = urllib.request.Request(
            f"{base}/api/lobbies/{code}/join",
            data=json.dumps({"name": "NINTH-PLAYER"}).encode("utf-8"),
            headers={"Content-Type": "application/json"},
            method="POST",
        )
        with self.assertRaises(urllib.error.HTTPError) as ctx:
            urllib.request.urlopen(overflow_req, timeout=3)
        self.assertEqual(ctx.exception.code, 409)

        # Quick Play with createIfNone=True when all public lobbies are full creates a new PUBLIC lobby (201)
        qp_create_req = urllib.request.Request(
            f"{base}/api/lobbies/quickplay",
            data=json.dumps({"name": "FRESH-QP", "createIfNone": True}).encode("utf-8"),
            headers={"Content-Type": "application/json"},
            method="POST",
        )
        with urllib.request.urlopen(qp_create_req, timeout=3) as resp:
            self.assertEqual(resp.status, 201)
            qp_created = json.loads(resp.read().decode("utf-8"))
        self.assertTrue(qp_created["created"])
        self.assertEqual(qp_created["lobby"]["visibility"], "PUBLIC")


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
    globalCompositeOperation: 'source-over',
    font: '',
    textAlign: 'left',
    textBaseline: 'alphabetic',
    save() {{}}, restore() {{}}, translate() {{}}, rotate() {{}}, scale() {{}}, setTransform() {{}},
    beginPath() {{}}, closePath() {{}}, moveTo() {{}}, lineTo() {{}}, quadraticCurveTo() {{}}, arc() {{ this.calls.push(['arc']); }}, ellipse() {{ this.calls.push(['ellipse']); }},
    fill() {{ this.calls.push(['fill']); }}, stroke() {{ this.calls.push(['stroke']); }}, fillRect(x, y, w, h) {{ this.calls.push(['fillRect', this.fillStyle, x, y, w, h]); }}, strokeRect() {{}}, clearRect() {{}},
    fillText(txt, x, y) {{ this.calls.push(['fillText', txt, x, y]); }},
    rect() {{}},
    clip() {{}},
    drawImage() {{ this.calls.push(['drawImage']); }},
    setLineDash(dash) {{ this.calls.push(['setLineDash', dash]); }},
    createLinearGradient() {{ this.calls.push(['linearGrad']); return {{ addColorStop() {{}} }}; }},
    createRadialGradient() {{ this.calls.push(['radialGrad']); return {{ addColorStop() {{}} }}; }},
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
for (const hiddenId of ['help-modal', 'lobby-modal', 'token-menu-modal', 'btn-hud-tokens', 'btn-hud-cam3d', 'hud-3d-views-bar', 'flight-hud', 'gameover-modal', 'hud-alert-banner', 'academy-banner', 'touch-ui', 'btn-toggle-difficulty', 'btn-toggle-artillery', 'btn-toggle-submarines', 'combined-cat-bar', 'doll-svg-ship', 'doll-svg-tank', 'doll-svg-heli']) {{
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
  body: makeEl('body', 'body'),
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

    def test_ground_theater_switch_and_all_ground_modes_simulate(self) -> None:
        summary = run_node_module_test(
            """
const { initGame, stepFrame } = await mod('src/main.js');
const { state } = await mod('src/state.js');
const { setTheater, startActiveMission } = await mod('src/scenarios.js');

initGame();
setTheater('GROUND');
for (let f = 0; f < 15; f++) stepFrame(0.016);
const groundMenuTanks = state.tanks.filter((t) => t.alive).length;

const modes = [
  'ground_convoy',
  'ground_base',
  'ground_dogfight',
  'ground_duel',
  'ground_ffa',
  'ground_overpowered',
  'ground_academy',
];
const out = { theaterAfterSwitch: state.theater, groundMenuTanks };
for (const m of modes) {
  state.selectedMode = m;
  startActiveMission();
  for (let f = 0; f < 60; f++) stepFrame(0.016);
  out[m] = {
    tankCount: state.tanks.length,
    planeCount: state.planes.length,
    groundTargetCount: state.groundTargets.length,
    primaryTargetCount: state.groundTargets.filter((g) => g.team === 'red' && g.isPrimaryObjective).length,
    samCount: state.groundTargets.filter((g) => g.hasSAM).length,
    aaaCount: state.groundTargets.filter((g) => g.hasAA).length,
    redEscortPlanes: state.planes.filter((p) => p.team === 'red').length,
    playerTankAlive: Boolean(state.playerTank && state.playerTank.alive),
    playerTankOp: Boolean(state.playerTank && state.playerTank.isOverpowered),
    aiTankOpCount: state.tanks.filter((t) => !t.isPlayer && t.isOverpowered).length,
    playerPlaneBomber: Boolean(state.playerPlane && state.playerPlane.isBomber),
    bomberBombs: state.playerPlane ? state.playerPlane.bombAmmo : 0,
    bomberFlares: state.playerPlane ? state.playerPlane.cmAmmo : 0,
    nanCount:
      state.tanks.filter((t) => Number.isNaN(t.x) || Number.isNaN(t.y)).length +
      state.planes.filter((p) => Number.isNaN(p.x) || Number.isNaN(p.y)).length +
      state.groundTargets.filter((g) => Number.isNaN(g.x) || Number.isNaN(g.y)).length,
  };
}
setTheater('AIR');
out.theaterAfterReturn = state.theater;
console.log(JSON.stringify(out));
"""
        )
        self.assertEqual(summary["theaterAfterSwitch"], "GROUND")
        self.assertEqual(summary["theaterAfterReturn"], "AIR")
        self.assertGreaterEqual(summary["groundMenuTanks"], 8)

        convoy = summary["ground_convoy"]
        self.assertEqual(convoy["nanCount"], 0)
        self.assertTrue(convoy["playerPlaneBomber"])
        self.assertGreater(convoy["bomberBombs"], 0)
        self.assertGreater(convoy["bomberFlares"], 0)
        self.assertGreaterEqual(convoy["primaryTargetCount"], 4)
        self.assertGreaterEqual(convoy["aaaCount"], 2)
        self.assertGreaterEqual(convoy["redEscortPlanes"], 1)

        base = summary["ground_base"]
        self.assertEqual(base["nanCount"], 0)
        self.assertTrue(base["playerPlaneBomber"])
        self.assertGreater(base["bomberBombs"], 0)
        self.assertGreater(base["bomberFlares"], 0)
        self.assertEqual(base["primaryTargetCount"], 5)
        self.assertGreaterEqual(base["samCount"], 2)
        self.assertGreaterEqual(base["aaaCount"], 3)

        for mode in ("ground_dogfight", "ground_duel", "ground_ffa", "ground_overpowered", "ground_academy"):
            with self.subTest(mode=mode):
                info = summary[mode]
                self.assertEqual(info["nanCount"], 0)
                self.assertEqual(info["aiTankOpCount"], 0, msg="AI tanks must never be OP")
                self.assertTrue(info["playerTankAlive"])
                if mode == "ground_overpowered":
                    self.assertTrue(info["playerTankOp"])
                else:
                    self.assertFalse(info["playerTankOp"])

    def test_ground_convoy_and_base_bombing_mechanics(self) -> None:
        result = run_node_module_test(
            """
const { GROUND_BLUE_BASE, getGroundTerrainY } = await mod('src/groundConstants.js');
const { state } = await mod('src/state.js');
const { setTheater, startActiveMission } = await mod('src/scenarios.js');
const { dropBomberBomb } = await mod('src/seaEntities.js');
const { deployCountermeasures, ejectPilot } = await mod('src/weapons.js');
const { updatePlanes, updateProjectilesAndMissiles } = await mod('src/physics.js');
const { updateGroundTargets, updateGroundProjectiles } = await mod('src/groundPhysics.js');

// 1. Convoy Strike: moving trucks, flare deployment, bomb kill, runway rearm, and ejection
setTheater('GROUND');
state.selectedMode = 'ground_convoy';
state.selectedBomberId = 'intruder';
startActiveMission();

const bomber = state.playerPlane;
const truck = state.groundTargets.find((g) => g.kind === 'truck' && g.alive);
const truckX0 = truck.x;
updateGroundTargets(0.5);
const truckMoved = truck.x !== truckX0;

const flaresBefore = bomber.cmAmmo;
deployCountermeasures(bomber);
const flaresDeployed = bomber.cmAmmo < flaresBefore && state.countermeasures.length > 0;

bomber.x = truck.x;
bomber.y = truck.y - 120;
bomber.vx = 0;
bomber.vy = 0;
const convoyBombDropped = dropBomberBomb(bomber);
for (let f = 0; f < 90; f++) updateGroundProjectiles(0.016);
const truckDestroyed = !truck.alive;
const convoyScore = state.match.blueScore;

// Land back on Blue Airbase runway to repair & reload bombs/flares
bomber.bombAmmo = 0;
bomber.cmAmmo = 2;
bomber.hp = 45;
bomber.x = GROUND_BLUE_BASE.x1 + 220;
bomber.y = GROUND_BLUE_BASE.y - 12;
bomber.angle = 0;
bomber.speed = 90;
bomber.vx = 90;
bomber.vy = 20;
bomber.throttle = 0;
for (let f = 0; f < 90; f++) updatePlanes(0.016);
const rearmedBombs = bomber.bombAmmo;
const rearmedFlares = bomber.cmAmmo;

// Eject cleanly in Ground theater
bomber.onGround = false;
bomber.y = getGroundTerrainY(4000) - 300;
bomber.x = 4000;
ejectPilot(bomber);
const ejectedInGround = Boolean(state.playerPilot && state.playerPilot.alive);

// 2. Base Bombing: SAM + AAA engage player, flares decoy SAM, destroying all 5 structures wins!
state.selectedMode = 'ground_base';
startActiveMission();
const baseBomber = state.playerPlane;
const samSite = state.groundTargets.find((g) => g.hasSAM && g.alive);
const aaaSite = state.groundTargets.find((g) => g.hasAA && g.alive);
samSite.samCooldown = 0;
aaaSite.aaCooldown = 0;
baseBomber.x = samSite.x - 1100;
baseBomber.y = samSite.y - 500;
updateGroundTargets(0.016);
const samLaunched = state.missiles.some((m) => m.type === 'SAM' && m.team === 'red');
const aaaFired = state.bullets.some((b) => b.team === 'red');

// Verify flares decoy the enemy SAM
const sam = state.missiles.find((m) => m.type === 'SAM');
sam.x = baseBomber.x + 120;
sam.y = baseBomber.y;
deployCountermeasures(baseBomber);
const origRand = Math.random;
Math.random = () => 0.0;
updateProjectilesAndMissiles(0.05);
Math.random = origRand;
const samDecoyed = Boolean(sam.target !== baseBomber || sam.lostLock);

// Destroy all 5 primary base structures with bombs -> Victory!
const primaries = state.groundTargets.filter((g) => g.team === 'red' && g.isPrimaryObjective);
for (const obj of primaries) {
  baseBomber.bombAmmo = 10;
  baseBomber.bombCooldown = 0;
  baseBomber.x = obj.x;
  baseBomber.y = obj.y - 110;
  baseBomber.vx = 0;
  baseBomber.vy = 0;
  obj.hp = 120;
  dropBomberBomb(baseBomber);
  for (let f = 0; f < 90; f++) updateGroundProjectiles(0.016);
}
const baseWinState = state.gameState;
const baseScore = state.match.blueScore;

console.log(JSON.stringify({
  truckMoved,
  flaresDeployed,
  convoyBombDropped,
  truckDestroyed,
  convoyScore,
  rearmedBombs,
  rearmedFlares,
  ejectedInGround,
  samLaunched,
  aaaFired,
  samDecoyed,
  baseWinState,
  baseScore,
}));
"""
        )
        self.assertTrue(result["truckMoved"])
        self.assertTrue(result["flaresDeployed"])
        self.assertTrue(result["convoyBombDropped"])
        self.assertTrue(result["truckDestroyed"])
        self.assertEqual(result["convoyScore"], 1)
        self.assertEqual(result["rearmedBombs"], 12)
        self.assertEqual(result["rearmedFlares"], 36)
        self.assertTrue(result["ejectedInGround"])
        self.assertTrue(result["samLaunched"])
        self.assertTrue(result["aaaFired"])
        self.assertTrue(result["samDecoyed"])
        self.assertEqual(result["baseWinState"], "GAMEOVER")
        self.assertEqual(result["baseScore"], 5)

    def test_tank_combat_rough_terrain_fcc_atgm_flares_and_academy(self) -> None:
        result = run_node_module_test(
            """
const scheduled = [];
globalThis.setTimeout = (fn, ms) => { scheduled.push({ fn, ms }); return scheduled.length; };

const { TANK_DEFS, groundTerrainHeights, getGroundTerrainY, getGroundSlope } = await mod('src/groundConstants.js');
const { state, initCanvases, resetEntities } = await mod('src/state.js');
const {
  TANK_SHELL_GRAVITY,
  createTank,
  lockOrCycleTankTarget,
  fireTankCannon,
  fireTankATGM,
  deployTankFlares,
} = await mod('src/groundEntities.js');
const { solvePredictiveBallisticAim } = await mod('src/ballistics.js');
const { setTheater, startActiveMission } = await mod('src/scenarios.js');
const { destroyTank } = await mod('src/groundCombat.js');
const { updateTanks, updateGroundProjectiles } = await mod('src/groundPhysics.js');
const { drawTankBallisticReticle } = await mod('src/groundRenderer.js');
const { updateProjectilesAndMissiles } = await mod('src/physics.js');

initCanvases();

// 1. Rough terrain vertical relief & slopes
let minY = Infinity;
let maxY = -Infinity;
let maxAbsSlope = 0;
for (let x = 1600; x <= 13400; x += 40) {
  minY = Math.min(minY, groundTerrainHeights[x]);
  maxY = Math.max(maxY, groundTerrainHeights[x]);
  maxAbsSlope = Math.max(maxAbsSlope, Math.abs(getGroundSlope(x)));
}
const terrainReliefPx = maxY - minY;

// 2. All 4 tanks spawn with 1-2 ATGMs & flares, and conform to rough terrain
resetEntities();
state.theater = 'GROUND';
state.gameState = 'PLAYING';
state.selectedMode = 'ground_dogfight';
const tankSpecs = TANK_DEFS.map((d, i) => {
  const t = createTank({ defId: d.id, team: 'blue', x: 3200 + i * 700, facing: 1 });
  return {
    id: t.def.id,
    atgm: t.atgmAmmo,
    flares: t.cmAmmo,
    onGroundDelta: Math.abs(t.y - getGroundTerrainY(t.x)),
  };
});

// 3. Predictive radar lock + ballistic fire-control + ATGM hit + Flare decoying + Pruning
resetEntities();
state.theater = 'GROUND';
state.gameState = 'PLAYING';
state.selectedMode = 'ground_duel';
const pTank = createTank({ defId: 'abrams', team: 'blue', isPlayer: true, x: 4200, facing: 1 });
const eTank = createTank({ defId: 't90m', team: 'red', x: 5400, facing: -1 });
state.playerTank = pTank;
eTank.spawnGrace = 0;
eTank.vx = 85; // moving target!

lockOrCycleTankTarget(pTank);
const lockedEnemy = pTank.radarTarget === eTank;

const fcc = solvePredictiveBallisticAim({
  muzzleX: pTank.x + 12,
  muzzleY: pTank.y - 24,
  targetX: eTank.x,
  targetY: eTank.y - 14,
  targetVx: eTank.vx,
  speed: pTank.def.shellSpeed,
  gravity: TANK_SHELL_GRAVITY,
  currentElevRad: pTank.turretElev,
  shooterFacing: 1,
  groundYFn: getGroundTerrainY,
  targetYOffset: 14,
});

state.skyCtx.calls.length = 0;
drawTankBallisticReticle(state.skyCtx, pTank, 3600, pTank.y - 300);
const renderedFccText = state.skyCtx.calls.some((c) => c[0] === 'fillText' && String(c[1]).includes('EL '));

// Fire predictive HE shell aimed at FCC solution while enemy tank keeps driving over rough terrain!
pTank.turretElev = fcc.elevRad;
pTank.aimAngle = fcc.aimAngle;
const origRandShell = Math.random;
Math.random = () => 0.5;
const shellFired = fireTankCannon(pTank);
Math.random = origRandShell;
for (let f = 0; f < 400; f++) {
  eTank.x += eTank.vx * 0.016;
  eTank.y = getGroundTerrainY(eTank.x);
  updateGroundProjectiles(0.016);
  if (eTank.hp < eTank.hpMax) break;
}
const enemyDamagedByShell = eTank.hp < eTank.hpMax;
eTank.vx = 0;

// Fire ATGM with radar lock and guide it into enemy tank
const hpBeforeAtgm = eTank.hp;
const atgmBefore = pTank.atgmAmmo;
const atgmFired = fireTankATGM(pTank);
const atgmAfter = pTank.atgmAmmo;
for (let f = 0; f < 240; f++) {
  updateProjectilesAndMissiles(0.016);
  if (eTank.hp < hpBeforeAtgm) break;
}
const enemyHitByAtgm = eTank.hp < hpBeforeAtgm;

// Enemy ATGM decoyed by player Tank Flares/Smoke!
state.missiles.length = 0;
state.countermeasures.length = 0;
const enemyAtgm = {
  id: 8888,
  type: 'ATGM',
  isHyper: false,
  team: 'red',
  shooter: eTank,
  target: pTank,
  x: pTank.x + 180,
  y: getGroundTerrainY(pTank.x + 180) - 90,
  vx: -320,
  vy: 0,
  angle: Math.PI,
  speed: 320,
  maxSpeed: 740,
  accel: 420,
  turnRate: 4.8,
  loftTimer: 0,
  life: 8.0,
  lostLock: false,
  smokeAcc: 0,
};
state.missiles.push(enemyAtgm);
deployTankFlares(pTank);
const origRand = Math.random;
Math.random = () => 0.0;
updateProjectilesAndMissiles(0.05);
Math.random = origRand;
const atgmDecoyedByFlares = enemyAtgm.target !== pTank;

// Destroyed enemy tank is pruned from state.tanks
destroyTank(eTank, pTank, 'ATGM');
updateTanks(0.016);
const tanksAfterPrune = state.tanks.length;

// 4. Tank Academy Lesson 1 early destruction respawns DRONE-T1 cleanly (no soft-lock!)
setTheater('GROUND');
state.selectedMode = 'ground_academy';
startActiveMission();
const droneT1 = state.tanks.find((t) => t.team === 'red' && t.alive);
destroyTank(droneT1, state.playerTank, 'HE SHELL');
scheduled.forEach((t) => t.fn());
const respawnedDrone = state.tanks.find((t) => t.team === 'red' && t.alive);

console.log(JSON.stringify({
  terrainReliefPx,
  maxAbsSlope,
  tankSpecs,
  lockedEnemy,
  fccLeadAhead: fcc.leadX > eTank.x,
  renderedFccText,
  shellFired,
  enemyDamagedByShell,
  atgmBefore,
  atgmFired,
  atgmAfter,
  enemyHitByAtgm,
  atgmDecoyedByFlares,
  tanksAfterPrune,
  academyStep: state.match.academyStep,
  academyRespawned: Boolean(respawnedDrone && respawnedDrone.callsign === 'DRONE-T1'),
}));
"""
        )
        self.assertGreaterEqual(result["terrainReliefPx"], 35)
        self.assertLessEqual(result["terrainReliefPx"], 120)
        self.assertGreater(result["maxAbsSlope"], 0.015)
        self.assertLess(result["maxAbsSlope"], 0.12)
        self.assertEqual(len(result["tankSpecs"]), 4)
        for spec in result["tankSpecs"]:
            with self.subTest(tank=spec["id"]):
                self.assertIn(spec["atgm"], (1, 2))
                self.assertGreaterEqual(spec["flares"], 16)
                self.assertLess(spec["onGroundDelta"], 0.01)

        self.assertTrue(result["lockedEnemy"])
        self.assertTrue(result["fccLeadAhead"])
        self.assertTrue(result["renderedFccText"])
        self.assertTrue(result["shellFired"])
        self.assertTrue(result["enemyDamagedByShell"])
        self.assertEqual(result["atgmBefore"], 2)
        self.assertTrue(result["atgmFired"])
        self.assertEqual(result["atgmAfter"], 1)
        self.assertTrue(result["enemyHitByAtgm"])
        self.assertTrue(result["atgmDecoyedByFlares"])
        self.assertEqual(result["tanksAfterPrune"], 1)
        self.assertEqual(result["academyStep"], 1)
        self.assertTrue(result["academyRespawned"])

    def test_lgb_carrier_asm_torpedoes_pixel_cats_and_tank_depression(self) -> None:
        result = run_node_module_test(
            """
const { BASES } = await mod('src/constants.js');
const { SEA_SURFACE_Y } = await mod('src/seaConstants.js');
const { state, initCanvases, resetEntities } = await mod('src/state.js');
const { compilePlaneSprites } = await mod('src/sprites.js');
const { setTheater, startActiveMission } = await mod('src/scenarios.js');
const { dropBomberBomb, fireBomberASM, dropBomberTorpedo } = await mod('src/seaEntities.js');
const { createTank } = await mod('src/groundEntities.js');
const { updateTanks, updateGroundProjectiles } = await mod('src/groundPhysics.js');
const { updateSeaProjectiles } = await mod('src/seaPhysics.js');
const { drawAirbase } = await mod('src/renderer.js');
const { drawAircraftCarrier } = await mod('src/seaRenderer.js');
const { renderGroundWorld } = await mod('src/groundRenderer.js');

initCanvases();
compilePlaneSprites();

// 1. Ground LGB actively guides onto an offset moving supply truck!
setTheater('GROUND');
state.selectedMode = 'ground_convoy';
startActiveMission();
const gBomber = state.playerPlane;
const truck = state.groundTargets.find((g) => g.kind === 'truck' && g.alive);
gBomber.radarTarget = truck;
gBomber.x = truck.x - 160; // Intentionally offset horizontally!
gBomber.y = truck.y - 340;
gBomber.vx = 20;
gBomber.vy = 0;
dropBomberBomb(gBomber);
const bombIsLgb = Boolean(state.bombs[0] && state.bombs[0].isLaserGuided && state.bombs[0].laserTarget === truck);
for (let f = 0; f < 160; f++) updateGroundProjectiles(0.016);
const lgbDestroyedOffsetTruck = !truck.alive;

// Check Pixel Cat drawn in Ground bomber mode (barn)
state.skyCtx.calls.length = 0;
renderGroundWorld(0.016);
const groundCatDrawn = state.skyCtx.calls.some((c) => c[0] === 'fillRect' && c[1] === '#f97316');

// Check Pixel Cat drawn next to Air barn and on Sea Carrier deck!
state.skyCtx.calls.length = 0;
drawAirbase(BASES.blue);
const airBarnCatDrawn = state.skyCtx.calls.some((c) => c[0] === 'fillRect' && c[1] === '#f97316');

state.skyCtx.calls.length = 0;
drawAircraftCarrier(state.skyCtx);
const carrierCatDrawn = state.skyCtx.calls.some((c) => c[0] === 'fillRect' && c[1] === '#f97316');

// 2. Carrier Bomber fires BOTH Anti-Ship Missile (ASM) and Air-Dropped Torpedo!
setTheater('SEA');
state.selectedMode = 'sea_bomber';
state.selectedBomberId = 'intruder';
startActiveMission();
const sBomber = state.playerPlane;
const foeShip = state.ships.find((s) => s.team === 'red' && s.alive);
foeShip.spawnGrace = 0;
const asmOk = fireBomberASM(sBomber);
const asmSpawned = state.missiles.some((m) => m.type === 'ASM' && m.team === 'blue');
sBomber.mslCooldown = 0;
sBomber.x = foeShip.x - 240;
sBomber.y = SEA_SURFACE_Y - 140;
sBomber.vx = 120;
sBomber.vy = 0;
const torpOk = dropBomberTorpedo(sBomber);
const torpInAirInit = Boolean(state.torpedoes[0] && state.torpedoes[0].inAir);
for (let f = 0; f < 140; f++) updateSeaProjectiles(0.016);
const shipHitByAirTorp = foeShip.hp < foeShip.hpMax;

// 3. Tank Negative Gun Depression (aim below horizontal down ridges!)
resetEntities();
state.theater = 'GROUND';
state.gameState = 'PLAYING';
state.selectedMode = 'ground_dogfight';
const ridgeTank = createTank({ defId: 'abrams', team: 'blue', isPlayer: true, x: 5200, facing: 1 });
state.playerTank = ridgeTank;
state.keys['ArrowDown'] = true;
for (let f = 0; f < 80; f++) updateTanks(0.016);
state.keys['ArrowDown'] = false;
const depressedElevRad = ridgeTank.turretElev;

console.log(JSON.stringify({
  bombIsLgb,
  lgbDestroyedOffsetTruck,
  groundCatDrawn,
  airBarnCatDrawn,
  carrierCatDrawn,
  asmOk,
  asmSpawned,
  torpOk,
  torpInAirInit,
  shipHitByAirTorp,
  depressedElevRad,
}));
"""
        )
        self.assertTrue(result["bombIsLgb"])
        self.assertTrue(result["lgbDestroyedOffsetTruck"])
        self.assertTrue(result["groundCatDrawn"])
        self.assertTrue(result["airBarnCatDrawn"])
        self.assertTrue(result["carrierCatDrawn"])
        self.assertTrue(result["asmOk"])
        self.assertTrue(result["asmSpawned"])
        self.assertTrue(result["torpOk"])
        self.assertTrue(result["torpInAirInit"])
        self.assertTrue(result["shipHitByAirTorp"])
        self.assertLess(result["depressedElevRad"], -0.45)

    def test_air_escort_aa_convoy_defend_killstreaks_and_artillery_over_20km(self) -> None:
        result = run_node_module_test(
            """
const { PX_TO_M } = await mod('src/constants.js');
const { state, recordKillstreakKill, TOKENS_PER_KILL, TOKEN_COSTS } = await mod('src/state.js');
const { initGame, stepFrame } = await mod('src/main.js');
const { setTheater, startActiveMission } = await mod('src/scenarios.js');
const { evaluateTankRadarDetection, fireTankCannon, createTank } = await mod('src/groundEntities.js');
const { activateGroundKillstreak, switchGroundVehicle } = await mod('src/groundCombat.js');
const { toggleTokenMenuModal } = await mod('src/input.js');
const { updateGroundProjectiles } = await mod('src/groundPhysics.js');
const { launchTankAttackDrone, updateDrones } = await mod('src/drones.js');

initGame();

// 1. Air Jet Escort mode
setTheater('AIR');
state.selectedMode = 'air_escort';
startActiveMission();
for (let f = 0; f < 30; f++) stepFrame(0.016);
const airEscortBlueTrucks = state.groundTargets.filter((g) => g.team === 'blue' && g.alive).length;
const airEscortRedRaiders = state.planes.filter((p) => p.team === 'red' && p.alive).length;

// 2. Ground AA Convoy Defense mode
setTheater('GROUND');
state.selectedMode = 'ground_convoy_defend';
startActiveMission();
for (let f = 0; f < 30; f++) stepFrame(0.016);
const aaVehicleIsAA = Boolean(state.playerTank && state.playerTank.def.isAA);
const aaDefendBlueTrucks = state.groundTargets.filter((g) => g.team === 'blue' && g.alive).length;
const aaDefendRedPlanes = state.planes.filter((p) => p.team === 'red' && p.alive).length;

// 3. 8v8 Token Warfare (+5 tokens/kill, Vehicle Switcher Menu [K], 10=Bomber, 20=A-10, 25=Helicopter!)
state.selectedMode = 'ground_killstreak';
startActiveMission();
const blue8v8 = state.tanks.filter((t) => t.team === 'blue' && t.alive).length;
const red8v8 = state.tanks.filter((t) => t.team === 'red' && t.alive).length;

// 1 kill = 5 tokens -> Bomber (10) blocked and tokens remain 5!
recordKillstreakKill(state.playerTank);
const tokensAfter1Kill = state.killstreak.tokens;
const bomberBlockedAt5 = !activateGroundKillstreak('bomber');
const tokensStill5 = state.killstreak.tokens;

// 10 more kills (total 11 kills = 55 tokens = 10 + 20 + 25!)
for (let k = 0; k < 10; k++) recordKillstreakKill(state.playerTank);
const tokensAfter11Kills = state.killstreak.tokens;
const unlockedFlags = {
  bomber: state.killstreak.bomberUnlocked,
  a10: state.killstreak.a10Unlocked,
  heli: state.killstreak.heliUnlocked,
};

// Open & verify the Vehicle & Token Menu modal ([K])
const tokenMenuOpened = toggleTokenMenuModal(true);
const tokenMenuVisible = !document.getElementById('token-menu-modal').classList.contains('hidden');
const groundMenuChoices = document.getElementById('token-ground-grid').children.length;
toggleTokenMenuModal(false);
const tokenMenuClosed = document.getElementById('token-menu-modal').classList.contains('hidden');

// Free ground vehicle switch via Vehicle Menu
switchGroundVehicle('leopard');
const switchedTankId = state.playerTank ? state.playerTank.def.id : null;
const tokensAfterFreeSwitch = state.killstreak.tokens;

// Spend 10 -> Bomber (55 -> 45), Spend 20 -> A-10 (45 -> 25), Spend 25 -> Helicopter (25 -> 0)!
// Also verify camera immediately snaps & tracks the Bomber, A-10, Helicopter, and returned Tank!
const spentBomberOk = activateGroundKillstreak('bomber', 'intruder');
const streakBomberId = state.playerPlane ? state.playerPlane.def.id : null;
const tokensAfterBomber = state.killstreak.tokens;
for (let f = 0; f < 10; f++) stepFrame(0.016);
const bomberCamDist = state.playerPlane ? Math.hypot(state.cam.x - state.playerPlane.x, state.cam.y - state.playerPlane.y) : 99999;

const spentA10Ok = activateGroundKillstreak('a10');
const streakA10Id = state.playerPlane ? state.playerPlane.def.id : null;
const tokensAfterA10 = state.killstreak.tokens;
for (let f = 0; f < 10; f++) stepFrame(0.016);
const a10CamDist = state.playerPlane ? Math.hypot(state.cam.x - state.playerPlane.x, state.cam.y - state.playerPlane.y) : 99999;

const spentHeliOk = activateGroundKillstreak('heli', 'apache');
const streakHeliId = state.playerHeli ? state.playerHeli.def.id : null;
const tokensAfterHeli = state.killstreak.tokens;
for (let f = 0; f < 10; f++) stepFrame(0.016);
const heliCamDist = state.playerHeli ? Math.hypot(state.cam.x - state.playerHeli.x, state.cam.y - state.playerHeli.y) : 99999;

// Return to Ground Tank -> camera snaps & tracks tank again!
activateGroundKillstreak('tank');
for (let f = 0; f < 6; f++) stepFrame(0.016);
const returnedTankCamDist = state.playerTank ? Math.hypot(state.cam.x - state.playerTank.x, state.cam.y - state.playerTank.y) : 99999;

// With 0 tokens left, spawning Bomber again must fail!
const blockedAtZero = !activateGroundKillstreak('bomber');

// 4. Artillery >20km + MQ-9 Reaper Drone spotter!
state.selectedMode = 'ground_artillery';
startActiveMission();
const arty = state.playerTank;
const deepHq = state.groundTargets.find((g) => g.team === 'red' && g.alive);
const distM = Math.abs(deepHq.x - arty.x) * PX_TO_M;
const detectWithoutReaper = evaluateTankRadarDetection(arty, deepHq);

const reaper = launchTankAttackDrone(arty);
reaper.x = deepHq.x - 100;
updateDrones(0.05);
const detectWithReaper = evaluateTankRadarDetection(arty, deepHq);
const reaperSpottedHq = Boolean(reaper.spotTarget && Math.abs(reaper.spotTarget.x - arty.x) * PX_TO_M > 20000);
const artyFired = fireTankCannon(arty);

// Verify artillery shell detonates with expanding shockwave, towering explosion burst & wide HE splash!
state.particles.length = 0;
state.shells.length = 0;
const splashVictim = createTank({ defId: 't90m', team: 'red', x: arty.x + 920, facing: -1 });
splashVictim.spawnGrace = 0;
const victimHpBefore = splashVictim.hp;
arty.shellCooldown = 0;
arty.turretElev = 0.05;
arty.aimAngle = -0.05;
fireTankCannon(arty);
const artyShell = state.shells[0];
const shellIsArtillery = Boolean(artyShell && artyShell.isArtillery);
// Position the artillery shell descending 95px off-center from splashVictim so it detonates on the ground via splash!
artyShell.x = splashVictim.x - 95;
artyShell.y = splashVictim.y - 25;
artyShell.vx = 0;
artyShell.vy = 260;
for (let f = 0; f < 25; f++) {
  updateGroundProjectiles(0.016);
  if (state.shells.length === 0) break;
}
const artyShockwaveCount = state.particles.filter((p) => p.isShockwave).length;
const artyBurstCount = state.particles.length;
const artySplashDamagedTank = splashVictim.hp < victimHpBefore;

console.log(JSON.stringify({
  airEscortBlueTrucks,
  airEscortRedRaiders,
  aaVehicleIsAA,
  aaDefendBlueTrucks,
  aaDefendRedPlanes,
  blue8v8,
  red8v8,
  tokensPerKill: TOKENS_PER_KILL,
  tokenCosts: TOKEN_COSTS,
  tokensAfter1Kill,
  bomberBlockedAt5,
  tokensStill5,
  tokensAfter11Kills,
  unlockedFlags,
  tokenMenuOpened,
  tokenMenuVisible,
  groundMenuChoices,
  tokenMenuClosed,
  switchedTankId,
  tokensAfterFreeSwitch,
  spentBomberOk,
  streakBomberId,
  tokensAfterBomber,
  bomberCamDist,
  spentA10Ok,
  streakA10Id,
  tokensAfterA10,
  a10CamDist,
  spentHeliOk,
  streakHeliId,
  tokensAfterHeli,
  heliCamDist,
  returnedTankCamDist,
  blockedAtZero,
  distM,
  withoutReaperReason: detectWithoutReaper.reason,
  withReaperDetected: detectWithReaper.detected,
  reaperSpottedHq,
  artyFired,
  shellIsArtillery,
  artyShockwaveCount,
  artyBurstCount,
  artySplashDamagedTank,
}));
"""
        )
        self.assertGreaterEqual(result["airEscortBlueTrucks"], 5)
        self.assertGreaterEqual(result["airEscortRedRaiders"], 2)
        self.assertTrue(result["aaVehicleIsAA"])
        self.assertGreaterEqual(result["aaDefendBlueTrucks"], 5)
        self.assertGreaterEqual(result["aaDefendRedPlanes"], 2)
        self.assertEqual(result["blue8v8"], 8)
        self.assertEqual(result["red8v8"], 8)
        self.assertEqual(result["tokensPerKill"], 5)
        self.assertEqual(result["tokenCosts"], {"bomber": 10, "a10": 20, "heli": 25})
        self.assertEqual(result["tokensAfter1Kill"], 5)
        self.assertTrue(result["bomberBlockedAt5"])
        self.assertEqual(result["tokensStill5"], 5)
        self.assertEqual(result["tokensAfter11Kills"], 55)
        self.assertTrue(result["unlockedFlags"]["bomber"])
        self.assertTrue(result["unlockedFlags"]["a10"])
        self.assertTrue(result["unlockedFlags"]["heli"])
        self.assertTrue(result["tokenMenuOpened"])
        self.assertTrue(result["tokenMenuVisible"])
        self.assertGreaterEqual(result["groundMenuChoices"], 6)
        self.assertTrue(result["tokenMenuClosed"])
        self.assertEqual(result["switchedTankId"], "leopard")
        self.assertEqual(result["tokensAfterFreeSwitch"], 55)
        self.assertTrue(result["spentBomberOk"])
        self.assertEqual(result["streakBomberId"], "intruder")
        self.assertEqual(result["tokensAfterBomber"], 45)
        self.assertLess(result["bomberCamDist"], 320)
        self.assertTrue(result["spentA10Ok"])
        self.assertEqual(result["streakA10Id"], "a10")
        self.assertEqual(result["tokensAfterA10"], 25)
        self.assertLess(result["a10CamDist"], 320)
        self.assertTrue(result["spentHeliOk"])
        self.assertEqual(result["streakHeliId"], "apache")
        self.assertEqual(result["tokensAfterHeli"], 0)
        self.assertLess(result["heliCamDist"], 320)
        self.assertLess(result["returnedTankCamDist"], 350)
        self.assertTrue(result["blockedAtZero"])
        self.assertGreater(result["distM"], 20000)
        self.assertEqual(result["withoutReaperReason"], "NEED_REAPER")
        self.assertTrue(result["withReaperDetected"])
        self.assertTrue(result["reaperSpottedHq"])
        self.assertTrue(result["artyFired"])
        self.assertTrue(result["shellIsArtillery"])
        self.assertGreaterEqual(result["artyShockwaveCount"], 2)
        self.assertGreaterEqual(result["artyBurstCount"], 50)
        self.assertTrue(result["artySplashDamagedTank"])

    def test_ship_missile_drone_and_tank_single_use_kamikaze_drone(self) -> None:
        result = run_node_module_test(
            """
const { state, resetEntities } = await mod('src/state.js');
const { createShip } = await mod('src/seaEntities.js');
const { createTank } = await mod('src/groundEntities.js');
const {
  launchOrToggleShipDrone,
  cycleShipDroneOrder,
  launchTankAttackDrone,
  updateDrones,
} = await mod('src/drones.js');

// 1. Ship Drone: SCOUT -> ATTACK (fires missiles!) -> DEFEND -> PILOT
resetEntities();
state.theater = 'SEA';
state.gameState = 'PLAYING';
state.selectedMode = 'sea_duel';
const pShip = createShip({ defId: 'arleigh', team: 'blue', isPlayer: true, x: 3000, facing: 1 });
const eShip = createShip({ defId: 'viper', team: 'red', x: 4200, facing: -1 });
state.playerShip = pShip;
const shipDrone = launchOrToggleShipDrone(pShip);
const isSeahawk = Boolean(shipDrone.isSeahawk && shipDrone.callsign === 'SEAHAWK');
const initMode = shipDrone.mode;
const initMsls = shipDrone.missileAmmo;
const nextMode = cycleShipDroneOrder(pShip); // ATTACK
shipDrone.x = eShip.x - 400;
shipDrone.mslCooldown = 0;
updateDrones(0.05);
const shipDroneFiredMissile = shipDrone.missileAmmo < initMsls && state.missiles.length > 0;
const defendMode = cycleShipDroneOrder(pShip); // DEFEND

// 2. Tank Kamikaze Attack Drone: strictly 1 ammo, crashes into enemy tank!
resetEntities();
state.theater = 'GROUND';
state.gameState = 'PLAYING';
state.selectedMode = 'ground_duel';
const pTank = createTank({ defId: 'abrams', team: 'blue', isPlayer: true, x: 4200, facing: 1 });
const eTank = createTank({ defId: 't90m', team: 'red', x: 5000, facing: -1 });
state.playerTank = pTank;
eTank.spawnGrace = 0;
const tankDroneAmmoBefore = pTank.attackDroneAmmo;
const fpv = launchTankAttackDrone(pTank);
const tankDroneAmmoAfter = pTank.attackDroneAmmo;
fpv.manualControl = false; // auto-home into enemy tank
fpv.target = eTank;
for (let f = 0; f < 220; f++) {
  updateDrones(0.016);
  if (!fpv.alive) break;
}
const fpvDamagedEnemyTank = eTank.hp < eTank.hpMax;
const secondLaunchBlocked = launchTankAttackDrone(pTank) === null;

console.log(JSON.stringify({
  isSeahawk,
  initMode,
  initMsls,
  nextMode,
  shipDroneFiredMissile,
  defendMode,
  tankDroneAmmoBefore,
  tankDroneAmmoAfter,
  fpvDamagedEnemyTank,
  secondLaunchBlocked,
}));
"""
        )
        self.assertTrue(result["isSeahawk"])
        self.assertEqual(result["initMode"], "SCOUT")
        self.assertEqual(result["initMsls"], 6)
        self.assertEqual(result["nextMode"], "ATTACK")
        self.assertTrue(result["shipDroneFiredMissile"])
        self.assertEqual(result["defendMode"], "DEFEND")
        self.assertEqual(result["tankDroneAmmoBefore"], 1)
        self.assertEqual(result["tankDroneAmmoAfter"], 0)
        self.assertTrue(result["fpvDamagedEnemyTank"])
        self.assertTrue(result["secondLaunchBlocked"])

    def test_submarines_deep_sea_radar_2km_visibility_and_tv_missiles(self) -> None:
        result = run_node_module_test(
            """
const { PX_TO_M } = await mod('src/constants.js');
const { state, resetEntities } = await mod('src/state.js');
const {
  createShip,
  evaluateShipRadarDetection,
  fireSubmarineTVMissile,
  cycleTVMissileSpeed,
  fireShipTorpedo,
} = await mod('src/seaEntities.js');
const { updateShips } = await mod('src/seaPhysics.js');
const { updateProjectilesAndMissiles } = await mod('src/physics.js');

resetEntities();
state.theater = 'SEA';
state.gameState = 'PLAYING';
state.selectedMode = 'sea_duel';
const sub = createShip({ defId: 'virginia', team: 'blue', isPlayer: true, x: 4000, facing: 1 });
const ddg = createShip({ defId: 'arleigh', team: 'red', x: 6400, facing: -1 }); // 2400px = 3000m > 2km!
state.playerShip = sub;

// Surfaced: 100% visibility + TV-guided missile launches and responds to player steering!
updateShips(0.016);
const surfaceVis = sub.visibilityRatio;
const tvSurfaceLaunch = fireSubmarineTVMissile(sub);
const tvMsl = state.activeGuidedMissile;
const tvSpeed = tvMsl.speed;
const tvMaxSpeed = tvMsl.maxSpeed;
const tvAngBefore = tvMsl.angle;
state.keys['ArrowDown'] = true;
updateProjectilesAndMissiles(0.1);
state.keys['ArrowDown'] = false;
const tvSteeredByPlayer = tvMsl.angle !== tvAngBefore;
// Test changeable TV-guided missile speeds: PRECISION (slow) -> HYPER (fast) -> cycle back!
const slowGear = cycleTVMissileSpeed(tvMsl, 0);
const tvSlowSpeed = tvMsl.speed;
const tvSlowTurnRate = tvMsl.turnRate;
const fastGear = cycleTVMissileSpeed(tvMsl, 2);
const tvFastSpeed = tvMsl.speed;
const tvFastMaxSpeed = tvMsl.maxSpeed;
// Braking from fast speed down when switching to PRECISION
tvMsl.maxSpeed = slowGear.maxSpeed;
updateProjectilesAndMissiles(0.2);
const tvBrakedSpeed = tvMsl.speed;
state.activeGuidedMissile = null;

// Submerged: ~25% visibility, TV missile BLOCKED, torpedoes WORK, Deep Sea Radar strictly <= 2km!
sub.depth = 180;
sub.asmCooldown = 0;
updateShips(0.016);
const subVis = sub.visibilityRatio;
const tvBlockedSubmerged = !fireSubmarineTVMissile(sub);
const torpWorksSubmerged = fireShipTorpedo(sub);
const subTorpSpeed = state.torpedoes[state.torpedoes.length - 1].speed;
fireShipTorpedo(ddg);
const ddgTorpSpeed = state.torpedoes[state.torpedoes.length - 1].speed;

// Enemy destroyer at 3000m (> 2km) CANNOT detect submerged sub!
const detAt3km = evaluateShipRadarDetection(ddg, sub);
// Move destroyer to 1500m (1200px <= 2km) -> Deep Sea Radar DETECTS submerged sub!
ddg.x = sub.x + 1200;
const detAt1_5km = evaluateShipRadarDetection(ddg, sub);

console.log(JSON.stringify({
  surfaceVis,
  tvSurfaceLaunch,
  tvSpeed,
  tvMaxSpeed,
  tvSteeredByPlayer,
  tvSlowMode: slowGear.id,
  tvSlowSpeed,
  tvSlowTurnRate,
  tvFastMode: fastGear.id,
  tvFastSpeed,
  tvFastMaxSpeed,
  tvBrakedSpeed,
  subVis,
  tvBlockedSubmerged,
  torpWorksSubmerged,
  subTorpSpeed,
  ddgTorpSpeed,
  detAt3kmDetected: detAt3km.detected,
  detAt3kmReason: detAt3km.reason,
  detAt1_5kmDetected: detAt1_5km.detected,
  detAt1_5kmViaDeepSonar: Boolean(detAt1_5km.viaDeepSeaRadar),
  distAt1_5kmM: Math.abs(ddg.x - sub.x) * PX_TO_M,
}));
"""
        )
        self.assertEqual(result["surfaceVis"], 1.0)
        self.assertTrue(result["tvSurfaceLaunch"])
        self.assertGreaterEqual(result["tvSpeed"], 780)
        self.assertGreaterEqual(result["tvMaxSpeed"], 1080)
        self.assertTrue(result["tvSteeredByPlayer"])
        self.assertEqual(result["tvSlowMode"], "PRECISION")
        self.assertLess(result["tvSlowSpeed"], result["tvSpeed"])
        self.assertGreater(result["tvSlowTurnRate"], 6.0)
        self.assertEqual(result["tvFastMode"], "HYPER")
        self.assertGreater(result["tvFastSpeed"], result["tvSpeed"])
        self.assertGreaterEqual(result["tvFastMaxSpeed"], 1480)
        self.assertLess(result["tvBrakedSpeed"], result["tvFastSpeed"])
        self.assertAlmostEqual(result["subVis"], 0.25, places=2)
        self.assertTrue(result["tvBlockedSubmerged"])
        self.assertTrue(result["torpWorksSubmerged"])
        self.assertGreaterEqual(result["subTorpSpeed"], 430)
        self.assertGreater(result["subTorpSpeed"], result["ddgTorpSpeed"])
        self.assertFalse(result["detAt3kmDetected"])
        self.assertEqual(result["detAt3kmReason"], "SUBMERGED_DEEP_SONAR_2KM")
        self.assertTrue(result["detAt1_5kmDetected"])
        self.assertTrue(result["detAt1_5kmViaDeepSonar"])
        self.assertLessEqual(result["distAt1_5kmM"], 2000)

    def test_helicopter_theater_and_combined_arms_modes(self) -> None:
        summary = run_node_module_test(
            """
const { initGame, stepFrame } = await mod('src/main.js');
const { state } = await mod('src/state.js');
const { setTheater, startActiveMission } = await mod('src/scenarios.js');
const { getCombinedTeamCategoryCounts } = await mod('src/combined.js');

initGame();

// 1. Helicopter Theater (all 6 modes)
setTheater('HELI');
for (let f = 0; f < 10; f++) stepFrame(0.016);
const heliMenuCount = state.helicopters.filter((h) => h.alive).length;
const heliModes = ['heli_dogfight', 'heli_duel', 'heli_ffa', 'heli_overpowered', 'heli_strike', 'heli_academy'];
const heliOut = {};
for (const m of heliModes) {
  state.selectedMode = m;
  startActiveMission();
  for (let f = 0; f < 40; f++) stepFrame(0.016);
  heliOut[m] = {
    playerAlive: Boolean(state.playerHeli && state.playerHeli.alive),
    playerOp: Boolean(state.playerHeli && state.playerHeli.isOverpowered),
    aiOpCount: state.helicopters.filter((h) => !h.isPlayer && h.isOverpowered).length,
    nanCount: state.helicopters.filter((h) => Number.isNaN(h.x) || Number.isNaN(h.y)).length,
  };
}

// 2. Combined Arms Mashup Theater (all 5 modes)
setTheater('COMBINED');
state.selectedCombinedCat = 'plane';
const combModes = ['combined_8v8', 'combined_4v4', 'combined_ffa', 'combined_no_sea', 'combined_academy'];
const combOut = {};
for (const m of combModes) {
  state.selectedMode = m;
  startActiveMission();
  const blueStart = getCombinedTeamCategoryCounts('blue');
  const redStart = getCombinedTeamCategoryCounts('red');
  for (let f = 0; f < 40; f++) stepFrame(0.016);
  combOut[m] = {
    blueStart,
    redStart,
    totalShips: state.ships.length,
    nanCount:
      state.planes.filter((p) => Number.isNaN(p.x)).length +
      state.helicopters.filter((h) => Number.isNaN(h.x)).length +
      state.tanks.filter((t) => Number.isNaN(t.x)).length +
      state.ships.filter((s) => Number.isNaN(s.x)).length,
  };
}

console.log(JSON.stringify({ heliMenuCount, heliOut, combOut }));
"""
        )
        self.assertGreaterEqual(summary["heliMenuCount"], 8)
        for m in ("heli_dogfight", "heli_duel", "heli_ffa", "heli_overpowered", "heli_strike", "heli_academy"):
            with self.subTest(heli_mode=m):
                info = summary["heliOut"][m]
                self.assertTrue(info["playerAlive"])
                self.assertEqual(info["aiOpCount"], 0)
                self.assertEqual(info["nanCount"], 0)
                self.assertEqual(info["playerOp"], m == "heli_overpowered")

        # 4v4 Combined strictly 1 of each category per team!
        c4 = summary["combOut"]["combined_4v4"]
        self.assertEqual(c4["blueStart"], {"plane": 1, "heli": 1, "ground": 1, "sea": 1})
        self.assertEqual(c4["redStart"], {"plane": 1, "heli": 1, "ground": 1, "sea": 1})
        # 8v8 Combined = 2 of each category per team (8v8)!
        c8 = summary["combOut"]["combined_8v8"]
        self.assertEqual(c8["blueStart"], {"plane": 2, "heli": 2, "ground": 2, "sea": 2})
        self.assertEqual(c8["redStart"], {"plane": 2, "heli": 2, "ground": 2, "sea": 2})
        # Air + Heli + Ground Only = zero ships!
        cns = summary["combOut"]["combined_no_sea"]
        self.assertEqual(cns["totalShips"], 0)
        self.assertGreater(cns["blueStart"]["plane"], 0)
        self.assertGreater(cns["blueStart"]["heli"], 0)
        self.assertGreater(cns["blueStart"]["ground"], 0)
        for m in ("combined_8v8", "combined_4v4", "combined_ffa", "combined_no_sea", "combined_academy"):
            self.assertEqual(summary["combOut"][m]["nanCount"], 0)

    def test_multiplayer_lobby_module_and_mobile_detection(self) -> None:
        result = run_node_module_test(
            """
const { state, detectMobileDevice } = await mod('src/state.js');
const { toggleMobileControls } = await mod('src/input.js');
const {
  MAX_LOBBY_PLAYERS,
  clearLocalLobbies,
  getAllLobbyModes,
  createLobby,
  joinLobbyByCode,
  addLobbyMember,
  toggleMemberTeam,
  setLobbyTeamMode,
  setLobbyMode,
  setLobbyVisibility,
  getPublicLobbies,
  quickPlayJoin,
  launchLobbyMatch,
} = await mod('src/multiplayer.js');

clearLocalLobbies();

// 1. Private vs Public visibility + Quick Play random public matchmaking
const privLobby = createLobby({ hostName: 'SECRET-1', modeId: 'duel', teamMode: 'TEAMS', visibility: 'PRIVATE' });
const publicCountWithOnlyPriv = getPublicLobbies().length;
const qpBlockedOnlyPriv = quickPlayJoin({ playerName: 'SEEKER', autoCreatePublic: false });

const pubA = createLobby({ hostName: 'PUB-A', modeId: 'sea_dogfight', teamMode: 'TEAMS', visibility: 'PUBLIC' });
const pubB = createLobby({ hostName: 'PUB-B', modeId: 'ground_ffa', teamMode: 'FFA', visibility: 'PUBLIC' });
const publicCodesVisible = getPublicLobbies().map((l) => l.code);
const qpPickFirst = quickPlayJoin({ playerName: 'QP-1', autoCreatePublic: false, randomFn: () => 0.0 });
const qpPickSecond = quickPlayJoin({ playerName: 'QP-2', autoCreatePublic: false, randomFn: () => 0.99 });

// Flipping pubA to PRIVATE hides it from public list!
setLobbyVisibility(pubA, 'PRIVATE');
const publicCodesAfterHide = getPublicLobbies().map((l) => l.code);

// Quick Play autoCreatePublic=true spins up a random PUBLIC game when no open public lobbies exist!
clearLocalLobbies();
const privOnly = createLobby({ hostName: 'LOCKED', modeId: 'duel', visibility: 'PRIVATE' });
const qpAuto = quickPlayJoin({ playerName: 'SOLO-QP', autoCreatePublic: true });

// 2. Multiplayer Lobby: Create, Join, 8-player cap, Custom Teams <-> FFA, All Modes!
const lobby = createLobby({ hostName: 'HOST-1', modeId: 'combined_4v4', teamMode: 'TEAMS', visibility: 'PUBLIC' });
const joined = joinLobbyByCode(lobby.code, 'FRIEND-2');
for (let i = 3; i <= 8; i++) addLobbyMember(lobby, `ALLY-${i}`, true);
const overflow = addLobbyMember(lobby, 'NINTH-BLOCKED', true);

const p2 = lobby.players[1];
const p2TeamBefore = p2.team;
toggleMemberTeam(lobby, p2.id);
const p2TeamAfter = p2.team;

setLobbyTeamMode(lobby, 'FFA');
const allFfaTeams = lobby.players.every((p) => p.team === 'ffa');
const modeCount = getAllLobbyModes().length;
const setHeliModeOk = setLobbyMode(lobby, 'heli_strike');
const launched = launchLobbyMatch(lobby);

// Mobile Device Auto-Detection + Manual Mobile Toggle
globalThis.navigator = { maxTouchPoints: 5, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0)' };
const detectedMobile = detectMobileDevice();
state.gameState = 'PLAYING';
toggleMobileControls();
const touchUiVisible = !document.getElementById('touch-ui').classList.contains('hidden');

console.log(JSON.stringify({
  maxCap: MAX_LOBBY_PLAYERS,
  privVisibility: privLobby.visibility,
  publicCountWithOnlyPriv,
  qpBlockedOnlyPrivOk: qpBlockedOnlyPriv.ok,
  privHiddenFromPublicList: !publicCodesVisible.includes(privLobby.code),
  publicListCount: publicCodesVisible.length,
  qpPickFirstCode: qpPickFirst.lobby ? qpPickFirst.lobby.code : null,
  qpPickSecondCode: qpPickSecond.lobby ? qpPickSecond.lobby.code : null,
  pubACode: pubA.code,
  pubBCode: pubB.code,
  publicCodesAfterHide,
  qpAutoOk: qpAuto.ok,
  qpAutoCreated: qpAuto.created,
  qpAutoIsPublic: Boolean(qpAuto.lobby && qpAuto.lobby.visibility === 'PUBLIC'),
  qpAutoAvoidedPriv: Boolean(qpAuto.lobby && qpAuto.lobby.code !== privOnly.code),
  qpAutoPlayers: qpAuto.lobby ? qpAuto.lobby.players.length : 0,
  joinOk: joined.ok,
  playerCount: lobby.players.length,
  overflowOk: overflow.ok,
  p2Swapped: p2TeamBefore !== p2TeamAfter,
  allFfaTeams,
  modeCount,
  setHeliModeOk,
  launched,
  launchedVisibility: state.activeLobbyMatch ? state.activeLobbyMatch.visibility : null,
  stateAfterLaunch: { theater: state.theater, mode: state.selectedMode },
  detectedMobile,
  touchUiVisible,
}));
"""
        )
        self.assertEqual(result["maxCap"], 8)
        self.assertEqual(result["privVisibility"], "PRIVATE")
        self.assertEqual(result["publicCountWithOnlyPriv"], 0)
        self.assertFalse(result["qpBlockedOnlyPrivOk"])
        self.assertTrue(result["privHiddenFromPublicList"])
        self.assertEqual(result["publicListCount"], 2)
        self.assertEqual(result["qpPickFirstCode"], result["pubACode"])
        self.assertEqual(result["qpPickSecondCode"], result["pubBCode"])
        self.assertEqual(result["publicCodesAfterHide"], [result["pubBCode"]])
        self.assertTrue(result["qpAutoOk"])
        self.assertTrue(result["qpAutoCreated"])
        self.assertTrue(result["qpAutoIsPublic"])
        self.assertTrue(result["qpAutoAvoidedPriv"])
        self.assertGreaterEqual(result["qpAutoPlayers"], 4)
        self.assertTrue(result["joinOk"])
        self.assertEqual(result["playerCount"], 8)
        self.assertFalse(result["overflowOk"])
        self.assertTrue(result["p2Swapped"])
        self.assertTrue(result["allFfaTeams"])
        self.assertGreaterEqual(result["modeCount"], 30)
        self.assertTrue(result["setHeliModeOk"])
        self.assertTrue(result["launched"])
        self.assertEqual(result["launchedVisibility"], "PUBLIC")
        self.assertEqual(result["stateAfterLaunch"], {"theater": "HELI", "mode": "heli_strike"})
        self.assertTrue(result["detectedMobile"])
        self.assertTrue(result["touchUiVisible"])

    def test_sea_token_war_seaplane_independence_x_reaper_and_seahawk_stealth(self) -> None:
        result = run_node_module_test(
            """
const { PX_TO_M } = await mod('src/constants.js');
const { state, recordKillstreakKill, TOKENS_PER_KILL, SEA_TOKEN_COSTS } = await mod('src/state.js');
const { initGame, stepFrame } = await mod('src/main.js');
const { setTheater, startActiveMission } = await mod('src/scenarios.js');
const { createPlane, togglePlaneStealth } = await mod('src/entities.js');
const { createShip, evaluateShipRadarDetection, fireShipCannon } = await mod('src/seaEntities.js');
const { createTank, evaluateTankRadarDetection } = await mod('src/groundEntities.js');
const { evaluateRadarDetection } = await mod('src/avionics.js');
const { fireCannon, fireMissile } = await mod('src/weapons.js');
const { activateSeaTokenVehicle, switchSeaShip } = await mod('src/seaCombat.js');
const { updateSeaProjectiles } = await mod('src/seaPhysics.js');
const { launchOrToggleShipDrone, cycleShipDroneOrder, updateDrones } = await mod('src/drones.js');
const { toggleTokenMenuModal } = await mod('src/input.js');

initGame();
setTheater('SEA');
state.selectedMode = 'sea_token_war';
startActiveMission();

const blueShips8v8 = state.ships.filter((s) => s.team === 'blue' && s.alive).length;
const redShips8v8 = state.ships.filter((s) => s.team === 'red' && s.alive).length;

// 1 kill = +5 tokens -> Seaplane (10) rejected!
recordKillstreakKill(state.playerShip);
const tokensAfter1 = state.killstreak.tokens;
const seaplaneBlockedAt5 = !activateSeaTokenVehicle('seaplane');

// 10 more kills -> 11 kills total = 55 tokens (= 10 + 20 + 25)!
for (let k = 0; k < 10; k++) recordKillstreakKill(state.playerShip);
const tokensAt55 = state.killstreak.tokens;

// Verify [K] Token Menu renders Sea Warship Switcher & Elite Sea Units
const seaMenuOpen = toggleTokenMenuModal(true);
const seaMenuCardTitle3 = document.getElementById('token-card3-title').textContent;
const seaShipGridCount = document.getElementById('token-ground-grid').children.length;
toggleTokenMenuModal(false);

// Free Warship Switch -> 0 tokens spent!
switchSeaShip('kraken');
const switchedShipId = state.playerShip ? state.playerShip.def.id : null;
const tokensAfterFreeShip = state.killstreak.tokens;

// 1. SEAPLANE (10 TOKENS): 4 torpedoes, dual cannons (2 rounds/shot), 10 flares, 2 missiles + camera tracks!
const spawnedSeaplane = activateSeaTokenVehicle('seaplane');
const tokensAfterSeaplane = state.killstreak.tokens;
const sp = state.playerPlane;
const spStats = {
  id: sp.def.id,
  torps: sp.torpAmmo,
  msls: sp.asmAmmo,
  flares: sp.cmAmmo,
};
state.bullets.length = 0;
fireCannon(sp);
const seaplaneDualCannonShots = state.bullets.length;
for (let f = 0; f < 8; f++) stepFrame(0.016);
const seaplaneCamDist = Math.hypot(state.cam.x - sp.x, state.cam.y - sp.y);

// 2. INDEPENDENCE X (20 TOKENS): Explosive Artillery Cannon, 10 missiles, 8 torpedoes, 3-mode MQ-9 Reaper!
const spawnedIndX = activateSeaTokenVehicle('independence_x');
const tokensAfterIndX = state.killstreak.tokens;
const indX = state.playerShip;
const indStats = {
  id: indX.def.id,
  asm: indX.asmAmmo,
  torp: indX.torpAmmo,
  isArty: Boolean(indX.def.isNavalArtillery),
};

// Verify explosive artillery shell detonation on Independence X (shockwave rings + splash!)
state.particles.length = 0;
state.shells.length = 0;
const artyVictim = createShip({ defId: 'arleigh', team: 'red', x: indX.x + 1100, facing: -1 });
artyVictim.spawnGrace = 0;
const artyVictimHp0 = artyVictim.hp;
fireShipCannon(indX);
const navShell = state.shells[0];
navShell.x = artyVictim.x - 90;
navShell.y = artyVictim.y - 25;
navShell.vx = 0;
navShell.vy = 260;
for (let f = 0; f < 25; f++) {
  updateSeaProjectiles(0.016);
  if (state.shells.length === 0) break;
}
const indArtyShockwaves = state.particles.filter((p) => p.isShockwave).length;
const indArtySplashHit = artyVictim.hp < artyVictimHp0;

// MQ-9 Reaper: Mode 1 ATTACK (4 missiles -> returns to ship & reloads -> can redeploy!)
state.drones.length = 0;
state.missiles.length = 0;
// Keep only one clean enemy target ship for deterministic Reaper tests
state.ships = state.ships.filter((s) => s === indX);
const foeNear = createShip({ defId: 'viper', team: 'red', x: indX.x + 1500, facing: -1 });
const reaper1 = launchOrToggleShipDrone(indX);
const reaperInitMode = reaper1.mode;
const reaperInitMissiles = reaper1.missileAmmo;
// Fire all 4 missiles in ATTACK mode
for (let step = 0; step < 30; step++) {
  reaper1.mslCooldown = 0;
  reaper1.x = foeNear.x - 500;
  updateDrones(0.05);
  if (reaper1.returningToShip) break;
}
const attackEnteredRtb = Boolean(reaper1.returningToShip && reaper1.missileAmmo === 0);
// Fly Reaper back to Independence X to complete reload
reaper1.x = indX.x + 40;
reaper1.y = indX.y - 46;
updateDrones(0.05);
const reloadedCountAfterAttack = indX.reaperReloadCount || 0;

// Redeploy fresh Reaper (4/4 missiles) -> Cycle to DEFEND (<= 5km check + reload!)
const reaper2 = launchOrToggleShipDrone(indX);
const redeployedMissiles = reaper2.missileAmmo;
const modeDefend = cycleShipDroneOrder(indX);
state.missiles.length = 0;
// Place enemy ship at 7 km (> 5 km) -> DEFEND must NOT fire!
foeNear.x = indX.x + (7000 / PX_TO_M);
reaper2.mslCooldown = 0;
updateDrones(0.05);
const defendIgnoredBeyond5km = reaper2.missileAmmo === 4;
// Move enemy ship inside 5 km (3.5 km) -> DEFEND shoots all 4 missiles & returns to reload!
foeNear.x = indX.x + (3500 / PX_TO_M);
for (let step = 0; step < 25; step++) {
  reaper2.mslCooldown = 0;
  updateDrones(0.05);
  if (reaper2.returningToShip) break;
}
const defendFiredAll4AndRtb = Boolean(reaper2.returningToShip && reaper2.missileAmmo === 0);
reaper2.x = indX.x + 30;
reaper2.y = indX.y - 46;
updateDrones(0.05);
const reloadedCountAfterDefend = indX.reaperReloadCount || 0;

// Redeploy & Cycle to ARTILLERY CALL -> fly forward & press [SPACE] to remotely fire Independence X Artillery!
const reaper3 = launchOrToggleShipDrone(indX);
cycleShipDroneOrder(indX); // DEFEND
const modeArtyCall = cycleShipDroneOrder(indX); // ARTILLERY CALL
const artyCallManual = Boolean(reaper3.manualControl && state.activeDrone === reaper3);
reaper3.x = foeNear.x - 100;
indX.shellCooldown = 0;
state.shells.length = 0;
state.keys['Space'] = true;
updateDrones(0.05);
state.keys['Space'] = false;
const remoteArtyFired = state.shells.some((sh) => sh.owner === indX && sh.isArtillery);

// 3. SEA HAWK PLANE (30 TOKENS): 8 fire-and-forget missiles, Stealth Mode (blocks ALL radars!), heavy cannon + camera tracks!
const spawnedHawk = activateSeaTokenVehicle('seahawk_plane');
const tokensAfterHawk = state.killstreak.tokens;
const hawk = state.playerPlane;
const hawkStats = {
  id: hawk.def.id,
  fafMissiles: hawk.asmAmmo,
  stealthDefaultOn: Boolean(hawk.stealthActive),
};
for (let f = 0; f < 8; f++) stepFrame(0.016);
const hawkCamDist = Math.hypot(state.cam.x - hawk.x, state.cam.y - hawk.y);

// Radar invisibility test against Ship radar, Fighter radar, and Tank radar!
const scannerShip = createShip({ defId: 'arleigh', team: 'red', x: hawk.x + 1200, facing: -1 });
const scannerJet = createPlane({ defId: 'f14', team: 'red', x: hawk.x + 1000, y: hawk.y, angle: Math.PI, airborne: true });
const scannerTank = createTank({ defId: 'abrams', team: 'red', x: hawk.x + 800, facing: -1 });
const shipDetStealth = evaluateShipRadarDetection(scannerShip, hawk);
const jetDetStealth = evaluateRadarDetection(scannerJet, hawk);
const tankDetStealth = evaluateTankRadarDetection(scannerTank, hawk);

// Toggle Stealth Mode OFF -> now radar detects Sea Hawk!
togglePlaneStealth(hawk);
const shipDetNoStealth = evaluateShipRadarDetection(scannerShip, hawk);
togglePlaneStealth(hawk); // Toggle back ON

// Fire Fire-and-Forget Missile & Heavy Cannon
state.missiles.length = 0;
state.bullets.length = 0;
const fafFired = fireMissile(hawk, null);
const fafActiveRadar = Boolean(state.missiles[0] && state.missiles[0].activeRadar && state.missiles[0].isFireAndForget);
fireCannon(hawk);
const hawkCannonDmg = state.bullets[0] ? state.bullets[0].dmg : 0;

// 0 tokens remaining -> spawning Seaplane blocked!
const blockedAtZero = !activateSeaTokenVehicle('seaplane');

console.log(JSON.stringify({
  tokensPerKill: TOKENS_PER_KILL,
  seaCosts: SEA_TOKEN_COSTS,
  blueShips8v8,
  redShips8v8,
  tokensAfter1,
  seaplaneBlockedAt5,
  tokensAt55,
  seaMenuOpen,
  seaMenuCardTitle3,
  seaShipGridCount,
  switchedShipId,
  tokensAfterFreeShip,
  spawnedSeaplane,
  tokensAfterSeaplane,
  spStats,
  seaplaneDualCannonShots,
  seaplaneCamDist,
  spawnedIndX,
  tokensAfterIndX,
  indStats,
  indArtyShockwaves,
  indArtySplashHit,
  reaperInitMode,
  reaperInitMissiles,
  attackEnteredRtb,
  reloadedCountAfterAttack,
  redeployedMissiles,
  modeDefend,
  defendIgnoredBeyond5km,
  defendFiredAll4AndRtb,
  reloadedCountAfterDefend,
  modeArtyCall,
  artyCallManual,
  remoteArtyFired,
  spawnedHawk,
  tokensAfterHawk,
  hawkStats,
  hawkCamDist,
  shipDetStealth,
  jetDetStealth,
  tankDetStealth,
  shipDetNoStealthDetected: shipDetNoStealth.detected,
  fafFired,
  fafActiveRadar,
  hawkCannonDmg,
  blockedAtZero,
}));
"""
        )
        self.assertEqual(result["tokensPerKill"], 5)
        self.assertEqual(result["seaCosts"], {"seaplane": 10, "independence_x": 20, "seahawk_plane": 25})
        self.assertEqual(result["blueShips8v8"], 8)
        self.assertEqual(result["redShips8v8"], 8)
        self.assertEqual(result["tokensAfter1"], 5)
        self.assertTrue(result["seaplaneBlockedAt5"])
        self.assertEqual(result["tokensAt55"], 55)
        self.assertTrue(result["seaMenuOpen"])
        self.assertIn("SEA HAWK", result["seaMenuCardTitle3"])
        self.assertGreaterEqual(result["seaShipGridCount"], 4)
        self.assertEqual(result["switchedShipId"], "kraken")
        self.assertEqual(result["tokensAfterFreeShip"], 55)
        # Seaplane (10 tokens)
        self.assertTrue(result["spawnedSeaplane"])
        self.assertEqual(result["tokensAfterSeaplane"], 45)
        self.assertEqual(result["spStats"], {"id": "seaplane", "torps": 4, "msls": 2, "flares": 10})
        self.assertEqual(result["seaplaneDualCannonShots"], 2)
        self.assertLess(result["seaplaneCamDist"], 320)
        # Independence X (20 tokens) + 3-mode MQ-9 Reaper
        self.assertTrue(result["spawnedIndX"])
        self.assertEqual(result["tokensAfterIndX"], 25)
        self.assertEqual(result["indStats"], {"id": "independence_x", "asm": 10, "torp": 8, "isArty": True})
        self.assertGreaterEqual(result["indArtyShockwaves"], 2)
        self.assertTrue(result["indArtySplashHit"])
        self.assertEqual(result["reaperInitMode"], "ATTACK")
        self.assertEqual(result["reaperInitMissiles"], 4)
        self.assertTrue(result["attackEnteredRtb"])
        self.assertEqual(result["reloadedCountAfterAttack"], 1)
        self.assertEqual(result["redeployedMissiles"], 4)
        self.assertEqual(result["modeDefend"], "DEFEND")
        self.assertTrue(result["defendIgnoredBeyond5km"])
        self.assertTrue(result["defendFiredAll4AndRtb"])
        self.assertEqual(result["reloadedCountAfterDefend"], 2)
        self.assertEqual(result["modeArtyCall"], "ARTILLERY CALL")
        self.assertTrue(result["artyCallManual"])
        self.assertTrue(result["remoteArtyFired"])
        # Sea Hawk Plane (30 tokens) + Stealth Mode + 8 Fire-and-Forget Missiles + Good Cannon
        self.assertTrue(result["spawnedHawk"])
        self.assertEqual(result["tokensAfterHawk"], 0)
        self.assertEqual(result["hawkStats"], {"id": "seahawk_plane", "fafMissiles": 8, "stealthDefaultOn": True})
        self.assertLess(result["hawkCamDist"], 320)
        self.assertFalse(result["shipDetStealth"]["detected"])
        self.assertEqual(result["shipDetStealth"]["reason"], "STEALTH")
        self.assertFalse(result["jetDetStealth"]["detected"])
        self.assertEqual(result["jetDetStealth"]["reason"], "STEALTH")
        self.assertFalse(result["tankDetStealth"]["detected"])
        self.assertEqual(result["tankDetStealth"]["reason"], "STEALTH")
        self.assertTrue(result["shipDetNoStealthDetected"])
        self.assertTrue(result["fafFired"])
        self.assertTrue(result["fafActiveRadar"])
        self.assertGreaterEqual(result["hawkCannonDmg"], 24)
        self.assertTrue(result["blockedAtZero"])

    def test_bomber_and_strike_difficulty_modes(self) -> None:
        result = run_node_module_test(
            """
const { state, setStrikeDifficulty } = await mod('src/state.js');
const { initGame } = await mod('src/main.js');
const { setTheater, startActiveMission } = await mod('src/scenarios.js');
const { updateMenuTextForTheater } = await mod('src/hud.js');

initGame();

// Verify difficulty button visibility in Hangar (shown for Bomber/Strike modes, hidden for standard dogfight)
setTheater('AIR');
state.selectedMode = 'dogfight';
updateMenuTextForTheater();
const hiddenInDogfight = document.getElementById('btn-toggle-difficulty').classList.contains('hidden');

setTheater('SEA');
state.selectedMode = 'sea_bomber';
updateMenuTextForTheater();
const shownInSeaBomber = !document.getElementById('btn-toggle-difficulty').classList.contains('hidden');

// Compare EASY vs ACE across Sea Carrier Bomber, Ground Convoy Strike, Ground Base Bombing, and Heli Strike!
setStrikeDifficulty('EASY');
setTheater('SEA');
state.selectedMode = 'sea_bomber';
startActiveMission();
const seaEasy = { lives: state.match.playerLives, ships: state.ships.length, hp0: state.ships[0].hpMax };

setStrikeDifficulty('ACE');
startActiveMission();
const seaAce = { lives: state.match.playerLives, ships: state.ships.length, hp0: state.ships[0].hpMax };

setStrikeDifficulty('EASY');
setTheater('GROUND');
state.selectedMode = 'ground_convoy';
startActiveMission();
const convoyEasy = { lives: state.match.playerLives, escorts: state.planes.filter((p) => p.team === 'red').length };

setStrikeDifficulty('ACE');
startActiveMission();
const convoyAce = { lives: state.match.playerLives, escorts: state.planes.filter((p) => p.team === 'red').length };

setStrikeDifficulty('EASY');
state.selectedMode = 'ground_base';
startActiveMission();
const baseEasy = { lives: state.match.playerLives, sams: state.groundTargets.filter((g) => g.hasSAM).length, cap: state.planes.filter((p) => p.team === 'red').length };

setStrikeDifficulty('ACE');
startActiveMission();
const baseAce = { lives: state.match.playerLives, sams: state.groundTargets.filter((g) => g.hasSAM).length, cap: state.planes.filter((p) => p.team === 'red').length };

setStrikeDifficulty('EASY');
setTheater('HELI');
state.selectedMode = 'heli_strike';
startActiveMission();
const heliEasy = { lives: state.match.playerLives, tanks: state.tanks.length, sams: state.groundTargets.filter((g) => g.hasSAM).length };

setStrikeDifficulty('ACE');
startActiveMission();
const heliAce = { lives: state.match.playerLives, tanks: state.tanks.length, sams: state.groundTargets.filter((g) => g.hasSAM).length };

// Reset back to NORMAL
setStrikeDifficulty('NORMAL');

console.log(JSON.stringify({
  hiddenInDogfight,
  shownInSeaBomber,
  seaEasy,
  seaAce,
  convoyEasy,
  convoyAce,
  baseEasy,
  baseAce,
  heliEasy,
  heliAce,
}));
"""
        )
        self.assertTrue(result["hiddenInDogfight"])
        self.assertTrue(result["shownInSeaBomber"])
        self.assertEqual(result["seaEasy"]["lives"], 5)
        self.assertEqual(result["seaAce"]["lives"], 2)
        self.assertGreater(result["seaAce"]["ships"], result["seaEasy"]["ships"])
        self.assertGreater(result["seaAce"]["hp0"], result["seaEasy"]["hp0"])
        self.assertEqual(result["convoyEasy"]["lives"], 5)
        self.assertEqual(result["convoyAce"]["lives"], 2)
        self.assertGreater(result["convoyAce"]["escorts"], result["convoyEasy"]["escorts"])
        self.assertEqual(result["baseEasy"]["sams"], 2)
        self.assertEqual(result["baseAce"]["sams"], 3)
        self.assertGreaterEqual(result["baseAce"]["cap"], 1)
        self.assertEqual(result["heliEasy"]["lives"], 5)
        self.assertEqual(result["heliAce"]["lives"], 2)
        self.assertGreater(result["heliAce"]["tanks"], result["heliEasy"]["tanks"])
        self.assertGreater(result["heliAce"]["sams"], result["heliEasy"]["sams"])

    def test_hull_paper_doll_models_switch_for_plane_ship_tank_and_heli(self) -> None:
        result = run_node_module_test(
            """
const { state } = await mod('src/state.js');
const { initGame, stepFrame } = await mod('src/main.js');
const { setTheater, startActiveMission } = await mod('src/scenarios.js');

// Enhance stub setAttribute to record attributes for verification
for (const id of [
  'doll-radar', 'doll-wings', 'doll-engine', 'doll-tail',
  'doll-ship-radar', 'doll-ship-weapons', 'doll-ship-engine', 'doll-ship-hull',
  'doll-tank-radar', 'doll-tank-weapons', 'doll-tank-engine', 'doll-tank-hull',
  'doll-heli-radar', 'doll-heli-rotors', 'doll-heli-engine', 'doll-heli-tail',
]) {
  const el = document.getElementById(id);
  el._attrs = {};
  el.setAttribute = (k, v) => { el._attrs[k] = v; };
}

function visibleDolls() {
  return ['plane', 'ship', 'tank', 'heli'].filter(
    (k) => !document.getElementById(`doll-svg-${k}`).classList.contains('hidden')
  );
}

initGame();

// 1. AIR Plane -> only doll-svg-plane visible + component damage color reflects red on radar!
setTheater('AIR');
state.selectedMode = 'dogfight';
startActiveMission();
state.playerPlane.comp.radar = 0.1;
stepFrame(0.016);
const airVisible = visibleDolls();
const airRadarFill = document.getElementById('doll-radar')._attrs.fill;

// 2. SEA Warship -> only doll-svg-ship visible + weapons damage turns orange!
setTheater('SEA');
state.selectedMode = 'sea_dogfight';
startActiveMission();
state.playerShip.comp.weapons = 0.3;
stepFrame(0.016);
const seaVisible = visibleDolls();
const shipWeaponsFill = document.getElementById('doll-ship-weapons')._attrs.fill;

// 3. GROUND Tank -> only doll-svg-tank visible + hull tracks damage turns yellow!
setTheater('GROUND');
state.selectedMode = 'ground_dogfight';
startActiveMission();
state.playerTank.comp.hull = 0.55;
stepFrame(0.016);
const groundVisible = visibleDolls();
const tankHullFill = document.getElementById('doll-tank-hull')._attrs.fill;

// 4. HELI Gunship -> only doll-svg-heli visible + rotor damage turns red!
setTheater('HELI');
state.selectedMode = 'heli_dogfight';
startActiveMission();
state.playerHeli.comp.rotors = 0.15;
stepFrame(0.016);
const heliVisible = visibleDolls();
const heliRotorsFill = document.getElementById('doll-heli-rotors')._attrs.fill;

console.log(JSON.stringify({
  airVisible,
  airRadarFill,
  seaVisible,
  shipWeaponsFill,
  groundVisible,
  tankHullFill,
  heliVisible,
  heliRotorsFill,
}));
"""
        )
        self.assertEqual(result["airVisible"], ["plane"])
        self.assertEqual(result["airRadarFill"], "#ef4444")
        self.assertEqual(result["seaVisible"], ["ship"])
        self.assertEqual(result["shipWeaponsFill"], "#fb923c")
        self.assertEqual(result["groundVisible"], ["tank"])
        self.assertEqual(result["tankHullFill"], "#facc15")
        self.assertEqual(result["heliVisible"], ["heli"])
        self.assertEqual(result["heliRotorsFill"], "#ef4444")

    def test_suborbital_missiles_and_ground_himars(self) -> None:
        result = run_node_module_test(
            """
const { state, resetEntities } = await mod('src/state.js');
const { initGame, stepFrame } = await mod('src/main.js');
const { setTheater, startActiveMission } = await mod('src/scenarios.js');
const { SHIP_DEFS, SUBMARINE_DEFS, INDEPENDENCE_X_DEF, SEA_SURFACE_Y } = await mod('src/seaConstants.js');
const { HIMARS_DEFS, getGroundTerrainY } = await mod('src/groundConstants.js');
const { createShip, fireSuborbitalMissile, swapShipWeapon, SUBORBITAL_BOOST_SEC } = await mod('src/seaEntities.js');
const { createTank, fireHimarsTVMissile, swapTankWeapon } = await mod('src/groundEntities.js');
const { renderPlaneCards } = await mod('src/hud.js');
const { handleKeyDown } = await mod('src/input.js');
const { updateProjectilesAndMissiles } = await mod('src/physics.js');

initGame();

// 1. Verify ammo loadouts: Submarines=2, Surface Ships=4 (all 4 + Independence X), HIMARS=3 Suborbital + 3 TV-Guided!
const subAmmoCounts = SUBMARINE_DEFS.map((d) => createShip({ defId: d.id, team: 'blue', x: 3000 }).suborbitalAmmo);
const shipAmmoCounts = [...SHIP_DEFS, INDEPENDENCE_X_DEF].map((d) => createShip({ defId: d.id, team: 'blue', x: 3000 }).suborbitalAmmo);

// 2. Submarine Suborbital Missile: submerged launch -> 3s boost (no control yet) -> terminal constant-descent aiming onto enemy ship!
resetEntities();
setTheater('SEA');
state.submarinesEnabled = true;
state.selectedShipId = 'virginia';
state.selectedMode = 'sea_duel';
startActiveMission();
const pSub = state.playerShip;
const enemyShip = state.ships.find((s) => s.team === 'red' && s.alive);
enemyShip.spawnGrace = 0;
pSub.depth = 140;
pSub.isSubmerged = true;
pSub.y = SEA_SURFACE_Y + 140;
const subAmmoBefore = pSub.suborbitalAmmo;
handleKeyDown({ code: 'KeyB', repeat: false });
const subAmmoAfter = pSub.suborbitalAmmo;
const subMsl = state.activeGuidedMissile;
const launchedType = subMsl ? subMsl.type : null;
const initialPhase = subMsl ? subMsl.suborbitalPhase : null;
const initialControl = subMsl ? subMsl.controlReady : null;

// Advance 1.5s (< 3.0s boost): must breach surface safely, stay in BOOST & NOT grant control yet!
for (let f = 0; f < 90; f++) stepFrame(1 / 60);
const midBoostAlive = Boolean(subMsl && subMsl.life > 0 && state.missiles.includes(subMsl));
const midBoostPhase = subMsl ? subMsl.suborbitalPhase : null;
const midBoostControl = subMsl ? subMsl.controlReady : null;
const midBoostBreached = subMsl ? subMsl.breachedSurface : false;

// Advance another 1.7s (total ~3.2s > 3.0s): must enter TERMINAL phase with control active & vy > 0 (flying down)!
for (let f = 0; f < 102; f++) stepFrame(1 / 60);
const terminalPhase = subMsl ? subMsl.suborbitalPhase : null;
const terminalControl = subMsl ? subMsl.controlReady : null;
const terminalVyDown = subMsl ? subMsl.vy > 0 : false;

// Steer LEFT, RIGHT, and UP: verify left/right steers horizontal aim AND holding UP STILL keeps vy > 0 (constantly flying down!)
const angBeforeSteer = subMsl.angle;
state.keys['ArrowRight'] = true;
for (let f = 0; f < 15; f++) updateProjectilesAndMissiles(1 / 60);
state.keys['ArrowRight'] = false;
const angAfterRight = subMsl.angle;

state.keys['ArrowLeft'] = true;
for (let f = 0; f < 30; f++) updateProjectilesAndMissiles(1 / 60);
state.keys['ArrowLeft'] = false;
const angAfterLeft = subMsl.angle;

state.keys['ArrowUp'] = true;
let everFlewUp = false;
for (let f = 0; f < 40; f++) {
  updateProjectilesAndMissiles(1 / 60);
  if (subMsl.vy <= 0) everFlewUp = true;
}
state.keys['ArrowUp'] = false;

// Place enemy ship right along the descending missile's impact line and let it strike!
const hpShipBefore = enemyShip.hp;
subMsl.x = enemyShip.x - 120;
subMsl.y = SEA_SURFACE_Y - 180;
subMsl.angle = Math.atan2((enemyShip.y - 16) - subMsl.y, enemyShip.x - subMsl.x);
for (let f = 0; f < 45; f++) {
  updateProjectilesAndMissiles(1 / 60);
  if (enemyShip.hp < hpShipBefore) break;
}
const enemyShipHitBySuborbital = enemyShip.hp < hpShipBefore;

// 3. Surface Ship [B] Suborbital launch & [Q] weapon cycle includes SUBORBITAL!
resetEntities();
setTheater('SEA');
state.selectedShipId = 'arleigh';
state.selectedMode = 'sea_dogfight';
startActiveMission();
const pShip = state.playerShip;
const shipWeaponCycle = [pShip.activeWeapon];
swapShipWeapon(); shipWeaponCycle.push(pShip.activeWeapon);
swapShipWeapon(); shipWeaponCycle.push(pShip.activeWeapon);
const shipSubBefore = pShip.suborbitalAmmo;
handleKeyDown({ code: 'KeyB', repeat: false });
const shipSubAfter = pShip.suborbitalAmmo;
state.activeGuidedMissile = null;
state.missiles = [];

// 4. Ground M142 HIMARS: selectable on Ground menu, 3 Suborbital + 3 TV-Guided missiles, both functional!
setTheater('GROUND');
state.selectedMode = 'ground_duel';
renderPlaneCards();
const himarsCardInMenu = Array.from(document.getElementById('plane-grid').children).some((c) => c.dataset.plane === 'himars');
state.selectedTankId = 'himars';
startActiveMission();
const pHimars = state.playerTank;
const enemyTank = state.tanks.find((t) => t.team === 'red' && t.alive);
enemyTank.spawnGrace = 0;
const himarsInit = {
  id: pHimars.def.id,
  isHimars: Boolean(pHimars.def.isHimars),
  suborbital: pHimars.suborbitalAmmo,
  tv: pHimars.tvMissileAmmo,
};

// Swap HIMARS weapon [Q]: SUBORBITAL -> TV -> SUBORBITAL
const himarsWeaponBefore = pHimars.activeWeapon;
swapTankWeapon(pHimars);
const himarsWeaponSwapped = pHimars.activeWeapon;
swapTankWeapon(pHimars);

// Fire HIMARS Suborbital [B]: 3 -> 2, wait > 3s for TERMINAL descent, strike enemy tank!
handleKeyDown({ code: 'KeyB', repeat: false });
const himarsSubAfter = pHimars.suborbitalAmmo;
const hSubMsl = state.activeGuidedMissile;
for (let f = 0; f < 195; f++) stepFrame(1 / 60);
const himarsSubTerminal = Boolean(hSubMsl && hSubMsl.suborbitalPhase === 'TERMINAL' && hSubMsl.vy > 0);
const himarsCamTrackedSub = Math.abs(state.cam.targetX - (hSubMsl.x + Math.cos(hSubMsl.angle) * 140)) < 120;
const tankHpBeforeSub = enemyTank.hp;
hSubMsl.x = enemyTank.x - 90;
hSubMsl.y = getGroundTerrainY(enemyTank.x) - 160;
hSubMsl.angle = Math.atan2((enemyTank.y - 14) - hSubMsl.y, enemyTank.x - hSubMsl.x);
for (let f = 0; f < 45; f++) {
  updateProjectilesAndMissiles(1 / 60);
  if (enemyTank.hp < tankHpBeforeSub || !enemyTank.alive) break;
}
const tankHitByHimarsSuborbital = !enemyTank.alive || enemyTank.hp < tankHpBeforeSub;

// Spawn fresh enemy tank & fire HIMARS TV-Guided Missile [E]: 3 -> 2, change speed with [3] -> HYPER, guide into enemy tank!
const enemyTank2 = createTank({ defId: 't90m', team: 'red', x: pHimars.x + 1400, facing: -1 });
enemyTank2.spawnGrace = 0;
pHimars.tvCooldown = 0;
handleKeyDown({ code: 'KeyE', repeat: false });
const himarsTvAfter = pHimars.tvMissileAmmo;
const hTvMsl = state.activeGuidedMissile;
const himarsTvType = hTvMsl ? hTvMsl.type : null;
handleKeyDown({ code: 'Digit3', repeat: false });
const himarsTvSpeedAfter3 = hTvMsl ? hTvMsl.speedMode : null;
const tank2HpBefore = enemyTank2.hp;
hTvMsl.x = enemyTank2.x - 120;
hTvMsl.y = enemyTank2.y - 30;
hTvMsl.angle = Math.atan2((enemyTank2.y - 16) - hTvMsl.y, enemyTank2.x - hTvMsl.x);
for (let f = 0; f < 45; f++) {
  updateProjectilesAndMissiles(1 / 60);
  if (enemyTank2.hp < tank2HpBefore || !enemyTank2.alive) break;
}
const tankHitByHimarsTv = !enemyTank2.alive || enemyTank2.hp < tank2HpBefore;

console.log(JSON.stringify({
  boostSec: SUBORBITAL_BOOST_SEC,
  subAmmoCounts,
  shipAmmoCounts,
  subAmmoBefore,
  subAmmoAfter,
  launchedType,
  initialPhase,
  initialControl,
  midBoostAlive,
  midBoostPhase,
  midBoostControl,
  midBoostBreached,
  terminalPhase,
  terminalControl,
  terminalVyDown,
  steeredRight: angAfterRight < angBeforeSteer,
  steeredLeft: angAfterLeft > angAfterRight,
  everFlewUp,
  enemyShipHitBySuborbital,
  shipWeaponCycle,
  shipSubBefore,
  shipSubAfter,
  himarsCount: HIMARS_DEFS.length,
  himarsCardInMenu,
  himarsInit,
  himarsWeaponBefore,
  himarsWeaponSwapped,
  himarsSubAfter,
  himarsSubTerminal,
  himarsCamTrackedSub,
  tankHitByHimarsSuborbital,
  himarsTvAfter,
  himarsTvType,
  himarsTvSpeedAfter3,
  tankHitByHimarsTv,
}));
"""
        )
        self.assertEqual(result["boostSec"], 3.0)
        self.assertEqual(result["subAmmoCounts"], [2, 2])
        self.assertEqual(result["shipAmmoCounts"], [4, 4, 4, 4, 4])
        self.assertEqual(result["subAmmoBefore"], 2)
        self.assertEqual(result["subAmmoAfter"], 1)
        self.assertEqual(result["launchedType"], "SUBORBITAL_MSL")
        self.assertEqual(result["initialPhase"], "BOOST")
        self.assertFalse(result["initialControl"])
        self.assertTrue(result["midBoostAlive"])
        self.assertEqual(result["midBoostPhase"], "BOOST")
        self.assertFalse(result["midBoostControl"])
        self.assertTrue(result["midBoostBreached"])
        self.assertEqual(result["terminalPhase"], "TERMINAL")
        self.assertTrue(result["terminalControl"])
        self.assertTrue(result["terminalVyDown"])
        self.assertTrue(result["steeredRight"])
        self.assertTrue(result["steeredLeft"])
        self.assertFalse(result["everFlewUp"])
        self.assertTrue(result["enemyShipHitBySuborbital"])
        self.assertEqual(result["shipWeaponCycle"], ["ASM", "TORP", "SUBORBITAL"])
        self.assertEqual(result["shipSubBefore"], 4)
        self.assertEqual(result["shipSubAfter"], 3)
        self.assertEqual(result["himarsCount"], 1)
        self.assertTrue(result["himarsCardInMenu"])
        self.assertEqual(result["himarsInit"], {"id": "himars", "isHimars": True, "suborbital": 3, "tv": 3})
        self.assertEqual(result["himarsWeaponBefore"], "SUBORBITAL")
        self.assertEqual(result["himarsWeaponSwapped"], "TV")
        self.assertEqual(result["himarsSubAfter"], 2)
        self.assertTrue(result["himarsSubTerminal"])
        self.assertTrue(result["himarsCamTrackedSub"])
        self.assertTrue(result["tankHitByHimarsSuborbital"])
        self.assertEqual(result["himarsTvAfter"], 2)
        self.assertEqual(result["himarsTvType"], "TV_MSL")
        self.assertEqual(result["himarsTvSpeedAfter3"], "HYPER")
        self.assertTrue(result["tankHitByHimarsTv"])

    def test_three_graphics_quality_settings_across_theaters(self) -> None:
        result = run_node_module_test(
            """
const { state, GRAPHICS_QUALITY_ORDER, GRAPHICS_PRESETS, setGraphicsQuality, getGraphicsConfig } = await mod('src/state.js');
const { initGame, stepFrame } = await mod('src/main.js');
const { setTheater, startActiveMission } = await mod('src/scenarios.js');
const { handleKeyDown } = await mod('src/input.js');

window.devicePixelRatio = 2;
initGame();

// 1. Verify all 4 progressive tiers (CLASSIC -> HIGH -> ULTRA -> REALISTIC) increase realism flags & parallax
const order = [...GRAPHICS_QUALITY_ORDER];
const tiers = order.map((id) => ({
  id,
  tier: GRAPHICS_PRESETS[id].tier,
  maxDpr: GRAPHICS_PRESETS[id].maxDpr,
  parallaxLayers: GRAPHICS_PRESETS[id].parallaxLayers,
  godRays: GRAPHICS_PRESETS[id].godRays,
  underwaterCaustics: GRAPHICS_PRESETS[id].underwaterCaustics,
  dynamicBloom: GRAPHICS_PRESETS[id].dynamicBloom,
  realistic: Boolean(GRAPHICS_PRESETS[id].realistic),
}));

// 2. Verify cycling via setGraphicsQuality & [P] hotkey across CLASSIC -> HIGH -> ULTRA -> REALISTIC -> CLASSIC
setGraphicsQuality('CLASSIC');
const classicCanvasW = state.skyCanvas.width;
const classicMenuLbl = document.getElementById('menu-gfx-label').textContent;
const classicHudBtn = document.getElementById('btn-hud-graphics').textContent;
const classicSmooth = state.skyCanvas.classList.contains('gfx-smooth');

handleKeyDown({ code: 'KeyP', repeat: false });
const afterP1 = state.graphicsQuality;
const highCanvasW = state.skyCanvas.width;
const highMenuLbl = document.getElementById('menu-gfx-label').textContent;
const highSmooth = state.skyCanvas.classList.contains('gfx-smooth');

handleKeyDown({ code: 'KeyP', repeat: false });
const afterP2 = state.graphicsQuality;
const ultraCanvasW = state.skyCanvas.width;
const ultraMenuLbl = document.getElementById('menu-gfx-label').textContent;
const ultraHudBtn = document.getElementById('btn-hud-graphics').textContent;

handleKeyDown({ code: 'KeyP', repeat: false });
const afterP3 = state.graphicsQuality;
const realCanvasW = state.skyCanvas.width;
const realMenuLbl = document.getElementById('menu-gfx-label').textContent;
const realHudBtn = document.getElementById('btn-hud-graphics').textContent;
const realBodyClass = document.body.classList.contains('gfx-tier-4');

handleKeyDown({ code: 'KeyP', repeat: false });
const afterP4Wrap = state.graphicsQuality;

// 3. Measure progressive rendering realism (radial gradients / ellipses / strokes) across CLASSIC -> HIGH -> ULTRA -> REALISTIC in SEA!
setTheater('SEA');
state.selectedMode = 'sea_dogfight';
startActiveMission();
// Seed a smoke/fire particle so volumetric particle radial gradients are also exercised!
state.particles.push({ x: state.cam.x, y: state.cam.y, vx: 0, vy: 0, size: 10, color: '#fb923c', life: 0.8, maxLife: 1.0 });
const seaMetrics = {};
for (const q of order) {
  setGraphicsQuality(q);
  state.skyCtx.calls.length = 0;
  stepFrame(0.016);
  seaMetrics[q] = {
    totalCalls: state.skyCtx.calls.length,
    radialGrads: state.skyCtx.calls.filter((c) => c[0] === 'radialGrad').length,
    ellipses: state.skyCtx.calls.filter((c) => c[0] === 'ellipse').length,
    strokes: state.skyCtx.calls.filter((c) => c[0] === 'stroke').length,
  };
}

// 4. Verify REALISTIC renders cleanly across all 5 theaters (AIR, SEA, GROUND, HELI, COMBINED) with natural terrain, contrails & swells
setGraphicsQuality('REALISTIC');
const renderedTheaters = [];
const airRealisticMetrics = {};
for (const th of ['AIR', 'SEA', 'GROUND', 'HELI', 'COMBINED']) {
  setTheater(th);
  startActiveMission();
  state.particles.push({ x: state.cam.x, y: state.cam.y, vx: 0, vy: 0, size: 12, color: '#94a3b8', life: 0.9, maxLife: 1.0 });
  state.skyCtx.calls.length = 0;
  stepFrame(0.016);
  if (th === 'AIR') {
    airRealisticMetrics.strokes = state.skyCtx.calls.filter((c) => c[0] === 'stroke').length;
    airRealisticMetrics.radialGrads = state.skyCtx.calls.filter((c) => c[0] === 'radialGrad').length;
  }
  renderedTheaters.push(th);
}

console.log(JSON.stringify({
  order,
  tiers,
  classicCanvasW,
  classicMenuLbl,
  classicHudBtn,
  classicSmooth,
  afterP1,
  highCanvasW,
  highMenuLbl,
  highSmooth,
  afterP2,
  ultraCanvasW,
  ultraMenuLbl,
  ultraHudBtn,
  afterP3,
  realCanvasW,
  realMenuLbl,
  realHudBtn,
  realBodyClass,
  afterP4Wrap,
  seaMetrics,
  airRealisticMetrics,
  renderedTheaters,
  activeCfgId: getGraphicsConfig().id,
}));
"""
        )
        self.assertEqual(result["order"], ["CLASSIC", "HIGH", "ULTRA", "REALISTIC"])
        self.assertEqual([t["tier"] for t in result["tiers"]], [1, 2, 3, 4])
        self.assertLess(result["tiers"][0]["maxDpr"], result["tiers"][1]["maxDpr"])
        self.assertLess(result["tiers"][1]["maxDpr"], result["tiers"][2]["maxDpr"])
        self.assertEqual(result["tiers"][3]["maxDpr"], 2.0)
        self.assertLess(result["tiers"][0]["parallaxLayers"], result["tiers"][1]["parallaxLayers"])
        self.assertLess(result["tiers"][1]["parallaxLayers"], result["tiers"][2]["parallaxLayers"])
        self.assertLess(result["tiers"][2]["parallaxLayers"], result["tiers"][3]["parallaxLayers"])
        self.assertFalse(result["tiers"][0]["dynamicBloom"])
        self.assertTrue(result["tiers"][1]["dynamicBloom"])
        self.assertFalse(result["tiers"][1]["godRays"])
        self.assertTrue(result["tiers"][2]["godRays"])
        self.assertTrue(result["tiers"][2]["underwaterCaustics"])
        self.assertFalse(result["tiers"][2]["realistic"])
        self.assertTrue(result["tiers"][3]["realistic"])

        self.assertEqual(result["classicCanvasW"], 1280)
        self.assertFalse(result["classicSmooth"])
        self.assertEqual(result["classicMenuLbl"], "CLASSIC")
        self.assertEqual(result["classicHudBtn"], "GFX:1:CLASSIC")

        self.assertEqual(result["afterP1"], "HIGH")
        self.assertEqual(result["highCanvasW"], 1920)
        self.assertTrue(result["highSmooth"])
        self.assertEqual(result["highMenuLbl"], "HIGH")

        self.assertEqual(result["afterP2"], "ULTRA")
        self.assertEqual(result["ultraCanvasW"], 2560)
        self.assertEqual(result["ultraMenuLbl"], "ULTRA ★")
        self.assertEqual(result["ultraHudBtn"], "GFX:3:ULTRA")

        self.assertEqual(result["afterP3"], "REALISTIC")
        self.assertEqual(result["realCanvasW"], 2560)
        self.assertEqual(result["realMenuLbl"], "REALISTIC ✦")
        self.assertEqual(result["realHudBtn"], "GFX:4:REAL")
        self.assertTrue(result["realBodyClass"])
        self.assertEqual(result["afterP4Wrap"], "CLASSIC")

        # Each tier adds richer lighting, cloud, swell & volumetric realism
        self.assertEqual(result["seaMetrics"]["CLASSIC"]["ellipses"], 0)
        self.assertGreater(result["seaMetrics"]["HIGH"]["ellipses"], 0)
        self.assertGreater(result["seaMetrics"]["ULTRA"]["radialGrads"], result["seaMetrics"]["HIGH"]["radialGrads"])
        self.assertGreater(result["seaMetrics"]["REALISTIC"]["radialGrads"], result["seaMetrics"]["ULTRA"]["radialGrads"])
        self.assertGreater(result["airRealisticMetrics"]["strokes"], 0)
        self.assertGreater(result["airRealisticMetrics"]["radialGrads"], 0)
        self.assertEqual(result["renderedTheaters"], ["AIR", "SEA", "GROUND", "HELI", "COMBINED"])
        self.assertEqual(result["activeCfgId"], "REALISTIC")

    def test_progressive_vehicle_model_realism_across_graphics_tiers(self) -> None:
        result = run_node_module_test(
            """
const { state, setGraphicsQuality } = await mod('src/state.js');
const { initGame } = await mod('src/main.js');
const { createPlane, A10_WARTHOG_DEF, SEAPLANE_DEF, SEAHAWK_PLANE_DEF } = await mod('src/entities.js');
const { createShip } = await mod('src/seaEntities.js');
const { createTank } = await mod('src/groundEntities.js');
const { createHelicopter } = await mod('src/helicopters.js');
const { drawPlaneModel, drawShipModel, drawTankModel, drawHeliModel, drawDroneModel, drawPreviewModel } = await mod('src/models.js');

initGame();
const ctx = state.skyCtx;

function measure(fn) {
  ctx.calls.length = 0;
  fn();
  return {
    total: ctx.calls.length,
    drawImages: ctx.calls.filter((c) => c[0] === 'drawImage').length,
    linearGrads: ctx.calls.filter((c) => c[0] === 'linearGrad').length,
    fills: ctx.calls.filter((c) => c[0] === 'fill').length,
    strokes: ctx.calls.filter((c) => c[0] === 'stroke').length,
  };
}

const plane = createPlane({ defId: 'tomcat', team: 'blue', isPlayer: true, x: 2000, y: 2000, airborne: true });
plane.throttle = 110;
const a10 = { def: A10_WARTHOG_DEF, team: 'blue', x: 2000, y: 2000, angle: 0, upright: 1, throttle: 105, id: 99 };
const seaplane = { def: SEAPLANE_DEF, team: 'blue', x: 2000, y: 2000, angle: 0, upright: 1, throttle: 95, id: 100 };
const seahawk = { def: SEAHAWK_PLANE_DEF, team: 'blue', x: 2000, y: 2000, angle: 0, upright: 1, throttle: 110, stealthActive: true, id: 101 };
const ship = createShip({ defId: 'arleigh', team: 'blue', x: 3000 });
ship.vx = 45;
const sub = createShip({ defId: 'ohio', team: 'blue', x: 3200 });
const tank = createTank({ defId: 'abrams', team: 'blue', x: 3400 });
const himars = createTank({ defId: 'himars', team: 'blue', x: 3600 });
const heli = createHelicopter({ defId: 'apache', team: 'blue', x: 3800, y: 2600 });
const ka52 = createHelicopter({ defId: 'ka52', team: 'red', x: 4000, y: 2600 });
const mq9 = { id: 201, type: 'naval_reaper', team: 'blue', x: 4200, y: 2400, facing: 1, missileAmmo: 4 };
const seahawkDrone = { id: 202, type: 'ship_drone', team: 'blue', x: 4400, y: 2500, facing: 1, missileAmmo: 4, rotorPhase: 0.6 };
const fpvDrone = { id: 203, type: 'tank_kamikaze', team: 'blue', x: 4600, y: 2700, facing: 1, angle: 0.1 };

const tiers = ['CLASSIC', 'HIGH', 'ULTRA', 'REALISTIC'];
const report = {};
for (const q of tiers) {
  setGraphicsQuality(q);
  report[q] = {
    plane: measure(() => drawPlaneModel(ctx, plane, { showGear: true, timeSec: 1.0 })),
    seahawkPlane: measure(() => drawPlaneModel(ctx, seahawk, { showGear: true, timeSec: 1.0 })),
    specialPlanes: measure(() => {
      drawPlaneModel(ctx, a10, { timeSec: 1.0 });
      drawPlaneModel(ctx, seaplane, { timeSec: 1.0 });
      drawPlaneModel(ctx, seahawk, { timeSec: 1.0 });
    }),
    ship: measure(() => drawShipModel(ctx, ship, { timeSec: 1.0 })),
    sub: measure(() => drawShipModel(ctx, sub, { timeSec: 1.0 })),
    tank: measure(() => drawTankModel(ctx, tank, { timeSec: 1.0 })),
    himars: measure(() => drawTankModel(ctx, himars, { timeSec: 1.0 })),
    heli: measure(() => drawHeliModel(ctx, heli, { timeSec: 1.0 })),
    ka52: measure(() => drawHeliModel(ctx, ka52, { timeSec: 1.0 })),
    mq9Reaper: measure(() => drawDroneModel(ctx, mq9, { timeSec: 1.0 })),
    seahawkDrone: measure(() => drawDroneModel(ctx, seahawkDrone, { timeSec: 1.0 })),
    fpvDrone: measure(() => drawDroneModel(ctx, fpvDrone, { timeSec: 1.0 })),
    preview: measure(() => drawPreviewModel(ctx, 88, 36, 'ground', himars.def)),
  };
}

console.log(JSON.stringify(report));
"""
        )
        # Tier 1 CLASSIC uses crisp pixel sprites / crisp pixel drones (zero linear gradients)
        for kind in ("plane", "seahawkPlane", "ship", "sub", "tank", "himars", "heli", "preview"):
            self.assertGreater(result["CLASSIC"][kind]["drawImages"], 0, msg=f"CLASSIC {kind} should use pixel sprite")
            self.assertEqual(result["CLASSIC"][kind]["linearGrads"], 0, msg=f"CLASSIC {kind} should not use shaded gradients")
        for kind in ("mq9Reaper", "seahawkDrone", "fpvDrone"):
            self.assertEqual(result["CLASSIC"][kind]["linearGrads"], 0, msg=f"CLASSIC {kind} should be crisp pixel art")
            self.assertGreater(result["CLASSIC"][kind]["total"], 0)

        # Tier 2 HIGH switches to smooth shaded multi-part vector models (linearGrads > 0)
        for kind in ("plane", "seahawkPlane", "specialPlanes", "ship", "sub", "tank", "himars", "heli", "ka52", "mq9Reaper", "seahawkDrone", "fpvDrone", "preview"):
            self.assertGreater(result["HIGH"][kind]["linearGrads"], 0, msg=f"HIGH {kind} should use metallic shading")
            self.assertEqual(result["HIGH"][kind]["drawImages"], 0, msg=f"HIGH {kind} should render upgraded vector model")
            self.assertGreater(result["HIGH"][kind]["total"], result["CLASSIC"][kind]["total"], msg=f"HIGH {kind} more detailed than CLASSIC")

        # Tier 3 ULTRA adds even richer geometry/optics/details over HIGH on every vehicle & drone class!
        for kind in ("plane", "seahawkPlane", "specialPlanes", "ship", "sub", "tank", "himars", "heli", "ka52", "mq9Reaper", "seahawkDrone"):
            self.assertGreater(result["ULTRA"][kind]["total"], result["HIGH"][kind]["total"], msg=f"ULTRA {kind} should be more detailed than HIGH")

        # Tier 4 REALISTIC adds real-world military liveries + micro-details over ULTRA on every vehicle & drone class!
        for kind in ("plane", "seahawkPlane", "specialPlanes", "ship", "sub", "tank", "himars", "heli", "ka52", "mq9Reaper", "seahawkDrone"):
            self.assertGreater(result["REALISTIC"][kind]["total"], result["ULTRA"][kind]["total"], msg=f"REALISTIC {kind} should add Tier 4 micro-details over ULTRA")

    def test_switch_between_3d_and_2d_mode_across_all_theaters(self) -> None:
        result = run_node_module_test(
            """
const { state, VIEW_MODE_ORDER, TRUE_3D_VIEWS, setViewMode, setTrue3DView, setGraphicsQuality, GRAPHICS_QUALITY_ORDER } = await mod('src/state.js');
const { initGame, stepFrame } = await mod('src/main.js');
const { setTheater, startActiveMission } = await mod('src/scenarios.js');
const { handleKeyDown } = await mod('src/input.js');
const { project3DPoint, get3DCameraState } = await mod('src/renderer3d.js');
const { apply3DMouseDelta, adjust3DZoom } = await mod('src/world3d.js');

initGame();

// 1. Default starts in 2D mode
const order = [...VIEW_MODE_ORDER];
const true3DViews = [...TRUE_3D_VIEWS];
const initMode = state.viewMode;
const initMenuLbl = document.getElementById('menu-view-label').textContent;
const initViewsBarHidden = document.getElementById('hud-3d-views-bar').classList.contains('hidden');

// 2. Press [O] once -> 2D_ULTRA (combines previous 3/4 + Chase + First-Person 3D on the 2D plane!)
handleKeyDown({ code: 'KeyO', repeat: false });
const afterO1Mode = state.viewMode;
const afterO1MenuLbl = document.getElementById('menu-view-label').textContent;
const afterO1HudLbl = document.getElementById('btn-hud-view').textContent;
const afterO1CamLbl = document.getElementById('btn-hud-cam3d').textContent;
const afterO1ViewsBarHidden = document.getElementById('hud-3d-views-bar').classList.contains('hidden');

// Test 2D_ULTRA First-Person + vertical climb zero gimbal lock + [J] cycling FPV -> CHASE -> TACTICAL -> FPV
setTheater('AIR');
startActiveMission();
const pp = state.playerPlane;
pp.angle = 0; pp.upright = 1;
stepFrame(0.016);
const ultraCamFpv = get3DCameraState();
pp.angle = -Math.PI / 2;
stepFrame(0.016);
const ultraVert = get3DCameraState();
const ultraVerticalFinite = Number.isFinite(ultraVert.fx) && Number.isFinite(ultraVert.uy) && Number.isFinite(ultraVert.rz);
pp.angle = 0;

handleKeyDown({ code: 'KeyJ', repeat: false });
const ultraAfterJ1 = state.cam3DMode;
handleKeyDown({ code: 'KeyJ', repeat: false });
const ultraAfterJ2 = state.cam3DMode;
handleKeyDown({ code: 'KeyJ', repeat: false });
const ultraAfterJ3 = state.cam3DMode;

// 3. Press [O] again -> TRUE 3D MODE (War Thunder 3rd-Person default, Mouse-Aim Instructor, Sniper Zoom, LxWxH radar & all 8 views!)
handleKeyDown({ code: 'KeyO', repeat: false });
const afterO2Mode = state.viewMode;
const afterO2MenuLbl = document.getElementById('menu-view-label').textContent;
const afterO2HudLbl = document.getElementById('btn-hud-view').textContent;
const afterO2ViewsBarHidden = document.getElementById('hud-3d-views-bar').classList.contains('hidden');
const defaultTrue3DView = state.true3DView;

// Verify NO runaway idle spin before mouse moves + smooth War Thunder Mouse-Aim Instructor + 3D Movement (x, y, z)
stepFrame(0.016);
const aimBeforeIdle = state.true3D.aimYaw;
for (let i = 0; i < 6; i++) stepFrame(0.03);
const aimAfterIdle = state.true3D.aimYaw;

const startPos = { x: pp.x, y: pp.y, z: pp.z || 0 };
apply3DMouseDelta(180, -90); // Mouse right + up -> War Thunder White Aim Circle yaw & pitch!
state.keys['KeyW'] = true;
for (let i = 0; i < 15; i++) stepFrame(0.04);
state.keys['KeyW'] = false;
const movedPos = { x: pp.x, y: pp.y, z: pp.z || 0, yaw3d: pp.yaw3d, pitch3d: pp.pitch3d };
const aimAfterMouse = { yaw: state.true3D.aimYaw, pitch: state.true3D.aimPitch };

// Verify War Thunder Sniper Zoom ([ShiftLeft] + scroll-wheel zoom) scales focal length & zoom factor!
const camBeforeZoom = get3DCameraState();
handleKeyDown({ code: 'ShiftLeft', repeat: false });
for (let i = 0; i < 12; i++) stepFrame(0.05);
const zoomAfterShift = state.true3D.zoom;
const camAfterZoom = get3DCameraState();
adjust3DZoom(0.4);
for (let i = 0; i < 8; i++) stepFrame(0.05);
const zoomAfterWheel = state.true3D.zoom;
handleKeyDown({ code: 'ShiftLeft', repeat: false }); // toggle back off
for (let i = 0; i < 12; i++) stepFrame(0.05);

// Verify War Thunder 3D Flares [F]
const cmBefore = state.countermeasures.length;
handleKeyDown({ code: 'KeyF', repeat: false });
const cmAfterFlares = state.countermeasures.length;

// Verify 3D Target Lock [R] + 3D Volumetric Radar (Height x Length x Width labels & LxWxH telemetry!)
// + Top-Center 360° Bearing Compass & Capture Zones (A/B/C) rendered on canvas
state.radarCtx.calls.length = 0;
state.skyCtx.calls.length = 0;
handleKeyDown({ code: 'KeyR', repeat: false });
stepFrame(0.016);
const radarTexts = state.radarCtx.calls.filter((c) => c[0] === 'fillText').map((c) => c[1]);
const skyTextsThird = state.skyCtx.calls.filter((c) => c[0] === 'fillText').map((c) => c[1]);
const radarModeTxt = document.getElementById('radar-mode-txt').textContent;
const radarSttTxt = document.getElementById('radar-stt-strip').firstElementChild.textContent;
const radarClutterFlag = document.getElementById('radar-clutter-flag').textContent;

// Verify 3rd-Person <-> 1st-Person toggle via [J] in TRUE 3D! (War Thunder defaults to THIRD, [J] switches to FPV!)
const cam3DThird = get3DCameraState();
handleKeyDown({ code: 'KeyJ', repeat: false });
const viewAfterJ = state.true3DView;
stepFrame(0.016);
const cam3DFpv = get3DCameraState();

// Verify ALL 6 Specialized Tactical 3D Views (Bombing, MQ-9 Reaper Laser, Missile, Periscope, Tank Cannon, Deck) + [Y] cycle!
const viewOverlayTexts = {};
for (const vid of ['BOMBING', 'REAPER_LASER', 'MISSILE', 'PERISCOPE', 'TANK_CANNON', 'DECK']) {
  setTrue3DView(vid);
  state.skyCtx.calls.length = 0;
  stepFrame(0.016);
  viewOverlayTexts[vid] = state.skyCtx.calls.filter((c) => c[0] === 'fillText').map((c) => c[1]).join(' | ');
}

// Verify MQ-9 Reaper Laser Targeting View [SPACE] calls 3D artillery shell & [X] fires 3D missile & [B] drops 3D bomb!
setTrue3DView('REAPER_LASER');
const shellsBefore = state.shells.length;
handleKeyDown({ code: 'Space', repeat: false });
const shellsAfterReaper = state.shells.length;
setTrue3DView('BOMBING');
const bombsBefore = state.bombs.length;
handleKeyDown({ code: 'KeyB', repeat: false });
const bombsAfterDrop = state.bombs.length;
const mslsBefore = state.missiles.length;
handleKeyDown({ code: 'KeyX', repeat: false });
const mslsAfterFire = state.missiles.length;

// Verify [Y] cycles through True 3D views cleanly (THIRD -> FPV -> BOMBING)
setTrue3DView('THIRD');
handleKeyDown({ code: 'KeyY', repeat: false });
const viewAfterY1 = state.true3DView;
handleKeyDown({ code: 'KeyY', repeat: false });
const viewAfterY2 = state.true3DView;

// Verify War Thunder Tank Armor Penetration Indicator (GREEN/YELLOW/RED) + Hit-Marker & Golden Kill Banner!
setTheater('GROUND');
state.selectedMode = 'ground_duel';
startActiveMission();
setTrue3DView('THIRD');
const pt = state.playerTank;
const enemyTank = state.tanks.find((t) => t.alive && t.team !== pt.team);
const graceBefore = enemyTank.spawnGrace;
enemyTank.x = pt.x + 260;
enemyTank.z = pt.z || 0;
enemyTank.hp = 30;
state.true3D.aimYaw = 0;
state.true3D.aimPitch = 0.04;
pt.yaw3d = 0;
pt.turretYaw3d = 0;
pt.turretPitch3d = 0.04;
stepFrame(0.05);
const graceAfter = enemyTank.spawnGrace;
enemyTank.spawnGrace = 0;
const tankPenState = state.true3D.penState;
const tankPenDistM = state.true3D.penDistM;
handleKeyDown({ code: 'Space', repeat: false });
state.keys['Space'] = false;
for (let i = 0; i < 20; i++) stepFrame(0.025);
const hitMarkerAfterKill = state.true3D.hitMarkerTimer;
const killBannerAfterKill = state.true3D.killBannerText;
const enemyTankAliveAfterKill = enemyTank.alive;

// Verify ALL 5 theaters + ALL 4 graphics tiers render cleanly in TRUE 3D (including near-plane polygon clipping)!
const theater3DPolys = {};
for (const [th, modeId] of [
  ['AIR', 'dogfight'],
  ['SEA', 'sea_dogfight'],
  ['GROUND', 'ground_duel'],
  ['HELI', 'heli_dogfight'],
  ['COMBINED', 'combined_8v8']
]) {
  setTheater(th);
  state.selectedMode = modeId;
  startActiveMission();
  setTrue3DView(th === 'SEA' ? 'DECK' : (th === 'GROUND' ? 'TANK_CANNON' : 'THIRD'));
  state.skyCtx.calls.length = 0;
  stepFrame(0.016);
  theater3DPolys[th] = state.skyCtx.calls.filter((c) => c[0] === 'fill').length;
}
const rendered3DTiers = [];
for (const q of GRAPHICS_QUALITY_ORDER) {
  setGraphicsQuality(q);
  stepFrame(0.016);
  rendered3DTiers.push(q);
}

// 4. Press [O] a 3rd time -> wraps cleanly back to Classic 2D!
handleKeyDown({ code: 'KeyO', repeat: false });
const afterO3Wrap = state.viewMode;
const afterO3ViewsBarHidden = document.getElementById('hud-3d-views-bar').classList.contains('hidden');

console.log(JSON.stringify({
  order,
  true3DViews,
  initMode,
  initMenuLbl,
  initViewsBarHidden,
  afterO1Mode,
  afterO1MenuLbl,
  afterO1HudLbl,
  afterO1CamLbl,
  afterO1ViewsBarHidden,
  ultraCamFpv,
  ultraVerticalFinite,
  ultraAfterJ1,
  ultraAfterJ2,
  ultraAfterJ3,
  afterO2Mode,
  afterO2MenuLbl,
  afterO2HudLbl,
  afterO2ViewsBarHidden,
  defaultTrue3DView,
  aimBeforeIdle,
  aimAfterIdle,
  startPos,
  movedPos,
  aimAfterMouse,
  focalBeforeZoom: camBeforeZoom.focal,
  focalAfterZoom: camAfterZoom.focal,
  zoomAfterShift,
  zoomAfterWheel,
  cmBefore,
  cmAfterFlares,
  radarTexts,
  skyTextsThird,
  radarModeTxt,
  radarSttTxt,
  radarClutterFlag,
  cam3DThirdHideSelf: cam3DThird.hideSelf,
  viewAfterJ,
  cam3DFpvHideSelf: cam3DFpv.hideSelf,
  viewOverlayTexts,
  shellsBefore,
  shellsAfterReaper,
  bombsBefore,
  bombsAfterDrop,
  mslsBefore,
  mslsAfterFire,
  viewAfterY1,
  viewAfterY2,
  graceBefore,
  graceAfter,
  tankPenState,
  tankPenDistM,
  hitMarkerAfterKill,
  killBannerAfterKill,
  enemyTankAliveAfterKill,
  theater3DPolys,
  rendered3DTiers,
  afterO3Wrap,
  afterO3ViewsBarHidden,
}));
"""
        )
        # 1. Three View Modes: 2D -> 2D_ULTRA -> 3D
        self.assertEqual(result["order"], ["2D", "2D_ULTRA", "3D"])
        self.assertEqual(result["true3DViews"], ["THIRD", "FPV", "BOMBING", "REAPER_LASER", "MISSILE", "PERISCOPE", "TANK_CANNON", "DECK"])
        self.assertEqual(result["initMode"], "2D")
        self.assertTrue(result["initViewsBarHidden"])

        # 2. 2D_ULTRA combines old 3D (3/4 + Chase) + First-Person 3D on the 2D plane
        self.assertEqual(result["afterO1Mode"], "2D_ULTRA")
        self.assertEqual(result["afterO1MenuLbl"], "2D ULTRA ◆")
        self.assertEqual(result["afterO1HudLbl"], "2D ULTRA [O]")
        self.assertEqual(result["afterO1CamLbl"], "2D+:1ST [J]")
        self.assertTrue(result["afterO1ViewsBarHidden"])
        self.assertEqual(result["ultraCamFpv"]["mode"], "FPV")
        self.assertTrue(result["ultraVerticalFinite"])
        self.assertEqual(result["ultraAfterJ1"], "CHASE")
        self.assertEqual(result["ultraAfterJ2"], "TACTICAL")
        self.assertEqual(result["ultraAfterJ3"], "FPV")

        # 3. TRUE 3D MODE (War Thunder Overhaul): Default THIRD + Mouse-Aim Instructor + Sniper Zoom + LxWxH Radar + All 8 Views!
        self.assertEqual(result["afterO2Mode"], "3D")
        self.assertEqual(result["afterO2MenuLbl"], "3D FULL ✦")
        self.assertEqual(result["afterO2HudLbl"], "3D FULL [O]")
        self.assertFalse(result["afterO2ViewsBarHidden"])
        self.assertEqual(result["defaultTrue3DView"], "THIRD")

        # No runaway spinning when mouse hasn't moved; smooth 3D movement across Length (x), Height (y), AND Width (z) via mouse delta!
        self.assertAlmostEqual(result["aimBeforeIdle"], result["aimAfterIdle"], places=4)
        self.assertNotAlmostEqual(result["aimAfterMouse"]["yaw"], 0.0, places=2)
        self.assertNotAlmostEqual(result["aimAfterMouse"]["pitch"], 0.0, places=2)
        self.assertGreater(abs(result["movedPos"]["z"] - result["startPos"]["z"]), 15.0)
        self.assertGreater(abs(result["movedPos"]["x"] - result["startPos"]["x"]), 15.0)
        self.assertGreater(abs(result["movedPos"]["y"] - result["startPos"]["y"]), 5.0)

        # War Thunder Sniper Optics Zoom ([Shift] + Mouse Wheel) & 3D Flares ([F])!
        self.assertGreater(result["zoomAfterShift"], 1.8)
        self.assertGreater(result["focalAfterZoom"], result["focalBeforeZoom"] * 1.6)
        self.assertGreater(result["zoomAfterWheel"], result["zoomAfterShift"])
        self.assertGreater(result["cmAfterFlares"], result["cmBefore"])

        # True 3D Volumetric Radar with Height (HGT), Length (LEN), and Width (WID) + 360° Bearing Compass!
        self.assertEqual(result["radarModeTxt"], "3D-LWH")
        self.assertEqual(result["radarClutterFlag"], "L×W×H")
        self.assertIn("LEN", result["radarTexts"])
        self.assertIn("WID", result["radarTexts"])
        self.assertIn("HGT", result["radarTexts"])
        self.assertIn("3D L:", result["radarSttTxt"])
        self.assertTrue(any(c in result["skyTextsThird"] for c in ("N", "NE", "E", "SE", "S", "SW", "W", "NW")))

        # 3rd-Person <-> 1st-Person toggle via [J]
        self.assertFalse(result["cam3DThirdHideSelf"])
        self.assertEqual(result["viewAfterJ"], "FPV")
        self.assertTrue(result["cam3DFpvHideSelf"])

        # All 6 Specialized Tactical 3D Views render their dedicated overlays & weapons!
        self.assertIn("3D BOMBING VIEW", result["viewOverlayTexts"]["BOMBING"])
        self.assertIn("MQ-9 REAPER LASER TARGETING", result["viewOverlayTexts"]["REAPER_LASER"])
        self.assertIn("3D MISSILE VIEW", result["viewOverlayTexts"]["MISSILE"])
        self.assertIn("3D PERISCOPE VIEW", result["viewOverlayTexts"]["PERISCOPE"])
        self.assertIn("3D TANK CANNON VIEW", result["viewOverlayTexts"]["TANK_CANNON"])
        self.assertIn("3D DECK VIEW", result["viewOverlayTexts"]["DECK"])
        self.assertEqual(result["shellsAfterReaper"], result["shellsBefore"] + 1)
        self.assertEqual(result["bombsAfterDrop"], result["bombsBefore"] + 1)
        self.assertEqual(result["mslsAfterFire"], result["mslsBefore"] + 1)
        self.assertEqual(result["viewAfterY1"], "FPV")
        self.assertEqual(result["viewAfterY2"], "BOMBING")

        # War Thunder Armor Penetration Indicator + spawnGrace decay + Hit-Marker & TARGET DESTROYED Kill Banner!
        self.assertLess(result["graceAfter"], result["graceBefore"])
        self.assertIn(result["tankPenState"], ("GREEN", "YELLOW", "RED"))
        self.assertGreater(result["tankPenDistM"], 0)
        self.assertFalse(result["enemyTankAliveAfterKill"])
        self.assertGreater(result["hitMarkerAfterKill"], 0.0)
        self.assertEqual(result["killBannerAfterKill"], "TARGET DESTROYED")

        # All 5 theaters + all 4 graphics tiers render rich 3D polygons in TRUE 3D!
        for th in ("AIR", "SEA", "GROUND", "HELI", "COMBINED"):
            self.assertGreater(result["theater3DPolys"][th], 25, msg=f"TRUE 3D {th} should render shaded 3D meshes")
        self.assertEqual(result["rendered3DTiers"], ["CLASSIC", "HIGH", "ULTRA", "REALISTIC"])

        # 4. Wraps cleanly back to Classic 2D
        self.assertEqual(result["afterO3Wrap"], "2D")
        self.assertTrue(result["afterO3ViewsBarHidden"])


if __name__ == "__main__":
    unittest.main()
