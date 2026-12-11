# DESERTS OF ARABIA — A0 movement test report

Commit `c456225+dirty` · 2026-12-11T08:08:30.999Z · Node v22.23.5 · Linux 6.18.44-fc-v1523 x64 · Intel(R) Xeon(R) Processor @ 2.30GHz · physics 60 Hz (headless Rapier, no renderer)

**77 pass · 0 fail · 7 unverified**

| Gate | ID | Test | Status | Expected | Observed | Replay |
|---|---|---|---|---|---|---|
| A0 | A0-01 | Deterministic replay (bitwise identical trace, two runs) | PASS | identical per-tick positions | 264 ticks, identical=true | m01_jog |
| A0 | A0-02 | Catch-up clamp ≤4 ticks/frame; 10 s resume backlog discarded | PASS | frame(0.2 s)=4 ticks, frame(10 s)=1 tick | frame(0.2)=4, frame(10)=1, discarded=10.12 s |  |
| A0 | A0-03 | Blur mid-jump: input cleared, sim paused, capsule lands and stays on course | PASS | 0 ticks while paused; lands; stops; no extra jump | paused ticks=0; airborne at blur y=0.786; end y=0.015 state=ground; final speed=0.000; jumps=1 |  |
| A0 | A0-04 | Suspended tab (30 s frame, no blur): no catch-up teleport | PASS | ≤ one tick of travel (0.052 m) | travel in resume frame = 0.052 m |  |
| M01 | M01-walk | Fixed-input walk: capsule endpoints at 30/60/120 fps | PASS | endpoint spread ≤ 0.10 m | ends 30fps x=10.053, 60fps x=10.053, 120fps x=10.053; spread 0.000 m | m01_walk |
| M01 | M01-walk-speed | walk: steady speed and no oscillation | PASS | 1.45 m/s, σ < 0.01 | mean 1.450 m/s, σ 0.0007 | m01_walk |
| M01 | M01-jog | Fixed-input jog: capsule endpoints at 30/60/120 fps | PASS | endpoint spread ≤ 0.10 m | ends 30fps x=10.293, 60fps x=10.293, 120fps x=10.293; spread 0.000 m | m01_jog |
| M01 | M01-jog-speed | jog: steady speed and no oscillation | PASS | 3.1 m/s, σ < 0.01 | mean 3.098 m/s, σ 0.0067 | m01_jog |
| M01 | M01-sprint | Fixed-input sprint: capsule endpoints at 30/60/120 fps | PASS | endpoint spread ≤ 0.10 m | ends 30fps x=10.933, 60fps x=10.933, 120fps x=10.933; spread 0.000 m | m01_sprint |
| M01 | M01-sprint-speed | sprint: steady speed and no oscillation | PASS | 5.2 m/s, σ < 0.01 | mean 5.199 m/s, σ 0.0053 | m01_sprint |
| M01 | M01-live-walk | walk, frame-sampled live input at 30/60/120 fps (informative) | PASS | ≤ one 30 fps frame of travel (0.058 m) | spread 0.024 m | m01_walk |
| M01 | M01-live-jog | jog, frame-sampled live input at 30/60/120 fps (informative) | PASS | ≤ one 30 fps frame of travel (0.113 m) | spread 0.000 m | m01_jog |
| M01 | M01-live-sprint | sprint, frame-sampled live input at 30/60/120 fps (informative) | PASS | ≤ one 30 fps frame of travel (0.183 m) | spread 0.087 m | m01_sprint |
| M01 | M01-jitter | Fixed-step playback with jittered frame times (30–144 fps) | PASS | identical to 60 fps run | Δ 0.000000 m | m01_jog |
| M01 | M01-feet | Planted-foot drift ≤0.04 m, no mirrored knee | UNVERIFIED | needs rig + contact-tagged gait clips | UNVERIFIED: no skinned courier or clips supplied (A1 open) |  |
| M02 | M02-crouch | Crouch under 1.40 m ceiling; stand refused inside; stands after exit | PASS | capsule top ≤ 1.40 inside; stand refused; stands outside | max top inside 1.179 m; refused=true; standing at end=true | m02_crouch_tunnel |
| M02 | M02-sole | Sole height when settled (crouch resize keeps soles in place) | PASS | |sole − floor| ≤ 0.03 m | max deviation 0.0042 m (skin 0.015) | m02_crouch_tunnel |
| M02 | M02-nodouble | Repeated jump presses in air: one jump only | PASS | 1 jump per ground contact (2 in script) | jumps before first landing=1, total=2 | m02_jump_spam |
| M02 | M02-apex | Jump apex | PASS | ≈0.858 m (5.4²/2·17) | 0.858 m | m02_jump_spam |
| M02 | M02-coyote | Coyote 80 ms: jump 50 ms after leaving edge; refused at 150 ms | PASS | 50 ms → jump; 150 ms → none | 50 ms jumps=1; 150 ms jumps=0 |  |
| M02 | M02-buffer | Jump buffer 100 ms: press 83 ms before landing jumps; 200 ms does not | PASS | 83 ms → 2 jumps; 200 ms → 1 | 83 ms → 2; 200 ms → 1 (landing tick 37) |  |
| M02 | M02-precision | Precision mode back / strafe speeds, facing held | PASS | back 1.1, strafe 1.35 m/s | back 1.100, strafe R 1.348, L 1.349 | m02_precision |
| M02 | M02-turn | Free-mode 180° turn respects 480°/s cap | PASS | peak ≤ 480°/s, ends facing −X | peak 480.0°/s, final yaw -90.0° | m02_precision |
| M02 | M02-lintel | Door: open with E, jump under 1.95 m lintel, walk through | PASS | head ≤ 1.95 m, ceiling contact, passes door | max head 1.935 m; ceiling hit=true; through=true | m02_door_lintel |
| M02 | M02-pose | No bind-pose pop or hyperextended leg | UNVERIFIED | needs rig + clips | UNVERIFIED: no rig (A1 open) |  |
| M03 | M03-step_018 | Step 0.18 m at 0°/±30° and reverse | PASS | climbs to 0.18, walks back down | 0°: top 0.181, reverse ends y=-0.000; 30°: top 0.181, reverse ends y=-0.000; -30°: top 0.181, reverse ends y=-0.000 | m03_step_018_h0 |
| M03 | M03-step_028 | Step 0.28 m at 0°/±30° and reverse | PASS | climbs to 0.28, walks back down | 0°: top 0.281, reverse ends y=-0.000; 30°: top 0.282, reverse ends y=-0.000; -30°: top 0.280, reverse ends y=-0.000 | m03_step_028_h0 |
| M03 | M03-step_036 | Step 0.36 m at 0°/±30° and reverse | PASS | rejected: no rise, stops at riser | 0°: top 0.003, max x 2.705; 30°: top 0.014, max x 2.716; -30°: top 0.002, max x 2.712 | m03_step_036_h0 |
| M03 | M03-stair | Marked stair: 4 × 0.28 m risers, 0.20 m tread | PASS | reaches 1.12 m, walks back down | top 1.121 m, end y -0.000 | m03_stair_narrow |
| M03 | M03-ramp-climb | 30° climbable; 44° and 52° not climbable | PASS | 30° reaches 2.0 m; 44°/52° gain < 0.10 m | 30° 2.003; 44° 0.011; 52° 0.009 | m03_ramp_30_climb |
| M03 | M03-ramp-stand | Stand still: 30° stable, 44° stable (no slide below 48°), 52° slides | PASS | 30°/44° drift < 0.02 m; 52° slides down | 30° drift 0.0104; 44° drift 0.0119; 52° descended 1.029 m | m03_ramp_52_stand |
| M03 | M03-wall_press | Press into wall head-on for 3 s | PASS | no penetration, no climb, resolved speed → 0 | penetration 0.0003 m; max rise 0.0024; resolved speed last 1 s ≤ 0.020 m/s | m03_wall_press |
| M03 | M03-wall_press_30 | Press into wall at 30° for 3 s (slides into corner) | PASS | no penetration, no climb, resolved speed → 0 | penetration 0.0004 m; max rise 0.0020; resolved speed last 1 s ≤ 0.030 m/s | m03_wall_press_30 |
| M04 | M04-wall | Camera wall: retract same frame, no view through geometry | PASS | arm < 3.1 on first frame; clear line pivot→eye; eye not inside geometry | arm 0.434 m (hit wall_press); LOS blocked=false; eye inside=false |  |
| M04 | M04-corner | Camera corner: retract same frame, no view through geometry | PASS | arm < 3.1 on first frame; clear line pivot→eye; eye not inside geometry | arm 0.476 m (hit wall_press); LOS blocked=false; eye inside=false |  |
| M04 | M04-eave | Camera eave: retract same frame, no view through geometry | PASS | arm < 3.1 on first frame; clear line pivot→eye; eye not inside geometry | arm 0.367 m (hit eave_house); LOS blocked=false; eye inside=false |  |
| M04 | M04-doorway | Camera doorway: retract same frame, no view through geometry | PASS | arm < 3.1 on first frame; clear line pivot→eye; eye not inside geometry | arm 0.421 m (hit doorwall_n); LOS blocked=false; eye inside=false |  |
| M04 | M04-recover | Camera eases back out after leaving the wall | PASS | ≥97% arm within 0.22 s | 0.150 s |  |
| M04 | M04-ui150 | Repeat at 150% UI; HUD does not obscure landing | UNVERIFIED | manual check in browser at 150% zoom | UNVERIFIED: needs human visual review on target display |  |
| M05 | M05-q-low | Reachable 1.80 m lip from standing (20 jittered attempts) | PASS | ≥19/20 eligible | 20/20  |  |
| M05 | M05-q-roof-stand | 2.60 m roof from standing is out of reach | PASS | 0/20 | 0/20 (lip # m > # m reach×20) |  |
| M05 | M05-q-roof-jump | 2.60 m open roof becomes eligible during a real jump | PASS | ≥19/20 eligible at some airborne tick | 20/20  |  |
| M05 | M05-q-over | Overreach 3.40 m lip refused even at apex | PASS | 0/20 | 0/20 (top above reach (probe started inside)×20, lip # m > # m reach×20) |  |
| M05 | M05-q-blocked | Blocked roof (no clearance behind lip) refused | PASS | 0/20 | 0/20 (lip # m > # m reach×20, no clearance behind lip (roof_blocker)×20) |  |
| M05 | M05-q-angled | Angled edge (50° to approach) refused | PASS | 0/20 | 0/20 (facing #° > #°×20) |  |
| M05 | M05-q-angled-aligned | Same angled edge, approached square-on: eligible | PASS | ≥19/20 | 20/20 |  |
| M05 | M05-catch | Jump → reach → catch → hang on open roof (20 jittered runs) | PASS | ≥19/20 hang, 0 penetrating ticks | 20/20 hang, penetrating ticks 0 |  |
| M05 | M05-catch-blocked | Invalid catch: blocked roof | PASS | 0/20 | 0/20 hang, penetrating ticks 0 |  |
| M05 | M05-catch-over | Invalid catch: overreach 3.40 m | PASS | 0/20 | 0/20 hang, penetrating ticks 0 |  |
| M05 | M05-catch-angled | Invalid catch: angled edge | PASS | 0/20 | 0/20 hang, penetrating ticks 0 |  |
| M05 | M05-mantle | Hang → explicit Space → mantle onto roof; continuous (no single-tick relocation) | PASS | standing on roof, max per-tick move ≤ 0.12 m, no penetration | end (26.58, 2.62, -0.00) ground; max step 0.092 m; penetrating 0; air→ground→air→reach→hang→mantle→ground |  |
| M05 | M05-hands | Hands locked to the lip while hanging | PASS | ≤ 0.03 m from authored lip | 0.0000 m (anchor-locked; visual hand bones need the rig) |  |
| M05 | M05-mantle-low | Space at 1.80 m wall → mantle_low (20 jittered runs) | PASS | ≥19/20 on top, no penetration | 20/20, penetrating ticks 0 |  |
| M05 | M05-drop | C drops; same-anchor lockout blocks instant regrab; a new jump regrabs | PASS | falls to ground, no auto-regrab, later jump catches | after drop: air→ground; later regrab=true |  |
| M06 | M06-interrupt | Interrupt mantle with a blocker appearing mid-action (20×) | PASS | 20/20 interrupted; all end in valid hang or safe ground, never inside geometry | 20/20 interrupted, 20/20 safe; outcomes ground×20 |  |
| M06 | M06-ladder | Ladder: Space attaches; climb to top exits onto roof; climb down exits at bottom | PASS | top at 4.0 m; back on ground; no penetration | top end y 4.015; bottom end y 0.015; max step 0.095; penetrating 0 |  |
| M06 | M06-vault | Low vault over 0.75 m rail while running (clear takeoff/top/landing swept) | PASS | lands beyond rail, no penetration | end x 27.046; air→ground→vault→ground; penetrating 0 |  |
| M06 | M06-sw-roof | Shift+W into 2.60 m roof: grab wall, climb, pull up (no Space) | PASS | reaches roof top; no penetration; no jump pressed | max y 2.645; end y 0.015; penetrating 0; ground→reach→wallclimb→mantle→ground→air→ground |  |
| M06 | M06-sw-over | Shift+W into 3.40 m wall (unreachable by jump): free-climbs to top | PASS | reaches 3.40 m top; no penetration; no jump pressed | max y 3.445; end y 0.013; penetrating 0; air→ground→reach→wallclimb→mantle→ground→air→ground |  |
| M06 | M06-sw-low | Shift+W into 1.80 m lip: mantle_low | PASS | reaches 1.80 m top; no penetration; no jump pressed | max y 1.845; end y 1.610; penetrating 0; ground→mantle→ground→air |  |
| M06 | M06-sw-ladder | Shift+W into ladder: grabs, climbs, exits on top | PASS | reaches 4.0 m top; no penetration; no jump pressed | max y 4.045; end y 0.022; penetrating 0; ground→ladder→mantle→ground→air→ground |  |
| M06 | M06-sw-rail | Shift+W into rail: vaults | PASS | vault; no penetration; no jump pressed | max y 0.815; end y 0.017; penetrating 0; air→ground→vault→ground |  |
| M06 | M06-sw-rock | Shift+W into rough rock: wall → shelf → step-ups to the top | PASS | reaches the 3.8 m top; no penetration; no jump pressed | max y 3.845; end y 0.015; penetrating 0; air→ground→reach→mantle→ground→mantle→ground→mantle→ground→air→ground |  |
| M06 | M06-sw-eave | Shift+W under 1 m eave overhang: stays on wall, never pulls up through the roof | PASS | on wall below the eave; no penetration; no jump pressed | max y 0.570; end y 0.570; penetrating 0; air→ground→reach→wallclimb |  |
| M06 | M06-sw-blocked | Shift+W at blocked roof: no pull-up into the blocker | PASS | stays on wall below lip; no penetration; no jump pressed | max y 1.410; end y 1.410; penetrating 0; ground→reach→wallclimb |  |
| M06 | M06-sw-letgo | C lets go of the wall (0.5 s no re-grab); open ground sprint never climbs | PASS | falls off wall; open ground: no climb | after C: air→ground→reach→wallclimb; open ground states air→ground |  |
| M06 | M06-leap | Space on the wall: leaps up, then pulls up at the top (3.40 m wall, Space only after grabbing) | PASS | ≥2 leaps, ends standing on top, no penetration, no single-tick jump | 2 leaps; end y 3.415; max step 0.098; penetrating 0 |  |
| M06 | M06-eave | Under an overhang: Space leaps out to the eave lip, hangs, W pulls onto the roof | PASS | leap to lip → hang → on the 2.5 m roof, no penetration | end (5.19, 2.51, 26.00); penetrating 0; max step 0.110; grab wall→climbing up→on wall→leap to lip→hang→mantle_high |  |
| M06 | M06-corner-out | Climbing sideways round an outside corner onto the next face | PASS | outside corner seen, no penetration, no snap | grab wall→climbing up→climbing sideways→outside corner→climbing sideways; end (40.73, 1.17, -4.17); penetrating 0; max step 0.084 |  |
| M06 | M06-walljump | Alley: Space+S leaps to the wall behind; sideways into the end wall takes the inside corner | PASS | wall jump back → inside corner, no penetration | grab wall→climbing up→wall jump back→on wall→climbing sideways→inside corner→climbing sideways; end (43.68, 1.14, 10.86); penetrating 0; max step 0.087 |  |
| M06 | M06-over | Thin 3 m wall (0.4 m): climbs up and over, lands on the far side | PASS | ends on the ground beyond the wall | end (19.29, 0.01, -1.00); penetrating 0; grab wall→climbing up→climb over |  |
| M02 | M02-crawl | Crawl gap 0.85 m: Z crawls through, crouch is refused at the entrance | PASS | crawl exits beyond x 8.3; crouch stops before x 3.0 | crawl end x 15.220; crouch end x 2.705; penetrating 0 |  |
| M02 | M02-crawl-refuse | Release crawl under the 0.85 m gap: stays crawling until clear | PASS | still crawling, no overlap | x 6.232; crawling true |  |
| M02 | M02-slide | Sprint + Ctrl slides under the 0.85 m gap; holding Ctrl ends prone; crawls out | PASS | slide seen, exits beyond x 8.3 prone, no penetration | slide from x 0.632; end x 15.814; prone true; penetrating 0 |  |
| M01 | M01-dodge | Double-tap Space + D: dodge roll to the right, ends standing | PASS | roll ≥ 2 m, standing after | moved 2.901 m; crouched false; state ground |  |
| M01 | M01-parry | Left click: parry stance with an active window (enemies arrive with combat) | PASS | none→recover→active→recover→none | none→recover→active→recover→none |  |
| M07 | M07-swim | Deep pool: float, dive (Ctrl), swim down (camera pitch), rise (Space), surface, climb out at the edge | PASS | float within 6 cm, dives below 0.5 m, surfaces, ends standing out of the water | float err 0.000; deepest sole 0.014; surfaced true; out at (-3.67, 2.61, 19.00); states swim,underwater,mantle,ground; penetrating 0 |  |
| M07 | M07-dive | Run off the 4.5 m diving board: enters fast, goes under, comes back up | PASS | underwater after entry, then surface swim | entry speed 10.767 m/s; underwater true; surfaced true; end y 1.020 |  |
| M05 | M05-visual | Catch/hang/mantle with authored clips: hand bones planted, no root snap | UNVERIFIED | authored ledge_reach/hang/mantle clips + baked pelvis curves | UNVERIFIED: physics above uses provisional paths; visual acceptance needs the rig (A1/A3) |  |
| M06 | M06-rock | Rough rock hold chain with hand-contact clips | UNVERIFIED | hold-contact clips | UNVERIFIED: free climb covers the rock physically (M06-sw-rock); authored hold-to-hold motion needs clips |  |
| M06 | M06-save | Save while hanging reloads at safe anchor | UNVERIFIED | save system (ticket E) | UNVERIFIED: persistence not in scope until ticket E |  |
| A0 | A0-door | Hinged leaf waits while the capsule is in its swing, then completes | PASS | leaf stops, capsule not pushed, opens once clear | blocked=true, leaf held at 24.0°, capsule moved 0.0001 m, completed=true |  |
| A0 | A0-water | Shallow water 0.45 m raises wade flag, clears on exit (hysteresis) | PASS | wading inside, not after exit | wading inside=true; after exit=clear |  |
| A0 | A0-swim | Swim on buoyancy threshold | UNVERIFIED | buoyancy threshold + swim clips | UNVERIFIED: threshold not specified; no swim clips |  |
