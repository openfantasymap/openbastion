#!/bin/sh
# Refreshes OpenBastion's copies of the code and models it borrows, from sibling checkouts:
#   sh tools/vendor.sh [../opendorf] [../opendelve] [../openstrata] [/srv/lilienstern]
#
# - OpenDorf (hex tiles, its rules, view and shore): js/dorf/
# - OpenDelve (dungeon pieces, rooms, ruins, its rules and view): js/delve/
# - GlassBox, the JavaScript port of the `glassbox` crate, with its TOML reader, parameters,
#   seeded generator and fingerprint (as OpenStrata carries them): js/glassbox/, with the
#   conformance scenarios (tests/glassbox/) and the crate runner (tools/glassbox-conformance/)
# - Lilienstern's realtime rooms client: js/realtime.js
# - three.js r160 and its loaders: vendor/
# - the models of both games (their union; the files they share are identical): models/
#
# Each copied source file gets a first line saying where it came from and at which commit; the
# only other change is in the two views, whose `../vendor/` imports become `../../vendor/` (they
# live one folder deeper here). The source repositories are never written to.
set -e
cd "$(dirname "$0")/.."
DORF=${1:-../opendorf}
DELVE=${2:-../opendelve}
STRATA=${3:-../openstrata}
LIL=${4:-/srv/lilienstern}

rev() { git -C "$1" rev-parse --short HEAD 2>/dev/null || echo unknown; }
# copy <src> <dst> <what>: the file with a note of origin on its first line.
copy() {
  mkdir -p "$(dirname "$2")"
  { echo "// Copied from $3, unchanged but for this line$4."; cat "$1"; } > "$2"
}

d=$(rev "$DORF")
for f in tiles rules view shore; do
  extra=''
  [ "$f" = view ] && extra=' and the ../vendor/ imports (../../vendor/ here)'
  copy "$DORF/js/$f.js" "js/dorf/$f.js" "OpenDorf (https://github.com/sirmmo/opendorf, js/$f.js, GPL-3.0-or-later) at $d" "$extra"
done
e=$(rev "$DELVE")
for f in pieces rules rooms ruins view opd; do
  extra=''
  [ "$f" = view ] && extra=' and the ../vendor/ imports (../../vendor/ here)'
  copy "$DELVE/js/$f.js" "js/delve/$f.js" "OpenDelve (https://github.com/sirmmo/opendelve, js/$f.js, GPL-3.0-or-later) at $e" "$extra"
done
sed -i "s#from '\.\./vendor/#from '../../vendor/#" js/dorf/view.js js/delve/view.js

s=$(rev "$STRATA")
for f in glassbox toml params rng fingerprint; do
  # These already carry a line about where OpenStrata had them from; keep it, add ours above.
  copy "$STRATA/src/$f.js" "js/glassbox/$f.js" "OpenStrata (https://github.com/sirmmo/openstrata, src/$f.js, GPL-3.0-or-later) at $s" ''
done
# Keep OpenBastion's own scenario (bastion.scn), then regenerate expected.json with the crate.
own=$(mktemp)
cp tests/glassbox/bastion.scn "$own" 2>/dev/null || true
rm -rf tests/glassbox tools/glassbox-conformance
cp -r "$STRATA/tests/glassbox" tests/glassbox
[ -s "$own" ] && cp "$own" tests/glassbox/bastion.scn
rm -f "$own"
mkdir -p tools/glassbox-conformance
cp -r "$STRATA/tools/glassbox-conformance/src" "$STRATA/tools/glassbox-conformance/Cargo.toml" "$STRATA/tools/glassbox-conformance/Cargo.lock" tools/glassbox-conformance/
cp "$STRATA/tools/glassbox-conformance/.gitignore" tools/glassbox-conformance/ 2>/dev/null || true
{ echo "// Copied from OpenStrata (https://github.com/sirmmo/openstrata, tests/glassbox.test.mjs) at $s; only its import path changed."; sed "s#'../src/glassbox.js'#'../js/glassbox/glassbox.js'#" "$STRATA/tests/glassbox.test.mjs"; } > tests/glassbox.test.mjs

l=$(rev "$LIL")
copy "$LIL/web/realtime/realtime.js" js/realtime.js "Lilienstern (https://github.com/sirmmo/lilienstern, web/realtime/realtime.js, GPL-3.0-or-later) at $l" ''

