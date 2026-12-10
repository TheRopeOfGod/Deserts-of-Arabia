# Acceptance and production status
All gameplay tests start UNRUN. Targets below are proposed sign-off thresholds. Capture real interaction, HUD/debug toggles, browser/hardware, commit, test path, expected/observed and severity. A blocker includes a lost save, duplicate payout, stuck player, wrong-facing knee, major sliding, roof snap, illegible interaction or altered hero silhouette. Repeat failed tests after fixes and rerun adjacent controls.

| ID / phase | Reproduction | Accept when |
|---|---|---|
| M01 / 1 | Fixed-input 10 m walk/jog/sprint at 30, 60 and 120 display fps. Inspect left/right foot plant frames by world-space debug marker. | Endpoints within 0.10 m across rates. Each planted foot drifts ≤0.04 m on level ground. No mirrored knee or speed oscillation. |
| M02 / 1 | Back, strafe, turn 180°, crouch under low ceiling, release, jump, reverse, drop and land. | No standing through ceiling or double jump; sole height within 0.03 m when settled; no persistent bind-pose pop or hyperextended leg. |
| M03 / 1 | Cross steps and slopes at three headings and reverse, press into wall for 3 s. | 0.28 m tread qualifies on marked fixture, 0.36 m rejected. Stable ground on 30°, 52° slides, no access through wall. |
| M04 / 1 | Orbit at a wall, in corner, below eave and through door; repeat at 150% UI. | Camera retracts without revealing the back side of a wall. Head recovers on exit; HUD does not obscure landing. |
| M05 / 1 | Twenty attempts each at reachable lip, overreach, angled edge and blocked roof. Include drop and immediate regrab. | Eligible catch repeatable in ≥19/20 scripted attempts, invalid catch 0/20, planted hands within 0.03 m, no single-frame rooftop relocation. |
| M06 / 1 | Traverse ladder, rock chain, low vault and interrupt mantle with moving blocker. | Continuous capsule sweep, valid supports, safe recovery, no unsupported step or missing floor. Save while hanging reloads at safe anchor. |
| V01 / 2 | Enter all five interiors twice; crowd threshold, close door and leave at closing time; traverse both roofs and bridge. | Reach functional contents and exit every room, no trapping or ceiling/camera clipping, apply private-zone warning only when appropriate. |
| L01 / 3 | Talk to ten people morning, afternoon and after hours; interrupt at a schedule change. | 10/10 offer an option via safe meeting point, correct personal response, resume routine. |
| L02 / 3 | Talk to, feed and approach cat and dog from both sides; repeat feed within cooldown, save and return. | Species-specific response, planted paws, trust persists with no duplicate gain. |
| L03 / 3 | Lead, call, feed, water, groom horse; block path and transfer in/out of range. | No teleport through walls, sensible unreachable response, single item delta; personal horse ID retained. |
| S01 / 4 | Buy, sell, pick up, inspect, equip, unequip, split, drop and transfer items against capacity. | No negative balance or quantity; protected parcel stays safe; total mass and seller stock reconcile. |
| S02 / 4 | Interrupt bread and water animations on each side of the swallow marker. Refill 0.10 L remainder, sprint then rest. | Single exact consumption, refill caps at 1 L, stat changes match dose, stamina recovers. |
| S03 / 4 | Compare shaded and exposed walks, pause, lower survival pressure, test injured gait with loaded pack. | Costs match configuration; paused time consumes nothing; no forced grind on village loop. |
| Q01 / village milestone | Refuse then accept, choose each route, talk or skip guard, knock after dark, deliver twice. | One letter and one payment; decision in journal, recipient available, free exploration continues. |
| Q02 / village milestone | Save at accept, just before/after handover, during climb; reload, race two tabs, simulate failed write, test migration from preceding schema. | No lost slot or doubled reward; previous good recovery, actionable storage failure and correct safe position. |
| P01 / village milestone | Timed full circuit including roofs, busy market and interior; inspect at noon and dusk, check keyboard and subtitles. | Meet performance target in Architecture.md. No floating props, fake lettering, flashing cutouts or orange cast. Show full 1080p footage and frame-time trace. |
| W01 / 5 | Ride walk/trot/canter/gallop, tight turn, blocked dismount, shallow/deep water, camp rest and storm. | Saddle marker drift ≤0.035 m at seat contact, correct hoof sequence, no pass-through, safe fallback. Supplies/time charged once and saved. |
| X01 / 6 | Two settlements via two routes, complete two contract types, disengage from danger and revisit. | Risks and costs differ perceptibly, reputation follows witnesses, no mandatory fight or duplicated entity after streaming. |

## Phase order and exit
1. Character and movement: approved dressed rig plus M01–M06. Diagnostic checks may progress before the rig arrives; dressed acceptance requires footage.
2. First village: V01 and uninterrupted route from stable through the two roofs to lane.
3. Living world: L01–L03 and ten distinctive routines/responses.
4. Survival: S01–S03, inventory, trade, food, water. Integrate the one local contract, journal and save as the **first playable** gate Q01, Q02, P01 before increasing the world footprint.
5. Wilderness: W01, horse riding, camping, day/night, weather, safe random encounters.
6. First inter-settlement adventure: X01, second hub, branching contracts and reputation. Each phase keeps prior gates green.

## Delivery ledger
Delivered: reference analysis, art identity, messenger reference, village art and measured plan, prop models, UI and material samples, data, design, tickets and test definitions. Pending: licensed/commissioned hero, animal and NPC models/rigs/clips, complete building kit, gameplay implementation, in-engine evidence and all phase sign-offs.
