# A1 intake review: `Sami_Traveller_Wrap` (delivered 2026-12-10)

**Verdict: technically sound skinned courier, ready for in-game review. Not yet A1-accepted.** Outfit differences from the approved turnaround need **your design decision**, and the delivery has review clips only, not the 24 game clips.

Files are archived unmodified in `production/02_Characters/Sami_Traveller_Wrap/`:

| File | SHA-256 |
|---|---|
| Sami.glb | `4292a5c5c5795a43934b39d33728e01b72759efc84a136292abe8ebddef683d9` |
| Sami.blend | `61222e7766d6bf0c05c2aca50bf2c3c4dc799b1cc22b536ddb81f91f2e547d14` |
| Readme.md · Wrap_Review.mp4 · Wrap_Views.jpg | see `git log` |

Review scene: `npm run dev` → `http://localhost:5173/review.html`. It is a separate page; the motor, capsule, camera and yard are unchanged, as the Readme asks.

## Machine checks (`npm run check:rig`)

| Check | Result |
|---|---|
| Skinned mesh, 163 joints (MakeHuman default skeleton) | PASS. Every role the brief lists is present (root, pelvis, spine, chest, neck, head, clavicles, arms, wrists, legs, feet, toes) |
| Height | PASS: 1.718 m (target 1.72) |
| Root at floor midpoint, sole plane, faces +Z | PASS: soles 0.008 m, eyes toward +Z, left side on +X |
| Uniform positive scale, no mirroring | PASS |
| ≤ 4 normalised weights | PASS |
| Sidedness | PASS: strap over the right shoulder, satchel on the left hip (x +0.11…+0.24), waterskin on the right (x −0.21…−0.12) |
| Sockets `hand_R`, `hip_L`, `flask_R`, saddle seat | **FAIL: absent.** These can be defined game-side as offsets from the `wrist.R`/hip bones if you prefer not to re-export. |
| LOD0 budget 15–24k triangles | **FAIL: 63,057** (skin 15.6k, beard 10.3k, wrap layers 14.8k) |
| ≤ 3 material draws | **FAIL: 19 materials, 31 mesh parts.** Needs an atlas/merge pass for the game. |
| Phase-1 clips | **FAIL: 0/24.** Only `Relaxed_stand` (pose) and `Captured_walk_review` (one-shot, root travel) |

## Captured walk, measured in the review scene (game light rig)

- Travels 3.73 m along +Z in 2.63 s (≈ 1.42 m/s; spec walk speed 1.45).
- Planted-toe drift: L 0.011 m, R 0.030 m (M01 limit 0.04). Knee-pole violations: 0 of 162 samples.
- One-shot with root travel, not loopable, so it can't drive the motor or a 10 m walk. As the Readme says, it is a review clip.

## Visual comparison with the approved turnaround (`evidence/a1/compare_turnaround.png`)

| Feature | Turnaround (approved) | Delivered | Status |
|---|---|---|---|
| Face, short beard | ✓ | ✓ close match | OK |
| Head wrap | Cream/off-white wrap, two short tied ends at the back | Olive linen wrap with a full nape drape; no tied ends | **Changed. Your call.** |
| Mantle | Muted green capelet; rear panels split with a dark triangle | Green capelet, darker; rear reads as one panel, no visible split | **Missing rear split** |
| Tunic | Charcoal-brown, below the knee, front split, sleeves to mid-forearm | Near-black, hem ≈ 0.61 m (above the knee), long dark sleeves | **Shorter and darker** |
| Trousers | Loose, gathered at the ankle | Slim, straight | **Changed** |
| Satchel / strap | Large leather satchel, left hip; strap over the right shoulder | Same sides, much smaller satchel (≈ 0.13 × 0.19 m) | Sides OK; size smaller |
| Water container | Large round gourd, right hip | Small waterskin, right hip | Side OK; much smaller |
| Shoes | Flat leather | Flat leather, stacked sole | OK |

**Lighting:** textures load correctly in-browser (sRGB albedo, no alpha sorting problems in the beard). In the game's light rig the outfit reads darker than in the artist's Blender preview. There are no normal or ORM maps, so cloth looks flat at close range.

## Licences and provenance

- **Body:** MakeHuman community assets, marked CC0 in the Readme. Accepted, with the URLs recorded.
- **Review walk:** CMU mocap subject 07 trial 01 via the cgspeed BVH conversion. CMU's stated terms allow the data inside commercially sold products but forbid reselling the data itself, even converted. That makes it usable for shipping, provided the credit is kept. Note that a separate FBX re-conversion of the same database is published under CC BY-NC; don't substitute that one.

