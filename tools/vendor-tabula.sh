#!/bin/sh
# Refreshes vendor/tabula/ (Tabula's reference library and the dnd-5.2 and blades models) from a checkout of
# openfantasymap/table-protocol:
#   sh tools/vendor-tabula.sh [/srv/ofm/table-protocol]
# The files are copied unchanged (node.js left out); vendor/tabula/README.md says which commit.
set -e
cd "$(dirname "$0")/.."
TP=${1:-/srv/ofm/table-protocol}
rev=$(git -C "$TP" rev-parse --short HEAD 2>/dev/null || echo unknown)
rm -rf vendor/tabula.new
mkdir -p vendor/tabula.new/models/dnd-5.2 vendor/tabula.new/models/blades
cp -r "$TP/reference/." vendor/tabula.new/
rm -f vendor/tabula.new/node.js
cp "$TP/models/dnd-5.2/model.json" vendor/tabula.new/models/dnd-5.2/
cp "$TP/models/blades/model.json" vendor/tabula.new/models/blades/
sed "s/^at [0-9a-f]*:/at $rev:/" vendor/tabula/README.md > vendor/tabula.new/README.md
rm -rf vendor/tabula
mv vendor/tabula.new vendor/tabula
echo "vendored table-protocol $rev"
