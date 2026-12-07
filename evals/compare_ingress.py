"""Compare direct FastAPI with split ingress against local provider fixtures."""

import argparse
import base64
import hashlib
import hmac
import logging
import multiprocessing
import os
from pathlib import Path
import socket
import statistics
import subprocess
import sys
import tempfile
import time
from contextlib import ExitStack

import httpx

ROOT = Path(__file__).resolve().parents[1]
VOICE_SECRET = "eval-voice-secret"
META_SECRET = "eval-meta-secret"
X_SECRET = "eval-x-secret"
TIKTOK_SECRET = "eval-tiktok-secret"
INGRESS_KEY = "eval-internal-ingress"


def serve_backend(port, protected, workspace):
    os.chdir(workspace)
    os.environ.update({
        "SALON_DB_PATH": str(Path(workspace) / "test_ingress.db"),
        "SALON_EXCEL_PATH": str(Path(workspace) / "test_ingress.xlsx"),
        "OMNI_REQUIRE_INGRESS": "1" if protected else "0",
        "OMNI_INGRESS_KEY": INGRESS_KEY,
        "META_TENANT_CREDENTIALS_JSON": '{"salon":{"whatsapp_phone_number_id":"555","whatsapp_access_token":"eval-token"}}',
    })
    import uvicorn
    from backend.app import app
    from backend.routers import messaging
    # Fixtures observe application dispatch while keeping provider access entirely local.
    messaging.universal_orchestrator.process_conversation_turn = lambda **turn: {"reply": turn["user_message"]}
    messaging.notification_dispatcher.send_whatsapp = lambda *args, **kwargs: None
    messaging.notification_dispatcher.send_sms = lambda *args, **kwargs: None
    messaging.meta_messaging.send_reply = lambda *args, **kwargs: None
    messaging.notification_dispatcher.send_twitter_dm = lambda *args, **kwargs: None
    messaging.notification_dispatcher.send_tiktok_dm = lambda *args, **kwargs: None
    logging.getLogger().setLevel(logging.WARNING)
    uvicorn.run(app, host="127.0.0.1", port=port, lifespan="off", log_level="warning")


def free_port():
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        return sock.getsockname()[1]


def start_service(stack, cmd, env, listen_port):
    process = subprocess.Popen(cmd, cwd=ROOT, env=os.environ | env)
    stack.callback(process.wait, timeout=10)
    stack.callback(process.terminate)
    wait_ready(listen_port, "/healthz", process.poll)


def wait_ready(port, path, poll):
    deadline = time.monotonic() + 20
    with httpx.Client(trust_env=False) as client:
        while time.monotonic() < deadline and poll() is None:
            try:
                if client.get(f"http://127.0.0.1:{port}{path}", timeout=0.25).is_success:
                    return
            except httpx.RequestError:
                pass
            time.sleep(0.05)
    raise RuntimeError(f"Local service did not become ready on port {port}")


def signed_hex(secret, payload):
    return hmac.new(secret.encode(), payload, hashlib.sha256).hexdigest()


def percentile(samples, fraction):
    ordered = sorted(samples)
    return ordered[min(len(ordered) - 1, int(len(ordered) * fraction))]


