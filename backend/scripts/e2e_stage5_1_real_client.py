"""Stage 5.1 - real React (2D Pitch2DView / 3D MatchPitchLiveScene) + real FastAPI + PG + Redis E2E.

Orchestrates:
  * the REAL FastAPI app (``app.main.create_app``) in a separate OS process on real PostgreSQL/Redis,
  * the REAL production React build served as a static SPA (no mocked UI, no mocked API/WS),
  * a worker-side control endpoint that drives ``CanonicalLiveExecutionService`` (start/step/pause/
    resume/fallback) exactly like the live worker (commit-then-publish), and
  * real Google Chrome driven by Playwright (runs in a separate interpreter).

The browser WebSocket is only *wrapped* (pass-through recorder) to expose stream ids/timestamps and to
let the test sever the live socket to exercise the app's real reconnect/replay path.
"""

from __future__ import annotations

import argparse
import json
import os
import subprocess
import sys
import threading
import time
import urllib.request
from http.server import BaseHTTPRequestHandler, SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[2]
BACKEND_DIR = REPO_ROOT / "backend"
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

PLAYWRIGHT_PY = "/opt/pyenv/versions/3.12.16/bin/python"
VIEWER_PASSWORD = "S51-e2e-Viewer-pw-9931!"  # pragma: allowlist secret
AUTH_SECRET = "stage5-1-e2e-secret-not-for-production"  # pragma: allowlist secret


def _spa_handler(directory: str):
    class Handler(SimpleHTTPRequestHandler):
        def __init__(self, *a, **k):
            super().__init__(*a, directory=directory, **k)

        def do_GET(self):  # noqa: N802
            path = self.translate_path(self.path.split("?")[0])
            if not os.path.exists(path) or os.path.isdir(path):
                self.path = "/index.html"
            return super().do_GET()

        def log_message(self, *a):
            return

    return Handler


