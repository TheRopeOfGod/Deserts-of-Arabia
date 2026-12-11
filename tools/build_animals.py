"""Reedbank animals: Ash (grey Arabian-type horse), Reed (pale saluki-type dog), Fig (sand tabby cat).
Built from a joint skeleton with radii (Blender Skin modifier → smooth mesh), rigged with a hand-made
armature whose bones follow the same joints (pelvis/spine/neck/head/jaw, ears, tail, four full leg chains),
automatic weights, a coat material with darker points and hooves/paws. Gaits are driven in code.
Usage: bpy python build_animals.py -- <out_dir>
"""
import bpy, bmesh, sys, os, math
from mathutils import Vector

OUT = sys.argv[sys.argv.index('--') + 1]
os.makedirs(OUT, exist_ok=True)


def species(kind):
    """nodes: name -> (x forward, y left, z up, radius, radius_y_scale); edges: (parent, child)."""
    N, E = {}, []

    def node(n, x, y, z, r, sy=1.0, parent=None):
        N[n] = (x, y, z, r, sy)
        if parent:
            E.append((parent, n))

    if kind == 'horse':
        node('pelvis', -0.55, 0, 1.40, 0.34, 0.95)
        node('spine1', -0.15, 0, 1.38, 0.36, 0.98, 'pelvis')
        node('spine2', 0.28, 0, 1.40, 0.36, 0.92, 'spine1')
        node('chest', 0.52, 0, 1.36, 0.30, 0.85, 'spine2')
        node('neck1', 0.70, 0, 1.62, 0.22, 0.6, 'chest')
        node('neck2', 0.86, 0, 1.88, 0.14, 0.62, 'neck1')
        node('head', 0.98, 0, 2.02, 0.13, 0.75, 'neck2')
        node('muzzle', 1.24, 0, 1.70, 0.085, 0.85, 'head')
        node('jaw', 1.13, 0, 1.76, 0.07, 0.7, 'head')
        for s, y in (('l', 0.075), ('r', -0.075)):
            node(f'ear_{s}', 0.96, y, 2.20, 0.022, 0.7, 'head')
        node('tail1', -0.86, 0, 1.38, 0.07, 1, 'pelvis')
        node('tail2', -1.02, 0, 1.08, 0.075, 1, 'tail1')
        node('tail3', -1.06, 0, 0.66, 0.06, 0.8, 'tail2')
        for s, y in (('l', 0.17), ('r', -0.17)):
            node(f'fl_upper_{s}', 0.48, y, 1.18, 0.10, 0.8, 'chest')
            node(f'fl_lower_{s}', 0.47, y, 0.88, 0.065, 0.8, f'fl_upper_{s}')
            node(f'fl_cannon_{s}', 0.47, y, 0.52, 0.042, 0.8, f'fl_lower_{s}')
            node(f'fl_pastern_{s}', 0.48, y, 0.16, 0.042, 0.85, f'fl_cannon_{s}')
            node(f'fl_hoof_{s}', 0.53, y, 0.035, 0.058, 0.9, f'fl_pastern_{s}')
            node(f'hl_upper_{s}', -0.68, y, 1.20, 0.15, 0.75, 'pelvis')
            node(f'hl_lower_{s}', -0.52, y, 0.86, 0.085, 0.8, f'hl_upper_{s}')
            node(f'hl_cannon_{s}', -0.80, y, 0.54, 0.045, 0.8, f'hl_lower_{s}')
            node(f'hl_pastern_{s}', -0.76, y, 0.16, 0.042, 0.85, f'hl_cannon_{s}')
            node(f'hl_hoof_{s}', -0.72, y, 0.035, 0.058, 0.9, f'hl_pastern_{s}')
    elif kind == 'dog':  # saluki-type: deep chest, tucked waist, long legs and muzzle; ~0.62 m at the shoulder
        node('pelvis', -0.26, 0, 0.58, 0.085, 0.9)
        node('spine1', -0.08, 0, 0.58, 0.075, 0.95, 'pelvis')
        node('spine2', 0.12, 0, 0.60, 0.11, 0.85, 'spine1')
        node('chest', 0.24, 0, 0.56, 0.12, 0.75, 'spine2')
        node('neck1', 0.33, 0, 0.70, 0.065, 0.8, 'chest')
        node('neck2', 0.38, 0, 0.82, 0.055, 0.8, 'neck1')
        node('head', 0.43, 0, 0.88, 0.06, 0.85, 'neck2')
        node('muzzle', 0.61, 0, 0.82, 0.03, 0.9, 'head')
        node('jaw', 0.55, 0, 0.81, 0.026, 0.8, 'head')
        for s, y in (('l', 0.04), ('r', -0.04)):
            node(f'ear_{s}', 0.40, y * 1.5, 0.86, 0.024, 0.45, 'head')
        node('tail1', -0.36, 0, 0.58, 0.025, 1, 'pelvis')
        node('tail2', -0.50, 0, 0.45, 0.022, 1, 'tail1')
        node('tail3', -0.56, 0, 0.26, 0.018, 1, 'tail2')
        for s, y in (('l', 0.065), ('r', -0.065)):
            node(f'fl_upper_{s}', 0.25, y, 0.48, 0.05, 0.8, 'chest')
            node(f'fl_lower_{s}', 0.24, y, 0.32, 0.03, 0.8, f'fl_upper_{s}')
            node(f'fl_cannon_{s}', 0.24, y, 0.12, 0.022, 0.85, f'fl_lower_{s}')
            node(f'fl_pastern_{s}', 0.25, y, 0.05, 0.02, 0.9, f'fl_cannon_{s}')
            node(f'fl_hoof_{s}', 0.28, y, 0.018, 0.025, 1, f'fl_pastern_{s}')
            node(f'hl_upper_{s}', -0.29, y, 0.50, 0.07, 0.75, 'pelvis')
            node(f'hl_lower_{s}', -0.20, y, 0.32, 0.038, 0.8, f'hl_upper_{s}')
            node(f'hl_cannon_{s}', -0.33, y, 0.15, 0.022, 0.85, f'hl_lower_{s}')
            node(f'hl_pastern_{s}', -0.31, y, 0.05, 0.02, 0.9, f'hl_cannon_{s}')
            node(f'hl_hoof_{s}', -0.28, y, 0.018, 0.025, 1, f'hl_pastern_{s}')
    else:  # cat ~0.25 m at the shoulder
        node('pelvis', -0.10, 0, 0.22, 0.062, 0.95)
        node('spine1', -0.03, 0, 0.225, 0.068, 0.95, 'pelvis')
        node('spine2', 0.05, 0, 0.225, 0.068, 0.9, 'spine1')
        node('chest', 0.10, 0, 0.21, 0.062, 0.85, 'spine2')
        node('neck1', 0.15, 0, 0.27, 0.044, 0.9, 'chest')
        node('neck2', 0.17, 0, 0.30, 0.042, 0.9, 'neck1')
        node('head', 0.20, 0, 0.32, 0.052, 0.95, 'neck2')
        node('muzzle', 0.25, 0, 0.30, 0.022, 1.0, 'head')
        node('jaw', 0.235, 0, 0.295, 0.02, 0.9, 'head')
        for s, y in (('l', 0.028), ('r', -0.028)):
            node(f'ear_{s}', 0.195, y, 0.375, 0.017, 0.55, 'head')
        node('tail1', -0.16, 0, 0.24, 0.017, 1, 'pelvis')
        node('tail2', -0.27, 0, 0.30, 0.016, 1, 'tail1')
        node('tail3', -0.33, 0, 0.40, 0.014, 1, 'tail2')
        for s, y in (('l', 0.035), ('r', -0.035)):
            node(f'fl_upper_{s}', 0.11, y, 0.165, 0.026, 0.85, 'chest')
            node(f'fl_lower_{s}', 0.105, y, 0.10, 0.018, 0.9, f'fl_upper_{s}')
            node(f'fl_cannon_{s}', 0.105, y, 0.042, 0.015, 0.9, f'fl_lower_{s}')
            node(f'fl_pastern_{s}', 0.11, y, 0.018, 0.014, 0.9, f'fl_cannon_{s}')
            node(f'fl_hoof_{s}', 0.125, y, 0.012, 0.018, 1, f'fl_pastern_{s}')
            node(f'hl_upper_{s}', -0.12, y, 0.18, 0.042, 0.8, 'pelvis')
            node(f'hl_lower_{s}', -0.07, y, 0.10, 0.024, 0.85, f'hl_upper_{s}')
            node(f'hl_cannon_{s}', -0.13, y, 0.045, 0.015, 0.9, f'hl_lower_{s}')
            node(f'hl_pastern_{s}', -0.12, y, 0.018, 0.014, 0.9, f'hl_cannon_{s}')
            node(f'hl_hoof_{s}', -0.10, y, 0.012, 0.018, 1, f'hl_pastern_{s}')
    return N, E


