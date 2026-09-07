# Work Log

Durable, append-only memory for this project. Survives session resets and
context compaction. Most recent entries first.

**Rules:** append only. If a decision is later reversed, write a new entry
explaining the change in understanding — never edit history.

**Format:** date, what changed, why, and anything a future session would get
wrong without it.

---

## 2026-09-07 - Stock presentation committed and deployed

User authorised "commit and deploy" for the presentation changes only. PIroot
commit `5c934e0c0af3948154c00794dbee61c133cf014f` contains five files
(255 insertions, 52 deletions). Deployed its two HTML views and admin service
worker v79 at 17:01:07 BST. No push was requested or performed; the engine's
backtest/replay work and its separate log entries remain unstaged and undeployed.

- Reran `node --test C:\GitHub\PIroot\tests\hybridturtle-presentation.test.cjs`:
  17 tests passed. Exported only the three runtime files from the source commit.
  Windows Git initially exported CRLF archive members; the byte check rejected
  that bundle before upload. Command-scoped `core.autocrlf=false` and `core.eol=lf`
  produced an archive matching the committed bytes without changing Git config.
- Verified the installed baseline, bundle/member hashes, Pi-side JavaScript
  syntax and extracted rollback files. Installed HTML first, service worker last.
  Installed assets match the source commit; HTTP-served admin HTML and v79 service
  worker match exactly. All three services stayed active with unchanged PIDs and
  start times; no restart, engine build, dependency install or Pi Git update.
- Protected engine/accounting/bridge code, service definitions and .env hashes
  remained unchanged. No trading rules, stops, sizing, polling, schedule or power
  policy changed. Only normal kiosk reloads and navigation commands were sent;
  no scan, sync, order or stop action was invoked.
- The live WebSocket feed reported four holdings with fresh accounting, zero
  pending stops and the existing EXIT_REVIEW headline flagging two positions.
  This release only exposes that guidance; no exit action was taken.
- Physical kiosk captures showed the clock despite confirmed navigation events.
  A focused reload produced a new frame, but the stock-page capture remains
  unverified. The app reported awake with the stock card enabled. No service or
  power workaround was attempted. Prior fixture layout tests passed; a real
  kiosk stock-page check and normal phone/PWA refresh remain manual release gates.
- Verified three-file rollback: `/home/nigel/stock-presentation-20260907-5c934e0/previous-static.tar`.
  Release evidence is retained in the same directory. Restore only these static
  assets if needed, never the database, .env, engine build or Python bridge.

Live PIroot: https://192.168.68.72:8001/ . Confidence: verified for committed and
served assets, tests and service integrity; physical-view acceptance is pending.

## 2026-09-07 - Stock presentation priorities, local only

Implemented the presentation review's first three priorities in PIroot after the
user said "do it": visible engine guidance, prominent price freshness and readable
stock labels. The two HTML views, admin shell version (v79), dependency-free Node
tests and PIroot accounting notes changed. No engine runtime, bridge accounting,
trading rules/actions, polling, scheduler, schema or live state changed.

- The kiosk shows the existing decision/headline/urgency and pending-stop count.
  Compact account totals retain all four holdings at 720x720 with 12px metric
  captions, an action banner and a blocker present.
- Price age is separate from engine availability. Old or missing observations
  are explicit in the summary and affected rows; expanded phone values use the
  same last-observed wording. No current FX or new return metrics are calculated.
- Verified 17 Node tests, stylesheet parsing, editor diagnostics, and browser
  fresh/stale/missing/offline states at 320/390/1440px. Expanded details survive
  refresh; offline controls stay disabled. Kiosk fit passes in three price states.
- Inspected the 720px kiosk screenshot. Phone screenshots were unreliable due to
  viewport resizing/download limitations; rendered DOM/style/overflow checks pass.
  Fixtures use saved observations, not live quotes. No trade messages were sent.
- Compared action/settings code and network/timer call sites against committed
  source: unchanged. Warning severity and detail order were deliberately retained.
- Not committed, pushed or deployed. Existing backtest/replay work remains local
  and untouched. Next: review the local presentation, then authorise deployment;
  physical kiosk and phone-PWA checks remain part of that separate release.

## 2026-09-07 - GBP release source publication

User authorised committing and pushing the deployed accounting/card changes in
both repositories. Publication scope is the accounting implementation, tests,
release notes and these accounting log entries. Earlier backtest/replay work,
including its separate log entries, remains unstaged.

PIroot main also has four pre-existing local commits for window-alert controls
and Sonos handling. Publishing main includes those ancestors unchanged; their
installed runtime baselines were already verified during deployment. No runtime
source, production files or trading state changed during publication. The older
entries below retain their original pre-publication status as historical context.

## 2026-09-07 - GBP accounting deployed to the Pi

