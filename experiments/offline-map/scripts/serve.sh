#!/bin/sh
# Serves the built app on this machine, detached from the terminal: start, stop or status.
set -eu
cd "$(dirname "$0")/.."
PIDFILE=.serve.pid
running() { [ -f $PIDFILE ] && ps -o command= -p "$(cat $PIDFILE)" 2>/dev/null | grep -q '^caddy run'; }
case "${1:-status}" in
  start)
    running && { echo "already running"; exit 0; }
    test -d dist || { echo "build it first: npm run build"; exit 1; }
    nohup caddy run --config Caddyfile >.serve.log 2>&1 &
    echo $! >$PIDFILE
    sleep 1
    running && echo "serving on http://127.0.0.1:${PORT:-8791}" || { tail -3 .serve.log; exit 1; }
    ;;
  stop) running && kill "$(cat $PIDFILE)" && echo stopped || echo "not running"; rm -f $PIDFILE ;;
  status) running && echo running || echo "not running" ;;
  *) echo "usage: $0 start|stop|status"; exit 1 ;;
esac
