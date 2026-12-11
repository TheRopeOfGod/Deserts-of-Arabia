"""Reedbank villagers: dress the Quaternius Universal Base Characters (CC0) in period garments.

Outputs one GLB per body (male, female). Each holds the body plus every garment variant as a separate skinned
mesh; the game picks a combination and tints the cloth per villager.
Garments are generated from the body surface so they ride the same skeleton:
  tunic       body from the hips up, arms to the wrist, pushed out along the normals, sleeves widening to the cuff
  robe_long   a skirt shell from the hips to the ankles (weights blend pelvis → thighs → calves by side)
  robe_knee   the same skirt ending below the knee
  trousers    legs from the hips to the ankle, loose
  turban      cap over the scalp + three wrapped bands (head bone)
  skullcap    small cap (head bone)
  scarf       head and neck except the face, plus a shoulder cape
  mantle      shoulders and back, worn over the tunic
  sash        a band at the waist
Usage: bpy python build_villagers.py -- <out_dir>
"""
import bpy, bmesh, sys, os, math
from mathutils import Vector

OUT = sys.argv[sys.argv.index('--') + 1]
os.makedirs(OUT, exist_ok=True)
SRC = '/home/claude/in_ubc/Universal Base Characters[Standard]/Base Characters/Godot - UE/'
HAIR = '/home/claude/in_ubc/Universal Base Characters[Standard]/Hairstyles/Rigged to Head Bone/glTF (Godot -Unreal)/'


def mat(name, color, rough=0.92):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (*color, 1)
    b.inputs['Roughness'].default_value = rough
    return m


def smooth(t):
    t = max(0.0, min(1.0, t))
    return t * t * (3 - 2 * t)


def region_copy(body, name, keep, offset, material, smooth_iters=25):
    """Duplicate the body, keep faces whose every vertex passes keep(co, normal), push out by offset(co, n)."""
    me = body.data.copy()
    ob = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(ob)
    ob.matrix_world = body.matrix_world
    for mod in body.modifiers:
        if mod.type == 'ARMATURE':
            m2 = ob.modifiers.new('Armature', 'ARMATURE')
            m2.object = mod.object
    ob.parent = body.parent
    bm = bmesh.new()
    bm.from_mesh(me)
    bm.verts.ensure_lookup_table()
    W = body.matrix_world
    keepv = {v.index for v in bm.verts if keep(W @ v.co, v.normal)}
    dead = [f for f in bm.faces if not all(v.index in keepv for v in f.verts)]
    bmesh.ops.delete(bm, geom=dead, context='FACES')
    loose = [v for v in bm.verts if not v.link_faces]
    bmesh.ops.delete(bm, geom=loose, context='VERTS')
    bm.normal_update()
    base_off = {v.index: offset(W @ v.co, v.normal) for v in bm.verts}
    for v in bm.verts:
        v.co = v.co + v.normal * base_off[v.index]
    # cloth hangs over the body: relax the copied surface (keeps the open edges) so no muscle or bone shows through
    inner = [v for v in bm.verts if not v.is_boundary]
    for _ in range(smooth_iters):
        bmesh.ops.smooth_vert(bm, verts=inner, factor=0.5, use_axis_x=True, use_axis_y=True, use_axis_z=True)
    # soften the cut edges (they follow the body's low-poly faces and read as ragged)
    edge = [v for v in bm.verts if v.is_boundary]
    for _ in range(12):
        bmesh.ops.smooth_vert(bm, verts=edge, factor=0.5, use_axis_x=True, use_axis_y=True, use_axis_z=True)
    # relaxing shrinks convex areas a little: push back out to the original clearance
    bm.normal_update()
    for v in bm.verts:
        v.co = v.co + v.normal * 0.008
    bm.to_mesh(me)
    bm.free()
    me.materials.clear()
    me.materials.append(material)
    for p in me.polygons:
        p.use_smooth = True
    sol = ob.modifiers.new('Solidify', 'SOLIDIFY')
    sol.thickness = 0.006
    sol.offset = -1
    # solidify before the armature
    with bpy.context.temp_override(object=ob):
        bpy.ops.object.modifier_move_to_index(modifier='Solidify', index=0)
    return ob


