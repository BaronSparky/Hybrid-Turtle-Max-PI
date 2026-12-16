# Work Log

Durable, append-only memory for this project. Survives session resets and
context compaction. Most recent entries first.

**Rules:** append only. If a decision is later reversed, write a new entry
explaining the change in understanding — never edit history.

**Format:** date, what changed, why, and anything a future session would get
wrong without it.

---

## 2026-12-16 - Allocation monitoring and stop verifier deployed to Pi

User approved publication and Pi deployment. Source `1b42c4e`, production
build `5k71p1tJmp-6BnlvZj97F` verified 10:14:53 GMT, before the 10:30 session.
Installed the health and stop checks, standalone verifier, nightly cron and
nightly API. Built on PC with the existing Pi Performance page from `d8d03fb`;
offline research and local-only dashboard additions were not deployed.

251 focused tests, lint, typecheck and scoped production build passed.
Verified 675 unchanged build inputs, 61 model mappings, 1,136 installed
hashes, 33 protected files, environment metadata, crontab and eight DB
invariants including positions, stops, trades, executions and migrations.
Service restarted normally, HTTP heartbeat 200, scheduler and timer active.
Installed standalone verifier returned VERIFIED for both holdings at 10:15 GMT.
Replaying the 07:55 GBP marks with the original entry records showed drift
at GBP 211.18 equity and no breach at hypothetical GBP 250. Match by open
position ID: a single historical heartbeat can contain multiple successful
fills, including positions now closed. No manual trading or nightly job ran.

Rollback: `/home/nigel/monitoring-release-20261216-1b42c4e/` retains
`source-before`, `build-before`, package, manifests and pre/post checks.
While cron is idle, stop the dashboard, restore the five original sources
and matching `d8FJvTcOPGu2spe2qmvGc` build, then start and verify health.
Never restore DB, settings or schedule. Pending: check `stopVerification`
and step 7f in the next naturally scheduled 21:30 nightly heartbeat.

---

## 2026-12-16 - Equity-aware sizing warnings and read-only stop verification (local)

