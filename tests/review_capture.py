"""Renders A1 review stills/clips of the delivered Sami.glb in the game light rig (headless, software WebGL).
Usage: python3 -I tests/review_capture.py stills <outdir> | walk <out.mp4> <view> <travel:1|0>"""
import os, sys, shutil, subprocess, tempfile, json
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from browser_check import serve, CHROME, ARGS
from playwright.sync_api import sync_playwright
mode = sys.argv[1]
httpd, base = serve()
with sync_playwright() as p:
    b = p.chromium.launch(executable_path=CHROME, headless=True, args=ARGS)
    pg = b.new_page(viewport={"width": 1280, "height": 720})
    errs = []
    pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.on("console", lambda m: m.type == "error" and errs.append(m.text))
    pg.goto(base + "review.html?capture=1&model=" + os.environ.get("DOA_MODEL", "game"), wait_until="load")
    pg.wait_for_function("window.__review && window.__review.ready", timeout=180000)
    if mode == "allclips":
        out, view, n = sys.argv[2], sys.argv[3], int(sys.argv[4])
        os.makedirs(out, exist_ok=True)
        pg.evaluate("__review.setHud(false)")
        names = pg.evaluate("__review.clips()")
        for c in names:
            pg.evaluate(f"__review.setClip('{c}', true)"); pg.evaluate(f"__review.setView('{view}')")
            dur = pg.evaluate("__review.stats().duration")
            for k in range(n):
                pg.evaluate(f"__review.step({dur/(n-1) if k else 0.0001})")
                pg.screenshot(path=os.path.join(out, f"{c}_{k:02d}.png"), clip={"x": 300, "y": 0, "width": 680, "height": 720})
        print(json.dumps(names))
    elif mode == "clipframes":
        out, clip, view, n = sys.argv[2], sys.argv[3], sys.argv[4], int(sys.argv[5])
        os.makedirs(out, exist_ok=True)
        pg.evaluate("__review.setHud(false)")
        pg.evaluate(f"__review.setClip('{clip}', true)"); pg.evaluate(f"__review.setView('{view}')")
        dur = pg.evaluate("__review.stats().duration")
        for k in range(n):
            pg.evaluate(f"__review.step({dur/n})")
            pg.screenshot(path=os.path.join(out, f"{clip}_{view}_{k:02d}.png"))
        print(json.dumps(pg.evaluate("__review.stats()")))
    elif mode == "stills":
        out = sys.argv[2]; os.makedirs(out, exist_ok=True)
        pg.evaluate("__review.setHud(false)")
        pg.evaluate("__review.setClip('Relaxed_stand')")
        for v in ["front", "left", "rear", "right", "threequarter", "face"]:
            pg.evaluate(f"__review.setView('{v}')"); pg.evaluate("__review.step(1/30)"); pg.evaluate("__review.step(1/30)")
            pg.screenshot(path=os.path.join(out, f"stand_{v}.png"))
        pg.evaluate("__review.setSkeleton(true)"); pg.evaluate("__review.setView('front')"); pg.evaluate("__review.step(1/30)")
        pg.screenshot(path=os.path.join(out, "stand_front_skeleton.png"))
        pg.evaluate("__review.setSkeleton(false)")
        # walk sampled frames from the side, root travel on
        pg.evaluate("__review.setClip('Captured_walk_review', true)"); pg.evaluate("__review.setView('track')")
        k = 0
        for i in range(int(2.7 * 30)):
            pg.evaluate("__review.step(1/30)")
            if i % 10 == 0:
                pg.screenshot(path=os.path.join(out, f"walk_{k:02d}.png")); k += 1
        st = pg.evaluate("__review.stats()")
        st["errors"] = errs
        json.dump(st, open(os.path.join(out, "walk_stats.json"), "w"), indent=1)
        print(json.dumps(st))
    else:
        out, view, travel = sys.argv[2], sys.argv[3], sys.argv[4] == "1"
        frames = tempfile.mkdtemp()
        pg.evaluate(f"__review.setClip('Captured_walk_review', {'true' if travel else 'false'})"); pg.evaluate(f"__review.setView('{view}')")
        n = int(2.63 * 30) + 20
        for i in range(n):
            pg.evaluate("__review.step(1/30)")
            pg.screenshot(path=os.path.join(frames, f"f{i:04d}.jpg"), type="jpeg", quality=88)
        subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-framerate", "30", "-i", os.path.join(frames, "f%04d.jpg"), "-c:v", "libx264", "-preset", "veryfast", "-crf", "21", "-pix_fmt", "yuv420p", "-movflags", "+faststart", out], check=True)
        shutil.rmtree(frames)
        print(out, json.dumps(pg.evaluate("__review.stats()")), errs)
    b.close()
httpd.shutdown()
