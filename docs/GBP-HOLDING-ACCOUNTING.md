# GBP Holding Accounting

Deployed on 7 September 2026: HybridTurtle at 15:35 BST, PIroot at 15:38 BST.
Production build: `WOvP_xOXHffZxMwN85ofc`. Deployment preceded source publication;
earlier research work was excluded from this release.
This is advisory display accounting, not a change to trading decisions.

## Ownership And Meaning

HybridTurtle owns position accounting. PIroot transports and renders the result;
it no longer reconstructs cash paid from a converted entry price or mixes gross
gains with estimated net gains.

- `costBasisGbp`: Trading 212's historic cost for the remaining holding. This is
  not necessarily the full cash debit including fees.
- `cashPaidGbp`: matched BUY fill `walletImpact.netValue`, which already includes
  entry charges. Otherwise a recorded trade amount or an explicitly labelled
  estimate. Current FX is never used to reconstruct a foreign purchase.
- `valueGbp`: the broker's observed GBP market value, with its timestamp. A
  normalised quote may provide a fallback value, but cannot provide past cost.
- `unrealisedPnlGbp`: value minus cash paid, before future exit charges.
- `netGainGbp`: estimated proceeds after exit charges, minus cash paid.
- `netGainPercent`: the same estimated net gain divided by the same cash paid.
- `fxImpactGbp`: broker information already included in its GBP P/L. Never
  subtract this again.
- Stop prices remain in instrument currency. Their estimated GBP outcome is
  paired with that exact stop input, using observed FX and modelled exit costs.

The model uses 0.15% for an assumed future non-GBP conversion. UK share stamp duty
is estimated only when actual purchase cash is unavailable, using the existing
share/ETF classification. No assumed extra 10bps execution charge is added here.
Spreads, gaps, slippage, additional taxes, dividends and earlier partial sales
are not included in the displayed remaining-holding return. A stop is not a
guarantee of the displayed proceeds.

## Reconciliation

Read-only observation: **2026-09-07 12:58:03 UTC**. One broker positions GET and
four ticker-filtered history GETs. Each returned a complete single-buy history;
there were no broker orders, database changes or synchronisation actions.

| Holding | Broker Cost | Cash Paid | Entry Fees | GBP Value | Broker P/L | Est. Net If Sold |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| BLFS | 27.31 | 27.35 | 0.04 | 30.46 | +3.15 | +3.06 |
| ZYME | 45.80 | 45.87 | 0.07 | 51.53 | +5.73 | +5.58 |
| TPVG | 26.41 | 26.45 | 0.04 | 25.40 | -1.01 | -1.09 |
| AEM | 36.58 | 36.63 | 0.05 | 34.83 | -1.75 | -1.85 |

All amounts are GBP. Total recorded cash paid: **136.30**, including **0.20**
entry charges. Observed value: **142.22**. Estimated exit FX charges: **0.21333**.
Estimated remaining-holdings net gain: **5.70667**, not a whole-account return.
Rounding individual rows can differ from the total calculated before rounding.

BLFS's conditional stop outcome at USD 34.38 is approximately **GBP +2.31**
against actual cash paid, assuming that fill and the observed FX. This replaces
the earlier illustrative estimate with the now-verified entry fee.

Regression fixtures preserve these four broker/fill examples without credentials
or account identifiers. Original read-only responses were checked against the
new pure calculator on the workstation, not through production code edits.

## Boundaries And Retention

- Match user, account, full broker ticker, quantity and opening time. Do not
  merge ISA and Invest holdings or accept a different reopened position.
- Reject incomplete, sold-down, mismatched or non-trade fill histories as exact
  purchase evidence. Do not paginate indefinitely to make a card look complete.
- At most four history attempts per account per minute and four per request,
  with a 2.5-second request budget. Concurrent lookups share a promise. Successful
  evidence is reused; incomplete/failed lookups are not retried on each refresh.
- Existing broker-price polling, quote selection, risk fields and order/closing
  paths are unchanged. The user approved the display-only cache change in the
  risk-sensitive position-sync module; see the sacred-file log.
- Accounting metadata uses the existing persisted price-cache file. Expired
  metadata may be recovered without reinstating expired quotes. No new daemon,
  scheduler, database table or cache file is introduced.
- History stores at most 400 daily observations, replacing the current day's
  point on refresh. Net history requires matching purchase cash, quantity and
  basis; otherwise only broker P/L is available. Missing dates are not invented.
