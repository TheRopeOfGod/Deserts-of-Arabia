# Sami, redesigned (2026-12-19): the owner asked for a new look ("make him look the way you want").
# A new MakeHuman (MPFB2, CC0) face and body on Sami's existing skeleton, so all 36 game clips, the climb/prone/paddle
# rigs and the sockets keep working; his outfit is re-coloured and the head wrap refitted to the new head.
#
# Design: a young desert courier, early twenties, lean and athletic; warm olive-brown skin; dark eyes; short
# groomed beard; cream tunic, sand trousers, indigo head wrap and neckline, rust shoulder mantle, tan leather gear.
#
# Usage: python build_sami_v2.py -- <in Sami_game.glb> <out Sami_game.glb> <makehuman data dir> [work dir]
import bpy, bmesh, sys, importlib, addon_utils, os, json
import numpy as np
import cv2
from mathutils import Vector, Matrix
from mathutils.bvhtree import BVHTree

argv = sys.argv[sys.argv.index("--") + 1:]
SRC, OUT, MHDATA = argv[0], argv[1], argv[2]
WORK = argv[3] if len(argv) > 3 else os.path.dirname(OUT)
os.makedirs(WORK, exist_ok=True)

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.context.scene.render.fps = 30  # Sami's clips are authored at 30 fps; keep their timing exact through import/export
addon_utils.enable("bl_ext.user_default.mpfb", default_set=True)
MPFB = os.path.dirname(sys.modules[next(m for m in sys.modules if m.endswith(".mpfb"))].__file__)


def imp(p, k):
    for m in list(sys.modules):
        if m.endswith(p):
            return getattr(importlib.import_module(m), k)


HS = imp("mpfb.services.humanservice", "HumanService")
HOP = imp("mpfb.entities.objectproperties", "HumanObjectProperties")
TS = imp("mpfb.services.targetservice", "TargetService")

# ── the current game Sami ───────────────────────────────────────────────────────────────────
bpy.ops.import_scene.gltf(filepath=SRC)
sami = next(o for o in bpy.data.objects if o.type == "ARMATURE")
old_body = bpy.data.objects["Sami_body"]
cloth = bpy.data.objects["Sami_cloth"]
gear = bpy.data.objects["Sami_gear"]
actions = [a.name for a in bpy.data.actions]
for o in (old_body, cloth, gear):  # one vertex-group name in the source is not valid UTF-8: rename it so Blender can work
    for g in o.vertex_groups:
        try:
            g.name
        except UnicodeDecodeError:
            g.name = f"_unnamed_{g.index}"
print("clips", len(actions))


def safe_name(g):
    try:
        return g.name
    except UnicodeDecodeError:
        return ""  # one group name in the source is not valid UTF-8 (not a body group)


def world_verts(o):
    return np.array([o.matrix_world @ v.co for v in o.data.vertices])


ob = world_verts(old_body)
old_head = ob[ob[:, 2] > 1.47]

# ── the new MakeHuman man ───────────────────────────────────────────────────────────────────
h = HS.create_human(mask_helpers=False, detailed_helpers=True, extra_vertex_groups=True, feet_on_ground=True)
macros = dict(gender=1.0, age=0.44, muscle=0.66, weight=0.42, height=0.6, proportions=0.85, cupsize=0.5, firmness=0.5,
              caucasian=0.62, african=0.28, asian=0.10)
for k, v in macros.items():
    try:
        HOP.set_value(k, v, entity_reference=h)
    except Exception as e:
        print("macro", k, e)
