#!/usr/bin/env bash
# HybridTurtle-Max — idle-window enforcer for hybridturtle.service.
#
# The trading engine runs as `hybridturtle.service` (next start on 127.0.0.1:3000)
# but ALL scheduled trading work runs via standalone cron jobs (deploy/ht-cron.sh
# -> tsx src/cron/<job>.ts) that talk to the DB / Trading 212 / Yahoo directly and
# do NOT need the HTTP server. The server is only useful during the daily cron
# window (for the dashboard + the watchdog's weekday daytime health probe), so it
# can be stopped overnight and at weekends to free ~384 MB RAM and idle CPU.
#
# This script enforces that policy. It is idempotent and safe to run at any time.
#
# Usage:
#   hybridturtle-window.sh auto     # start/stop based on whether we're in-window
#   hybridturtle-window.sh up       # force start  (manual override)
#   hybridturtle-window.sh down     # force stop   (manual override)
#   hybridturtle-window.sh status   # print whether we're in-window + service state
#
# Window (Europe/London local time — the Pi's system TZ):
#   Mon-Fri, START_HOUR..STOP_HOUR  (default 08:00 inclusive .. 22:00 exclusive)
# Outside that window — overnight and all weekend — the service is kept stopped.
#
# Tune the boundaries via env if the cron schedule ever changes:
#   HT_WINDOW_START_HOUR (default 8)   — start by here, before the first cron (~08:20)
#   HT_WINDOW_STOP_HOUR  (default 22)  — stop after the last cron (nightly 21:30)
set -uo pipefail

SERVICE="${HT_WINDOW_SERVICE:-hybridturtle.service}"
START_HOUR="${HT_WINDOW_START_HOUR:-8}"
STOP_HOUR="${HT_WINDOW_STOP_HOUR:-22}"

log() { echo "[hybridturtle-window] $*"; }

# True (0) when now is inside the active trading-cron window, else false (1).
in_window() {
  local dow hour
  dow=$(date +%u)            # 1=Mon .. 7=Sun
  hour=$((10#$(date +%H)))   # 00-23, force base-10 so a leading 0 isn't octal
  [ "$dow" -ge 1 ] && [ "$dow" -le 5 ] \
    && [ "$hour" -ge "$START_HOUR" ] && [ "$hour" -lt "$STOP_HOUR" ]
}

is_active() { systemctl is-active --quiet "$SERVICE"; }

ensure_up() {
  if is_active; then
    log "in-window: $SERVICE already running — no action."
  else
    log "in-window: starting $SERVICE."
    systemctl start "$SERVICE"
  fi
}

ensure_down() {
  if is_active; then
    log "out-of-window: stopping $SERVICE to free memory."
    systemctl stop "$SERVICE"
  else
    log "out-of-window: $SERVICE already stopped — no action."
  fi
}

action="${1:-auto}"
case "$action" in
  up)   ensure_up ;;
  down) ensure_down ;;
  auto)
    if in_window; then ensure_up; else ensure_down; fi
    ;;
  status)
    if in_window; then echo "window: IN  (Mon-Fri ${START_HOUR}:00-${STOP_HOUR}:00 Europe/London)"; \
                  else echo "window: OUT (overnight/weekend)"; fi
    systemctl is-active "$SERVICE" >/dev/null 2>&1 \
      && echo "service: active" || echo "service: inactive"
    ;;
  *)
    echo "usage: $0 {auto|up|down|status}" >&2
    exit 2
    ;;
esac
