# Sacred File Change Log

Per `CLAUDE.md`, edits to risk-sensitive files must be logged here for cross-session audit.

**Sacred files** (any modification requires an entry below):

- `src/lib/stop-manager.ts` (or `packages/stops/`)
- `src/lib/position-sizer.ts` (or `packages/portfolio/`)
- `src/lib/risk-gates.ts` (or `packages/risk/`)
- `src/lib/regime-detector.ts` (or `packages/data/`)
- `src/lib/dual-score.ts` (or `packages/signals/`)
- `src/lib/scan-engine.ts` (or `packages/signals/`)
- `src/cron/auto-trade.ts`
- Any file inside `packages/risk/`, `packages/stops/`, `packages/portfolio/`, `packages/signals/`

## Entry format

Each entry uses this shape (newest at top of the History section):

```
### YYYY-MM-DD — <commit short SHA> — <one-line summary>

- File(s): <relative paths>
- Why: <reason for the change>
- Behaviour preserved: <what must NOT change>
- Tests: <which tests were added/run>
- Author: <agent or person>
```

## History

### 2026-12-15 - 8244236 - Phase 6 monitoring deployed to standalone Pi jobs

- Approval: user requested all recommended next steps, including deployment
  of the approved monitoring changes. Installed 15:06:49 GMT while cron idle.
- Files: `src/cron/auto-trade.ts` (sacred), `src/lib/auto-trade-evidence.ts`,
  `src/lib/entry-shadow.ts`, `src/lib/market-data.ts`, `src/lib/snapshot-sync.ts`,
  `src/types/index.ts` and `scripts/report-entry-shadow.py`. The standalone
  jobs load source on the next invocation. The existing dashboard build
  `d8FJvTcOPGu2spe2qmvGc` was not replaced.
- Preflight: 243 focused tests, staged ESLint and typecheck passed. Of 702
  runtime/config files compared with the last Pi release, only five offline
  research scripts differed or were absent. None was overwritten. All five
  existing deployment targets matched the parent commit; the helper and
  report were absent. Deployed Git blob bytes with helper first, caller last.
- Verification: Node 20 syntax checks and in-memory smoke with fetch forbidden;
  7 installed hashes, 5 verified rollback copies, 23 other file hashes, .env
  metadata, crontab, build ID, service PID and eight database state checks
  unchanged, including positions, stops, settings and order/trade counts.
  Heartbeat HTTP 200, cron active. No manual job, broker action or migration.
  Expected 15-file decision digest:
  `fddd4311af210bfee026e9f1d15727e4698f292ee8f9afbd1de40640db106e30`.
  Natural session and nightly price-anchor acceptance pending.
- Evidence: `/home/nigel/entry-shadow-release-20261215-8244236/` contains
  manifest, baseline, installed record, package, staged files and source-before.
  Rollback only while jobs are idle and after checking installed hashes:
  restore the five original files atomically, caller first, then remove only
  the newly added helper and report. Never restore the DB, .env or scheduler.
- Author: GitHub Copilot, with user approval.

### 2026-12-15 - pending - Phase 6 logging-only prospective entry shadow

- Approval: user selected decision-time capture and explicitly approved a
  logging-only edit to the protected auto-trade path. No deployment authorised.
- Files: `src/cron/auto-trade.ts` (sacred), `src/lib/auto-trade-evidence.ts`,
  `src/lib/entry-shadow.ts`, `src/lib/market-data.ts`, `src/types/index.ts`,
  `src/lib/snapshot-sync.ts`, `scripts/report-entry-shadow.py` and tests.
- Why: the recorded ranked slate precedes live quote and earnings exclusions,
  and cannot recover the exact 20-bar scan momentum later. Freeze up to two
  names per ranking from the existing final list, quotes and scan bars before
  any sizing or order attempt. Store only the selected union (at most six
  records) alongside the original 128 KiB evidence budget. Capture errors
  are explicit and non-blocking. Nightly raw JSON gains provider date anchors.
- Behaviour preserved: no change to eligibility, execution order, prices,
  attempt caps, sizing, risk gates, stops, session status or notifications.
  No extra network request, database operation on the execution path, new
  scheduler, migration or scoring input. The new report opens SQLite read-only.
- Audit: the 7 September portfolio protocol already differed in stop-manager,
  candidate-grade, dual-score and auto-trade before this work. The logging
  changes also affect market-data and types fingerprints. No existing protocol
  was edited or re-frozen. The shadow has its own dated identifier and groups
  results by recorded source digest.
- Tests: `src/cron/auto-trade.test.ts`, `src/lib/auto-trade-evidence.test.ts`
  and `scripts/report-entry-shadow.test.ts` cover capture timing, exclusions,
  ties, capacity, ordering, failure isolation, byte limits, price anchors and
  paired observation completeness. Production build, typecheck and scoped
  lint passed. Full suite 2059/2060; existing fetch-retry timeout only.
- Author: GitHub Copilot, with explicit user approval.

### 2026-09-24 - d8d03fb, deployed - RS unit fixes installed on the Pi

- Approval: user asked to deploy, commit and push.
- Installed at 15:21:07 BST in an idle window, with no job running and all 4
  slots filled (AEM, ATRC, HALO, PLTR). The next auto-trade session was 17:00.
  PC-built Next build d8FJvTcOPGu2spe2qmvGc (disposable schema DB, automation
  and Telegram disabled) replaced 2f3RmPU9qeT-o8XvVeSen. The five runtime
  sources went in with it: dual-score.ts, candidate-grade.ts, nightly.ts and
  both plan allocation routes.
- Pre-deploy drift check across 840 tracked runtime/config files: the only
  runtime differences between PC HEAD and the Pi were these five files.
- Verified: all 1137 manifest hashes matched after install; heartbeat HTTP 200;
  service active. Protected files (.env, schema, dependency files, other sacred
  sources) and crontab were unchanged, and so were open positions, stops,
  TradeLog/StopHistory/migration counts and risk profile/operating mode. An
  on-Pi Node 20 smoke run confirmed percent-mode RS, auto-mode CSV conversion
  and minRelativeStrength 50.
- Rollback and evidence: `/home/nigel/rsfix-release-20260924-d8FJvTcOPGu2spe2qmvGc/`
  (build-before, source-before, baseline/after, staged bundle). Stop the engine
  while cron is idle, restore both, then start. Never restore DB or .env.
- Operational acceptance pending: tonight's 21:30 nightly ScoreBreakdown is the
  first run with corrected RS; the next auto-trade session with a free slot is
  the first run using the RS >= 50 gate.

### 2026-09-24 - uncommitted, not deployed - RS unit fixes (dual-score normaliseRow, candidate-grade RS gate)

- Approval: user asked to fix both bugs found in the 24 September review.
- File(s): `src/lib/dual-score.ts` (sacred), `src/lib/candidate-grade.ts`,
  callers `src/cron/nightly.ts`, `src/app/api/plan/allocation/route.ts`,
  `src/app/api/plan/allocation-score/route.ts`; research script
  `scripts/backtest-score-gates.ts` kept in parity.
- Why (1): `normaliseRow()` multiplied any RS strictly inside ±1 by 100, on the
  assumption it was a decimal fraction. Snapshot/DB rows are already percent. So
  in the nightly ScoreBreakdown that auto-trade reads, a stock 0.4% ahead of SPY
  scored full RS credit (+40%), and one 0.4% behind scored zero. The dashboard DB
  path (`dbRowToSnapshotRow`) never had this conversion, so the dashboard and
  auto-trade could show different NCS for the same row.
  Fix: an opt-in `normaliseRow(raw, { rsUnits: 'percent' })`, passed by the three
  DB-sourced callers. The default `'auto'` keeps the CSV-import behaviour.
- Why (2): the A-grade check `relativeStrength >= minRelativeStrength (0)` could
  never fail, because the scan's relativeStrength is 0-100 with 50 = level with
  SPY over 20 days. Default is now 50, so an A-grade candidate must not be
  lagging SPY. The check detail now states the scale.
- Behaviour preserved: all BQS/FWS/NCS weights, formulas, penalties, thresholds
  and the ATR% heuristic are unchanged. CSV-sourced normalisation is unchanged.
  RS values outside ±1% score exactly as before. Other grade checks, ordering,
  sizing, risk gates, stops and order submission are untouched.
- Intended behaviour change: nightly NCS moves for stocks whose 3-month RS is
  within ±1% of SPY; the RS score component moves by at most ~10.5 points. A-grade
  now rejects breakouts whose 20-day return lags SPY (RS < 50). In the historical
  breakout sample, about 2-4% of signals had RS below 50, so expected fill-rate
  impact is small.
- Tests: new candidate-grade cases (RS 35 → B, RS 50 → A, default is 50) and
  dual-score cases (percent mode keeps ±0.4, RS component values, values outside
  ±1 unchanged). Fixtures that used percent-style RS (8/10) moved to 60 on the
  0-100 scale. Full suite 2032/2033; the only failure is the pre-existing
  fetch-retry timeout. Repository tsc and scoped ESLint pass.
- Author: Copilot agent. Takes effect only after a separately approved deployment.

### 2026-09-14 - deployed, uncommitted - Safety batch schema-checked release

- Approval: user authorised safety batch deployment with schema/client checks
  first. Three runtime files: `src/lib/stop-manager.ts`,
  `src/lib/pre-execution-dry-run.ts`, `src/app/api/positions/execute/route.ts`.
  Installed with coherent Next build2f3RmPU9qeT-o8XvVeSen at11:56:39BST.
- Compatibility:61 generated client model contracts match workstation/Pi; all
  client columns exist in live SQLite; no unapplied/failed migrations. Production
  has User.operatingMode, unlike the fresh-migrations test fixture. No schema,
  migration files, client regeneration or dependency install was needed.
