#!/bin/sh
# Serves the mockups on this machine, detached from the terminal: start, stop or status.
set -eu
cd "$(dirname "$0")/.."
running() { [ -f .serve.pid ] && ps -o command= -p "$(cat .serve.pid)" 2>/dev/null | grep -q 'serve.py'; }
case "${1:-status}" in
  start) running && { echo "already running"; exit 0; }
    test -d dist || { echo "build it first: npm run build"; exit 1; }
    nohup uv run -q serve.py >.serve.log 2>&1 & echo $! >.serve.pid
    for _ in 1 2 3 4 5 6 7 8 9 10; do sleep 1; curl -fs -o /dev/null "http://127.0.0.1:${PORT:-8792}/" && { echo "serving on http://127.0.0.1:${PORT:-8792}"; exit 0; }; done
    tail -5 .serve.log; exit 1 ;;
  stop) running && kill "$(cat .serve.pid)" && echo stopped || echo "not running"; rm -f .serve.pid ;;
  status) running && echo running || echo "not running" ;;
esac
