# Deploying HybridTurtle-Max to the Raspberry Pi

Build on this PC, run on the Pi. The heavy `next build` happens here; the Pi
only installs native deps (when they change), applies DB migrations, and runs
`next start`. This keeps the Pi quiet and cool.

| File | Runs on | Purpose |
|------|---------|---------|
| `deploy-to-pi.ps1` | PC (PowerShell) | Build here, copy artifact to the Pi, restart the service |
| `setup-pi.sh` | Pi (once) | Install deps, prep DB, install service + crontab |
| `hybridturtle.service` | Pi | systemd unit — runs `next start` on 127.0.0.1:3000 |
| `hybridturtle-window.{service,timer}` | Pi | Stops the server overnight/weekends, starts it before the daily crons |
| `hybridturtle-window.sh` | Pi | Enforcer the window units run (`auto`/`up`/`down`/`status`) |
| `hybridturtle-window-revert.sh` | Pi | One-command revert back to always-on |
| `hybridturtle.crontab` | Pi | Lean schedule (nightly, midday-sync, watchdog) |
| `ht-cron.sh` | Pi | Wrapper each cron job runs through (migrate + tsx + logging) |

The Pi target is `nigel@bridportpi` (SSH alias `pi`), Node v20.20.2 at
`/usr/bin/node`, timezone Europe/London, app dir `/home/nigel/hybrid-turtle`.

---

## What gets copied (and what never does)

The deploy bundle **includes** source, `.next`, `prisma/` (schema + migrations),
`public`, `Planning`, `scripts`, `packages`, and the package/lock files.

It **excludes** (never overwritten on the Pi):

- `node_modules` — rebuilt on the Pi for arm64
- `.env` — the Pi keeps its own secrets
- `prisma/dev.db*` — the Pi's **live database** is never clobbered
- `prisma/backups`, `.next/cache`, `logs`, `.git`

> Note: `tsx`, `prisma`, and `better-sqlite3` are in `devDependencies` but are
> needed at runtime (cron + migrations), so the Pi runs a **full `npm ci`**, not
> `--omit=dev`.

---

## First-time setup

**1. Configure the Pi's `.env`** (one time). From this PC:

```powershell
scp .env pi:/home/nigel/hybrid-turtle/.env
```

For notify-only mode leave `ENABLE_AUTO_TRADING` unset/false. For live trading,
set `ENABLE_AUTO_TRADING=true` and the Trading 212 keys, then enable the
auto-trade cron lines (see crontab).

**2. Push the first build** from this PC:

```powershell
./deploy/deploy-to-pi.ps1 -Deps
```

This builds, copies, and will try to restart a service that doesn't exist yet —
that's fine, the next step installs it.

**3. Run setup on the Pi** (one time):

```powershell
ssh pi "cd ~/hybrid-turtle && bash deploy/setup-pi.sh"
```

This installs deps, prepares the DB (migrate + seed), installs the systemd
service with a scoped passwordless restart rule, and loads the crontab.

**4. Verify:**

```powershell
ssh pi "systemctl status hybridturtle --no-pager; curl -s http://127.0.0.1:3000/api/heartbeat"
```

---

## Routine deploys

After that, every update is one command from this PC:

```powershell
./deploy/deploy-to-pi.ps1            # build + copy + migrate + restart
./deploy/deploy-to-pi.ps1 -SkipBuild # push existing .next without rebuilding
./deploy/deploy-to-pi.ps1 -Deps      # force npm ci (after changing dependencies)
```

`npm ci` only runs when `package-lock.json` changed (tracked via
`.deploy-lock-hash` on the Pi), so most deploys are just a fast file copy +
restart.

---

## Operating it

- **Service:** `systemctl status hybridturtle` · `journalctl -u hybridturtle -f`
- **Restart:** `sudo systemctl restart hybridturtle`
- **Cron schedule:** `crontab -l`
- **Job logs:** `~/hybrid-turtle/logs/<job>.log` (e.g. `nightly.log`)
- **Health:** `curl -s http://127.0.0.1:3000/api/heartbeat`

### Scheduled jobs (Europe/London local time)

| Job | When | Notes |
|-----|------|-------|
| `watchdog` | 10:05 weekdays | Alerts if the nightly heartbeat is missing |
| `midday-sync` | 13:00 weekdays | Price refresh + intraday stop-out detection |
| `nightly` | 21:30 weekdays | Main run: scan, regrade, manage stops, daily report |