def compare(old, new, guarded, runs):
    voice = b'{"message":{"toolCalls":[{"id":"eval-1","function":{"name":"unknown_eval_tool","arguments":{}}}]}}'
    whatsapp = b'{"entry":[{"changes":[{"value":{"metadata":{"phone_number_id":"555"},"messages":[{"from":"15550101010","text":{"body":"What are your hours?"}}]}}]}]}'
    cases = {
        "Vapi tool-result parity": ("/webhook/vapi-tools?tenant_id=salon", voice, {"X-Vapi-Secret": VOICE_SECRET}),
        "WhatsApp acknowledgement parity": ("/webhook/whatsapp", whatsapp, {"X-Hub-Signature-256": "sha256=" + signed_hex(META_SECRET, whatsapp)}),
    }
    for name, (path, body, headers) in cases.items():
        headers = {"Content-Type": "application/json"} | headers
        samples = {"direct": [], "split": []}
        for _ in range(runs):
            outputs = []
            for target, client in (("direct", old), ("split", new)):
                start = time.perf_counter()
                response = client.post(path, content=body, headers=headers)
                samples[target].append((time.perf_counter() - start) * 1000)
                assert response.status_code == 200, response.text
                outputs.append(response.json())
            assert outputs[0] == outputs[1], (name, outputs)
            if "Vapi" in name:
                assert outputs[0]["results"][0]["toolCallId"] == "eval-1"
            else:
                assert outputs[0] == {"status": "processed"}
        print(f"{name} | {runs} requests per path")
        for target, values in samples.items():
            print(f"  {target:6s} p50 {statistics.median(values):.2f} ms  p95 {percentile(values, .95):.2f} ms")

    for path in ("/webhook/vapi-tools", "/api/vapi-tools", "/webhook/vapi-end-of-call", "/vapi-end-of-call",
                 "/webhook/whatsapp", "/webhook/messenger", "/webhook/instagram", "/webhook/threads",
                 "/api/webhook/twitter", "/api/messaging/tiktok/webhook"):
        blocked = new.post(path, content=b'{}', headers={"Content-Type": "application/json", "X-Omni-Ingress": INGRESS_KEY})
        assert blocked.status_code == 401, (path, blocked.status_code)
        assert guarded.post(path, json={}).status_code == 401

    assert new.post("/webhook/whatsapp", content=whatsapp + b" ", headers=cases["WhatsApp acknowledgement parity"][2] | {"Content-Type": "application/json"}).status_code == 401
    challenge = new.get("/webhook/instagram", params={"hub.mode": "subscribe", "hub.challenge": "eval", "hub.verify_token": "verify-meta"})
    assert (challenge.status_code, challenge.text) == (200, "eval")
    assert new.get("/webhook/instagram", params={"hub.mode": "subscribe", "hub.challenge": "eval", "hub.verify_token": "wrong"}).status_code == 403
    form = b"Body=Can+I+book%3F&From=%2B15550101010"
    external_url = "https://hooks.example/webhook/sms"
    form_signature = base64.b64encode(hmac.digest(
        b"eval-twilio", (external_url + "BodyCan I book?From+15550101010").encode(), "sha1"
    )).decode()
    form_headers = {"Content-Type": "application/x-www-form-urlencoded", "X-Twilio-Signature": form_signature}
    assert new.post("/webhook/sms", content=form, headers=form_headers).json() == {"status": "success", "channel": "sms_twilio"}
    assert new.post("/webhook/sms", content=form + b"%31", headers=form_headers).status_code == 401
    assert new.post("/api/voice/instant-call", json={}).status_code == 404
    assert new.post("/webhook/reddit", json={}).status_code == 404
    assert new.post("/webhook/vapi-tools", content=b" " * (1024 * 1024 + 1), headers={"X-Vapi-Secret": VOICE_SECRET}).status_code == 413

    x_event = b'{"direct_message_events":[{"message_create":{"sender_id":"sender","message_data":{"text":"Is Friday available?"}}}]}'
    x_signature = base64.b64encode(hmac.digest(X_SECRET.encode(), x_event, "sha256")).decode()
    assert new.post("/webhook/twitter", content=x_event, headers={"x-twitter-webhooks-signature": "sha256=" + x_signature}).json() == {"status": "ok"}
    assert new.get("/webhook/twitter", params={"crc_token": "challenge"}).json()["response_token"].startswith("sha256=")
    tiktok_event = b'{"event":"message","from_user_id":"sender","content":{"text":"Can I book for Friday?"}}'
    for age, expected in ((0, 200), (301, 401)):
        timestamp = str(int(time.time()) - age)
        signature = signed_hex(TIKTOK_SECRET, timestamp.encode() + b"." + tiktok_event)
        assert new.post("/webhook/tiktok", content=tiktok_event, headers={"TikTok-Signature": f"t={timestamp},s={signature}"}).status_code == expected
    print("Authentication, payload integrity, size limit and replay-window checks passed.")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--voice", type=Path, required=True)
    parser.add_argument("--meta", type=Path, required=True)
    parser.add_argument("--runs", type=int, default=50)
    args = parser.parse_args()
    if args.runs < 1:
        parser.error("--runs must be positive")

    if os.getenv("PYTHON_DOTENV_DISABLED") != "1":
        parser.error("Run inside the isolated environment documented in services/README.md")
    sys.path.insert(0, str(ROOT))
    ports = [free_port() for _ in range(5)]
    while len(set(ports)) != len(ports):
        ports = [free_port() for _ in range(5)]
    direct, backend, voice, meta, gateway = ports
    with tempfile.TemporaryDirectory() as temp, ExitStack() as stack:
        for port, protected in ((direct, False), (backend, True)):
            workspace = Path(temp) / str(port)
            workspace.mkdir()
            process = multiprocessing.Process(target=serve_backend, args=(port, protected, workspace))
            process.start()
            stack.callback(process.join, 10)
            stack.callback(process.terminate)
            wait_ready(port, "/health", lambda p=process: p.exitcode)

        def local(port):
            return f"http://127.0.0.1:{port}"

        env = {"BACKEND_URL": local(backend), "OMNI_INGRESS_KEY": INGRESS_KEY}
        start_service(stack, [str(args.voice.resolve())], env | {"LISTEN_ADDR": f"127.0.0.1:{voice}", "VAPI_WEBHOOK_SECRET": VOICE_SECRET}, voice)
        start_service(stack, [str(args.meta.resolve())], env | {"LISTEN_ADDR": f"127.0.0.1:{meta}", "META_APP_SECRET": META_SECRET, "META_VERIFY_TOKEN": "verify-meta",
            "TWILIO_AUTH_TOKEN": "eval-twilio", "PUBLIC_WEBHOOK_ORIGIN": "https://hooks.example"}, meta)
        start_service(stack, ["node", str(ROOT / "services/social-gateway/server.mjs")], env | {
            "PORT": str(gateway), "VOICE_INGRESS_URL": local(voice), "META_INGRESS_URL": local(meta),
            "TWITTER_API_SECRET": X_SECRET, "TIKTOK_CLIENT_SECRET": TIKTOK_SECRET,
        }, gateway)
        with httpx.Client(base_url=local(direct), trust_env=False) as old, \
             httpx.Client(base_url=local(gateway), trust_env=False) as new, \
             httpx.Client(base_url=local(backend), trust_env=False) as guarded:
            compare(old, new, guarded, args.runs)


if __name__ == "__main__":
    main()