def apply_solidify(ob):
    bpy.context.view_layer.objects.active = ob
    for o in bpy.context.selected_objects:
        o.select_set(False)
    ob.select_set(True)
    bpy.ops.object.modifier_apply(modifier='Solidify')


def skirt(body, arm, name, z_top, z_hem, material, hip, flare):
    """Elliptical skirt shell from the hips down; weights by height and side."""
    W = body.matrix_world
    co = [W @ v.co for v in body.data.vertices]
    band = [p for p in co if abs(p.z - z_top) < 0.03 and abs(p.x) < 0.3]
    cx = 0.0
    cy = sum(p.y for p in band) / len(band)
    rx = max(abs(p.x) for p in band) + 0.025
    ry = max(abs(p.y - cy) for p in band) + 0.025
    NS, NR = 40, 22
    bm = bmesh.new()
    rows = []
    for i in range(NR + 1):
        t = i / NR
        z = z_top + (z_hem - z_top) * t
        # widen over the seat and thighs, then fall straight with a gentle flare at the hem
        grow = 1 + hip * smooth(t / 0.35) + flare * smooth((t - 0.35) / 0.65)
        row = []
        for j in range(NS):
            a = 2 * math.pi * j / NS
            # a little fuller behind (seat) than in front
            back = 1.0 + 0.12 * max(0.0, math.sin(a)) * smooth(t / 0.3)
            row.append(bm.verts.new((cx + math.cos(a) * rx * grow, cy + math.sin(a) * ry * grow * back, z)))
        rows.append(row)
    for i in range(NR):
        for j in range(NS):
            bm.faces.new((rows[i][j], rows[i][(j + 1) % NS], rows[i + 1][(j + 1) % NS], rows[i + 1][j]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(ob)
    ob.parent = arm
    me.materials.append(material)
    for p in me.polygons:
        p.use_smooth = True
    # weights
    vg = {n: ob.vertex_groups.new(name=n) for n in ['pelvis', 'thigh_l', 'thigh_r', 'calf_l', 'calf_r']}
    knee = arm.matrix_world @ arm.data.bones['calf_l'].head_local
    for v in me.vertices:
        p = v.co
        down = max(0.0, (z_top - p.z) / max(0.01, z_top - knee.z))  # 0 at hips, 1 at the knee
        side_l = smooth(0.5 + p.x / (2 * rx))  # +x is the character's left
        legw = min(1.0, down) * 0.55
        calfw = max(0.0, down - 1.0) * 0.5
        calfw = min(calfw, 0.35)
        vg['pelvis'].add([v.index], 1.0 - legw, 'REPLACE')
        vg['thigh_l'].add([v.index], legw * side_l * (1 - calfw), 'REPLACE')
        vg['thigh_r'].add([v.index], legw * (1 - side_l) * (1 - calfw), 'REPLACE')
        vg['calf_l'].add([v.index], legw * side_l * calfw, 'REPLACE')
        vg['calf_r'].add([v.index], legw * (1 - side_l) * calfw, 'REPLACE')
    m = ob.modifiers.new('Armature', 'ARMATURE')
    m.object = arm
    sol = ob.modifiers.new('Solidify', 'SOLIDIFY')
    sol.thickness = 0.006
    with bpy.context.temp_override(object=ob):
        bpy.ops.object.modifier_move_to_index(modifier='Solidify', index=0)
    return ob


def head_piece(arm, name, material, build):
    bm = bmesh.new()
    build(bm)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(ob)
    ob.parent = arm
    me.materials.append(material)
    for p in me.polygons:
        p.use_smooth = True
    g = ob.vertex_groups.new(name='Head')
    g.add(list(range(len(me.vertices))), 1.0, 'REPLACE')
    m = ob.modifiers.new('Armature', 'ARMATURE')
    m.object = arm
    return ob


def build(kind):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    f = 'Superhero_Male_FullBody.gltf' if kind == 'male' else 'Superhero_Female_FullBody.gltf'
    bpy.ops.import_scene.gltf(filepath=SRC + f)
    arm = [o for o in bpy.data.objects if o.type == 'ARMATURE'][0]
    body = [o for o in bpy.data.objects if o.type == 'MESH' and o.name.lower().startswith('superhero')][0]
    for o in list(bpy.data.objects):
        if o.type == 'MESH' and o.name.startswith('Icosphere'):
            bpy.data.objects.remove(o)
    bpy.context.view_layer.update()
    B = lambda n: arm.matrix_world @ arm.data.bones[n].head_local
    hand = B('hand_l').x
    neck = B('neck_01').z
    head = B('Head')
    pelvis = B('pelvis').z
    ankle = B('foot_l').z
    knee = B('calf_l').z
    # face box: front of the head between the brows and the chin
    brow = head.z + (0.13 if kind == 'male' else 0.12)
    chin = head.z - 0.045

    M = {n: mat(n, (0.85, 0.85, 0.85)) for n in ['cloth_tunic', 'cloth_robe', 'cloth_head', 'cloth_mantle', 'cloth_sash', 'cloth_trousers']}

    # tunic: hips to neck, arms to the wrist; sleeves loosen toward the cuff
    def tunic_keep(p, n):
        if p.z < pelvis - 0.06:
            return False
        if p.z > neck + 0.02 and abs(p.x) < 0.2:
            return False
        if abs(p.x) > hand - 0.03:
            return False
        return True

    def tunic_off(p, n):
        arm_t = smooth((abs(p.x) - 0.25) / (hand - 0.25)) if p.z > neck - 0.25 else 0
        return 0.016 + 0.035 * arm_t

    tunic = region_copy(body, 'tunic', tunic_keep, tunic_off, M['cloth_tunic'])

    # trousers: hips to ankle
    trousers = region_copy(body, 'trousers', lambda p, n: p.z < pelvis + 0.02 and p.z > ankle + 0.03, lambda p, n: 0.012 + 0.02 * smooth((knee - p.z) / (knee - ankle)), M['cloth_trousers'])

    robe_long = skirt(body, arm, 'robe_long', pelvis + 0.05, ankle + 0.02, M['cloth_robe'], 0.18, 0.32 if kind == 'male' else 0.38)
    robe_knee = skirt(body, arm, 'robe_knee', pelvis + 0.05, knee - 0.08, M['cloth_robe'], 0.18, 0.22)

    # mantle: shoulders and upper back (over the tunic)
    def mantle_keep(p, n):
        if p.z > neck + 0.03 or abs(p.x) > 0.33:
            return False
        back = p.y > 0.0
        if back:
            return p.z > pelvis + 0.05
        # front: two panels framing an open chest, falling from the shoulders
        return abs(p.x) > 0.09 and p.z > neck - 0.42

    mantle = region_copy(body, 'mantle', mantle_keep, lambda p, n: 0.05, M['cloth_mantle'], 30)

    # scarf (women; also a man's head cloth): head and neck except the face, with a cape over the shoulders
    def scarf_keep(p, n):
        if p.z < neck - 0.2:
            return False
        if p.z < neck - 0.02 and abs(p.x) > 0.3:
            return False
        face = p.y < head.y - 0.02 and chin < p.z < brow and abs(p.x) < 0.075
        return not face

    scarf = region_copy(body, 'scarf', scarf_keep, lambda p, n: 0.022 + 0.02 * smooth((neck - p.z) / 0.2) + (0.012 if p.z > brow else 0), M['cloth_head'])

    # sash at the waist
    def sash_build(bm):
        pass

    W = body.matrix_world
    co = [W @ v.co for v in body.data.vertices]
    wz = pelvis + 0.09
    band = [p for p in co if abs(p.z - wz) < 0.025 and abs(p.x) < 0.3]
    cy = sum(p.y for p in band) / len(band)
    rx = max(abs(p.x) for p in band) + 0.035
    ry = max(abs(p.y - cy) for p in band) + 0.035
    bm = bmesh.new()
    rows = []
    for i, dz in enumerate([0.045, -0.045]):
        rows.append([bm.verts.new((math.cos(2 * math.pi * j / 36) * rx, cy + math.sin(2 * math.pi * j / 36) * ry, wz + dz)) for j in range(36)])
    for j in range(36):
        bm.faces.new((rows[0][j], rows[0][(j + 1) % 36], rows[1][(j + 1) % 36], rows[1][j]))
    me = bpy.data.meshes.new('sash')
    bm.to_mesh(me)
    bm.free()
    sash = bpy.data.objects.new('sash', me)
    bpy.context.collection.objects.link(sash)
    sash.parent = arm
    me.materials.append(M['cloth_sash'])
    g = sash.vertex_groups.new(name='pelvis')
    g.add(list(range(len(me.vertices))), 1.0, 'REPLACE')
    g2 = sash.vertex_groups.new(name='spine_01')
    sash.modifiers.new('Armature', 'ARMATURE').object = arm
    sol = sash.modifiers.new('Solidify', 'SOLIDIFY')
    sol.thickness = 0.008
    with bpy.context.temp_override(object=sash):
        bpy.ops.object.modifier_move_to_index(modifier='Solidify', index=0)

    # headwear for men: a cap over the scalp plus wrapped bands
    hc = Vector((0, head.y + 0.005, head.z + 0.1))
    scalp = [p for p in co if p.z > brow - 0.01 and (p - hc).length < 0.2]
    if kind == 'male':
        top = max(p.z for p in co)
        rx_h = max(abs(p.x) for p in co if abs(p.z - (brow + 0.01)) < 0.015 and p.z > neck + 0.05) + 0.02
        ys = [p.y for p in co if abs(p.z - (brow + 0.01)) < 0.015 and p.z > neck + 0.05 and abs(p.x) < 0.12]
        cyh = (min(ys) + max(ys)) / 2
        ry_h = (max(ys) - min(ys)) / 2 + 0.02

        def turban(bm):
            # dome
            rows = []
            NR, NS = 8, 32
            for i in range(NR + 1):
                t = i / NR
                ang = t * math.pi / 2
                r = math.cos(ang)
                z = brow + 0.005 + (top + 0.045 - brow) * math.sin(ang)
                rows.append([bm.verts.new((math.cos(2 * math.pi * j / NS) * rx_h * (0.25 + 0.85 * r) * 1.08, cyh + math.sin(2 * math.pi * j / NS) * ry_h * (0.25 + 0.85 * r) * 1.08, z)) for j in range(NS)])
            for i in range(NR):
                for j in range(NS):
                    bm.faces.new((rows[i][j], rows[i][(j + 1) % NS], rows[i + 1][(j + 1) % NS], rows[i + 1][j]))
            # three wrapped bands, each tilted a little differently
            for k, (dz, tilt, fat) in enumerate([(0.0, 0.10, 1.16), (0.035, -0.12, 1.12), (0.07, 0.07, 1.02)]):
                ring = []
                NB, NC = 40, 8
                for j in range(NB):
                    a = 2 * math.pi * j / NB
                    cxr, cyr = math.cos(a) * rx_h * fat, cyh + math.sin(a) * ry_h * fat
                    zc = brow + 0.02 + dz + tilt * 0.12 * math.sin(a)
                    circ = []
                    for c in range(NC):
                        b = 2 * math.pi * c / NC
                        rr = 0.024 * math.cos(b)
                        circ.append(bm.verts.new((cxr + math.cos(a) * rr, cyr + math.sin(a) * rr, zc + 0.02 * math.sin(b))))
                    ring.append(circ)
                for j in range(NB):
                    for c in range(NC):
                        bm.faces.new((ring[j][c], ring[(j + 1) % NB][c], ring[(j + 1) % NB][(c + 1) % NC], ring[j][(c + 1) % NC]))

        def skullcap(bm):
            rows = []
            NR, NS = 6, 32
            for i in range(NR + 1):
                t = i / NR
                ang = t * math.pi / 2
                r = math.cos(ang)
                z = brow + 0.03 + (top + 0.012 - brow - 0.03) * math.sin(ang)
                rows.append([bm.verts.new((math.cos(2 * math.pi * j / NS) * (rx_h - 0.005) * (0.2 + 0.82 * r), cyh + math.sin(2 * math.pi * j / NS) * (ry_h - 0.005) * (0.2 + 0.82 * r), z)) for j in range(NS)])
            for i in range(NR):
                for j in range(NS):
                    bm.faces.new((rows[i][j], rows[i][(j + 1) % NS], rows[i + 1][(j + 1) % NS], rows[i + 1][j]))

        head_piece(arm, 'turban', M['cloth_head'], turban)
        head_piece(arm, 'skullcap', M['cloth_head'], skullcap)
        # beard from the hairstyle kit
        try:
            before = set(bpy.data.objects)
            bpy.ops.import_scene.gltf(filepath=HAIR + 'Hair_Beard.gltf')
            new = [o for o in bpy.data.objects if o not in before]
            for o in new:
                if o.type == 'MESH' and len(o.data.vertices) < 100:
                    bpy.data.objects.remove(o)
                    continue
                if o.type == 'MESH':
                    o.name = 'beard'
                    o.parent = arm
                    o.matrix_parent_inverse.identity()
                    for m in o.modifiers:
                        if m.type == 'ARMATURE':
                            m.object = arm
                    if not any(m.type == 'ARMATURE' for m in o.modifiers):
                        o.modifiers.new('Armature', 'ARMATURE').object = arm
                    if 'Head' not in o.vertex_groups:
                        g = o.vertex_groups.new(name='Head')
                        g.add(list(range(len(o.data.vertices))), 1.0, 'REPLACE')
            for o in new:
                if o.type == 'ARMATURE':
                    bpy.data.objects.remove(o)
        except Exception as e:
            print('BEARD FAIL', e)

    # split the body into regions so the game hides whatever the chosen garments cover (nothing can poke through)
    REGION = {}
    for bn in ['pelvis', 'spine_01', 'spine_02', 'spine_03', 'clavicle_l', 'clavicle_r', 'root']:
        REGION[bn] = 'torso'
    for side in 'lr':
        REGION[f'upperarm_{side}'] = 'upperarm'
        REGION[f'lowerarm_{side}'] = 'forearm'
        REGION[f'thigh_{side}'] = 'thigh'
        REGION[f'calf_{side}'] = 'calf'
        REGION[f'foot_{side}'] = 'foot'
        REGION[f'ball_{side}'] = 'foot'
    REGION['neck_01'] = 'neck'
    gname = {g.index: g.name for g in body.vertex_groups}

    def vregion(v):
        best, bw = None, 0
        for g in v.groups:
            if g.weight > bw:
                best, bw = gname[g.group], g.weight
        if best is None:
            return 'head'
        if best.startswith(('hand', 'index', 'middle', 'pinky', 'ring', 'thumb')):
            return 'hand'
        return REGION.get(best, 'head')

    vr = [vregion(v) for v in body.data.vertices]
    me = body.data
    order = ['torso', 'upperarm', 'forearm', 'thigh', 'calf', 'foot', 'neck', 'hand', 'head']
    # a face belongs to the most-covered region among its corners (so seams fall under the cloth)
    regions_of_face = [min(order.index(vr[i]) for i in p.vertices) for p in me.polygons]
    # one object per region: copy the body, delete the faces of the other regions
    for ri, r in enumerate(order):
        if ri not in regions_of_face:
            continue
        me2 = me.copy()
        ob = body.copy()
        ob.data = me2
        ob.name = 'body_' + r
        bpy.context.collection.objects.link(ob)
        bm = bmesh.new()
        bm.from_mesh(me2)
        bm.faces.ensure_lookup_table()
        dead = [f for f in bm.faces if regions_of_face[f.index] != ri]
        bmesh.ops.delete(bm, geom=dead, context='FACES')
        bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context='VERTS')
        bm.to_mesh(me2)
        bm.free()
        for p in me2.polygons:
            p.material_index = 0
    bpy.data.objects.remove(body)

    # apply solidify so the GLB carries thickness
    for o in list(bpy.data.objects):
        if o.type == 'MESH' and any(m.type == 'SOLIDIFY' for m in o.modifiers):
            apply_solidify(o)
    # villagers stand at Sami's scale: 1.72 m men, 1.66 m women
    s = 1.72 / 1.81 if kind == 'male' else 1.66 / 1.767
    arm.scale = (s, s, s)
    bpy.context.view_layer.update()
    tri = {o.name: sum(len(p.vertices) - 2 for p in o.data.polygons) for o in bpy.data.objects if o.type == 'MESH'}
    print('TRIS', kind, tri, sum(tri.values()))
    for img in bpy.data.images:
        if img.size[0] > 1024:
            img.scale(1024, 1024)
    out = os.path.join(OUT, f'villager_{kind}.glb')
    bpy.ops.export_scene.gltf(filepath=out, export_format='GLB', export_animations=False, export_skins=True, export_apply=False, export_yup=True, export_image_format='JPEG', export_jpeg_quality=85)
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(OUT, f'villager_{kind}.blend'))
    print('WROTE', out)


for k in ['male', 'female']:
    build(k)
