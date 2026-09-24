# Trading Review - 14 September 2026

## Decision

There is a small, real improvement: the three most recent exits made **GBP 2.44
after both entry and exit cash charges**, with two winners and one loser. Earlier
recorded winners never exceeded +0.523R; the two new winners returned +1.025R
and +1.761R in native-price terms. This is encouraging behaviour, not proof of
profitability or proof that the new stop parameters caused the improvement.

The next useful work is to make every decision auditable, then test a simple
sector-strength and company-quality review in shadow mode. Do not loosen entry
criteria or increase risk to fill slots. The present watchlist already favours
energy leaders, but several would compete for the same concentration allowance.

**Timing:** a first entry is possible at a qualifying weekday session, potentially
this week. There is no defensible date or probability for filling all three
slots. The closest credible examples still need confirmed breakouts, fresh
volume, complete metadata and all risk checks. No orders were placed by this review.

## Plan and Scope

1. Reconcile recent exits, remaining exposure and account cash.
2. Explain empty slots using actual session logs, not old dashboard grades.
3. Compare dated market and company evidence with the existing shortlist.
4. Specify small, testable improvements without changing live trading.

Files changed: this report and a new research entry in
[the work log](../WORK_LOG.md). No application implementation is planned.

Material assumptions:

- The request authorises research, not orders, rule changes or deployment.
- GBP cash paid and received is the appropriate measure of realised results.
- Three slots means capacity under the existing four-position SMALL_ACCOUNT
  profile, not an obligation to invest all available cash.
- Completed-session market comparisons use 11 September observations; a fresh
  Monday broker read does not turn Friday market data into a live entry signal.

Risk-sensitive impact: none. No sacred files, database records, settings,
scheduled tasks, broker orders or protective stops are modified by this review.
Existing uncommitted research work is preserved.

## Verified Account Evidence

Read-only Trading 212 observations beginning at 2026-09-14 06:55:52 UTC
(07:55 BST). Calls were sequential, not an atomic portfolio valuation. Quotes
can move; this is a timestamped observation, not a current executable quote.

| Item | GBP |
| --- | ---: |
| Free cash | 180.51 |
| AEM holding value | 34.02 |
| Total account value | 214.53 |
| Broker AEM cost basis, excluding entry fee | 36.58 |
| AEM actual purchase cash, including entry fee | 36.63 |
| Recorded deposits, complete transaction page | 250.00 |
| Recorded withdrawals | 0.00 |

The broker reports one AEM holding of 0.23 shares and one NEW sell STOP for
0.23 shares at USD 191.02366. This matches the tracked stop. An order existing
at the broker does not guarantee its fill price.

The latest stored account sync is 11 September at 12:00 UTC, showing GBP
214.23. Do not confuse that older value with the fresh GBP 214.53 observation.

The deposits were GBP 100 on 23 February and GBP 150 on 10 June. Account value
is GBP 35.47 below those contributions, or 14.19% of contributed cash. This is
not an annualised, time-weighted or benchmark-adjusted investment return. Full
lifetime attribution is not reconciled: four closed database records lack P/L,
and the broker's cumulative result differs from the tracked closed-trade total.

| Recent Exit | Exit Date | Buy Cash GBP | Sale Cash GBP | Net GBP | Native Price R |
| --- | --- | ---: | ---: | ---: | ---: |
| ZYME | 9 September | 45.87 | 48.29 | +2.42 | +1.0253 |
| TPVG | 9 September | 26.45 | 24.11 | -2.34 | -0.9140 |
| BLFS | 10 September | 27.35 | 29.71 | +2.36 | +1.7606 |
| Total | | 99.67 | 102.11 | +2.44 | +1.8719 |

All six cash legs are matched to actual broker fills and quantities. The
unfiltered 50-order page is incomplete; a separate complete BLFS-filtered page
provided its older purchase. Cancelled protective orders are not extra trades.
Broker displayed realised P/L totals GBP 2.74; GBP 0.30 of separately charged
entry/exit conversion fees explains the difference. Do not subtract those fees
again from the cash-net column. Native R excludes GBP FX and these fees.

