# Phases 3–6: living village, survival, first delivery, wilderness, Thamila

Open the game at `localhost:5173` (village, title menu). `?play=1` skips the title. The movement yard stays at `?map=yard`.

## What is in

### Phase 3: Living world (ticket C)
- **Ten Reedbank people** (`production/09_Dialogues/Reedbank_People.json`):
  - They follow their 06:00 / 18:00 / 22:00 schedules to personal spots per activity (`src/game/people.ts`).
  - They walk a 0.5 m walkability grid built from the physics world, using A* with wall clearance (`src/game/nav.ts`).
  - They open doors on the way and close them behind them.
  - When the player blocks them they wait, then route around and say "Excuse me".
  - Each has a kinematic capsule, so you cannot walk through anyone (`src/game/npcs.ts`).
- **Talking:**
  - E on anyone stops them where they are and turns them to you. They resume afterwards.
  - The authored dialogue graph runs with its context order: witnessed trespass → urgent thirst → after hours → repeat visit (`src/game/dialogue.ts`).
  - Directions and rumours are personal.
  - Extra options per person: trade, beds, asking about Ash, contracts.
- **Night:**
  - Building doors are barred 22:00–06:00.
  - E on a barred door knocks. A resident comes to the inside threshold, opens the leaf and talks ("I can spare a word at the door").
  - You can always let yourself out.
  - The guesthouse lets in a paying guest.
- **Private zones:** Warda's shelf and counter, the ferry house back room, the finished rolls, the guest bedding and the tack alcove.
  - An owner who can see you (range, facing, line of sight) warns you.
  - Staying costs household trust once a day and starts a rumour.
  - Rumours spread at the next schedule change; unwitnessed acts have no consequence.
  - Choosing "I should have knocked" makes amends.
- **Animals** (`src/game/animals.ts`):
  - **Fig (cat):** sleeps on the shop sill, takes shade at noon, wanders the lane later. She backs off from fast approaches, eats only after you step back, and you can watch her tail before reaching out.
  - **Reed (dog):** keeps the ferry crew's day. He never forces proximity. Three separate days of kindness → he follows on invitation.
  - **Ash (horse):** tied at the post. Call, lead, feed, water at the trough, groom (Sahl gives you the brush) and tie.
  - Trust and feeding days persist.
  - **Stand-ins:** the animals are procedural models built from joint skeletons with procedural gaits (walk four-beat, trot diagonal, canter three-beat, gallop four-beat). They are placeholders until real rigs are available (see Limitations).
- **Villager models:** Quaternius *Universal Base Characters* (CC0), dressed by `tools/build_villagers.py`.
  - Garments are generated from the body surface on the same skeleton: tunic, long or knee robe, trousers, turban, skullcap, scarf, mantle, sash, beard.
  - Covered body regions are hidden, so nothing pokes through.
  - Each villager has a combination and a natural-dye palette (madder, indigo, weld, walnut, undyed linen).
  - Animation is the Universal Animation Library, sharing the same skeleton: idle, walk, talk, sit, kneel-work, harvest, fold-arms, push and more.
- **Day and night:**
  - One game minute = one real second (24 real minutes per day).
  - The sun moves east → south → west.
  - Night has a starfield, moonlight and oil lamps at the doors.

### Phase 4: Survival and trade (ticket D)
- **Needs** (0–100: health, satiety, hydration, energy, stamina):
  - Rates are per real minute: thirst 1/min, doubled in exposed midday heat and cancelled by shade (ray toward the sun).
  - Stamina drains 11/s sprinting and recovers 14/s after 1 s at walking pace.
  - Low hydration caps recovery before any health loss.
  - Paused screens consume nothing.
  - A reduced-pressure setting halves hunger and thirst.
- **Inventory** (`src/game/state.ts`):
  - Stacks with stable ids; mass with slowing above 12 kg and a hard cap at 18 kg.
  - Inspect, eat, drink (0.25 L steps scaled to what remains), equip/unequip, split, drop, and transfer to Ash's panniers when he is near.
  - Delivery items are protected from sale and discard.
  - Refill at the public jar, the trough and the wells, capped at 1 L.
- **Trade:**
  - Warda (dates, bread, a waterskin), Nadim (bread, a bed), Salma (bowls, jars), plus Thamila's baker, trader and innkeeper.
  - One validated transaction checks stock, purse, carry capacity and opening hours.
  - Both totals are shown before you confirm.
  - Mild discount at trusted shops.
- **Rest:** on permitted mats; a prompt warns before resting through a deadline.

### First playable: the Second Tally, journal, saves (ticket E)
- **The Second Tally:**
  1. Mira offers the folded tally. Refusing leaves it open.
  2. Accepting adds the unique letter.
  3. Idris at (67, 59) recognizes the workshop cord once and asks who sent you: name Mira or decline.
  4. Hala takes it from your hand. You may name the watchman (only if he asked) or keep the journey private.
  5. Payment of 3 dirhams happens once, keyed by event: repeats return the result without paying again.
  6. The journal records the branch, and the save is committed.
