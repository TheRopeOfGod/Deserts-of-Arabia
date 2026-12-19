# Rebuild a villager body with a MakeHuman (MPFB2, CC0) human on the existing villager skeleton.
#
# Usage (Blender 4.2+ or the `bpy` wheel, MPFB2 installed as extension bl_ext.user_default.mpfb):
#   python build_makehuman_villagers.py -- <male|female> <in villager.glb> <out villager.glb> <makehuman data dir>
#
# What it does
#   1. Imports the current villager (Universal Animation Library skeleton + generated garments).
#   2. Creates a MakeHuman human with MPFB2 (realistic adult, Middle-Eastern-leaning macros), its
#      "game_engine" skeleton (same Unreal-style bone names as the villager skeleton) and low-poly eyes.
#   3. Re-poses the MakeHuman mesh into the villager skeleton's rest pose and proportions, bone by bone
#      (linear blend of per-bone frame maps), so its own skin weights drive the villager skeleton directly
#      and every existing animation clip keeps working.
#   4. Splits the body into the regions the game hides under clothing (body_head, body_torso, ...).
#   5. Paints skin detail as vertex colours (lips, brows, lids, nails, stubble) so the game's per-person
#      skin tint still applies, re-fits the beard, replaces the old body/eyes/brows and exports a .glb.
import bpy, bmesh, sys, importlib, addon_utils, math, os
import numpy as np
from mathutils import Vector, Matrix

argv = sys.argv[sys.argv.index("--") + 1:]
GENDER, SRC, OUT, MHDATA = argv[0], argv[1], argv[2], argv[3]
MALE = GENDER == "male"

bpy.ops.wm.read_factory_settings(use_empty=True)
addon_utils.enable("bl_ext.user_default.mpfb", default_set=True)


def imp(p, k):
    for m in list(sys.modules):
        if m.endswith(p):
            return getattr(importlib.import_module(m), k)


HS = imp("mpfb.services.humanservice", "HumanService")
HOP = imp("mpfb.entities.objectproperties", "HumanObjectProperties")
TS = imp("mpfb.services.targetservice", "TargetService")

# ── 1. the current villager ─────────────────────────────────────────────────────────────────
bpy.ops.import_scene.gltf(filepath=SRC)
ual = next(o for o in bpy.data.objects if o.type == "ARMATURE")
old_body = [o for o in bpy.data.objects if o.type == "MESH" and (o.name.startswith("body_") or o.name in ("Eyes", "Eyebrows"))]
skin_mat_name = old_body[0].data.materials[0].name  # MI_Superhero_Male / _Female: the game tints this by name
for o in [o for o in bpy.data.objects if o.name.startswith("Icosphere")]:
    bpy.data.objects.remove(o)

# ── 2. the MakeHuman human ──────────────────────────────────────────────────────────────────
h = HS.create_human(mask_helpers=False, detailed_helpers=True, extra_vertex_groups=True, feet_on_ground=True)
macros = dict(gender=1.0 if MALE else 0.0, age=0.5, muscle=0.58 if MALE else 0.5, weight=0.5,
              height=0.55 if MALE else 0.5, proportions=0.6, caucasian=0.72, african=0.2, asian=0.08)
for k, v in macros.items():
    HOP.set_value(k, v, entity_reference=h)
TS.reapply_macro_details(h)
vg_members = {}  # joint markers vanish once the rig's weights are imported, so read them now
for v in h.data.vertices:
    for g in v.groups:
        vg_members.setdefault(h.vertex_groups[g.group].name, []).append(v.index)
rig = HS.add_builtin_rig(h, "game_engine")
eyes = HS.add_mhclo_asset(os.path.join(MHDATA, "eyes/low-poly/low-poly.mhclo"), h, asset_type="Eyes", subdiv_levels=0)
bpy.context.view_layer.update()
dg = bpy.context.evaluated_depsgraph_get()


def baked_world(o):
    """Evaluated (targets applied, rest pose) vertex positions in world space."""
    ev = o.evaluated_get(dg)
    m = ev.to_mesh()
    co = np.array([o.matrix_world @ v.co for v in m.vertices])
    ev.to_mesh_clear()
    return co