TS.reapply_macro_details(h)
# a few face shapes: stronger jaw and chin, straighter nose, slightly deeper-set eyes, fuller brows ridge
FACE = {  # file under data/targets/<group>/ : weight
    "chin/chin-prominent-incr": 0.3, "chin/chin-width-incr": 0.3, "chin/chin-bones-incr": 0.3,
    "head/head-square": 0.3, "head/head-oval": 0.25, "nose/nose-hump-decr": 0.3, "nose/nose-scale-horiz-decr": 0.15,
    "nose/nose-point-width-decr": 0.25, "nose/nose-greek-incr": 0.15, "eyebrows/eyebrows-trans-down": 0.25,
    "eyebrows/eyebrows-trans-forward": 0.3, "mouth/mouth-scale-horiz-incr": 0.08, "mouth/mouth-cupidsbow-incr": 0.2,
    "cheek/l-cheek-bones-incr": 0.35, "cheek/r-cheek-bones-incr": 0.35, "cheek/l-cheek-inner-decr": 0.3,
    "cheek/r-cheek-inner-decr": 0.3, "neck/neck-scale-horiz-incr": 0.25,
}
tdir = os.path.join(MPFB, "data", "targets")
applied = 0
for spec, val in FACE.items():
    p = os.path.join(tdir, spec + ".target.gz")
    if not os.path.exists(p):
        print("no target", spec)
        continue
    try:
        TS.load_target(h, p, weight=val, name=os.path.basename(spec))
        applied += 1
    except Exception as e:
        print("target", spec, e)
print("face targets applied", applied)

vg_members = {}
for v in h.data.vertices:
    for g in v.groups:
        vg_members.setdefault(h.vertex_groups[g.group].name, []).append(v.index)
rig = HS.add_builtin_rig(h, "default")
eyes = HS.add_mhclo_asset(os.path.join(MHDATA, "eyes/low-poly/low-poly.mhclo"), h, asset_type="Eyes", subdiv_levels=0)
bpy.context.view_layer.update()
dg = bpy.context.evaluated_depsgraph_get()


def baked_world(o):
    ev = o.evaluated_get(dg)
    m = ev.to_mesh()
    co = np.array([o.matrix_world @ v.co for v in m.vertices])
    ev.to_mesh_clear()
    return co


body_co = baked_world(h)
eye_co = baked_world(eyes)

# ── fit onto Sami's skeleton (same MakeHuman bone names) ─────────────────────────────────────
FWD, UP = Vector((0, -1, 0)), Vector((0, 0, 1))
RIGDEF = json.load(open(os.path.join(MPFB, "data", "rigs", "standard", "rig.default.json")))


def frame(hd, tl):
    y = (tl - hd).normalized()
    ref = FWD if abs(y.dot(FWD)) < 0.8 else UP
    z = (ref - y * ref.dot(y)).normalized()
    M = Matrix((y.cross(z), y, z)).transposed().to_4x4()
    M.translation = hd
    return M


def joint(spec):
    if spec.get("strategy") == "CUBE" and spec.get("cube_name") in vg_members:
        return Vector(body_co[vg_members[spec["cube_name"]]].mean(axis=0))
    if spec.get("strategy") == "MEAN" and spec.get("vertex_indices"):
        return Vector(body_co[spec["vertex_indices"]].mean(axis=0))
    if spec.get("strategy") == "VERTEX" and "vertex_index" in spec:
        return Vector(body_co[spec["vertex_index"]])
    return None


F_mh = {}
for n, d in RIGDEF.items():
    if isinstance(d, dict) and "head" in d:
        a, b = joint(d["head"]), joint(d["tail"])
        if a is not None and b is not None and (b - a).length > 1e-5:
            F_mh[n] = (frame(a, b), (b - a).length)
