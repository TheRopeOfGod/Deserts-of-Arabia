"""Stage 2: cut, normalise and write Sami's game clips from the retarget cache.

Per clip: choose a segment (automatic gait-cycle / jump-phase detection, or explicit seconds),
rotate the whole clip so travel (or initial facing) points along the character's forward (Blender −Y,
glTF +Z), strip horizontal root travel for in-place clips (stored as metadata), optionally close the
loop, ground the feet, then key rotation_quaternion on mapped bones and root location.
Writes actions into the .blend, exports GLB, and writes clips.json (contact metadata).
Usage: bpy python make_clips.py -- <Sami_game.blend> <cache_dir> <out_dir> [only_clip ...]
"""
import bpy, sys, os, pickle, json, math
from mathutils import Quaternion, Vector, Matrix

argv = sys.argv[sys.argv.index('--') + 1:]
BLEND, CACHE, OUT = argv[0], argv[1], argv[2]
ONLY = set(argv[3:])
os.makedirs(OUT, exist_ok=True)
bpy.ops.wm.open_mainfile(filepath=BLEND)
scene = bpy.context.scene
scene.render.fps = 30
arm = bpy.data.objects['Sami']
W = arm.matrix_world.copy()
Winv = W.inverted()
FWD = Vector((0, -1, 0))  # character forward in Blender world (glTF +Z)
FPS = 30

def load(cid):
    return pickle.load(open(os.path.join(CACHE, cid + '.pkl'), 'rb'))

def yaw_of(v):
    return math.atan2(v.x, -v.y)  # 0 when v points along FWD (−Y)

def foot_contacts(track, side, ground, vmax=0.35, hmax=0.05):
    """plant when the lower of foot/toe is near the ground and the toe barely moves horizontally"""
    out = []
    for i in range(len(track)):
        toe = Vector(track[i][f'toe3-1.{side}'])
        heel = Vector(track[i][f'foot.{side}'])
        j = min(i + 1, len(track) - 1); k = max(i - 1, 0)
        a, b = Vector(track[k][f'toe3-1.{side}']), Vector(track[j][f'toe3-1.{side}'])
        v = math.hypot(b.x - a.x, b.y - a.y) / ((j - k) / FPS) if j != k else 0
        low = min(toe.z, heel.z - 0.06) < ground + hmax
        out.append(low and v < vmax)
    return out

def strikes(plant):
    return [i for i in range(1, len(plant)) if plant[i] and not plant[i - 1]]

def pick_cycle(d, vmax=0.35, hmax=0.05):
    tr = d['track']
    ground = min(min(t['toe3-1.L'][2], t['toe3-1.R'][2]) for t in tr)
    pl = foot_contacts(tr, 'L', ground, vmax, hmax)
    st = strikes(pl)
    if len(st) < 2:
        raise RuntimeError(f"{d['id']}: no full gait cycle found ({len(st)} strikes)")
    mid = len(tr) / 2
    pairs = [(st[i], st[i + 1]) for i in range(len(st) - 1) if 8 <= st[i + 1] - st[i] <= 60]
    a, b = min(pairs, key=lambda p: abs((p[0] + p[1]) / 2 - mid))
    return a, b

CLIPS = {}
def clip(name, **kw):
    CLIPS[name] = kw

