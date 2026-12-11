"""Quick look-dev stills: jump to poses (no replay), let the camera settle, screenshot.
Usage: DOA_MAP=reedbank python3 -I tests/views.py <out_prefix> "x,y,z,yaw,camYaw,camPitch;..." """
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from browser_check import serve, CHROME, ARGS
from playwright.sync_api import sync_playwright
out, poses = sys.argv[1], [list(map(float, p.split(','))) for p in sys.argv[2].split(';')]
httpd, base = serve()
with sync_playwright() as p:
    b = p.chromium.launch(executable_path=CHROME, headless=True, args=ARGS)
    pg = b.new_page(viewport={"width": 1280, "height": 720})
    errs = []
    pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.goto(base + f"?map={os.environ.get('DOA_MAP', 'yard')}&capture=1&view=follow&collision=0&overlay=0", wait_until="load")
    pg.wait_for_function("window.__doa && window.__doa.ready", timeout=120000)
    pg.wait_for_timeout(4000)  # textures / HDRI
    for k, (x, y, z, yaw, cy, cp) in enumerate(poses):
        pg.evaluate(f"__doa.pose([{x},{y},{z}],{yaw},{cy},{cp})")
        for _ in range(8):
            pg.evaluate("__doa.stepFrame(1/30)")
        pg.screenshot(path=f"{out}_{k}.png")
    print("errors:", errs)