body_co = baked_world(h)
eye_co = baked_world(eyes)
assert len(body_co) == len(h.data.vertices), "unexpected topology modifier on the basemesh"

# frames: origin at the bone head, y along the bone, x/z from a stable world reference (same rule for both rigs)
FWD, UP = Vector((0, -1, 0)), Vector((0, 0, 1))


def frames(arm, rename=lambda n: n):
    out = {}
    for b in arm.data.bones:
        hd = arm.matrix_world @ b.head_local
        tl = arm.matrix_world @ b.tail_local
        y = (tl - hd).normalized()
        ref = FWD if abs(y.dot(FWD)) < 0.8 else UP
        z = (ref - y * ref.dot(y)).normalized()
        x = y.cross(z)
        M = Matrix((x, y, z)).transposed().to_4x4()
        M.translation = hd
        out[rename(b.name)] = (M, (tl - hd).length)
    return out


REN = {"head": "Head", "Root": "root"}
# MPFB does not refit the rig to the finished (macro-modified, grounded) body here, so take MakeHuman's own
# joint markers (the "joint-*" cube vertex groups) from the evaluated body, as the rig definition says.
import json
RIGDEF = json.load(open(os.path.join(os.path.dirname(sys.modules[next(m for m in sys.modules if m.endswith(".mpfb"))].__file__),
                                     "data", "rigs", "standard", "rig.game_engine.json")))
fallback_off = None


def joint(spec):
    global fallback_off
    if spec.get("strategy") == "CUBE" and spec.get("cube_name") in vg_members:
        p = Vector(body_co[vg_members[spec["cube_name"]]].mean(axis=0))
        return p
    return Vector(spec["default_position"]) + (fallback_off or Vector())


p_cube = joint(RIGDEF["pelvis"]["head"])
fallback_off = p_cube - Vector(RIGDEF["pelvis"]["head"]["default_position"])


def frames_from_def(rename):
    out = {}
    for n, d in RIGDEF.items():
        if not isinstance(d, dict) or "head" not in d:
            continue
        hd, tl = joint(d["head"]), joint(d["tail"])
        y = (tl - hd).normalized()
        ref = FWD if abs(y.dot(FWD)) < 0.8 else UP
        z = (ref - y * ref.dot(y)).normalized()
        x = y.cross(z)
        M = Matrix((x, y, z)).transposed().to_4x4()
        M.translation = hd
        out[rename(n)] = (M, (tl - hd).length)
    return out


F_mh = frames_from_def(lambda n: REN.get(n, n))
F_ual = frames(ual)
UNIFORM = ("Head", "hand_", "foot_", "ball_", "_03_")  # ends of chains: keep MakeHuman's own proportions
hgt = (F_ual["Head"][0].translation.z - F_ual["foot_l"][0].translation.z) / (F_mh["Head"][0].translation.z - F_mh["foot_l"][0].translation.z)
T = {}
# Torso, neck and head move as one piece (the two skeletons space their spine joints very differently,
# but pelvis, neck and head agree within a few cm); limbs are re-aimed into the T pose and stretched a
# little so elbows, wrists, knees and ankles sit on the villager skeleton's joints.
TORSO = ("root", "pelvis", "spine_01", "spine_02", "spine_03", "neck_01", "Head")
d = sum(((F_ual[n][0].translation - F_mh[n][0].translation * hgt) for n in ("pelvis", "neck_01", "Head")), Vector()) / 3
Mt = Matrix.Translation(d) @ Matrix.Diagonal((hgt, hgt, hgt, 1))
for n, (Mm, lm) in F_mh.items():
    if n not in F_ual:
        continue
    if n in TORSO:
        T[n] = np.array(Mt)
        continue
    Mu, lu = F_ual[n]
    if n.startswith("clavicle"):  # re-aim only; stays attached to the torso
        Mu = Mu.copy()
        Mu.translation = Mt @ Mm.translation
    r = lu / lm if lm > 1e-4 else hgt
    limb = any(k in n for k in ("thigh", "calf", "upperarm", "lowerarm"))
    S = Matrix.Diagonal((hgt, min(max(r, 0.85), 1.15) if limb else hgt, hgt, 1))
    T[n] = np.array(Mu @ S @ Mm.inverted())

