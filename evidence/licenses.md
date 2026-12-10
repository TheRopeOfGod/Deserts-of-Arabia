# Licence report — DESERTS OF ARABIA (A0 build)

## Shipped in the browser bundle (runtime dependencies)

| Package | Version | Licence |
|---|---|---|
| @dimforge/rapier3d-compat | 0.21.0 | Apache-2.0 |
| three | 0.187.0 | MIT |

## Build / test tooling (not shipped)

102 packages. Licence counts across all 104: Apache-2.0 24, MIT 66, MPL-2.0 12, ISC 1, BSD-3-Clause 1.

| Direct dev dependency | Version | Licence |
|---|---|---|
| @gltf-transform/core | 4.5.1 | MIT |
| @types/node | 26.6.11 | MIT |
| @types/three | 0.187.0 | MIT |
| @dimforge/rapier3d-compat | 0.12.0 | Apache-2.0 |
| tsx | 4.23.15 | MIT |
| typescript | 7.0.2 | Apache-2.0 |
| vite | 8.4.2 | MIT |

## Art and data assets used by the build

No third-party or downloaded art was added. Every asset below comes from production handoff 01 and was used unmodified; the SHA-256 matches Asset_Manifest.xlsx.

| File | Manifest ID | SHA-256 | Use |
|---|---|---|---|
| production/06_Textures/Chalk_Plaster.png | DOA-018 | `9d9d1dbf898e401ea9a8fdac1a8c8a18644ed3937dde0c106ce5a6c004673e01` | ground-truth handoff asset (client-supplied) |
| production/07_Inventory_UI/Title_Lockup.svg | DOA-028 | `d1954f75fcabf5695ca20164b1c8b2a264c2799ddd0ed729b8a2f5e372463e49` | ground-truth handoff asset (client-supplied) |
| production/02_Characters/Messenger_Turnaround.png | DOA-006 | `2334038b1cb99d3344c178f2727d5abd800cceefa9426821deadef4fe9d8185f` | reference image shown in HUD panel; not a runtime character asset |

Generated geometry (yard blocks, grid texture, diagnostic capsule, labels) is procedural code in this repository.

## Character and animation

- Sami (Traveller Wrap): delivered model; body base from MakeHuman community assets (CC0). Accepted by the owner on 2026-12-10.
- Animation clips: CMU Graphics Lab Motion Capture Database (BVH conversion by B. Hahne). Free for research and commercial use; the raw data may not be resold. Credit: "The data used in this project was obtained from mocap.cs.cmu.edu. The database was created with funding from NSF EIA-0196217." See production/02_Characters/Sami_Game/CREDITS.md.

Also tested against the toolchain: Google Chrome (headless, system install) and Playwright for Python — used only for verification, not distributed.