## What's needed to close A1

1. **Your design decision** on the wrap, trousers, tunic length/colour, the mantle rear split, and satchel/gourd size. Either accept the changes as the new approved look, or ask for a revision toward the turnaround.
2. **The 24 phase-1 clips:** in place, with contact metadata, per `docs/A1_ASSET_CONTRACT.md`.
3. **A game-ready export:** ≤ 24k triangles and ≤ 3 materials (atlas), plus sockets. I can do the atlas/merge and sockets here in Blender if you want, without touching the design.

## Decisions (2026-12-10)

- **Outfit ACCEPTED by the owner as Sami's approved look.** It supersedes the turnaround for: the olive traveller's wrap with nape drape, slim trousers, the shorter near-black tunic, the one-piece mantle back, and the smaller satchel and waterskin. The turnaround stays the reference for face, beard, sidedness and proportions. Future reviews compare against `Sami_Traveller_Wrap/Wrap_Views.jpg` and `evidence/a1/stand_*.png`.
- **Free climbing APPROVED** (Shift+W, `PATHS.freeClimb = true`). It replaces the brief's anchors-only climbing rule.
- **Next:** a game-ready export (≤ 24k tris, ≤ 3 materials, sockets) with no design change, and CMU-mocap locomotion clips retargeted onto his skeleton.

## Game export and clips (2026-12-10)

- **`production/02_Characters/Sami_Game/Sami_game.glb`:** 23,808 triangles, 3 baked 2048² atlas materials, sockets `hand_R`, `hip_L`, `flask_R` and `saddle_seat`. **All `npm run check:rig` checks pass**, including all 24 phase-1 clip names. It renders nearly identically to the delivery (`evidence/a1/source_vs_game.png`).
- **24 clips** are retargeted from CMU mocap, the same database the artist used for the review walk (`CREDITS.md`, `clips.json`). The retarget aligns bone directions between the CMU T-pose and Sami's A-pose, uses two-axis alignment for hands and feet, and keeps Sami's own spine curve.
- **In the yard,** Sami is now the default body (M cycles Sami / mannequin / capsule). The motor chooses the clip and its rate from actual speed, direction, crouch, air state and traversal action.
- **Known gaps, honestly stated:**
  - CMU has no real hang, no high mantle and no fast ladder climb. `hang` is an arms-overhead stand, both mantles are step-up takes, and the ladder clips are a slow careful climb played up to 3.5× to match the game's climb speed.
  - Hands are not IK-locked to ledges or rungs yet.
  - Run speed in the capture is 3.3 m/s, so sprinting at 5.2 m/s plays it 1.6× fast.
  - Foot-plant drift inside the game (M01 with IK) is not measured yet.
  - Real-time frame rate on a target laptop is unverified.

### Posture fix (2026-12-10, owner feedback: "leaning forward")
The CMU performers' reference poses carried a forward pitch: standing idle had the hips 10° ahead of the feet, the sprint 19°. Every clip now gets:
1. A whole-body pitch correction about the hips, putting the feet back under him. Targets: standing and walking 0–2°, jog 5°, sprint 8°.
2. A spine-base correction for the upper-body hunch. Targets: about his rest posture when standing and walking, 13–16° when running, 28° when crouching (it was 52–57°).

Climbs, mantles, vaults, drops, takeoff and hard landing keep their captured lean. The source and target values per clip are in `clips.json` (`body_lean_*`, `lean_*`).

### Second round of owner feedback (2026-12-10): "ass out", no jump animation, climbing stops at edges
- **Posture:**
  - The first fix tilted only the upper spine, which arched the lower back. The correction now tilts the pelvis and torso together and counter-rotates the thighs, so the feet stay put.
  - Limbs are retargeted by joint-to-joint lines (hip→knee→ankle, shoulder→elbow→wrist) because Sami's split limb bones aren't collinear.
  - Measured in the raw CMU data, the performers stand with one knee bent 24–33°. Idle now uses the straightest 2 s standing window across 6 CMU idles (111_28, 13.8–15.8 s).
- **Jump:** takeoff, rise and fall now come from a running leap (CMU 49_04): 65° knee drive and arms reaching. The game plays the push-off as he launches.
- **Climbing:**
  - Space on a wall leaps 0.9 m up, capped so his hands stop at the top edge; at the top it pulls him up.
  - Tops too thin to stand on (the 0.4 m walls) are climbed over, and he drops on the far side. The landing spot must be supported across his footprint, not just a corner, so he no longer perches on edges.
