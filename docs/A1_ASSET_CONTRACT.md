# A1 · Absent asset contract (what Sami's rig delivery must contain)

**Status: A1 gate OPEN. Visual acceptance of A2–A3 is blocked.**

Searched for an authorised rig on 2026-12-10: the production handoff (36 files, Asset_Manifest.xlsx) has no skinned mesh, skeleton, or animation clip. The workbook's "Required future assets" sheet confirms both rows: **Courier (A1): "Planned; no file supplied"** and **Locomotion (A1–A3): "Planned; no file supplied"**. The only character file is `02_Characters/Messenger_Turnaround.png` (DOA-006, sha256 `2334038b…fe9d8185f`, verified). It is a reference image, not a runtime asset.

So that his approved design is not altered or replaced, the yard shows only a labelled diagnostic capsule. No placeholder humanoid, mannequin, or substitute skin was made or imported. The turnaround appears unmodified in the HUD as a reference panel.

## Deliverables (Model_Brief.md, Asset_Intake.md)

| # | Item | Format / rule | How checked here |
|---|---|---|---|
| 1 | Skinned courier, outfit per the four-view sheet | `.glb`, glTF 2.0, 1 unit = 1 m, Y up, faces +Z in exported local space | `npm run check:rig -- file.glb` (skin, scale) + preview |
| 2 | Authoring source | `.blend`, archived in this repository under `production/` (Git LFS recommended) | review |
| 3 | Height | 1.72 m crown to sole in bare rest stance | checker: bounds ±0.02 m |
| 4 | Root | at floor midpoint; sole plane y = 0; positive uniform scale; mirrored transforms applied before skinning; **never negative scale** | checker |
| 5 | Skeleton | root / pelvis / spine / chest / neck / head, clavicles, upper/lower arms, hands; L/R thighs, shins, feet, toes. Knee poles face forward in character space. Deform bones only in export. Two low-motion tail bones for the wrap ends. | checker (names), preview (knee poles) |
| 6 | Sockets | `hand_R`, `hip_L`, `flask_R`, saddle-seat alignment marker | checker |
| 7 | Skin weights | max 4 influences, normalised | checker |
| 8 | Budget | LOD0 15–24k triangles, ≤ 3 material draws, unique UV0, 2048² atlas, sRGB albedo, linear ORM | checker (tris, materials) |
| 9 | Sidedness | crossing strap on his **right** shoulder; satchel on **left** hip; water on **right**; front/back views govern | A1 preview, front + rear |
| 10 | Silhouette | wrap with two short ends, muted green mantle with the ink-dark triangle between the rear panels (kept while walking), charcoal split tunic, trousers, flat strapped shoes, short beard, no insignia | A1 preview vs turnaround, side by side |
| 11 | Provenance | author, exact URL or commission record, licence/version, commercial + modification permission, attribution, retrieved date, local SHA-256 | review (`Asset_Intake.md`) |

## Phase-1 clips (exact names, Controller_and_Climbing.md)

`idle, walk_f, walk_b, walk_l, walk_r, jog_f, sprint_f, pivot_l, pivot_r, jump_takeoff, rise, fall, land_soft, land_hard, crouch_idle, crouch_walk, ladder_up, ladder_down, ledge_reach, hang, mantle_low, mantle_high, vault, drop`

Later phases: wade, swim, equip, eat, drink, mount_l/r, ride gaits, dismount.

Per clip, as metadata stored with the clip version:
- locomotion **in place**, with one cycle's measured stride distance
- L/R plant windows and toe-off as normalised times
- for mantle and vault: the root curve (baked pelvis samples) in metadata, with the animation root stripped
- takeoff / contact / swallow / saddle-seat markers where relevant

## What the yard will do when the file arrives

1. `npm run check:rig -- production/02_Characters/<file>.glb`, then record the SHA-256 in the review.
2. Add an A1 preview scene: front, side and rear rest pose, plus a 10 m walk on the strip. Compare the raw clip, the retarget with IK off, and the final with IK.
3. Bind clips to the existing motor telemetry: speed, signed direction, grounded, action state. The motor already outputs these, and the overlay's clip/phase and planted-foot drift fields are waiting for them.
4. Rerun M01/M02 with foot-plant markers. Then A3 climbing actions, using the anchors and holds already authored in the yard.

## Naming not fixed by the brief

The brief lists bones by role, not by exact string. The checker accepts either `_l/_r` or `left/right` suffixes (case-insensitive). Please confirm the convention with the rigger, and I'll tighten the checker to match.
