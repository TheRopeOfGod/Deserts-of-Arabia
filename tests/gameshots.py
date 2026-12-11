"""Game look-dev stills: python3 -I tests/gameshots.py <prefix> — title, villagers, horse, night, road east."""
import os, sys, time
sys.path.insert(0, os.path.dirname(__file__))
from browser_check import serve, CHROME, ARGS
from playwright.sync_api import sync_playwright
prefix = sys.argv[1]
httpd, base = serve()
with sync_playwright() as p:
    b = p.chromium.launch(executable_path=CHROME, headless=True, args=ARGS)
    pg = b.new_page(viewport={"width": 1280, "height": 720})
    errs = []
    pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.on("console", lambda m: m.type == "error" and errs.append(m.text))
    # title screen first
    pg.goto(base + "?map=reedbank", wait_until="load")
    pg.wait_for_function("window.__doa && window.__doa.ready", timeout=240000)
    pg.wait_for_function("window.__doa.viewReady()", timeout=240000)
    for _ in range(3): pg.evaluate("__doa.stepFrame(1/30)")
    pg.screenshot(path=f"{prefix}_title.png")
    # play: capture mode (no pointer lock needed)
    pg.goto(base + "?map=reedbank&capture=1&view=follow&collision=0&overlay=0", wait_until="load")
    pg.wait_for_function("window.__doa && window.__doa.ready", timeout=240000)
    pg.wait_for_function("window.__doa.viewReady()", timeout=240000)
    shots = [
        ("workshop", 9 * 60, [56.6, 0.02, 55.0, 3.1416, 2.6, 0.2]),
        ("lane", 10 * 60, [44.0, 0.02, 64.5, 3.1416, 3.6, 0.22]),
        ("horse", 8 * 60, [22.6, 0.02, 75.6, 0.4, 0.5, 0.22]),
        ("stable", 8 * 60, [21.0, 0.02, 67.5, 3.1416, 3.0, 0.2]),
        ("dusk", 19 * 60 + 10, [44.0, 0.02, 66.0, 3.1416, 3.3, 0.18]),
        ("night", 23 * 60, [76.5, 0.02, 46.0, 3.1416, 3.1, 0.2]),
        ("gate", 9 * 60, [94.0, 0.02, 53.0, 1.5708, 1.4, 0.25]),
        ("thamila", 10 * 60, [494.0, 0.02, 56.0, 1.5708, 1.2, 0.2]),
    ]
    for name, clock, (x, y, z, yaw, cy, cp) in shots:
        pg.evaluate(f"__doa.game.g.clock = {clock}; __doa.game.people.settle({clock});")
        pg.evaluate(f"__doa.pose([{x},{y},{z}],{yaw},{cy},{cp})")
        for _ in range(int(os.environ.get('FRAMES', '24'))):
            pg.evaluate("__doa.stepFrame(1/30)")
        pg.screenshot(path=f"{prefix}_{name}.png")
        print('shot', name, flush=True)
    print("errors:", errs[:8])