- History starts when the new code observes data. It is not a reconstructed
  six-week GBP performance series. The existing BLFS stop records remain
  available independently: lifetime count plus the latest 100 adjustments.
- This is a display cache, not a durable transaction ledger. Clearing it removes
  chart observations. Recent in-memory purchase evidence persists with the next
  normal price-cache write.
- Closed-trade aggregates retain their existing tracked-data limitations. They
  are labelled tracked, not a fully reconciled, dividend-inclusive account return.

## Verification

61 focused TypeScript tests and five Python bridge tests passed. Full repository
TypeScript checking and changed-file ESLint passed. HTML scripts, CSS and service
worker syntax parsed. Browser checks covered 320px/390px mobile, 1440px desktop,
and a 1024x768 kiosk, with all four slots fitting without clipped metrics.
Canvas pixels confirmed a nonblank chart using explicitly synthetic history;
the actual single-observation case correctly showed missing earlier history.
Expanded details survived refresh and stale trading controls remained disabled.
The editor browser resized its viewport during some screenshot captures; layout
and canvas-buffer checks passed at the requested widths. After deployment, an
actual 720x720 Pi screenshot confirmed all four holdings fit without clipping.
The holdings table also has rendering tests distinguishing unknown GBP values
from a genuine zero.

PIroot Ruff: one unchanged `SIM108` warning in the scan-action function; the HEAD
baseline had that warning plus another in the replaced accounting aggregation.
No new lint findings were introduced. Full application/broker execution suites
were not run. Production verification exercised both read-only APIs and the real
PIroot WebSocket broadcast: all four purchases matched broker fills, BLFS showed
16 stop adjustments, and fresh accounting was not marked stale. All four purchase
records and the first daily observations were verified in the existing disk cache.

```powershell
& .\node_modules\.bin\vitest.cmd run src/lib/holding-economics.test.ts src/lib/holding-accounting.test.ts src/lib/holding-accounting-service.test.ts src/lib/position-sync.test.ts src/lib/cache-persistence.test.ts src/lib/cache-warmup.test.ts src/app/api/portfolio/summary/route.test.ts src/app/api/positions/route.test.ts src/components/portfolio/PositionsTable.test.ts
& .\node_modules\.bin\tsc.cmd --noEmit --incremental false
python -m unittest discover -s C:\GitHub\PIroot\python -p test_hybridturtle.py -v
```

## Deployment And Manual Checks

The user authorised deployment. The release used a PC-built production bundle
plus 11 required engine source files, followed by only the four PIroot runtime
files. Deployment and source publication were separate steps; no dependency
install, database migration, configuration change or scheduler change was performed.
The installed schema/lockfile matched and there were zero pending migrations.
Verified unchanged position quantities/stops and execution/risk/config hashes.
Older engine payloads produce unknown paid/net figures in the new bridge, not
misleading fallbacks.

Live [PIroot](https://192.168.68.72:8001/) and
[engine holdings](http://192.168.68.72:8004/portfolio/positions).
The kiosk was refreshed; reopen/refresh the phone PWA for the new admin shell.
Engine heartbeat returned HTTP200 and all three existing services were active.
The next daily chart point and an overnight restart remain future observations.
Do not press trade-action controls as a display smoke test.

Rollback is retained in
`/home/nigel/gbp-release-20260907-WOvP_xOXHffZxMwN85ofc`: the previous `.next`
tree, `engine-source-before.tar`, `engine-new-files.txt` and `piroot-before.tar`.
Restore matching source and build together, removing only the new files listed
in that release manifest. Do not restore the live database or overwrite .env.

## Changed Files

HybridTurtle:

- `src/lib/holding-economics.ts` and its test
- `src/lib/holding-accounting.ts` and its test
- `src/lib/holding-accounting-service.ts` and its test
- `src/lib/position-sync.ts` and its test
- `src/lib/cache-persistence.ts` and its test
- `src/app/api/positions/route.ts` and its test
- `src/app/api/portfolio/summary/route.ts` and its test
- `src/app/portfolio/positions/page.tsx`
- `src/components/portfolio/DistributionTab.tsx`
- `src/components/portfolio/PositionsTable.tsx` and its test
- `src/components/shared/JournalDrawer.tsx`
- This document, `docs/WORK_LOG.md` and `docs/SACRED_FILE_CHANGES.md`

PIroot:

- `service/hybridturtle.py`
- `python/test_hybridturtle.py`
- `admin/index.html`, `admin/sw.js`, `display/index.html`
- `docs/HYBRIDTURTLE-ACCOUNTING.md`