#!/bin/sh
# Cuts the map areas for the mockups out of the public world files, into private/mockups/maps/.
# The areas of the offline map test are reused from experiments/offline-map/maps/. Needs `pmtiles`.
set -eu
cd "$(dirname "$0")/../.."
BUILD="${1:-20261223}"      # Protomaps removes old builds: pass a newer date (YYYYMMDD) when this one is gone.
OUT=private/mockups/maps
mkdir -p $OUT
# All areas go to zoom 14: the map can only enlarge tiles beyond the highest zoom of the whole set.
cut() { # name, highest zoom, box
  test -s "$OUT/$1.pmtiles" || pmtiles extract "https://build.protomaps.com/$BUILD.pmtiles" "$OUT/$1.pmtiles" --bbox="$3" --maxzoom="$2" -q --download-threads=4
}
hills() { test -s "$OUT/$1.pmtiles" || pmtiles extract https://download.mapterhorn.com/planet.pmtiles "$OUT/$1.pmtiles" --bbox="$2" --maxzoom=12 -q --download-threads=4; }
cut york 14 -1.13,53.93,-1.03,53.99
cut bath 14 -2.40,51.36,-2.32,51.41
cut kyoto 14 135.65,34.94,135.82,35.06
cut buenos-aires 14 -58.52,-34.68,-58.33,-34.53
cut mont-blanc 14 6.60,45.65,7.22,46.10
hills mont-blanc-terrain 6.60,45.65,7.22,46.10
hills chess-terrain -0.66,51.60,-0.42,51.75
cut south-east 14 -1.40,50.70,1.50,52.00
ls -l $OUT | awk 'NR>1 {print $9, int($5/1048576) " MB"}'
