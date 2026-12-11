// Pack Poly Haven .gltf (+ .bin + textures) into single .glb files so Vite bundles them. CC0.
import { NodeIO } from '@gltf-transform/core';
import { readdirSync, existsSync } from 'node:fs';
const dir = 'production/04_Environment/PolyHaven';
const io = new NodeIO();
for (const id of readdirSync(dir)) {
  const src = `${dir}/${id}/${id}.gltf`;
  if (!existsSync(src)) continue;
  const doc = await io.read(src);
  await io.write(`${dir}/${id}.glb`, doc);
  console.log('packed', id);
}
