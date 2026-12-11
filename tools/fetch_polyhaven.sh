#!/usr/bin/env bash
# Fetch the CC0 Poly Haven assets used by Reedbank (textures 1k/2k jpg: diffuse, GL normal, ARM; glTF props; HDRI).
# Licence: CC0 1.0 (https://polyhaven.com/license). Usage: bash tools/fetch_polyhaven.sh
set -euo pipefail
UA="doa-build/1.0"
TEX=production/06_Textures/PolyHaven
MOD=production/04_Environment/PolyHaven
mkdir -p "$TEX" "$MOD" production/06_Textures/HDRI
tex() { # id res
  local id=$1 res=$2 j; j=$(curl -s -A "$UA" "https://api.polyhaven.com/files/$id")
  mkdir -p "$TEX/$id"
  for map in Diffuse nor_gl arm; do
    url=$(echo "$j" | python3 -c "import json,sys;d=json.load(sys.stdin);print(d['$map']['$res']['jpg']['url'])")
    curl -s -A "$UA" -o "$TEX/$id/${id}_${map}_${res}.jpg" "$url"
  done
}
model() { # id
  local id=$1 j; j=$(curl -s -A "$UA" "https://api.polyhaven.com/files/$id")
  mkdir -p "$MOD/$id"
  echo "$j" | python3 -c "
import json,sys
g=json.load(sys.stdin)['gltf']['1k']['gltf']
print(g['url'], '$id.gltf')
for p,v in g['include'].items(): print(v['url'], p)" | while read -r url path; do mkdir -p "$MOD/$id/$(dirname "$path")"; curl -s -A "$UA" -o "$MOD/$id/$path" "$url"; done
}
for id in clay_plaster dry_ground_01 stony_dirt_path; do tex $id 2k; done
for id in rough_plaster_brick worn_plaster_wall brown_mud_dry mud_cracked_dry_riverbed_002 weathered_planks rough_wood palm_tree_bark clay_floor_001 thatch_roof_angled; do tex $id 1k; done
for id in ceramic_vase_01 ceramic_vase_03 planter_pot_clay WoodenTable_01 folding_wooden_stool; do model $id; done
curl -s -A "$UA" -o production/06_Textures/HDRI/goegap_2k.hdr "$(curl -s -A "$UA" https://api.polyhaven.com/files/goegap | python3 -c "import json,sys;print(json.load(sys.stdin)['hdri']['2k']['hdr']['url'])")"
echo done
# wilderness (phase 5): ridge rock and rocky ground
tex rock_face_03 1k
tex rocky_terrain_02 1k
