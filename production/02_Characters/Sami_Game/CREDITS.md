# Sami game export: sources and credits

**Model (2026-12-19 redesign, at the owner's request):** a new MakeHuman face and body (MPFB2, CC0: base mesh, macro and face targets, default skeleton weights, low-poly eyes) fitted onto Sami's existing skeleton by `tools/build_sami_v2.py`. The skin, brows, beard and hair are painted by that script. The outfit is re-coloured (cream tunic, sand trousers, faded-indigo wrap and neckline, madder-rust mantle) and the wrap is refitted to the new head.
**Input:** `source_v1/Sami_game_v1.glb`, the earlier game export of `Sami_Traveller_Wrap/Sami.blend` (accepted 2026-12-10, exported by `tools/build_game_sami.py`).

**Animation:** retargeted with `tools/retarget_extract.py` and `tools/make_clips.py` from the CMU Graphics Lab Motion Capture Database, BVH conversion by Bruce Hahne (cgspeed, 2010 release), via github.com/una-dinosauria/cmu-mocap.

> The data used in this project was obtained from mocap.cs.cmu.edu. The database was created with funding from NSF EIA-0196217.

Terms, from the conversion's READMEFIRST: CMU places no restrictions on use of the original dataset, and the conversion adds none. The CMU site states the data may be included in commercially sold products but may not be resold directly, even in converted form. Keep the acknowledgement above in the game credits.

| Clip | Source segment | Length | Type | Speed (m/s) | Note |
|---|---|---|---|---|---|
| `idle` | CMU 140_06 (cgspeed BVH), 0.20–2.00 s | 1.80 s | loop | 0.0174 |  |
| `walk_f` | CMU 35_01 (cgspeed BVH), 1.30–2.40 s | 1.10 s | loop | 1.139 |  |
| `walk_b` | CMU 136_25 (cgspeed BVH), 6.53–8.13 s | 1.60 s | loop | 0.5043 |  |
| `walk_l` | CMU 141_33 (cgspeed BVH), 4.13–5.03 s | 0.90 s | loop | 0.4481 |  |
| `walk_r` | CMU 141_33 (cgspeed BVH), 4.13–5.03 s, mirrored | 0.90 s | loop | 0.4481 |  |
| `jog_f` | CMU 35_17 (cgspeed BVH), 0.30–1.07 s | 0.77 s | loop | 2.7853 |  |
| `sprint_f` | CMU 09_01 (cgspeed BVH), 0.00–0.70 s | 0.70 s | loop | 3.3263 |  |
| `pivot_l` | CMU 69_16 (cgspeed BVH), 1.70–3.30 s | 1.60 s | one-shot |  |  |
| `pivot_r` | CMU 69_18 (cgspeed BVH), 2.70–4.00 s | 1.30 s | one-shot |  |  |
| `jump_takeoff` | CMU 16_01 (cgspeed BVH), 0.53–1.07 s | 0.53 s | one-shot |  |  |
| `rise` | CMU 16_01 (cgspeed BVH), 1.07–1.27 s | 0.20 s | one-shot |  |  |
| `fall` | CMU 16_01 (cgspeed BVH), 1.27–1.47 s | 0.20 s | one-shot |  |  |
| `land_soft` | CMU 16_01 (cgspeed BVH), 1.47–1.93 s | 0.47 s | one-shot |  |  |
| `land_hard` | CMU 16_03 (cgspeed BVH), 2.00–2.70 s | 0.70 s | one-shot |  |  |
| `crouch_idle` | CMU 136_09 (cgspeed BVH), 1.70–2.40 s | 0.70 s | loop | 0.0821 |  |
| `crouch_walk` | CMU 136_09 (cgspeed BVH), 3.60–4.93 s | 1.33 s | loop | 0.8031 |  |
| `ladder_up` | CMU 14_33 (cgspeed BVH), 2.90–4.70 s | 1.80 s | loop | 0.1176 climb 0.18 |  |
| `ladder_down` | CMU 14_33 (cgspeed BVH), 7.70–9.30 s | 1.60 s | loop | 0.1312 climb -0.2485 |  |
| `ledge_reach` | CMU 13_10 (cgspeed BVH), 0.00–0.60 s | 0.60 s | one-shot |  |  |
| `hang` | CMU 13_10 (cgspeed BVH), 2.00–3.50 s | 1.50 s | loop | 0.1991 | arms-overhead stand used as hang (no hang capture in CMU) |
| `mantle_low` | CMU 40_07 (cgspeed BVH), 11.20–12.40 s | 1.20 s | one-shot |  |  |
| `mantle_high` | CMU 40_06 (cgspeed BVH), 2.50–3.60 s | 1.10 s | one-shot |  | second step-up take; no high mantle capture in CMU |
| `vault` | CMU 40_07 (cgspeed BVH), 17.60–18.80 s | 1.20 s | one-shot |  |  |
| `drop` | CMU 81_12 (cgspeed BVH), 1.20–2.40 s | 1.20 s | one-shot |  | CMU "jump backwards off ledge" |

All clips are in place: horizontal root travel is removed and recorded as `travel_m`. For mantle/vault/drop, the full root path is kept in `root_curve`. Foot plant windows are in `contacts`.

**Additional animation (preview clips q_*):** Quaternius — Universal Animation Library 1 & 2, Standard editions, CC0 1.0 (public domain); credit given voluntarily. https://quaternius.com
- hang: CMU 01_04 (playground hang). crawl_f / crawl_idle: CMU 111_03 (crawling). Same CMU credit and licence as above.
- mantle_low: Quaternius UAL2 ClimbUp_1m. roll: Quaternius UAL1 Roll. CC0.
- Wall climbing: procedural hand and foot placement (src/ui/climbRig.ts) over the CMU hang pose. No wall-climb capture is used; none is available free.
