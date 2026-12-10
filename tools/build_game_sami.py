"""Game-ready export of the accepted Sami (Traveller Wrap) — no design changes.

Source: production/02_Characters/Sami_Traveller_Wrap/Sami.blend (unmodified; this script works on a copy)
Output: Sami_game.blend + Sami_game.glb
 - LOD0 ≤ 24k triangles: collapse-decimation per part, face/neck/hands protected by weight
 - 3 materials: body (skin, eyes, beard), cloth (wrap layers, tunic, trousers, mantle), gear (leather, cord, soles)
   each baked (Cycles, diffuse colour) into one 2048² sRGB atlas on a new UV map
 - sockets hand_R, hip_L, flask_R, saddle_seat as empties parented to bones
Usage: bpy python build_game_sami.py -- <src.blend> <out_dir> [--no-bake]
"""
import bpy, bmesh, sys, os, math, json
from mathutils import Vector

argv = sys.argv[sys.argv.index('--') + 1:]
SRC, OUT = argv[0], argv[1]
BAKE = '--no-bake' not in argv
os.makedirs(OUT, exist_ok=True)
bpy.ops.wm.open_mainfile(filepath=SRC)
scene = bpy.context.scene
arm = bpy.data.objects['Sami']
report = {'source_tris': 0, 'parts': {}}

def tris(o):
    return sum(len(p.vertices) - 2 for p in o.data.polygons)

meshes = [o for o in bpy.data.objects if o.type == 'MESH']
report['source_tris'] = sum(tris(o) for o in meshes)

GROUP = {}
for o in meshes:
    n = o.name
    if n.startswith(('Sami human skin', 'Sami | full cropped beard', 'Eyeball', 'Iris', 'Pupil')):
        GROUP[n] = 'body'
    elif n.startswith(('Bias wrap', 'Gathered crown', 'Nape and shoulder', 'Temple tuck', 'Continuous tunic', 'Loose trousers', 'Split tunic', 'Tunic neckline', 'Woven shoulder mantle')):
        GROUP[n] = 'cloth'
    else:
        GROUP[n] = 'gear'

RATIO = {
    'Sami human skin': 0.42, 'Sami | full cropped beard': 0.18,
    'Bias wrap with woven selvedge': 0.25, 'Gathered crown': 0.25, 'Nape and shoulder drape': 0.25, 'Temple tuck': 0.35,
    'Continuous tunic and sleeves': 0.65, 'Woven shoulder mantle': 0.8,
    'Eyeball L': 0.2, 'Eyeball R': 0.2, 'Iris L': 0.2, 'Iris R': 0.2, 'Pupil L': 0.2, 'Pupil R': 0.2,
}
DEFAULT_RATIO = 0.8

# Protect the face/neck/hands on the skin: weight from existing deform groups.
skin = bpy.data.objects['Sami human skin']
prot = skin.vertex_groups.new(name='_protect')
keys = ('head', 'jaw', 'neck', 'eye', 'oris', 'levator', 'special', 'temporalis', 'risorius', 'oculi', 'orbicularis', 'tongue', 'wrist', 'finger', 'metacarpal')
def safe_name(g):
    try:
        return g.name
    except UnicodeDecodeError:
        return ''  # one group name in the source is not valid UTF-8; it is not a face group
gidx = {g.index: safe_name(g) for g in skin.vertex_groups}
for v in skin.data.vertices:
    w = sum(g.weight for g in v.groups if any(k in gidx.get(g.group, '') for k in keys))
    if w > 0.05:
        prot.add([v.index], min(1.0, w * 1.5), 'REPLACE')

bpy.ops.object.select_all(action='DESELECT')
mesh_names = [o.name for o in meshes]
for name in mesh_names:
    o = bpy.data.objects[name]
    ratio = RATIO.get(name, DEFAULT_RATIO)
    before = tris(o)
    if ratio < 0.999:
        m = o.modifiers.new('decimate', 'DECIMATE')
        m.decimate_type = 'COLLAPSE'
        m.ratio = ratio
        m.use_collapse_triangulate = True
        if name == 'Sami human skin':
            m.vertex_group = '_protect'
            m.invert_vertex_group = False  # weighted (face/hands) vertices are decimated least
            m.vertex_group_factor = 1.0
        bpy.context.view_layer.objects.active = o
        o.select_set(True)
        bpy.ops.object.modifier_move_to_index(modifier='decimate', index=0)
        bpy.ops.object.modifier_apply(modifier='decimate')
        o = bpy.data.objects[name]
        o.select_set(False)
    report['parts'][name] = {'group': GROUP[name], 'before': before, 'after': tris(bpy.data.objects[name])}