# heading: 'travel' aligns net travel with forward; 'facing' aligns the hips' facing at the first frame.
# ground: 'min' lowest toe over the clip, 'start' / 'end' contact height at that end, None = keep (ladder/hang).
clip('idle', src='137_28', t0=29.0, t1=32.0, hold=30.0, loop=True, heading='facing', ground='min', note='CMU "normal wait"; straightest window with relaxed hanging arms across 6 CMU idles')
clip('walk_f', src='35_01', cycle=True, heading='travel', ground='min')
clip('walk_b', src='136_25', cycle=True, heading='facing', ground='min')
clip('walk_side_src', src='141_33', t0=4.13, t1=5.03, loop=True, heading='facing', ground='min')
clip('walk_side_mirror', src='141_33_mirror', t0=4.13, t1=5.03, loop=True, heading='facing', ground='min')
clip('jog_f', src='35_17', cycle=True, heading='travel', ground='min')
clip('sprint_f', src='09_01', t0=0.0, t1=0.70, loop=True, heading='travel', ground='min')
clip('pivot_l', src='69_16', t0=1.7, t1=3.3, heading='facing', strip_yaw=True, ground='min')
clip('pivot_r', src='69_18', t0=2.7, t1=4.0, heading='facing', strip_yaw=True, ground='min')
clip('jump_takeoff', src='49_04', t0=1.15, t1=1.33, heading='travel', ground='start', note='push-off of a running leap; the motor launches instantly')
clip('rise', src='49_04', t0=1.33, t1=1.53, heading='travel', z_const=True, ground='start_of:49_04:1.15', note='running leap, knees driving up')
clip('fall', src='49_04', t0=1.53, t1=1.76, heading='travel', z_const=True, ground='start_of:49_04:1.15', note='running leap, reaching for the ground')
clip('land_soft', src='16_01', t0=1.45, t1=1.95, heading='facing', ground='end')
clip('land_hard', src='16_03', t0=2.0, t1=2.7, heading='facing', ground='end')
clip('crouch_idle', src='136_09', t0=1.7, t1=2.4, loop=True, heading='facing', ground='min')
clip('crouch_walk', src='136_09', cycle=True, heading='travel', ground='min')
clip('ladder_up', src='14_33', t0=2.9, t1=4.7, loop=True, heading='facing', vertical=True)
clip('ladder_down', src='14_33', t0=7.7, t1=9.3, loop=True, heading='facing', vertical=True)
clip('ledge_reach', src='13_10', t0=0.0, t1=0.6, heading='facing', ground='start')
clip('hang', src='01_04', t0=7.5, t1=9.5, loop=True, heading='facing', ground='wrist', note='CMU playground hang (bar grip, legs dangling)')
clip('mantle_low', src='ual2_ClimbUp_1m', heading='travel', ground='start', root_curve=True, note='Quaternius UAL2 (CC0) ClimbUp_1m')
clip('mantle_high', src='40_06', t0=2.5, t1=3.6, heading='travel', ground='start', root_curve=True, note='second step-up take; no high mantle capture in CMU')
clip('vault', src='40_07', t0=17.6, t1=18.8, heading='travel', ground='start', root_curve=True)
clip('drop', src='81_12', t0=1.2, t1=2.4, heading='facing', ground='end', root_curve=True, note='CMU "jump backwards off ledge"')
clip('roll', src='ual1_Roll', heading='travel', ground='min', root_curve=True, note='Quaternius UAL1 (CC0) Roll — fast hard landings')
clip('crawl_f', src='111_03', t0=7.933, t1=9.533, loop=True, heading='travel', ground='min', note='CMU hands-and-knees crawl')
clip('prone', src='137_28', t0=30.0, t1=32.0, hold=30.0, loop=True, heading='facing', ground='allmin', pitch=88, head_lift=55, thick=0.1, note='lying flat on the stomach: base pose for the procedural army crawl (elbows/knees placed in code)')
clip('slide_start', src='ual2_Slide_Start', heading='travel', ground='min', note='Quaternius UAL2 (CC0)')
clip('slide_loop', src='ual2_Slide_Loop', loop=True, heading='travel', ground='min', note='Quaternius UAL2 (CC0)')
clip('slide_exit', src='ual2_Slide_Exit', heading='travel', ground='min', note='Quaternius UAL2 (CC0)')
clip('parry', src='ual2_Sword_Block', heading='facing', ground='min', note='Quaternius UAL2 (CC0) Sword_Block as an unarmed parry stance (combat ticket will replace)')
clip('swim_f', src='ual1_Swim_Fwd_Loop', loop=True, heading='facing', ground='hip', hip=1.28, note='Quaternius UAL1 (CC0) swim stroke')
clip('swim_idle', src='ual1_Swim_Idle_Loop', loop=True, heading='facing', ground='hip', hip=1.0, note='Quaternius UAL1 (CC0) treading water')
clip('boat_kneel', src='ual1_Fixing_Kneeling', t0=1.6, t1=2.6, hold=2.0, loop=True, heading='facing', ground='min', note='Quaternius UAL1 (CC0) Fixing_Kneeling, held: kneeling in a mashoof (arms placed on the paddle in code)')
clip('boat_sit', src='ual1_Sitting_Idle_Loop', loop=True, heading='facing', ground='min', note='Quaternius UAL1 (CC0) Sitting_Idle_Loop: seated in the quffa')
clip('crawl_idle', src='111_03', t0=7.933, t1=8.6, hold=7.933, loop=True, heading='facing', ground='min', note='CMU crawl, held frame + breathing')