Optional jobs (weekly digest, briefings, research refresh) and the auto-trade
sessions are present but commented out in `hybridturtle.crontab`. Auto-trade
places **real** Trading 212 orders — only enable it after setting
`ENABLE_AUTO_TRADING=true`.

---

## Keeping the Pi calm

The service runs with `Nice=10`, `CPUWeight=50`, and `MemoryMax=1500M`, and the
schedule is deliberately sparse to minimise wake-ups. Cron job logs self-trim at
~5 MB. The heaviest work (`next build`) never runs on the Pi.

## Stopping the idle server (overnight + weekends)

All scheduled trading work runs as **standalone cron jobs** (`ht-cron.sh` ->
`tsx src/cron/<job>.ts`) that talk to the database / Trading 212 / Yahoo
directly. They do **not** use the `next start` HTTP server on port 3000. The only
cron that touches the server is the `watchdog`, and only during its weekday
daytime health probe (08:00–17:00). So the server is only needed during the
daily cron window and can be shut down the rest of the time to free ~384 MB of
RAM and idle CPU.

`hybridturtle-window.timer` enforces this. Every 30 minutes (and shortly after
boot) it runs `hybridturtle-window.sh auto`, which:

- **starts** `hybridturtle.service` if now is **Mon–Fri 08:00–22:00** (Europe/London) —
  i.e. up by 08:00, 20 min before the first 08:20 cron, and kept up through the
  21:30 nightly;
- **stops** it otherwise — overnight (22:00–08:00) and all weekend.

The action is idempotent (no-op when already in the right state) and survives
reboots. The window is derived from the active crontab; if you change the cron
schedule, retune via the env vars at the top of `hybridturtle-window.sh`
(`HT_WINDOW_START_HOUR` / `HT_WINDOW_STOP_HOUR`).

### Install on an already-running Pi

`setup-pi.sh` installs this automatically. On a Pi that's already set up, install
it once without re-running full setup:

```bash
ssh pi "cd ~/hybrid-turtle && \
  sudo cp deploy/hybridturtle-window.service /etc/systemd/system/ && \
  sudo cp deploy/hybridturtle-window.timer /etc/systemd/system/ && \
  sudo systemctl daemon-reload && \
  sudo systemctl enable --now hybridturtle-window.timer && \
  sudo bash deploy/hybridturtle-window.sh auto"
```

### Verify it's working

```bash
# Current window verdict + service state:
ssh pi "cd ~/hybrid-turtle && bash deploy/hybridturtle-window.sh status"

# When the next start/stop tick will fire:
ssh pi "systemctl list-timers hybridturtle-window.timer --no-pager"

# What the enforcer did last (journal):
ssh pi "journalctl -u hybridturtle-window.service -n 20 --no-pager"

# Force a check now (e.g. just after 22:00 it should stop the server):
ssh pi "cd ~/hybrid-turtle && sudo bash deploy/hybridturtle-window.sh auto; \
        systemctl is-active hybridturtle"
```

A representative cron still runs end-to-end while stopped — e.g. trigger the
nightly by hand and confirm it completes and writes its log without the server:

```bash
ssh pi "systemctl stop hybridturtle; cd ~/hybrid-turtle && \
        bash deploy/ht-cron.sh midday-sync && tail -n 20 logs/midday-sync.log"
```

### Savings while stopped

The persistent `next-server` process holds roughly **~384 MB** resident plus its
background polling; stopping it returns that RAM to the Pi and removes the idle
CPU wake-ups for ~10 h every night and all weekend (~58 h). The enforcer itself
is a sub-second shell check every 30 min — negligible.

### Revert to always-on

One command, fully reversible — does not touch trading logic, crons, or data:

```bash
ssh pi "cd ~/hybrid-turtle && sudo bash deploy/hybridturtle-window-revert.sh"
```

This disables the timer and brings the server back up 24/7. Re-enable later with
`sudo systemctl enable --now hybridturtle-window.timer`.

## Remote dashboard access (optional)

The service binds `127.0.0.1` only, so the dashboard is reachable on the Pi
itself (which is all the PIroot kiosk panel needs). To view it from your PC,
either:

- SSH tunnel: `ssh -L 3000:127.0.0.1:3000 pi`, then open `http://localhost:3000`, or
- Put a reverse proxy (Caddy/nginx) in front and change `-H 127.0.0.1` if you
  want LAN exposure (add auth first).
