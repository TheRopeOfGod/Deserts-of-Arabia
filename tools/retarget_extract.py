"""Stage 1: retarget CMU BVH (cgspeed 2010 conversion) onto Sami's MakeHuman skeleton.

For every listed BVH, samples 30 fps (every 4th 120 fps frame) and solves, per sample:
  - root world rotation + root position (target armature space, before heading/in-place edits)
  - local quaternions of the mapped bones (pose basis rotations)
  - world positions of feet / toes / hands / head (for contact and segment detection)
Bone mapping uses direction alignment at the BVH frame-1 T-pose: T_t = S_t · S_0⁻¹ · A · T_0,
A = rotation taking the target rest bone direction onto the source T-pose bone direction.
Output: cache/<id>[_mirror].pkl
Usage: bpy python retarget_extract.py -- <Sami_game.blend> <bvh_dir> <cache_dir> <id>[:mirror] ...
"""
import bpy, sys, os, pickle, math
from mathutils import Matrix, Quaternion, Vector

argv = sys.argv[sys.argv.index('--') + 1:]
TARGET, BVH_DIR, CACHE = argv[0], argv[1], argv[2]
JOBS = argv[3:]
os.makedirs(CACHE, exist_ok=True)
bpy.ops.wm.open_mainfile(filepath=TARGET)
scene = bpy.context.scene
arm = bpy.data.objects['Sami']
W = arm.matrix_world.copy()
Winv = W.inverted()

MAP = {
    'root': 'Hips',
    'spine05': 'LowerBack', 'spine03': 'Spine', 'spine01': 'Spine1',
    'neck01': 'Neck', 'neck03': 'Neck1', 'head': 'Head',
    'clavicle.L': 'LeftShoulder', 'upperarm01.L': 'LeftArm', 'lowerarm01.L': 'LeftForeArm', 'wrist.L': 'LeftHand',
    'clavicle.R': 'RightShoulder', 'upperarm01.R': 'RightArm', 'lowerarm01.R': 'RightForeArm', 'wrist.R': 'RightHand',
    'upperleg01.L': 'LeftUpLeg', 'lowerleg01.L': 'LeftLeg', 'foot.L': 'LeftFoot',
    'upperleg01.R': 'RightUpLeg', 'lowerleg01.R': 'RightLeg', 'foot.R': 'RightFoot',
}
JOINT_VEC = {  # target bone → (target child joint, source child joint)
    'upperleg01.L': ('lowerleg01.L', 'LeftLeg'), 'upperleg01.R': ('lowerleg01.R', 'RightLeg'),
    'lowerleg01.L': ('foot.L', 'LeftFoot'), 'lowerleg01.R': ('foot.R', 'RightFoot'),
    'upperarm01.L': ('lowerarm01.L', 'LeftForeArm'), 'upperarm01.R': ('lowerarm01.R', 'RightForeArm'),
    'lowerarm01.L': ('wrist.L', 'LeftHand'), 'lowerarm01.R': ('wrist.R', 'RightHand'),
    'clavicle.L': ('upperarm01.L', 'LeftArm'), 'clavicle.R': ('upperarm01.R', 'RightArm'),
}
# clavicles: CMU shoulder joints sit higher than Sami's, so direction-matching them hiked his shoulders
# (6–10 cm shrug); keep his rest collarbones and copy only the motion
DELTA = {'root', 'spine05', 'spine03', 'spine01', 'neck01', 'neck03', 'head', 'clavicle.L', 'clavicle.R'}
# Spine sagittal clean-up: CMU performers walk with a hollow lower back / chest out (extension).
# Keep a fraction of backward extension per spine bone, keep forward flexion and all twist / side bend.
SPINE_EXT_KEEP = {'spine05': 0.0, 'spine03': 0.0, 'spine01': 0.1, 'neck01': 0.1, 'neck03': 0.1, 'head': 0.15}
# Upright sources (stand / walk / run / jump): flatten the sagittal curve both ways so his back keeps
# Sami's own rest shape; the overall torso lean is set later in make_clips by tilting the pelvis.
UPRIGHT = {'111_28', '137_28', '35_01', '136_25', '141_33', '35_17', '09_01', '69_16', '69_18', '49_04', '16_01'}
SPINE_FLEX_KEEP_UPRIGHT = {'spine05': 0.15, 'spine03': 0.15, 'spine01': 0.2, 'neck01': 0.3, 'neck03': 0.3, 'head': 0.3}
SPINE_STATS = {}
TRACK = ['foot.L', 'foot.R', 'toe1-1.L', 'toe1-1.R', 'toe3-1.L', 'toe3-1.R', 'wrist.L', 'wrist.R', 'head', 'root', 'upperleg01.L', 'upperleg01.R', 'lowerleg01.L', 'lowerleg01.R', 'neck01']