User authorised "Deploy". Released the accounting/card work only, engine first:
HybridTurtle active at 15:35:49 BST, PIroot bridge active at 15:38:42 BST.
Build ID: `WOvP_xOXHffZxMwN85ofc`, built on the PC from base `dc18377` plus the
approved accounting changes. No Git commit, push or branch change was made.

- Scoped artifacts: the new Next production build and 11 engine runtime source
  files; PIroot received only hybridturtle.py, display/index.html, admin/index.html
  and admin/sw.js (v78). Earlier research work and PIroot's four existing local
  commits were not swept into the release. Installed PIroot baselines matched
  local HEAD before replacement.
- Lockfile/schema/config hashes matched the Pi; zero pending migrations. No
  dependency install, schema change, configuration edit or scheduler change.
  Verified unchanged open positions, shares, entry prices and stops, plus hashes
  of the execution, sizing, stop and risk code and .env. No trade action was sent.
- Production build passed compilation/typechecking. Live API and actual PIroot
  WebSocket broadcast both reconciled all four purchases to BROKER_FILLS:
  GBP136.30 total cash paid. First fresh verified value GBP142.20; estimated
  net GBP5.6867 at that observation, not a fixed quote or whole-account return.
- BLFS cash27.35, native USD stop34.38 and all16 stop adjustments verified.
  All four purchase records and the first daily observations reached the existing
  disk cache. Served admin HTML/service worker matched the installed files.
- Engine heartbeat HTTP200; engine, data bridge and config service all active.
  Kiosk reloaded with F5 and a navigation-only command. Actual720x720 Pi screenshot
  confirmed all four holdings fit without clipping. No Pi build or new daemon.
- Rollback retained at
  `/home/nigel/gbp-release-20260907-WOvP_xOXHffZxMwN85ofc`: previous .next build,
  engine-source-before.tar, engine-new-files.txt and piroot-before.tar. Restore
  matching source/build together; do not restore or replace the live database.

Live PIroot: https://192.168.68.72:8001/ . Engine portal:
http://192.168.68.72:8004/portfolio/positions . Phone/PWA needs a normal refresh;
the kiosk is already refreshed. Next daily history point is naturally not yet
observable. Source checkouts remain uncommitted, and the Pi now has the same
approved source patch over dc18377; account for that before any later Git update.

## 2026-09-07 - GBP accounting final compatibility checks

Final follow-up within the same local implementation: the holdings table and
journal preserve missing GBP data as N/A instead of zero or native-currency
estimates. Two server-rendered table tests distinguish unknown values from a
genuine zero. A concurrent different-holding lookup regression first reproduced
five history GETs against a four-request limit; atomic reservation now enforces
the cap. No execution behavior changed.

Final gate:61 TypeScript tests in nine files,5 Python tests, full TypeScript and
scoped ESLint pass. Browser layout and canvas-buffer checks passed; the editor
browser resizes during some screenshot captures, so actual Pi visual verification
remains a release check. Earlier research files and frozen protocol were not
changed by this phase. Still uncommitted, unpushed and undeployed.

## 2026-09-07 - GBP position accounting and PIroot cards

Implemented the user's requested engine-first accounting correction, read-only
Trading 212 reconciliation and existing PIroot card enhancements. All changes
are local and uncommitted. No deployment, database migration, order, sizing,
stop-rule or position-closing change was made. User explicitly approved the
display-only metadata change in risk-sensitive position-sync.ts.

- Today's FX no longer reprices historical cash paid. GBP cost/value/P&L come
  from account-matched broker holdings; exact cash includes matched BUY fill
  charges once. Unknown data stays null and estimates are labelled.
- Fresh read-only broker evidence established that totalCost excludes the entry
  FX charge for these holdings: BLFS cost 27.31 versus actual cash 27.35, fee0.04.
  Four actual purchases total GBP136.30, observed value142.22, estimated net
  after exit FX5.70667 at 12:58:03UTC. This is not a whole-account return.
- Existing price-cache metadata retains purchase evidence and at most400 daily
  observations without treating expired history as a fresh quote. No additional
  daemon/cache file/schema. Bounded, coalesced history GETs identify purchase cash.
- Both APIs expose one accounting result; PIroot's bridge/cards no longer infer
  FX or gross-to-net values. Native stops are paired with their estimated GBP
  outcome. Lifetime stop counts replace the misleading recent-history length.
- Kiosk remains compact; admin adds costs, FX, observed history and stop changes.
  Older GBP history is unavailable, not reconstructed with current FX. Closed
  totals retain existing tracked-data limits; dividends/partial sales excluded.
- Verified:58 focused TypeScript tests,5 Python tests, full tsc, scoped ESLint,
  four broker/fill reconciliations, desktop/mobile/kiosk browser checks and canvas
  pixels. Ruff has one unchanged scan-action SIM108 warning (baseline had two).

Details, changed files and manual release checks: [GBP holding accounting](GBP-HOLDING-ACCOUNTING.md).
PIroot main was already four commits ahead of origin; do not sweep those or the
earlier research changes into a deployment. Next: authorised engine-first release,
then check live reconciliation and next-day history retention.