# per-vertex weights over mapped bones
gi = {g.index: REN.get(g.name, g.name) for g in h.vertex_groups}


def remap(co, obj, fixed=None):
    out = np.zeros_like(co)
    for i, v in enumerate(obj.data.vertices):
        acc, ws = np.zeros(3), 0.0
        groups = [(fixed, 1.0)] if fixed else [(gi_o[g.group], g.weight) for g in v.groups if gi_o.get(g.group) in T]
        for n, w in groups:
            if w <= 0:
                continue
            acc += w * (T[n] @ np.append(co[i], 1.0))[:3]
            ws += w
        out[i] = acc / ws if ws > 0 else co[i]
    return out


gi_o = gi
new_co = remap(body_co, h)
eye_new = remap(eye_co, eyes, fixed="Head")

# ── 3. turn the basemesh into the game body ─────────────────────────────────────────────────
for m in list(h.modifiers):
    h.modifiers.remove(m)
if h.data.shape_keys:
    h.shape_key_clear()
inv_h = h.matrix_world.inverted()
for i, v in enumerate(h.data.vertices):
    v.co = inv_h @ Vector(new_co[i])
# keep only real skin (drop helpers, joint cubes)
body_idx = h.vertex_groups["body"].index
bm = bmesh.new()
bm.from_mesh(h.data)
dl = bm.verts.layers.deform.active
bmesh.ops.delete(bm, geom=[v for v in bm.verts if body_idx not in v[dl]], context="VERTS")
bm.to_mesh(h.data)
bm.free()
for g in list(h.vertex_groups):
    if g.name in REN:
        g.name = REN[g.name]
keep = set(T)
for g in list(h.vertex_groups):
    if g.name not in keep and g.name not in ("joint-l-eye", "joint-r-eye", "joint-mouth", "joint-neck", "joint-head"):
        h.vertex_groups.remove(g)

# ── 4. skin detail as vertex colours ────────────────────────────────────────────────────────
TEX = os.path.join(os.path.dirname(sys.modules[next(m for m in sys.modules if m.endswith(".mpfb"))].__file__), "data", "textures")


def mask(name):
    img = bpy.data.images.load(os.path.join(TEX, f"mpfb_{name}.jpg"))
    w, hh = img.size
    px = np.array(img.pixels[:]).reshape(hh, w, img.channels)[..., 0]
    return px, w, hh


me = h.data
uv = me.uv_layers.active.data
vuv = np.zeros((len(me.vertices), 2))
for poly in me.polygons:
    for li in poly.loop_indices:
        vuv[me.loops[li].vertex_index] = uv[li].uv


def sample(m):
    px, w, hh = m
    x = np.clip((vuv[:, 0] * (w - 1)).astype(int), 0, w - 1)
    y = np.clip((vuv[:, 1] * (hh - 1)).astype(int), 0, hh - 1)
    return px[y, x]


wco = np.array([h.matrix_world @ v.co for v in me.vertices])


def centroid(gname):  # joint marker, mapped through the same re-pose as the body (Head bone)
    if gname not in vg_members:
        return None
    p = body_co[vg_members[gname]].mean(axis=0)
    return (T["Head"] @ np.append(p, 1.0))[:3]


le, re_, mouth, neck = centroid("joint-l-eye"), centroid("joint-r-eye"), centroid("joint-mouth"), centroid("joint-neck")
# rasterize a world-position map in UV space so brows/stubble can be painted at texture resolution
import cv2
RES = 1024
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
    if not ins.any():
        continue
    pos = l1[..., None] * ps[0] + l2[..., None] * ps[1] + l3[..., None] * ps[2]
    sub = P[y0:y1 + 1, x0:x1 + 1]
    sub[ins] = pos[ins]
    C[y0:y1 + 1, x0:x1 + 1][ins] = 255