bones = arm.data.bones
order = []
def walk(b):
    order.append(b)
    for c in b.children:
        walk(c)
for b in bones:
    if b.parent is None:
        walk(b)
# Only bones on the path to something mapped or tracked need FK.
need = set()
for n in set(MAP) | set(TRACK) | {'finger1-1.L', 'finger1-1.R'}:
    b = bones[n]
    while b:
        need.add(b.name)
        b = b.parent
order = [b for b in order if b.name in need]
rest = {b.name: b.matrix_local.copy() for b in order}  # armature space
prel = {b.name: (rest[b.parent.name].inverted() @ rest[b.name]) if b.parent else rest[b.name] for b in order}

T0 = {n: (W @ rest[n]).to_quaternion() for n in MAP}  # target rest world rotations
Y = Vector((0, 1, 0))

def mirror_name(n):
    for a, b in (('Left', 'Right'), ('Right', 'Left')):
        if n.startswith(a):
            return b + n[len(a):]
    return {'LHipJoint': 'RHipJoint', 'RHipJoint': 'LHipJoint', 'LThumb': 'RThumb', 'RThumb': 'LThumb'}.get(n, n)

def sample_source(src, frames, mirror):
    out = []
    pbs = src.pose.bones
    for f in frames:
        scene.frame_set(f)
        d = {}
        for pb in pbs:
            m = src.matrix_world @ pb.matrix
            d[pb.name] = (m.to_quaternion(), m.translation.copy())
        if mirror:
            md = {}
            for n, (q, p) in d.items():
                # reflect across the X = 0 plane: R' = M R M, M = diag(-1, 1, 1)
                md[mirror_name(n)] = (Quaternion((q.w, q.x, -q.y, -q.z)), Vector((-p.x, p.y, p.z)))
            d = md
        out.append(d)
    return out

# Quaternius Universal Animation Library (CC0, UE-mannequin skeleton): rename its bones to the CMU names
# this script maps from, so the same alignment code applies. Jobs: ual1:<Action> / ual2:<Action>.
UE2CMU = {'pelvis': 'Hips', 'spine_01': 'LowerBack', 'spine_02': 'Spine', 'spine_03': 'Spine1', 'Head': 'Head'}
for sd, S, c in (('l', 'Left', 'L'), ('r', 'Right', 'R')):
    UE2CMU.update({f'clavicle_{sd}': f'{S}Shoulder', f'upperarm_{sd}': f'{S}Arm', f'lowerarm_{sd}': f'{S}ForeArm',
                   f'hand_{sd}': f'{S}Hand', f'middle_01_{sd}': f'{S}FingerBase', f'thumb_01_{sd}': f'{c}Thumb',
                   f'thigh_{sd}': f'{S}UpLeg', f'calf_{sd}': f'{S}Leg', f'foot_{sd}': f'{S}Foot', f'ball_{sd}': f'{S}ToeBase'})
UAL_SRC = {}

def ual_source(lib):
    if lib not in UAL_SRC:
        scene.render.fps = 30
        before = set(bpy.data.objects)
        bpy.ops.import_scene.gltf(filepath=os.path.join(os.environ.get('UAL_DIR', '/home/claude/ual'), f'{lib.upper()}.glb'))
        new = [o for o in bpy.data.objects if o not in before]
        a = [o for o in new if o.type == 'ARMATURE'][0]
        for o in new:
            if o.type == 'MESH':
                o.hide_viewport = True
        acts = {act.name: act for act in bpy.data.actions if act not in UAL_SRC.get('_seen', set())}
        UAL_SRC.setdefault('_seen', set()).update(acts.values())
        UAL_SRC[lib] = (a, acts)
    return UAL_SRC[lib]

