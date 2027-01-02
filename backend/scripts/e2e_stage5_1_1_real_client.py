"""Stage 5.1.1 — Real React 2D + Three.js 3D + Real FastAPI + PG 16 + Redis 7.4 E2E Verification.

Exercises the ACTUAL production React build and REAL FastAPI server with zero mocked API/WS/UI:
  1. Real 2D WebGL (`OrthographicPitch`) and Real 3D WebGL (`MatchPitchLiveScene`) rendering.
  2. Synchronized score and clock across HUD, 3D telemetry (`__GTEX_BROADCAST_TELEMETRY__`), and backend.
  3. Authoritative Tactical Analysis statistics (possession + pass accuracy, no 100%/0% artifacts).
  4. Forced continuous-to-legacy fallback triggering `engineTransitionHardCuts === 1` on BOTH 2D and 3D
     clients without duplicate transitions.
  5. Live pause/resume and real WebSocket disconnect/reconnect stream replay.
  6. Responsive 3D header non-clipping verification and screenshots at:
     1100x720, 1280x720, 1366x768, 1920x1080, and mobile 390x844.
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
VIEWER_PASSWORD = "S511-e2e-Viewer-pw-9931!"  # pragma: allowlist secret
AUTH_SECRET = "stage5-1-1-e2e-secret-not-for-production"  # pragma: allowlist secret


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
web, ctl, match_id, out_dir, token, refresh = (
    cfg["web"], cfg["ctl"], cfg["match_id"], cfg["out_dir"], cfg["token"], cfg["refresh"]
)

INIT = '''
(() => {
  localStorage.setItem("gtex_access", %s);
  localStorage.setItem("gtex_refresh", %s);
  const Native = window.WebSocket;
  window.__E2E_WS__ = {sockets: [], messages: [], streamIds: [], types: {}, opens: 0, closes: 0};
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
        const sid = d.stream_id || (d.payload && d.payload.stream_id) || null;
        rec.types[d.type] = (rec.types[d.type] || 0) + 1;
        rec.messages.push({type: d.type || null, sid, recv});
        if (sid) rec.streamIds.push(sid);
      } catch (e) {}
    });
    return ws;
  }
  Wrapped.prototype = Native.prototype;
  ["CONNECTING","OPEN","CLOSING","CLOSED"].forEach((k, i) => { Wrapped[k] = i; });
  window.WebSocket = Wrapped;
})();
''' % (json.dumps(token), json.dumps(refresh))

def act(name):
    req = urllib.request.Request(f"{ctl}/action/{name}", method="POST", data=b"")
    with urllib.request.urlopen(req, timeout=60) as r:
        return json.loads(r.read().decode())

report = {
    "match_id": match_id,
    "steps": {},
    "viewports": {},
    "console_errors": [],
    "failed_requests": [],
    "bad_responses": [],
    "checks": {},
}

def attach(page, label):
    page.on("console", lambda m: report["console_errors"].append({"page": label, "text": m.text[:300]}) if m.type == "error" else None)
    page.on("pageerror", lambda e: report["console_errors"].append({"page": label, "text": "PAGEERROR " + str(e)[:300]}))
    page.on("requestfailed", lambda r: report["failed_requests"].append({"page": label, "url": r.url[:200], "err": str(r.failure)[:120]}))
    page.on("response", lambda r: report["bad_responses"].append({"page": label, "url": r.url[:200], "status": r.status}) if r.status >= 400 else None)

def safe_shot(pg, name):
    try:
        pg.screenshot(path=f"{out_dir}/{name}.png", timeout=90000)
    except Exception as exc:
        report.setdefault("screenshot_failures", []).append({"name": name, "err": str(exc)[:120]})

with sync_playwright() as p:
    browser = p.chromium.launch(
        executable_path="/usr/bin/google-chrome",
        headless=True,
        args=["--no-sandbox", "--use-gl=angle", "--use-angle=swiftshader", "--enable-webgl", "--ignore-gpu-blocklist", "--enable-unsafe-swiftshader"],
    )
    report["chrome_version"] = browser.version
    ctx2d = browser.new_context(viewport={"width": 1280, "height": 720})
    ctx3d = browser.new_context(viewport={"width": 1100, "height": 720})
    for c in (ctx2d, ctx3d):
        c.add_init_script(INIT)
    p2d, p3d = ctx2d.new_page(), ctx3d.new_page()
    attach(p2d, "2d")
    attach(p3d, "3d")

    report["steps"]["step_a"] = act("step5")
    report["steps"]["step_b"] = act("step5")

    url = f"{web}/app/match/{match_id}"
    p2d.goto(url, wait_until="domcontentloaded")
    p3d.goto(url, wait_until="domcontentloaded")

    # Capture Tactical Analysis stats while on MatchCentreHub (KEY HIGHLIGHTS default) before switching to FULL MATCH
    p2d.wait_for_selector('[data-testid="fm-live-stats-panel"]', timeout=60000)
    time.sleep(2)
    report["tactical_hub_continuous"] = p2d.evaluate('''() => ({
      statsText: (document.querySelector('[data-testid="fm-live-stats-panel"]') || {}).innerText || "",
      narrativeText: (document.querySelector('[data-testid="fm-analysis-narrative"]') || {}).innerText || "",
      clock: (document.querySelector('[data-testid="fm-match-clock"]') || {}).innerText || "",
      score: (document.querySelector('[data-testid="fm-match-score"]') || {}).innerText || "",
    })''')
    safe_shot(p2d, "tactical_hub_continuous")

    # Switch BOTH pages to FULL MATCH so 2D and 3D pitch scenes remain continuously mounted
    for label, pg, mode_btn in (("2d", p2d, "fm-mode-2d"), ("3d", p3d, "fm-mode-3d")):
        pg.wait_for_selector(f'[data-testid="{mode_btn}"]', timeout=60000)
        pg.click(f'[data-testid="{mode_btn}"]')
        full_btn = pg.query_selector('[data-testid="fm-highlight-full"]') or pg.query_selector('button:has-text("FULL MATCH")') or pg.query_selector('button:has-text("FULL")')
        if full_btn:
            full_btn.click()

    p2d.wait_for_selector('[data-testid="pitch-2d-view"]', state="attached", timeout=60000)
    p3d.wait_for_selector('[data-testid="match-webgl-scene"]', state="attached", timeout=60000)
    report["checks"]["pitch_2d_mounted"] = True
    report["checks"]["scene_3d_mounted"] = True
    time.sleep(4)

    def snap(tag):
        d = {}
        for label, pg in (("2d", p2d), ("3d", p3d)):
            d[label] = pg.evaluate('''() => ({
              t2d: window.__GTEX_MATCH2D_TELEMETRY__ || null,
              t3d: window.__GTEX_BROADCAST_TELEMETRY__ || null,
              buf: window.__GTEX_LIVE2D_BUFFER_TELEMETRY__ || null,
              hudHome: (document.querySelector('[data-testid="scorebug-home-score"]') || {}).innerText || null,
              hudAway: (document.querySelector('[data-testid="scorebug-away-score"]') || {}).innerText || null,
              hudClock: (document.querySelector('[data-testid="authoritative-match-clock"]') || {}).innerText || null,
              ws: {opens: window.__E2E_WS__.opens, closes: window.__E2E_WS__.closes, n: window.__E2E_WS__.messages.length, sids: window.__E2E_WS__.streamIds.length, uniq: new Set(window.__E2E_WS__.streamIds).size},
              types: window.__E2E_WS__.types || {},
            })''')
        report["steps"]["snap_" + tag] = d

    snap("continuous_live")
    safe_shot(p2d, "2d_continuous_live")
    safe_shot(p3d, "3d_continuous_live")

    # Test responsive 3D header clipping across all 5 required viewports
    for vp_name, w, h in (
        ("1100x720", 1100, 720),
        ("1280x720", 1280, 720),
        ("1366x768", 1366, 768),
        ("1920x1080", 1920, 1080),
        ("mobile_390x844", 390, 844),
    ):
        p3d.set_viewport_size({"width": w, "height": h})
        time.sleep(1.5)
        vp_metrics = p3d.evaluate('''() => {
          const scene = document.querySelector('[data-testid="match-webgl-scene"]');
          const topRow = document.querySelector('[data-testid="broadcast-hud-top-row"]');
          const scorebug = document.querySelector('[data-testid="broadcast-scorebug"]');
          const controls = document.querySelector('[data-testid="broadcast-hud-controls"]');
          if (!scene || !topRow) return {ok: false, reason: "missing_elements"};
          const sr = scene.getBoundingClientRect();
          const tr = topRow.getBoundingClientRect();
          const sbr = scorebug ? scorebug.getBoundingClientRect() : null;
          const cr = controls ? controls.getBoundingClientRect() : null;
          const scorebugClipped = sbr ? (sbr.right > sr.right + 2 || sbr.left < sr.left - 2) : false;
          const controlsClipped = cr ? (cr.right > sr.right + 2 || cr.left < sr.left - 2) : false;
          const topRowClipped = (tr.right > sr.right + 2 || tr.left < sr.left - 2);
          return {
            ok: !scorebugClipped && !controlsClipped && !topRowClipped,
            sceneWidth: Math.round(sr.width),
            sceneHeight: Math.round(sr.height),
            scorebugClipped,
            controlsClipped,
            topRowClipped,
            scorebugRightDelta: sbr ? Math.round(sbr.right - sr.right) : null,
            controlsRightDelta: cr ? Math.round(cr.right - sr.right) : null,
          };
        }''')
        report["viewports"][vp_name] = vp_metrics
        safe_shot(p3d, f"3d_viewport_{vp_name}")

    p3d.set_viewport_size({"width": 1280, "height": 720})
    time.sleep(1)

    # Pause & resume
    report["steps"]["pause"] = act("pause")
    time.sleep(1.5)
    report["steps"]["resume"] = act("resume")
    report["steps"]["step_c"] = act("step5")
    time.sleep(3)
    snap("after_resume")

    # Disconnect both sockets, advance offline, reconnect and verify replay
    before = {l: pg.evaluate("window.__E2E_WS__.streamIds.length") for l, pg in (("2d", p2d), ("3d", p3d))}
    for pg in (p2d, p3d):
        pg.evaluate("window.__E2E_WS__.sockets.forEach(s => { try { s.ws.close(); } catch (e) {} })")
    report["steps"]["step_offline_1"] = act("step5")
    report["steps"]["step_offline_2"] = act("step5")
    time.sleep(10)
    snap("after_reconnect")
    after = {l: pg.evaluate("window.__E2E_WS__.streamIds.length") for l, pg in (("2d", p2d), ("3d", p3d))}
    report["reconnect"] = {"before": before, "after": after}

    # Trigger explicit continuous -> legacy fallback and verify hard cut on BOTH 2D and 3D
    report["steps"]["fallback"] = act("fallback")
    time.sleep(3)
    snap("right_after_fallback")
    report["steps"]["step_legacy"] = act("step5")
    time.sleep(4)
    snap("after_fallback_step")
    safe_shot(p2d, "2d_after_fallback")
    safe_shot(p3d, "3d_after_fallback")

    report["backend_state"] = act("state")
    browser.close()

print(json.dumps(report, indent=2, default=str))
"""


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--pg-url", required=True)
    ap.add_argument("--redis-url", required=True)
    ap.add_argument("--build-dir", default="/tmp/gtex_stage5_1_1_react_build")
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
            s, stream_service=stream_svc, prefix="s511e2e", match_count=1, base_seed=51101
        )
        viewer = User(
            id=f"s511e2e-admin-{run_id}",
            email=f"s511e2e-admin-{run_id}@gtex.test",
            username=f"s511e2e_admin_{run_id}",
            password_hash=hash_password(VIEWER_PASSWORD),
            role=UserRole.ADMIN,
        )
        s.add(viewer)
        s.commit()
    match_id = match_ids[0]
    viewer_email = f"s511e2e-admin-{run_id}@gtex.test"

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
                from sqlalchemy import select
                from app.models.competition_match import CompetitionMatch
                from app.models.competition_match_execution import CompetitionMatchExecution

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
        login_data = login_body.get("data", login_body)
        cfg = {
            "web": f"http://127.0.0.1:{args.web_port}",
            "ctl": f"http://127.0.0.1:{args.ctl_port}",
            "match_id": match_id,
            "out_dir": str(out_dir),
            "token": login_data["access_token"],
            "refresh": login_data.get("refresh_token", ""),
        }
        proc = subprocess.run(
            [PLAYWRIGHT_PY, "-c", PLAYWRIGHT_DRIVER, json.dumps(cfg)],
            capture_output=True,
            text=True,
            timeout=600,
        )
        sys.stderr.write(proc.stderr[-3000:])
        (out_dir / "e2e_stage5_1_1_report.json").write_text(proc.stdout, encoding="utf-8")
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
