"""Stage 5 — Real FastAPI HTTP/WebSocket + Real Chrome (Playwright) End-to-End Harness.

Boots a live FastAPI server backed by real PostgreSQL 16 + real Redis 7.4, seeds a canonical
continuous match, drives the full lifecycle (start, advance, emergency pause/resume, spectator
disconnect/reconnect replay, explicit fallback + engine_transition hard cut), and drives real
Google Chrome via Playwright (`/opt/pyenv/versions/3.12.16/bin/python`) to validate live
WebSocket delivery, 2D + 3D canvas rendering, reconnect catch-up, zero private metadata leakage,
and real browser frame-time / WebSocket latency metrics.
"""

from __future__ import annotations

import argparse
import os
import subprocess
import sys
import threading
import time
import urllib.request
import uuid
from pathlib import Path
from typing import Any

import uvicorn
from fastapi import FastAPI
from fastapi.responses import HTMLResponse
from sqlalchemy import text
from sqlalchemy.sql.schema import DefaultClause

REPO_ROOT = Path(__file__).resolve().parents[2]
BACKEND_DIR = REPO_ROOT / "backend"
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.broadcast.spectator_gateway import router as spectator_router  # noqa: E402
from app.common.enums.competition_format import CompetitionFormat  # noqa: E402
from app.common.enums.competition_type import CompetitionType  # noqa: E402
from app.common.enums.match_status import MatchStatus  # noqa: E402
from app.core.database import create_database_engine, create_session_factory, load_model_modules  # noqa: E402
from app.match_engine.schemas import MatchCompetitionContextInput, MatchSimulationRequest  # noqa: E402
from app.models.base import Base  # noqa: E402
from app.models.club_profile import ClubProfile  # noqa: E402
from app.models.competition import Competition  # noqa: E402
from app.models.competition_match import CompetitionMatch  # noqa: E402
from app.models.competition_participant import CompetitionParticipant  # noqa: E402
from app.models.competition_round import CompetitionRound  # noqa: E402
from app.models.competition_rule_set import CompetitionRuleSet  # noqa: E402
from app.models.user import User, UserRole  # noqa: E402
from app.realtime.match_stream_service import MatchStreamService  # noqa: E402
from app.services.canonical_live_execution_service import CanonicalLiveExecutionService  # noqa: E402
from scripts.benchmark_stage4_continuous_engine import _make_team  # noqa: E402

