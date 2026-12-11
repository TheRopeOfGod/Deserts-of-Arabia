"""UI smoke test in a real browser: talk to Mira (accept the tally), inventory, journal, map, trade with Warda."""
import os, sys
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
    pg.goto(base + "?map=reedbank&capture=1&view=follow&collision=0&overlay=0", wait_until="load")
    pg.wait_for_function("window.__doa && window.__doa.ready && window.__doa.viewReady()", timeout=240000)
    step = lambda n=4: [pg.evaluate("__doa.stepFrame(1/30)") for _ in range(n)]
    pg.evaluate("__doa.game.g.clock = 9*60; __doa.game.people.settle(9*60)")
    # stand by Mira, facing her
    pg.evaluate("""(() => { const n = __doa.game.people.get('mira'); __doa.pose([n.x - 1.3, 0.02, n.z + 0.3], Math.PI/2, Math.PI/2 + 0.5, 0.25); })()""")
    step(10)
    pg.evaluate("__doa.force({interact: true})"); step(2); pg.evaluate("__doa.force(null)"); step(4)
    print('panel', pg.evaluate("__doa.game.panel"), '|', pg.inner_text('.g-panel')[:120].replace('\n', ' / '))
    pg.screenshot(path=f"{prefix}_dialogue.png")
    # Work → accept
    pg.get_by_role("button", name="Work").click(); step(3)
    pg.get_by_role("button", name="I will take it").click(); step(6)
    print('quest', pg.evaluate("__doa.game.g.quests.second_tally.state"))
    pg.keyboard.press("KeyI"); step(3)
    pg.get_by_role("button", name="Deliveries").click(); step(3)
    pg.screenshot(path=f"{prefix}_inventory.png")
    pg.keyboard.press("Escape"); step(2)
    pg.keyboard.press("KeyJ"); step(3)
    pg.screenshot(path=f"{prefix}_journal.png")
    pg.keyboard.press("Escape"); step(2)
    pg.keyboard.press("KeyM"); step(3)
    pg.screenshot(path=f"{prefix}_map.png")
    pg.keyboard.press("Escape"); step(2)
    # trade with Warda
    pg.evaluate("""(() => { const n = __doa.game.people.get('warda'); __doa.pose([n.x, 0.02, n.z + 2.35], Math.PI, Math.PI + 0.3, 0.25); })()""")
    step(10)
    pg.evaluate("__doa.force({interact: true})"); step(2); pg.evaluate("__doa.force(null)"); step(3)
    pg.get_by_role("button", name="Trade").click(); step(3)
    pg.locator("[data-buy='dates']").click(); step(3)
    pg.screenshot(path=f"{prefix}_trade.png")
    pg.get_by_role("button", name="Confirm").click(); step(3)
    print('purse', pg.evaluate("__doa.game.g.purse"), 'dates', pg.evaluate("__doa.game.g.items.filter(s=>s.item==='dates').reduce((a,s)=>a+s.qty,0)"))
    print("errors:", errs[:8])