F_s = {b.name: (frame(sami.matrix_world @ b.head_local, sami.matrix_world @ b.tail_local), b.length * sami.matrix_world.to_scale()[0]) for b in sami.data.bones}
common = [n for n in F_mh if n in F_s]
print("bones fitted", len(common), "of", len(F_mh))
hgt = (F_s["head"][0].translation.z - F_s["foot.L"][0].translation.z) / (F_mh["head"][0].translation.z - F_mh["foot.L"][0].translation.z)
LIMB = ("clavicle", "shoulder", "upperarm", "lowerarm", "wrist", "metacarpal", "finger", "upperleg", "lowerleg", "foot", "toe")
STRETCH = ("upperarm", "lowerarm", "upperleg", "lowerleg")
d = sum(((F_s[n][0].translation - F_mh[n][0].translation * hgt) for n in ("root", "neck01", "head") if n in common), Vector()) / 3
Mt = Matrix.Translation(d) @ Matrix.Diagonal((hgt, hgt, hgt, 1))
T = {}
for n in common:
    Mm, lm = F_mh[n]
    Ms, ls = F_s[n]
    if not n.startswith(LIMB):
        T[n] = np.array(Mt)  # torso, neck, head and face move as one
        continue
    if n.startswith(("clavicle", "shoulder")):
        Ms = Ms.copy()
        Ms.translation = Mt @ Mm.translation
    r = ls / lm if lm > 1e-4 else hgt
    S = Matrix.Diagonal((hgt, min(max(r, 0.88), 1.12) if n.startswith(STRETCH) else hgt, hgt, 1))
    T[n] = np.array(Ms @ S @ Mm.inverted())
gname = {g.index: g.name for g in h.vertex_groups}


def remap(co, obj, fixed=None):
    out = np.zeros_like(co)
    names = {g.index: safe_name(g) for g in obj.vertex_groups}
    for i, v in enumerate(obj.data.vertices):
        acc, ws = np.zeros(3), 0.0
        groups = [(fixed, 1.0)] if fixed else [(names[g.group], g.weight) for g in v.groups if names[g.group] in T]
        for n, w in groups:
            if w > 0:
                acc += w * (T[n] @ np.append(co[i], 1.0))[:3]
                ws += w
        out[i] = acc / ws if ws > 0 else (Mt @ Vector(co[i]))[:]
    return out


new_co = remap(body_co, h)
eye_new = remap(eye_co, eyes, fixed="head")
# the stock eyeballs read as staring at game distance: shrink each a touch about its centre and set it back
# so the lids cover more of the white
for side in (eye_new[:, 0] > 0, eye_new[:, 0] <= 0):
    c = eye_new[side].mean(axis=0)
    eye_new[side] = c + (eye_new[side] - c) * 0.93 + np.array([0, 0.0018, 0])


def marker(name):
    if name not in vg_members:
        return None
    return np.array(Mt @ Vector(body_co[vg_members[name]].mean(axis=0)))


le, re_, mouth, neck = marker("joint-l-eye"), marker("joint-r-eye"), marker("joint-mouth"), marker("joint-neck")
print("eyes", le, re_, "mouth", mouth)

for m in list(h.modifiers):
    h.modifiers.remove(m)
if h.data.shape_keys:
    h.shape_key_clear()
h.parent = None
h.matrix_world = Matrix()
for i, v in enumerate(h.data.vertices):
    v.co = Vector(new_co[i])
body_idx = h.vertex_groups["body"].index
bm = bmesh.new()
bm.from_mesh(h.data)
dl = bm.verts.layers.deform.active
bmesh.ops.delete(bm, geom=[v for v in bm.verts if body_idx not in v[dl]], context="VERTS")
bm.to_mesh(h.data)
bm.free()
for g in list(h.vertex_groups):
    if g.name not in F_s:
        h.vertex_groups.remove(g)
me = h.data
wco = np.array([v.co[:] for v in me.vertices])

