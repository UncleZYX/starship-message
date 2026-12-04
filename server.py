#!/usr/bin/env python3
"""Starship Message (星语飞船) — tiny game server.

Standard library only. Serves the static files in this directory and a
small JSON API backed by games.json next to this file.

API:
  POST /api/create   JSON {message, difficulty, unlockAt, recipient, author,
                          rocketType, backgroundType, planetType, assistMode,
                          easyAfter, musicStyle} -> {"code": "ABC123"}
  GET  /api/game?code=XXXX -> {"message": ..., "difficulty": ..., "unlockAt": ...,
                               "clears": 0, ...}
                              or 404 {"error": "not_found"}
  POST /api/clear    JSON {code} -> {"clears": 1} (counts one win for the code;
                              unknown code -> 404 {"error": "not_found"})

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
ROCKET_TYPES = ("classic", "cartoon", "future")
BACKGROUND_TYPES = ("nebula", "aurora", "cloud")
PLANET_TYPES = ("earth", "pink", "crystal")
MUSIC_STYLES = ("lively", "romantic", "epic")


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


MAX_CODE_ATTEMPTS = 20  # give up (500) instead of ever overwriting a game


class CodeExhaustedError(Exception):
    """Raised when no unique invite code could be generated."""


def make_code(games):
    """Generate a 6-char code not present in games (max 20 tries)."""
    for _ in range(MAX_CODE_ATTEMPTS):
        code = "".join(random.choice(CODE_ALPHABET) for _ in range(CODE_LENGTH))
        if code not in games:
            return code
    raise CodeExhaustedError("could not generate a unique invite code")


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
        if parsed.path == "/api/clear":
            self._handle_clear()
            return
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
        # Optional letter parts (v3 three-part letter); empty when omitted.
        recipient = data.get("recipient") or ""
        author = data.get("author") or ""
        if not isinstance(recipient, str):
            recipient = ""
        if not isinstance(author, str):
            author = ""
        # Optional custom look (v4); unknown values fall back to defaults.
        rocket_type = data.get("rocketType") or "classic"
        if rocket_type not in ROCKET_TYPES:
            rocket_type = "classic"
        background_type = data.get("backgroundType") or "nebula"
        if background_type not in BACKGROUND_TYPES:
            background_type = "nebula"
        planet_type = data.get("planetType") or "earth"
        if planet_type not in PLANET_TYPES:
            planet_type = "earth"
        assist_mode = data.get("assistMode") is True
        # Optional "becomes easy after" time (v4); empty = disabled.
        easy_after = data.get("easyAfter") or ""
        if not isinstance(easy_after, str):
            easy_after = ""
        # Optional music style (v4); unknown -> lively.
        music_style = data.get("musicStyle") or "lively"
        if music_style not in MUSIC_STYLES:
            music_style = "lively"

        if not isinstance(message, str) or not message.strip():
            self._send_json(400, {"error": "message_required"})
            return
        if difficulty not in DIFFICULTIES:
            difficulty = "medium"
        if not isinstance(unlock_at, str):
            unlock_at = ""

        games = load_games()
        try:
            code = make_code(games)
        except CodeExhaustedError:
            self._send_json(500, {"error": "code_exhausted"})
            return
        # Never overwrite: re-read right before writing, in case another
        # request claimed this code in the meantime.
        latest = load_games()
        if code in latest:
            games = latest
            try:
                code = make_code(games)
            except CodeExhaustedError:
                self._send_json(500, {"error": "code_exhausted"})
                return
        games[code] = {
            "message": message.strip(),
            "recipient": recipient.strip(),
            "author": author.strip(),
            "difficulty": difficulty,
            "unlockAt": unlock_at,
            "rocketType": rocket_type,
            "backgroundType": background_type,
            "planetType": planet_type,
            "assistMode": assist_mode,
            "easyAfter": easy_after.strip(),
            "musicStyle": music_style,
            "clears": 0,
        }
        save_games(games)
        self._send_json(200, {"code": code})

    def _handle_clear(self):
        """POST /api/clear {code} — count one win for a real invite code."""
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
        code = (data.get("code") or "").strip().upper()
        games = load_games()
        game = games.get(code)
        if not game:
            self._send_json(404, {"error": "not_found"})
            return
        game["clears"] = int(game.get("clears") or 0) + 1
        save_games(games)
        self._send_json(200, {"clears": game["clears"]})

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
            # Old games predate the clear counter: report 0, don't rewrite.
            resp = dict(game)
            resp.setdefault("clears", 0)
            self._send_json(200, resp)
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
