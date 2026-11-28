#!/usr/bin/env python3
"""Local development HTTP server for Bit Thunder."""

from __future__ import annotations

import argparse
import functools
import http.server
import pathlib
import socketserver
import urllib.parse

PROJECT_ROOT = pathlib.Path(__file__).resolve().parent.parent
PROTOTYPES_DIR = PROJECT_ROOT / "prototypes"
DEFAULT_ENTRY = "prototypes/bit_thunder_classic_2d_pixel_radar_missile_dogfight_(v2).html"


class NoCacheHandler(http.server.SimpleHTTPRequestHandler):
    """Static file handler with Cache-Control disabled for rapid local testing."""

    default_entry: str = DEFAULT_ENTRY

    def end_headers(self) -> None:
        self.send_header("Cache-Control", "no-store, no-cache, must-revalidate")
        self.send_header("Pragma", "no-cache")
        self.send_header("Expires", "0")
        super().end_headers()

    def do_GET(self) -> None:
        parsed = urllib.parse.urlsplit(self.path)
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