# ── skin texture: painted at 2048 px in UV space ─────────────────────────────────────────────
TEX = os.path.join(MPFB, "data", "textures")
RES = 2048
me.calc_loop_triangles()
uvl = me.uv_layers.active.data
P = np.zeros((RES, RES, 3), np.float32)
C = np.zeros((RES, RES), np.uint8)
for tri in me.loop_triangles:
    uvs = np.array([uvl[li].uv[:] for li in tri.loops]) * [RES, -RES] + [0, RES]
    ps = wco[list(tri.vertices)]
    x0, y0 = np.floor(uvs.min(0)).astype(int)
    x1, y1 = np.ceil(uvs.max(0)).astype(int)
    x0, y0, x1, y1 = max(x0, 0), max(y0, 0), min(x1, RES - 1), min(y1, RES - 1)
    if x1 < x0 or y1 < y0:
        continue
    gx, gy = np.meshgrid(np.arange(x0, x1 + 1) + 0.5, np.arange(y0, y1 + 1) + 0.5)
    a, b, c = uvs
    den = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1])
    if abs(den) < 1e-9:
        continue
    l1 = ((b[1] - c[1]) * (gx - c[0]) + (c[0] - b[0]) * (gy - c[1])) / den
    l2 = ((c[1] - a[1]) * (gx - c[0]) + (a[0] - c[0]) * (gy - c[1])) / den
    l3 = 1 - l1 - l2
    ins = (l1 >= -0.01) & (l2 >= -0.01) & (l3 >= -0.01)
    if ins.any():
        pos = l1[..., None] * ps[0] + l2[..., None] * ps[1] + l3[..., None] * ps[2]
        P[y0:y1 + 1, x0:x1 + 1][ins] = pos[ins]
        C[y0:y1 + 1, x0:x1 + 1][ins] = 255


def mtex(name):
    im = cv2.imread(os.path.join(TEX, f"mpfb_{name}.jpg"), cv2.IMREAD_GRAYSCALE)
    return cv2.resize(im, (RES, RES), interpolation=cv2.INTER_AREA).astype(np.float32) / 255 if im is not None else np.zeros((RES, RES), np.float32)


def mix(img, w, colr):
    w = np.clip(w, 0, 1)[..., None]
    return img * (1 - w) + np.array(colr, np.float32) * w


rng = np.random.default_rng(21)
X, Y, Z = P[..., 0], P[..., 1], P[..., 2]
skin = np.array([0.69, 0.49, 0.36], np.float32)  # warm olive-brown
noise = cv2.GaussianBlur(rng.normal(0, 1, (RES, RES)).astype(np.float32), (0, 0), 1.4) * 0.03 \
    + cv2.GaussianBlur(rng.normal(0, 1, (RES, RES)).astype(np.float32), (0, 0), 14) * 0.045
img = np.tile(skin, (RES, RES, 1)) * (1 + noise[..., None])
ec = (le + re_) / 2
front = Y < ec[1] + 0.025
img = mix(img, mtex("lips") * 0.55, (0.55, 0.32, 0.27))
img = img * (1 - 0.2 * mtex("eyelids"))[..., None]
img = mix(img, np.maximum(mtex("fingernails"), mtex("toenails")) * 0.5, (0.8, 0.64, 0.56))
img = img * (1 - 0.1 * mtex("ears"))[..., None] + np.array([0.05, 0.0, 0.0]) * mtex("ears")[..., None]
# sun-warmth on nose and cheekbones
for cx in (le[0] * 1.7, re_[0] * 1.7, 0.0):
    w = np.exp(-(((X - cx) ** 2) + ((Z - (ec[2] - 0.03)) ** 2)) / (2 * 0.02 ** 2)) * front * 0.16
    img = mix(img, w, (0.72, 0.42, 0.33))
strokes_v = cv2.filter2D(rng.random((RES, RES)).astype(np.float32), -1, np.ones((9, 1), np.float32) / 9)
strokes_h = cv2.filter2D(rng.random((RES, RES)).astype(np.float32), -1, np.ones((1, 9), np.float32) / 9)
HAIR = (0.055, 0.04, 0.032)
# brows: a strong, slightly arched band above each eye
for e in (le, re_):
    dx = (X - e[0]) * np.sign(e[0])
    arch = 0.0175 + 0.0035 * np.exp(-((dx - 0.006) / 0.014) ** 2) - 0.004 * (np.clip(dx, 0, None) / 0.03) ** 2
    dz = Z - e[2] - arch
    w = np.clip(1 - np.abs(dz) / (0.0058 - 0.0015 * np.clip(dx / 0.03, 0, 1)), 0, 1) * np.clip(1 - np.abs(dx - 0.003) / 0.031, 0, 1) ** 0.6 * front
    img = mix(img, w * (0.6 + 0.55 * strokes_h), HAIR)