The three exits earned 2.45% of their combined purchase cash, not 2.45% of the
whole account. The complete paid-dividend page has one unrelated GBP 0.05 GE
payment in July and no payments for these three trades.

### Why The Balance Still Fell

Stored broker equity fell from GBP 222.27 on 4 September to GBP 214.23 on
11 September: GBP 8.04, or 3.62%. These are midday observations, not closing
portfolio returns. There were no intervening recorded deposits or withdrawals.

A profitable sale can still reduce account value relative to last week's
higher paper valuation. The four holdings reviewed on 7 September originally
cost GBP 136.30. Their three actual sales plus the remaining AEM value now total
GBP 136.13: approximately **GBP 0.17 below purchase cash**, before AEM's eventual
sale costs or any unpaid dividend. They are roughly flat as a group, not the
source of all the account's historical loss.

Equivalently: closed cash profit +2.44, plus AEM's fee-inclusive open result
34.02 - 36.63 = -2.61, gives -0.17. A modelled 0.15% AEM exit conversion charge
would reduce this by about GBP 0.05; spread, price movement and actual fill are
unknown. Do not count the September AEM dividend identified in Yahoo until the
broker actually credits it; its payment date was not independently verified.

### What The Exits Teach

| Holding | Highest Completed Close Before Exit | Price R At That Close | Exit Price R |
| --- | --- | ---: | ---: |
| BLFS | USD 37.22 on 25 August | +3.383 | +1.761 |
| ZYME | USD 31.05 on 2 September | +3.340 | +1.025 |
| TPVG | USD 5.49 on 19 August | -0.116 | -0.914 |

These are descriptive raw-price observations after the entry date and before
the exit date, not attainable peak sales or GBP portfolio highs. Entry-day and
exit-day peaks are excluded because daily bars cannot establish event order.

- The system actually retained gains above +1R in BLFS and ZYME. Before these
  exits, the 24 closed records with R contained four winners averaging +0.296R;
  the largest was +0.523R. This is a meaningful process observation.
- Some giveback is intrinsic to a trailing trend exit. Selling both positions
  at their eventual peak is not an available rule. Tightening stops from these
  two paths risks recreating the earlier tiny-winner problem.
- TPVG never had a completed post-entry close above its purchase price. It is
  a candidate-selection failure to investigate, not evidence that a tighter
  profit-taking rule would have saved it.
- BLFS's stop at USD 34.38 filled at 34.34, approximately 0.12% worse. ZYME and
  TPVG filled above their recorded stop prices. The three fills do not justify
  treating stops as guaranteed prices or building a slippage distribution.

BLFS and ZYME began with 1.5xATR initial risk; TPVG began with 3xATR. The only
other 3xATR entry is AEM, still open. Thus the clean wider-initial-stop cohort
has just one closed loser and one open trade, not three completed trials.
Both winners experienced later management changes, so this is not a controlled
old-versus-new experiment. A two-out-of-three win rate is not a forecast.

### Remaining Holding

AEM's observed broker price was USD 199.55 versus USD 216.9565 average entry.
The broker reports GBP -2.56 versus cost basis, including a positive GBP 0.41 FX
impact; adding the entry fee makes the cash-paid comparison GBP -2.61.
The USD 191.02366 protective stop is present for the full quantity.

At unchanged FX, the mark-to-stop distance is approximately GBP 1.45 before
exit fees, spread or a gap. This is not a guaranteed maximum loss. AEM had only
reached about +0.276R on a completed post-entry close, so a +2R trailing
activation rule would not yet have armed. Do not lower or remove its stop to
avoid recognising the loss. No exit or averaging-down instruction is made here.

## Empty Slots

At the latest completed sessions, auto-trading was enabled, operating mode was
NORMAL, regime was BULLISH and the latest nightly health check was GREEN.
All ten entry sessions on 10-11 September had capacity but zero eligible
A-grade candidates. No broker execution failure was recorded in those sessions.

Installed weekday schedule, UK local time:

- UK checks: 08:20 and 10:30.
- US checks: 14:45, 17:00 and 20:30.
- Evening 20:00 scan: no orders.
- Maximum two trade attempts per entry session, confirmed default configuration.