PLAYWRIGHT_DRIVER = r"""
import json, sys, time, urllib.request
from playwright.sync_api import sync_playwright

cfg = json.loads(sys.argv[1])
web, ctl, match_id, out_dir, token = cfg["web"], cfg["ctl"], cfg["match_id"], cfg["out_dir"], cfg["token"]

INIT = '''
(() => {
  localStorage.setItem("gtex_access", %s);
  localStorage.setItem("gtex_refresh", %s);
  const Native = window.WebSocket;
  window.__E2E_WS__ = {sockets: [], messages: [], streamIds: [], opens: 0, closes: 0};
  function Wrapped(url, protocols) {
    const ws = protocols === undefined ? new Native(url) : new Native(url, protocols);
    const rec = window.__E2E_WS__;
    rec.sockets.push({ws, url: String(url)});
    ws.addEventListener("open", () => { rec.opens += 1; });
    ws.addEventListener("close", () => { rec.closes += 1; });
    ws.addEventListener("message", (ev) => {
      const recv = Date.now();
      try {
        const d = JSON.parse(ev.data);
        const sid = d.stream_id || d.id || d.cursor || (d.envelope && d.envelope.stream_id) || (d.payload && d.payload.stream_id) || (d.meta && d.meta.stream_id) || null;
        rec.messages.push({type: d.type || d.event_type || null, sid, recv});
        if (!rec.types) rec.types = {}; rec.types[d.type] = (rec.types[d.type] || 0) + 1; if (!rec.samples) rec.samples = []; if (["heartbeat","viewer_count","subscription_ack","snapshot"].indexOf(d.type) < 0 && rec.samples.length < 4) rec.samples.push(Object.keys(d).join(",") + " | " + JSON.stringify(d).slice(0, 700));
        if (sid) rec.streamIds.push(sid);
      } catch (e) {}
    });
    return ws;
  }
  Wrapped.prototype = Native.prototype;
  ["CONNECTING","OPEN","CLOSING","CLOSED"].forEach((k, i) => { Wrapped[k] = i; });
  window.WebSocket = Wrapped;
})();
''' % (json.dumps(token), json.dumps(cfg["refresh"]))

def act(name):
    req = urllib.request.Request(f"{ctl}/action/{name}", method="POST", data=b"")
    with urllib.request.urlopen(req, timeout=60) as r:
        return json.loads(r.read().decode())

def pct(vals, p):
    if not vals: return 0.0
    s = sorted(vals); i = (len(s)-1)*p/100.0; lo = int(i); hi = min(lo+1, len(s)-1)
    return round(s[lo]*(1-(i-lo)) + s[hi]*(i-lo), 2)

report = {"match_id": match_id, "steps": {}, "console_errors": [], "failed_requests": [], "bad_responses": [], "checks": {}}

def attach(page, label):
    page.on("console", lambda m: report["console_errors"].append({"page": label, "text": m.text[:400]}) if m.type == "error" else None)
    page.on("pageerror", lambda e: report["console_errors"].append({"page": label, "text": "PAGEERROR " + str(e)[:400]}))
    page.on("requestfailed", lambda r: report["failed_requests"].append({"page": label, "url": r.url[:200], "err": str(r.failure)[:120]}))
    page.on("response", lambda r: report["bad_responses"].append({"page": label, "url": r.url[:200], "status": r.status}) if r.status >= 400 else None)

with sync_playwright() as p:
    browser = p.chromium.launch(executable_path="/usr/bin/google-chrome", headless=True,
        args=["--no-sandbox", "--use-gl=angle", "--use-angle=swiftshader", "--enable-webgl", "--ignore-gpu-blocklist", "--enable-unsafe-swiftshader"])
    report["chrome_version"] = browser.version
    ctx2d = browser.new_context(viewport={"width": 1100, "height": 720})
    ctx3d = browser.new_context(viewport={"width": 1100, "height": 720})
    for c in (ctx2d, ctx3d):
        c.add_init_script(INIT)
    p2d, p3d = ctx2d.new_page(), ctx3d.new_page()
    attach(p2d, "2d"); attach(p3d, "3d")

    report["steps"]["start"] = act("start")
    report["steps"]["step_a"] = act("step5")
    url = f"{web}/app/match/{match_id}"
    p2d.goto(url, wait_until="domcontentloaded")
    p3d.goto(url, wait_until="domcontentloaded")
    report["final_url_2d"] = p2d.url
    try:
        p2d.wait_for_selector('[data-testid="fm-mode-2d"]', timeout=60000)
        p2d.click('[data-testid="fm-mode-2d"]')
        p2d.wait_for_selector('[data-testid="pitch-2d-view"]', state="attached", timeout=60000)
        report["checks"]["pitch_2d_view_visible"] = True
    except Exception as e:
        report["checks"]["pitch_2d_view_visible"] = False
        report["checks"]["pitch_2d_error"] = str(e)[:300]
        p2d.screenshot(path=f"{out_dir}/fail_2d_load.png")
        report["body_text_2d"] = p2d.inner_text("body")[:1500]
    # 3D page: toggle to WebGL camera mode
    try:
        p3d.wait_for_selector('[data-testid="fm-mode-3d"]', timeout=60000)
        p3d.click('[data-testid="fm-mode-3d"]')
        p3d.wait_for_selector('[data-testid="match-webgl-scene"]', state="attached", timeout=60000)
        report["checks"]["scene_3d_mounted"] = True
    except Exception as e:
        report["checks"]["scene_3d_mounted"] = False
        report["checks"]["scene_3d_error"] = str(e)[:300]
        p3d.screenshot(path=f"{out_dir}/fail_3d_load.png")
        report["body_text_3d"] = p3d.inner_text("body")[:1500]

    time.sleep(6)
    def snap(tag):
        d = {}
        for label, pg in (("2d", p2d), ("3d", p3d)):
            d[label] = pg.evaluate('''() => ({
              t2d: window.__GTEX_MATCH2D_TELEMETRY__ || null,
              t3d: window.__GTEX_BROADCAST_TELEMETRY__ || null,
              buf: window.__GTEX_LIVE2D_BUFFER_TELEMETRY__ || null,
              scorebug: (document.querySelector('[data-testid="pitch-scorebug"]')||{}).innerText || null,
              clock: (document.querySelector('[data-testid="fm-match-clock"]')||{}).innerText || null,
              score: (document.querySelector('[data-testid="fm-match-score"]')||{}).innerText || null,
              ws: {opens: window.__E2E_WS__.opens, closes: window.__E2E_WS__.closes, n: window.__E2E_WS__.messages.length, sids: window.__E2E_WS__.streamIds.length, uniq: new Set(window.__E2E_WS__.streamIds).size},
              samples: window.__E2E_WS__.samples || [], types: window.__E2E_WS__.types || {}, webgl2: !!document.createElement('canvas').getContext('webgl2'),
            })''')
        report["steps"]["snap_" + tag] = d
        for lbl, pg in (("2d", p2d), ("3d", p3d)):
            try:
                pg.screenshot(path=f"{out_dir}/{lbl}_{tag}.png", timeout=90000)
            except Exception as exc:  # software-GL screenshots can be slow; recorded, not hidden
                report.setdefault("screenshot_failures", []).append({"page": lbl, "tag": tag, "err": str(exc)[:120]})

    snap("after_start")
    report["steps"]["step_b"] = act("step5"); time.sleep(8)
    snap("after_step_b")
    report["steps"]["pause"] = act("pause"); time.sleep(2); snap("paused")
    report["steps"]["resume"] = act("resume"); report["steps"]["step_c"] = act("step5"); time.sleep(8); snap("after_resume")

    # sever both real sockets, advance while offline, let app reconnect with last_stream_id
    before = {l: pg.evaluate("window.__E2E_WS__.streamIds.length") for l, pg in (("2d", p2d), ("3d", p3d))}
    for pg in (p2d, p3d):
        pg.evaluate("window.__E2E_WS__.sockets.forEach(s => { try { s.ws.close(); } catch (e) {} })")
    report["steps"]["step_offline_1"] = act("step5")
    report["steps"]["step_offline_2"] = act("step5")
    time.sleep(12)  # allow the app's own reconnect/backoff
    snap("after_reconnect")
    after = {l: pg.evaluate("window.__E2E_WS__.streamIds.length") for l, pg in (("2d", p2d), ("3d", p3d))}
    report["reconnect"] = {"before": before, "after": after}

    report["steps"]["fallback"] = act("fallback")
    report["steps"]["step_legacy"] = act("step5"); time.sleep(10)
    snap("after_fallback")

    # final consistency against backend truth
    report["backend_state"] = act("state")
    for label, pg in (("2d", p2d), ("3d", p3d)):
        report.setdefault("stream_ids", {})[label] = pg.evaluate("window.__E2E_WS__.streamIds")
    fr2 = p2d.evaluate("window.__GTEX_MATCH2D_TELEMETRY__ && window.__GTEX_MATCH2D_TELEMETRY__.frameMs")
    fr3 = p3d.evaluate("window.__GTEX_BROADCAST_TELEMETRY__ && {p50: window.__GTEX_BROADCAST_TELEMETRY__.p50FrameMs, p95: window.__GTEX_BROADCAST_TELEMETRY__.p95FrameMs, p99: window.__GTEX_BROADCAST_TELEMETRY__.p99FrameMs}")
    report["frame_time"] = {"2d_frameMs_last": fr2, "3d": fr3}
    try:
        report["rigs_3d"] = p3d.evaluate("(window.__GTEX_BROADCAST_CONTROL__ && window.__GTEX_BROADCAST_CONTROL__.getPlayerRigsSummary && window.__GTEX_BROADCAST_CONTROL__.getPlayerRigsSummary().length) || 0")
    except Exception as e:
        report["rigs_3d"] = str(e)[:100]
    browser.close()

print(json.dumps(report, indent=2, default=str))
"""


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--pg-url", required=True)
    ap.add_argument("--redis-url", required=True)
    ap.add_argument("--build-dir", default="/tmp/gtex_stage5_1_react_build")
    ap.add_argument("--api-port", type=int, default=18095)
    ap.add_argument("--web-port", type=int, default=18096)
    ap.add_argument("--ctl-port", type=int, default=18097)
    ap.add_argument("--out-dir", required=True)
    args = ap.parse_args()
    out_dir = Path(args.out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)

    os.environ["REDIS_URL"] = args.redis_url
    os.environ["GTE_REDIS_URL"] = args.redis_url
    os.environ["DATABASE_URL"] = args.pg_url
    os.environ["GTE_AUTH_SECRET"] = AUTH_SECRET
    os.environ["GTE_MEDIA_SIGNING_SECRET"] = AUTH_SECRET + "-media"

    from app.auth.security import hash_password
    from app.core.database import create_database_engine, create_session_factory, load_model_modules
    from app.models.user import User, UserRole
    from app.realtime.match_stream_service import MatchStreamService
    from app.services.canonical_live_execution_service import CanonicalLiveExecutionService
    from scripts.stage5_1_seed_helper import seed_continuous_matches

    load_model_modules()
    engine = create_database_engine(args.pg_url)
    sf = create_session_factory(engine)
    stream_svc = MatchStreamService(redis_url=args.redis_url)

    with sf() as s:
        match_ids, run_id = seed_continuous_matches(
            s, stream_service=stream_svc, prefix="s51e2e", match_count=1, base_seed=51001
        )
        viewer = User(
            id=f"s51e2e-admin-{run_id}",
            email=f"s51e2e-admin-{run_id}@gtex.test",
            username=f"s51e2e_admin_{run_id}",
            password_hash=hash_password(VIEWER_PASSWORD),
            role=UserRole.ADMIN,
        )
        s.add(viewer)
        s.commit()
    match_id = match_ids[0]
    viewer_email = f"s51e2e-admin-{run_id}@gtex.test"

    api_env = dict(os.environ)
    api_env.update(
        {
            "APP_ENV": "development",
            "REDIS_ENABLED": "true",
            "CORS_ALLOWED_ORIGINS": f"http://127.0.0.1:{args.web_port}",
            "GTE_CORS_ALLOWED_ORIGINS": f"http://127.0.0.1:{args.web_port}",
        }
    )
    api_env.pop("GTE_CONTINUOUS_MATCH_ENGINE_ENABLED", None)
    api_log = open(out_dir / "api_server.log", "wb")
    api = subprocess.Popen(
        [
            sys.executable,
            "-c",
            "import uvicorn; from app.main import create_app; "
            f"uvicorn.run(create_app(run_migration_check=False), host='127.0.0.1', port={args.api_port}, log_level='info')",
        ],
        cwd=str(BACKEND_DIR),
        env=api_env,
        stdout=api_log,
        stderr=subprocess.STDOUT,
    )

    spa = ThreadingHTTPServer(("127.0.0.1", args.web_port), _spa_handler(args.build_dir))
    threading.Thread(target=spa.serve_forever, daemon=True).start()

    def do_action(name: str) -> dict:
        with sf() as s:
            svc = CanonicalLiveExecutionService(
                s,
                match_stream_service=stream_svc,
                continuous_engine_enabled=True,
                continuous_engine_allowlist={match_id},
                defer_stream_publish_until_commit=True,
            )
            if name == "start":
                from app.models.competition_match_execution import CompetitionMatchExecution  # noqa: F401

                return {"note": "already started by seeder"}
            if name == "step5":
                m, ex, evs = svc.step_execution(match_id, step_minutes=5, step_interval_seconds=0)
                s.commit()
                return {"minute": ex.current_minute, "score": [m.home_score, m.away_score], "events": len(evs)}
            if name == "pause":
                m, ex = svc.emergency_pause_execution(match_id, reason="e2e_pause", actor_user_id="e2e-ops")
                s.commit()
                return {"status": ex.execution_status}
            if name == "resume":
                m, ex = svc.resume_halted_execution(match_id, actor_user_id="e2e-ops")
                s.commit()
                return {"status": ex.execution_status}
            if name == "fallback":
                m, ex = svc.fallback_to_legacy_engine(match_id, reason="e2e_explicit_fallback")
                s.commit()
                return {
                    "engine_mode": ex.metadata_json["engine_mode"],
                    "is_lossless": ex.metadata_json["fallback_transition"]["is_lossless"],
                }
            if name == "state":
                from app.models.competition_match import CompetitionMatch
                from app.models.competition_match_execution import CompetitionMatchExecution
                from sqlalchemy import select

                m = s.get(CompetitionMatch, match_id)
                ex = s.scalar(select(CompetitionMatchExecution).where(CompetitionMatchExecution.match_id == match_id))
                return {
                    "score": [m.home_score, m.away_score],
                    "minute": ex.current_minute,
                    "engine_mode": (ex.metadata_json or {}).get("engine_mode"),
                    "status": ex.execution_status,
                }
        return {"error": name}

    class Ctl(BaseHTTPRequestHandler):
        def do_POST(self):  # noqa: N802
            name = self.path.rsplit("/", 1)[-1]
            try:
                body = json.dumps(do_action(name), default=str).encode()
                self.send_response(200)
            except Exception as exc:  # noqa: BLE001
                body = json.dumps({"error": repr(exc)}).encode()
                self.send_response(500)
            self.send_header("Content-Type", "application/json")
            self.end_headers()
            self.wfile.write(body)

        def log_message(self, *a):
            return

    ctl = ThreadingHTTPServer(("127.0.0.1", args.ctl_port), Ctl)
    threading.Thread(target=ctl.serve_forever, daemon=True).start()

    try:
        for _ in range(120):
            try:
                with urllib.request.urlopen(f"http://127.0.0.1:{args.api_port}/health", timeout=1) as r:
                    if r.status == 200:
                        break
            except Exception:
                time.sleep(0.5)
        else:
            raise SystemExit("API did not become healthy; see api_server.log")
        login_req = urllib.request.Request(
            f"http://127.0.0.1:{args.api_port}/api/v2/auth/login",
            data=json.dumps({"email": viewer_email, "password": VIEWER_PASSWORD}).encode(),
            headers={"Content-Type": "application/json"},
            method="POST",
        )
        with urllib.request.urlopen(login_req, timeout=30) as r:
            login_body = json.loads(r.read().decode())
        login_body = login_body.get("data", login_body)
        token = login_body["access_token"]
        refresh = login_body.get("refresh_token", "")
        cfg = {
            "refresh": refresh,
            "web": f"http://127.0.0.1:{args.web_port}",
            "ctl": f"http://127.0.0.1:{args.ctl_port}",
            "match_id": match_id,
            "out_dir": str(out_dir),
            "token": token,
        }
        proc = subprocess.run(
            [PLAYWRIGHT_PY, "-c", PLAYWRIGHT_DRIVER, json.dumps(cfg)],
            capture_output=True,
            text=True,
            timeout=600,
        )
        sys.stderr.write(proc.stderr[-3000:])
        (out_dir / "e2e_real_client_report.json").write_text(proc.stdout, encoding="utf-8")
        print(proc.stdout)
        if proc.returncode != 0:
            raise SystemExit(proc.returncode)
    finally:
        api.terminate()
        try:
            api.wait(timeout=10)
        except Exception:
            api.kill()
        spa.shutdown()
        ctl.shutdown()
        engine.dispose()


if __name__ == "__main__":
    main()