# short groomed beard: jaw line, chin, moustache; clean cheek line; lips bare
lips = mtex("lips")
# the "mouth" joint sits well above the lips; measure the lips themselves from MakeHuman's lip mask
lsel = (lips > 0.5) & (C > 0)
mz = float(Z[lsel].mean()) if lsel.any() else mouth[2] - 0.025
lip_top = float(np.percentile(Z[lsel], 95)) if lsel.any() else mz + 0.008
lip_y = float(Y[lsel].mean()) if lsel.any() else mouth[1]
nz = neck[2]
print("lips z", round(mz, 4), "top", round(lip_top, 4))
cheek_line = mz + 0.004 + 0.026 * (np.abs(X) / 0.07) ** 2  # a low, clean cheek line rising toward the ears
beard = (Z < cheek_line) & (Z > nz - 0.012) & (np.abs(X) < 0.075) & (Y < lip_y + 0.075)
soft = cv2.GaussianBlur(beard.astype(np.float32), (0, 0), 5)
under = np.clip((nz + 0.02 - Z) / 0.03, 0, 1)  # thins out down the throat
soft *= (1 - 0.7 * under) * (1 - np.clip(lips * 1.6, 0, 1))
moust = (np.abs(X) < 0.026 - np.clip(Z - lip_top, 0, None) * 0.6) & (Z > lip_top - 0.001) & (Z < lip_top + 0.011) & front
soft = np.maximum(soft, cv2.GaussianBlur(moust.astype(np.float32), (0, 0), 3) * (1 - np.clip(lips * 1.6, 0, 1)))
dens = 0.62 + 0.3 * np.clip((cheek_line - Z) / 0.03, 0, 1)  # fuller on the chin, lighter at the cheek line
img = mix(img, soft * dens * (0.7 + 0.4 * strokes_v), HAIR)
# hair under the wrap: everything above the hairline and the nape
hairline = (Z > ec[2] + 0.045) | ((Y > ec[1] + 0.07) & (Z > nz + 0.04))
hs = cv2.GaussianBlur(hairline.astype(np.float32), (0, 0), 4)
img = mix(img, hs * (0.75 + 0.25 * strokes_v), HAIR)
img = np.clip(img, 0, 1)
filled = C > 0
out8 = (img * 255).astype(np.uint8)
for _ in range(16):
    dil = cv2.dilate(out8, np.ones((3, 3), np.uint8))
    out8[~filled] = dil[~filled]
    filled = cv2.dilate(filled.astype(np.uint8), np.ones((3, 3), np.uint8)) > 0
skin_path = os.path.join(WORK, "sami_v2_skin.png")
cv2.imwrite(skin_path, cv2.cvtColor(out8, cv2.COLOR_RGB2BGR))


def textured(name, path, rough=0.6):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    t = m.node_tree.nodes.new("ShaderNodeTexImage")
    t.image = bpy.data.images.load(path)
    b = m.node_tree.nodes["Principled BSDF"]
    m.node_tree.links.new(t.outputs["Color"], b.inputs["Base Color"])
    b.inputs["Roughness"].default_value = rough
    return m


me.materials.clear()
me.materials.append(textured("Sami_skin", skin_path, 0.55))

# eyes
for m in list(eyes.modifiers):
    eyes.modifiers.remove(m)
if eyes.data.shape_keys:
    eyes.shape_key_clear()
eyes.parent = None
eyes.matrix_world = Matrix()
for i, v in enumerate(eyes.data.vertices):
    v.co = Vector(eye_new[i])