These are job start times. Friday sessions finished approximately 13 minutes
later. Slots can fill only if valid signals appear and all checks pass; no
supported probability or deadline is available from this archive.

Monday 14 September's first scheduled US check is 14:45 BST, followed by 17:00
and 20:30. Even in ideal conditions, three purchases require at least two
sessions under the attempt cap. That is a mechanical earliest possibility,
not the likely outcome. The recent ten capacity-available checks produced no
eligible entry. The last actual purchase was AEM on 21 August, but the account
was full for much of the intervening period; that interval cannot estimate a
waiting time when capacity is available.

Friday's near-close log distinguishes the causes: CVX/COP lacked a confirmed
breakout; QCOM lacked adequate scores; SWKS/MNTK were demoted for ATR spikes.
Earlier sessions also lacked sufficient volume. Broad market permission is
therefore not the immediate bottleneck, nor is lack of cash.

The latest persisted Scan and CandidateOutcome archive is 21 August. It is
not today's shortlist. Newer evidence comes from 11 September session logs
and the nightly Snapshot/ScoreBreakdown records, which are distinct stages.

## Market Research

Yahoo observations end on the completed 11 September session. Returns below
use adjusted closes over 20 available market observations. They are USD fund
returns, not GBP returns or a complete measure of market breadth.

| Market Or Sector Proxy | 20-Observation Return |
| --- | ---: |
| SPY, broad US large caps | -1.75% |
| QQQ, Nasdaq 100 | -2.35% |
| RSP, equal-weight S&P 500 | -3.53% |
| IWM, small caps | -4.81% |
| XLI, industrials | -7.22% |
| XLE, energy | +6.68% |
| GDX, gold miners | +10.00% |
| XBI, biotechnology | -0.42% |

SPY remains approximately 7.0% above its raw 200-observation average in this
workstation calculation, consistent directionally with the engine's BULLISH
regime. Nevertheless, equal-weight and small-cap weakness indicate narrower
participation, not an indiscriminate risk-on market. These proxies do not replace
missing constituent-level breadth data. Gold miners' strong 20-observation
result also masks a roughly 4.3% five-observation pullback; leadership is not
protection against a reversal. VIX closed at 15.84, not a panic reading.

For the exact 4-11 September interval, SPY fell 0.77% in USD and approximately
0.60% using dated daily GBP FX references. This differs from a five-observation
lookback because Labor Day shortened the week. FX sessions were aligned by
exchange-local date, not by the UTC date of a 23:00 timestamp. The portfolio's
midday snapshots are not contemporaneous with these closes, so this is context,
not a measured portfolio alpha calculation.

### Events This Week