def mtex(name):
    im = cv2.imread(os.path.join(TEX, f"mpfb_{name}.jpg"), cv2.IMREAD_GRAYSCALE)
    return cv2.resize(im, (RES, RES), interpolation=cv2.INTER_AREA).astype(np.float32) / 255 if im is not None else np.zeros((RES, RES), np.float32)


rng = np.random.default_rng(7 if MALE else 11)
X, Y, Z = P[..., 0], P[..., 1], P[..., 2]
base = np.array([0.66, 0.58, 0.53], np.float32)  # neutral; the game multiplies by each person's skin tone
noise = cv2.GaussianBlur(rng.normal(0, 1, (RES, RES)).astype(np.float32), (0, 0), 1.2) * 0.035 \
    + cv2.GaussianBlur(rng.normal(0, 1, (RES, RES)).astype(np.float32), (0, 0), 9) * 0.05
img = np.tile(base, (RES, RES, 1)) * (1 + noise[..., None])


def mix(img, w, colr):
    w = np.clip(w, 0, 1)[..., None]
    return img * (1 - w) + np.array(colr, np.float32) * w


front = Y < (le[1] + 0.02 if le is not None else 0)
img = mix(img, mtex("lips") * 0.6, (0.58, 0.36, 0.34))
img = img * (1 - 0.16 * mtex("eyelids"))[..., None]
img = mix(img, np.maximum(mtex("fingernails"), mtex("toenails")) * 0.55, (0.8, 0.7, 0.66))
img = img * (1 - 0.12 * mtex("ears"))[..., None] + np.array([0.06, 0.0, 0.0]) * mtex("ears")[..., None]
if le is not None:
    # a little warmth on cheeks and nose
    for cx in (le[0] * 1.6, re_[0] * 1.6):
        w = np.exp(-(((X - cx) ** 2) + ((Z - (le[2] - 0.035)) ** 2)) / (2 * 0.018 ** 2)) * front * 0.18
        img = mix(img, w, (0.72, 0.45, 0.42))
    strokes = cv2.GaussianBlur(rng.random((RES, RES)).astype(np.float32), (0, 0), 0.6)
    strokes = cv2.filter2D(strokes, -1, np.ones((1, 7), np.float32) / 7)  # short hair-like streaks
    for e in (le, re_):  # brows: an arched band above each eye
        dx = (X - e[0]) * np.sign(e[0])
        arch = 0.0165 + 0.004 * np.exp(-((dx - 0.004) / 0.013) ** 2) - 0.003 * (dx / 0.03) ** 2
        dz = Z - e[2] - arch
        thick = 0.0062 if MALE else 0.0045
        w = np.clip(1 - np.abs(dz) / thick, 0, 1) * np.clip(1 - np.abs(dx - 0.002) / 0.03, 0, 1) ** 0.5 * front
        w = w * (0.55 + 0.6 * strokes)
        img = mix(img, w * 0.92, (0.09, 0.07, 0.055) if MALE else (0.12, 0.09, 0.07))
if MALE and mouth is not None and neck is not None:  # shadow of a trimmed beard
    jaw = (Z < mouth[2] + 0.014) & (Z > neck[2] + 0.02) & front & (np.abs(X) < 0.058 - np.clip(Z - mouth[2], 0, None) * 1.2)
    soft = cv2.GaussianBlur(jaw.astype(np.float32), (0, 0), 6)
    soft *= (1 - mtex("lips"))
    grain = 0.75 + 0.5 * rng.random((RES, RES)).astype(np.float32)
    img = mix(img, soft * 0.3 * grain, (0.22, 0.2, 0.19))
img = np.clip(img, 0, 1)
# grow the islands so mip-mapping never pulls in the empty background
filled = (C > 0)
out8 = (img * 255).astype(np.uint8)
for _ in range(12):
    dil = cv2.dilate(out8, np.ones((3, 3), np.uint8))
    out8[~filled] = dil[~filled]
    filled = cv2.dilate(filled.astype(np.uint8), np.ones((3, 3), np.uint8)) > 0
tex_path = os.path.join(os.path.dirname(OUT), f"skin_{GENDER}.png")
cv2.imwrite(tex_path, cv2.cvtColor(out8, cv2.COLOR_RGB2BGR))