- **Tests:** 67 pass · 0 fail · 7 unverified. New: M06-leap and M06-over.

### Third round (2026-12-11): "arch like Raheem Sterling", also when walking/running
- **Cause:** the mocap spine carried a hollow lower back and chest-out extension (idle: about 63° summed over three spine bones). The lean was also measured to the head, which pokes forward in CMU data, so the correction tipped the chest back to compensate.
- **Spine fix (retarget_extract.py):**
  - Each spine, neck and head bone's local rotation is split into a sagittal pitch about the character's lateral axis plus the rest of the rotation.
  - Backward extension is reduced to 0–15% on every clip.
  - Upright clips (stand, walk, run, pivot, jump, soft land) also keep only 15–30% of forward flexion, so the back holds Sami's own rest shape.
  - Crouch, climb, mantle and hard-landing clips keep their forward bend.
  - Twist and side bend are untouched.
- **Lean metric (make_clips.py):** now measured on the chest line, hips → base of neck. Sami's rest pose is 7.9°. Targets: idle 7, walk 8, jog 12, sprint 17.
- **Idle source:** changed to CMU 137_28 "normal wait", 29–31 s. The previous source (111_28) had hands on hips with elbows out. The new window was chosen by a score that combines leg straightness and relaxed hanging arms across 6 CMU idles.
- **Evidence:** evidence/a1/posture_fix_v3.png. 67 pass · 0 fail · 7 unverified; check_rig all pass.

### Fourth round (2026-12-11): "not standing straight", "shoulders up in the air"
- **Shrug:**
  - CMU shoulder joints sit higher than Sami's, so direction-matching his collarbones lifted his shoulders 6–10 cm in every clip.
  - Collarbones now keep his rest shape and copy only the motion (delta method). Shoulders sit 8–12 cm below the base of the neck, against 10.3 cm in his rest pose.
- **Sideways tilt:**
  - The idle actor rested on one leg and turned his hips about 10° during the window. Loop smoothing of a non-cyclic standing window also bent the legs.
  - Idle is now one balanced frame (CMU 137_28 at 30.0 s) held with procedural breathing: chest ±1.2°, collarbones ±0.8°, hips ±3 mm.
  - The forward and sideways corrections now use the hips' own axes. Hip roll is 0.0° in idle and ≤2° in locomotion.
- **Evidence:** evidence/a1/idle_three_views.png. 67 pass, check_rig all pass.

### Fifth round (2026-12-11): "invisible ladder", Assassin's Creed edge leap, crawling. Free sources only (owner: nothing paid)
- **Climbing:**
  - Wall climb no longer plays ladder clips. The body takes the CMU 01_04 hang pose.
  - `ClimbRig` ray-casts each hand and foot onto the real collision surface: walls, rock, and the top edge near the top.
  - Limbs stay planted and step in diagonal pairs (left hand + right foot, then right hand + left foot) when they drift 0.20 m from their rest grip. Swinging limbs arc off the surface, and the IK is analytic two-bone with elbow and knee poles.
- **Eave leap-to-lip:**
  - New authored anchor `eave_lip` on the eave roof edge (2.5 m).
  - On a wall, Space looks for a lip 0.1 below to 1.3 m above the hands and up to 1.6 m out. It sweeps out from under the overhang, then up, hangs on the open side, and W pulls onto the roof. Test M06-eave.
- **Crawl:**
  - Z toggles crawl: capsule 0.72 m, 0.6 m/s, camera pivot 0.55 m.
  - Rising waits for clearance. No climbing starts from a crawl.
  - Fixture: 0.85 m crawl gap at z −25. Tests M02-crawl and M02-crawl-refuse.
- **Clips:** hang (CMU 01_04), crawl_f / crawl_idle (CMU 111_03), mantle_low (Quaternius ClimbUp_1m), roll (Quaternius Roll, played on fast hard landings).
- **Bridge:** Quaternius UAL (UE-mannequin skeleton) feeds into retarget_extract.py through a bone-name map. Hand-authored clips skip the spine clean-up.
- **Results:** 70 pass · 0 fail · 7 unverified. check_rig all pass. Evidence: evidence/clips/sami_climb_crawl.mp4.