- Scope:581 runtime/build inputs compared; exactly the approved three differed.
  Preserve deployed accounting/logging; exclude research WIP. Build on PC only;
  no trading entry point invoked.126 focused regression tests rerun and passed.
- Installation: verify manifest/bundle/staged files and idle execution, stop only
  engine, preserve old build/source, switch matching runtime/build, start normally.
  Existing pre-start checks applied no schema changes; confirmed by before/after
  schema SQL and migration-record signatures. No scheduler/service-unit changes.
- Verified all1135 release files and24 protected hashes, unchanged positions,
  stops, TradeLog/StopHistory counts, settings and crontab. Engine active; heartbeat
  HTTP200 and empty execution payloadHTTP400 before submission. PIroot services
  unchanged during release. No valid order or stop update was sent for testing.
- Logging release's ordinary10:30UK-mid session also inspected: completed10:43:06,
  valid schema-v1 evidence, no omissions/errors, zero trades. This is not a
  post-safety-deployment trade validation. Natural fill/stop observation pending.
- Rollback/evidence: `/home/nigel/safety-repair-release-20260914-2f3RmPU9qeT-o8XvVeSen/`.
  Restore old build-before and matching three source-before files together while
  engine stopped and cron idle. Never restore database, .env or unrelated code.
- Author: GitHub Copilot, with explicit user approval.

### 2026-09-14 - local, uncommitted - Approved manual execution and atomic stop safety

- Approval: user explicitly approved the first safety-repair batch, beginning
  with regression tests. Scope: manual pre-submission risk, fill protection,
  confirmed-fill persistence and atomic stop raises. No deployment authorised.
- Runtime files: `src/lib/stop-manager.ts` (SACRED),
  `src/lib/pre-execution-dry-run.ts` and
  `src/app/api/positions/execute/route.ts` (risk-sensitive execution).
  Their three existing test files were extended; no new runtime module or schema.
- Before production edits, five new regression tests failed on the expected
  defects: oversized request accepted, alias/partial fills left without stops,
  post-buy self-HTTP save and concurrent stop120 overwritten by110.
- Stop writer: finite positive input, conditional update requiring OPEN and
  the exact previously read stop, followed by history in one transaction. A
  concurrent change throws StopLossError for reload/retry; no blind automatic
  retry, no formula or broker-stop changes. History failure rolls the raise back.
- Manual preflight: resolve stock and open holdings server-side, request refreshed
  prices and normalise to GBP once, apply existing floor-share sizing plus all
  six risk gates before buying. Existing holdings use market value, not entry
  cost. Missing/invalid valuation or risk data blocks; HEDGE exclusions remain.
- Execution requires that assessment and matching resolved broker identity;
  broker preflight rejects already-held or unreadable holdings. Partial fills
  trigger remainder cancellation and up to three reconciliation checks. Confirmed
  acquired quantity receives protection even if cancellation is uncertain, with
  a critical warning. Terminal fills with missing detail are reconciled too.
- Confirmed fills are recorded directly through Prisma, not a self-HTTP request
  or a post-fill permission check. Preserve account and broker ticker; retain
  decision quote, actual observed fill, broker order ID and cached assessment FX.
  TradeLog failure remains best-effort, and position-save failure stays critical.
- Preserved: automatic scan/grading/order path, six risk thresholds, fractional
  floor algorithm, protection formulas/levels, manual MARKET order type and
  requested stop price, broker stop quantity sign, existing primary preflight
  checks, cache invalidation and scheduled infrastructure. New manual reads and
  bounded reconciliation add work only on manual preflight/entry, not a daemon.
- Verification:126 relevant tests pass (32 preflight,35 route,59 stops).
  Five stop tests use real Prisma transactions against a disposable SQLite DB
  and two independent connections; verify stale writer, close race, rollback,
  ordinary raise/no-op and invalid inputs. Route tests use real preflight for
  valid/over-budget cases with broker/network mocked and fake timers.
- Full suite:2020/2021 pass across136 files. The only failure is the existing
  fetch-retry exhaustion timeout/obsolete expectation from the review. TypeScript,
  six-file ESLint and editor diagnostics pass. No real broker or production DB.
- Fixture caveat: migrations alone lacked User.operatingMode. No migration was
  changed; temporary test schemas were generated with migrate diff from the
  current schema and applied only to disposable DBs. They are removed afterward.
- Remaining limits: existing FX estimates/fallbacks, manual health/trigger policy,
  market-order slippage and simultaneous entry reservation are not redesigned.
  Unknown cancellation can still lead to later fills requiring reconciliation.
  This does not certify every direct DB stop writer or HTTP nightly parity.
- Manual release gate: approve separately, validate database schema/client
  compatibility and matching build/source, then inspect ordinary stop changes
  and any natural manual execution. Never place an order merely to test a release.
- Author: GitHub Copilot, with explicit user approval.

### 2026-09-14 - deployed, uncommitted - Decision evidence release inspection

- Approval: user authorised deployment and inspection of the logging-only work.
- Runtime files: `src/cron/auto-trade.ts` and `src/lib/auto-trade-evidence.ts` only,
  installed09:29:40BST. Prior implementation entry below describes the changes.
- Preserved: trading decisions, .env/settings, schema, dependencies, scheduler,
  accounting build/source, holding quantity and protective stop. No orders, manual
  scans, service restarts, rebuild, migration or Git publication by this release.
- Verification:99 tests rerun; two-member archive and exact file hashes; Node20
  syntax; guarded idle installation; installed-helper smoke with network forbidden;
  18 protected-file hashes and unchanged engine/config process identities.
- External event: PIroot bridge restarted cleanly09:29:02BST before installation,
  changingPID121260 to134853. Caught by the service-baseline assertion, verified
  in systemd journal and recorded separately. The deployment did not restart it.
- Remaining gate: first real post-deployment session, scheduled10:30BST, and an
  eventual natural fill. Latest08:33UK heartbeat is pre-release, not new capture.
- Rollback/evidence: `/home/nigel/decision-logging-release-20260914/`, containing
  original caller, baseline, bundle, staged sources and installation/verification
  JSON. Restore caller first while idle, then remove the new helper only.
- Author: GitHub Copilot, with explicit user approval.

### 2026-09-14 - pending - Approved logging-only decision evidence

- Files: `src/cron/auto-trade.ts`, existing `src/cron/auto-trade.test.ts`, and
  new `src/lib/auto-trade-evidence.ts` with its colocated tests.
- Approval: user approved the research review's logging-only repair/capture
  step, including the sacred auto-trade path. No deployment was authorised.
- Why: the existing session heartbeat retained counts but not ranked inputs,
  and several early exits wrote no heartbeat. Historical AEM instrumentation
  was lost during the August deployment regression documented below; the
  restored writer needs regression coverage, not invented historical values.
- Change: add schema-v1 decision evidence to existing heartbeat details, using
  existing score timestamps and already-read account/position data. Capture
  ordered eligible tickers, bounded eligible/near-qualified detail, gate and
  live-price outcomes, cached-cash timestamps, sizing, attempts and results.
  Existing structured logs retain the pre-execution slate and pre-submission
  decisions. Source hashes cover twelve selected files once per session.
- Record disabled, missing-user and failed-scan exits explicitly. Fatal errors
  retain the original rejection after a best-effort failed-session record.
  Existing heartbeat fields/statuses are retained on previously recorded paths.
- Entry logging reuses the exact existing decision/slippage calculations and
  adds the scores already used by the grader to existing TradeLog columns.
  Existing COMPLETE execution-log records retain decision fields and whether
  the TradeLog write succeeded; missing evidence is explicitly reported.
- Behaviour preserved: session/holiday/health/regime gates; A-grade selection;
  stable rank ordering; anti-chase; earnings deferral; account routing; floor
  sizing; all six risk gates; attempt cap; actual buy/stop order payloads;
  polling/retries; stop protection; transaction and non-blocking log policy.
  No schema, settings, strategy weights, stop rules, network requests, daemons,
  extra scanner, retention job or deployment changes. The additional metadata
  uses the existing user SELECT, not another account lookup.
- Limits: at most 100 eligible and 20 near-qualified detail rows, with complete
  eligible ticker order and omission counts. Evidence above 128KiB is replaced
  by an explicit capture error, leaving legacy summary fields intact. Raw quote
  timestamps are unavailable and remain null; request/receipt/decision times
  must not be treated as exchange quote times. Selected source hashes do not
  certify the entire deployed dependency graph or complete historical capture.
- Tests: 99 pass across `src/cron/auto-trade.test.ts` (87) and
  `src/lib/auto-trade-evidence.test.ts` (12). The actual cron flow runs against
  mocked DB/broker/network boundaries, with real grader/sizer/risk functions.
  Tests assert exact buy/stop values, ordering/cap, each early gate, no-trade,
  scan/fatal errors, deferrals, concentration, missing fields and logging failures.
  Full TypeScript and scoped ESLint pass. No live order test or full-suite claim.
- Release check: deploy only after separate approval, while the cron is idle;
  keep helper and caller together. Inspect the next normal scheduled session's
  schema/session ID/source hashes, omissions, score/quote timing, and outcome.
  A new observed fill is still needed to validate production instrumentation.
- Author: GitHub Copilot, with explicit user approval.

### 2026-09-07 - pending - Approved display-only broker accounting cache

- File: `src/lib/position-sync.ts` (risk-sensitive header). User explicitly
  approved retaining account-matched GBP accounting in its existing GET/cache
  path. No closing, order, sizing, stop or polling changes are authorised.
