# DESERTS OF ARABIA

A fictional historical survival adventure, built for desktop browsers. All story people and events are fictional.

Stack (Architecture.md, Decision 01): Three.js + TypeScript + Rapier 3D (WASM) + Vite.

This checkout holds **ticket A0**: the measured movement test yard. It is a test-only scene. The player is a labelled diagnostic mannequin/capsule (not Sami) until Sami's approved rig passes A1 (see `docs/A1_ASSET_CONTRACT.md`).

## Run

```bash
npm ci
npm run dev                      # http://localhost:5173/
npm run build && npm run preview # http://localhost:4173/  (production build; base './', so it works on any nested path)
```

Click the view to capture the mouse. Input clears and the simulation pauses whenever the pointer unlocks or the tab loses focus.

### Reproducible course URLs (fixed-input replays)

| URL query | What it shows |
|---|---|
| `?replay=showcase&loop=1` | Tour of the fixtures |
| `?replay=freeclimb_showcase&loop=1` | Free climb with Shift+W only: 3.40 m wall, sideways, rock |
| `?replay=climb_showcase&loop=1` | Provisional climbing: lip, roof hang/pull-up, drop, refusals, ladder, vault |
| `?replay=m01_jog` (`m01_walk`, `m01_sprint`) | 10 m fixed-input runs on the strip |
| `?replay=m01_jog&fps=30` (or `60`, `120`) | Same replay at a capped display rate; physics stays 60 Hz |
| `?replay=m02_crouch_tunnel` | Crouch under the 1.40 m ceiling; standing up is refused inside |
| `?replay=m02_jump_spam` | No double jump |
| `?replay=m02_door_lintel` | Open the door with E, then jump under the 1.95 m lintel |
| `?replay=m03_step_028_h30` | 0.28 m step at a 30° heading, then reverse |
| `?replay=m03_ramp_52_stand` | 52° slope slide |
| `/review.html` | A1 character review: delivered Sami.glb in the game lighting, front/side/rear/face views, review clips |
| `view=side`, `collision=0`, `overlay=0` | Side camera, collision overlay off, HUD off |

The full list is in the in-game Replay menu and in `src/simulation/replays.ts`. Replays use fixed-step input playback: the script is sampled once per 1/60 s tick, so the result is identical at any display rate.

### Controls (remappable with F2; crouch can be toggle or hold)

**Climb (provisional):** **hold Shift+W into any wall** to climb it (W/S up/down, A/D sideways, C let go; pulls up at the top). Also: Space at the 1.80 m wall · jump at the 2.60 m roof to catch → Space/W up, C let go · Space at the ladder, then W/S · Space while running at the rail to vault. M switches between the mannequin and the capsule.

WASD move (camera-relative) · mouse orbit · Shift sprint · Q walk toggle · Space jump · C crouch · E door · RMB hold / V toggle: precision (face the camera focus, back/strafe speeds) · F1 collision overlay · F3 HUD · 1 / 2 follow / side camera · R respawn

## Test

```bash
npm test               # headless deterministic suite → evidence/test-report.md
npm run test:browser   # headless Chrome: nested base path + reload, 30/60/120 fps, blur/suspend, 150% scale
npm run capture -- showcase follow on evidence/clips/rear_collision_on.mp4
npm run check:rig -- path/to/courier.glb   # A1 intake check against the model brief
npm run licenses       # evidence/licenses.md
```

## Layout

`src/config` tuning (spec values, plus an explicit list of assumptions) · `src/input` intent, live input, remapping · `src/motor` fixed-step kinematic capsule · `src/camera` spring arm with sphere cast · `src/traversal` ledge detection query · `src/simulation` yard data, world, fixed stepper, replays · `src/ui` rendering and HUD · `production/` the unmodified handoff package, including the authoring references · `docs/` reports · `evidence/` test output, clips, logs