COATS = {
    'horse': {'coat': (0.62, 0.62, 0.6), 'points': (0.2, 0.2, 0.21), 'hoof': (0.12, 0.11, 0.1), 'nose': (0.25, 0.22, 0.22)},
    'dog': {'coat': (0.78, 0.66, 0.48), 'points': (0.55, 0.42, 0.28), 'hoof': (0.18, 0.14, 0.12), 'nose': (0.06, 0.05, 0.05)},
    'cat': {'coat': (0.72, 0.58, 0.38), 'points': (0.42, 0.3, 0.18), 'hoof': (0.45, 0.33, 0.28), 'nose': (0.55, 0.32, 0.3)},
}


def build(kind):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    N, E = species(kind)
    names = list(N)
    idx = {n: i for i, n in enumerate(names)}
    # skeleton mesh with skin radii
    me = bpy.data.meshes.new(kind + '_skel')
    me.from_pydata([N[n][:3] for n in names], [(idx[a], idx[b]) for a, b in E], [])
    ob = bpy.data.objects.new(kind, me)
    bpy.context.collection.objects.link(ob)
    sk = ob.modifiers.new('Skin', 'SKIN')
    sk.use_smooth_shade = True
    sk.branch_smoothing = 0.6
    LIMB = {'horse': 1.35, 'dog': 1.3, 'cat': 1.25}[kind]
    BODY = {'horse': 1.12, 'dog': 1.1, 'cat': 1.15}[kind]
    for i, n in enumerate(names):
        r, sy = N[n][3], N[n][4]
        if n.startswith(('fl_', 'hl_')):
            r *= LIMB
        elif n.startswith(('spine', 'pelvis', 'chest', 'neck')):
            r *= BODY
        me.skin_vertices[0].data[i].radius = (r, r * sy)
        me.skin_vertices[0].data[i].use_root = n == 'spine1'
    sub = ob.modifiers.new('Sub', 'SUBSURF')
    sub.levels = 2
    sub.render_levels = 2
    bpy.context.view_layer.objects.active = ob
    ob.select_set(True)
    bpy.ops.object.modifier_apply(modifier='Skin')
    bpy.ops.object.modifier_apply(modifier='Sub')
    # mane for the horse: a crest ridge along the neck top; eyes for all
    # armature
    arm_d = bpy.data.armatures.new(kind + '_rig')
    arm = bpy.data.objects.new(kind + '_rig', arm_d)
    bpy.context.collection.objects.link(arm)
    bpy.context.view_layer.objects.active = arm
    bpy.ops.object.mode_set(mode='EDIT')
    bones = {}
    root = arm_d.edit_bones.new('root')
    root.head = Vector((N['spine1'][0], 0, N['spine1'][2]))
    root.tail = root.head + Vector((0.0, 0, 0.12 if kind == 'horse' else 0.05))
    bones['root'] = root
    # pelvis bone: spine1 → pelvis (so the hindquarters hang off it)
    for a, b in E:
        eb = arm_d.edit_bones.new(b)
        eb.head = Vector(N[a][:3])
        eb.tail = Vector(N[b][:3])
        bones[b] = eb
    pel = arm_d.edit_bones.new('pelvis')
    pel.head = Vector(N['spine1'][:3])
    pel.tail = Vector(N['pelvis'][:3])
    bones['pelvis'] = pel
    pel.parent = root
    for a, b in E:
        par = bones.get(a)
        bones[b].parent = par if a != 'spine1' else root
        if a == 'pelvis':
            bones[b].parent = pel
    bones['spine2'].parent = root
    bpy.ops.object.mode_set(mode='OBJECT')
    # bind
    ob.parent = arm
    for o in bpy.context.selected_objects:
        o.select_set(False)
    ob.select_set(True)
    arm.select_set(True)
    bpy.context.view_layer.objects.active = arm
    try:
        bpy.ops.object.parent_set(type='ARMATURE_AUTO')
    except Exception as e:
        print('AUTO FAIL', e)
        bpy.ops.object.parent_set(type='ARMATURE_ENVELOPE')
    # materials by region: coat, darker points (lower legs, muzzle, mane line), hooves/paws, nose
    C = COATS[kind]

    def M(n, c, r=0.75):
        m = bpy.data.materials.new(f'{kind}_{n}')
        m.use_nodes = True
        b = m.node_tree.nodes['Principled BSDF']
        b.inputs['Base Color'].default_value = (*c, 1)
        b.inputs['Roughness'].default_value = r
        return m

    mats = [M('coat', C['coat'], 0.8), M('points', C['points'], 0.8), M('hoof', C['hoof'], 0.5), M('nose', C['nose'], 0.55)]
    for m in mats:
        ob.data.materials.append(m)
    groups = {g.index: g.name for g in ob.vertex_groups}
    H = N['head'][2]
    for p in ob.data.polygons:
        c = p.center
        wmax = {}
        for vi in p.vertices:
            for g in ob.data.vertices[vi].groups:
                nm = groups[g.group]
                wmax[nm] = max(wmax.get(nm, 0), g.weight)
        top = max(wmax, key=wmax.get) if wmax else ''
        if 'hoof' in top or c.z < N['fl_hoof_l'][2] + N['fl_hoof_l'][3] * 0.6:
            p.material_index = 2
        elif top == 'muzzle' and c.x > N['muzzle'][0] - N['muzzle'][3] * 0.6:
            p.material_index = 3
        elif ('pastern' in top or 'cannon' in top) and kind != 'cat':
            p.material_index = 1
        elif kind == 'cat' and top.startswith('tail') and int((c.x * 40) % 2) == 0:
            p.material_index = 1  # ringed tail
        elif kind == 'horse' and top.startswith(('tail2', 'tail3')):
            p.material_index = 1
        else:
            p.material_index = 0
    # eyes
    for s in (1, -1):
        h = Vector(N['head'][:3])
        mz = Vector(N['muzzle'][:3])
        r = N['head'][3]
        eye_pos = h + (mz - h) * 0.25 + Vector((0, s * r * N['head'][4] * 0.86, r * 0.35))
        bpy.ops.mesh.primitive_uv_sphere_add(radius=r * 0.16, location=eye_pos, segments=12, ring_count=8)
        e = bpy.context.active_object
        e.name = f'eye_{"l" if s > 0 else "r"}'
        em = bpy.data.materials.new(f'{kind}_eye')
        em.use_nodes = True
        em.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (0.03, 0.02, 0.015, 1)
        em.node_tree.nodes['Principled BSDF'].inputs['Roughness'].default_value = 0.15
        e.data.materials.append(em)
        e.parent = arm
        e.parent_type = 'BONE'
        e.parent_bone = 'head'
        e.matrix_world.translation = eye_pos
    # horse mane: a short crest of quads along the neck top, rigged to the neck bones
    if kind == 'horse':
        pts = [Vector(N['chest'][:3]) + Vector((0.02, 0, 0.27)), Vector(N['neck1'][:3]) + Vector((-0.06, 0, 0.17)), Vector(N['neck2'][:3]) + Vector((-0.06, 0, 0.12)), Vector(N['head'][:3]) + Vector((-0.06, 0, 0.1))]
        bm = bmesh.new()
        rows = []
        for i, p in enumerate(pts):
            rows.append([bm.verts.new(p + Vector((0, w, 0))) for w in (0.035, -0.035)])
            rows[-1].append(bm.verts.new(p + Vector((-0.07, 0, 0.09 if i < 3 else 0.05))))
        for i in range(len(rows) - 1):
            a, b = rows[i], rows[i + 1]
            bm.faces.new((a[0], b[0], b[2], a[2]))
            bm.faces.new((a[2], b[2], b[1], a[1]))
        mm = bpy.data.meshes.new('mane')
        bm.to_mesh(mm)
        bm.free()
        mane = bpy.data.objects.new('mane', mm)
        bpy.context.collection.objects.link(mane)
        mm.materials.append(mats[1])
        for p in mm.polygons:
            p.use_smooth = True
        mane.parent = arm
        for i, bn in enumerate(['chest', 'neck1', 'neck2', 'head']):
            g = mane.vertex_groups.get(bn) or mane.vertex_groups.new(name=bn)
            g.add([i * 3, i * 3 + 1, i * 3 + 2], 1.0, 'REPLACE')
        mane.modifiers.new('Armature', 'ARMATURE').object = arm
    # glTF faces +z forward: our animals face +x, so turn them a quarter (−90° about z) to face −y (Blender front)
    arm.rotation_euler = (0, 0, -math.pi / 2)
    tri = sum(len(p.vertices) - 2 for p in ob.data.polygons)
    print('TRIS', kind, tri)
    bpy.ops.export_scene.gltf(filepath=os.path.join(OUT, f'{kind}.glb'), export_format='GLB', export_animations=False, export_skins=True, export_yup=True)
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(OUT, f'{kind}.blend'))


for k in ['horse', 'dog', 'cat']:
    build(k)