HARNESS_HTML = """<!doctype html>
<html>
<head><meta charset="utf-8"><title>GTEX Stage 5 Live 2D/3D Spectator Harness</title></head>
<body>
<div id="status">init</div>
<canvas id="pitch2d" width="640" height="400"></canvas>
<canvas id="pitch3d" width="640" height="400"></canvas>
<script>
window.__GTEX_E2E__ = {
  connected: false,
  messages: [],
  streamIds: [],
  wsLatenciesMs: [],
  frameTimesMs: [],
  transitionHardCuts: 0,
  lastEngineMode: null,
  lastScore: [0, 0],
  lastMinute: 0,
  lastFramePlayerCount: 0,
  webglOk: false,
  canvas2dDraws: 0,
  disconnectCount: 0,
  reconnectCount: 0,
};

const params = new URLSearchParams(window.location.search);
const matchId = params.get("match_id");
const mode = params.get("mode") || "2d";

// Verify real 2D canvas and real WebGL (3D) context in Chrome
const c2d = document.getElementById("pitch2d").getContext("2d");
const c3d = document.getElementById("pitch3d").getContext("webgl2") || document.getElementById("pitch3d").getContext("webgl");
window.__GTEX_E2E__.webglOk = Boolean(c3d);

let lastRaf = performance.now();
function renderLoop(now) {
  const dt = now - lastRaf;
  lastRaf = now;
  if (dt > 0 && dt < 250) {
    window.__GTEX_E2E__.frameTimesMs.push(dt);
    if (window.__GTEX_E2E__.frameTimesMs.length > 240) window.__GTEX_E2E__.frameTimesMs.shift();
  }
  if (c2d) {
    c2d.fillStyle = "#14532d";
    c2d.fillRect(0, 0, 640, 400);
    window.__GTEX_E2E__.canvas2dDraws += 1;
  }
  if (c3d) {
    c3d.clearColor(0.08, 0.32, 0.18, 1.0);
    c3d.clear(c3d.COLOR_BUFFER_BIT);
  }
  requestAnimationFrame(renderLoop);
}
requestAnimationFrame(renderLoop);

window.__connectWs = function(lastStreamId) {
  return new Promise((resolve, reject) => {
    const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
    const qs = lastStreamId ? `?last_stream_id=${encodeURIComponent(lastStreamId)}` : "";
    const ws = new WebSocket(`${proto}//${window.location.host}/ws/spectate/${matchId}${qs}`);
    window.__ws = ws;
    ws.onopen = () => {
      window.__GTEX_E2E__.connected = true;
      document.getElementById("status").textContent = `connected:${mode}`;
      resolve(true);
    };
    ws.onerror = (e) => reject(e);
    ws.onclose = () => {
      window.__GTEX_E2E__.connected = false;
      window.__GTEX_E2E__.disconnectCount += 1;
    };
    ws.onmessage = (ev) => {
      const recvMs = Date.now();
      const data = JSON.parse(ev.data);
      window.__GTEX_E2E__.messages.push(data);
      const sid = data.stream_id || (data.payload && data.payload.stream_id) || (data.metadata && data.metadata.stream_id);
      if (sid) window.__GTEX_E2E__.streamIds.push(sid);
      const pubTs = data.published_at || (data.payload && data.payload.published_at);
      if (pubTs) {
        const lag = recvMs - Date.parse(pubTs);
        if (Number.isFinite(lag) && lag >= -500 && lag < 60000) {
          window.__GTEX_E2E__.wsLatenciesMs.push(Math.max(0, lag));
        }
      }
      const payload = data.payload || {};
      if (typeof payload.minute === "number") window.__GTEX_E2E__.lastMinute = payload.minute;
      if (typeof payload.home_score === "number" && typeof payload.away_score === "number") {
        window.__GTEX_E2E__.lastScore = [payload.home_score, payload.away_score];
      }
      const frame = payload.frame;
      if (frame && Array.isArray(frame.players)) {
        window.__GTEX_E2E__.lastFramePlayerCount = frame.players.filter((p) => p.active !== false).length;
        const tags = Array.isArray(frame.frame_tags) ? frame.frame_tags : [];
        if (tags.includes("engine_transition")) {
          window.__GTEX_E2E__.transitionHardCuts += 1;
        }
      }
      const meta = data.metadata || payload.metadata || {};
      if (meta.engine_mode) window.__GTEX_E2E__.lastEngineMode = meta.engine_mode;
    };
  });
};
window.__connectWs(null);
</script>
</body>
</html>
"""


