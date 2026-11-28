#!/usr/bin/env python3
"""Local development HTTP server for Bit Thunder."""

from __future__ import annotations

import argparse
import functools
import http.server
import json
import pathlib
import random
import socketserver
import string
import threading
import urllib.parse

PROJECT_ROOT = pathlib.Path(__file__).resolve().parent.parent
PROTOTYPES_DIR = PROJECT_ROOT / "prototypes"
DEFAULT_ENTRY = "prototypes/bit_thunder_classic_2d_pixel_radar_missile_dogfight_(v2).html"
MAX_LOBBY_PLAYERS = 8

_LOBBIES_LOCK = threading.Lock()
_LOBBIES: dict[str, dict] = {}
_QUICKPLAY_MODES: list[tuple[str, str, str]] = [
    ("dogfight", "AIR", "TEAMS"),
    ("ffa", "AIR", "FFA"),
    ("air_escort", "AIR", "TEAMS"),
    ("sea_dogfight", "SEA", "TEAMS"),
    ("sea_ffa", "SEA", "FFA"),
    ("ground_dogfight", "GROUND", "TEAMS"),
    ("ground_killstreak", "GROUND", "TEAMS"),
    ("heli_dogfight", "HELI", "TEAMS"),
    ("combined_8v8", "COMBINED", "TEAMS"),
    ("combined_4v4", "COMBINED", "TEAMS"),
    ("combined_ffa", "COMBINED", "FFA"),
]


def _normalize_visibility(raw: object) -> str:
    return "PRIVATE" if str(raw or "PUBLIC").strip().upper() == "PRIVATE" else "PUBLIC"


def _gen_lobby_code() -> str:
    alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
    return "BT-" + "".join(random.choice(alphabet) for _ in range(4))


def _add_player_to_lobby(lobby: dict, name: str) -> dict:
    blue_n = sum(1 for p in lobby["players"] if p.get("team") == "blue")
    red_n = sum(1 for p in lobby["players"] if p.get("team") == "red")
    team = "ffa" if lobby["teamMode"] == "FFA" else ("blue" if blue_n <= red_n else "red")
    player = {
        "id": f"p_{len(lobby['players']) + 1}",
        "name": str(name or f"PILOT-{len(lobby['players']) + 1}")[:16],
        "team": team,
        "isHost": False,
        "ready": False,
    }
    lobby["players"].append(player)
    return player


