#!/usr/bin/env bash
# HybridTurtle-Max — revert the idle-window schedule and go back to ALWAYS-ON.
#
# This disables the start/stop automation and immediately brings the trading
# server back up so it stays running 24/7 (the original behaviour). It does NOT
# touch any trading logic, cron entries, or data.
#
#   ssh pi
#   cd ~/hybrid-turtle
#   sudo bash deploy/hybridturtle-window-revert.sh
#
# To re-enable the idle-window schedule later, re-run deploy/setup-pi.sh (or just
# `sudo systemctl enable --now hybridturtle-window.timer`).
set -uo pipefail

echo "=== Reverting to always-on hybridturtle.service ==="

# 1. Stop + disable the enforcer timer/oneshot so nothing stops the server.
sudo systemctl disable --now hybridturtle-window.timer 2>/dev/null || true
sudo systemctl stop hybridturtle-window.service 2>/dev/null || true

# 2. Make sure the main service is enabled at boot and running now.
sudo systemctl enable --now hybridturtle.service

echo
echo "Done. The trading server is now always-on."
echo "Timer state:   systemctl status hybridturtle-window.timer --no-pager  (should be inactive/disabled)"
echo "Service state: systemctl status hybridturtle --no-pager               (should be active/running)"