- **Journal:** sender, addressee, promise, last reliable lead, a log, and your standing per household.
- **Map:** landmarks revealed on visit, your position and heading, and a pin you click to place (also shown on the compass).
- **Saves** (`src/game/save.ts`), IndexedDB `deserts-of-arabia`:
  - One transaction writes the slot and moves the previous good snapshot to `backups`.
  - A revision guard refuses a stale write from a second tab.
  - Migrations run v1 → v3, then validation rejects non-finite positions, negative quantities or duplicate item ids, falling back to the backup.
  - A failed write keeps progress in memory, shows "NOT SAVED", and lets you retry.
  - Saving during a climb stores the last safe grounded anchor.
- **Menus:** title (Continue only when a slot exists, New journey, Load journey, Settings), pause (Esc), and settings: reduced pressure, toggle sprint, subtitles/captions, reduced camera motion, text 100/125/150 %.

### Phase 5: Wilderness (ticket F)
- **The east gate:** stays barred until the Second Tally is delivered, then Idris unbars it.
- **The land beyond:** a Rapier heightfield shares one height function with the visible terrain (`src/simulation/world2.ts`):
  - the river continuing east behind bluffs;
  - a rocky ridge whose crest is a 2.2 m rock band — climbable on foot, impassable for a horse;
  - the farm road round the south with date palms (shade), a well and a flood wadi.
- **Riding Ash** (`Motor.rideStep`):
  - Mounting needs Ash untied and still, with room on one side; a failed approach changes nothing.
  - Gaits: Q walk 1.7, default trot 3.8, Shift canter 6.6, Shift held for a gallop 11 m/s.
  - Horse stamina is used at the canter and gallop.
  - Turning is tighter at low speed.
  - The body ball stops on walls, fences and rocks; the hooves follow the ground by probe.
  - Ash refuses slopes over 35°, drops over 1.6 m and water deeper than 0.95 m.
  - Dismounting tries one side then the other, else you stay mounted.
  - The rider sits astride with a trot rise and a gallop lean.
- **Camping:**
  - Pitch a mat only on dry, open, level ground: not in a village, a flood channel, beside a doorway or on the wet bank.
  - Wind, shade and nearness to the road are shown before committing.
  - Fire burns fuel; warm bread goes further. Sleep in 2-hour watches, and tend Ash at camp.
- **Weather** on a slow clock (clear / windy / dust): dust fronts close the view, add thirst, and are announced as captions.
- **Road events** with a shared cooldown, each with an exit:
  - a rival courier selling a gully shortcut;
  - an old traveller needing water;
  - a dust front (shelter or push on);
  - at night with a valuable purse on the farm road, a would-be thief — run, hand it over or talk; no fight is required.

### Phase 6: Thamila and contracts (ticket G)
- **Thamila**, beyond the ridge: four buildings from the same kit (rest house, bakery, storehouse, healer's house), a well and palms.
  - Six residents with schedules: Hind (innkeeper), Bakr (baker), Bishr (trader), Yamna (healer), Sabra (goatherd).
  - Marwan the tollman keeps the ridge pass by day: pay, refuse and go round, or show a sealed letter — which breaches confidentiality and costs trust.
- **Contracts** after the first job (`src/game/contracts.ts`): ordinary, urgent (deadline; late pays half), fragile (condition drops on hard landings, rolls and dives; pay scales with condition), confidential and valuable. Both directions between the hubs; each pays once.
  - Reliable deliveries raise trust with both households and the destination hub.
- **Reputation follows witnesses:**
  - A boat taken where someone can see you costs the owner's household trust and starts a rumour.
  - Unseen, nothing happens.

## Acceptance gates

| Gate | Automated check | Status |
|---|---|---|
| L01 talk to ten at three times | `living.ts` L01-talk-morning / afternoon / evening (all 16 people), L-schedule-evening | pass (headless) |
| L02 cat and dog | `living.ts` L02-cat-dog | pass (headless); animals are stand-ins |
| L03 horse | `living.ts` L03-horse-care | pass (headless); stand-in horse |
| S01 trade/inventory | `living.ts` S01-trade-inventory | pass |
| S02 consume/refill | `living.ts` S02-consume-refill | pass |
| S03 shade/pause | `living.ts` S03-pause-shade | pass |
| Q01 first delivery | `living.ts` Q01-second-tally, B-knock-after-dark | pass |
| Q02 saves | `journey.ts` Q02-migrate-validate | pass for migration and validation; the IndexedDB two-tab race needs a browser run |
| P01 performance/footage | — | not measured on target hardware |
| W01 riding | `journey.ts` W01-ride-gaits, W01-mount-dismount, W-gate-and-band, W-camp | pass (headless) |
| X01 two hubs | `journey.ts` X01-two-routes, X01-contracts, X01-witnesses, X-toll-confidential | pass (headless) |

## Limitations (honest list)
- **Animals:** Ash, Fig and Reed are procedural stand-ins and read as stylised. The free model sites (Quaternius / OpenGameArt) are blocked from the build machine. Fetching real CC0 animal rigs with walk/trot/gallop clips needs the owner's go-ahead (download through their browser).
- **Villager style:** the base bodies are Quaternius' stylised characters. Clothing hides most of the body, but faces are less realistic than Sami's.
- **No audio:** everything audible is captioned (knocks, splashes, wind, calls); no sound files are used yet.
- **Not measured:** performance on the target laptop (P01).