BODY_LEAN = {  # target mean lean of hips over the feet (deg, forward +); natural stance ≈ 0–3°
    'idle': 1, 'walk_f': 2, 'walk_b': 1, 'walk_side_src': 1, 'walk_side_mirror': 1, 'pivot_l': 1, 'pivot_r': 1,
    'jog_f': 5, 'sprint_f': 8, 'ledge_reach': 1, 'hang': 0, 'rise': 3, 'fall': 3, 'land_soft': 3,
}
POSTURE = {  # target mean forward lean of the chest line (hips → base of neck), deg. Sami's rest pose = 7.9°.
    'idle': 7, 'walk_f': 8, 'walk_b': 7, 'walk_side_src': 7, 'walk_side_mirror': 7, 'pivot_l': 7, 'pivot_r': 7,
    'jog_f': 12, 'sprint_f': 17, 'crouch_idle': 28, 'crouch_walk': 28, 'hang': 6, 'ledge_reach': 7,
    'rise': 12, 'fall': 12, 'land_soft': 14,
}
STAND_HIP = (W @ arm.data.bones['root'].matrix_local).translation.z - 0.01
UL_PREL = {sd: (arm.data.bones['root'].matrix_local.inverted() @ arm.data.bones[f'upperleg01.{sd}'].matrix_local).to_quaternion() for sd in ('L', 'R')}

def facing_yaw(q):
    """yaw (about +Z) of the hips' facing, measured from the target rest facing"""
    x = Quaternion(q) @ Vector((1, 0, 0))
    return math.atan2(x.y, x.x)

REST_ROOT = (W @ arm.data.bones['root'].matrix_local).to_quaternion()
REST_YAW = facing_yaw(REST_ROOT)

def ground_height(d, i):
    t = d['track'][i]
    return min(t['toe3-1.L'][2], t['toe3-1.R'][2], t['foot.L'][2] - 0.07, t['foot.R'][2] - 0.07)