def set_action(obj, act):
    obj.animation_data_create()
    obj.animation_data.action = act
    if hasattr(obj.animation_data, 'action_slot') and act.slots:
        obj.animation_data.action_slot = act.slots[0]

def sample_ual(src, frames):
    out = sample_source(src, frames, False)
    res = []
    for d in out:
        e = {UE2CMU[k]: v for k, v in d.items() if k in UE2CMU}
        e['Neck'] = e['Neck1'] = d['neck_01']
        res.append(e)
    return res

for job in JOBS:
    cid, _, flag = job.partition(':')
    if cid in ('ual1', 'ual2'):
        lib, aname = cid, flag
        src, acts = ual_source(lib)
        act = next(v for k, v in acts.items() if k == aname or k.startswith(aname + '|') or k.endswith('|' + aname) or k.split('.')[0] == aname)
        tpose = next(v for k, v in acts.items() if k.startswith('A_TPose'))
        set_action(src, tpose)
        S0 = sample_ual(src, [int(tpose.frame_range[0])])[0]
        set_action(src, act)
        f0, f1 = map(int, act.frame_range)
        frames = list(range(f0, f1 + 1))
        samples = sample_ual(src, frames)
        cid = f'{lib}_{aname}'
        mirror = False
    else:
        mirror = flag == 'mirror'
        subj = cid.split('_')[0].zfill(3)
        path = os.path.join(BVH_DIR, subj, f'{cid}.bvh')
        bpy.ops.object.select_all(action='DESELECT')
        bpy.ops.import_anim.bvh(filepath=path, axis_forward='-Z', axis_up='Y', global_scale=1.0, frame_start=1,
                                use_fps_scale=False, update_scene_fps=False, update_scene_duration=False, rotate_mode='QUATERNION')
        src = bpy.context.view_layer.objects.active
        nframes = int(src.animation_data.action.frame_range[1])
        frames = list(range(2, nframes + 1, 4))  # frame 1 is the added T-pose
        S0 = sample_source(src, [1], mirror)[0]
        samples = sample_source(src, frames, mirror)
    # alignment per mapped bone
    C = {}
    def frame(y, hint):
        Yv = y.normalized()
        X = (hint - Yv * Yv.dot(hint)).normalized()
        Z = X.cross(Yv)
        return Matrix((X, Yv, Z)).transposed().to_quaternion()
    for t, s in MAP.items():
        qs0 = S0[s][0]
        d_t0 = T0[t] @ Y
        d_s0 = qs0 @ Y
        if t in DELTA:
            # upright in both reference poses: keep Sami's own rest shape (spine curve), copy only the motion
            A = Quaternion()
        elif t.startswith('wrist'):
            # Two-axis: along the hand + toward the thumb (fixes palm twist between T-pose and A-pose).
            # CMU hand joints have zero-offset children, so the imported hand bone axis is a dummy;
            # take the hand direction from FingerBase and the thumb direction from the thumb bone.
            side = t[-1]
            pre = 'Left' if side == 'L' else 'Right'
            d_hand = S0[f'{pre}FingerBase'][0] @ Y
            src_thumb = S0['LThumb' if side == 'L' else 'RThumb'][0] @ Y
            tgt_thumb = (W @ rest[f'finger1-1.{side}']).translation - (W @ rest[t]).translation
            A = frame(d_hand, src_thumb) @ frame(d_t0, tgt_thumb).inverted()
        elif t.startswith('foot'):
            up = Vector((0, 0, 1))
            A = frame(d_s0, up) @ frame(d_t0, up).inverted()
        elif t in JOINT_VEC:
            # Align the joint-to-joint line (e.g. hip→knee), not the bone's Y axis: Sami's thigh, shin and
            # arm segments are split in two bones that are not collinear, which bent the knees/elbows.
            tb, sb = JOINT_VEC[t]
            jt = (W @ rest[tb]).translation - (W @ rest[t]).translation
            js = S0[sb][1] - S0[s][1]
            A = jt.rotation_difference(js)
        else:
            A = d_t0.rotation_difference(d_s0)
        C[t] = qs0.inverted() @ A @ T0[t]
    # scale from hip height above the T-pose soles
    ground0 = min(S0['LeftToeBase'][1].z, S0['RightToeBase'][1].z, S0['LeftFoot'][1].z, S0['RightFoot'][1].z)
    src_hip_h = S0['Hips'][1].z - ground0
    tgt_hip_h = (W @ rest['root']).translation.z  # root head above the floor (soles at ~0)
    scale = tgt_hip_h / src_hip_h
    res = {'id': cid, 'mirror': mirror, 'fps': 30, 'scale': scale, 'frames': frames, 'rootRot': [], 'rootPos': [], 'local': [], 'track': []}
    for d in samples:
        # desired world rotations
        Dw = {t: d[s][0] @ C[t] for t, s in MAP.items()}
        hip = d['Hips'][1]
        root_pos_w = Vector(((hip.x) * scale, (hip.y) * scale, (hip.z - ground0) * scale))
        M = {}
        local = {}
        for b in order:
            n = b.name
            base = (M[b.parent.name] @ prel[n]) if b.parent else prel[n]
            if n in Dw:
                Darm = (Winv.to_quaternion() @ Dw[n]).to_matrix()
                if b.parent is None:
                    target = Matrix.Translation(Winv @ root_pos_w) @ Darm.to_4x4()
                    L = base.inverted() @ target
                    local[n] = L.to_quaternion()
                    M[n] = target
                else:
                    Lrot = base.to_3x3().inverted() @ Darm
                    q = Lrot.to_quaternion()
                    if n in SPINE_EXT_KEEP and not cid.startswith('ual'):
                        # character lateral axis (world): rest facing is -Y, so lateral = +X turned by the hips' yaw
                        rq = W.to_quaternion() @ M['root'].to_quaternion()
                        xf = rq @ Vector((1, 0, 0)); xf.z = 0
                        lat_w = xf.normalized() if xf.length > 1e-6 else Vector((1, 0, 0))
                        lat_l = (base.to_3x3().inverted() @ (Winv.to_3x3() @ lat_w)).normalized()
                        # swing-twist: pitch part of q about lat_l (+ = forward flexion: head toward -Y)
                        proj = Vector((q.x, q.y, q.z)).dot(lat_l)
                        tw = Quaternion((q.w, *(lat_l * proj))); tw.normalize()
                        ang = 2 * math.atan2(proj, q.w)
                        ang = (ang + math.pi) % (2 * math.pi) - math.pi
                        rest_part = q @ tw.inverted()
                        k = SPINE_EXT_KEEP[n]
                        if ang < 0:
                            new_ang = ang * k
                        elif cid in UPRIGHT:
                            new_ang = ang * SPINE_FLEX_KEEP_UPRIGHT[n]
                        else:
                            new_ang = ang
                        SPINE_STATS.setdefault(n, []).append(math.degrees(ang))
                        q = rest_part @ Quaternion(lat_l, new_ang)
                    local[n] = q
                    M[n] = base @ q.to_matrix().to_4x4()
            else:
                M[n] = base
        res['rootRot'].append(tuple((W.to_quaternion() @ M['root'].to_quaternion())))
        res['rootPos'].append(tuple(W @ M['root'].translation))
        res['local'].append({n: tuple(q) for n, q in local.items() if n != 'root'})
        res['track'].append({n: tuple(W @ M[n].translation) for n in TRACK})
    pickle.dump(res, open(os.path.join(CACHE, f"{cid}{'_mirror' if mirror else ''}.pkl"), 'wb'))
    print('SPINE', job, {k: round(sum(v) / len(v), 1) for k, v in SPINE_STATS.items()})
    SPINE_STATS.clear()
    print('DONE', job, len(frames), 'samples scale', round(scale, 4))
    if not cid.startswith('ual'):
        bpy.data.objects.remove(src, do_unlink=True)
