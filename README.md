# DESERTS OF ARABIA

A fictional historical survival adventure for desktop browsers, set in seventh-century Arabia and Mesopotamia. All story people and events are fictional. Shared free with friends and family; not for sale.

You play **Sami**, a courier. Live in the river village of Reedbank, carry your first letter, then ride Ash over the ridge or round by the farm road to the upland village of Thamila, taking delivery jobs between the two.

Stack: Three.js + TypeScript + Rapier 3D (WASM) + Vite.

## Run

```bash
npm ci
npm run dev                      # http://localhost:5173/  → title screen (New journey / Continue / Load)
npm run build && npm run preview # production build on http://localhost:4173/
```

Click the game to capture the mouse. Esc pauses. Saves go to your browser (IndexedDB). Settings (Esc → Settings) has sound volume and a graphics switch: High (sky haze, bloom, colour grade) or Low for older laptops; `?gfx=low` forces Low.

| URL | What it opens |
|---|---|
| `/` | The game: Reedbank village, title menu |
| `?play=1` | Skip the title (fresh journey) |
| `?map=yard` | The movement test yard (developer scene, replays) |
| `?replay=boat_theft` | Replays (also in the in-game Replay menu, F3) |

## Controls

WASD move · mouse look · Shift sprint · Q walk · Space jump · Ctrl tap crouch / hold prone / while sprinting slide · Space ×2 + direction dodge roll · left click parry · F strike · E interact (talk, doors, knock, boats, refill, rest, Ash) · I / Tab inventory · J journal · M map · Esc pause / close

- **Climb:** hold Shift+W into a wall (W/S up/down, A/D sideways, Space leap, Ctrl let go). Jump at a roof edge to catch it.
- **Swim and dive:** walk into deep water; Ctrl dives, Space surfaces.
- **Boats:** E beside a moored boat takes it (it's theft — people may see). W/S row, A/D turn, Shift hard strokes, E step ashore.
- **Road fights:** robbers may block the road (more often at night, or when you carry a valuable delivery). Fight, pay or run. In a fight, watch for the **!** when a man raises his club: left click just before the blow parries it and staggers him, then F lands a heavy blow. Space ×2 + direction rolls clear. Nobody dies: beaten men run, and if you are beaten down you lose half your purse and wake later.
- **Riding Ash:** untie him (E → take the lead rope), then E → mount. Q walk, W trot, Shift canter, hold Shift to gallop, E get down.

Developer keys: F1 collision overlay · F2 settings and remapping · F3 developer HUD · F6 body switch.

## Test

```bash
npm test               # headless: movement (run.ts), village and boats (village.ts),
                       # living village / survival / first delivery (living.ts), riding / wilderness / contracts / saves (journey.ts),
                       # road combat (combat.ts)
npm run test:browser   # headless Chrome checks
```

## Layout

- `src/config` tuning
- `src/input` intent, live input, remapping
- `src/motor` fixed-step character controller (walk, climb, swim, boat, ride)
- `src/traversal` climbing and ledges
- `src/simulation` worlds (yard, Reedbank, wilderness and Thamila), stepper, replays
- `src/game` clock, needs, inventory, trade, villagers, animals, dialogue, quests, contracts, travel, saves
- `src/ui` rendering, Sami, villagers and animals, HUD
- `production/` design package and assets
- `docs/` phase reports (start with `docs/PHASES_3_6.md`)
- `tools/` asset builders (Blender scripts, texture fetchers)
- `tests/` automated checks

## Credits (all free)

- **Villagers and road bandits:** MakeHuman bodies via MPFB2 (CC0), rebuilt onto the villager skeleton by `tools/build_makehuman_villagers.py`.
- **Animation:** Quaternius — Universal Animation Library (CC0); earlier villager bodies: Universal Base Characters (CC0).
- **Motion capture:** CMU Graphics Lab Motion Capture Database (free for any use).
- **Textures, HDRI and props:** Poly Haven (CC0). See `production/06_Textures/PolyHaven/CREDITS.md`.
- **Sky, haze, colour grade and all sound:** made in code for this project (three.js Sky shader, Web Audio synthesis) — no sound files.

Sami, the villagers' clothing and the animal stand-ins were built for this project; see the CREDITS files under `production/`.
