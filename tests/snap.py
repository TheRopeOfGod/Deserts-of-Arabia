import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from browser_check import serve, CHROME, ARGS
from playwright.sync_api import sync_playwright
replay, view, coll, out, times = sys.argv[1], sys.argv[2], sys.argv[3], sys.argv[4], [float(x) for x in sys.argv[5].split(',')]
httpd, base = serve()
with sync_playwright() as p:
    b = p.chromium.launch(executable_path=CHROME, headless=True, args=ARGS)
    pg = b.new_page(viewport={"width": 1280, "height": 720})
    errs = []
    pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.goto(base + f"?map={os.environ.get('DOA_MAP', 'yard')}&capture=1&view={view}&collision={'1' if coll=='on' else '0'}&overlay={'1' if coll=='on' else '0'}", wait_until="load")
    pg.wait_for_function("window.__doa && window.__doa.ready", timeout=60000)
    pg.evaluate(f"__doa.startReplay('{replay}')")
    t = 0.0; k = 0
    for target in times:
        while t < target:
            pg.evaluate("__doa.stepFrame(1/30)"); t += 1/30
        pg.screenshot(path=f"{out}_{k}.png"); k += 1
    print("errors:", errs)
    b.close()
httpd.shutdown()
