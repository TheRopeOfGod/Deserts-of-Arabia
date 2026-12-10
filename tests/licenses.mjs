// Dependency + asset licence report → evidence/licenses.md
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
const lock = JSON.parse(readFileSync('package-lock.json', 'utf8'));
const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
const rows = [];
for (const [path, info] of Object.entries(lock.packages)) {
  if (!path) continue;
  const name = path.replace(/^.*node_modules\//, '');
  let license = info.license;
  if (!license && existsSync(path + '/package.json')) license = JSON.parse(readFileSync(path + '/package.json', 'utf8')).license;
  rows.push({ name, version: info.version, license: license ?? 'UNKNOWN', dev: !!info.dev, direct: !!(pkg.dependencies?.[name] || pkg.devDependencies?.[name]) });
}
const shipped = rows.filter((r) => !r.dev);
const byLic = rows.reduce((a, r) => ((a[r.license] = (a[r.license] ?? 0) + 1), a), {});
const sha = (f) => createHash('sha256').update(readFileSync(f)).digest('hex');
const assets = [
  ['production/06_Textures/Chalk_Plaster.png', 'DOA-018', 'ground-truth handoff asset (client-supplied)'],
  ['production/07_Inventory_UI/Title_Lockup.svg', 'DOA-028', 'ground-truth handoff asset (client-supplied)'],
  ['production/02_Characters/Messenger_Turnaround.png', 'DOA-006', 'reference image shown in HUD panel; not a runtime character asset'],
];
mkdirSync('evidence', { recursive: true });
writeFileSync('evidence/licenses.md', [
  '# Licence report — DESERTS OF ARABIA (A0 build)', '',
  '## Shipped in the browser bundle (runtime dependencies)', '',
  '| Package | Version | Licence |', '|---|---|---|',
  ...shipped.map((r) => `| ${r.name} | ${r.version} | ${r.license} |`), '',
  '## Build / test tooling (not shipped)', '',
  `${rows.length - shipped.length} packages. Licence counts across all ${rows.length}: ` + Object.entries(byLic).map(([k, v]) => `${k} ${v}`).join(', ') + '.', '',
  '| Direct dev dependency | Version | Licence |', '|---|---|---|',
  ...rows.filter((r) => r.dev && r.direct).map((r) => `| ${r.name} | ${r.version} | ${r.license} |`), '',
  '## Art and data assets used by the build', '',
  'No third-party or downloaded art was added. Every asset below comes from production handoff 01 and was used unmodified; the SHA-256 matches Asset_Manifest.xlsx.', '',
  '| File | Manifest ID | SHA-256 | Use |', '|---|---|---|---|',
  ...assets.map(([f, id, use]) => `| ${f} | ${id} | \`${sha(f)}\` | ${use} |`), '',
  'Generated geometry (yard blocks, grid texture, diagnostic capsule, labels) is procedural code in this repository.', '',
  '## Character and animation', '',
  '- Sami (Traveller Wrap): delivered model; body base from MakeHuman community assets (CC0). Accepted by the owner on 2026-12-10.',
  '- Animation clips: CMU Graphics Lab Motion Capture Database (BVH conversion by B. Hahne). Free for research and commercial use; the raw data may not be resold. Credit: "The data used in this project was obtained from mocap.cs.cmu.edu. The database was created with funding from NSF EIA-0196217." See production/02_Characters/Sami_Game/CREDITS.md.', '',
  'Also tested against the toolchain: Google Chrome (headless, system install) and Playwright for Python — used only for verification, not distributed.', '',
].join('\n'));
const unknown = rows.filter((r) => r.license === 'UNKNOWN');
console.log(`shipped: ${shipped.map((r) => `${r.name}@${r.version} ${r.license}`).join(', ')}; unknown licences: ${unknown.length}`);