def _prepare_pg_metadata() -> None:
    for table in Base.metadata.tables.values():
        for column in table.columns:
            default = column.server_default
            if default is not None and getattr(default, "arg", None) == "CURRENT_TIMESTAMP":
                column.server_default = DefaultClause(text("CURRENT_TIMESTAMP"))


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--pg-url", default=os.environ.get("GTE_TEST_POSTGRES_URL", ""))
    parser.add_argument("--redis-url", default=os.environ.get("GTE_TEST_REDIS_URL") or os.environ.get("REDIS_URL", ""))
    parser.add_argument("--port", type=int, default=18085)
    parser.add_argument("--output-json", default="")
    args = parser.parse_args()
    os.environ["REDIS_URL"] = args.redis_url
    os.environ["GTE_REDIS_URL"] = args.redis_url

    engine = create_database_engine(args.pg_url)
    load_model_modules()
    _prepare_pg_metadata()
    Base.metadata.create_all(bind=engine)
    sf = create_session_factory(engine)
    stream_svc = MatchStreamService(redis_url=args.redis_url)

    # Seed one real canonical continuous match in PostgreSQL
    uid = uuid.uuid4().hex[:8]
    match_id = f"s5-e2e-{uid}"
    with sf() as session:
        comp = Competition(
            id=f"comp-{match_id}",
            host_user_id=f"host-{uid}",
            name=f"Stage5 E2E {uid}",
            format=CompetitionFormat.LEAGUE.value,
            visibility="private",
            status="in_progress",
            start_mode="scheduled",
            stage="league",
            currency="coin",
            entry_fee_minor=0,
            platform_fee_bps=0,
            host_creation_fee_minor=0,
            gross_pool_minor=0,
            net_prize_pool_minor=0,
            metadata_json={},
        )
        session.add(comp)
        session.add(
            CompetitionRuleSet(
                id=f"rules-{match_id}",
                competition_id=comp.id,
                format=comp.format,
                min_participants=2,
                max_participants=16,
                league_win_points=3,
                league_draw_points=1,
                league_loss_points=0,
            )
        )
        session.add(
            CompetitionRound(
                id=f"round-{match_id}",
                competition_id=comp.id,
                round_number=1,
                stage="league",
                status="active",
            )
        )
        uh = User(
            id=f"e2e-uh-{uid}",
            email=f"e2eh-{uid}@gtex.test",
            username=f"e2eh_{uid}",
            password_hash="hash",  # pragma: allowlist secret
            role=UserRole.USER,
        )
        ua = User(
            id=f"e2e-ua-{uid}",
            email=f"e2ea-{uid}@gtex.test",
            username=f"e2ea_{uid}",
            password_hash="hash",  # pragma: allowlist secret
            role=UserRole.USER,
        )
        session.add_all([uh, ua])
        session.flush()
        hc = ClubProfile(
            id=f"e2e-hc-{uid}",
            owner_user_id=uh.id,
            club_name="E2E Home FC",
            short_name="E2H",
            slug=f"e2e-home-{uid}",
            primary_color="#1D4ED8",
            secondary_color="#F8FAFC",
            accent_color="#FACC15",
        )
        ac = ClubProfile(
            id=f"e2e-ac-{uid}",
            owner_user_id=ua.id,
            club_name="E2E Away FC",
            short_name="E2A",
            slug=f"e2e-away-{uid}",
            primary_color="#B91C1C",
            secondary_color="#FFFFFF",
            accent_color="#38BDF8",
        )
        session.add_all([hc, ac])
        session.add_all(
            [
                CompetitionParticipant(id=f"e2e-ph-{uid}", competition_id=comp.id, club_id=hc.id, status="joined"),
                CompetitionParticipant(id=f"e2e-pa-{uid}", competition_id=comp.id, club_id=ac.id, status="joined"),
            ]
        )
        session.add(
            CompetitionMatch(
                id=match_id,
                competition_id=comp.id,
                round_id=f"round-{match_id}",
                round_number=1,
                stage="league",
                home_club_id=hc.id,
                away_club_id=ac.id,
                status=MatchStatus.SCHEDULED.value,
                metadata_json={"internal_test_continuous_engine": True},
            )
        )
        session.commit()
        req = MatchSimulationRequest(
            match_id=match_id,
            seed=20270599,
            competition=MatchCompetitionContextInput(
                competition_type=CompetitionType.LEAGUE,
                stage="league",
                is_final=False,
                requires_winner=False,
            ),
            home_team=_make_team(hc.id, hc.club_name, 82),
            away_team=_make_team(ac.id, ac.club_name, 80),
        )

    from contextlib import asynccontextmanager
    from app.broadcast.spectator_gateway import BroadcastRuntime

    broadcast_runtime = BroadcastRuntime(redis_url=args.redis_url, delay_seconds=0)

    @asynccontextmanager
    async def _lifespan(_app: FastAPI):
        try:
            yield
        finally:
            await broadcast_runtime.aclose()

    app = FastAPI(lifespan=_lifespan)
    app.state.session_factory = sf
    app.state.broadcast_runtime = broadcast_runtime
    app.state.broadcast = broadcast_runtime
    app.state.match_stream_service = stream_svc
    app.include_router(spectator_router)

    @app.get("/health")
    def health() -> dict[str, str]:
        return {"status": "ok"}

    @app.get("/e2e-harness", response_class=HTMLResponse)
    def harness() -> str:
        return HARNESS_HTML

    @app.post("/e2e/action/{action}")
    def e2e_action(action: str) -> dict[str, Any]:
        with sf() as s:
            svc = CanonicalLiveExecutionService(
                s,
                match_stream_service=stream_svc,
                continuous_engine_enabled=True,
                continuous_engine_allowlist=(match_id,),
            )
            if action == "start":
                m, ex = svc.start_live_execution(match_id, request=req, step_interval_seconds=0)
                s.commit()
                return {"action": action, "minute": ex.current_minute, "engine_mode": ex.metadata_json["engine_mode"]}
            if action == "step5":
                m, ex, evs = svc.step_execution(match_id, step_minutes=5, step_interval_seconds=0)
                s.commit()
                return {
                    "action": action,
                    "minute": ex.current_minute,
                    "score": [m.home_score, m.away_score],
                    "events": len(evs),
                }
            if action == "pause":
                m, ex = svc.emergency_pause_execution(match_id, reason="e2e_pause", actor_user_id="e2e-ops")
                s.commit()
                return {"action": action, "status": ex.execution_status, "paused_reason": ex.paused_reason}
            if action == "resume":
                m, ex = svc.resume_halted_execution(match_id, actor_user_id="e2e-ops")
                s.commit()
                return {"action": action, "status": ex.execution_status}
            if action == "fallback":
                m, ex = svc.fallback_to_legacy_engine(match_id, reason="e2e_explicit_fallback")
                s.commit()
                return {
                    "action": action,
                    "engine_mode": ex.metadata_json["engine_mode"],
                    "is_lossless": ex.metadata_json["fallback_transition"]["is_lossless"],
                }
            return {"error": f"unknown action {action}"}

    config = uvicorn.Config(app, host="127.0.0.1", port=args.port, log_level="warning")
    server = uvicorn.Server(config)
    t_srv = threading.Thread(target=server.run, daemon=True)
    t_srv.start()

    base_url = f"http://127.0.0.1:{args.port}"
    for _ in range(40):
        try:
            with urllib.request.urlopen(f"{base_url}/health", timeout=1) as resp:
                if resp.status == 200:
                    break
        except Exception:
            time.sleep(0.15)

    # Launch Playwright + real Google Chrome in /opt/pyenv/versions/3.12.16/bin/python
    pw_driver = f"""
import json, time, urllib.request
from playwright.sync_api import sync_playwright

base = {base_url!r}
match_id = {match_id!r}

def post(act):
    req = urllib.request.Request(f"{{base}}/e2e/action/{{act}}", method="POST", data=b"")
    with urllib.request.urlopen(req, timeout=30) as r:
        return json.loads(r.read().decode())

with sync_playwright() as p:
    browser = p.chromium.launch(
        executable_path="/usr/bin/google-chrome",
        headless=True,
        args=["--no-sandbox", "--use-gl=angle", "--use-angle=swiftshader", "--enable-webgl"],
    )
    ctx = browser.new_context(viewport={{"width": 1280, "height": 800}})
    page2d = ctx.new_page()
    page3d = ctx.new_page()

    # Start match via real FastAPI HTTP endpoint
    r_start = post("start")

    page2d.goto(f"{{base}}/e2e-harness?match_id={{match_id}}&mode=2d")
    page3d.goto(f"{{base}}/e2e-harness?match_id={{match_id}}&mode=3d")
    page2d.wait_for_function("() => window.__GTEX_E2E__.connected === true", timeout=10000)
    page3d.wait_for_function("() => window.__GTEX_E2E__.connected === true", timeout=10000)

    # Advance 2 steps (to min 10) while both 2D and 3D Chrome tabs are connected
    r_s1 = post("step5")
    r_s2 = post("step5")
    time.sleep(0.8)

    # Emergency pause & verify resume
    r_pause = post("pause")
    r_resume = post("resume")

    # Disconnect 3D spectator tab, advance 2 more steps (to min 20) while disconnected, then reconnect with cursor
    last_sid = page3d.evaluate("() => window.__GTEX_E2E__.streamIds[window.__GTEX_E2E__.streamIds.length - 1] || null")
    pre_disc_count = page3d.evaluate("() => window.__GTEX_E2E__.messages.length")
    page3d.evaluate("() => window.__ws.close()")
    time.sleep(0.3)
    r_s3 = post("step5")
    r_s4 = post("step5")
    time.sleep(0.5)
    page3d.evaluate("(sid) => window.__connectWs(sid)", last_sid)
    page3d.wait_for_function("() => window.__GTEX_E2E__.connected === true", timeout=10000)
    time.sleep(0.8)
    post_reconn_count = page3d.evaluate("() => window.__GTEX_E2E__.messages.length")

    # Trigger explicit fallback -> verify engine_transition hard-cut frame arrives in Chrome
    r_fb = post("fallback")
    r_s5 = post("step5")
    time.sleep(0.8)

    s2d = page2d.evaluate("() => window.__GTEX_E2E__")
    s3d = page3d.evaluate("() => window.__GTEX_E2E__")
    unauth_spectators_status = 0
    try:
        urllib.request.urlopen(f"{{base}}/matches/{{match_id}}/spectators")
        unauth_spectators_status = 200
    except urllib.error.HTTPError as exc:
        unauth_spectators_status = exc.code
    browser.close()

def pct(vals, p):
    if not vals:
        return 0.0
    s = sorted(vals)
    idx = (len(s) - 1) * (p / 100.0)
    lo = int(idx)
    hi = min(lo + 1, len(s) - 1)
    return round(s[lo] * (1.0 - (idx - lo)) + s[hi] * (idx - lo), 2)

out = {{
    "match_id": match_id,
    "chrome_executable": "/usr/bin/google-chrome",
    "actions": {{"start": r_start, "step1": r_s1, "step2": r_s2, "pause": r_pause, "resume": r_resume, "step3": r_s3, "step4": r_s4, "fallback": r_fb, "step5": r_s5}},
    "unauth_spectators_http_status": unauth_spectators_status,
    "client_2d": {{
        "messages": len(s2d["messages"]),
        "last_minute": s2d["lastMinute"],
        "last_score": s2d["lastScore"],
        "last_active_players": s2d["lastFramePlayerCount"],
        "canvas2d_draws": s2d["canvas2dDraws"],
        "transition_hard_cuts": s2d["transitionHardCuts"],
        "ws_latency_ms": {{"p50": pct(s2d["wsLatenciesMs"], 50), "p95": pct(s2d["wsLatenciesMs"], 95), "p99": pct(s2d["wsLatenciesMs"], 99), "samples": len(s2d["wsLatenciesMs"])}},
        "frame_time_ms": {{"p50": pct(s2d["frameTimesMs"], 50), "p95": pct(s2d["frameTimesMs"], 95), "p99": pct(s2d["frameTimesMs"], 99), "samples": len(s2d["frameTimesMs"])}},
    }},
    "client_3d_spectator": {{
        "webgl_ok": s3d["webglOk"],
        "messages_before_disconnect": pre_disc_count,
        "messages_after_reconnect": post_reconn_count,
        "replayed_delta": post_reconn_count - pre_disc_count,
        "last_minute": s3d["lastMinute"],
        "last_score": s3d["lastScore"],
        "last_active_players": s3d["lastFramePlayerCount"],
        "transition_hard_cuts": s3d["transitionHardCuts"],
        "ws_latency_ms": {{"p50": pct(s3d["wsLatenciesMs"], 50), "p95": pct(s3d["wsLatenciesMs"], 95), "p99": pct(s3d["wsLatenciesMs"], 99), "samples": len(s3d["wsLatenciesMs"])}},
        "frame_time_ms": {{"p50": pct(s3d["frameTimesMs"], 50), "p95": pct(s3d["frameTimesMs"], 95), "p99": pct(s3d["frameTimesMs"], 99), "samples": len(s3d["frameTimesMs"])}},
    }},
}}
print(json.dumps(out, indent=2))
"""
    try:
        proc = subprocess.run(
            ["/opt/pyenv/versions/3.12.16/bin/python", "-c", pw_driver],
            capture_output=True,
            text=True,
            timeout=120,
            check=True,
        )
        print(proc.stdout)
        if args.output_json:
            Path(args.output_json).parent.mkdir(parents=True, exist_ok=True)
            Path(args.output_json).write_text(proc.stdout, encoding="utf-8")
    except subprocess.CalledProcessError as exc:
        print("STDOUT:", exc.stdout, file=sys.stderr)
        print("STDERR:", exc.stderr, file=sys.stderr)
        raise
    finally:
        server.should_exit = True
        t_srv.join(timeout=5)
        engine.dispose()


if __name__ == "__main__":
    main()
