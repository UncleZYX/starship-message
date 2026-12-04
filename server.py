#!/usr/bin/env python3
"""Starship Message (星语飞船) — tiny game server.

Standard library only. Serves the static files in this directory and a
small JSON API backed by games.json next to this file.

API:
  POST /api/create   JSON {message, difficulty, unlockAt} -> {"code": "ABC123"}
  GET  /api/game?code=XXXX -> {"message": ..., "difficulty": ..., "unlockAt": ...}
                              or 404 {"error": "not_found"}

Run:
  python3 server.py            (defaults to port 8000)
  PORT=9000 python3 server.py  (custom port)
Then open http://localhost:8000/
"""

import json
import os
import random
import string
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse, parse_qs

HERE = os.path.dirname(os.path.abspath(__file__))
GAMES_FILE = os.path.join(HERE, "games.json")

# Ambiguous characters (0/O, 1/I) are excluded so codes read cleanly.
CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
CODE_LENGTH = 6
DIFFICULTIES = ("easy", "medium", "hard", "challenge")


def load_games():
    try:
        with open(GAMES_FILE, "r", encoding="utf-8") as f:
            data = json.load(f)
        return data if isinstance(data, dict) else {}
    except (FileNotFoundError, json.JSONDecodeError):
        return {}


def save_games(games):
    tmp = GAMES_FILE + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(games, f, ensure_ascii=False, indent=2)
    os.replace(tmp, GAMES_FILE)


def make_code(games):
    while True:
        code = "".join(random.choice(CODE_ALPHABET) for _ in range(CODE_LENGTH))
        if code not in games:
            return code


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=HERE, **kwargs)

    def log_message(self, fmt, *args):
        # Quiet, single-line request log.
        print("%s - %s" % (self.address_string(), fmt % args))

    def _send_json(self, status, payload):
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_POST(self):
        parsed = urlparse(self.path)
        if parsed.path != "/api/create":
            self._send_json(404, {"error": "not_found"})
            return
        try:
            length = int(self.headers.get("Content-Length") or 0)
        except ValueError:
            length = 0
        raw = self.rfile.read(length) if length > 0 else b""
        try:
            data = json.loads(raw.decode("utf-8")) if raw else {}
        except (ValueError, UnicodeDecodeError):
            self._send_json(400, {"error": "bad_json"})
            return

        message = data.get("message")
        difficulty = data.get("difficulty", "medium")
        unlock_at = data.get("unlockAt") or ""

        if not isinstance(message, str) or not message.strip():
            self._send_json(400, {"error": "message_required"})
            return
        if difficulty not in DIFFICULTIES:
            difficulty = "medium"
        if not isinstance(unlock_at, str):
            unlock_at = ""

        games = load_games()
        code = make_code(games)
        games[code] = {
            "message": message.strip(),
            "difficulty": difficulty,
            "unlockAt": unlock_at,
        }
        save_games(games)
        self._send_json(200, {"code": code})

    def do_GET(self):
        parsed = urlparse(self.path)
        if parsed.path == "/api/game":
            query = parse_qs(parsed.query)
            code = (query.get("code") or [""])[0].strip().upper()
            games = load_games()
            game = games.get(code)
            if not game:
                self._send_json(404, {"error": "not_found"})
                return
            self._send_json(200, game)
            return
        # Everything else: static files from this directory.
        if parsed.path == "/":
            self.path = "/index.html"
        super().do_GET()


def main():
    port = int(os.environ.get("PORT", "8000"))
    server = ThreadingHTTPServer(("0.0.0.0", port), Handler)
    print("Starship Message server running at http://localhost:%d/" % port)
    print("Serving files from %s" % HERE)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nStopping.")
        server.shutdown()


if __name__ == "__main__":
    main()
