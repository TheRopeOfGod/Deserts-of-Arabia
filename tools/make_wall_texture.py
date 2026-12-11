"""Composite the Reedbank wall material from CC0 Poly Haven scans: cream lime-mud plaster (clay_plaster, lifted
and warmed) with peeled patches (alpha from worn_plaster_wall's dark peel areas) revealing coursed mud brick
(procedural courses + rough_plaster_brick detail). Writes albedo + normal + ARM, tileable 2048²."""
import numpy as np
from PIL import Image, ImageFilter
R = 'production/06_Textures/PolyHaven/'
OUT = 'production/06_Textures/Reedbank/'
N = 2048
def load(p, size=N):
    return np.asarray(Image.open(p).convert('RGB').resize((size, size), Image.LANCZOS)).astype(np.float32) / 255
plaster = load(R + 'clay_plaster/clay_plaster_Diffuse_2k.jpg')
pl_n = load(R + 'clay_plaster/clay_plaster_nor_gl_2k.jpg')
pl_arm = load(R + 'clay_plaster/clay_plaster_arm_2k.jpg')
worn = load(R + 'worn_plaster_wall/worn_plaster_wall_Diffuse_1k.jpg')
brick_d = load(R + 'rough_plaster_brick/rough_plaster_brick_Diffuse_1k.jpg')
brick_n = load(R + 'rough_plaster_brick/rough_plaster_brick_nor_gl_1k.jpg')
# plaster: lift to warm cream (reference: sun-bleached lime/mud render)
lum = plaster.mean(2, keepdims=True)
cream = np.array([0.86, 0.78, 0.64])
plaster_c = np.clip(cream * (0.74 + 1.1 * (lum - lum.mean())) + (plaster - lum) * 0.5, 0, 1)
# hairline cracks borrowed from the cracked-ground scan, very faint
cr = load(R + 'dry_ground_01/dry_ground_01_Diffuse_2k.jpg').mean(2)
crack = np.clip((np.percentile(cr, 2.5) - cr) * 5, 0, 1)[..., None]
plaster_c = plaster_c * (1 - 0.18 * crack)
# peel mask: dark blotches of the worn plaster scan, softened, tileable (wrap blur)
wl = worn.mean(2)
m = (wl < np.percentile(wl, 10)).astype(np.float32)
mi = Image.fromarray((m * 255).astype(np.uint8)).resize((N, N))
mi = mi.filter(ImageFilter.MinFilter(11)).filter(ImageFilter.MaxFilter(13))  # opening: drop thin seams/lines
big = Image.new('L', (N * 3, N * 3))
for i in range(3):
    for j in range(3):
        big.paste(mi, (i * N, j * N))
big = big.filter(ImageFilter.GaussianBlur(6))
mask = np.asarray(big.crop((N, N, 2 * N, 2 * N))).astype(np.float32) / 255
mask = (np.clip((mask - 0.35) * 3.0, 0, 1) * 0.7)[..., None]  # partial: plaster thinning, not holes everywhere
# mud brick under the plaster: coursed bricks 0.30 × 0.10 m at 1 tile/m (2048 px/m), mortar joints, colour jitter
yy, xx = np.mgrid[0:N, 0:N].astype(np.float32)
bh, bw = N / 10, N / 3.3
row = np.floor(yy / bh)
xo = xx + (row % 2) * bw / 2
col = np.floor(xo / bw)
joint = ((yy % bh) < 9) | ((xo % bw) < 9)
rng = np.random.default_rng(7)
jit = rng.uniform(-0.06, 0.06, (int(row.max()) + 2, int(col.max()) + 2))
bj = jit[row.astype(int), col.astype(int)][..., None]
mud = np.array([0.68, 0.55, 0.40]) + bj + (brick_d.mean(2, keepdims=True) - 0.45) * 0.35
mud = np.where(joint[..., None], np.array([0.45, 0.37, 0.28]), mud)
albedo = plaster_c * (1 - mask) + np.clip(mud, 0, 1) * mask
# subtle large-scale value variation (defeat repetition)
lo = Image.fromarray((rng.random((8, 8)) * 255).astype(np.uint8)).resize((N, N), Image.BICUBIC)
albedo *= (0.93 + 0.14 * (np.asarray(lo, np.float32) / 255))[..., None]
# normals: plaster normal, bricks + peel edge relief where exposed
n_br = (brick_n - 0.5)
n = (pl_n - 0.5) * (1 - mask) + (n_br * 1.4) * mask
edge = np.asarray(Image.fromarray((mask[..., 0] * 255).astype(np.uint8)).filter(ImageFilter.FIND_EDGES), np.float32) / 255
n[..., 2] = np.abs(n[..., 2])
n = n / np.maximum(1e-4, np.linalg.norm(n, axis=2, keepdims=True)) * 0.5 + 0.5
n[..., 2] = np.maximum(n[..., 2], 0.5)
arm = pl_arm.copy()
arm[..., 0] = np.clip(pl_arm[..., 0] * (1 - 0.25 * mask[..., 0]) - edge * 0.3, 0, 1)  # AO darker in peels
arm[..., 1] = np.clip(0.88 + 0.08 * mask[..., 0], 0, 1)  # rough
arm[..., 2] = 0
for name, arr in (('wall_albedo', albedo), ('wall_normal', n), ('wall_arm', arm)):
    Image.fromarray((np.clip(arr, 0, 1) * 255).astype(np.uint8)).save(OUT + f'{name}_2k.jpg', quality=88)
Image.fromarray((np.clip(albedo, 0, 1) * 255).astype(np.uint8)).resize((512, 512)).save('/tmp/ph/wall_preview.jpg')
print('ok')
