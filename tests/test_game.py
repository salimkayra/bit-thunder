"""Automated static, HTTP server, and headless simulation tests for Bit Thunder."""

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
V2_FILE = PROTOTYPES_DIR / "bit_thunder_classic_2d_pixel_radar_missile_dogfight_(v2).html"
ALL_PROTOTYPES = sorted(PROTOTYPES_DIR.glob("*.html"))


def extract_inline_script(html_path: pathlib.Path) -> tuple[str, str]:
    text = html_path.read_text(encoding="utf-8")
    match = re.search(r"<script>\s*(.*?)\s*</script>", text, re.S)
    if not match:
        raise AssertionError(f"No inline <script> block found in {html_path.name}")
    html_part = text[: match.start()]
    return html_part, match.group(1)


class TestStaticIntegrity(unittest.TestCase):
    def test_prototypes_exist(self) -> None:
        self.assertGreaterEqual(len(ALL_PROTOTYPES), 3)
        self.assertTrue(V2_FILE.exists())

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

    def test_dom_ids_exist_for_all_lookups(self) -> None:
        for html_path in ALL_PROTOTYPES:
            with self.subTest(file=html_path.name):
                html_part, js = extract_inline_script(html_path)
                html_ids = set(re.findall(r"""id=["']([^"']+)["']""", html_part))
                js_ids = set(re.findall(r"""getElementById\(\s*["']([^"']+)["']\s*\)""", js))
                missing = sorted(js_ids - html_ids)
                self.assertEqual(missing, [], msg=f"Missing DOM IDs in {html_path.name}: {missing}")

    def test_v2_sprites_and_modes_consistent(self) -> None:
        html_part, js = extract_inline_script(V2_FILE)
        arts = re.findall(r"id:\s*'(\w+)'.*?art:\s*\[(.*?)\]", js, re.S)
        self.assertEqual(len(arts), 4)
        valid_chars = set(".OBLDCGYN")
        for aircraft_id, block in arts:
            rows = re.findall(r'"([^"]+)"', block)
            self.assertEqual(len(rows), 10, msg=f"{aircraft_id} height mismatch")
            self.assertEqual({len(r) for r in rows}, {24}, msg=f"{aircraft_id} row width mismatch")
            unknown = set("".join(rows)) - valid_chars
            self.assertEqual(unknown, set(), msg=f"{aircraft_id} unknown sprite pixels: {unknown}")

        html_modes = set(re.findall(r'data-mode="([^"]+)"', html_part))
        js_modes = set(re.findall(r"selectedMode\s*===\s*'([^']+)'", js))
        self.assertEqual(html_modes, js_modes)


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

    def test_root_redirects_and_serves_html_with_no_cache(self) -> None:
        url = f"http://127.0.0.1:{self.port}/"
        with urllib.request.urlopen(url, timeout=3) as resp:
            body = resp.read()
            self.assertEqual(resp.status, 200)
            self.assertIn("text/html", resp.headers.get("Content-Type", ""))
            self.assertIn("no-store", resp.headers.get("Cache-Control", ""))
            self.assertIn(b"BIT THUNDER", body)

    def test_all_prototypes_served(self) -> None:
        for html_path in ALL_PROTOTYPES:
            with self.subTest(file=html_path.name):
                rel = html_path.relative_to(PROJECT_ROOT).as_posix()
                url = f"http://127.0.0.1:{self.port}/{urllib.parse.quote(rel)}"
                with urllib.request.urlopen(url, timeout=3) as resp:
                    self.assertEqual(resp.status, 200)
                    self.assertEqual(len(resp.read()), html_path.stat().st_size)


