"""Fake OpenAI Responses endpoint for chaos drills (#72). Standard library only.

    python infra/chaos/fake_provider.py --port 9500 --mode ok
    OPENAI_BASE_URL=http://127.0.0.1:9500/v1 OPENAI_API_KEY=chaos-drill ...   # the API under test

Switch the fault while the drill runs, without restarting anything:

    curl -X POST 'http://127.0.0.1:9500/__fault?mode=503'    # every call fails with 503
    curl -X POST 'http://127.0.0.1:9500/__fault?mode=slow'   # answers after 25 s (client timeout is 20 s)
    curl -X POST 'http://127.0.0.1:9500/__fault?mode=ok'     # healthy again

In "ok" mode it returns a schema-valid match built from the request, so the app
takes its normal AI path. No real provider is called and nothing is billed.
"""
import argparse
import json
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlparse

STATE = {"mode": "ok", "calls": 0}
LOCK = threading.Lock()


def _match(payload):
    try:
        skills = json.loads(payload["input"][1]["content"][0]["text"])
        have = {s.casefold() for s in skills["candidate_skills"]}
        need = list(skills["required_skills"])
    except (KeyError, IndexError, TypeError, ValueError):
        have, need = set(), []
    matched = [s for s in need if s.casefold() in have]
    gaps = [s for s in need if s.casefold() not in have]
    if not matched or not gaps:
        level = "insufficient_data"
    else:
        level = "strong" if len(matched) > len(gaps) else "moderate"
    result = {"match_level": level, "matched_skills": matched, "skill_gaps": gaps,
              "explanation": "Fake provider answer for a chaos drill."}
    return {"output": [{"type": "message", "content": [
        {"type": "output_text", "text": json.dumps(result)}]}]}


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *_args):
        pass

    def _send(self, status, body):
        data = json.dumps(body).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_POST(self):  # noqa: N802 - http.server naming
        url = urlparse(self.path)
        if url.path == "/__fault":
            mode = parse_qs(url.query).get("mode", ["ok"])[0]
            with LOCK:
                STATE["mode"] = mode
            print(f"{time.strftime('%H:%M:%S')} fault mode -> {mode}", flush=True)
            return self._send(200, STATE)
        length = int(self.headers.get("Content-Length") or 0)
        payload = json.loads(self.rfile.read(length) or b"{}")
        with LOCK:
            STATE["calls"] += 1
            mode = STATE["mode"]
        if mode == "503":
            return self._send(503, {"error": {"message": "chaos drill: upstream unavailable"}})
        if mode == "slow":
            time.sleep(25)
        return self._send(200, _match(payload))

    def do_GET(self):  # noqa: N802
        self._send(200, STATE)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--port", type=int, default=9500)
    parser.add_argument("--mode", default="ok", choices=["ok", "503", "slow"])
    args = parser.parse_args()
    STATE["mode"] = args.mode
    ThreadingHTTPServer(("127.0.0.1", args.port), Handler).serve_forever()
