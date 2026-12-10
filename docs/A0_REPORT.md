# Ticket A0 · Reproducible movement test yard: delivery record

| | |
|---|---|
| Base commit | `90a6d7f` (unmodified production handoff 01) · tested commit `da825d2` |
| Branch | `feature/a0-movement-yard` (local; nothing pushed or published) |
| Stack | Three.js 0.187.0 · Rapier3D-compat 0.21.0 · TypeScript 7.0.2 · Vite 8.4.2 (versions pinned in `package-lock.json`) |
| Test hardware | Cloud sandbox: Intel Xeon @ 2.10 GHz, 2 vCPU, Ubuntu 24.04, **no GPU**. Chrome for Testing 158.0.8127.107 headless, SwiftShader (software WebGL 2), viewport 1280×720, scale 1.0 and 1.5 |
| Status | A0 delivered. A1 gate **open** (no rig). A2/A3 capsule-level physics and queries are implemented and tested; their visual acceptance is blocked by A1. |

## What the yard contains (Controller_and_Climbing.md course list)

The yard is metric: a 0.25 m grid with 1 m major lines, and every fixture carries an in-world label stating what it should do. The yard data lives in `src/simulation/course.ts`.

| Fixture | Dimensions | Collision owner (id) | Expected |
|---|---|---|---|
| Level strip | 10 m, marked 0 m / 10 m | `ground` | M01 runs |
| Steps | single risers 0.18 / 0.28 / 0.36 m | `step_018/028/036` | pass / pass / reject |
| Marked stair | 4 × 0.28 m riser, 0.20 m tread | `stair_marked_1..4` | climbs |
| Ramps | 30° / 44° / 52°, 2 m rise | `ramp_30/44/52` | stable / blocked (>43°) / slides (>48°) |
| Low ceiling | underside 1.40 m | `tunnel_roof` | crouch fits; standing refused |
| Door | 1.0 m opening, 1.95 m lintel, hinged leaf | `door_lintel`, `door_yard` | E toggles; leaf waits if blocked |
| Shallow water | 0.45 m sensor volume | `water_shallow` | wade flag |
| Eave | 2.30 m, overhangs 1.0 m | `eave_house`, `eave_roof` | camera test |
| Wall / corner | 3 m | `wall_press`, `wall_corner` | press test, camera |
| Lips | 1.80 m (standing reach), 2.60 m open roof (reached on a jump), 2.60 m blocked roof, 3.40 m overreach, 2.00 m angled 50° | `lip_*`, `roof_*`, `roof_blocker` | M05 queries |
| Rail | 0.75 m | `rail_vault_075` | vault: needs a clip |
| Ladder | 4 m, rungs 0.30 m, authored endpoints | `ladder` | climb: needs clips |
| Rough rock | tagged, with a 4-hold authored chain | `rock_a/b/c` | climb: needs clips |

Authored anchors (ledge segments with endpoints, hand separation, top normal and owner; ladder endpoints and rung spacing; rock holds) are drawn in yellow when the collision overlay is on.

## Runtime contract coverage (Architecture.md)

| # | Requirement | Implemented |
|---|---|---|
| 1 | Camera-relative intent queue; pointer unlock or blur clears held actions and pauses | `LiveInput` clears on blur, `visibilitychange` and pointer-lock loss; `YardSim.suspend` pauses and zeroes velocity. Browser-tested. |
| 2 | 1/60 s fixed step; catch-up ≤ 4 ticks; backlog discarded on resume; Rapier resolves the motion | `FixedStepper` (tests A0-02/04); Rapier `KinematicCharacterController` returns the corrected translation |
| 3 | Interpolated render; no renderer or bone moves the capsule | prev/current sole + yaw are lerped by the accumulator alpha; render code only reads physics state |
| 7 | Read-only debug overlay: ground normal, actual speed, clip/phase, foot drift, capsule, camera casts | HUD + F1 overlay: Rapier collider wireframes, ground-normal ray, camera cast line, ledge hands and lip. Clip/phase and foot drift show "n/a: A1 open". |

## Test results (`evidence/test-report.md`): 65 pass · 0 fail · 7 unverified (see the addenda for the climbing tests)