for g in list(eyes.vertex_groups):
    eyes.vertex_groups.remove(g)
eyes.vertex_groups.new(name="head").add(list(range(len(eyes.data.vertices))), 1.0, "REPLACE")
eyes.data.materials.clear()
eyes.data.materials.append(textured("Sami_eyes", os.path.join(MHDATA, "eyes/materials/brown_eye.png"), 0.12))

# ── outfit: drop the skin that clothes cover, refit the head wrap, re-colour ────────────────
bpy.context.view_layer.update()
cbm = bmesh.new()
cbm.from_mesh(cloth.data)
cbm.transform(cloth.matrix_world)
cover = BVHTree.FromBMesh(cbm)
nrm = np.array([v.normal[:] for v in me.vertices])
covered = np.zeros(len(wco), bool)
headish = wco[:, 2] > (neck[2] - 0.07)  # keep the whole neck: the collar sits loose
for i in range(len(wco)):
    if headish[i]:
        continue
    o = Vector(wco[i])
    n = Vector(nrm[i])
    hit = cover.ray_cast(o + n * 0.001, n, 0.09)
    if hit[0] is not None:
        covered[i] = True
bm = bmesh.new()
bm.from_mesh(me)
bm.verts.ensure_lookup_table()
kill = [f for f in bm.faces if all(covered[v.index] for v in f.verts)]
bmesh.ops.delete(bm, geom=kill, context="FACES")
bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context="VERTS")
bm.to_mesh(me)
bm.free()
print("covered skin faces removed", len(kill))

# head wrap pieces (cloth atlas tiles in the top-right of rows 2-3 are on the head): refit old skull → new skull
new_head_pts = np.array([v.co[:] for v in me.vertices])
new_head_pts = new_head_pts[new_head_pts[:, 2] > ec[2]]
old_ec = np.array([0, old_head[:, 1].min() + 0.09, 1.62])  # old eye level (Sami's eyes sat at ~1.62 m)
# the old skull under the wrap was trimmed away, so fit by eye level (old eyeballs sat at 1.605 m) and a small
# uniform scale; any part still inside the new head is pushed out below
oc = np.array([0.0, (le[1] + re_[1]) / 2, 1.605])
ncn = np.array([0.0, (le[1] + re_[1]) / 2, ec[2]])
sc = np.array([1.03, 1.03, 1.03])
print("wrap fit", sc.round(3), (ncn - oc).round(3))
cn = {g.index: safe_name(g) for g in cloth.vertex_groups}
mw, mwi = cloth.matrix_world, cloth.matrix_world.inverted()
for v in cloth.data.vertices:
    w = sum(g.weight for g in v.groups if cn[g.group] == "head")
    w = min(1.0, w + 0.5 * sum(g.weight for g in v.groups if cn[g.group].startswith("neck")))
    if w <= 0:
        continue
    p = np.array(mw @ v.co)
    q = ncn + (p - oc) * sc * 1.03
    v.co = mwi @ Vector(p + w * (q - p))
# push any wrap that dips into the new head back out
headobj = bpy.data.objects.new("tmp_head", me.copy())
bpy.context.scene.collection.objects.link(headobj)
sw = cloth.modifiers.new("fit", "SHRINKWRAP")
sw.target = headobj
sw.wrap_method = "NEAREST_SURFACEPOINT"
sw.wrap_mode = "OUTSIDE"
sw.offset = 0.004
hv = cloth.vertex_groups.new(name="_headonly")
for v in cloth.data.vertices:
    w = sum(g.weight for g in v.groups if cn.get(g.group) == "head")
    if w > 0.3:
        hv.add([v.index], 1.0, "REPLACE")
sw.vertex_group = "_headonly"
bpy.context.view_layer.objects.active = cloth
bpy.ops.object.modifier_move_to_index(modifier="fit", index=0)
bpy.ops.object.modifier_apply(modifier="fit")
_hg = cloth.vertex_groups.get("_headonly")
if _hg:
    cloth.vertex_groups.remove(_hg)
