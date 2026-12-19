// Terrain shading (2026-12-19 art pass): one material for the whole ground, blended per pixel instead of per
// triangle, so ridges no longer show stair-stepped material edges and the dirt no longer tiles in a visible grid.
//   • dirt (village and tracks), wind-packed sand on the open flats, rocky ground on slopes, bare rock on the
//     steepest faces and the ridge crest (rock is triplanar: no stretching on cliffs)
//   • two scales of the same texture at different rotations + large-scale colour drift break up repetition
//   • the vertex colour (damp near the river, darker hollows) still multiplies through
import * as THREE from 'three';

const NOISE = /* glsl */ `
float tHash(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float tNoise(vec2 p){ vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(tHash(i), tHash(i + vec2(1,0)), u.x), mix(tHash(i + vec2(0,1)), tHash(i + vec2(1,1)), u.x), u.y); }
float tFbm(vec2 p){ return tNoise(p) * 0.55 + tNoise(p * 2.03 + 7.1) * 0.3 + tNoise(p * 4.1 + 3.3) * 0.15; }
vec3 tSamp(sampler2D t, vec2 uv){ return texture2D(t, uv).rgb; }
// two scales, rotated against each other, mixed by low-frequency noise: hides the grid of repeats
vec3 tAnti(sampler2D t, vec2 xz, float s, float m){
  vec2 a = xz / s;
  vec2 b = mat2(0.8, -0.6, 0.6, 0.8) * xz / (s * 2.37) + 0.37;
  return mix(tSamp(t, a), tSamp(t, b), m);
}
vec3 tTri(sampler2D t, vec3 p, vec3 n, float s){
  vec3 w = pow(abs(n), vec3(4.0)); w /= (w.x + w.y + w.z);
  return tSamp(t, p.zy / s) * w.x + tSamp(t, p.xz / s) * w.y + tSamp(t, p.xy / s) * w.z;
}
`;

export function makeTerrainMaterial(maps: { dirt: THREE.Texture; sand: THREE.Texture; rocky: THREE.Texture; rock: THREE.Texture; normal: THREE.Texture }) {
  for (const t of [maps.dirt, maps.sand, maps.rocky, maps.rock]) {
    t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(1, 1);
    t.anisotropy = 8;
  }
  maps.normal.wrapS = maps.normal.wrapT = THREE.RepeatWrapping;
  maps.normal.repeat.set(1 / 3, 1 / 3);
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 1, metalness: 0, normalMap: maps.normal, normalScale: new THREE.Vector2(0.8, 0.8), envMapIntensity: 0.5 });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.tDirt = { value: maps.dirt };
    sh.uniforms.tSand = { value: maps.sand };
    sh.uniforms.tRocky = { value: maps.rocky };
    sh.uniforms.tRock = { value: maps.rock };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vTPos;\nvarying vec3 vTNrm;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvTPos = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvTNrm = normalize(mat3(modelMatrix) * objectNormal);');
    sh.fragmentShader = sh.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vTPos;
varying vec3 vTNrm;
uniform sampler2D tDirt, tSand, tRocky, tRock;
${NOISE}`,
      )
      .replace(
        '#include <map_fragment>',
        `{
  vec3 p = vTPos; vec3 n = normalize(vTNrm);
  float big = tFbm(p.xz * 0.012);
  float mid = tFbm(p.xz * 0.06);
  float mixer = smoothstep(0.3, 0.7, tNoise(p.xz * 0.031));
  float slope = 1.0 - n.y;
  float wild = smoothstep(101.0, 112.0, p.x);
  vec3 dirt = tAnti(tDirt, p.xz, 3.0, mixer);
  // the sand: the dry-ground texture bleached and warmed, with faint wind ripples
  vec3 sandT = tAnti(tSand, p.xz, 4.5, mixer);
  float sl = dot(sandT, vec3(0.33));
  float ripple = sin(p.x * 1.9 + p.z * 0.7 + tNoise(p.xz * 0.4) * 5.0) * 0.5 + 0.5;
  vec3 sand = mix(vec3(0.66, 0.47, 0.29), vec3(0.78, 0.58, 0.37), sl) * (0.93 + 0.1 * ripple); // warm apricot sand
  vec3 rocky = tAnti(tRocky, p.xz, 4.0, mixer) * vec3(1.06, 0.95, 0.84); // pull the green out
  vec3 rock = tTri(tRock, p, n, 5.0) * vec3(1.05, 0.93, 0.82);
  float sandW = wild * smoothstep(0.42, 0.66, big + (mid - 0.5) * 0.3) * (1.0 - smoothstep(0.03, 0.09, slope));
  float rockyW = wild * smoothstep(0.03, 0.11, slope + (mid - 0.5) * 0.06);
  float rockW = smoothstep(0.16, 0.32, slope + (mid - 0.5) * 0.1) + wild * smoothstep(10.5, 12.5, p.y + (mid - 0.5) * 2.0);
  vec3 g = dirt;
  g = mix(g, sand, sandW);
  g = mix(g, rocky, clamp(rockyW, 0.0, 1.0));
  g = mix(g, rock, clamp(rockW, 0.0, 1.0));
  // large-scale drift (sun-bleached patches, darker gravel), a little warmer in the wild
  g *= 0.86 + 0.26 * big;
  g *= mix(vec3(1.0), vec3(1.04, 0.99, 0.92), wild);
  diffuseColor.rgb *= g;
}`,
      );
  };
  m.customProgramCacheKey = () => 'doa-terrain-v3';
  return m;
}
