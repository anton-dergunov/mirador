#!/bin/sh
# Cuts the test areas out of the public world files. Only the needed parts are downloaded.
# Needs `pmtiles` (brew install pmtiles). Output goes to maps/, which git ignores.
set -eu
cd "$(dirname "$0")/.."
# Protomaps removes most daily builds after a while: pass a newer date (YYYYMMDD) when this one is gone.
BUILD="${1:-20261223}"
BASEMAP="https://build.protomaps.com/$BUILD.pmtiles"
TERRAIN="https://download.mapterhorn.com/planet.pmtiles"
LONDON=-0.20,51.47,-0.03,51.55
BOXHILL=-0.38,51.21,-0.22,51.30
CHAMONIX=6.75,45.82,7.05,46.06
mkdir -p maps
cut() { out="maps/$1.pmtiles"; shift; pmtiles extract "$@" -q --download-threads=4; test -s "$out"; }
cut world            "$BASEMAP" maps/world.pmtiles            --maxzoom=6 &
cut london           "$BASEMAP" maps/london.pmtiles           --bbox=$LONDON   --maxzoom=15 &
cut boxhill          "$BASEMAP" maps/boxhill.pmtiles          --bbox=$BOXHILL  --maxzoom=15 &
cut chamonix         "$BASEMAP" maps/chamonix.pmtiles         --bbox=$CHAMONIX --maxzoom=15 &
cut boxhill-terrain  "$TERRAIN" maps/boxhill-terrain.pmtiles  --bbox=$BOXHILL  --maxzoom=12 &
cut chamonix-terrain "$TERRAIN" maps/chamonix-terrain.pmtiles --bbox=$CHAMONIX --maxzoom=12 &
wait
node scripts/make-catalog.mjs "$BUILD"