class NoCacheHandler(http.server.SimpleHTTPRequestHandler):
    """Static file + Multiplayer Lobby JSON API handler for local & server hosting."""

    default_entry: str = DEFAULT_ENTRY

    def end_headers(self) -> None:
        self.send_header("Cache-Control", "no-store, no-cache, must-revalidate")
        self.send_header("Pragma", "no-cache")
        self.send_header("Expires", "0")
        super().end_headers()

    def _send_json(self, status: int, payload: object) -> None:
        raw = json.dumps(payload).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def _read_json_body(self) -> dict:
        length = int(self.headers.get("Content-Length", "0") or "0")
        if length <= 0:
            return {}
        raw = self.rfile.read(min(length, 65536))
        try:
            data = json.loads(raw.decode("utf-8"))
            return data if isinstance(data, dict) else {}
        except Exception:
            return {}

    def do_GET(self) -> None:
        parsed = urllib.parse.urlsplit(self.path)
        if parsed.path == "/api/lobbies":
            qs = urllib.parse.parse_qs(parsed.query)
            joinable_only = qs.get("joinable", ["0"])[0] in ("1", "true", "yes")
            with _LOBBIES_LOCK:
                # Only PUBLIC lobbies are ever listed publicly; PRIVATE lobbies require an invite code.
                public_lobbies = [
                    l for l in _LOBBIES.values()
                    if _normalize_visibility(l.get("visibility")) == "PUBLIC"
                    and (not joinable_only or len(l.get("players", [])) < MAX_LOBBY_PLAYERS)
                ]
                self._send_json(200, {"maxPlayers": MAX_LOBBY_PLAYERS, "lobbies": public_lobbies})
            return
        if parsed.path.startswith("/api/lobbies/"):
            code = urllib.parse.unquote(parsed.path.split("/api/lobbies/", 1)[1]).strip("/").upper()
            with _LOBBIES_LOCK:
                lobby = _LOBBIES.get(code)
            if not lobby:
                self._send_json(404, {"error": "LOBBY_NOT_FOUND"})
            else:
                self._send_json(200, lobby)
            return
        if parsed.path in ("", "/"):
            target = self.default_entry
            if (PROJECT_ROOT / "index.html").exists():
                target = "index.html"
            encoded = "/" + urllib.parse.quote(target)
            self.send_response(302)
            self.send_header("Location", encoded)
            self.end_headers()
            return
        super().do_GET()

    def do_POST(self) -> None:
        parsed = urllib.parse.urlsplit(self.path)
        body = self._read_json_body()

        if parsed.path == "/api/lobbies":
            with _LOBBIES_LOCK:
                code = str(body.get("code") or _gen_lobby_code()).upper()
                players = body.get("players")
                if not isinstance(players, list) or not players:
                    players = [{
                        "id": "p_1",
                        "name": str(body.get("hostName") or "CAPTAIN-1")[:16],
                        "team": "ffa" if body.get("teamMode") == "FFA" else "blue",
                        "isHost": True,
                        "ready": True,
                    }]
                players = players[:MAX_LOBBY_PLAYERS]
                lobby = {
                    "code": code,
                    "modeId": str(body.get("modeId") or "combined_8v8"),
                    "theater": str(body.get("theater") or "COMBINED"),
                    "teamMode": "FFA" if body.get("teamMode") == "FFA" else "TEAMS",
                    "visibility": _normalize_visibility(body.get("visibility")),
                    "maxPlayers": MAX_LOBBY_PLAYERS,
                    "players": players,
                    "status": str(body.get("status") or "WAITING"),
                }
                _LOBBIES[code] = lobby
            self._send_json(201, lobby)
            return

        if parsed.path == "/api/lobbies/quickplay":
            exclude_code = str(body.get("excludeCode") or "").strip().upper()
            player_name = str(body.get("name") or "PILOT-1")[:16]
            create_if_none = bool(body.get("createIfNone", False))
            with _LOBBIES_LOCK:
                open_public = [
                    l for l in _LOBBIES.values()
                    if _normalize_visibility(l.get("visibility")) == "PUBLIC"
                    and len(l.get("players", [])) < MAX_LOBBY_PLAYERS
                    and l.get("code") != exclude_code
                ]
                if open_public:
                    chosen = random.choice(open_public)
                    player = _add_player_to_lobby(chosen, player_name)
                    self._send_json(200, {"matched": True, "created": False, "lobby": chosen, "player": player})
                    return
                if create_if_none:
                    mode_id, theater, team_mode = random.choice(_QUICKPLAY_MODES)
                    code = _gen_lobby_code()
                    host = {
                        "id": "p_1",
                        "name": player_name,
                        "team": "ffa" if team_mode == "FFA" else "blue",
                        "isHost": True,
                        "ready": True,
                    }
                    lobby = {
                        "code": code,
                        "modeId": mode_id,
                        "theater": theater,
                        "teamMode": team_mode,
                        "visibility": "PUBLIC",
                        "maxPlayers": MAX_LOBBY_PLAYERS,
                        "players": [host],
                        "status": "WAITING",
                    }
                    _LOBBIES[code] = lobby
                    self._send_json(201, {"matched": False, "created": True, "lobby": lobby, "player": host})
                    return
            self._send_json(404, {"error": "NO_PUBLIC_LOBBIES"})
            return

        if parsed.path.startswith("/api/lobbies/") and parsed.path.endswith("/visibility"):
            code = urllib.parse.unquote(parsed.path[len("/api/lobbies/"):-len("/visibility")]).strip("/").upper()
            with _LOBBIES_LOCK:
                lobby = _LOBBIES.get(code)
                if not lobby:
                    self._send_json(404, {"error": "LOBBY_NOT_FOUND"})
                    return
                lobby["visibility"] = _normalize_visibility(body.get("visibility"))
                self._send_json(200, lobby)
            return

        if parsed.path.startswith("/api/lobbies/") and parsed.path.endswith("/join"):
            code = urllib.parse.unquote(parsed.path[len("/api/lobbies/"):-len("/join")]).strip("/").upper()
            with _LOBBIES_LOCK:
                lobby = _LOBBIES.get(code)
                if not lobby:
                    self._send_json(404, {"error": "LOBBY_NOT_FOUND"})
                    return
                if len(lobby["players"]) >= MAX_LOBBY_PLAYERS:
                    self._send_json(409, {"error": "LOBBY_FULL", "maxPlayers": MAX_LOBBY_PLAYERS})
                    return
                _add_player_to_lobby(lobby, str(body.get("name") or f"PILOT-{len(lobby['players']) + 1}"))
                self._send_json(200, lobby)
            return

        self._send_json(404, {"error": "UNKNOWN_ENDPOINT"})


class ThreadingHTTPServer(socketserver.ThreadingMixIn, http.server.HTTPServer):
    daemon_threads = True
    allow_reuse_address = True


def create_server(
    host: str = "127.0.0.1",
    port: int = 8000,
    directory: pathlib.Path = PROJECT_ROOT,
    entry: str = DEFAULT_ENTRY,
    quiet: bool = False,
) -> ThreadingHTTPServer:
    """Create a configured local dev server instance."""

    class ConfiguredHandler(NoCacheHandler):
        default_entry = entry

        def log_message(self, format: str, *args: object) -> None:  # noqa: A002
            if not quiet:
                super().log_message(format, *args)

    handler = functools.partial(ConfiguredHandler, directory=str(directory))
    return ThreadingHTTPServer((host, port), handler)


def main() -> None:
    parser = argparse.ArgumentParser(description="Run Bit Thunder locally.")
    parser.add_argument("--host", default="127.0.0.1", help="Bind address (default: 127.0.0.1)")
    parser.add_argument("--port", type=int, default=8000, help="Port number (default: 8000)")
    parser.add_argument(
        "--entry",
        default=DEFAULT_ENTRY,
        help="Default HTML file redirected from /",
    )
    args = parser.parse_args()

    server = create_server(host=args.host, port=args.port, entry=args.entry)
    actual_port = server.server_address[1]
    base_url = f"http://{args.host}:{actual_port}"
    print(f"Bit Thunder dev server listening on {base_url}")
    print(f"  Default build : {base_url}/")
    if (PROJECT_ROOT / "index.html").exists():
        print(f"  Active v2+    : {base_url}/index.html")
    if PROTOTYPES_DIR.exists():
        for html_file in sorted(PROTOTYPES_DIR.glob("*.html")):
            rel = html_file.relative_to(PROJECT_ROOT).as_posix()
            print(f"  Prototype     : {base_url}/{urllib.parse.quote(rel)}")
    print("Press Ctrl+C to stop.")

    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nShutting down dev server.")
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