class TestHeadlessSimulation(unittest.TestCase):
    def test_v2_boots_and_simulates_all_modes(self) -> None:
        html_part, js = extract_inline_script(V2_FILE)
        html_ids = sorted(set(re.findall(r"""id=["']([^"']+)["']""", html_part)))

        harness = r"""
const vm = require('vm');
const fs = require('fs');

const htmlIds = JSON.parse(process.argv[2]);
const scriptSource = fs.readFileSync(process.argv[3], 'utf8');

function makeCtx2d() {
  return {
    imageSmoothingEnabled: true,
    webkitImageSmoothingEnabled: true,
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    globalAlpha: 1,
    font: '',
    textAlign: 'left',
    textBaseline: 'alphabetic',
    save() {}, restore() {}, translate() {}, rotate() {}, scale() {},
    beginPath() {}, closePath() {}, moveTo() {}, lineTo() {}, arc() {},
    fill() {}, stroke() {}, fillRect() {}, strokeRect() {}, clearRect() {},
    fillText() {}, drawImage() {}, setLineDash() {},
    createLinearGradient() { return { addColorStop() {} }; },
  };
}

function makeEl(id = '', tag = 'div') {
  const classes = new Set();
  const children = [];
  const listeners = {};
  const el = {
    id,
    tagName: tag.toUpperCase(),
    width: 1280,
    height: 720,
    dataset: {},
    style: {},
    textContent: '',
    innerHTML: '',
    className: '',
    children,
    parentNode: null,
    get firstElementChild() { return children[0] || makeEl('child'); },
    classList: {
      add(...cs) { cs.forEach((c) => classes.add(c)); },
      remove(...cs) { cs.forEach((c) => classes.delete(c)); },
      contains(c) { return classes.has(c); },
    },
    appendChild(child) { child.parentNode = el; children.push(child); return child; },
    removeChild(child) { const idx = children.indexOf(child); if (idx >= 0) children.splice(idx, 1); },
    addEventListener(ev, fn) { (listeners[ev] = listeners[ev] || []).push(fn); },
    setAttribute() {},
    getContext() { return makeCtx2d(); },
    _listeners: listeners,
  };
  return el;
}

const elements = new Map();
for (const id of htmlIds) {
  elements.set(id, makeEl(id, id.includes('canvas') ? 'canvas' : 'div'));
}
// Populate child nodes accessed via .firstElementChild
for (const parentId of ['radar-stt-strip', 'row-ir', 'row-sarh']) {
  if (elements.has(parentId)) {
    elements.get(parentId).appendChild(makeEl(parentId + '-child', 'span'));
  }
}

const modePills = ['dogfight', 'ffa', 'overpowered', 'duel', 'survival', 'academy'].map((m) => {
  const b = makeEl('mode-' + m, 'button');
  b.dataset.mode = m;
  return b;
});

let rafCallback = null;
const sandbox = {
  console,
  Math,
  Date,
  Float32Array,
  Boolean,
  Number,
  String,
  Array,
  Object,
  Set,
  Map,
  Infinity,
  NaN,
  isNaN,
  isFinite,
  setTimeout: () => 0,
  clearTimeout: () => {},
  performance: { now: () => 1000 },
  requestAnimationFrame: (cb) => { rafCallback = cb; return 1; },
  navigator: { maxTouchPoints: 0 },
  document: {
    readyState: 'loading',
    documentElement: { clientWidth: 1280, clientHeight: 720 },
    getElementById(id) {
      if (!elements.has(id)) throw new Error('Missing element: ' + id);
      return elements.get(id);
    },
    createElement(tag) { return makeEl('', tag); },
    querySelectorAll(sel) {
      if (sel === '#mode-grid .mode-pill') return modePills;
      return [];
    },
  },
  window: null,
};

sandbox.window = {
  innerWidth: 1280,
  innerHeight: 720,
  visualViewport: null,
  AudioContext: null,
  webkitAudioContext: null,
  addEventListener() {},
  onload: null,
};

const ctx = vm.createContext(sandbox);
vm.runInContext(scriptSource, ctx, { filename: 'bit_thunder_v2.js' });

// Boot game
if (typeof sandbox.window.onload === 'function') {
  sandbox.window.onload();
}

const summary = {};
const modes = ['dogfight', 'ffa', 'overpowered', 'duel', 'survival', 'academy'];

// Step menu background battle
for (let f = 0; f < 20; f++) {
  rafCallback(1016 + f * 16);
}
summary.menuPlanes = vm.runInContext('planes.length', ctx);

// Step each mission mode for 60 frames and verify invariants
for (const mode of modes) {
  vm.runInContext(`selectedMode = ${JSON.stringify(mode)}; startMission();`, ctx);
  for (let f = 0; f < 60; f++) {
    rafCallback(2000 + f * 16);
  }
  const state = vm.runInContext(`({
    gameState,
    planeCount: planes.length,
    aliveCount: planes.filter(p => p.alive).length,
    playerAlive: Boolean(playerPlane && playerPlane.alive),
    playerOp: Boolean(playerPlane && playerPlane.isOverpowered),
    aiOpCount: planes.filter(p => !p.isPlayer && p.isOverpowered).length,
    nanPositions: planes.filter(p => Number.isNaN(p.x) || Number.isNaN(p.y)).length
  })`, ctx);
  summary[mode] = state;
}

console.log(JSON.stringify(summary));
"""
        with (
            tempfile.NamedTemporaryFile("w", suffix=".js", encoding="utf-8", delete=True) as game_js,
            tempfile.NamedTemporaryFile("w", suffix=".js", encoding="utf-8", delete=True) as harness_js,
        ):
            game_js.write(js)
            game_js.flush()
            harness_js.write(harness)
            harness_js.flush()

            res = subprocess.run(
                ["node", harness_js.name, json.dumps(html_ids), game_js.name],
                capture_output=True,
                text=True,
                check=False,
            )
        self.assertEqual(res.returncode, 0, msg=f"Headless simulation failed:\n{res.stderr}")
        summary = json.loads(res.stdout.strip())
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


if __name__ == "__main__":
    unittest.main()