**Passing (capsule level):**
- **A0:** deterministic replay, bitwise identical. Catch-up clamp and resume-backlog discard. Blur mid-jump lands safely with no extra jump. A 30 s suspended frame causes no catch-up teleport. Door leaf waits while blocked. Wade flag with hysteresis.
- **M01:** walk/jog/sprint endpoints are identical at 30/60/120 fps (spread 0.000 m). Steady speeds hold at 1.450 / 3.098 / 5.199 m/s with σ < 0.007. Frame-sampled live input stays within one 30 fps frame of travel.
- **M02:** crouch under 1.40 m (capsule top peaks at 1.178 m; standing is refused inside and resumes after exit). Sole deviation 0.003 m. No double jump. Apex 0.858 m (spec ≈ 0.86). Coyote time: a jump 50 ms after the edge works, 150 ms after does not. Jump buffer: a press 83 ms before landing jumps, 200 ms before does not. Precision back 1.100, strafe 1.348 m/s. Turn peak 480°/s. Lintel jump stops the head at 1.935 m.
- **M03:** 0.18 and 0.28 m steps pass at 0°/±30° and on the way back down; 0.36 m is rejected. The marked stair climbs. 30° climbs; 44° and 52° block. Standing still: 30° and 44° stay stable, 52° slides. Wall press (head-on and at 30°): no penetration (≤0.4 mm), no climb.
- **M04:** wall, corner, eave and doorway all retract on the first frame with clear line of sight. Ease-back 0.15 s.
- **M05 (queries only):** reachable 1.80 m lip 20/20; open roof on a real jump 20/20; overreach 0/20; blocked roof 0/20 (owner `roof_blocker`); angled edge 0/20; the same angled edge approached square-on 20/20.

**Unverified, and what each needs:**
- **M01 foot plants and M02 pose** need Sami's rig and contact-tagged clips.
- **M04 150% UI legibility** needs a human review on the target display (screenshot: `evidence/hud-150pct.png`).
- **M05 catch, hang, mantle** need authored hang/mantle clips with baked pelvis curves and hand bones.
- **M06** (ladder, rock chain, vault, interrupted mantle, save while hanging) needs clips plus vault/mantle root curves; saving is ticket E.
- **Swim** needs a buoyancy threshold and swim clips; neither is specified.

## Addendum: provisional climbing and diagnostic mannequin (requested 2026-12-10)

**Climbing you can do now**, all in `src/traversal/traversal.ts`:
- Space at a 1.80 m wall climbs up.
- Jump at the 2.60 m roof to catch and hang, then Space (or hold W) to pull up, or C to let go. Letting go locks that edge for 0.35 s so you don't instantly re-grab it.
- Space at the ladder grabs it; W/S climbs, and climbing past the top steps onto the roof.
- Space while running at the 0.75 m rail vaults it.

**What is real and what is a stand-in:** every move is a continuous capsule sweep, checked every tick. A blocked move returns to a valid hang or a safe fall, and both catching and finishing a pull-up require clearance. The *paths* are provisional: simple staged curves (listed in `PATHS`) stand in for the baked pelvis curves from Sami's clips and get replaced at A3.

**Mannequin:** the default body is a grey diagnostic mannequin (toggle with **M**; the capsule shows as a ghost when the collision overlay is on). It is deliberately neutral, with no garments, face or gear, so Sami's approved design is not approximated. It walks with a procedural gait and 2-bone foot IK, knees always bending forward. While hanging or on the ladder, its hands lock to the authored anchor and rung points. Its foot-drift readout describes the procedural mannequin only; it is **not** M01 evidence.

**New tests (all pass):**
- Catch on a jump: 20/20.
- Invalid catches (blocked roof, overreach, angled edge): 0/20 each.
- Pull-up from hang: maximum movement per tick 0.092 m, so nothing teleports.
- Hands while hanging: 0.000 m from the lip.
- Low climb: 20/20.
- Drop, then same-edge lockout, then a later re-grab: works.
- Interrupting the pull-up with a blocker 20 times: 20/20 genuine interruptions and 20/20 safe outcomes, never inside geometry.
- Ladder up and down, and the vault: no penetration.