bpy.data.objects.remove(headobj)

# recolour the cloth atlas, tile by tile, keeping the weave detail
cimg = next(n.image for n in cloth.data.materials[0].node_tree.nodes if n.type == "TEX_IMAGE")
cpath = os.path.join(WORK, "old_cloth.png")
cimg.filepath_raw = cpath
cimg.file_format = "PNG"
cimg.save()
A = cv2.cvtColor(cv2.imread(cpath), cv2.COLOR_BGR2RGB).astype(np.float32) / 255
T4 = A.shape[0] // 4
PAL = {  # (col,row): new colour (linear-ish sRGB 0..1)
    (0, 1): (0.80, 0.74, 0.62), (1, 1): (0.80, 0.74, 0.62), (0, 3): (0.82, 0.76, 0.64),  # tunic: undyed cream
    (2, 1): (0.2, 0.24, 0.33),  # neckline: faded indigo
    (2, 2): (0.55, 0.45, 0.33), (3, 2): (0.55, 0.45, 0.33),  # trousers: sand
    (3, 3): (0.44, 0.23, 0.15),  # shoulder mantle: madder rust
    (0, 2): (0.2, 0.24, 0.33), (1, 2): (0.23, 0.27, 0.36), (1, 3): (0.2, 0.24, 0.33), (2, 3): (0.18, 0.22, 0.31),  # wrap: faded indigo
}
for (cx, cy), col in PAL.items():
    t = A[cy * T4:(cy + 1) * T4, cx * T4:(cx + 1) * T4]
    lum = t.mean(axis=2)
    mask = lum > 0.02
    if not mask.any():
        continue
    rel = lum / max(1e-3, float(lum[mask].mean()))
    rel = 1 + (rel - 1) * 0.9
    nt = np.array(col, np.float32)[None, None, :] * rel[..., None]
    t[mask] = np.clip(nt[mask], 0, 1)
cv2.imwrite(os.path.join(WORK, "sami_v2_cloth.png"), cv2.cvtColor((A * 255).astype(np.uint8), cv2.COLOR_RGB2BGR))
cloth.data.materials[0] = textured("Sami_cloth", os.path.join(WORK, "sami_v2_cloth.png"), 0.9)

# ── assemble ────────────────────────────────────────────────────────────────────────────────
old_mesh = old_body.data
bpy.data.objects.remove(old_body)
bpy.data.meshes.remove(old_mesh)
for o in (rig,) + tuple(c for c in list(rig.children) if c not in (h, eyes)):
    if o.name in bpy.data.objects:
        bpy.data.objects.remove(o)
bpy.context.view_layer.update()
for o in (h, eyes):
    o.parent = sami
    o.matrix_parent_inverse = sami.matrix_world.inverted()
    for m in list(o.modifiers):
        o.modifiers.remove(m)
    md = o.modifiers.new("Armature", "ARMATURE")
    md.object = sami
    o.data.shade_smooth()
h.name = h.data.name = "Sami_body"
eyes.name = eyes.data.name = "Sami_eyes"
for a in bpy.data.actions:
    a.use_fake_user = True
if sami.animation_data:
    sami.animation_data.action = None
for pb in sami.pose.bones:
    pb.matrix_basis.identity()
for o in [o for o in bpy.data.objects if o.name.startswith("Icosphere")]:
    bpy.data.objects.remove(o)
print("meshes", [(o.name, len(o.data.vertices)) for o in bpy.data.objects if o.type == "MESH"])
bpy.ops.export_scene.gltf(filepath=OUT, export_format="GLB", export_animations=True, export_animation_mode="ACTIONS",
                          export_skins=True, export_yup=True, export_image_format="JPEG", export_jpeg_quality=88,
                          export_force_sampling=True, export_optimize_animation_size=True)
print("WROTE", OUT, os.path.getsize(OUT))
