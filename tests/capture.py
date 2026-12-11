"""Frame-stepped capture of a deterministic replay (headless Chrome, software WebGL).

The sandbox renders far below real time, so frames are produced by stepping the game
exactly 1/30 s per frame through window.__doa.stepFrame and encoding at 30 fps. Playback
speed therefore equals game time; it is NOT a real-time performance capture.
Usage: python3 -I tests/capture.py <replay> <view:follow|side> <collision:on|off> <out.mp4> [seconds]
"""
import os, shutil, subprocess, sys, tempfile, time
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from browser_check import serve, CHROME, ARGS
from playwright.sync_api import sync_playwright

replay, view, coll, out = sys.argv[1:5]
limit = float(sys.argv[5]) if len(sys.argv) > 5 else None
FPS = 30
httpd, base = serve()
frames = tempfile.mkdtemp(prefix="doa-frames-")
t0 = time.time()
with sync_playwright() as p:
    b = p.chromium.launch(executable_path=CHROME, headless=True, args=ARGS)
    pg = b.new_page(viewport={"width": 1280, "height": 720})
    on = coll == "on"
    pg.goto(base + f"?map={os.environ.get('DOA_MAP', 'yard')}&capture=1&view={view}&collision={'1' if on else '0'}&overlay={'1' if on else '0'}", wait_until="load")
    pg.wait_for_function("window.__doa && window.__doa.ready", timeout=60000)
    dur = pg.evaluate(f"__doa.replays.find(r => r.id === '{replay}').duration")
    if limit: dur = min(dur, limit)
    pg.evaluate(f"__doa.startReplay('{replay}')")
    n = int(dur * FPS) + 8
    for i in range(n):
        pg.evaluate(f"__doa.stepFrame({1/FPS})")
        pg.screenshot(path=os.path.join(frames, f"f{i:05d}.jpg"), type="jpeg", quality=88)
    b.close()
httpd.shutdown()
subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-framerate", str(FPS), "-i", os.path.join(frames, "f%05d.jpg"),
                "-c:v", "libx264", "-preset", "veryfast", "-crf", "21", "-pix_fmt", "yuv420p", "-movflags", "+faststart", out], check=True)
shutil.rmtree(frames)
print(f"{out}: {n} frames ({n/FPS:.1f} s game time) in {time.time()-t0:.0f} s wall")