def build(name, spec):
    d = load(spec['src'])
    n = len(d['rootPos'])
    if spec.get('cycle'):
        a, b = pick_cycle(d, spec.get('vmax', 0.35), spec.get('hmax', 0.05))
    else:
        a = int(round(spec.get('t0', 0) * FPS))
        b = min(n - 1, int(round(spec.get('t1', n / FPS) * FPS)))
    idx = list(range(a, b + 1))
    if spec.get('hold') is not None:
        # held pose: one balanced frame repeated (breathing is layered on below) — avoids loop-smoothing drift
        h = int(round(spec['hold'] * FPS))
        idx = [h] * (b - a + 1)
    P0 = [Vector(d['rootPos'][i]) for i in idx]
    R = [Quaternion(d['rootRot'][i]) for i in idx]
    TR = [{k: Vector(v) for k, v in d['track'][i].items()} for i in idx]
    # ground reference
    gmode = spec.get('ground')
    if gmode == 'min':
        g = min(ground_height(d, i) for i in idx)
    elif gmode == 'start':
        g = ground_height(d, a)
    elif gmode == 'wrist':
        # hanging: wrists sit just under the grip, which the game holds 1.95 m above the capsule soles
        g = sum((d['track'][i]['wrist.L'][2] + d['track'][i]['wrist.R'][2]) / 2 for i in idx) / len(idx) - 1.87
    elif gmode == 'end':
        g = ground_height(d, b)
    elif gmode and gmode.startswith('start_of:'):
        _, sid, t0 = gmode.split(':')
        g = ground_height(load(sid), int(round(float(t0) * FPS)))
    else:
        g = None
    # heading
    travel = P0[-1] - P0[0]
    travel.z = 0
    if spec.get('heading') == 'travel' and travel.length > 0.1:
        yaw = yaw_of(travel.normalized())
    else:
        yaw = -(facing_yaw(R[0]) - REST_YAW)
        yaw = -yaw  # rotate so the first frame faces like the rest pose
        yaw = facing_yaw(R[0]) - REST_YAW
    H = Quaternion((0, 0, 1), -yaw)
    origin = Vector((P0[0].x, P0[0].y, 0))
    P = [H @ (p - origin) for p in P0]
    R = [H @ r for r in R]
    tr = [{k: H @ (v - origin) for k, v in t.items()} for t in TR]
    # strip yaw progression (pivots turn in place; the motor owns the heading)
    if spec.get('strip_yaw'):
        y0 = facing_yaw(R[0])
        for i in range(len(R)):
            dy = facing_yaw(R[i]) - y0
            dy = (dy + math.pi) % (2 * math.pi) - math.pi
            Hi = Quaternion((0, 0, 1), -dy)
            pivot = Vector((P[i].x, P[i].y, 0))
            R[i] = Hi @ R[i]
            tr[i] = {k: pivot + Hi @ (v - pivot) for k, v in tr[i].items()}
    # the hips' own axes (mean over the clip): lateral LAT, forward FWD (rest: LAT=+X, FWD=−Y)
    LAT = Vector((0, 0, 0))
    for i in range(len(P)):
        x = R[i] @ Vector((1, 0, 0)); x.z = 0
        LAT += x.normalized()
    LAT.z = 0; LAT.normalize()
    FWD = LAT.cross(Vector((0, 0, 1)))
    if spec.get('pitch'):
        # lay the whole body down (prone base): pitch about the hips, forward = +angle
        Rp = Quaternion((1, 0, 0), math.radians(spec['pitch']))
        for i in range(len(P)):
            R[i] = Rp @ R[i]
            tr[i] = {k: P[i] + Rp @ (v - P[i]) for k, v in tr[i].items()}
    body = []
    for i in range(len(P)):
        mid = (tr[i]['foot.L'] + tr[i]['foot.R']) * 0.5
        v = P[i] - mid
        body.append(math.degrees(math.atan2(v.dot(FWD), v.z)))
    body_lean = sum(body) / len(body)
    # Whole-body pitch: put the hips back over the feet (CMU reference poses carry a forward pitch
    # that tips the entire figure like a plank). Rotate about the hips so the legs swing under him.
    if name in BODY_LEAN:
        th = -math.radians(body_lean - BODY_LEAN[name])
        Rx = Quaternion(LAT, th)
        for i in range(len(P)):
            R[i] = Rx @ R[i]
            tr[i] = {k: P[i] + Rx @ (v - P[i]) for k, v in tr[i].items()}
    # Side-to-side: centre the hips over the feet (CMU idles rest the weight on one leg, tipping him sideways)
    if name in BODY_LEAN:
        # sideways = the hips' own lateral axis (hips may be turned relative to the feet / clip heading)
        lat = LAT
        fwd_ax = Vector((0, 0, 1)).cross(lat)
        rolls = []
        for i in range(len(P)):
            mid = (tr[i]['foot.L'] + tr[i]['foot.R']) * 0.5
            v = P[i] - mid
            rolls.append(math.atan2(v.dot(lat), v.z))
        mr = sum(rolls) / len(rolls)
        Ry = Quaternion(fwd_ax, -mr)  # +angle about fwd tips the body toward +lat
        for i in range(len(P)):
            R[i] = Ry @ R[i]
            tr[i] = {k: P[i] + Ry @ (v - P[i]) for k, v in tr[i].items()}
        meta_roll = round(math.degrees(mr), 1)
    else:
        meta_roll = None
    meta_body = (round(body_lean, 1), BODY_LEAN.get(name))
    duration = (len(idx) - 1) / FPS
    srcname = spec['src'].replace('_mirror', '')
    meta = {'source': f"CMU {srcname} (cgspeed BVH), {idx[0] / FPS:.2f}–{idx[-1] / FPS:.2f} s" + (', mirrored' if 'mirror' in spec['src'] else ''),
            'frames': len(idx), 'duration': round(duration, 4), 'loop': bool(spec.get('cycle') or spec.get('loop'))}
    if spec.get('note'):
        meta['note'] = spec['note']
    # net travel → metadata, removed from the clip (in place)
    tv = P[-1] - P[0]
    meta['travel_m'] = [round(tv.x, 4), round(tv.y, 4), round(tv.z, 4)]
    if spec.get('cycle') or spec.get('loop'):
        meta['stride_m'] = round(math.hypot(tv.x, tv.y), 4)
        meta['speed_mps'] = round(math.hypot(tv.x, tv.y) / duration, 4) if duration else 0
        # lateral / backward sign in character space (forward = −Y, right = −X in Blender)
        meta['dir'] = {'forward_m': round(-tv.y, 4), 'right_m': round(-tv.x, 4)}
    if spec.get('vertical'):
        meta['climb_m_per_cycle'] = round(tv.z, 4)
        meta['climb_speed_mps'] = round(tv.z / duration, 4)
    if spec.get('root_curve'):
        meta['root_curve'] = [[round(-(p.x - P[0].x), 4), round(p.z - P[0].z, 4), round(-(p.y - P[0].y), 4)] for p in P]  # glTF: x right? (x→−x), y up, z forward
    strip_z = spec.get('vertical') or spec.get('root_curve')
    for i in range(len(P)):
        u = i / (len(P) - 1) if len(P) > 1 else 0
        off = Vector((tv.x * u, tv.y * u, tv.z * u if strip_z else 0))
        P[i] = P[i] - off
        tr[i] = {k: v - off for k, v in tr[i].items()}
    # vertical placement
    if g is not None:
        for i in range(len(P)):
            P[i].z -= g
            tr[i] = {k: Vector((v.x, v.y, v.z - g)) for k, v in tr[i].items()}
        if spec.get('root_curve'):
            pass
    if gmode == 'hip':
        # water: put the hips a set height above the capsule soles (the motor floats the soles under the surface)
        dz = sum(p.z for p in P) / len(P) - spec['hip']
        for i in range(len(P)):
            P[i].z -= dz
            tr[i] = {k: Vector((v.x, v.y, v.z - dz)) for k, v in tr[i].items()}
    if gmode == 'allmin':
        lo = min(min(v.z for v in t.values()) for t in tr) - spec.get('thick', 0.09)
        for i in range(len(P)):
            P[i].z -= lo
            tr[i] = {k: Vector((v.x, v.y, v.z - lo)) for k, v in tr[i].items()}
    if spec.get('head_lift'):
        # look forward along the ground while lying prone
        for i in range(len(locs) if 'locs' in dir() else 0):
            pass
    if spec.get('z_const'):
        z = STAND_HIP  # airborne: the motor owns height; keep hips at standing height above the capsule soles
        for i in range(len(P)):
            dz = P[i].z - z
            P[i].z = z
            tr[i] = {k: Vector((v.x, v.y, v.z - dz)) for k, v in tr[i].items()}
    locs = [dict(d['local'][i]) for i in idx]
    # posture: CMU performers hunch; tilt the upper body back at the base of the spine (legs untouched)
    leans = []
    for i in range(len(P)):
        v = tr[i]['neck01'] - P[i]
        leans.append(math.degrees(math.atan2(v.dot(FWD), v.z)))  # forward = −Y after heading
    mean_lean = sum(leans) / len(leans)
    meta['lean_source_deg'] = round(mean_lean, 1)
    meta['body_lean_source_deg'], meta['body_lean_deg'] = meta_body
    if meta_roll is not None:
        meta['body_roll_source_deg'] = meta_roll
    if spec.get('posture_key', name) in POSTURE:
        # Tilt pelvis + torso back about the hips and counter-rotate both thighs so the legs and feet stay
        # where they are. (Tilting only the upper spine arched the lower back and pushed the hips out.)
        corr = POSTURE[spec.get('posture_key', name)] - mean_lean  # + = lean further forward
        Rx = Quaternion(LAT, math.radians(corr))  # +θ about +X tilts the head toward −Y (forward)
        for i in range(len(P)):
            r_old = R[i]
            r_new = Rx @ r_old
            for side in ('L', 'R'):
                bn = f'upperleg01.{side}'
                qprel = UL_PREL[side]
                L = Quaternion(locs[i][bn])
                world = r_old @ qprel @ L
                locs[i][bn] = tuple((r_new @ qprel).inverted() @ world)
            R[i] = r_new
        meta['lean_deg'] = POSTURE[spec.get('posture_key', name)]
    else:
        meta['lean_deg'] = round(mean_lean, 1)
    if spec.get('head_lift'):
        for i in range(len(locs)):
            for bn, ang in (('neck01', spec['head_lift'] * 0.5), ('head', spec['head_lift'] * 0.5)):
                if bn in locs[i]:
                    locs[i][bn] = tuple(Quaternion(locs[i][bn]) @ Quaternion((1, 0, 0), math.radians(-ang)))
    if spec.get('hold') is not None:
        n_ = len(locs)
        for i in range(n_):
            ph = 2 * math.pi * i / (n_ - 1)
            for bn, amp in (('spine03', 1.2), ('spine01', 0.8)):
                if bn in locs[i]:
                    locs[i][bn] = tuple(Quaternion(locs[i][bn]) @ Quaternion((1, 0, 0), math.radians(-amp * math.sin(ph))))
            for side in ('L', 'R'):
                bn = f'clavicle.{side}'
                if bn in locs[i]:
                    locs[i][bn] = tuple(Quaternion(locs[i][bn]) @ Quaternion((0, 0, 1), math.radians(0.8 * math.sin(ph))))
            P[i] = P[i] + Vector((0, 0, 0.003 * math.sin(ph)))
        meta['note'] = (meta.get('note', '') + '; held balanced frame + procedural breathing').lstrip('; ')
    if meta['loop']:
        def fix(seq_q):
            q0, q1 = seq_q[0], seq_q[-1]
            if q0.dot(q1) < 0:
                q1 = -q1
            err = q0 @ q1.inverted()
            return [Quaternion().slerp(err, i / (len(seq_q) - 1)) @ q for i, q in enumerate(seq_q)]
        R = fix(R)
        for bn in locs[0]:
            qs = fix([Quaternion(l[bn]) for l in locs])
            for i in range(len(locs)):
                locs[i][bn] = tuple(qs[i])
        dz = P[-1] - P[0]
        for i in range(len(P)):
            P[i] = P[i] - dz * (i / (len(P) - 1))
    if os.environ.get('DBG') == name:
        for i in (0, len(P) // 2):
            mid = (tr[i]['foot.L'] + tr[i]['foot.R']) * 0.5
            print('DBG', name, i, 'yaw', round(math.degrees(facing_yaw(R[i])), 1), 'P', tuple(round(c, 3) for c in P[i]), 'footL', tuple(round(c, 3) for c in tr[i]['foot.L']), 'footR', tuple(round(c, 3) for c in tr[i]['foot.R']), 'LAT', tuple(round(c, 3) for c in LAT))
    trd = [{k: tuple(v) for k, v in t.items()} for t in tr]
    meta['contacts'] = {}
    if not spec.get('vertical'):
        for side in ('L', 'R'):
            pl = foot_contacts(trd, side, 0.0)
            spans, s0 = [], None
            for i, p in enumerate(pl + [False]):
                if p and s0 is None:
                    s0 = i
                if not p and s0 is not None:
                    spans.append([round(s0 / max(1, len(pl) - 1), 3), round((i - 1) / max(1, len(pl) - 1), 3)])
                    s0 = None
            meta['contacts'][f'plant_{side}'] = spans
    meta['root_height_range'] = [round(min(p.z for p in P), 3), round(max(p.z for p in P), 3)]
    return P, R, locs, meta

def write_action(name, P, R, locs):
    act = bpy.data.actions.new(name)
    if arm.animation_data is None:
        arm.animation_data_create()
    arm.animation_data.action = act
    pbs = arm.pose.bones
    for pb in pbs:
        pb.rotation_mode = 'QUATERNION'
        pb.rotation_quaternion = Quaternion()
        pb.location = Vector()
    rest_root = arm.data.bones['root'].matrix_local
    prev = {}
    for i in range(len(P)):
        f = i + 1
        # root: basis = rest⁻¹ · (T(pos) · R) in armature space
        target = Matrix.Translation(Winv @ P[i]) @ (Winv.to_quaternion() @ R[i]).to_matrix().to_4x4()
        L = rest_root.inverted() @ target
        q = L.to_quaternion()
        if 'root' in prev and prev['root'].dot(q) < 0:
            q = -q
        prev['root'] = q
        rb = pbs['root']
        rb.rotation_quaternion = q
        rb.location = L.translation
        rb.keyframe_insert('rotation_quaternion', frame=f)
        rb.keyframe_insert('location', frame=f)
        for bn, qt in locs[i].items():
            q = Quaternion(qt)
            if bn in prev and prev[bn].dot(q) < 0:
                q = -q
            prev[bn] = q
            pb = pbs[bn]
            pb.rotation_quaternion = q
            pb.keyframe_insert('rotation_quaternion', frame=f)
    act.use_fake_user = True
    return act

# remove the delivery's review actions from the game export (they stay in the source .blend)
for a in list(bpy.data.actions):
    bpy.data.actions.remove(a)
if arm.animation_data:
    for t in list(arm.animation_data.nla_tracks):
        arm.animation_data.nla_tracks.remove(t)
    arm.animation_data.action = None

metas = {}
for name, spec in CLIPS.items():
    if ONLY and name not in ONLY and not (name.startswith('walk_side') and ({'walk_l', 'walk_r'} & ONLY)):
        continue
    P, R, locs, meta = build(name, spec)
    if name.startswith('walk_side'):
        name = 'walk_r' if meta['dir']['right_m'] > 0 else 'walk_l'  # the capture moves one way; its mirror the other
    if name == 'walk_b' and meta['dir']['forward_m'] > 0:
        print('WARN walk_b travels forward')
    write_action(name, P, R, locs)
    metas[name] = meta
    print('CLIP', name, json.dumps({k: v for k, v in meta.items() if k not in ('contacts', 'root_curve')}))

# Export every action (ACTIONS mode assigns each one to the armature in turn).
arm.animation_data.action = None
for pb in arm.pose.bones:
    pb.rotation_quaternion = Quaternion()
    pb.location = Vector()
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(OUT, 'Sami_game_anim.blend'))
bpy.ops.export_scene.gltf(filepath=os.path.join(OUT, 'Sami_game.glb'), export_format='GLB', export_animations=True,
                          export_animation_mode='ACTIONS', export_skins=True, export_yup=True,
                          export_image_format='JPEG', export_jpeg_quality=90, export_force_sampling=True, export_frame_step=1)
json.dump(metas, open(os.path.join(OUT, 'clips.json'), 'w'), indent=1)
print('EXPORTED', len(metas))