### Sixth round (2026-12-11): one Ctrl key, slide, flat prone crawl, double-tap dodge, left-click parry
- **Controls:**
  - Left Ctrl (`stance`) replaces C and Z. Tap: stand ↔ crouch (from prone: up to a crouch). Hold 0.35 s: prone.
  - Shift+W + Ctrl: one slide. Still held at the end: prone; released: crouch.
  - On walls, ladders and hangs, Ctrl lets go.
  - Space double-tapped within 0.28 s with W/A/S/D held: dodge roll that way. The first tap's hop converts into the roll.
  - Left click: parry (0.45 s; active window 0.04–0.24 s, reported as telemetry `parry`). It needs enemies (combat ticket) to matter.
- **Browser safety:**
  - Ctrl+W/T/N cannot be blocked by a normal page. Clicking into the game now requests fullscreen + Keyboard Lock (Chrome/Edge), which can.
  - The HUD warns when Ctrl is unsafe. Other Ctrl combos are preventDefault-ed while pointer-locked.
  - Settings key bumped to `doa.input.v2`, so old C/Z bindings reset.
- **Prone:** capsule 0.57 m, 0.95 m/s, camera pivot 0.45 m. Body: `prone` clip (relaxed idle frame pitched 88° flat, head lifted 55°). `ProneRig` moves elbows and knees in diagonal pairs onto the ray-cast ground (army crawl).
- **Slide:**
  - Entry above 2.6 m/s at max(1.1 × speed, 5.6 m/s), decelerating 5 m/s² for up to 0.9 s, direction locked.
  - The body is low (prone capsule), so a slide passes under the crawl gap.
  - Clips: Quaternius Slide_Start / Slide_Loop / Slide_Exit.
- **Dodge:** 6.2 → 2.2 m/s over 0.55 s, crouch capsule, Quaternius Roll. Parry clip: Quaternius Sword_Block as an unarmed guard.
- **Tests:** M02-slide, M01-dodge, M01-parry. 73 pass · 0 fail · 7 unverified.

### Seventh round (2026-12-11): turn corners and jump between walls while climbing
- **Outside corner:**
  - Climbing sideways, the face ahead ends. A ray from beyond the edge, behind the old face plane, finds the side face.
  - He swings round via a point just outside the edge (0.4 s, swept) and keeps climbing on the new face.
- **Inside corner:** a climbable wall within 0.1 m of the capsule in the travel direction (normal at more than 60° to the current one) → step onto it (0.28 s).
- **Wall jumps:**
  - Space+A/D: leap sideways to another wall within 3.2 m facing back. Otherwise, hop 1.1 (or 0.8) m further along the same face.
  - Space+S: jump back across to a wall behind (up to 3.2 m), landing 0.15 m higher. Arced, swept path.
  - The climb rig stays on through all of these.
- **Fixtures:** corner block 3 × 3 × 3.4 m at (40, −6); alley of two 4 m walls 2.2 m apart with a closed east end at z 10.2–12.4.
- **Tests:** M06-corner-out, M06-walljump. 75 pass · 0 fail · 7 unverified.
- **Known:** in a 2.2 m alley the follow camera has little room and comes very close. Camera tuning for narrow lanes goes into the village phase.

### Eighth round (2026-12-11): swimming and diving. Owner then accepted phase 1 ("im good now … continue to phase 2")
- **Swim mode:**
  - Starts when the water over the soles is ≥ 1.3 m. Surface swim floats the soles 1.38 m under the surface (head and shoulders out). Camera-relative, 1.3 m/s (Shift 2.1).
  - Tap Ctrl to dive (duck-dive push). Underwater, W follows the camera pitch, Space rises, tap Ctrl again to surface. Speed 1.6 m/s (Shift 2.4).
  - Breath lasts 25 s, then he is forced up. It shows in the HUD.
  - Landing in deep water faster than 4.5 m/s plunges him under first.
  - He walks out when it gets shallow with floor underfoot, or swims into an edge up to 0.9 m above the surface to climb out (mantle). Shift+W into a wall from the water grabs it.
- **Fixture:** deep pool 8 × 10 m (raised basin, walls 2.6 m, water 2.4 m) with steps to a rim landing, plus a 4.5 m diving tower with a ladder and a board.
- **Clips:** Quaternius Swim_Fwd_Loop / Swim_Idle_Loop (CC0). The body pitches with underwater velocity, and a fall from height into deep water turns head-first. Pitch pivots at the hips.
- **Tests:** M07-swim, M07-dive. 77 pass · 0 fail · 7 unverified. Evidence: evidence/clips/sami_swim_dive.mp4.
- **Status:** phase 1 (A0–A3) accepted by the owner on 2026-12-11.
