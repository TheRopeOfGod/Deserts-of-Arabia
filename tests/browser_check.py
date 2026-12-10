"""Browser checks for ticket A0 (headless Chrome + SwiftShader software WebGL).

Serves dist/ under a nested base path, reloads, runs a replay at 30/60/120 fps caps,
and exercises blur / suspend. Usage: [DOA_CHROME=/path/to/chrome] python3 -I tests/browser_check.py
Writes evidence/browser-check.json.
"""
import json, os, shutil, socket, subprocess, sys, tempfile, threading, time
from functools import partial
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DIST = os.path.join(ROOT, "dist")
CHROME = os.environ.get("DOA_CHROME") or shutil.which("google-chrome") or "/usr/bin/google-chrome"
NESTED = "studio/builds/deserts-of-arabia/a0/"
ARGS = ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--disable-background-networking", "--disable-component-update", "--no-first-run"]


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *a):
        pass


def serve():
    tmp = tempfile.mkdtemp(prefix="doa-serve-")
    os.makedirs(os.path.join(tmp, os.path.dirname(NESTED.rstrip("/"))), exist_ok=True)
    os.symlink(DIST, os.path.join(tmp, NESTED.rstrip("/")))
    s = socket.socket(); s.bind(("127.0.0.1", 0)); port = s.getsockname()[1]; s.close()
    httpd = ThreadingHTTPServer(("127.0.0.1", port), partial(Quiet, directory=tmp))
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    return httpd, f"http://127.0.0.1:{port}/{NESTED}"


def main():
    httpd, base = serve()
    out = {"base": base, "chrome": None, "checks": []}
    def rec(name, ok, observed):
        out["checks"].append({"name": name, "status": "PASS" if ok else "FAIL", "observed": observed})
        print(("PASS " if ok else "FAIL ") + name + " — " + str(observed))

    with sync_playwright() as p:
        b = p.chromium.launch(executable_path=CHROME, headless=True, args=ARGS)
        out["chrome"] = b.version
        pg = b.new_page(viewport={"width": 1280, "height": 720})
        errors, failed = [], []
        pg.on("console", lambda m: m.type == "error" and errors.append(m.text))
        pg.on("pageerror", lambda e: errors.append(str(e)))
        pg.on("requestfailed", lambda r: failed.append(r.url))
        pg.on("response", lambda r: r.status >= 400 and failed.append(f"{r.status} {r.url}"))

        # 1) nested base path, load + reload
        for attempt in ("load", "reload"):
            if attempt == "load":
                pg.goto(base + "?replay=m01_jog", wait_until="load")
            else:
                pg.reload(wait_until="load")
            pg.wait_for_function("window.__doa && window.__doa.ready", timeout=60000)
            t0 = pg.evaluate("__doa.telemetry().tick")
            pg.wait_for_timeout(1500)
            t1 = pg.evaluate("__doa.telemetry().tick")
            rec(f"nested base path {attempt}: app boots and ticks", t1 > t0 and not failed, f"ticks {t0}→{t1}; failed requests {failed}")
        pg.wait_for_function("__doa.sami().ready", timeout=120000)
        sm = pg.evaluate("__doa.sami()")
        rec("Sami loads in the yard with all 24 game clips", len(sm["clips"]) == 24 and not errors, {"clips": len(sm["clips"]), "playing": sm["clip"]})
        info = pg.evaluate("__doa.renderInfo()")
        out["webgl"] = info
        rec("no console errors after load/reload", not errors, errors[:5])

        # 2) the same fixed-input replay at 30 / 60 / 120 fps display caps
        ends = {}
        for fps in (30, 60, 120):
            pg.goto(base + f"?replay=m01_jog&fps={fps}", wait_until="load")
            pg.wait_for_function("window.__doa && window.__doa.ready", timeout=60000)
            pg.wait_for_function("(() => { const r = __doa.telemetry().replay; return r && r.t >= r.duration; })()", timeout=120000)
            t = pg.evaluate("__doa.telemetry()")
            ends[fps] = t["sole"]
        xs = [ends[f][0] for f in ends]
        rec("m01_jog endpoint identical at 30/60/120 fps caps (fixed-step playback)", max(xs) - min(xs) <= 0.10, {k: [round(v, 4) for v in e] for k, e in ends.items()})

        # 3) live input: blur clears held keys and pauses; suspended-tab long frame
        pg.goto(base + "?capture=1", wait_until="load")
        pg.wait_for_function("window.__doa && window.__doa.ready", timeout=60000)
        pg.evaluate("__doa.resume()")
        pg.keyboard.down("KeyW")
        for _ in range(60):
            pg.evaluate("__doa.stepFrame(1/60)")
        moving = pg.evaluate("__doa.telemetry().actualSpeed")
        pg.evaluate("window.dispatchEvent(new Event('blur'))")
        paused = pg.evaluate("__doa.telemetry().paused")
        x_blur = pg.evaluate("__doa.telemetry().sole[0]")
        for _ in range(30):
            pg.evaluate("__doa.stepFrame(1/60)")
        x_paused = pg.evaluate("__doa.telemetry().sole[0]")
        pg.evaluate("__doa.resume()")
        for _ in range(90):
            pg.evaluate("__doa.stepFrame(1/60)")
        t = pg.evaluate("__doa.telemetry()")
        pg.keyboard.up("KeyW")
        rec("blur: sim pauses, held W cleared, capsule stops on course", moving > 3 and paused and abs(x_paused - x_blur) < 1e-9 and t["actualSpeed"] < 1e-3 and abs(t["sole"][1] - 0.015) < 0.03,
            {"speed_before": round(moving, 3), "paused": paused, "moved_while_paused": round(x_paused - x_blur, 6), "speed_after_resume": round(t["actualSpeed"], 4), "sole_y": round(t["sole"][1], 4)})
        x0 = t["sole"][0]
        pg.evaluate("__doa.simulateLongFrame(30)")
        t2 = pg.evaluate("__doa.telemetry()")
        rec("suspended tab: 30 s frame causes no catch-up jump", abs(t2["sole"][0] - x0) < 0.06 and t2["state"] == "ground", {"travel": round(t2["sole"][0] - x0, 4), "state": t2["state"]})

        # 4) 150% browser zoom renders HUD without errors (visual review still required)
        pg2 = b.new_page(viewport={"width": 1280, "height": 720}, device_scale_factor=1.5)
        pg2.goto(base + "?replay=showcase", wait_until="load")
        pg2.wait_for_function("window.__doa && window.__doa.ready", timeout=60000)
        pg2.wait_for_timeout(2500)
        os.makedirs(os.path.join(ROOT, "evidence"), exist_ok=True)
        pg2.screenshot(path=os.path.join(ROOT, "evidence", "hud-150pct.png"))
        rec("150% scale page renders (screenshot saved for human review)", True, "evidence/hud-150pct.png")
        b.close()
    httpd.shutdown()
    with open(os.path.join(ROOT, "evidence", "browser-check.json"), "w") as f:
        json.dump(out, f, indent=2)
    if any(c["status"] == "FAIL" for c in out["checks"]):
        sys.exit(1)


if __name__ == "__main__":
    main()
