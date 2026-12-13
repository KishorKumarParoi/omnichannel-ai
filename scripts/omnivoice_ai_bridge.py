#!/usr/bin/env python3
"""OmniVoice Local Realtime AI Bridge.

Bridges your already-authenticated local AI CLIs (Antigravity `agy`, OpenAI `codex` /
ChatGPT Pro & Business, Anthropic `claude`, and `opencode`) to your OmniVoice workspace
(`https://omnivoice.chat`) over an OpenAI-compatible `/v1/chat/completions` HTTP endpoint
protected by a random Bearer token.

Usage:
  python3 scripts/omnivoice_ai_bridge.py --tunnel
  python3 scripts/omnivoice_ai_bridge.py --port 8787
"""

from __future__ import annotations

import argparse
import json
import os
import re
import secrets
import shutil
import subprocess
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Any


CLI_BINARIES: dict[str, list[str]] = {
    "google_antigravity": ["agy"],
    "openai_codex": ["codex"],
    "chatgpt_pro_business": ["codex"],
    "anthropic_claude": ["claude"],
    "opencode": ["opencode"],
}


def detect_available_clis() -> dict[str, str]:
    found: dict[str, str] = {}
    for provider, bins in CLI_BINARIES.items():
        for name in bins:
            path = shutil.which(name)
            if path:
                found[provider] = path
                break
    return found


def _resolve_provider(model_id: str) -> tuple[str, str]:
    raw = (model_id or "").strip()
    if raw.startswith("bridge/") and ":" in raw:
        prefix, inner_model = raw[len("bridge/"):].split(":", 1)
        return prefix.strip().lower(), inner_model.strip()
    low = raw.lower()
    if "claude" in low or "anthropic" in low:
        return "anthropic_claude", raw
    if "opencode" in low:
        return "opencode", raw
    if "gemini" in low or "antigravity" in low:
        return "google_antigravity", raw
    if "codex" in low:
        return "openai_codex", raw
    return "chatgpt_pro_business", raw or "gpt-5.4"


def _format_messages(messages: list[dict[str, Any]]) -> str:
    parts: list[str] = []
    for msg in messages:
        role = str(msg.get("role") or "user").upper()
        content = msg.get("content")
        if isinstance(content, list):
            content = "\n".join(
                str(item.get("text") or "") for item in content if isinstance(item, dict)
            )
        text = str(content or "").strip()
        if text:
            parts.append(f"[{role}]\n{text}")
    return "\n\n".join(parts).strip() or "Respond confirming you are online."


def run_provider_cli(provider: str, inner_model: str, prompt: str, clis: dict[str, str]) -> str:
    bin_path = clis.get(provider)
    if not bin_path:
        raise RuntimeError(f"Local CLI for '{provider}' is not installed on this machine.")

    if provider in {"openai_codex", "chatgpt_pro_business"}:
        cmd = [bin_path, "exec", "--skip-git-repo-check", prompt]
    elif provider == "anthropic_claude":
        cmd = [bin_path, "-p", prompt, "--output-format", "text"]
    elif provider == "opencode":
        cmd = [bin_path, "run", prompt]
    elif provider == "google_antigravity":
        cmd = [bin_path, "chat", "--prompt", prompt]
    else:
        raise RuntimeError(f"Unsupported provider: {provider}")

    env = os.environ.copy()
    env.setdefault("NO_COLOR", "1")
    proc = subprocess.run(
        cmd,
        capture_output=True,
        text=True,
        timeout=90,
        env=env,
    )
    output = (proc.stdout or "").strip()
    if proc.returncode != 0 and not output:
        err = (proc.stderr or "").strip()
        raise RuntimeError(f"{provider} CLI exited {proc.returncode}: {err[:240]}")
    return output or f"Online via {provider} ({inner_model})."