**Still unverified:** the visual quality of the climbing (needs Sami's clips), rock-chain climbing, and save-while-hanging (ticket E).

**Fix found along the way:** Rapier could autostep 0.28 m with no horizontal input, which happened when standing up beside a wall after a drop. Autostep is now only allowed while the character is trying to move horizontally.

## Addendum 2: Shift+W climb assist and free climb (requested 2026-12-10)

**Hold Shift+W into anything climbable:**
- **Ladders, the 1.80 m lip, rails:** used automatically, no Space needed.
- **Any other wall:** grabbed for free climbing. W/S moves up and down, A/D sideways, C lets go.
- **Top of a wall:** with W held, he pulls himself up automatically when there's room to stand.
- **Waist-high obstacles (0.3–1.3 m):** stepped up onto.
- Space keeps working as before.

**Design change from the brief (APPROVED by the owner 2026-12-10):** the brief allowed climbing only on authored anchors and holds. Free climb is switched by `PATHS.freeClimb` in `src/traversal/traversal.ts`; set it to `false` to restore the brief's rule.

**Safety rules kept:**
- Every move is a swept capsule.
- Pull-ups need a clear path and room to stand; under an overhang (the eave) he stays on the wall instead.
- Doors, the ladder box and the invisible world boundary can't be wall-climbed.
- After letting go there's a 0.5 s pause before he can re-grab.

**Fixed along the way:**
- A grab could stand him up from a crouch with no headroom, overlapping the eave. Grabs now check headroom first.
- The world had no edge, so sprinting far enough fell off it. Invisible boundary walls now stop him, and a safety net respawns anything that falls below the world.
- The test rock's shelves were narrower than a body. They're widened, which gives a level rule: **shelves need ≥ ~0.6 m depth to stand on.**

**Tests:** 9 new tests, all passing — roof, 3.40 m wall, low lip, ladder, rail, full rock, eave overhang, blocked roof, let go / open ground — with no Space pressed and zero penetrating ticks. Total: **65 pass · 0 fail · 7 unverified.**

Clip: `evidence/clips/freeclimb_shiftw.mp4`.

## Findings and decisions to review

1. **Rapier `autostep.min_width` is not tread depth.** At the spec's 0.20 a 0.24 m tread left the capsule perched on the nosing at 0.13 m, which counts as a stuck-player blocker. The motor maps the spec's "≥0.20 m usable tread" to Rapier `min_width` 0.10, measured: treads from 0.20 to 0.35 m climb. Treads narrower than 0.20 m still perch on the nosing, so **the building kit must not author treads under 0.20 m**. Please add this to the V01 kit checks.
2. **A downward "stick to ground" push stalls Rapier's controller on flat ground.** Grounded motion therefore sends zero vertical intent and relies on snap-to-ground; snap is skipped while rising, as the spec requires.
3. **Wall-run prevention.** Velocity loses only its component into wall-like contacts (normal steeper than 43°, contact above step height), and only when the solver actually shortened the travel. The overlay's "actual speed" comes from the resolved translation.
4. **Assumptions where the spec gives no value** (all listed in `src/config/movement.ts → ASSUMPTIONS`):
   - crouch move speed = walk speed
   - crouched camera pivot 0.95 m
   - ground-keep hysteresis 0.08 m, snap 0.30 m
   - wade enter/exit 0.40/0.32 m
   - pivot slow-down above a 100° heading error
   - walk toggle on **Q**, since the spec names walk speed but no walk key
5. **Bundle size.** 4.9 MB of JS, 1.8 MB gzipped; most of it is Rapier's embedded WASM. That is acceptable for the spike, and code-splitting can come later.
6. **Yard render load:** 89 draw calls and 7.5k triangles. This is not a performance result: real-time frame timing on an Iris Xe-class laptop is **unverified**, because this sandbox has no GPU.

## Evidence files

- `evidence/test-report.md` / `.json`: headless suite with expected vs observed values per test
- `evidence/browser-check.json`: nested base path load/reload, 30/60/120 fps caps, blur, suspend, 150% scale
- `evidence/clips/rear_collision_{on,off}.mp4` and `side_collision_{on,off}.mp4`: showcase replay (capsule), 30 fps
- `evidence/clips/climb_rear_collision_{on,off}.mp4`: provisional climbing with the diagnostic mannequin
  - These are **frame-stepped captures**. The game advances exactly 1/30 s per encoded frame, so playback runs at game speed, but they are not real-time performance captures (software rendering here runs at roughly 1–8 fps). Real-time captures on target hardware are **unverified**.
- `evidence/build.log` · `evidence/licenses.md` (shipped: three MIT, Rapier Apache-2.0; no third-party art) · `evidence/hud-150pct.png`

## Next (per the brief: A1–A3 only, then stop for review)

A1 cannot start until the courier `.glb` and `.blend` arrive. `docs/A1_ASSET_CONTRACT.md` lists exactly what is needed, and `npm run check:rig` validates a delivery on arrival.
