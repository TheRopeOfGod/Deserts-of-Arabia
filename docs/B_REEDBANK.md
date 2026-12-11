# Ticket B: Reedbank, first village (whitebox pass 1)

Open with `npm run village`, or add `?map=reedbank` to the game URL. The movement yard stays the default map.

## Built from the plan (production/11_World_Design/Reedbank.json, 03_Architecture/Building_Kit.md)
- **Five buildings** at the measured footprints and roof heights: stable, date shop, mat workshop, ferry house, guesthouse.
  - Walls are 0.36 m thick. The south doors are 1.05 × 2.05 m clear, with timber lintels and hinged leaves that swing inward and wait when blocked (existing door system).
  - Doors are opened with E. A public doorway never locks.
- **Interiors:**
  - Stable: two stalls off the aisle, troughs, tack alcove with a low roof.
  - Shop: street counter, stock shelf with jars, screen and private shelf.
  - Workshop: two mat frames, roll shelf, reed bundles, water pot.
  - Ferry house: offset entry, partition with a doorway to the back room, parcel shelf.
  - Guesthouse: sitting bench, bedding recess and platform, supply niche with the plan's bowl.
- **Roof walk:**
  - 12-step exterior stair (0.25 m risers, 1.1 m wide) east of the shop door, from the lane up to the shop roof.
  - Plank bridge at z 55 across the 1 m gap to the workshop roof.
  - East descent by ladder on the workshop's east wall to the lane at (67, 59). New: ladders can now be mounted from the top (stand by it facing out, Space / Shift+W).
  - Walkable roofs with 0.45 m parapets. The guesthouse parapet is 1.0 m, which interrupts any shortcut.
- **River and bank:**
  - River along the north edge, following the plan's curve. Surface −0.3 m, 1.7 m deep, so it can be swum.
  - Wading shelf sloping into the water at the ferry landing.
  - Reed beds along the bank, the ferry raft at (82, 9), and the forked tree at (76, 19).
- **Props:**
  - The delivered Ferry_Water_Jar.glb sits on a waist-high stand at (46, 62). Serving_Bowl.glb is in the guesthouse niche.
  - Palms (trunks collide), awnings, mats, pots and bundles.
  - The hitching post is 1.1 m north of the plan point so the lane line stays clear.
- **Edges:** visible fences on the land sides and the river to the north. Invisible stops sit only behind the fences.
- **Spawn:** (16, 72), facing the stable.

## Tests (tests/village.ts, part of `npm test`)
- **V01-route:** spawn → market lane → shop stair → shop roof → bridge → workshop roof → ladder (from top) → down → lane (67, 59). No penetration, about 30 s.
- **V01-<building> ×5:** open the door, walk to the back of the room, walk out. No penetration.
- The route run also records `src/simulation/village_route.json`, played as the `village_route` replay (evidence/clips/reedbank_route.mp4).

## Not yet (later B passes / phase 3)
- Night knocking, opening hours, private-zone warnings and permission volumes: these need the clock and NPCs (phase 3).
- Final art pass: unique mud-brick and timber materials, parapet caps, beams, windows, LOD agreement.
- Camera tuning for narrow lanes and interiors.
- The Idris encounter at (67, 59).

## Art pass 1 (2026-12-11, owner: "textures and trees look low budget")
Visual layer only (`src/ui/reedbankLook.ts`). Collision is still the whitebox, and all tests are unchanged and passing.
- **Light:**
  - Poly Haven HDRI *goegap* (a desert with rocky hills) for the sky and image-based light.
  - The sun direction is taken from the HDRI's sun and raised to 40°.
  - ACES tone mapping. 4096² shadow map following the player.
- **Materials:**
  - Walls: composited cream lime-mud plaster with partial peels to mud brick, faint cracks, dirt at the wall foot and colour drift. World-space UVs and rounded edges.
  - Roof decks: clay floor scan. Timber: rough_wood. Doors and fences: weathered planks. Mats and shade covers: reed thatch.
- **Terrain:**
  - One continuous ground surface (dry mud scan) with damp darkening and a sloped river bank into a reflective animated river.
  - Worn stony earth along the market lane and the bank path.
- **Architecture:** roof joists (vigas) through the walls, small framed windows with lattice, door posts and sills, rain spouts, reed-thatch roof shades on the stable, ferry house and guesthouse.
- **Vegetation (procedural, original):**
  - Date palms with curved ringed trunks (palm bark scan), leaf-base boots, about 22 arching fronds with a V fold, a dead frond skirt and date bunches.
  - The forked landmark tree with blossom leaf cards. Groves across the river and beyond the fences.
  - Instanced reed beds with plumes along the bank, and dry grass at wall feet and field edges.
- **Props:** Poly Haven clay planters and vases by doorways, plus a table and stools inside.
- **Look-dev stills:** `DOA_MAP=reedbank python3 -I tests/views.py <prefix> "x,y,z,yaw,camYaw,camPitch;…"`.

## Boats (2026-12-11, owner: "historically accurate boats I can steal and row across the map, faster")
- **Four moored boats**, each with an owner (`reedbank.ts` → `course.boats`):
  - Fadil the reed cutter's mashoof (x 30)
  - Umm Salim's mashoof (x 58)
  - the ferryman's mashoof (x 74)
  - the baker's quffa (x 14)
- **mashoof:** the black-bitumen marsh canoe of southern Iraq.
  - Long, narrow and flat-bottomed, with upswept pointed ends.
  - Reed mat floor, two thwarts and a punting pole on board.
  - Paddled kneeling.
- **quffa:** the round reed coracle of the Tigris and Euphrates, sealed outside with bitumen.
  - Slow and spins easily.
  - The paddler sits against the rim.
- **Controls:**
  - **E** near a boat takes it. It is a theft: it is logged in `sim.thefts` and as a `theft:<boat>:from <owner>` event, ready for phase 3 reactions.
  - **W** strokes forward. **S** back-paddles.
  - **A/D** turn (turning tightens with speed).
  - **Shift** gives hard strokes.
  - **E** again steps ashore onto firm ground nearby, or over the side into the water if there is none.
- **Speeds:**

  | Boat | Rowing | Hard strokes |
  |---|---|---|
  | mashoof | 4.2 m/s | 6.5 m/s |
  | quffa | 1.6 m/s | 2.3 m/s |

  For comparison: swimming is about 1.3 m/s and jogging about 3.5 m/s.
- **Physics:** the boat is a floating ball collider at the surface. It will not enter water shallower than 0.45 m, so it stops short of banks and never beaches or climbs out.
- **Visuals:**
  - Sami kneels (UAL Fixing_Kneeling, held) or sits (UAL Sitting_Idle).
  - A single-blade paddle (mijdaf) is worked by two-hand IK. The shaft always runs from the blade over the gunwale, so it never cuts through the hull. The blade enters the water outside the boat, lifts out for the recovery, and is carried high over the boat when switching sides.
  - Each hull has an invisible waterline cap that writes depth only, so the river is never drawn inside a boat.
- **River:** three.js planar-reflection Water. It shows mirrored palms, hills and boats, four drifting ripple layers, sun glint and Fresnel, in a murky green-olive.
- **Under the clothes:** the game body mesh is only head and hands, so cloth-coloured inner forms ride the pelvis, chest, thigh and shin bones. Nothing shows through gaps in the tunic or trousers (for example when prone).
- **Test:** `BOAT-row` in tests/village.ts covers board (theft logged) → row ≥ 20 m → top speed > 5.5 m/s → stays afloat when steered into the bank → steps ashore on dry ground.
- **Replay:** `boat_theft`.