- Change: retain validated broker GBP cost/value/P&L, purchase evidence and at
  most 400 daily observations inside the existing persisted price-cache entries.
  Match user/account/instrument/opening/quantity; invalidate accounting after a
  confirmed empty account response without changing stale-price behavior.
- Preserved: quote prices, fetch count/cadence/backoff, position closing and all
  execution paths. No database schema change or new daemon/cache file.
- Tests: targeted position-sync tests cover account isolation, existing-request
  counts, no position updates and empty-account metadata invalidation. All 17
  pass, including expired accounting recovery without resurrecting quotes and
  preservation of legacy fresh-cache quote behavior. The full accounting slice
  passes 61 tests in nine files; full TypeScript and changed-file ESLint pass.
  Cache persistence defaults remain unchanged for every non-accounting caller.
- Release: user authorised deployment on 7 September. Engine build
  `WOvP_xOXHffZxMwN85ofc` active at 15:35 BST; exact live broker-fill cash and
  unchanged position quantities/stops verified before PIroot's 15:38 release.
  Execution/risk source, .env, schema and schedule hashes were unchanged.
  The source patch remains uncommitted; rollback source/build are retained.
- Author: GitHub Copilot, with explicit user approval.

### 2026-08-24 - pending - Health gate: measure staleness in trading time, not wall clock

- File(s):
  - `src/cron/auto-trade.ts` (SACRED): added a private `weekendHoursBetween()` helper
    and used it inside `evaluateHealthGate` to discount Saturday/Sunday hours before
    comparing against `HEALTH_STALE_HOURS`. The constant is unchanged at 30.
  - `src/cron/auto-trade.test.ts`: 7 new cases in the existing health-gate describe.
- Why: the gate was silently blocking ALL trading every Monday.
  - `HealthCheck` is written by nightly, which runs `30 21 * * 1-5` — weekdays only.
  - The last write of each week is Friday 21:30. Monday's sessions are then 58.8h
    (08:20) to 71h (20:30) old against a 30h wall-clock threshold, so every one of
    the five Monday sessions failed closed with "no new entries".
  - Observed in production: `logs/auto-trade.log` 2026-08-24 14:59 reported
    "Health: stale (65h old > 30h)"; `HealthCheck.runDate` was 2026-08-21T20:34Z.
  - Cost was roughly one trading day in five, lost silently. It also explains the
    recurring "nothing has traded" reports, previously attributed to weak candidates.
  - The gate's INTENT was always right ("did the last nightly run?"). Only its
    arithmetic was wrong: it measured wall clock while the producer runs weekdays.
- Behaviour preserved — the guard keeps its teeth:
  - A genuinely missed Friday nightly STILL blocks on Monday: a Thursday record is
    ~34.8h of trading time after the discount, which exceeds 30h. Covered by test
    "still BLOCKS on Monday when the Friday nightly actually failed".
  - Mid-week behaviour is bit-identical — no weekend falls in the interval, so the
    discount is zero. The existing boundary, missing-record, RED, lowercase and
    AMBER tests all pass unchanged (fixture date 2026-05-29 is a Friday).
  - Fail-closed semantics intact: absent, non-finite, stale and RED all still block.
  - RED still blocks even when the discount makes the record fresh.
  - The weekend walk only runs when a record already looks stale, and steps by
    calendar day (not fixed 24h) so a DST change cannot shift the boundary. It has
    a defensive `break` so a bad clock cannot loop forever.
  - No change to gates, sizing, routing, stop tiers, execution or the anti-chase
    guard. `HEALTH_STALE_HOURS` deliberately NOT raised — widening it would blunt
    detection of a genuinely missed weekday nightly.
- Holiday check: `nightly.ts` inspects holidays only to annotate its summary
  (L215-230) and calls `runHealthCheck` unconditionally (L275), so a bank-holiday
  Monday still writes a record and Tuesday is unaffected.
- Tests: `npx vitest run` 1870/1871 pass — the single failure
  (`withRetry > throws after all retries exhausted`) is the pre-existing 5000ms
  timeout. `npx tsc --noEmit` clean. `auto-trade.test.ts` 64/64.
  Not covered: the gate is still not exercised end-to-end, because `runAutoTrade`
  is unexported and the module self-executes on import. Runtime proof comes from
  the next live session's log.
- Author: GitHub Copilot (agent), on user instruction.

### 2026-08-24 - pending - Consolidation merge: restore lost fill instrumentation in auto-trade

Merges `agents/i-am-having-some-issues-with-previous-copilot` into main. That
branch was the true origin of the 2026-08-18 production work; main had only ever
received a copy of it, via the reverse-sync earlier today. This merge makes main
the single source of truth and lets the branch be retired.

- File(s):
  - `src/cron/auto-trade.ts` (SACRED): takes the branch's fill instrumentation,
    which records `decisionPrice`, `decisionAt`, `limitPrice`, `brokerSlippagePct`
    and `entryExtensionPct` on each ENTRY row. 12 references, merged without
    conflict on top of the 2026-08-21 heartbeat/capacity work already in main.
  - Non-sacred, same merge: `deploy/deploy-to-pi.ps1` (Prisma-client regeneration
    guard), `docs/WORK_LOG.md`, `docs/TRADING-RESUMPTION-CRITERIA.md`.
- Why this matters — the instrumentation was silently DEAD in production:
  - The 2026-08-18 migration added the five columns, and the Pi's generated Prisma
    client knows them, but the Pi's `auto-trade.ts` contained ZERO references to
    them. Exactly 1 of 48 `TradeLog` rows has them populated.
  - Cause: the instrumented `auto-trade.ts` lived only on this branch. It ran from
    2026-08-18 until 2026-08-21, when a deploy of `auto-trade.ts` from main (which
    lacked the instrumentation) overwrote it. The columns have been NULL since.
  - Consequence: `slippagePct` still conflates chase with true broker slippage —
    the exact defect the migration was written to fix. Any slippage cohort built
    from live data before this merge is unreliable.
- Behaviour preserved:
  - The merge was clean on this file; no gate, sizing, routing, stop-tier or
    execution logic was hand-edited. The 2026-08-21 heartbeat/capacity diagnostics
    and the anti-chase/live-revalidation guards are intact.
  - Instrumentation writes are additive and all five columns are nullable, so a
    failure to populate them cannot block or alter an order.
  - Stop constants remain 3.0 / 3.0 / 2.0 with `TRAIL_ACTIVATION_R`; this merge
    does not touch `stop-manager.ts` or `types/index.ts` (main already matched).
- Conflicts and how they were resolved: only `scripts/backtest-exit-rules.ts` and
  its test conflicted, both "both-added". Main was taken in each case after
  verifying it is a superset — the test file was +51/-0 against the branch, and
  the script's 3 "removed" lines were confirmed to be lines refactored in place by
  today's `trailFrom` / `stopBasis` work, not dropped branch content.
- Tests: `npx tsc --noEmit` clean; `npx vitest run` — see commit body for counts.
- Author: GitHub Copilot (agent), on user instruction.

### 2026-08-24 - pending - Reverse-sync: adopt the live Pi's stop logic into main

Main is being brought into line with what production has actually been running
since 2026-08-18. `stop-manager.ts` and `types/index.ts` here are taken verbatim
from the Pi, not authored fresh. This is the retroactive audit entry that the
original change never received.

- File(s):
  - `src/types/index.ts`: `ATR_STOP_MULTIPLIER` 1.5 -> 3.0,
    `ATR_TRAILING_MULTIPLIER` 1.5 -> 3.0, new `TRAIL_ACTIVATION_R = 2.0`.
  - `src/lib/stop-manager.ts` (SACRED): `calculateTrailingATRStop` takes
    `initialRisk` / `activationR` and holds the trail back until
    `(highestClose - entryPrice) / initialRisk >= activationR`. Once cleared it
    stays cleared, because `highestClose` is monotonic.
  - `prisma/schema.prisma` + `prisma/migrations/20260818140000_add_execution_instrumentation`:
    nullable `decisionPrice`, `decisionAt`, `limitPrice`, `brokerSlippagePct`,
    `entryExtensionPct` on `TradeLog`.
  - Also adopted: `nightly.ts`, `health-check.ts`, `market-data.ts`,
    `ticker-maps.ts`, `regime-history.ts`, and 14 previously-uncommitted files
    including `scripts/backtest-exit-rules.ts`.