mkdir -p vendor/jsm/loaders vendor/jsm/utils
cp "$DORF/vendor/three.module.min.js" "$DORF/vendor/three-LICENSE.txt" vendor/
cp "$DELVE/vendor/jsm/loaders/GLTFLoader.js" vendor/jsm/loaders/
cp "$DELVE/vendor/jsm/utils/BufferGeometryUtils.js" "$DELVE/vendor/jsm/utils/SkeletonUtils.js" vendor/jsm/utils/
rm -rf vendor/openachievements
cp -r "$DORF/vendor/openachievements" vendor/openachievements

# The models: OpenDorf's (KayKit hexes and buildings, Kenney and Quaternius kits) and OpenDelve's
# (Kenney dungeon and cave kits, KayKit dungeon props), merged. Where both carry a file it is the
# same file; stop if that ever changes.
for x in $(cd "$DELVE/models" && find . -type f); do
  if [ -e "$DORF/models/$x" ] && ! cmp -s "$DORF/models/$x" "$DELVE/models/$x"; then echo "models/$x differs between OpenDorf and OpenDelve" >&2; exit 1; fi
done
rm -rf models
mkdir models
cp -r "$DORF/models/." models/
cp -r "$DELVE/models/." models/
# And a few more pieces of the KayKit Medieval Hexagon Pack (CC0) that neither game uses: the
# catapult tower, a burnt-out building for damaged facilities, a weapon rack and an archery target.
KAYKIT=${KAYKIT:-/srv/games/assets/KayKit_Medieval_Hexagon_Pack_1.0_FREE/KayKit_Medieval_Hexagon_Pack_1.0_FREE/Assets/gltf}
for f in buildings/neutral/building_destroyed buildings/blue/building_tower_catapult_blue decoration/props/weaponrack decoration/props/target; do
  cp "$KAYKIT/$f.gltf" "$KAYKIT/$f.bin" models/
done
# One building (js/building/): furniture by use, from the KayKit Dungeon Pack's EXTRA edition (CC0,
# the same texture as models/kaykit/) and KayKit RPG Tools Bits (CC0), as data/furnishing.json names
# them. OpenInn (../openinn) draws its rooms with the same KayKit pieces.
ASSETS=${ASSETS:-/srv/games/assets}
KDUN="$ASSETS/KayKit_Dungeon_Pack_1.1_EXTRA/KayKit_Dungeon_Pack_1.1_EXTRA/Assets/gltf"
for f in bed_A_single bed_decorated bed_floor bookcase_double bookcase_double_decoratedA bookcase_single_decoratedB shelf_small_books shelves table_long table_long_tablecloth table_round_medium chair crate_large box_stacked candle_triple torch_mounted pillar rubble_large rubble_half stool_round chest_gold coin_stack_large keg; do
  cp "$KDUN/$f.gltf" "$KDUN/$f.bin" models/kaykit/
done
KTOOLS="$ASSETS/KayKit_RPGToolsBits_1.0_FREE/KayKit_RPGToolsBits_1.0_FREE/Assets/gltf"
mkdir -p models/tools
for f in anvil grindstone journal_open map; do cp "$KTOOLS/$f.gltf" "$KTOOLS/$f.bin" models/tools/; done
cp "$KTOOLS/tools_bits_texture.png" "$KTOOLS/tools_bits_map.png" models/tools/
cp "$ASSETS/KayKit_RPGToolsBits_1.0_FREE/KayKit_RPGToolsBits_1.0_FREE/License.txt" models/tools/License.txt 2>/dev/null || true
# expected.json must cover bastion.scn too: run the real crate on every scenario.
CARGO=${CARGO:-$HOME/.cargo/bin/cargo}
if [ -x "$CARGO" ]; then
  (cd tools/glassbox-conformance && "$CARGO" run -q --release --offline -- ../../tests/glassbox/*.scn) > tests/glassbox/expected.json.new && mv tests/glassbox/expected.json.new tests/glassbox/expected.json
else
  echo "no cargo: regenerate tests/glassbox/expected.json with tools/glassbox-conformance" >&2
fi
echo "vendored OpenDorf $d, OpenDelve $e, OpenStrata $s, Lilienstern $l"