mat = bpy.data.materials.new(skin_mat_name + "_mh")
mat.use_nodes = True
nt = mat.node_tree
bsdf = nt.nodes["Principled BSDF"]
tnode = nt.nodes.new("ShaderNodeTexImage")
tnode.image = bpy.data.images.load(tex_path)
nt.links.new(tnode.outputs["Color"], bsdf.inputs["Base Color"])
bsdf.inputs["Roughness"].default_value = 0.6
me.materials.clear()
me.materials.append(mat)
for g in [g for g in h.vertex_groups if g.name.startswith("joint-")]:
    h.vertex_groups.remove(g)

# ── 5. regions the game hides under clothes ─────────────────────────────────────────────────
REGION = {"Head": "head", "neck_01": "neck", "pelvis": "torso", "spine_01": "torso", "spine_02": "torso", "spine_03": "torso",
          "clavicle": "torso", "upperarm": "upperarm", "lowerarm": "forearm", "hand": "hand", "thumb": "hand", "index": "hand",
          "middle": "hand", "ring": "hand", "pinky": "hand", "thigh": "thigh", "calf": "calf", "foot": "foot", "ball": "foot"}


def region_of(bname):
    for k, r in REGION.items():
        if bname == k or bname.startswith(k + "_") or bname.startswith(k):
            return r
    return "torso"


gname = {g.index: g.name for g in h.vertex_groups}
vreg = []
for v in me.vertices:
    best = max(v.groups, key=lambda g: g.weight, default=None)
    vreg.append(region_of(gname[best.group]) if best else "torso")
# pelvis/hip skin under thighs belongs to the torso piece except where the thigh dominates
parts = {}
for p in me.polygons:
    rs = [vreg[i] for i in p.vertices]
    r = max(set(rs), key=rs.count)
    parts.setdefault(r, []).append(p.index)

h.parent = None
h.matrix_world = Matrix()  # vertices are already world-placed via inv_h; recompute below
for i, v in enumerate(me.vertices):
    v.co = Vector(wco[i])
objs = []
for r, faces in parts.items():
    o = h.copy()
    o.data = h.data.copy()
    bpy.context.scene.collection.objects.link(o)
    bm = bmesh.new()
    bm.from_mesh(o.data)
    keepf = set(faces)
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.index not in keepf], context="FACES")
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context="VERTS")
    bm.to_mesh(o.data)
    bm.free()
    o.name = o.data.name = f"body_{r}"
    objs.append(o)
for o in [h, rig] + [c for c in rig.children if c not in objs and c != eyes]:
    if o.name in bpy.data.objects:
        bpy.data.objects.remove(o)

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
eg = eyes.vertex_groups.new(name="Head")
eg.add(list(range(len(eyes.data.vertices))), 1.0, "REPLACE")
emat = bpy.data.materials.new("MI_Eyes_mh")
emat.use_nodes = True
tex = emat.node_tree.nodes.new("ShaderNodeTexImage")
tex.image = bpy.data.images.load(os.path.join(MHDATA, "eyes/materials/brown_eye.png"))
emat.node_tree.links.new(tex.outputs["Color"], emat.node_tree.nodes["Principled BSDF"].inputs["Base Color"])
emat.node_tree.nodes["Principled BSDF"].inputs["Roughness"].default_value = 0.15
eyes.data.materials.clear()
eyes.data.materials.append(emat)
eyes.name = eyes.data.name = "Eyes_mh"
objs.append(eyes)

# ── head garments: refit from the old skull to the MakeHuman skull ──────────────────────────
def world_verts(o):
    return np.array([o.matrix_world @ v.co for v in o.data.vertices])


