import bpy, sys
out = sys.argv[sys.argv.index('--') + 1]
KEEP = ['Idle_Loop', 'Walk_Loop', 'Jog_Fwd_Loop', 'Idle_Talking_Loop', 'Sitting_Enter', 'Sitting_Idle_Loop', 'Sitting_Exit', 'Sitting_Talking_Loop',
        'Fixing_Kneeling', 'Interact', 'PickUp_Table', 'Idle_FoldArms_Loop', 'Farm_Harvest', 'Walk_Carry_Loop', 'Consume', 'Yes', 'Idle_No_Loop',
        'LayToIdle', 'Idle_Lantern_Loop', 'Idle_Rail_Loop', 'Push_Loop', 'TreeChopping_Loop', 'Farm_Watering', 'Crouch_Idle_Loop']
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath='/home/claude/ual/UAL1.glb')
first = [o for o in bpy.data.objects if o.type == 'ARMATURE'][0]
before = set(bpy.data.objects)
bpy.ops.import_scene.gltf(filepath='/home/claude/ual/UAL2.glb')
for o in [o for o in bpy.data.objects if o not in before]:
    bpy.data.objects.remove(o)
for o in [o for o in bpy.data.objects if o.type == 'MESH']:
    bpy.data.objects.remove(o)
for a in list(bpy.data.actions):
    if a.name not in KEEP:
        bpy.data.actions.remove(a)
print('ACTIONS', sorted(a.name for a in bpy.data.actions))
first.animation_data_create()
# push each action to its own NLA track so the exporter writes them all
for a in bpy.data.actions:
    tr = first.animation_data.nla_tracks.new()
    tr.name = a.name
    st = tr.strips.new(a.name, int(a.frame_range[0]), a)
    tr.mute = True
first.animation_data.action = None
bpy.ops.export_scene.gltf(filepath=out, export_format='GLB', export_animations=True, export_animation_mode='NLA_TRACKS', export_skins=True, export_yup=True)
print('WROTE', out)