def make_handler(bridge_token: str, clis: dict[str, str]):
    class BridgeHandler(BaseHTTPRequestHandler):
        def log_message(self, fmt: str, *args: Any) -> None:
            sys.stdout.write(f"[omnivoice-bridge] {self.address_string()} - {fmt % args}\n")
            sys.stdout.flush()

        def _send_json(self, status: int, payload: dict[str, Any]) -> None:
            body = json.dumps(payload).encode("utf-8")
            self.send_response(status)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Access-Control-Allow-Origin", "*")
            self.send_header("Access-Control-Allow-Headers", "Authorization, Content-Type")
            self.end_headers()
            self.wfile.write(body)

        def _authorized(self) -> bool:
            auth = (self.headers.get("Authorization") or "").strip()
            expected = f"Bearer {bridge_token}"
            return secrets.compare_digest(auth, expected)

        def do_OPTIONS(self) -> None:  # noqa: N802
            self.send_response(204)
            self.send_header("Access-Control-Allow-Origin", "*")
            self.send_header("Access-Control-Allow-Headers", "Authorization, Content-Type")
            self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
            self.end_headers()

        def do_GET(self) -> None:  # noqa: N802
            if not self._authorized():
                self._send_json(401, {"error": "Unauthorized bridge token"})
                return
            if self.path.rstrip("/") == "/health":
                self._send_json(
                    200,
                    {
                        "status": "ok",
                        "bridge": "omnivoice-local-ai-bridge",
                        "providers": sorted(clis.keys()),
                        "clis": clis,
                    },
                )
                return
            if self.path.rstrip("/") == "/v1/models":
                models = [
                    {"id": f"bridge/{prov}", "object": "model", "owned_by": prov}
                    for prov in sorted(clis.keys())
                ]
                self._send_json(200, {"object": "list", "data": models})
                return
            self._send_json(404, {"error": "Not found"})

        def do_POST(self) -> None:  # noqa: N802
            if not self._authorized():
                self._send_json(401, {"error": "Unauthorized bridge token"})
                return
            if self.path.rstrip("/") != "/v1/chat/completions":
                self._send_json(404, {"error": "Not found"})
                return
            length = int(self.headers.get("Content-Length") or 0)
            raw = self.rfile.read(length) if length > 0 else b"{}"
            try:
                body = json.loads(raw.decode("utf-8"))
            except Exception:
                self._send_json(400, {"error": "Invalid JSON body"})
                return

            model_id = str(body.get("model") or "bridge/openai_codex:gpt-5.3-codex")
            messages = body.get("messages") or []
            provider, inner_model = _resolve_provider(model_id)
            prompt = _format_messages(messages)
            try:
                reply = run_provider_cli(provider, inner_model, prompt, clis)
            except Exception as exc:
                self._send_json(502, {"error": str(exc)})
                return

            est_tokens = max(32, (len(prompt) + len(reply)) // 4)
            self._send_json(
                200,
                {
                    "id": f"chatcmpl-ov-{secrets.token_hex(6)}",
                    "object": "chat.completion",
                    "created": int(time.time()),
                    "model": model_id,
                    "choices": [
                        {
                            "index": 0,
                            "message": {"role": "assistant", "content": reply},
                            "finish_reason": "stop",
                        }
                    ],
                    "usage": {
                        "prompt_tokens": max(16, len(prompt) // 4),
                        "completion_tokens": max(16, len(reply) // 4),
                        "total_tokens": est_tokens,
                    },
                },
            )

    return BridgeHandler


def start_cloudflared_tunnel(port: int, token: str, providers: list[str]) -> subprocess.Popen[str] | None:
    cf = shutil.which("cloudflared")
    if not cf:
        print("[omnivoice-bridge] cloudflared not found. Install via `brew install cloudflared`.")
        return None

    proc = subprocess.Popen(
        [cf, "tunnel", "--url", f"http://127.0.0.1:{port}", "--no-autoupdate"],
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        text=True,
    )

    def _watch() -> None:
        assert proc.stdout is not None
        url_re = re.compile(r"https://[a-zA-Z0-9-]+\.trycloudflare\.com")
        announced = False
        for line in proc.stdout:
            if not announced:
                match = url_re.search(line)
                if match:
                    announced = True
                    public_url = match.group(0)
                    print("\n" + "=" * 68)
                    print("  OMNIVOICE REALTIME AI BRIDGE IS LIVE!")
                    print("=" * 68)
                    print(f"  Bridge HTTPS URL : {public_url}/v1")
                    print(f"  Bridge Token     : {token}")
                    print(f"  Detected Accounts: {', '.join(providers) or 'none'}")
                    print("-" * 68)
                    print("  Paste the Bridge HTTPS URL + Bridge Token into:")
                    print("  https://omnivoice.chat/workspace -> Connections & Models -> Local AI Bridge")
                    print("=" * 68 + "\n", flush=True)

    threading.Thread(target=_watch, daemon=True).start()
    return proc


def main() -> None:
    parser = argparse.ArgumentParser(description="OmniVoice Local Realtime AI Bridge")
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=8787)
    parser.add_argument("--token", default="")
    parser.add_argument("--tunnel", action="store_true", help="Expose via cloudflared quick HTTPS tunnel")
    args = parser.parse_args()

    token = args.token.strip() or f"ov_bridge_{secrets.token_hex(12)}"
    clis = detect_available_clis()
    providers = sorted(clis.keys())

    server = ThreadingHTTPServer((args.host, args.port), make_handler(token, clis))
    print(f"[omnivoice-bridge] Listening on http://{args.host}:{args.port}/v1")
    print(f"[omnivoice-bridge] Bridge Token: {token}")
    print(f"[omnivoice-bridge] Detected local CLIs: {', '.join(providers) or 'none'}")

    tunnel_proc = start_cloudflared_tunnel(args.port, token, providers) if args.tunnel else None
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\n[omnivoice-bridge] Shutting down...")
    finally:
        server.server_close()
        if tunnel_proc:
            tunnel_proc.terminate()


if __name__ == "__main__":
    main()
