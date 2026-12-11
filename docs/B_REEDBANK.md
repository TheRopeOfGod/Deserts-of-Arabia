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