- [Federal Reserve calendar](https://www.federalreserve.gov/newsevents/2026-september.htm):
  FOMC meeting 15-16 September; decision 16 September at 14:00 ET / 19:00 BST,
  followed by the 19:30 BST press conference. The 20:30 entry session is after
  the scheduled conference start, but a volatile reaction may still be unfolding.
- [Bank of England calendar](https://www.bankofengland.co.uk/monetary-policy/upcoming-mpc-dates):
  next decision 17 September. GBP moves matter to the dollar holdings' GBP value.
- [BLS, 11 September release](https://www.bls.gov/news.release/cpi.nr0.htm): August
  headline CPI rose 0.4% month-on-month and 3.4% year-on-year; core rose 0.3%
  and 2.4%. Energy rose 2.1% monthly. This is not an unambiguous easing signal.
- [BLS, 4 September release](https://www.bls.gov/news.release/empsit.nr0.htm): August
  payrolls rose 162,000 and unemployment was 4.1%. These published figures do
  not establish the market's priced-in rate probabilities or predict the decision.

Implication: review gap and concentration risk carefully, especially in energy;
do not front-run a guessed central-bank outcome. Waiting for post-announcement
price/volume confirmation is an advisory preference, not an installed macro
entry block. Existing automated entry rules were not changed.

## Current Research Watchlist

Prices/triggers are the 11 September 20:35 UTC nightly snapshot; scores were
written around 20:40 UTC. They are not limit orders, price targets or a replay
of the earlier near-close decision. Monday scans recalculate them.

| Candidate | Close USD | Trigger USD | Rise Needed | NCS | Assessment |
| --- | ---: | ---: | ---: | ---: | --- |
| Chevron, CVX | 214.06 | 218.05 | 1.87% | 93.90 | Stronger-quality watch candidate; breakout still missing |
| ConocoPhillips, COP | 137.35 | 139.35 | 1.45% | 83.98 | Closest of these liquid energy candidates |
| Marathon Petroleum, MPC | 395.93 | 406.65 | 2.71% | 87.00 | Further away; watch, do not anticipate the breakout |
| Energy ETF, XLE | 65.14 | 66.36 | 1.88% | 81.65 | Sector proxy/conditional candidate; verify UK retail availability |

CVX and COP had positive relative strength, non-spiking snapshot ATR, ADX above
27 and full-day volume ratios around 0.85. Their 20-observation price moves
were approximately +9.22% and +11.04%. These are candidates to monitor, not
assurances that either will pass the next scan or return a profit.

The existing pure grader reproduces B-grade below the trigger and A-grade at
the trigger for these two examples **when all other supplied conditions are
held true**. This check is not a live scan: it does not establish current data,
earnings clearance, anti-chase clearance or broker instrument availability.

### Why Three Slots May Not Fill Together

The SMALL_ACCOUNT profile allows four positions, but only 25% per cluster and
30% per sector. A CORE name is capped at 20% of equity. A hypothetical use of
the actual production sizer, GBP 214.53 equity and the dated 11 September FX
reference gives roughly GBP 41.97 CVX or GBP 42.29 COP, before charges. Both
are non-zero despite the small account; lack of fractional affordability is
not the demonstrated blocker.

Each passes the six pure risk gates when added alone to the observed AEM
example. Combining both would make Energy about **39.3%**, failing the 25%
cluster cap even with spare position slots. This example uses a consistent
ENERGY sector label; exact production sector strings may vary, but the shared
Energy cluster is recorded. All three slots need sufficiently distinct valid
opportunities, not three versions of the same oil exposure.

Other attractive-looking scores are not equivalent to trade readiness:

- HPQ is already about 6.6% above its saved trigger; price extension needs the
  actual fresh anti-chase check, not a purchase based on NCS alone.
- QCOM has NCS 48.06, BQS 47.66 and negative relative strength in the latest
  snapshot. Being close to a trigger does not repair those weaknesses.
- EVO.ST has a score of 100 but no stored T212 ticker. Currency, exchange
  timing and broker resolution need validation before treating it as fillable.
- SWKS/MNTK have differing ATR-spike states between the session log and nightly
  snapshot. Do not treat nightly display fields as proof that an earlier
  execution gate should have passed.
- Candidate earnings dates are null in this snapshot. Null is unknown, not a
  verified absence of an event. The live pipeline has separate earnings checks.

## Small Improvements

### 1. Complete Decision Evidence First

This is the highest-confidence process improvement, not a promise of alpha.
The latest AEM entry lacks decisionPrice, decisionAt, limitPrice,
brokerSlippagePct and entryExtensionPct. TPVG has those fields, including
0.175% broker slippage, but one observation is not a cost calibration.

The project's [resumption criteria](../TRADING-RESUMPTION-CRITERIA.md) explicitly
call a failed Stage 1 instrumentation check a process-halt condition. AEM's
historical record fails that check. Current deployed code contains the intended
writes, so the old nulls do not establish that the next entry will fail; they
do mean the pilot cannot be described as fully cleared. Review this unresolved
condition before further submissions or adding capital. This review did not
toggle the kill switch or waive the documented condition.

Proposed implementation, requiring explicit sacred-file approval: capture a
compact decision record in the existing auto-trade job, including all eligible
candidates in order, near-qualified candidates and rejection reasons, quote and
score timestamps, initial sizing/cash context, session and rule version. Retain
explicit no-trade decisions and every executed trade's decision/fill fields.
Use existing persistence/logging; do not add a Pi daemon, a second scanner or
full-universe copies on every session. The useful outcome is reconstructible
decisions, not an additional dashboard score.

Acceptance: no missing scheduled decision records; 100% of new entries have
complete decision/fill evidence; one linked protective order per holding;
no change to ordering, thresholds, quantity, stop or submission behaviour.
Existing archive gaps cannot be backfilled with invented grades. The proposed
September holdout still lacks complete decision capture and is not a completed
or adequately collected experiment.

### 2. Test Earnings Quality Separately

TPVG's [6 August earnings report](https://finance.yahoo.com/markets/stocks/articles/triplepoint-venture-growth-tpvg-misses-003519611.html)
reported adjusted earnings of USD 0.21 versus a USD 0.24 consensus, a 12.5%
miss, and revenue below expectations. The report predates the 18 August entry.
The [AP summary](https://finance.yahoo.com/markets/stocks/articles/triplepoint-venture-growth-q2-earnings-225128345.html)
also reports USD 0.21 adjusted earnings. These are secondary reports; the
company IR pages did not yield usable content in this session.

There were countervailing details: the [9 August call summary](https://finance.yahoo.com/m/e6aef256-ccf4-3560-b586-1cfe1ffa2afa/triplepoint-venture-growth.html)
reported improved liquidity and NAV of USD 8.67. Therefore the honest conclusion
is a mixed fundamental picture, not that the trade was obviously doomed.

Testable hypothesis: flagging an already-known negative earnings surprise or
guidance deterioration may identify fragile technical breakouts. Predefine
the flag and publication cutoff, keep unknown data separate, and compare
flagged versus unflagged valid candidates prospectively. Do not optimise the
threshold around TPVG or automatically exclude a whole sleeve from one loss.

### 3. Test Sector Alignment Separately

The present energy leadership has independent price support. COP's
[6 August company release](https://www.conocophillips.com/news-media/story/conocophillips-announces-second-quarter-2026-results-and-quarterly-dividend/)
reported USD 7.4bn operating cash flow against USD 3.0bn capital spending and
USD 3.0bn shareholder distributions, with guidance reaffirmed. Earnings were
helped by higher commodity prices; this is cyclically sensitive, not guaranteed
cash generation or justification for chasing an extended share price.

Start with a simple paper-only tag: whether the candidate's sector beats SPY
over both 20 and 60 completed observations. Freeze the sector mapping and
lookbacks before collecting outcomes; unknowns are not positive signals. Do
not change live NCS weights or promote the tag into a hard gate without a new
approved experiment. Its incremental value may be small because the current
score already includes relative strength and market-regime credit.

For the existing four-slot account, compare the unchanged strategy against
each proposed overlay separately using the same chronologically available
quotes, GBP cash, costs, gates and stops. Primary measures: net GBP return,
drawdown, actual exposure, missed winners and concentration. Twenty recorded
decisions can test whether capture works, not establish profitability.

### What Not To Do

- Do not lower the A-grade, volume, regime or anti-chase requirements to create
  activity; empty slots are not a performance defect by themselves.
- Do not increase the risk profile, average down or add deposits to recover a
  drawdown. This is still an unproven small-cash trading experiment.
- Do not tighten or remove protective stops based on two peak-giveback examples.
- Do not add several overlapping AI/sentiment scores before testing one simple
  incremental signal with complete evidence.
- Do not modify the frozen [7 September research protocol](portfolio-replay-protocol-2026-09-07.json)
  after inspecting subsequent outcomes. A new overlay needs a separately dated,
  previously unobserved evaluation period.

## Evidence And Limits

The [corrected historical baseline](../BACKTEST-CORRECTIONS-2026-09-07.md) remains
a reason to continue careful research: the live-stop approximation averaged
+0.142R over 4,357 research-combination trades with 0.5% assumed costs. It is
not the actual shortlist, a capital-constrained GBP return or untouched holdout
evidence. The [retained-shortlist portfolio replay](../PORTFOLIO-REPLAY-2026-09-07.md)
was partial and lost 1.74% in its two-position paper example. Neither result
justifies forecasting monthly gains or scaling up.

Broader research supports investigating momentum, but not certainty about this
implementation. [Asness et al., 2014](https://www.aqr.com/Insights/Research/Journal-Article/Fact-Fiction-and-Momentum-Investing)
discuss cross-market momentum evidence. [Hurst et al., 2017](https://www.aqr.com/Insights/Research/Journal-Article/A-Century-of-Evidence-on-Trend-Following-Investing)
study diversified long/short futures and forwards, not a four-stock long-only
account. [Babu et al., 2020](https://www.aqr.com/Insights/Research/Journal-Article/You-Cant-Always-Trend-When-You-Want)
explain why trend strategies can struggle when large sustained moves are scarce.
AQR is a commercial manager; this literature is not independent validation of
HybridTurtle. The [SEC stop-order explanation](https://www.investor.gov/introduction-investing/investing-basics/glossary/stop-order)
confirms that execution may differ from the stop price.

Market source: Yahoo chart API, for example
[SPY](https://query1.finance.yahoo.com/v8/finance/chart/SPY?range=1y&interval=1d)
and [GBP/USD](https://query1.finance.yahoo.com/v8/finance/chart/GBPUSD%3DX?range=1y&interval=1d).
Completed bars through 11 September were used. Full historical feed and
corporate-action parity are not certified. Reuters was inaccessible; no claim
about consensus positioning or rate-cut probabilities is based on it.

The existing broker cache retains only two dated AEM observations in the inspected
file and no full GBP histories for the three closed holdings. Native-price
giveback must not be presented as a reconstructed historical GBP valuation.

Operational follow-up, not an explanation proven here: live logs warn that
yahoo-finance2 expects Node >=22 while the Pi runs Node 20.20.2. The sampled
scans completed, so this warning does not explain zero eligibility by itself.
Do not change the runtime or scheduling as part of this research session.

## Verification

Verified evidence and checks:

- Bounded read-only SQLite queries using readonly and query_only; no Prisma
  startup, scanner, synchronisation job or order-execution module imported.
- Installed crontab and actual latest auto-trade log inspection.
- Seven bounded GET-only broker calls: cash, holdings, pending orders, one
  unfiltered history page, complete BLFS history, dividends and transactions.
  No credentials were printed or copied into the report.
- Fresh broker fill/quantity/cash reconciliation and independent arithmetic.
- Direct calls to the production pure grader, sizer and all six risk gates
  reproduced the hypothetical breakout and energy-cap constraints.
- Normalised SHA256 parity for deployed/local position-sizer, risk-gates,
  types, candidate-grade and auto-trade. Normalisation only ignored CRLF/LF;
  no source was rewritten.
- Workstation Yahoo calculations, exchange-date FX alignment, dated public
  source retrieval, report arithmetic, local-link and editor diagnostic checks.

Tests still needed before implementation: regressions for complete session
capture and missing execution fields; a frozen prospective portfolio comparison
for each proposed overlay. No application code changed, so this task does not
claim a new application typecheck, full test-suite or live order-integration pass.

Manual checks: review the Stage 1 instrumentation condition; confirm the visible
broker stop still matches AEM; inspect the next ordinary session's rejection
reason and data age. Do not place a test order to validate this report.

Changed files: this report and the work log only. Nothing committed, pushed,
deployed or enabled. Confidence is **verified** for the stated observed facts
and pure-function scenarios, **likely** for the proposed improvement mechanisms,
and **blocked** for a validated profitability claim or reliable slot-fill ETA.

Next: approve a logging-only repair/capture change, with protected-file tests
and no trading-behaviour changes, before making the next strategy experiment.

## Local Implementation

Subsequent update, 14 September: the user approved that logging-only step.
It is implemented and tested locally, **not deployed**. The research observations
above remain dated historical findings, not new live acceptance evidence.

Changed runtime files:

- [Auto-trade caller](../../src/cron/auto-trade.ts): existing heartbeat and
  execution logging now carry the decision evidence; trading rules stay intact.
- [Evidence formatter](../../src/lib/auto-trade-evidence.ts): shared entry-field
  calculations and a bounded, versioned session envelope with no database or
  broker imports at runtime.

Tests: [existing cron tests](../../src/cron/auto-trade.test.ts) and
[evidence tests](../../src/lib/auto-trade-evidence.test.ts). Audit/history:
[sacred changes](../SACRED_FILE_CHANGES.md) and [work log](../WORK_LOG.md).

### Recorded Contract

`Heartbeat.details` keeps its existing summary fields and adds
`decisionEvidence.schemaVersion = 1`. Each run has a unique sessionId, timestamps,
selected source hashes and effective session/risk context. Account cash is
explicitly the last stored sync, with its timestamp, not a new live balance call.

The graded slate retains all eligible ticker ordering and detailed inputs for
up to100 eligible and20 near-qualified candidates. It includes the actual grades,
reasons, scores/scoredAt, technical values, risk results and earnings information
available to that stage. It records omission counts rather than claiming complete
detail when the cap is exceeded. Scan-only candidates remain explicitly ungraded.

Live revalidation, final candidate order, earnings deferral, sizing/FX/risk
outcomes, attempts and execution results are recorded separately. Before any
attempt, the existing structured logger emits the retained slate; before each
execution call it emits the decision quote/ceiling and intended order parameters.
The timestamp is attemptStartedAt, not a claim of broker submission or fill time.

Entry TradeLog fields keep their existing arithmetic; the already-used NCS/BQS/FWS
are added to existing columns. COMPLETE execution records retain decision/fill
fields, the session ID, score time and TradeLog persistence status. A failed
TradeLog write remains non-blocking but is explicit in both warning and evidence.
The August sacred-file audit records the deployment regression behind AEM's nulls;
the old values remain unknown, with no retrospective database write.

Disabled, gated, no-trade, scan-failed and fatal sessions are distinguishable.
A fatal exception is rethrown after a best-effort record. A process forcibly
terminated before completion still has no final heartbeat; do not infer zero
opportunities from that absence. Correlate started/pre-execution logs by sessionId.

### Limits And Release

- Evidence over128KiB is replaced by PAYLOAD_LIMIT_EXCEEDED; serialization failure
  is marked SERIALIZATION_FAILED. Legacy summary fields remain available. Either
  marker, missing required fields or eligible-detail omissions makes the session
  unsuitable for a complete replay. Near-detail omissions limit rejected-trade
  comparisons even if the eligible shortlist is fully recorded.
- Exchange quote timestamps are not supplied by the existing price-only API;
  quoteTimestamp remains null. Request/receipt/decision timestamps are available
  but must not be relabelled as exchange observations.
- The source fingerprint covers twelve named source files, not all runtime
  dependencies. Files are read once per session; no Git process or extra service
  is launched. Missing source files make sourceVersion.complete false.
- Existing log/database retention is unchanged. No research export scheduler was
  installed. A retained export and coverage audit are still required for a long
  prospective study; the earlier frozen protocol and missing sessions are intact.

Verification:99 tests passed (87 cron,12 formatter), full `tsc --noEmit
--incremental false`, scoped ESLint and editor diagnostics. Cron tests mock DB,
broker and network boundaries but execute the actual grader, sizer, six risk gates
and trade flow. They verify unchanged buy/stop parameters, ordering/attempt cap,
early gates, rejection paths and non-blocking evidence failures. No full-suite,
production deployment or live order-integration pass is claimed.

Manual release gates after separate deployment approval: install caller and
helper together while no auto-trade job is executing; observe the next ordinary
scheduled session's evidence and matching outcome; check source hashes, coverage,
score ages and null quote timestamps; verify all decision fields and protective
order linkage on the next naturally occurring fill. Never place a test order
just to produce evidence. No inference of guaranteed returns follows from this
logging improvement.

Next: approve deployment of this logging-only change. Until then, live trading
continues to use the previously installed code and has not gained this capture.

## Deployment Inspection

Subsequent update,14September: user authorised deployment and inspection.
The two runtime files were installed on the Pi at **09:29:40BST**. The earlier
local-only status above is historical. No commit, push, dashboard rebuild,
service restart, migration, settings change, manual scan or order was performed.

Release evidence and rollback are retained at
`/home/nigel/decision-logging-release-20260914/`:

| Artifact | SHA256 |
| --- | --- |
| Two-file bundle | 4845e50d4d6c6d31cd89ac6f8bf56328f356a6791296796526150c1e23eeba76 |
| Installed cron | 2c94fdac522c31f54fab1fe51a4d466069c01f38d825300df8111a26049f19bb |
| Installed helper | cf2391046bcb02f3db4757efb32fb06ffad139ec9d6aa48777045eece958df4a |
| Previous cron backup | 7888e17a3bff100566f0715d3bc1b5f364abf931648355a5d502b96a6d19df04 |

The archive contains only the caller and helper, about25KiB compressed. Staged
bytes matched the tested workstation files and passed Node20 syntax checks.
The helper was installed first; the caller was replaced atomically while no
auto-trade job was active and well before the next scheduled entry window.

### Verified After Installation

- The two installed hashes match the release exactly.
- Eighteen protected files are byte-unchanged, including .env, dependency files,
  schema, stop/risk/selection functions, GBP accounting files and BUILD_ID.
- Scheduler, risk profile, operating mode, kill-switch state and tracked AEM
  holding/stop match the pre-deployment baseline.
- Trading enginePID133780 and config servicePID15975 stayed unchanged and active.
- The installed helper ran on the Pi's Node20 runtime with network disabled.
  Schema-v1 serialization, complete selected-file hashing, zero-candidate
  representation and decision/slippage arithmetic passed. The smoke envelope
  remained in memory and was not written as a real session to the trading DB.
- A separate PIroot bridge restart at09:29:02BST changed its PID to134853 before
  source installation. The first validation failed on this difference; systemd
  showed a clean stop/start and active bridge. The release sent no restart
  command. This was recorded as an external event, not hidden by claiming that
  all process IDs stayed unchanged.

The selected-source fingerprint observed by the installed helper was
`b4491f9b17c756262683e662c541b2f788d381dd7c11cd36a90d8553763fdd25`.
This identifies the twelve configured files at inspection, not an entire
application or strategy certification.

### Scheduled Evidence Pending

At09:30:55BST inspection, the latest real heartbeat was the08:33:40BST UK
session:1087scanned,13READY,0eligible,0executed and one holding. It predates the
release. There is not yet a post-deployment session proving the new capture.

The next normal run starts **10:30BST**, with typical completion around10:43.
Inspect its AUTO_TRADE heartbeat's decisionEvidence for schemaVersion1, the
session ID, sourceVersion.complete/digest, score ages, null exchange quote times,
omission counts, capture errors and matching execution/skip outcomes. Compare
the same session ID with its structured log. Do not treat the smoke test or a
pre-release heartbeat as acceptance. An eventual real entry still needs its
decision/fill columns and protective-order linkage verified.

The existing wrapper trims stdout logs exceeding5MiB to the last1MiB. That
retention was not changed. Long-term research needs timely export and coverage
checks; this deployment does not retroactively make the frozen holdout complete.

Rollback only while auto-trade is idle: restore the verified original caller
from auto-trade.before.ts using an atomic replacement, then remove only the new
helper. Restore neither the live database nor .env, accounting code or build.

Confidence: **verified** deployment, installed-helper checks and protected state;
scheduled production capture remains **pending** until an ordinary run completes.

## First Scheduled Capture

Subsequent inspection on14September confirmed the ordinary10:30BST UK-mid run
finished at **10:43:06BST** with statusOK:1087scanned,13READY,0eligible and
0executed. No extra scan or trade was triggered for this inspection.

SessionId `20c77bab-726b-40f6-96b1-2d286b14776b` has schemaVersion1,
sourceVersion.complete=true and the expected selected-source digest
`b4491f9b17c756262683e662c541b2f788d381dd7c11cd36a90d8553763fdd25`.
No capture error, omitted eligible detail or omitted near detail was reported.
Candidate rejection details and dated score evidence are present. This completes
the first real no-trade-session capture check; no new filled trade was available
to validate entry instrumentation at the broker boundary.

The later safety release at11:56:39BST is documented separately in
[the code review](CODE-STRUCTURE-REVIEW-2026-09-14.md#safety-batch-deployment).
This10:30session predates that release and must not be used as evidence of a
safety-batch execution. Neither check repairs earlier missing research sessions
or establishes improved returns.