- Why (production's own rationale, preserved from the in-code comments):
  - Execution cost is a fixed percentage of PRICE while edge is measured in R, so
    a narrow stop makes R small and lets fixed costs consume the edge. At 1.5xATR,
    R is ~5% of price and a 50bps round trip costs 0.10R; at 3.0xATR, R is ~10% and
    the same 50bps costs 0.05R.
  - Backtested over 11,790 stored signals across 5 years with realistic fills:
    1.5x returned -0.049R per trade, 3.0x returned +0.156R. 1.5x breaks even near
    35bps; 3.0x stays positive beyond 150bps.
  - The trail previously ratcheted from day one, cutting winners at +0.2R to +0.5R
    while losers still paid a full -1R. Gating at +2R was the single largest
    improvement in that backtest.
  - `slippagePct` conflated chase with true broker slippage; a 14.12% "outlier"
    was investigated for a week before proving to be a EUR/USD mismatch on an ADR.
- Behaviour preserved:
  - No behaviour change in production — production already runs exactly this. The
    change is to the repo, which was stale.
  - Monotonic enforcement untouched; the trail still only ratchets up.
  - Position sizing absorbs the wider stop automatically (`riskPerShare =
    entry - stop`), so cash risk per trade is unchanged and only share count moves.
  - The migration is additive and all-nullable; no trading history is rewritten.
  - Repo-side fixes that production lacks were deliberately NOT overwritten:
    `filter-attribution.ts` / `score-tracker.ts` `'TAKEN'` matching,
    `position-sync.ts` broker-fill timestamps, `candidate-outcome-enrichment.ts`
    bar ordering. A blind merge was avoided because 9d57334 is an ancestor of the
    merge base and would have been reverted.
- Tests: `npx tsc --noEmit` clean; `npx vitest run` 1857/1858 pass, the single
  failure being the pre-existing `withRetry` 5000ms timeout. Count rose from 1789
  because production's five test files had never been in CI.
- Author: original change unknown (pre-existing production work); transcribed and
  reconciled by GitHub Copilot (agent), on user instruction.

### 2026-08-24 - 31e8346 (REVERTED) - Stop widening to 2xATR / trail-from-high - withdrawn before deployment

Recording a change that was committed and then reverted the same day, so the
reasoning survives and nobody re-derives it.

- File(s) touched then restored: `src/types/index.ts`, `src/lib/stop-manager.ts`
  (SACRED), `src/lib/stop-manager.test.ts`, `src/lib/stop-pipeline.test.ts`,
  `src/components/risk/TrailingStopPanel.tsx`.
- What it proposed: `ATR_STOP_MULTIPLIER` 1.5 -> 2.0, `ATR_TRAILING_MULTIPLIER`
  1.5 -> 3.0, and trailing from the highest HIGH rather than the highest close.
- Why it was withdrawn: the repo was stale. The live Pi had already been running
  `ATR_STOP_MULTIPLIER = 3.0` plus `TRAIL_ACTIVATION_R = 2.0` since 2026-08-18,
  backed by a backtest over 11,790 signals across 5 years. This change was derived
  from 26 closed trades. Shipping it would have **cut the initial stop from 3.0x to
  2.0x and deleted the +2R trail activation gate entirely** — undoing the
  better-evidenced work. It was caught during deployment by diffing the running
  system against the repo, before any file was written to the Pi.
- Root cause of the error: git was treated as the source of truth for what
  production runs. It was not — the Pi is deployed by file copy and had never been
  reverse-synced. Production state is now captured on branch
  `prod-snapshot-2026-08-24` (commit ccb8b8c).
- What survives and is still worth testing: production trails from the highest
  CLOSE while the stop rests at the broker as an intraday order. Of 22 stop-outs,
  7 were intraday-only — the day closed back above the stop — and 6 of those 7
  recovered above entry within 10 sessions. Trailing from the highest HIGH would
  align the level with the execution basis. That should be evaluated with the
  existing `scripts/backtest-exit-rules.ts` harness on 11,790 signals, NOT asserted
  from a 26-trade sample.
- Behaviour preserved: none of this reached production. The Pi was untouched.
- Author: GitHub Copilot (agent), on user instruction.

### 2026-08-21 - pending - Auto-trade emits heartbeats on silent skip paths + capacity diagnostics

- File(s):
  - `src/cron/auto-trade.ts`:
    - Added an `AUTO_TRADE` heartbeat write (`status: 'SKIPPED'`) to the three early exits that previously returned without one: no-T212-account (`reason: 'no-t212-account'`), zero-equity (`reason: 'zero-equity'`, plus the `equity` value), and the health gate (`reason: 'health-gate'`, plus `healthGate.reason` as `message` and `scanned`).
    - Added `openPositionsExHedge`, `maxPositions`, `blockedByMaxPositions` to the scan-session and trading-session heartbeat payloads, derived from the already-loaded `existingPositions` and `RISK_PROFILES[riskProfile].maxPositions`.
    - Threaded `userId` into `sendSessionSummary` as its first parameter, replacing two hardcoded `'default-user'` literals in its `prisma.position` queries. All four call sites updated.
    - Replaced `readyCandidates.indexOf(candidate)` in the rate-limit branch with the loop index (`for (let candidateIndex = ...)`).
- Why: Six gates (weekend, market-holiday, early-close, kill-switch, operating-mode, regime) already wrote a heartbeat on exit; three did not. When those three fired, no `AUTO_TRADE` row was written at all, making a blocked run indistinguishable from the cron failing to execute. The capacity fields answer "was this a no-trade because the portfolio was full, or because nothing triggered?" without inference from `skipReasons` prose.
- Behaviour preserved:
  - No gate logic changed. Every heartbeat write is additive and placed immediately before an existing `prisma.$disconnect(); return;` pair, so the exit conditions, ordering, and short-circuit semantics are identical.
  - `evaluateHealthGate`, `revalidateLivePrice`, and `validateInstrumentCurrency` are untouched.
  - Risk gates, position sizing, stop-placement tiers, account routing, the `MAX_TRADES_PER_SESSION` attempt cap, and the terminal-error abort path are untouched.
  - The `indexOf` -> index swap is behaviour-identical for distinct candidate objects (and strictly more correct if a reference were ever repeated, where `indexOf` would return the first match rather than the current position).
  - `userId` is `'default-user'` at its single definition in `runAutoTrade`, so the queries inside `sendSessionSummary` resolve to the same value as the literals they replaced.
- Tests:
  - `npx vitest run src/cron/auto-trade.test.ts src/cron/auto-trade-stop-retry.test.ts` — pass.
  - `npx vitest run` — 1784/1785 pass; the single failure (`withRetry > throws after all retries exhausted`, `src/lib/fetch-retry.test.ts`) is a pre-existing 5000ms timeout unrelated to this change.
  - `npx tsc --noEmit` clean.
  - Not covered: the heartbeat writes are not exercised at runtime by any test. `runAutoTrade` is not exported and the module self-executes on import, so the suite only reaches Gate 0. Runtime emission is unverified until a gate fires in production.
- Author: GitHub Copilot (agent), on user instruction.

### 2026-06-08 - pending - Entry revalidation forces a fresh quote

- File(s):
  - `src/cron/auto-trade.ts`:
    - Changed the execution-time live-revalidation fetch from `getBatchPrices(tickers)` to `getBatchPrices(tickers, /* forceRefresh */ true)`, with an explanatory comment. This is the only price that authorizes a real buy.
- Why: The quote cache has a 5-minute TTL (`QUOTE_TTL`, `src/lib/market-data.ts`), so an entry could fire on a quote up to ~5 minutes stale. `forceRefresh=true` routes all tickers to the uncached path, forcing a live `yf.quote()` so entries are always judged against a guaranteed-fresh price.
- Behaviour preserved:
  - `revalidateLivePrice` decision logic is byte-for-byte unchanged (all four SKIP/KEEP branches, the no-chase ceiling, the floor check, and missing-price defensiveness). Only the freshness of the price input changed.
  - The separate existing-position risk-gate fallback fetch (`getBatchPrices(priceMissing)`) is deliberately left un-forced — Yahoo is a fallback for gate denominators there, not a new-entry trigger. T212 remains primary.
  - All other gates, sizing, stop tiers, account routing, and execution path untouched.
- Tests:
  - `npx vitest run src/cron/auto-trade.test.ts src/cron/auto-trade-stop-retry.test.ts` — 78/78 pass.
  - `npm run typecheck` passes (pre-commit).
- Author: GitHub Copilot (agent), on user instruction.

### 2026-05-29 - pending - Auto-trade health gate fails closed on stale health (R2)

- File(s):
  - `src/cron/auto-trade.ts`:
    - Added `HEALTH_STALE_HOURS = 30` constant and pure exported `evaluateHealthGate(lastHealthCheck, now)` returning `{ action: 'PROCEED' } | { action: 'BLOCK', reason }`. Missing health record or a health check older than 30h returns BLOCK (fail closed); otherwise PROCEED.
    - Wired the helper into the trading-session gate chain as "Gate 5" (after regime, before sizing), blocking the run with a diagnostic reason when health is stale/absent. Scan-only sessions are unaffected.
  - `src/cron/auto-trade.test.ts`:
    - Added an `evaluateHealthGate` describe block: proceed when fresh, block when missing, block when older than 30h, boundary check exactly at 30h.
- Why: 2026-05-29 ORACLE SYSTEM AUDIT finding R2. The auto-trade run consumed the health signal but had no fail-closed path: if the nightly health pipeline silently stopped updating, auto-trade would keep trading on stale health indefinitely. This makes a stale/absent health record halt new entries rather than trading blind.
- Behaviour preserved:
  - All existing gates unchanged; the health gate is additive and placed after the regime gate so regime blocking still takes precedence.
  - The anti-chase guard (`revalidateLivePrice` no-chase ceiling, floor check, missing-price defensiveness) is byte-for-byte unchanged.
  - `evaluateHealthGate` is pure — no DB, broker, or network access (the caller supplies `lastHealthCheck`).
  - Scan-only sessions still skip the trading gates entirely. Sizing, stop tiers, account routing, and execution path untouched.
- Tests:
  - `npx vitest run src/cron/watchdog-checks.test.ts src/cron/auto-trade.test.ts` — 70/70 pass.
  - `npm run typecheck` passes; `npx next build` passes.
- Author: GitHub Copilot (agent), on user instruction.

### 2026-05-29 - pending - Auto-trade anti-chase ceiling re-enforced at execution time

- File(s):
  - `src/lib/entry-quality-engine.ts`:
    - Exported the existing `NO_CHASE_ATR_BOUND = 1.2` constant (was module-private) so the cron reuses the same trusted no-chase bound rather than a duplicated magic number. No value or logic change.
  - `src/cron/auto-trade.ts`:
    - Imported `NO_CHASE_ATR_BOUND` from `@/lib/entry-quality-engine`.
    - Extended `revalidateLivePrice` with an optional 4th param `atr?: number` and a no-chase ceiling check: after the floor check, if `atr` is finite and > 0, SKIP when `livePrice > entryTrigger + NO_CHASE_ATR_BOUND × atr` with a diagnostic reason. Missing / non-finite / non-positive ATR skips the ceiling check (floor still applies) so a broken ATR pipeline cannot silently halt all trades.
    - Call site now passes `c.technicals?.atr` as the 4th argument. No other execution logic changed.
  - `src/cron/auto-trade.test.ts`:
    - Added a `live-price anti-chase ceiling` describe block with 7 contract tests: keep when extended-but-under ceiling, keep exactly at ceiling (strict `>`), skip above ceiling (with reason-text checks), no-enforce when ATR is undefined / 0 / negative, and floor-precedence when below trigger.
- Why: 2026-05-29 audit finding. The anti-chase guard (scan-time `BLOCKED_CHASE` in `candidate-grade.ts`, plus the engine's `noChasePrice` ceiling) only saw the scan-time price. The 2026-05-28 live-price revalidation re-checked the floor (`live >= trigger`) but had no upper bound, so a candidate whose live price ran above the no-chase ceiling between scan and execution would pass revalidation and be bought at market — a chased, extended entry that H-3 then pairs with a very tight stop, raising stop-out probability. This re-enforces the same ceiling the entry-quality-engine already defines, using the live price and scan-time ATR.
- Behaviour preserved:
  - All existing gates unchanged. The floor check (skip below trigger) and missing-price defensiveness (skip on undefined/NaN/<=0) are byte-for-byte unchanged and still take precedence over the new ceiling check.
  - The 4th param is optional; the prior 3-arg call contract and all existing `revalidateLivePrice` tests remain valid.
  - Scan-only sessions still skip the revalidation gate entirely.
  - `revalidateLivePrice` remains pure — no DB, broker, or network access.
  - Market-order execution path, sizing, stop tiers, and H-3 gap-up stop tightening are untouched.
- Tests:
  - `npx vitest run src/cron/auto-trade.test.ts` — 45/45 pass (incl. 7 new ceiling tests + the 10 prior revalidation tests).
  - `npx tsc --noEmit` passes.
- Author: GitHub Copilot (agent), on user instruction.

### 2026-05-28 - pending - Auto-trade live-price revalidation + heartbeat skip-reason logging

- File(s):
  - `src/cron/auto-trade.ts`:
    - Added pure exported `revalidateLivePrice(scanPrice, entryTrigger, livePrice)` helper returning `{ action: 'KEEP' } | { action: 'SKIP', reason }`. Skip-on-missing-price (undefined / NaN / <= 0) is the defensive default; below-trigger live price also returns SKIP with a diagnostic reason. Placed next to the other exported helpers (`widenStop`, `effectiveStopForFill`, `realisedGateFootprint`).
    - Inserted a live-price revalidation block after `readyCandidates.sort(...)`, gated on `session !== 'scan'` and `readyCandidates.length > 0`. Performs a single batched `getBatchPrices(tickers)` (already imported), applies `revalidateLivePrice` per candidate, splices losers out of `readyCandidates` in-place (same pattern as the existing earnings-deferral splice loop), and collects the drops into a `liveRevalidationSkipped` array. Fetch failure logs a warning and falls through to an empty price map — every candidate then skips with "Live price unavailable", keeping the gate defensive.
    - Seeded the existing `skipped` array with `liveRevalidationSkipped` so the new drops surface through the unchanged Telegram session-summary path.
    - Added `skipReasons: skipped.map(s => ({ ticker, reason }))` to the heartbeat `details` JSON. No existing field renamed or removed.
  - `src/cron/auto-trade.test.ts`:
    - Imported `revalidateLivePrice` from `./auto-trade` (same pattern as `auto-trade-stop-retry.test.ts`).
    - Added a `live-price revalidation` describe block with 10 contract tests: keep when live >= trigger, skip when below trigger, skip when undefined / NaN / 0 / negative / Infinity, and reason-text content checks for both diagnostic paths.
    - Added a `heartbeat skip-reason logging` describe block with 4 contract tests covering empty case, populated case, JSON round-trip, and the eligible>0/executed=0 diagnostic-blind-spot case.
- Why: Two motivations from the 2026-05-28 investigation of "markets bullish but zero autobuys":
  1. (Skip-reason logging) Heartbeats stored `skipped: <count>` with no reasons. When `eligible > 0` and `executed = 0` (observed on 2026-05-26 us-close: `eligible:4, executed:0, skipped:4`) the system was silent about WHY. Per-candidate skip reasons were already collected for Telegram; this exposes them to the heartbeat record so post-hoc DB queries can answer the diagnostic question.
  2. (Live revalidation) The auto-trade scan can be 2–22h old at execution time. The 2026-05-27 sacred change made the `price >= entryTrigger` gate strict at scan time, but a candidate that broke out at scan time may have fallen back before the cron fires. The new gate re-checks live price right before sizing, and skips both (a) candidates that have slipped back below trigger and (b) candidates whose live price cannot be fetched (defensive — never trade on stale scan-price alone). Skip-on-fetch-failure is the deliberate choice; the alternative (proceed on scan-price) was rejected because it re-opens the staleness hole the gate is meant to close.
- Behaviour preserved:
  - All existing gates (master enable, weekend, holiday, early-close, kill switch, broker config, operating mode, regime, health, session sleeve filter, A_GRADE_BUY classification, defense-in-depth `price >= entryTrigger` at scan time, earnings deferral, sizing, risk gates, account routing, max-attempt cap, terminal-error session abort, buy placement, fill polling, stop-placement retry tiers, gap-up stop tightening, realised gate footprint, DB position write, Telegram notifications, alert routing) are unchanged.
  - Scan-only session is unchanged — the revalidation gate is explicitly skipped for `session === 'scan'`.
  - Heartbeat `details` keeps every existing field (`type`, `session`, `scanned`, `ready`, `eligible`, `executed`, `failed`, `unprotected`, `skipped`, `trades`); `skipReasons` is purely additive.
  - Telegram session-summary content is unchanged in shape — revalidation drops appear in the existing `Skipped (N)` block with the same `{ticker, reason}` format as every other skip.
  - `revalidateLivePrice` is a pure function with no side effects, no DB access, no broker calls.
- Tests:
  - `npm run test:unit -- src/cron/auto-trade.test.ts src/cron/auto-trade-stop-retry.test.ts` — all existing tests still pass plus 14 new contract tests (10 revalidation + 4 heartbeat).
  - `npm run typecheck` passes.
- Author: GitHub Copilot (2026-05-28)

### 2026-05-27 - pending - Dashboard manual buy breakout confirmation

- File(s):
  - `src/lib/pre-execution-dry-run.ts` - Added a `BREAKOUT_TRIGGER` dry-run check. When an entry trigger is supplied, execution now fails if the current price is below `entryTrigger`.
  - `src/app/api/positions/execute/route.ts` - Accepts optional `currentPrice` and `entryTrigger` fields and passes them into the server-side pre-execution dry run before any live Trading212 order is placed.
  - `src/components/portfolio/BuyConfirmationModal.tsx` - Sends the dashboard candidate's scan price and scan entry trigger with the manual execution request.
  - `src/lib/pre-execution-dry-run.test.ts` - Added trigger-failed and trigger-confirmed regressions, and updated the dry-run check count.
- Why: Dashboard display paths already filtered for trigger-met candidates, but the live manual execution endpoint also needed a server-side confirmation gate so a stale or crafted request cannot buy below the breakout trigger when trigger context is available.
- Behaviour preserved:
  - Existing dry-run checks for stop validity, position sizing, risk gates, anti-chase, spread, cooldown, freshness, and duplicate positions are unchanged.
  - Manual execution still supports callers that do not provide trigger context, but dashboard buys now provide it.
  - Visible dashboard ready-to-buy filtering remains `price >= entryTrigger`.
- Tests: `npm run test:unit -- src/lib/candidate-grade.test.ts src/cron/auto-trade.test.ts src/cron/auto-trade-stop-retry.test.ts src/lib/pre-execution-dry-run.test.ts src/app/api/positions/execute/route.test.ts` passes, 5 files / 129 tests. `npm run typecheck` passes.
- Author: GitHub Copilot (2026-05-27)

### 2026-05-27 - pending - Strict breakout-only auto-buy execution

- File(s):
  - `src/lib/candidate-grade.ts` - Removed the near-trigger A-grade allowance. `A_GRADE_BUY` now requires `price >= entryTrigger`; below-trigger `READY` candidates remain `B_GRADE_WATCH` even with exceptional scores.
  - `src/cron/auto-trade.ts` - Added a defense-in-depth `price >= entryTrigger` filter before execution so future grading changes cannot re-enable anticipatory auto-buys. Updated the no-trade skip reason to say no triggered A-grade candidates were found. Auto-trade heartbeat now reports `PARTIAL` when a buy succeeds but its protective stop is missing.
  - `src/lib/candidate-grade.test.ts` - Replaced the near-trigger promotion regression with a strict breakout regression.
- Why: The near-trigger rule made auto-buy behave like a moving pre-breakout target. The documented system intent is confirmation-based: READY candidates are watchlist-only, and automated buys require the breakout trigger to be met.
- Behaviour preserved:
  - Regime, health, earnings, data-quality, anti-chase, cooldown, risk-gate, session, routing, sizing, broker-order, fill-polling, stop-placement, and max-attempt gates are unchanged.
  - Trigger-met A-grade candidates still execute through the existing auto-trade path.
  - Existing CRITICAL alert behavior for unprotected positions is preserved; heartbeat now also reflects the degraded session state.
- Tests: `npm run test:unit -- src/lib/candidate-grade.test.ts src/cron/auto-trade.test.ts src/cron/auto-trade-stop-retry.test.ts` passes, 3 files / 84 tests.
- Author: GitHub Copilot (2026-05-27)

### 2026-05-26 — complete — Add uk-mid + us-mid sessions, per-session volume thresholds

- File(s):
  - `src/cron/auto-trade.ts` — Added `uk-mid` and `us-mid` to `Session` type and `SESSION_CONFIGS`. Added `minVolumeRatio` to `SessionConfig` interface. Volume thresholds: uk=0.15, uk-mid=0.5, us=0.15, us-mid=0.6, us-close=0.4, scan=0.8. Updated `isStockForSession` to handle `uk-mid` (same as `uk` — `.L` stocks only). Updated early-close gate to also skip `us-mid`. Updated header docs and error messages.
- Why: Volume ratio at session times was physically unreachable — uk at 08:20 saw 0.03–0.21 (threshold 0.8), us at 14:45 saw 0.03–0.17 (threshold 0.8), us-close at 20:30 saw 0.30–0.60 (threshold 0.6). System had never executed a trade because of this. Mid-day sessions give a second chance with higher volume. Early sessions use low thresholds to catch open breakouts.
- Behaviour preserved:
  - All safety gates unchanged (kill switch, regime, health, risk gates, earnings deferral, max trades per session)
  - Position sizing, stop placement, execution logic untouched
  - Existing sessions (uk, us, us-close, scan) retain same sleeves and market filtering
  - Scan session still never trades
- Tests: auto-trade.test.ts updated with uk-mid and us-mid session filtering tests
- Author: Copilot (2026-05-26)

### 2026-05-18 — pending — ORACLE AUDIT remediation: F-3 trailing-stop level preservation

- File(s):
  - `src/lib/stop-manager.ts` — `generateTrailingStopRecommendations` return type adds `recommendedLevel: ProtectionLevel`. New `levelOrder` array + `TRAILING_ATR_IDX` constant; `recommendedLevel = currentIdx >= TRAILING_ATR_IDX ? currentLevel : 'TRAILING_ATR'`. Reads `position.protectionLevel as ProtectionLevel`.
  - `src/cron/nightly.ts` — Step 3b consumer: passes `rec.recommendedLevel` to `updateStopLoss` and `trailingStopChanges.push({ ...level: rec.recommendedLevel })`.
  - (Non-sacred) `src/lib/candidate-grade.ts` + tests, `src/lib/position-sync.ts`, `DASHBOARD-GUIDE.md` — F-1, F-2, F-4 from same audit; logged here for cross-reference only.
- Why (ORACLE AUDIT 2026-05-18, finding F-3, severity LOW): nightly trailing-step routinely downgraded the displayed protection-level label from `LOCK_08R` / `LOCK_1R_TRAIL` back to `TRAILING_ATR` because `updateStopLoss` was called with a hard-coded `'TRAILING_ATR'` arg. The stop *value* was correct (monotonic invariant held), but the displayed level mis-represented the position's protection state on dashboards and in alerts. Operator-facing only; no risk to capital.
- Behaviour preserved:
  - Monotonic stop invariant unchanged. Stop value still computed by existing `calculateTrailingATRStop`.
  - All decision branches in `generateTrailingStopRecommendations` produce the same `recommendedStop`, `currentStop`, `change`, `changePct` as before.
  - Positions at `INITIAL` or `BREAKEVEN` still upgrade to `TRAILING_ATR` on trailing-step (`currentIdx < TRAILING_ATR_IDX`).
  - Positions already at `LOCK_08R` / `LOCK_1R_TRAIL` keep that label (was: silently downgraded).
  - No call-site outside `nightly.ts` Step 3b is affected.
- Tests: `src/lib/stop-manager.test.ts` and `src/lib/candidate-grade.test.ts` full suites pass (83 tests). Targeted vitest run on position-sync + auto-trade + auto-trade-stop-retry (55 tests) also clean. `npx tsc --noEmit` clean.
- Author: ORACLE AUDIT remediation agent (2026-05-18)

### 2026-05-17 — pending — ORACLE SYSTEM AUDIT remediation: all 8 findings (H-1..4, M-1..4)

- File(s):
  - `src/cron/auto-trade.ts` — H-3 `effectiveStopForFill()` helper + Phase C stop-tightening; H-4 `positionsForGates` uses `gbpPrice * shares` not `entryPrice * fxRatio * shares`; M-3 `realisedGateFootprint()` helper + post-fill push uses realised fill state; M-4 extended retry tier (15s/45s/90s at widest factor) after immediate widen loop, skipped on terminal 401/403.
  - `src/cron/nightly.ts` — H-1 pyramid auto-exec calls `validateRiskGates` with GBP-normalised snapshot (fail-closed, 7-day PYRAMID_ADD alert throttle); H-2 pyramid polls `getOrder` 12×5s (404 fallback to `getPositions`) before DB write, cancel-on-timeout; H-4 pyramid snapshot uses `gbpPrice * shares`; M-1 drift auto-correct gated behind `ENABLE_DRIFT_AUTOCORRECT` env (default OFF), `DB > T212` emits CRITICAL `STOP_MISMATCH` alert with dashboard guidance (12h throttle).
  - `src/lib/scan-engine.ts` — H-4 concentration `value` = `currentPriceGbp * shares` (was `entryPriceGbp * shares`).
  - `src/lib/stop-manager.ts` — M-2 trailing-ATR price-divergence band 20%–500% fires throttled `STALE_MARKET_DATA` alert per ticker (24h dedupe); calc continues so monotonic stop still computed; >500% hard skip unchanged.
  - Tests: `src/lib/risk-gates.test.ts` (+3 H-1 tests), `src/cron/auto-trade-stop-retry.test.ts` (+6 H-3 tests, +7 M-3 tests).
- Why (ORACLE SYSTEM AUDIT 2026-05-17): system-level audit identified 4 HIGH findings (all on the theme of concentration safety eroding over time) and 4 MEDIUM findings (instrumentation + correctness at edges). Detail:
  - **H-1**: pyramid auto-exec in Step 6-auto of nightly bypassed `validateRiskGates`, allowing the size add to breach sleeve/cluster/sector caps if the position had grown materially since the original entry.
  - **H-2**: pyramid wrote DB on order submit, not on fill — broker rejection or partial fill produced phantom DB shares that the position-sizer + risk-gates used as "real" for subsequent calls.
  - **H-3**: gap-up fills inflated realised stop risk to `(filledPrice - plannedStop)`, which could be 2-3× the planned per-share risk the position-sizer was designed against. Worst-case after 3 widen retries ~2.6× planned.
  - **H-4**: concentration value used entry price × shares, so profitable positions silently freed sleeve/cluster headroom that didn't exist at market value.
  - **M-1**: drift detector auto-corrected `DB_HIGHER` by lowering DB stop to broker stop — silently rewriting the DB to the looser of two values, bypassing operator review.
  - **M-3**: after first trade fills, the next candidate's gate snapshot used planned `entryTrigger * planned shares` not realised fill — second trade through gates that the realised footprint would breach.
  - **M-4**: Phase C declared `UNPROTECTED_POSITION` after 3 widen attempts (~2 s total), missing transient T212 hiccups on the 30-90 s scale.
  - **M-2**: trailing-ATR only flagged >500% divergence as data corruption; smaller-scale (20–500%) divergence silently produced bad stops.
- Behaviour preserved:
  - Monotonic stop invariant (stops NEVER decrease) unchanged across all files.
  - Phase A/B/D structure unchanged. Existing buy-failure / fill-timeout / DB-failure / terminal-error / kill-switch / regime-gate / ISA-routing paths byte-identical.
  - Position-sizer, dual-score, regime-detector, risk-gates math unchanged. (`risk-gates.ts` not modified.)
  - First widen attempt (factor 1.0) still uses the original stop exactly for well-formed requests.
  - Pyramid first-time-gate: when `validateRiskGates` returns 0 violations and the existing fill/cancel paths are clean, the new code path is byte-identical to the previous one apart from the (correctly) raised stop on gap-up fills.
  - Drift-detector behaviour byte-identical when operator sets `ENABLE_DRIFT_AUTOCORRECT=true`.
  - Trailing-ATR >500% skip behaviour byte-identical; new alert is fire-and-forget so calc never blocks on alert delivery.
- Tests:
  - +3 new tests for H-1 in `risk-gates.test.ts` (sleeve breach, position-size breach, allow-when-within-caps).
  - +6 new tests for H-3 in `auto-trade-stop-retry.test.ts` (`effectiveStopForFill()` contract + worst-case widen).
  - +7 new tests for M-3 in `auto-trade-stop-retry.test.ts` (`realisedGateFootprint()` contract: filledPrice/shares/stopPrice usage, FX conversion, fallback, risk-floor, gap-up regression).
  - Full vitest suite: **118 files / 1697 tests all pass** (was 1690 + 7 new).
  - `npx tsc --noEmit` clean.
- Operator-visible behaviour change: `ENABLE_DRIFT_AUTOCORRECT=true` env var is now required to keep the old M-1 auto-correct behaviour. Default is OFF — first nightly will surface any pre-existing `DB > T212` drift as a CRITICAL `STOP_MISMATCH` alert instead of silently rewriting the DB.
- Author: ORACLE SYSTEM AUDIT remediation agent (2026-05-17)

### 2026-05-16 — pending — auto-trade.ts: H4 stop-retry-widen + M1 heartbeat.kind stamping

- File(s): `src/cron/auto-trade.ts` (Phase C of `executeTrade`, Phase D `actualStopPrice` propagation, 8 heartbeat sites, top-of-file helpers); supporting test `src/cron/auto-trade-stop-retry.test.ts` (new).
- Why (audit 2026-05-16): Two findings landed in the same sacred file, so they are bundled into one edit:
  - **H4 (HIGH)** — single-attempt stop placement left positions UNPROTECTED on any T212 error. A transient 5xx or price-too-close 400 on the first try meant a live long position with no stop until manual intervention. The catch path raised a CRITICAL alert but did not retry.
  - **M1 (MEDIUM)** — the watchdog and midday-sync drift detector matched heartbeats by `details.contains(...)` JSON-string search, which is brittle and (per the H2 fix in Stage 1) was masking a missed nightly when a midday-OK heartbeat coincidentally matched. The structural fix is a `kind` discriminator column on Heartbeat; this sacred edit stamps `kind: 'AUTO_TRADE'` on the 8 heartbeat writes in this file.
- Fix:
  1. **H4 retry-widen loop**: Phase C of `executeTrade` now attempts stop placement up to 3 times with progressively wider stops (factors `1.0, 1.33, 1.67` applied to the entry-stop gap). Each attempt is logged via `logExecution(STOP_FAILED ...)` with the attempt number and widen factor. 401/403 (terminal auth/permission) short-circuit the loop. A 500 ms delay separates attempts. The variable `actualStopPrice` tracks the price that succeeded and is used for the DB Position write (`stopLoss`, `currentStop`, `initial_stop`, `initialRisk`), the TradeLog write (`initialStop`, `initialR`), the `COMPLETE` execution log, and the `TradeResult` return value — so the DB matches what is live at the broker, not the originally-requested price. After all retries fail, the existing UNPROTECTED_POSITION alert path runs unchanged.
  2. **M1 kind stamping**: added `kind: 'AUTO_TRADE'` to every `prisma.heartbeat.create` in this file (8 sites: weekend skip, market-holiday skip, early-close skip, kill-switch skip, operating-mode skip, regime-block, scan-session done, final summary). Schema migration `20260516120000_add_heartbeat_kind` adds the nullable column and an index.
  3. **Helpers extracted to top-of-file**: `STOP_RETRY_WIDEN_FACTORS`, `STOP_RETRY_DELAY_MS`, `STOP_TERMINAL_STATUS_CODES`, and the pure `widenStop(filledPrice, originalStop, factor)` function. All exported so the contract is locked down by the new test file.
- Behaviour preserved:
  - Phase A (market buy) and Phase B (fill polling) are unchanged.
  - Buy-failure / fill-timeout / DB-failure paths are unchanged.
  - The CRITICAL UNPROTECTED_POSITION alert + Telegram notification still fires when all 3 stop attempts fail (`stopPlaced === false && success === true`).
  - First attempt uses the original `stopPrice` exactly (factor `1.0`) — for a well-formed stop request, behaviour is byte-identical to the previous single-attempt path.
  - All 8 gate paths still return early after writing their heartbeat; nothing in the gating logic changed.
  - Auto-trade kill switch (Gate 2), regime gate (Gate 4), health gate (Gate 5), per-session attempt cap, terminal-error abort, and ISA-routing rule from prior incidents (2026-04-30) are unchanged.
  - Position-sizer, scan-engine, dual-score, regime-detector, stop-manager, risk-gates are not touched.
- Tests:
  - New `src/cron/auto-trade-stop-retry.test.ts` — 11 tests covering `widenStop()` math, factor monotonicity, three-attempt cap, retry-delay non-zero, terminal-status-code set.
  - Existing 22 auto-trade.test.ts contract tests still pass (they test TradeResult shape, not the loop body, so are unaffected).
  - Heartbeat readers in watchdog.ts and midday-sync.ts already migrated in the same audit batch to filter by `kind: 'NIGHTLY'` / `kind: 'MIDDAY_SYNC'`; auto-trade heartbeats are not queried by those readers.
- Author: ORACLE AUDIT remediation agent (2026-05-16)

### 2026-05-01 — pending — auto-trade.ts: persist t212Ticker on Position.create

- File(s): `src/cron/auto-trade.ts` (only the `tx.position.create` call inside Phase D)
- Why (incident report): Today's hourly status report read "Positions: 9/4" with UNFI, GOOGL, and PWR each appearing twice. Auto-trade had created the rows correctly with the right entry-stop `initialRisk` math but left `t212Ticker = null`. The follow-up `/api/trading212/sync` then queried existing positions filtered by `source: 'trading212'`, missed the auto-trade rows, and re-created them as fresh trading212 rows — this time with `t212Ticker` set and `initialRisk` defaulted to 5% of entry. Result: every auto-traded ticker became two OPEN rows, the max-positions blocker tripped, and the dashboard showed 9/4 against 6 real T212 holdings.
- Fix: pass `t212Ticker: t212Ticker` (the value already destructured from `candidate`) into the Position.create payload. The follow-up broker sync now resolves these rows by their full T212 ticker on the next run instead of treating them as missing.
- Behaviour preserved: Order placement, fill detection, stop placement, regime gate, kill switch, attempt cap, terminal error abort, ISA/Invest routing, position sizing, FX, and TradeLog writes are all unchanged. The only schema-touching change is one additional non-null field on the new Position row — and the value is one already in scope from the candidate.
- Tests: 22/22 existing auto-trade unit tests pass. New 15-test regression suite for the broker-sync merge logic (`src/lib/trading212-sync-merge.test.ts`) directly covers the matching path that failed: full T212 ticker primary key, bare-ticker fallback for null-t212Ticker rows, cross-account guard, close-detection. Plus a new A4 health check + 6 unit tests in `src/lib/health-check.test.ts` that fires RED whenever two OPEN rows share `(stockId, accountType)` so the next occurrence is caught within an hour rather than waiting for a Telegram report. Full suite: 109 files, 1565 tests pass.
- Author: RPI Agent (incident response, 2026-05-01)

### 2026-04-30 — pending — auto-trade.ts: CRITICAL — attempt cap + terminal error abort + revert routing

- File(s): `src/cron/auto-trade.ts`
- Why (incident report): At 21:35 BST a manual `us-close` re-run was triggered. The market was closed, so T212 queued buy orders without filling; `executeTrade` returned `result.success = false` for every candidate due to the polling timeout. The previous loop only incremented `tradesExecuted` on success, so `MAX_TRADES_PER_SESSION = 2` was never reached and the loop drained the entire ready list, placing real T212 buy orders on each candidate (3 orders accepted: GOOGL, PWR, UNFI; many more rejected by T212 with `i-s-a-ineligible-instrument` and `insufficient-free-for-stocks-buy`). The previous routing change "let T212 reject anything truly ineligible" — that turned out to mean burning a real order placement before the rejection, which is unsafe.
- Fixes (three layered safety guards):
  1. **Attempt cap**: introduced `tradesAttempted` counter; cap is now applied to ATTEMPTS, not just SUCCESSES. The loop cannot exceed `MAX_TRADES_PER_SESSION` order placements regardless of fill outcomes.
  2. **Terminal error abort**: introduced `TERMINAL_ERROR_PATTERNS` (insufficient funds, kill switch, account suspended). On match, `sessionAbortReason` is set and all subsequent candidates are marked skipped without an attempt.
  3. **Routing reverted to safe rule**: only route to ISA when stock is EXPLICITLY tagged `isaEligible=true` (null and false both → Invest). The previous "ISA-only user → ISA for everything" routing was too permissive and produced T212 ineligible-instrument rejections. The currency advisory log was removed (no longer relevant under strict routing).
- Behaviour preserved: `executeTrade` is unchanged. Stop placement, position sizing, regime gates, kill switch, monotonic stop rule, FX handling, risk gates, A-grade filtering, and Telegram notifications are all identical. The only behaviour changes are the three safety guards above plus the routing tightening.
- Tests: 22/22 auto-trade unit tests pass. Manual incident verified: with attempt cap, the same scenario would have produced exactly 2 attempts (1 success + 1 fill-timeout, then session ends). With terminal error abort, the insufficient-funds pattern from the same incident would have aborted after the first such error. Audit entry follows the rule: "supersede with a new entry that explains the change in understanding" — the prior entry's "let T212 reject" assumption is now superseded.
- Author: PR Review agent (incident response, 2026-04-30 21:35 BST)

### 2026-04-30 — 6d7fe1d — auto-trade.ts: smarter ISA-only routing + currency mismatch advisory

- File(s): `src/cron/auto-trade.ts` (only `getAccountTypeForStock` and the routing call site in `runSession`)
- Why: Old routing required `sleeve='CORE' AND isaEligible=true` to send a candidate to ISA. For an ISA-only user, this excluded GBP-listed ETFs and HIGH_RISK stocks — they fell through to Invest, hit the "Invest not connected" path, and were skipped. The new rule: when only ISA is connected, route everything (except explicit `isaEligible=false`) to ISA. T212 ISA accepts US shares (with FX) and UK-listed UCITS ETFs; let T212 reject anything truly ineligible. The dual-account case (both connected) is unchanged.
- Behaviour preserved: All risk gates, position sizing, regime checks, kill switch, stop placement, monotonic stop rule, position creation, FX handling, and order execution paths are untouched. The change is **routing-only** — `executeTrade` and downstream behaviour are identical. Currency-mismatch logging is **advisory only** (warn log) — no skip, no block.
- Tests: All 22 auto-trade unit tests pass. Full suite 108/108 test files pass. New helper test coverage isn't added because the change is to a private function with no exported surface; existing route-level tests cover the integration.
- Author: PR Review agent (T212 audit, ship-all batch)

### 2026-04-30 — pending — auto-trade.ts: relax t212ApiSecret requirement (legacy single-token auth)

- File(s): `src/cron/auto-trade.ts` (only `getT212Client`)
- Why: T212 docs show two auth modes — Basic `key:secret` AND legacy single-token `Authorization: <apiKey>`. Today T212 commonly issues a single token with no separate secret. The previous gate `!user.t212ApiSecret || !user.t212IsaApiSecret` blocked these users from connecting. `Trading212Client` constructor now treats an empty `apiSecret` as legacy auth and sends the key directly in the header.
- Behaviour preserved: All routing logic, regime gates, kill switch, stop placement, position creation, risk gates, currency handling, and ISA/Invest selection are untouched. Only the credential-validity check changed: secret is no longer required, key + connected flag still are. `decryptField(... ?? '')` is null-safe so missing secret in DB doesn't throw.
- Tests: trading212-dual updated (1 test renamed to focus on missing-key, 1 new test added asserting key-only legacy auth is accepted). Full T212 test suite 39/39 pass. positions/execute (24 tests) pass with the same relaxation applied.
- Author: PR Review agent (T212 audit, ship-all batch)
### 2026-04-30 — pending — auto-trade.ts: skip candidates whose T212 account isn't connected (don't error)

- File(s): `src/cron/auto-trade.ts`
- Why: When the user has only an ISA account connected (no Invest), `getAccountTypeForStock` still routed non-ISA-eligible US stocks (e.g. GOOGL, PWR, IRM, CAT, HASI, FDX) and untagged ETFs (VUSA, EIMI) to Invest. `getT212Client('invest')` then threw "Trading 212 Invest account not connected", producing 8 noisy per-candidate Telegram failures and 8 execution-log writes per session. This is a configuration mismatch, not a trade failure.
- Behaviour preserved: Routing rules unchanged for connected accounts (ISA-eligible CORE → ISA; everything else → Invest). T212 client construction, order placement, polling, fill detection, stop-loss placement, position creation, risk gates, kill switch, regime checks, and Trade Notifications for actual trades are all untouched. Only the routing function's return type changed: `T212AccountType` → `T212AccountType | null`. The single caller in `runSession` now handles `null` by adding to `skipped[]` (same shape used for "Zero shares after sizing", "No T212 ticker mapped", etc.) instead of calling `executeTrade` which would throw.
- Tests: Full suite 108 test files pass (no new tests added — change is defensive and the existing trade-result/skip-result assertions remain valid). Manual trace: ISA-only user with US-only candidates now reports `Trades: 0 executed, 0 failed, 8 skipped (T212 account not connected for this stock)` instead of `0 executed, 8 failed`.
- Author: PR Review agent (live diagnosis from 30/04/2026 US Near-Close session)

### 2026-04-30 — pending — auto-trade.ts: per-candidate dual-score lookup

- File(s): `src/cron/auto-trade.ts`
- Why: Auto-trade's `classifyCandidate` call was passing a shared `GradingContext` with no `ncs/fws/bqs`. The grader defaults missing scores to worst case (NCS=0, FWS=100, BQS=0), so every candidate failed the A_GRADE_BUY thresholds. Result: 0 A-grades across 8,402 historical ScanResult rows; every auto-trade run produced `eligible: 0` and zero trades. Fix wires the existing dual-score data (already produced nightly into ScoreBreakdown) through to grading per candidate via the new `getLatestScoresByTicker` helper.
- Behaviour preserved: Risk gates, regime checks, health checks, Trading212 order placement, ISA/Invest routing, kill switch, throttled alerts, and the entry/exit logic are all unchanged. Only the input to `classifyCandidate` was upgraded — ncs/fws/bqs are now per-candidate instead of always-null. A_GRADE_BUY filtering and ranking logic downstream is untouched.
- Tests: 39/39 candidate-grade + score-lookup tests pass (2 new tests cover the resolver). Full suite 1540/1540. No `auto-trade.test.ts` changes were required because the call signature is preserved (still `classifyCandidate(c, ctx)`).
- Author: RPI agent (Phase 3 implementation)

### 2026-04-29 — 6bba3cf — auto-trade.ts: throttle failure-only Telegram alerts

- File(s): `src/cron/auto-trade.ts`
- Why: Repeated identical failures (kill-switch, mode-blocked, no-T212, scan-fail, fatal crash) were spamming Telegram. Migrated those four blocked-gate notifications and the fatal-crash catch to `sendThrottledTelegramAlert` with new `ALERT_CATEGORY` keys.
- Behaviour preserved: Order placement, gate logic, exit paths, briefings, and success notifications all unchanged. Only failure-path Telegram calls were wrapped; the underlying control flow is untouched.
- Tests: All existing `auto-trade.test.ts` cases still pass (1443/1443 total). No new tests required because the wrapping is purely additive.
- Author: RPI agent (Phase 3 implementation)

### 2026-04-28 — 1b0d9ed — execution-mode: weekday EXECUTION (was Tuesday-only)

- File(s): `src/lib/execution-mode.ts`, `src/types/index.ts` (`getCurrentWeeklyPhase`), `src/cron/auto-trade.ts` (gate read)
- Why: System was blocking buys on Mon/Wed–Fri and only allowing Tuesday. User required consistent buy capability throughout the week.
- Behaviour preserved: Sat/Sun stay PLANNING. Mon–Fri all return EXECUTION. Stop management, regime gates, and risk caps unchanged.
- Tests: `execution-mode.test.ts` weekday matrix expanded; auto-trade integration tests still pass.
- Author: RPI agent (cycle 1)

### 2026-05-22 — auto-trade.ts + candidate-grade.ts: near-trigger A-grade + session volume thresholds
- File(s): `src/cron/auto-trade.ts`, `src/lib/candidate-grade.ts`
- Why: System had **never** auto-traded — 0 execution logs, 0 A-grades ever recorded. Root cause: A-grade required `price >= entryTrigger` (20-day high + ATR buffer) but scans run only 3-4× daily, consistently missing intraday breakouts by <1%. Additionally, volume ratio threshold of 0.8 was unreachable at the 14:45 scan (09:45 ET, ~10% of daily volume).
- Changes:
  - **Near-trigger allowance** (candidate-grade.ts): READY candidates within 1% of trigger (`nearTriggerMaxGap: 1.0`) with NCS ≥ 80 (`nearTriggerMinNCS: 80`, elevated from standard 70) now qualify for A_GRADE_BUY. All other checks (filters, FWS ≤ 30, BQS ≥ 55, volume, RS, ATR) still required. Standard trigger-met path unchanged.
  - **Session volume threshold** (auto-trade.ts): `us-close` session uses `minVolumeRatio: 0.6` (vs default 0.8). By 15:30 ET ~80% of daily volume has traded; 0.6 ratio at that point represents strong participation. Earlier sessions keep 0.8.
- Behaviour preserved: All hard blocks (regime, health, earnings, risk gates, anti-chase, cooldown) unchanged. Stop management, position sizing, execution flow untouched. The near-trigger path raises the NCS bar from 70→80 to offset pre-breakout entry risk.
- Tests: 37/37 candidate-grade tests pass (3 new: near-trigger A-grade, near-trigger NCS<80 → B, gap>1% → B). No auto-trade test changes needed — call signature preserved.
- Author: Copilot CLI agent

### 2026-08-13 — pending — auto-trade.ts: bounded limit entries, broker preflight, and fill-timeout cancellation

- File(s): `src/cron/auto-trade.ts`, `src/cron/auto-trade.test.ts`
- Why: Entries were placed as unbounded market orders, so realised fill price could exceed the anti-chase ceiling that `revalidateLivePrice` had just validated. Three further gaps: (a) a buy could double into a holding the broker already had but the DB did not track; (b) an unfilled order was abandoned resting at the broker with "DO NOT place stop"; (c) `profile_used` was hardcoded `'BALANCED'` regardless of the candidate's actual risk profile.
- Changes:
  - `placeMarketOrder` -> `placeLimitOrder` at `maxEntryPrice` (DAY validity). `revalidateLivePrice` now returns that ceiling — the no-chase bound when the trigger is met, else the live price.
  - Broker position preflight: a non-zero existing quantity aborts with `BROKER_POSITION_EXISTS` (critical) instead of buying. Fill detection is now delta-based (`quantity - brokerQuantityBefore`), not absolute.
  - Fill timeout now cancels the resting limit, then reconciles 3x against positions so a late or partial fill still receives a protective stop. `critical` is now raised only when cancellation itself failed.
  - New `validateInstrumentCurrency` gate via the T212 instruments cache, with GBp/GBX normalisation; mismatch or missing metadata skips the candidate.
  - `profile_used` records `candidate.riskProfile`; trade Telegram messages carry `deliveryKind: TRADE_EXECUTION | GENERAL`.
- Behaviour preserved: Risk gates, regime checks, kill switch, health checks, earnings and cooldown blocks, position sizing, FX conversion, ISA/Invest routing, stop placement logic, and the anti-chase ceiling arithmetic are all unchanged. The change bounds the entry price and adds pre/post-trade reconciliation; it does not alter which candidates qualify.
- Tests: `tsc --noEmit` clean. Vitest 1782/1783 pass (120/121 files). The single failure, `fetch-retry.test.ts > throws after all retries exhausted`, is pre-existing and unrelated — that file is untouched by this change (last modified 2026-05-20) and fails in isolation because its backoff exceeds the 5s vitest timeout.
- Author: Copilot CLI agent (laptop migration commit sweep)
<!-- Append new entries above this line. Never edit historical entries; supersede with a new entry that explains the change in understanding. -->
