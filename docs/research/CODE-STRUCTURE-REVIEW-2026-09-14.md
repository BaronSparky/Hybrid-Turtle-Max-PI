# Code and Structure Review - 14 September 2026

## Findings First

The highest-value improvement is to make the existing trading safeguards
consistent across entry points, not to replace the stack or add more analytics.
The scheduled trading path has protections that the manual/API paths lack.
Several small, independently evolved implementations now disagree about money,
stop confirmation, execution and data freshness.

This assessment is about observable code, not the Claude version that generated
it. There are useful foundations: strict TypeScript, established pure risk and
grading functions, explicit broker protection, centralised GBP holding
accounting, CI, schema migrations, and a substantial test suite. Keep them.

Priority meanings: P1 = money/safety or material security/release risk to address
first; P2 = correctness, reliability or maintenance improvement with a narrower
or configuration-dependent impact. These are review priorities, not claims that
every scenario is currently occurring in the live account.

### P1-1: Portfolio Risk Checks Occur After The Manual Buy

Sources: [manual submission](../../src/app/api/positions/execute/route.ts#L291),
[market order](../../src/app/api/positions/execute/route.ts#L347),
[preflight](../../src/lib/pre-execution-dry-run.ts#L61), and
[later position validation](../../src/app/api/positions/route.ts#L403).

The manual execution route calls runPreExecutionDryRun, then sends a real market
order. That dry run checks positive quantity and basic stop validity, but does
not run the six portfolio risk gates. Those gates run later in the internal
position-creation request, after the broker buy and attempted protective stop.
The browser's old scan-time checks do not provide authoritative protection.

Reproduction against the actual dry-run and risk-calculator source, with mock
account/health data: an account with GBP250 accepted a 1,000-share request at
100 per share in the dry run. The real risk function rejected the equivalent
GBP100,000 position on total risk, sleeve, cluster, sector and position caps.
This demonstrates bypass of application limits, not a claim that the broker
would fund that particular oversized order.

Related inconsistencies: missing/stale system health is only a soft warning in
this preflight; missing breakout trigger explicitly skips confirmation; the
trigger/current price can come from the request. Auto-trade applies fresh
revalidation and a stricter health gate.

Recommendation: run authoritative sizing, currency resolution, current holding
valuation and all six risk gates before every broker submission. Separate
pre-trade permission from recording an already-executed fill, so post-fill
recording cannot reject reality merely because a limit is now breached.

Acceptance: over-cap and stale-data requests cause zero broker calls; manual
and automated intents use the same safety assessment for the same inputs.
Keep intentional UI/manual policy differences explicit instead of assuming all
manual behavior must become identical to auto-trade. Confidence: **verified**
source and deterministic probe; no live order was used.

### P1-2: Manual Fill Handling Can Leave Bought Shares Unprotected

Sources: [404 fallback](../../src/app/api/positions/execute/route.ts#L432) and
[timeout path](../../src/app/api/positions/execute/route.ts#L448).

The route submits using the database-resolved ticker, but its 404 fill fallback
searches using the original request ticker. A supported alias correction can
therefore submit TEST_US_EQ successfully and then search for TEST, miss the
holding and time out. Independently, repeatedly reported partial fills below
99% of the requested quantity also time out. The route neither cancels the
remainder nor reconciles/protects the confirmed partial holding, and labels the
timeout critical:false.

Both scenarios were reproduced by executing the actual route in a VM with an
in-memory broker: 20 polls, zero stop requests, zero cancellation requests,
BUY_TIMEOUT. A normal full-fill fixture did place the expected protective stop.
The scheduled auto-trade implementation already has more careful cancellation,
post-cancellation reconciliation and protection of observed fills.

Recommendation: reuse a shared, tested fill/protection service, with resolved
instrument identity and pre-buy quantity, while preserving approved order type
and retry policies. Treat unresolved exposure as a critical reconciliation
state. Never place a stop for an invented quantity or silently resubmit a buy.

Acceptance: alias, partial, delayed, duplicate and cancellation-race fixtures
protect only the actual newly acquired quantity; uncertain outcomes remain
visible and cannot create duplicate orders. Confidence: **verified** mocked
route execution; no real broker interaction.

### P1-3: Stop Monotonicity Is Not Atomic Across Concurrent Calls

Source: [updateStopLoss](../../src/lib/stop-manager.ts#L170).

The function reads the position and checks newStop against currentStop before
opening its transaction. The later update selects only by position ID. Two
callers can both read100, both pass, and commit120 followed by110. Each individual
history/update pair is atomic, but the no-decrease invariant is not.

A deterministic barrier fixture against the actual function reproduced final
stop110 after120. This is a verified concurrency interleaving, not evidence that
the live database has suffered this race. HTTP, scheduled and sync callers make
concurrent invocation a relevant design risk.

Recommendation: enforce OPEN status and the prior/current-stop condition in the
database write, with transactionally consistent history and an explicit
conflict/re-read policy. An in-process mutex alone would not cover multiple
Node processes. No speculative rewrite of the stop formulas is needed.

Acceptance: concurrent raises can never end below the highest committed stop;
concurrent close/update cannot change a closed position; history matches the
actual committed transition. This needs explicit sacred-file approval.
Confidence: **verified** deterministic concurrency probe.

### P1-4: HTTP Nightly Can Overstate Broker Stop Protection

Sources: [HTTP stop application](../../src/app/api/nightly/route.ts#L185),
[scheduled confirmation-first path](../../src/cron/nightly.ts#L455),
[confirmation policy](../../src/lib/nightly-stop-apply.ts#L35), and
[dashboard entry point](../../src/app/api/nightly/run-from-ui/route.ts#L43).

The HTTP nightly route calls updateStopLoss directly for its recommendations.
That writer updates the database and history, not the broker. The scheduled
nightly path instead submits broker stop changes first and withholds the DB
raise unless confirmation satisfies decideStopCommit. The dashboard Run Nightly
button reaches the HTTP variant, so the two entry points are not equivalent.

Impact: DB/UI risk and stop values can appear tighter than the actual broker
protection. A later scheduled reconciliation does not make the intermediate
claim correct.

Recommendation: a shared nightly application service with thin CLI and HTTP
adapters, beginning with the stop-application stage. Preserve the existing
scheduled pipeline and broker-confirmation policy; do not replace load-bearing
automation with the shorter HTTP implementation.

Acceptance: a rejected broker raise leaves the DB stop unchanged through either
entry point and creates the same actionable warning. Confidence: **likely**
from direct call-path inspection; the entire nightly route was not run.

### P1-5: FX Failure Is Indistinguishable From A Valid Rate

Sources: [FX service](../../src/lib/market-data.ts#L799),
[normalisation](../../src/lib/market-data.ts#L845), and
[auto-trade sizing call](../../src/cron/auto-trade.ts#L1675).

getFXRate returns hardcoded approximations after provider failure, and1 for
unknown pairs, without source or freshness metadata. The same number-returning
API feeds execution sizing as well as display. A forced-refresh outage fixture
returned USDGBP0.79 and SEKGBP1, not a failure that execution could distinguish.

There is also a unit-normalisation hazard: currency is uppercased before being
compared to GBp, making that mixed-case comparison unreachable. A caller passing
GBp can be treated as GBP unless resolved elsewhere. These multiple conventions
are a reason for one currency boundary, not a request to change quote providers.

Recommendation: separate a validated execution FX result from display estimates.
Use explicit currency/unit, observation time, source and stale/estimated flags.
Preserve genuine historical purchase cash separately from current FX valuation.
Execution should fail closed when its required conversion cannot be established.

Acceptance: outage, unsupported pair, zero/invalid rate, GBP/GBp/GBX and foreign
ETF fixtures cannot silently alter sizing or caps. Confidence: **verified** FX
outage probe; full execution impact for every currency remains untested.

### P1-6: Dependency Audit Fails The Existing CI Security Gate

Sources: [locked dependencies](../../package-lock.json),
[dependency declarations](../../package.json#L48), and
[CI audit gate](../../.github/workflows/ci.yml#L31).

The current npm audit reports26 affected packages:5critical,10high,9moderate,
2low. This includes runtime Next.js/NextAuth/auth-related packages and tooling
such as Vitest and transitive build packages. These are dependency advisories,
not26 independently exploitable paths demonstrated in this application.

Recommendation: a separate dependency-maintenance change, prioritising reachable
runtime dependencies and then tooling. Use compatible patched releases with
lockfile review, targeted auth/API tests and a production build. Do not run
audit fix --force: this audit proposes a Prisma8 prerelease for one chain, which
is not a safe routine update to this SQLite/Prisma6 system. Review the fixed
PostCSS override and potentially unused adapter dependency deliberately.

The LAN-only deployment reduces some exposure; it does not make the audit green
or justify representing all advisories as harmless. Confidence: **verified**
audit results; application-specific exploitability was not tested.

### P2-1: Authenticated Manual Execution Calls Its Own API Without Credentials

Sources: [post-fill HTTP request](../../src/app/api/positions/execute/route.ts#L563)
and [middleware token requirement](../../src/middleware.ts#L57).

After a buy and stop, the handler fetches its own /api/positions endpoint with
only Content-Type. With authentication enabled, this server-side request has no
user session, so middleware can reject it despite the original request being
authenticated. The VM route fixture reproduced DB_POSITION_FAILED after the
mock buy and stop, and confirmed the absence of forwarded authentication.
Desktop auth bypass masks this issue; it is not a claim about the current Pi
authentication mode.

Recommendation: call a shared application-level fill persistence service instead
of making a loopback HTTP request or copying session cookies between handlers.
Acceptance: authenticated and desktop flows persist the same confirmed fill,
including after a post-fill risk-state change. Confidence: **verified** missing
credentials/mock route behavior; full browser-auth integration not exercised.

### P2-2: General Deployment Can Mix Unreviewed Sources With A Running Process

Source: [deployment packaging and extraction](../../deploy/deploy-to-pi.ps1#L61).

The general deploy script archives the working directory and extracts into the
active application before its eventual service restart. It does not enforce a
clean/explicit source manifest, guard against an active auto-trade job, or switch
an immutable release atomically. SkipBuild can combine an old Next build with
new source. The current workspace has intentional research WIP, making this a
practical release risk, not merely a style preference.

Recommendation: promote the small-release process used for decision logging
into a reviewed release procedure: explicit files/source identity, verified
bundle hashes, idle-job checks, protected-file invariants and rollback. Separate
cron-only source releases from coherent source/build releases. Do not sweep
unrelated research or undo the deployed accounting patch with a blind Git reset.

Acceptance: refuse mismatched source/build, active execution and unapproved file
sets; demonstrate rollback without touching DB or secrets. Confidence: **likely**
from script inspection; the script was not executed during this review.

### P2-3: Container Binding And Node Support Are Inconsistent

Sources: [container command](../../Dockerfile#L28),
[loopback-only start command](../../package.json#L9),
[published port](../../docker-compose.yml#L20),
[installation guidance](../../README.md#L44).

Docker starts npm run start, which binds Next to127.0.0.1 inside the container.
Publishing port3000 cannot expose that loopback listener through the container's
normal network interface. The internal health check can still pass. Keep the
desktop loopback default; give the container its own deliberate binding.

CI/Docker use Node22; desktop guidance allows20, and the previously inspected Pi
uses20.20.2. Yahoo-finance2's lockfile engines says>=20, but its installed runtime
policy requires22.0.0, explaining the live warnings previously seen. Define and
test one supported runtime, preferably a maintained Node22 release here, with
native-module validation. Do not upgrade the Pi as an incidental code cleanup.

Confidence: **likely** container behavior from config, not a Docker run;
**verified** dependency policy mismatch and configured runtime targets.

### P2-4: Test Count Conceals Missing Contracts And A Deterministic Failure

Sources: [retry test](../../src/lib/fetch-retry.test.ts#L70),
[retry implementation](../../src/lib/fetch-retry.ts#L15), and
[execution test boundary](../../src/app/api/positions/execute/route.test.ts#L82).

The full isolated suite reports1,992passed/1failed of1,993 tests across136 files.
The failing retry-exhaustion test uses real backoff with a5second timeout and
expects3calls, while implementation loops5times with longer accumulated waits.
It therefore has both a timing problem and an obsolete count expectation; it
should not be dismissed as merely a slow CI machine.

The manual execution route tests mock its entire preflight to always pass and
mock the later self-HTTP save. Those are useful phase unit tests, but cannot
catch P1-1 or P2-1. Some older auto-trade tests also reconstruct rules in the
test rather than call production; the new mocked real-flow tests are a better
existing pattern to extend.

Recommendation: fake timers for retry contracts, actual service integration
tests across preflight/submission/persistence, concurrency tests for stop
invariants, and side-effect-free import smoke tests. Keep broker/network mocked
unless running a separately approved sandbox test. Confidence: **verified**
suite result and inspected mismatch.

## Structural Assessment

Keep a modular monolith. Next.js/TypeScript/Prisma/SQLite are not the demonstrated
bottleneck, and the Raspberry Pi must remain lightweight. Microservices, a new
database or a framework rewrite would expand risk without fixing these findings.

The compiler-API scan covered627 TS/TSX source files, approximately116,494 lines,
plus137 test/support files. The source includes138 API route files,36 pages,
120 components,189 library files,13 cron files,54 package-folder source files
and56 TypeScript scripts. Root layout/support files account for remaining files.
These are not all languages or third-party code in the repository.

No strongly connected components were found in resolved internal value imports
and literal dynamic imports in that scan. This is useful evidence against a
general circular-dependency problem, not a proof about computed runtime imports,
third-party modules or every type-only dependency. Two resolved package-to-app
runtime edges came from the backtest package; type-only imports were excluded.

Largest implementation surfaces:

| File | Approximate Lines | Structural Concern |
| --- | ---: | --- |
| [Nightly cron](../../src/cron/nightly.ts) | 2,291 | 2,132-line process combines data, stops, analytics and reporting |
| [Auto-trade cron](../../src/cron/auto-trade.ts) | 1,922 | Scanning, gates, broker execution and persistence in one entry point |
| [Market data](../../src/lib/market-data.ts) | 1,378 | Provider, caches, FX, indicators and startup side effects |
| [Buy modal](../../src/components/portfolio/BuyConfirmationModal.tsx) | 1,275 | Client checks, sizing, network requests, stream state and presentation |
| [Positions table](../../src/components/portfolio/PositionsTable.tsx) | 1,266 | Table rendering and several trading/stop workflows |
| [HTTP nightly](../../src/app/api/nightly/route.ts) | 809 | Separate implementation of a critical scheduled workflow |

Length is a prioritisation clue, not itself a defect. Extract one behavioral
stage at a time behind characterization tests; avoid broad formatting/renaming.

### Recommended Boundaries

1. **Entry assessment:** pure policy using resolved instruments, typed prices,
   current account state and fresh evidence. One set of portfolio gates.
2. **Execution coordinator:** order intent, idempotent state transitions, fill
   reconciliation, protective orders and authoritative fill persistence. CLI and
   HTTP are transport adapters, not separate brokers with separate rules.
3. **Stop application:** compute recommendations separately from confirmation
   and atomic commit. Keep the strongest existing broker-first behavior.
4. **Data boundary:** canonical instrument identity and currency unit; source,
   observation time and validity accompany values. Separate display estimates
   from inputs permitted for execution.
5. **Read models/UI:** display server assessments with passed/failed/unknown
   states. Do not recalculate or assume authoritative safety in React.
6. **Research/advisory:** explicitly non-executing modules with provenance,
   versioned experiments, costs and benchmarks. No promotions into live rules
   merely because a function outputs a percentage labelled confidence.

### Specific Maintenance Opportunities

- [Shared Prisma initialisation](../../src/lib/prisma.ts#L1) and
  [package Prisma utilities](../../packages/data/src/prisma.ts#L1) both start
  PRAGMA queries at import time. Importing a utility such as round from the
  package can therefore initialise the database. Move numeric utilities to a
  pure module and make database startup explicit.
- [Market-data startup](../../src/lib/market-data.ts#L1274) can schedule a large
  preload on import. [Auto-trade](../../src/cron/auto-trade.ts#L1909) self-executes
  on import, even though its runner is exported for tests. Follow the existing
  guarded-CLI pattern, with an importable runner separate from CLI startup.
  Preserve required warm-up/schedules instead of deleting them.
- The package folders are not separate npm workspaces. They include a second
  advisory risk engine with different whole-share/concentration assumptions,
  a [Trading212 adapter stub](../../packages/broker/src/factory.ts#L13),
  and duplicate Stock/Instrument and Position/BrokerPosition data concepts.
  Document which is authoritative and where reconciliation occurs. Fence
  scaffolding from live execution; do not silently migrate to it because its
  folder names look more modular.
- [Model scoring](../../packages/model/src/service.ts#L77) uses fixed heuristic
  coefficients and a sigmoid, not a demonstrated fitted boosted model. The
  optional [Python service](../../services/model-service/main.py#L40) simply adds
  2.5 to base_score. Treat these outputs as heuristics/scaffolding unless a
  training dataset, fitted artifact and calibration evaluation establish more.
  This is not a finding that every prediction module is a stub.
- The [buy checklist](../../src/components/portfolio/BuyConfirmationModal.tsx#L136)
  labels some checks auto-verified while defaulting sleeve caps to true and
  treating non-BEARISH as regime-bullish. Use the server's actual assessment
  and unknown states, then separate order-stream handling from presentation.
- [ESLint configuration](../../eslint.config.mjs#L9) runs the Next core-web-vitals
  rules but does not enforce domain boundaries or typed money. Introduce a few
  targeted restrictions after ownership is decided, not hundreds of style rules.
- Extend the new decision evidence carefully. Snapshot/scan/heartbeat freshness
  and source timestamps are different concepts. Keep capture errors, omissions
  and absent sessions explicit; do not treat code hashes or zero counts as proof
  of complete prospective research. The recent logging deployment's ordinary
  scheduled-session acceptance was not rechecked by this separate code review.

## Ordered Improvement Plan

| Order | Work | Size | Required Evidence |
| --- | --- | --- | --- |
| 1 | Fix the retry test and establish durable failing tests for P1-1 to P1-4 | Small/medium | Green baseline; failures reproduced before fixes |
| 2 | Repair manual preflight, partial-fill protection and fill persistence | Medium | Zero buys on failed gates; exact fill/stop contracts |
| 3 | Atomic stop invariant and shared broker-confirmed stop application | Medium | Concurrent SQLite test; both nightly adapters agree |
| 4 | Execution FX validity and currency/unit boundary | Medium | Outage and multi-currency sizing fixtures |
| 5 | Separate dependency/runtime/deployment maintenance release | Medium | Audit review, clean tests/build, Pi native-module and rollback checks |
| 6 | Incremental coordinator extraction and UI simplification | Several small changes | Existing behavior preserved at each extraction |
| 7 | Reassess advisory/scaffold modules against measurable value | Ongoing | Prospective evidence, no unapproved execution impact |

Sizes are relative engineering estimates, not time commitments. Keep fixes and
behavior-preserving refactors separate. Sacred files, database changes or new
execution policies require explicit approval before implementation. Avoid
bundling trading-rule tuning with this maintenance work.

## Verification and Scope

Performed:

- Whole TS/TSX structural/import inventory via the installed TypeScript API.
- Full repository TypeScript check: passed.
- Configured repository ESLint scan:781 files,0errors,0warnings.
- Existing migrations applied to a disposable local SQLite database; full
  Vitest run:1,992passed,1failed, no skipped tests. The temporary database and
  its WAL/SHM files were removed. Live DB and credentials were not used.
- Runtime probes against actual transpiled source: oversized manual preflight,
  alias/partial fill, authenticated persistence, concurrent stop update and
  failed-provider FX. Dependencies were deterministic in-memory fixtures.
- npm audit:26 affected packages, including5critical/10high. No dependency
  installation or automatic fix was performed.
- Pylance: Python model service has no syntax errors. The editor reports
  reportMissingImports for fastapi and pydantic. Requirements declare FastAPI;
  this is an interpreter/dependency-resolution observation, not proof its Docker
  image is broken. The Python service was not started.
- Nearby source/tests plus CI, Docker and Pi deployment-script inspection.

Limits: a broad scan and risk-focused source review, not a line-by-line proof of
all116k lines, a penetration test, formal verification or validated trading
profitability. No full production build, container run, visual/browser review,
real broker integration or concurrency test against the live database was run.
Multi-user authorization and every optional analytics algorithm were not fully
audited. Findings about optional/container/auth-enabled paths are labelled as
such, rather than assumed to describe the active Pi configuration.

Material assumptions: review the current working tree, including approved but
uncommitted changes; single-user Pi constraints remain intentional; no fixes,
deletions, model changes or deployment are authorised by this review request.

Changes from this review: this report and a work-log entry only. Machine-readable
lint/test reports are ignored under prisma/cache. No runtime code, schemas,
trading records, settings, scheduled jobs, order state or source publication
changed. Existing unrelated working-tree changes were preserved.

Next: approve a first repair batch covering the manual entry/protection
contracts and atomic stop safety, starting with focused failing tests.

## Safety Repair Batch 1

Subsequent update,14September2026: the user explicitly approved this first repair
batch. It is implemented and verified locally, **not deployed**. The review
findings above describe the pre-repair code and remain historical evidence.

### Changes

1. Manual preflight now runs the existing floor-share sizer and all six risk
   gates before submission. It resolves stock identity and open holdings from
   the server, requests a refreshed price batch, values holdings in GBP at
   market value and uses one consistent FX conversion for assessment. Missing
   or invalid inputs block. It returns the resolved execution context, which
   must match the route's stock/broker identity before buying.
2. Manual execution checks broker holdings before buying and refuses an existing
   holding or unreadable preflight. Its 404 reconciliation uses the same resolved
   ticker as the buy. Partial fills trigger remainder cancellation and bounded
   reconciliation, then protection of the observed acquired quantity. A rejected
   or unconfirmed cancellation produces a critical warning, not silent success.
   Terminal filled orders with absent quantity detail also receive reconciliation.
3. Confirmed fills are persisted directly through Prisma with broker ticker,
   account, order ID and decision evidence. No loopback HTTP request or repeated
   pre-trade permission check can reject the already-executed trade. Position
   and best-effort trade logging retain their existing failure semantics.
4. Stop raises use a conditional database update requiring OPEN status and the
   stop value read before the write. History is inserted in the same transaction
   after successful update. Stale writes throw for reload/retry; a history-write
   failure rolls back the stop. No stop formulas, thresholds or levels changed.

Changed runtime/test pairs:

- [Manual preflight](../../src/lib/pre-execution-dry-run.ts) and
  [preflight tests](../../src/lib/pre-execution-dry-run.test.ts).
- [Manual execution](../../src/app/api/positions/execute/route.ts) and
  [route tests](../../src/app/api/positions/execute/route.test.ts).
- [Stop manager](../../src/lib/stop-manager.ts) and
  [stop tests](../../src/lib/stop-manager.test.ts).

Also updated this report, [sacred audit](../SACRED_FILE_CHANGES.md), and
[work log](../WORK_LOG.md). No new runtime modules, dependencies or schema files.

### Verification

- Five new regression tests failed first against the unchanged implementation:
  over-budget preflight, alias fill, partial fill, self-HTTP persistence and
  concurrent stop decrease. They pass after the repairs.
- All126tests in the affected slices pass:32preflight,35manual route,59stop.
  Existing full-fill buy and stop payloads remain exactly the same.
- Route tests include the real preflight/grader-independent risk calculations
  followed by mocked broker execution. Tests cover zero broker submissions for
  failed assessment, partial/cancellation races, unresolved exposure warnings,
  terminal fill data gaps, identity resolution and direct persistence.
- Five stop tests use actual Prisma and a disposable current-schema SQLite DB,
  including two independent connections and a forced failed history insert.
  They verify stale-writer rejection, concurrent closure, rollback, normal
  raise/no-op and invalid input. Formula regressions remain passing.
- Repository TypeScript check and scoped ESLint pass. Full suite in an isolated
  current-schema DB:2020of2021passed across136files, no skipped tests. The only
  failure is the unchanged retry-exhaustion test documented in P2-4.

The SQLite test setup first tried existing migrations and encountered missing
User.operatingMode. That is a separate migration-chain/schema consistency issue,
not a stop-update failure. Test-only schemas are therefore generated from the
checked-in Prisma schema using migrate diff and applied to disposable DBs using
db execute. No db push, real migration or production data change was performed.
Temporary DBs and their WAL/SHM files are removed. Full-suite output is retained
under ignored prisma/cache/safety-repair-vitest-20260914.json.

### Limits And Release

This batch addresses the primary portfolio-risk part of P1-1, the tested fill
failures in P1-2, the shared writer race in P1-3 and the self-HTTP issue in P2-1.
It is not a claim that all review findings or every execution scenario are fixed.

- Manual MARKET order type and requested stop price remain unchanged; a price
  movement between assessment and fill can still change realised risk. The
  price service's existing fallback/source limitations remain, including FX
  estimates. Broader typed-price/FX work is separate.
- Existing manual health/trigger/ISA policy differences remain. The new check
  verifies a supplied trigger against refreshed price, but does not invent a
  missing trigger or reconfigure the entire grading policy.
- No cross-process entry reservation or idempotent order-submission subsystem
  was added. The already-held check is not a guarantee against two independent
  actors racing to submit. Database stop writes through updateStopLoss are
  protected; other direct writes were not consolidated in this batch.
- If cancellation is not confirmed, later fills remain possible. The response
  reports reconciliationRequired and preserves a critical warning, while the
  known quantity is protected where the broker accepts the stop. A stop rejection
  is still a critical condition, not a guaranteed successful protective order.
- Confirmed-fill persistence is no longer permission-gated after the buy. If
  a database failure prevents recording, the route explicitly reports the live
  trade. No automatic sell or compensating order is submitted.
- HTTP nightly broker-confirmation parity, dependency updates, runtime upgrades,
  release-script redesign and the migration gap are not bundled here.

No build, deployment, live broker test, database migration, service restart,
commit or push was performed. Prior uncommitted research and deployed logging
work were preserved. Before separately approved deployment, validate current
schema/client compatibility and coherent build/source; then inspect ordinary
stop updates and any naturally occurring manual trade. Do not create a real
order just to test the code. This repair improves safety, not expected returns.

Confidence: **verified** local behavior and SQLite transactions, **unverified**
production release. Next: review this bounded batch and authorise deployment
separately if its limits are acceptable.

## Safety Batch Deployment

Subsequent update,14September2026: deployment was authorised with compatibility
checked first. The safety batch is now installed on the Pi. The local-only
status above is historical, not the current release state.

### Compatibility First

- All61 generated Prisma model/type mappings match the PC and Pi, after
  normalising optional metadata omitted by JSON. No client regeneration.
- All required scalar/enum columns are present in the live database, including
  User.operatingMode. No unapplied or failed migrations were found. The separate
  fresh-migration schema gap is not present on this existing production DB.
- Runtime/build-source comparison covered581 files. Only the approved manual
  route, preflight and stop writer differed. Earlier deployed GBP accounting
  and logging changes are retained; research work is not included in the release.

### Release Evidence

Build **2f3RmPU9qeT-o8XvVeSen** was built on the PC against a disposable local
schema with broker/automation disabled. Compilation and typechecking passed;
all126 safety tests were rerun and passed. The isolated build DB was removed.
No Pi build, dependency update, schema change or Git publication was performed.

The engine became active at **11:56:39BST**, PID136809. Deployment used an idle
scheduled-job/manual-execution window and retained the previous complete build
and the three old source files. The existing service's startup checks ran;
before/after signatures confirm no database schema or migration-history change.

| Artifact | SHA256 |
| --- | --- |
| Release bundle | 54dc8f27cc65a806c91ee020889e78daa3d2da66cfde5f1c300f516fae38f6bb |
| Manual execute route | b3bc845b9670b4fb9198f4656370621c53c651094e752a06c0cc125d13be6d40 |
| Manual preflight | da6c7ff5e08bef3431db35173827962f3d9faa23f99b8bc8cac5da91e7f703f5 |
| Stop manager | 902b8f80b101974a21e37a0f6d2c255edb662eaf09398a16c4f38c818eaf904b |
| Generated client model mapping | 92f1736a1e2dd0e25f3cbcd03d582d1b8655f03c19d751025963adab05c14b73 |

Bundle size3423257bytes;1135 files, comprising the new .next build without
cache/trace and the three runtime sources. Every installed file matched its
manifest hash.24 protected source/config/client files matched their baseline,
including .env, schema, dependencies, previous accounting and decision logging.

### Post-Deployment Checks

- Engine heartbeat returnedHTTP200/OK.
- An empty JSON request to the execution route returnedHTTP400 at request
  validation, before any trading logic. It was not a valid order or broker call.
- All tracked positions, shares, entry prices and stops are unchanged. TradeLog
  and StopHistory counts, risk profile, operating mode, kill-switch state and
  crontab are unchanged.
- PIroot bridge/config remained active with the same pre-release process IDs.
  No service-unit or scheduled-task configuration was changed.
- The previous logging release's10:30UK-mid run had completed at10:43:06BST:
 1087scanned,13READY,0eligible,0executed. Its schema-v1 envelope and complete
  selected-source fingerprint were present, with no capture error or eligible/
  near-detail omissions. This is evidence for logging capture, not a live
  safety-batch order or a profitability claim.

Rollback and full evidence are retained at
`/home/nigel/safety-repair-release-20260914-2f3RmPU9qeT-o8XvVeSen/`.
The directory includes build-before (WOvP_xOXHffZxMwN85ofc), source-before,
baseline.json, bundle/manifest and installed.json/verified.json. Rollback requires
stopping the engine while cron is idle, restoring the old build and all three
matching source files, then starting normally. Do not restore DB, .env, earlier
accounting or unrelated research files.

Confidence: **verified** compatibility, coherent installation and non-trading
live checks. The126 tests establish the repaired local behaviors; the next
naturally occurring manual fill and stop update still need operational
observation. No production trade was created to test the release. The existing
retry-test failure, audit advisories and other out-of-scope findings remain.