skin = bpy.data.objects['Sami human skin']
prot = skin.vertex_groups['_protect']
meshes = [bpy.data.objects[n] for n in mesh_names]
print('DECIMATED', {k: (v['before'], v['after']) for k, v in report['parts'].items()})
skin.vertex_groups.remove(prot)

# UV prep: original layer → 'Orig' (wrapped into 0..1), new 'Atlas' layer packed per part into group tiles.
for o in meshes:
    me = o.data
    src = me.uv_layers.active or (me.uv_layers[0] if len(me.uv_layers) else me.uv_layers.new(name='Orig'))
    src.name = 'Orig'
    for l in src.data:
        u, v = l.uv
        l.uv = (u - math.floor(u) if u > 1.0001 or u < -0.0001 else u, v - math.floor(v) if v > 1.0001 or v < -0.0001 else v)
    while len(me.uv_layers) > 1:
        for uvl in list(me.uv_layers):
            if uvl.name != 'Orig':
                me.uv_layers.remove(uvl)
                break
    at = me.uv_layers.new(name='Atlas')
    me.uv_layers['Orig'].active_render = True

def layout(group):
    parts = [bpy.data.objects[n] for n in mesh_names if GROUP[n] == group]
    tiles = {}
    if group == 'body':
        # skin gets 3/4 of the sheet; the rest share the right/top strips
        tiles['Sami human skin'] = (0.0, 0.0, 0.75, 0.75)
        others = [o for o in parts if o.name != 'Sami human skin']
        slots = [(0.75, 0.0), (0.75, 0.25), (0.75, 0.5), (0.0, 0.75), (0.25, 0.75), (0.5, 0.75), (0.75, 0.75)]
        for o, (x, y) in zip(others, slots):
            tiles[o.name] = (x, y, 0.25, 0.25)
    else:
        # importance-weighted grid: big textured parts first, 3×3 or 4×4
        parts.sort(key=lambda o: -len(o.data.polygons))
        n = 3 if len(parts) <= 9 else 4
        for i, o in enumerate(parts):
            tiles[o.name] = ((i % n) / n, (i // n) / n, 1 / n, 1 / n)
    return tiles

PAD = 6 / 2048
for group in ('body', 'cloth', 'gear'):
    for name, (x, y, w, h) in layout(group).items():
        o = bpy.data.objects[name]
        me = o.data
        src, dst = me.uv_layers['Orig'], me.uv_layers['Atlas']
        for i, l in enumerate(src.data):
            u, v = l.uv
            dst.data[i].uv = (x + PAD + min(max(u, 0), 1) * (w - 2 * PAD), y + PAD + min(max(v, 0), 1) * (h - 2 * PAD))
        report['parts'][name]['tile'] = [round(x, 3), round(y, 3), round(w, 3), round(h, 3)]

# Explicit UV map on every image texture so baking samples the original layout.
for mat in bpy.data.materials:
    if not mat.node_tree:
        continue
    nt = mat.node_tree
    for n in list(nt.nodes):
        if n.type == 'TEX_IMAGE' and not n.inputs['Vector'].is_linked:
            uvn = nt.nodes.new('ShaderNodeUVMap')
            uvn.uv_map = 'Orig'
            nt.links.new(uvn.outputs['UV'], n.inputs['Vector'])

def bbox_centre(o):
    pts = [o.matrix_world @ v.co for v in o.data.vertices]
    mn = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
    mx = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
    return (mn + mx) * 0.5
CENTRES = {n: bbox_centre(bpy.data.objects[n]) for n in ('Messenger satchel', 'Waterskin')}

def join(group):
    objs = [bpy.data.objects[n] for n in mesh_names if GROUP[n] == group]
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.join()
    j = bpy.context.view_layer.objects.active
    j.name = f'Sami_{group}'
    j.data.name = f'Sami_{group}'
    # single armature modifier pointing at the rig
    mods = [m for m in j.modifiers if m.type == 'ARMATURE']
    for m in mods[1:]:
        j.modifiers.remove(m)
    mods[0].object = arm
    mods[0].name = 'Armature'
    return j

joined = {g: join(g) for g in ('body', 'cloth', 'gear')}

scene.render.engine = 'CYCLES'
scene.cycles.device = 'CPU'
scene.cycles.samples = 4
scene.render.bake.use_pass_direct = False
scene.render.bake.use_pass_indirect = False
scene.render.bake.use_pass_color = True
scene.render.bake.margin = 6

ROUGH = {'body': 0.7, 'cloth': 0.92, 'gear': 0.8}
for g, o in joined.items():
    img = bpy.data.images.new(f'Sami_{g}_atlas', 2048, 2048, alpha=False)
    img.colorspace_settings.name = 'sRGB'
    me = o.data
    me.uv_layers.active = me.uv_layers['Atlas']
    me.uv_layers['Orig'].active_render = True
    for mat in me.materials:
        nt = mat.node_tree
        t = nt.nodes.new('ShaderNodeTexImage')
        t.image = img
        nt.nodes.active = t
    if BAKE:
        bpy.ops.object.select_all(action='DESELECT')
        o.select_set(True)
        bpy.context.view_layer.objects.active = o
        bpy.ops.object.bake(type='DIFFUSE', use_clear=True, margin=6)
        img.filepath_raw = os.path.join(OUT, f'Sami_{g}_atlas.png')
        img.file_format = 'PNG'
        img.save()
    # replace all materials with one atlas material
    newm = bpy.data.materials.new(f'Sami_{g}')
    newm.use_nodes = True
    nt = newm.node_tree
    bsdf = nt.nodes['Principled BSDF']
    tex = nt.nodes.new('ShaderNodeTexImage')
    tex.image = img
    uvn = nt.nodes.new('ShaderNodeUVMap')
    uvn.uv_map = 'Atlas'
    nt.links.new(uvn.outputs['UV'], tex.inputs['Vector'])
    nt.links.new(tex.outputs['Color'], bsdf.inputs['Base Color'])
    bsdf.inputs['Roughness'].default_value = ROUGH[g]
    bsdf.inputs['Metallic'].default_value = 0.0
    me.materials.clear()
    me.materials.append(newm)
    for p in me.polygons:
        p.material_index = 0
    me.uv_layers.remove(me.uv_layers['Orig'])
    me.uv_layers['Atlas'].active = True
    me.uv_layers['Atlas'].active_render = True

# ── sockets ──
def bone_head(name):
    return arm.matrix_world @ arm.data.bones[name].head_local
def bone_tail(name):
    return arm.matrix_world @ arm.data.bones[name].tail_local

def add_socket(name, bone, loc):
    e = bpy.data.objects.new(name, None)
    e.empty_display_type = 'ARROWS'
    e.empty_display_size = 0.05
    scene.collection.objects.link(e)
    e.parent = arm
    e.parent_type = 'BONE'
    e.parent_bone = bone
    bpy.context.view_layer.update()
    e.matrix_world.translation = loc
    return e

palm = (bone_head('wrist.R') + bone_head('finger3-1.R')) * 0.5
report['sockets'] = {}
satchel = CENTRES['Messenger satchel']
flask = CENTRES['Waterskin']
seat = (bone_head('upperleg01.L') + bone_head('upperleg01.R')) * 0.5
seat_world = Vector((0.0, seat.y, seat.z - 0.06))  # Blender Z-up: lower the seat point under the pelvis
for nm, bone, loc in (('hand_R', 'wrist.R', palm), ('hip_L', 'root', satchel), ('flask_R', 'root', flask), ('saddle_seat', 'root', seat_world)):
    add_socket(nm, bone, loc)
    report['sockets'][nm] = {'bone': bone, 'world_blender_zup': [round(c, 4) for c in loc]}

report['game_tris'] = sum(tris(o) for o in joined.values())
report['materials'] = sum(len(o.data.materials) for o in joined.values())
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(OUT, 'Sami_game.blend'))
bpy.ops.export_scene.gltf(
    filepath=os.path.join(OUT, 'Sami_game.glb'), export_format='GLB', use_selection=False,
    export_animations=True, export_skins=True, export_yup=True, export_apply=False,
    export_image_format='JPEG', export_jpeg_quality=90,
)
json.dump(report, open(os.path.join(OUT, 'build_report.json'), 'w'), indent=1)
print('GAME_TRIS', report['game_tris'], 'MATERIALS', report['materials'])
