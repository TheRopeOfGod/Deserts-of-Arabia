"""Procedural RGBA foliage cards for Reedbank (original work): date-palm frond, dead frond, reed clump,
dry grass tuft, leaf+blossom cluster, and a tileable ripple normal map for the river."""
import math
import numpy as np
from PIL import Image, ImageDraw, ImageFilter
OUT = 'production/06_Textures/Reedbank/'
rng = np.random.default_rng(11)

def frond(dead=False, W=1024, H=320):
    im = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    cy = H / 2
    base = (150, 132, 92) if dead else (92, 108, 52)
    for i in range(0, 140):
        t = i / 140
        x = 40 + t * (W - 60)
        L = (H / 2 - 8) * (0.35 + 0.65 * math.sin(math.pi * min(1, t * 1.15)) ** 0.7) * (1 - 0.55 * t ** 2)
        for side in (-1, 1):
            if rng.random() < (0.10 if not dead else 0.25):
                continue  # gaps / torn leaflets
            ang = math.radians(32 + rng.normal(0, 4)) if not dead else math.radians(60 + rng.normal(0, 10))
            ex = x + math.cos(ang) * L * 0.9
            ey = cy + side * math.sin(ang) * L
            w = 3.2 * (1 - 0.6 * t) + 0.8
            col = np.array(base) * (0.8 + 0.4 * rng.random()) + (np.array([40, 30, -10]) if dead else np.array([30, 25, 0])) * t
            if not dead and rng.random() < 0.15:
                col = col * 0.75 + np.array([150, 130, 70]) * 0.25  # sun-dried tips
            c = tuple(int(v) for v in np.clip(col, 0, 255)) + (255,)
            # lanceolate leaflet as a thin polygon
            mx, my = (x + ex) / 2, (cy + ey) / 2
            nx, ny = -(ey - cy), (ex - x)
            nl = math.hypot(nx, ny) or 1
            nx, ny = nx / nl * w, ny / nl * w
            d.polygon([(x, cy), (mx + nx, my + ny), (ex, ey), (mx - nx, my - ny)], fill=c)
            d.line([(x, cy), (ex, ey)], fill=tuple(int(min(255, v * 1.2)) for v in c[:3]) + (255,), width=1)
    # rachis
    for i in range(W - 60):
        t = i / (W - 60)
        r = 7 * (1 - t) + 1.5
        c = (150, 135, 90, 255) if dead else (120, 125, 70, 255)
        d.ellipse([40 + i - r, cy - r, 40 + i + r, cy + r], fill=c)
    return im.filter(ImageFilter.SMOOTH)

def reeds(W=256, H=512):
    im = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    for i in range(38):
        x0 = rng.uniform(20, W - 20)
        h = rng.uniform(0.55, 1.0) * H
        lean = rng.normal(0, 18)
        col = np.array([118, 122, 64]) * rng.uniform(0.75, 1.15)
        if rng.random() < 0.35:
            col = np.array([176, 160, 104]) * rng.uniform(0.85, 1.1)
        pts = [(x0 + lean * (s / 10) ** 2, H - s / 10 * h) for s in range(11)]
        for k in range(10):
            w = 4.5 * (1 - k / 10) + 0.8
            d.line([pts[k], pts[k + 1]], fill=tuple(int(v) for v in np.clip(col, 0, 255)) + (255,), width=int(round(w)))
        if rng.random() < 0.45:  # plume: soft tan feathery head hanging to one side
            tx, ty = pts[-1]
            side = 1 if rng.random() < 0.5 else -1
            for j in range(60):
                t = rng.random()
                px = tx + side * t * 18 + rng.normal(0, 3)
                py = ty + t * 46 + rng.normal(0, 3)
                c = (int(196 + rng.normal(0, 10)), int(176 + rng.normal(0, 10)), int(140 + rng.normal(0, 10)), 200)
                d.line([(px, py), (px + rng.normal(0, 5), py + rng.uniform(3, 9))], fill=c, width=2)
    return im

def grass(W=512, H=256):
    im = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    for i in range(160):
        x0 = rng.normal(W / 2, W / 6)
        h = rng.uniform(0.3, 0.95) * H
        lean = rng.normal(0, 40)
        g = rng.random()
        col = np.array([170, 150, 92]) if g < 0.6 else np.array([120, 120, 66])
        col = col * rng.uniform(0.8, 1.15)
        d.line([(x0, H), (x0 + lean, H - h)], fill=tuple(int(v) for v in np.clip(col, 0, 255)) + (255,), width=2)
    return im

def leaves(W=512, H=512, blossom=0.35):
    im = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    cx, cy = W / 2, H / 2
    for i in range(1500):
        r = W * 0.45 * math.sqrt(rng.random())
        a = rng.uniform(0, 2 * math.pi)
        x, y = cx + math.cos(a) * r, cy + math.sin(a) * r * 0.85
        s = rng.uniform(7, 14)
        if rng.random() < blossom:
            col = np.array([186, 130, 170]) * rng.uniform(0.8, 1.15)
            d.ellipse([x - s * 0.6, y - s * 0.6, x + s * 0.6, y + s * 0.6], fill=tuple(int(v) for v in np.clip(col, 0, 255)) + (255,))
        else:
            col = np.array([92, 112, 58]) * rng.uniform(0.7, 1.25)
            ang = rng.uniform(0, math.pi)
            dx, dy = math.cos(ang) * s, math.sin(ang) * s
            d.polygon([(x - dx, y - dy), (x - dy * 0.35, y + dx * 0.35), (x + dx, y + dy), (x + dy * 0.35, y - dx * 0.35)], fill=tuple(int(v) for v in np.clip(col, 0, 255)) + (255,))
    # soft edge falloff
    a = np.asarray(im).copy()
    yy, xx = np.mgrid[0:H, 0:W]
    rr = np.hypot((xx - cx) / (W / 2), (yy - cy) / (H / 2))
    a[..., 3] = (a[..., 3] * np.clip(1.25 - rr, 0, 1)).astype(np.uint8)
    return Image.fromarray(a)

def ripple_normal(N=512):
    h = np.zeros((N, N), np.float32)
    yy, xx = np.mgrid[0:N, 0:N] / N * 2 * math.pi
    for k in range(18):
        fx, fy = rng.integers(1, 9), rng.integers(-6, 7)
        ph = rng.uniform(0, 2 * math.pi)
        h += np.sin(fx * xx + fy * yy + ph) / (abs(fx) + abs(fy))
    gx = np.roll(h, -1, 1) - np.roll(h, 1, 1)
    gy = np.roll(h, -1, 0) - np.roll(h, 1, 0)
    n = np.stack([-gx * 2, -gy * 2, np.ones_like(h)], -1)
    n /= np.linalg.norm(n, axis=2, keepdims=True)
    return Image.fromarray(((n * 0.5 + 0.5) * 255).astype(np.uint8))

frond(False).save(OUT + 'palm_frond.png')
frond(True).save(OUT + 'palm_frond_dead.png')
reeds().save(OUT + 'reeds.png')
grass().save(OUT + 'grass.png')
leaves().save(OUT + 'leaf_cluster.png')
ripple_normal().save(OUT + 'water_normal.png')
print('ok')