old_head = world_verts(bpy.data.objects["body_head"]) if "body_head" in bpy.data.objects else None
old_eyes = next((world_verts(o) for o in old_body if o.name == "Eyes"), None)
new_head = wco[np.array([vreg[i] == "head" for i in range(len(wco))])]
if old_head is not None and old_eyes is not None and le is not None:
    oc = old_eyes.mean(0)
    nc = (np.array(le) + np.array(re_)) / 2
    os_ = old_head[old_head[:, 2] > oc[2]]
    ns_ = new_head[new_head[:, 2] > nc[2]]
    sc_ = np.array([np.ptp(ns_[:, 0]) / np.ptp(os_[:, 0]), np.ptp(ns_[:, 1]) / np.ptp(os_[:, 1]),
                    (ns_[:, 2].max() - nc[2]) / (os_[:, 2].max() - oc[2])])
    print("skull fit scale", sc_.round(3), "shift", (nc - oc).round(3))
    for gname in ("turban", "skullcap", "scarf", "mantle"):
        g = bpy.data.objects.get(gname)
        if not g:
            continue
        hv = g.vertex_groups.get("Head")
        mw, mwi = g.matrix_world, g.matrix_world.inverted()
        for v in g.data.vertices:
            w = next((x.weight for x in v.groups if hv and x.group == hv.index), 0.0)
            nw = next((x.weight for x in v.groups if g.vertex_groups[x.group].name == "neck_01"), 0.0)
            w = min(1.0, w + 0.5 * nw)
            if w <= 0:
                continue
            p = np.array(mw @ v.co)
            q = nc + (p - oc) * sc_ * 1.02
            if gname in ("turban", "skullcap"):
                q[2] += 0.012
            v.co = mwi @ Vector(p + w * (q - p))

# old body out, new body in (bound to the villager skeleton)
for o in old_body:
    bpy.data.objects.remove(o)
for o in objs:
    if "Eyes" not in o.name:
        o.name = o.data.name = o.name.split(".")[0]
    o.parent = ual
    o.matrix_parent_inverse = ual.matrix_world.inverted()
    for m in list(o.modifiers):
        o.modifiers.remove(m)
    md = o.modifiers.new("Armature", "ARMATURE")
    md.object = ual
    o.data.shade_smooth() if hasattr(o.data, "shade_smooth") else None

# beard: the original beard, mapped from the old jaw to the new jaw, then pushed out wherever it dips into the skin
beard = bpy.data.objects.get("beard")
head = bpy.data.objects.get("body_head")
if beard and head and old_head is not None and old_eyes is not None and le is not None:
    oc = old_eyes.mean(0)
    nc = (np.array(le) + np.array(re_)) / 2
    oj = old_head[old_head[:, 2] < oc[2]]
    nj = new_head[new_head[:, 2] < nc[2]]
    fs = np.array([np.ptp(nj[:, 0]) / np.ptp(oj[:, 0]), 1.0, (nc[2] - nj[:, 2].min()) / (oc[2] - oj[:, 2].min())])
    of = np.array([0, oj[:, 1].min(), 0])
    nf = np.array([0, nj[:, 1].min(), 0])
    print("beard fit", fs.round(3))
    mw, mwi = beard.matrix_world, beard.matrix_world.inverted()
    for v in beard.data.vertices:
        p = np.array(mw @ v.co)
        q = nc + (p - oc) * fs
        q[1] = nf[1] + (p[1] - of[1]) * fs[0]
        v.co = mwi @ Vector(q)
    sw = beard.modifiers.new("fit", "SHRINKWRAP")
    sw.target = head
    sw.wrap_method = "NEAREST_SURFACEPOINT"
    sw.wrap_mode = "OUTSIDE"
    sw.offset = 0.0025
    bpy.context.view_layer.objects.active = beard
    bpy.ops.object.modifier_move_to_index(modifier="fit", index=0)
    bpy.ops.object.modifier_apply(modifier="fit")

eyes.name = eyes.data.name = "Eyes"
for mat_ in list(bpy.data.materials):
    if mat_.name in (skin_mat_name, "MI_Eyes"):
        bpy.data.materials.remove(mat_)
mat.name = skin_mat_name
emat.name = "MI_Eyes"
for o in bpy.data.objects:
    if o.type == "MESH":
        print("OUT", o.name, len(o.data.vertices))
bpy.ops.export_scene.gltf(filepath=OUT, export_format="GLB", export_animations=False, export_skins=True,
                          export_yup=True, export_image_format="JPEG", export_jpeg_quality=88)
print("WROTE", OUT, os.path.getsize(OUT))