## 2026-08-18 — Trading-results investigation: entry, exits, execution

### Why

The system had lost 11.35R (−£25.46) across 23 closed trades, a 17% win rate,
and no winner above +0.52R. Goal: find out why and fix it.

### Findings, including two of my own that were wrong

Three conclusions were drawn early from the 19–23 live trades. **Two were
wrong**, and were overturned only after building an evidence base:

| Claim (small sample) | Verdict on 11,790 stored signals |
|---|---|
| Entry signal has significant negative alpha (t = −3.39) | **Wrong** — flat (byDay t = 0.60) |
| No exit rule is profitable (best −0.206R) | **Wrong** — all positive; live rule +0.108R |
| Entry give-up ~0.2R is second-order | **Wrong** — it was the dominant term |

Root cause of the errors: treating time-clustered, overlapping trades as
independent observations, which inflates t-statistics. `byDayStats` in
`scripts/backtest-entry-signal.ts` exists to correct this — **use it**.

**Actual root cause of the losses:** the 1.5×ATR stop made R small (~5% of
price), so fixed execution costs consumed the entire edge. Modelled with
realistic fills, the live rule returned −0.049R/trade and broke even at ~35 bps.
A 3.0×ATR stop with the trail gated at +2R returned +0.156R and stays positive
past 150 bps.

### The blocker nobody had noticed

`getActiveUniverseSymbols()` built the market-data universe from `Instrument`,
but the trading universe lives in `Stock`, and **nothing ever linked them**.
`Instrument` held only 3 scaffolding rows (AAPL, MSFT, SPY), so the nightly
refresh reported a healthy "3/3 succeeded" for months while collecting nothing.
With 828 stored bars there was no backtest, no replay, no way to validate
anything. Now 1,089 instruments and ~1.36M bars.

**Lesson: a green job that does nothing is worse than a red one.** Two other
instances of the same shape were found: `RegimeHistory` was empty (so the Monday
briefing's "market mood" always fell through to a default), and the Pi ran a
stale Prisma client after a migration (so instrumentation would have silently
dropped every value while reporting healthy).

### Changes

- `ATR_STOP_MULTIPLIER` 1.5 → 3.0, `ATR_TRAILING_MULTIPLIER` 1.5 → 3.0, new
  `TRAIL_ACTIVATION_R` = 2.0 (sacred files; stops provably never loosen —
  monotonic guards in `calculateStopRecommendation` and `calculateTrailingATRStop`)
- `Instrument` seeded from `Stock`, incl. 270 deactivated stocks (31 recovered)
  to limit survivorship bias
- `RegimeHistory` now written nightly
- `TradeLog` execution instrumentation: `decisionPrice`, `decisionAt`,
  `limitPrice`, `brokerSlippagePct`, `entryExtensionPct`
- `deploy-to-pi.ps1` hashes `schema.prisma` and regenerates the Prisma client

### Decisions

- **Risk per trade accepted at ~1.76%** (was ~1.17%). The rise is a side effect,
  not a design change: the 20% position cap had been silently truncating risk
  under the narrow stop (78/120 sampled positions were cap-bound; only 33/120
  after). `SMALL_ACCOUNT` was always configured for 2%.
- **`slippagePct` deliberately left in place** despite being mislabelled (it
  measures fill-vs-trigger). It feeds `slippage-tracker.ts`,
  `execution-audit.ts` and the trade-log routes; the new decomposed fields sit
  alongside it.
- **Resumption criteria pre-committed** — see
  `docs/TRADING-RESUMPTION-CRITERIA.md`. Detecting a 0.172R edge at sd 1.64R
  needs ~364 trades (~4 years). A 30-trade pilot cannot prove profitability and
  must be judged on fill quality instead.

### Known-latent, not fixed

- `checkSleeveLimits` / `checkClusterConcentration` sum `entryPrice × shares` in
  **local currency** but divide by **GBP equity**. USD positions overstated
  ~33%; a GBX (`.L`) position would be overstated 100× and breach every cap.
  Latent only because all traded positions have been USD.
- Nightly cron runs `1-5` (weekdays), so health check H4 raises a false
  staleness warning every Monday, despite commit `d77c325` claiming 7-day
  operation.
- `deploy-to-pi.ps1` reads `.deploy-lock-hash` with `([string](ssh …)).Trim()`,
  which throws when the file is absent — would break a first deploy to a new
  host.
- `.env` on the Pi still says `ENABLE_AUTO_TRADING=true`. Inert (the DB kill
  switch is authoritative once set) but a trap for anyone grepping the flag.

### State at end of session

Auto-trading **disabled** at the DB kill switch throughout. 3 open positions
(BLFS, SNOW, ZYME) retain their original stops — the widened stop applies to new
entries only. Health was RED (CORE sleeve 83%) until HLNE closed 2026-08-17;
CORE is now 55.7% and should return GREEN.