The user approved retiring downward drift correction. The new verifier never
writes stops or orders, even with `ENABLE_DRIFT_AUTOCORRECT=true`. The separate
protection and stop-raising steps are unchanged. Both nightly adapters verify
the final book after possible pyramid fills, without requiring BROKER_ADAPTER
or a stop adjustment. Compare account identity, holdings and one active GTC
sell stop per instrument. Failed reads are not proof of missing orders. Review
the heartbeat's `stopVerification` and the in-app notification, especially in
trade-only Telegram mode. [Operator guide](../DASHBOARD-GUIDE.md#nightly-broker-protection).

C3 now includes idle cash in its denominator and reports current GBP marks
separately from recorded fill size. Only a unique taken entry and matching
successful attempt with contemporaneous equity and Gate 6 limit establish
entry compliance. Do not infer it from today's prices or a nearby snapshot.

Local verification: disposable SQLite and mocked GETs reproduced two compliant
entries with later drift, and a short-coverage critical alert with no position
or stop mutation. Production build, typecheck and scoped lint passed; 2070/2071
tests passed (known fetch-retry timeout). No deployment, live order or settings
change. After a separately approved release, check the standalone verifier
and the first scheduled heartbeat.

---

## 2026-12-15 - Phase 6 monitoring installed on the Pi; natural acceptance pending

Phases 4-6 committed and pushed as `8244236`. The user approved the monitoring
deployment. Installed only the seven [audited runtime/report files](SACRED_FILE_CHANGES.md)
at 15:06:49 GMT. The cron wrapper runs TypeScript sources directly. No restart,
dashboard rebuild, schema/config update, schedule change or test order. The
historical studies stay on the PC.

243 focused tests passed. On the Pi the bundle and installed files matched the
published Git blobs, helper smoke checks passed, and the initial read-only
report returned `NO_CAPTURE`. This is not a real decision observation. The
14:45 US session completed at 14:58:18 before installation, gated by BEARISH.
Check the 17:00 US-mid session and the 21:30 nightly sync from retained records.
Expect an `entryShadow` only if the job reached final candidate selection;
gated or interrupted runs cannot validate picks. Compare natural evidence with
the recorded release digest. Wait for genuinely new outcomes before drawing
conclusions or considering ranking changes.

---

## 2026-12-15 - Phase 6 decision-time shadow built locally, not activated

The user approved logging-only changes to the protected auto-trade path.
[Protocol and report](../README.md#phase-6-prospective-entry-shadow-2026-12-15-v1)
and [sacred-file audit](SACRED_FILE_CHANGES.md). Freeze rank, ATR% and
20-session momentum picks after live revalidation and deferrals. No new orders,
scanner, broker requests, migration, service or task. The dated shadow is
separate from the old portfolio replay. Do not backfill or silently refresh
that protocol's source hashes.

Primary observation: 20-provider-session decision-quote marks in planned risk
units net of 50 bps; 5/10-session diagnostics. Use only matched opportunities
with a choice of names. The final heartbeat is the report source; the earlier
structured log is an independent check, not a second observation.

Verified locally with mocked trading and end-to-end synthetic SQLite evidence,
including unchanged buy/stop calls, missing and delayed marks, shortened
sessions, duplicate rejection, source separation and unchanged DB hash.
Typecheck, scoped lint and production build passed. Suite 2059/2060, only
the known fetch-retry timeout. No Pi access, broker action or deployment.
After separate release approval, verify a natural session and first completed
nightly anchors before assuming the monitor is collecting useful evidence.

---

## 2026-12-15 - Phase 5 entry quality and trade selection

Keep the current ranking. None of the three fixed alternatives beat the
scanner in both periods. This was an [offline comparison](../README.md#phase-5-entry-quality-and-trade-selection)
only, not a change to live trading or a prospective monitoring deployment.

Using the same September snapshot and holdout boundary as Phase 4, generate
signals without requiring future stock returns. This yields 19,661 structural
signals rather than 19,190. Require aligned US history and a known stock sleeve,
the 0.8 ATR extension limit, default gap guard, three-day bullish SPY proxy,
reconstructed signal-close score gates, 20-close RS at least level with SPY
and no median ATR spike. Do not infer CORE for unmapped stocks when ranking.
Exclude 629 otherwise screened signals spanning the 2025 split and 660 without
the full SPY window. Of 7,536 remaining candidates, 7,421 were compared over
561 days; 57 days had fewer than three names and two had incomplete outcomes.

Mean net R per selection slot at 50 bps, counting missed fills as zero:

| Method | Before 2025 (322 days) | 2025+ (239 days) | Later fills / 478 | Later advantage vs scanner without best day |
|---|---:|---:|---:|---:|
| Same-day average | +0.0593 | +0.0792 | n/a | -0.0001 |
| Scanner rank | +0.2296 | +0.0692 | 386 | 0 |
| Highest ATR% | +0.0474 | +0.1325 | 386 | +0.0267 |
| Greatest extension within guards | +0.0359 | -0.0082 | 419 | -0.1019 |
| Strongest 20-session gain | +0.1663 | +0.1226 | 384 | +0.0168 |

Both ATR% and momentum selected ERAS on 12 December 2025 (+16.486R modelled)
instead of HRMY (-1.055R). Removing that day cuts their later advantages from
+0.0633R and +0.0534R to the figures above. At both 0 and 100 bps the scanner
still led before 2025 and ATR% led later. Do not tune on these inspected dates.

This uses structural triggers and reconstructed nightly scores, assumes SPY
alignment for missing VWRL, and lacks historical intraday quotes, earnings,
cooldowns, broker slippage adjustments and account risk/position constraints.
Overlapping trades, current universe membership and missing histories limit
interpretation. These are not actual A-grade shortlists or portfolio returns.
The next useful check is a separately dated, prospective shadow comparison
against real eligible shortlists, with no order changes.

Verified: 110 focused tests, typecheck, scoped ESLint, three full friction runs,
later-period cross-check with the original LIVE simulator, and Phase 4 parity.

---

## 2026-12-14 - Phase 4 historical exit comparison

Keep the current exits. The failed-breakout benefit on seven recent completed
positions did not generalise to the broader historical sample. No execution,
broker, database schema, scheduled task, deployment or frozen protocol change.

[Reproduction and metric definitions](../README.md#phase-4-historical-exit-comparison).
The September research DB (SHA-256
`22b537fbc0a87e03a9f67385be1aace314d61cb091498ff801a1811420cd6a13`)
had 1,258 SPY sessions through 21 August 2026. The historical runner excludes
bars on or after 8 September 2026 at query time. The 2025+ data within this
snapshot had already been inspected; this is not fresh holdout evidence.

Of 19,190 structural signals, 12,443 were paired. First applicable exclusions:
1,906 dotted symbols (US universe proxy), 761 incomplete windows, 346 invalid
OHLC or volume windows and 3,734 opens outside the trigger/chase bounds.
Require exact SPY session alignment, up to 399 prior bars including the signal
and 61 forward bars. Rebuild RS, volume ratio and ADX as of closes one and five.
Replay LIVE protection first; overlays can only shorten a trade. All paired
LIVE outcomes matched the existing simulator.

| Rule | Mean R, 50 bps | Max drawdown R | Capture | LIVE winners cut / hurt / lost | Mean R, 100 bps |
|---|---:|---:|---:|---:|---:|
| LIVE | +0.0917 | 991.91 | 64.65% | 0 / 0 / 0 | +0.0269 |
| Progressive lock | +0.0715 | 976.11 | 58.36% | 772 / 626 / 311 | +0.0067 |
| Failed breakout | +0.0710 | 812.37 | 52.50% | 825 / 819 / 748 | +0.0062 |
| Both | +0.0539 | 836.10 | 47.14% | 1,467 / 1,339 / 1,007 | -0.0109 |

Drawdown, capture and winner counts above use 50 bps. The 4,011-signal
research combo also favoured LIVE (+0.1587R vs +0.1447R, +0.1265R and
+0.1168R). Drawdown sums concurrent one-R signals without position or cash
limits. Results are price-only, exclude dividends and currency revaluation,
and are subject to universe selection, overlap and complete-window bias.
They do not predict account performance. Verified both full historical runs,
74 focused tests, repository typecheck, scoped ESLint and dashboard replay parity.

---

## 2026-09-24 - RS fixes deployed, all prior work committed and pushed

User asked to deploy, commit and push. This supersedes the "not deployed" and
"uncommitted" statements in earlier entries.

- Commits: 0f097fd (7 Sep research backtests/replay), 2a2bb04 (14 Sep decision
  logging and safety batch, already live), d8d03fb (RS fixes), 86f1a2b
  (score-gate research), plus this docs record. Prior uncommitted work is now
  in history.
- Deployed build d8FJvTcOPGu2spe2qmvGc at 15:21:07 BST with the five RS-fix
  runtime files. A drift check first confirmed the Pi runtime otherwise matched
  HEAD. Hashes, heartbeat, protected files, crontab, positions and DB counts
  were verified; details and rollback are in
  [sacred-file log](SACRED_FILE_CHANGES.md).
- Still to observe: the 21:30 nightly ScoreBreakdown with corrected RS, and the
  first entry session with a free slot applying the RS >= 50 gate. All four
  slots were full at deployment, so no immediate entry behaviour changed.

---

## 2026-09-24 - RS unit bugs fixed locally (not deployed)

User approved fixing the two RS bugs found by the score-gate review. This entry
supersedes the "not fixed" note in the entry below.

- `dual-score.ts` (sacred): `normaliseRow` gains an opt-in `rsUnits: 'percent'`.
  The nightly ScoreBreakdown (read by auto-trade) and both plan allocation routes
  now pass it. A ±1% RS is no longer inflated ×100. CSV imports keep the old
  `'auto'` heuristic. No weights or formulas changed.
- `candidate-grade.ts`: `minRelativeStrength` default 0 → 50. On the scan's
  0-100 scale, 50 means level with SPY, so A-grade now rejects laggards; the old
  check could never fail. The detail text states the scale.
- Test fixtures using percent-style RS (8/10) now use 60. New regression tests
  cover both fixes. Full suite 2032/2033, with only the known fetch-retry
  failure. tsc and scoped ESLint pass.
- Live effect requires a separate deployment approval. Expect small NCS shifts
  for near-SPY RS stocks and a small drop in A-grade candidates that lag SPY.
  Details: [sacred-file log](SACRED_FILE_CHANGES.md).

---

## 2026-09-24 - Score-gate backtest: NCS/BQS/FWS gates add no measurable edge

User asked for a strategy-effectiveness review and then for changes that could be
made now. Only research code was added. No live source, thresholds, settings,
broker state or deployment changed.
Report: [Score-gate backtest](research/SCORE-GATE-BACKTEST-2026-09-24.md).

- New `scripts/backtest-score-gates.ts` rebuilds nightly snapshot rows from stored
  bars and scores them with the production `scoreRow()`. It replays LIVE stops at
  next open with 50 bps costs. VWRL, earnings and cluster penalties are not
  reproducible and are documented as such.
- Bullish-regime breakouts passing all A-grade score gates averaged +0.068R to
  +0.076R. Failures averaged +0.089R to +0.099R, across three parity variants.
  Top-2 by NCS versus the same-day average: ~0 before 2025, negative in 2025+.
- An earlier review-session factor study (not committed) found the strongest
  candidates are breakouts closing 0.8-1.2 ATR above trigger, which live blocks as
  WAIT_PULLBACK, and higher ATR% names, which the BQS volatility-health score
  penalises. Evidence for 20-day run-up is weaker. Live rankScore and sleeve
  priority did not generalise after 2024. These are hypotheses, not approved changes.
- Code observations, not fixed: `normaliseRow()` multiplies RS inside ±1% by 100,
  and the candidate-grade `relativeStrength >= 0` check can never fail on the
  0-100 scale.
- Any gate, ranking, extension or volatility change is a live behaviour change in
  sacred or risk-sensitive files. It needs explicit approval plus a new dated
  shadow protocol; the 2025+ period must not be used for tuning.

Verified: 8 new unit tests, repository `tsc`, ESLint on the new files, and three
full read-only snapshot runs.

---

## 2026-09-14 - Safety batch deployed after schema/client compatibility checks

User authorised deployment with schema/client compatibility checked first.
Installed the three approved safety runtime files plus a coherent PC-built
Next production build at11:56:39BST. BuildID2f3RmPU9qeT-o8XvVeSen replaces
WOvP_xOXHffZxMwN85ofc. No commit/push/pull, dependency installation, new migration,
schema/client generation, settings change, scheduled-task edit or test trade.

- All61 generated Prisma model mappings matched between PC and Pi. Every client
  scalar/enum field has its live DB column, including User.operatingMode. No
  pending/failed migrations. The fresh-database migration gap from testing is
  therefore not a blocker for this existing deployment; it is not repaired.
  Initial metadata comparison was corrected for undefined fields omitted by JSON;
  explicit-null metadata comparison passed without changing either client.
- Compared581 runtime/build inputs with the Pi: only the three authorised safety
  files differed. Prior accounting and decision-logging changes were retained;
  unrelated research WIP excluded. Build ran on PC with disposable schema and
  broker/automation disabled. Compilation/typechecking and126 release tests pass.
- Checksummed bundle is3423257bytes: production .next without cache/trace plus
  manual execute route, pre-execution-dry-run and stop-manager. All1135 extracted
  files verified. Guarded idle window; source staged, engine stopped, old build
  moved aside, matching source/build installed, then ordinary service start.
- EnginePID136809 active11:56:39BST. HTTP heartbeat200/OK; an empty execution
  payload returned400 before trading logic. No valid buy/stop command was sent.
  Post-start checks verified24 protected file hashes, unchanged crontab, all
  positions, TradeLog/StopHistory counts, risk/settings, schema SQL and migration
  history. Existing startup checks ran with no schema/migration changes. PIroot
  bridge/config services retained their pre-release PIDs135973/135974.
- Earlier logging acceptance also completed:10:30UK-mid job finished10:43:06BST
  OK,1087scanned/13READY/0eligible/0executed. Schema-v1 evidence/sessionId and
  complete selected-source hashes present, no capture error or detail omissions.
  This predates safety deployment; it validates logging, not a safety-batch fill.
- Rollback and release evidence:
  /home/nigel/safety-repair-release-20260914-2f3RmPU9qeT-o8XvVeSen/.
  Contains build-before, source-before, baseline, manifest, installed/verified
  records and staged bundle. Restore matching old build and three source files
  while engine stopped and cron idle; never restore DB/.env or prior accounting.

Release details: [Safety deployment](research/CODE-STRUCTURE-REVIEW-2026-09-14.md#safety-batch-deployment).
Source remains uncommitted. Natural manual-fill/protective-stop and subsequent
stop-change observation remain operational acceptance; no real trade was created
to test them. Existing retry-test failure and other review findings remain.

## 2026-09-14 - First safety-repair batch implemented locally

User approved manual execution and atomic stop repairs, beginning with regression
tests. Five new cases first failed on the reviewed behaviors before production
edits. Repaired only three runtime files and extended their existing tests;
no deployment, broker action, live data/settings change or schema migration.

- Manual dry run now enforces existing floor sizing and all6GBP risk gates
  before submission, using resolved stock/current holding valuations. It blocks
  missing/invalid quotes, mismatched mapping and already tracked/broker-held
  instrument cases, rather than relying on post-buy record creation.
- Manual fills use the authoritative broker ticker consistently. Cancel unfilled
  remainder, reconcile up to3times, protect observed partial/late fills and
  explicitly flag uncertain cancellation. Preserve MARKET order and stop price.
- Record confirmed fills directly in a Prisma transaction instead of self-HTTP;
  no cookie dependency or second post-fill permission check. Broker ticker/order
  and decision evidence retained; save failures stay critical, logging best-effort.
- Sacred stop-manager update is now compare-and-set on OPEN/currentStop, with
  stop history in the same transaction. A stale caller cannot lower a newly raised
  stop, a concurrent close prevents the write, and history failure rolls it back.
  Formula constants and automated entry path are untouched.
- Verified126focused tests:32preflight,35route,59stop; includes realpreflight to
  mocked broker integration and5realPrisma/SQLite cases with independent clients.
  TypeScript and scopedESLint pass. Full isolated suite2020/2021passes; only
  pre-existing fetch-retry timeout/count expectation fails. No liveintegration.
- SQLite fixture initially exposed migration/schema drift: User.operatingMode
  missing after migrate deploy. No production/schema/migration repair bundled.
  Tests build disposable DBs from current schema via migrate diff + db execute;
  DB/WAL/SHM removed afterward. Separate migration audit remains needed.
- Prior research/logging work preserved. Source, tests and docs uncommitted;
  prior deployed logging release remains installed, not this safety batch.

Files, limitations and release checks:
[Safety batch detail](research/CODE-STRUCTURE-REVIEW-2026-09-14.md#safety-repair-batch-1)
and [sacred-file audit](SACRED_FILE_CHANGES.md). Next: review and separately
authorise deployment; do not alter live rules to manufacture a test trade.

## 2026-09-14 - Broad code/structure review, no runtime edits

User requested a full code scan and improvement recommendations. Reviewed the
current working tree, including uncommitted research/logging work, without
editing production source, settings, broker state, schema or deployment.
Report: [Code/structure review](research/CODE-STRUCTURE-REVIEW-2026-09-14.md).

- Compiler inventory:627TS/TSX sources/~116494lines,137test/support files,
  138API routes,120components. No cycles in resolved internal value/literal
  dynamic imports. A structural scan, not a proof of every file or algorithm.
- Typecheck passes; configured ESLint scans781files with0errors/0warnings.
  Full suite on a disposable migrated SQLite DB:1992/1993passed across136files.
  Existing retry-exhaustion failure is realtimer5s timeout plus stale3-attempt
  expectation versus production5calls. TemporaryDB/WAL/SHM removed afterward.
- Actual-source network-free VM probes reproduce: manual dry-run accepts size
  before6riskgates (those run only in post-buy position creation); resolved-ticker
  404 and partial fills can time out without stop/cancel; self-HTTP persistence
  lacks auth; concurrent stop calls read100 then commit120/110; FXoutage returns
  USDGBP0.79 and unsupportedSEKGBP1 without freshness/source status.
- Source inspection: HTTP nightly directly writes stops unlike scheduled
  broker-confirmation-first path. General deploy packages dirtyworktree/extracts
  in place without idlejob guard; Docker starts loopback-only Next behind port
  mapping. Node20docs/Pi differ from Yahoo runtime22 policy despite engines>=20.
- Npm audit reports26affectedpackages (5critical/10high/9moderate/2low), including
  runtime and dev dependencies. No autofix; proposed Prisma8prerelease is not an
  acceptable blind upgrade. Exploitability not assessed against live system.
- Recommend preserving modular monolith and strongest current safety functions,
  converging entry/stop workflows gradually, typedmoney/data freshness, actual
  integration/concurrency tests and explicitadvisory/scaffold boundaries. Avoid
  microservices/rewrite or deleting usefulautomation. Python scaffold syntaxOK;
  editor unresolvedFastAPI/Pydantic not proof of brokenDocker. NoPythonruntime test.
- Only report and worklog changed; previousWIP preserved. No broker/production
  calls during review. Recentloggingrelease nextscheduledsession inspection is
  a separate outstanding acceptance gate, not completed by staticcode review.

Next: user approval for the first safety repair batch, with failing tests before
code and sacred-file escalation. Do not silently implement review recommendations.

## 2026-09-14 - Decision logging deployed; first scheduled capture pending

User authorised deployment and inspection of the logging-only change. Installed
exactly two runtime files at09:29:40BST: src/cron/auto-trade.ts and its new
src/lib/auto-trade-evidence.ts helper. No Git commit/push/pull, application build,
service restart, database migration, setting change, manual scan or trading
action was performed. Previous accounting runtime and research WIP preserved.

- Reran99 focused tests before packaging. Archive contains only the two approved
  files; compressed size about25KiB. SHA256 verified on both machines and exact
  member bytes checked after extraction and installation. Node20 syntax checks
  passed before installation. Helper installed first, caller atomically replaced.
- Deployment guards confirmed expected pre-release cron, absent new helper,
  no auto-trade process and a window ending before the10:30BST session. Original
  caller plus baseline and release evidence retained at
  /home/nigel/decision-logging-release-20260914/. No changes to scheduled jobs.
- Post-install checks pass for18 protected-file hashes (including risk/stop/
  selection logic, .env, schema, dependency files, GBP accounting and BUILD_ID),
  crontab, open holdings, stops and settings. EnginePID133780 and configPID15975
  unchanged. Installed helper executed on PiNode20 with fetch forbidden; schema,
  empty slate, source fingerprint and decision-field checks passed in memory.
- One initial validation assertion correctly detected a separate PIroot bridge
  restart at09:29:02BST, before installation. Systemd records a clean stop/start;
  bridge active withPID134853. No service command was sent by this deployment.
  The exception is recorded, not represented as all services remaining unchanged.
- Latest actual auto-trade heartbeat remains the08:33:40BST UK session:1087
  scanned,13READY,0eligible,0executed,1holding. It predates deployment and has no
  new evidence envelope. The smoke result was NOT inserted into the database.
  First new normal session starts10:30BST, normally finishing around10:43.
  Runtime scheduled capture and next natural fill remain acceptance gates.
- Rollback, only while auto-trade is idle: atomically restore auto-trade.before.ts
  to the caller path, verify its saved hash, then remove only the newly installed
  helper. Do not restore database, .env, accounting code or application build.

Release details: [Trading review](research/TRADING-REVIEW-2026-09-14.md#deployment-inspection).
Source remains uncommitted. Next: read the ordinary10:30session's heartbeat/log
after completion; do not trigger a test order or extra scan to create evidence.

## 2026-09-14 - Approved decision logging implemented locally

User approved the preceding research review's logging-only repair/capture step.
Changed the sacred auto-trade path with focused tests; no trading decisions,
broker requests, live records, settings, schedules or deployment were changed.
The earlier research work and frozen protocol remain untouched.

- Existing heartbeats now carry schema-v1 session evidence: selected source
  fingerprints, account/risk context, existing score timestamps, ordered eligible
  tickers, bounded candidate detail/reasons, live revalidation, sizing, attempts
  and outcomes. Pre-execution and pre-submission records use the existing logger.
- Disabled/missing-user/failed-scan paths now produce explicit records. Fatal
  exceptions remain fatal after best-effort evidence capture. Logging errors do
  not change the existing submission or protection policy.
- Restored entry-field arithmetic is extracted unchanged and regression-tested
  through actual cron execution with mocks. Entry score columns use the same
  scores as grading; COMPLETE execution logs also retain decision/fill evidence
  and TradeLog persistence status. Historical AEM nulls are not reconstructed.
- Evidence bounds:100 eligible +20 near detail rows, omission counts, all eligible
  tickers;128KiB evidence cap with explicit failure marker. No full-universe
  duplication, schema migration, new daemon or additional network fetches.
- Verified99 focused tests, full TypeScript, scoped ESLint and editor diagnostics.
  Mocked flow assertions include exact order payloads, all early gates, attempts,
  risk/earnings rejection, no-trade and non-blocking logging failure. Not a live
  broker test. Existing CLI still self-executes on import; the test mocks isolate it.
- Local only, uncommitted and undeployed. Separate approval is required to deploy
  caller/helper together while cron is idle, then inspect an ordinary scheduled
  session and eventual fill. This does not repair historical archive gaps or make
  the prospective holdout complete. Review capture/retention before research use.

Details and release checks:
[Trading review implementation](research/TRADING-REVIEW-2026-09-14.md#local-implementation)
and [sacred-file audit](SACRED_FILE_CHANGES.md).

## 2026-09-14 - Trading review, broker reconciliation and market research

Research-only review of the user's three recent exits, declining account value,
three empty slots and possible selection improvements. Report:
[Trading review](research/TRADING-REVIEW-2026-09-14.md). No production code,
database records, settings, orders, stops, scheduled tasks or deployment changed.
Earlier uncommitted backtest/replay work remains untouched.

- Seven bounded GET-only broker reads reconciled ZYME +GBP2.42, BLFS +GBP2.36
  and TPVG -GBP2.34 after both cash charge legs: total +GBP2.44, not the broker
  displayed +GBP2.74. Two GBP deposits total250; no withdrawals. Observation
  06:55UTC: cash180.51, AEM value34.02, equity214.53; full-quantity stop present.
  The four previously held positions are approximately -GBP0.17 together before
  AEM exit costs. This is not a deposit-adjusted benchmark return or proof of edge.
- Only TPVG and still-open AEM began with3xATR. BLFS/ZYME's new >1R wins are
  encouraging outcomes but mixed-policy observations, not three new-rule trials.
- Ten capacity-available sessions on10-11September had zero eligible entries;
  latest healthGREEN/regimeBULLISH. CVX/COP needed confirmed breakouts. Dated
  market research shows stronger energy but weaker broad participation, with
  Fed16September/BoE17September event risk. No direction forecast was adopted.
- Actual pure grading/sizing/six-gate checks show CVX/COP watch-to-A promotion
  only under fixed hypothetical conditions; both normal-sized positions together
  breach the25%Energy cluster cap. Deployed/local hashes match for five owning
  files. No auto-trade entry point was executed/imported by the review.
- AEM's historical decision/fill instrumentation is missing; the documented
  Stage1 process-halt condition needs review and was not silently waived. Scan
  and CandidateOutcome archive still ends21August; the proposed holdout lacks
  complete session capture. Recommend approval for logging-only repair first,
  then separately frozen shadow tests of earnings quality and sector alignment.
- Verification: readonly/query_only SQL, installed schedule/logs, broker fills,
  public dated sources, arithmetic/links/editor diagnostics and pure calculator
  assertions. No new application typecheck or full-suite claim for docs-only work.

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

## 2026-09-07 - Chronological GBP portfolio replay and prospective protocol

Implemented the user's next research step using actual saved decisions, current
production sizing and all six gates, dated GBP FX, costs and shared corrected
stops. This is a clean-start paper allocation of GBP 222.27, NOT an exact account
reconstruction. Live trading rules/settings, sacred files, production data/schema,
orders, broker stops, deployment and scheduled tasks were not changed.

- Only four scans survive; eight A-grade rows all belong to 21 August. The 249
  AUTO_TRADE heartbeats contain counts, not the full shortlist. Missing sessions
  are not equivalent to no trades; the replay remains explicitly PARTIAL.
- Small read-only Pi export plus ten bounded Yahoo requests on Windows supplied
  the retained slate, raw OHLC and dated inverse GBP/USD through 4 September.
  All nine price-series overlap checks passed against the prior local snapshot.
  RACE's missing currency was explicitly resolved to USD from Yahoo metadata;
  the original archive is preserved. One FX range anomaly is recorded, not hidden.
- Run: AEM 0.23 and RACE 0.14 entered 24 August; both still open 4 September.
  Ending cash GBP 141.38; marked equity GBP 218.59; unrealised GBP -3.68;
  liquidation equity GBP 218.40 / -1.7406%; maximum daily drawdown 2.6418%.
  This two-trade partial sample does not establish or refute an edge.
- Source/config protocol frozen 7 September 10:28:00.939 UTC for a proposed
  8 September to 8 March 2027 window. The actual holdout command reports PENDING,
  without returns. Complete per-session capture is NOT installed; sacred-file
  approval is needed before adding it. Global calendars/FX remain a prerequisite.
- Verification: 82 focused tests; repository typecheck; scoped ESLint; actual
  capture/replay/holdout commands; independent cash/equity reconciliation.
- Import pitfall: Prisma startup PRAGMAs are eager. The offline runner uses a
  disposable local SQLite sandbox and awaits a query before disconnecting.
  `file::memory:` did not work with this Prisma build on Windows. Input files
  remain read-only; no normal database or broker is used by the replay.

Details and commands: [Portfolio replay](PORTFOLIO-REPLAY-2026-09-07.md).
Artifacts are ignored under prisma/cache/portfolio-replay-2026-09-07/.
Earlier backtest corrections remain uncommitted alongside this work. Next step:
approve logging-only capture of every future decision session before claiming
that the prospective experiment is operational or complete.

## 2026-09-07 - Corrected research backtests and reran the historical baseline

User requested corrections following the investment-program review. This remains
a small-cash experiment; no live trading logic, settings, orders, stops, database
schema, automation or deployment was changed.

- Corrected entry-day omission, gap-through stop fills, next-open breakout
  revalidation, target/stop chronology and unobservable close-confirmed exits.
- Added a separate LIVE default-stop approximation using production protection
  and ATR functions through a research-only adapter. Includes rolling ATR,
  protection levels, next-bar activation, rounding/guards and the trigger-based
  0.5% minimum initial stop distance. Simplified A-N comparisons remain separate.
- Both backtests now use consistent raw OHLC and explicitly report price-only
  results. Exit comparisons require the same complete holding windows.
- One read-only Pi export copied only research tables to an ignored workstation
  snapshot: 1,366,959 bars through 2026-08-24. No heavy backtest ran on the Pi.
- Full reruns: 19,190 signals; 18,373 complete exit windows; 14,082 broad and
  4,357 combination next-open fills. At 50bps assumed round-trip cost, LIVE mean
  R was +0.078 broad / +0.142 combination. Worst combination trade was -3.65R.
- These are NOT capital-constrained portfolio returns. Overlap, universe bias,
  previously inspected holdouts, raw-feed/corporate-action parity, dividends,
  GBP accounting and exact execution remain limitations. Do not reuse the old
  +0.156R/+0.172R numbers or the 364-trade calculation as validated evidence.
- Verification: 51 focused tests, repository typecheck, changed-file ESLint,
  both full historical runs. Broker/API integration and full suite not run.

Details, commands and changed-file list:
[Corrected backtest baseline](BACKTEST-CORRECTIONS-2026-09-07.md).
The resumption document has a correction notice; its safety/capital halts were
not modified. Next research step is a chronological, capital-constrained replay
of the real shortlist with GBP cash/cost accounting and a fresh holdout.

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
