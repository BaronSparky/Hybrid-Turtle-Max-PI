"""Stream only research fields from the Pi to stdout. No files written on the Pi."""
import json
import sqlite3
from datetime import datetime, timezone


def day(ms):
    return datetime.fromtimestamp(ms / 1000, timezone.utc).date().isoformat()


db = sqlite3.connect("file:hybrid-turtle/prisma/dev.db?mode=ro", uri=True)
db.execute("PRAGMA query_only=ON")
db.execute("BEGIN")
db.row_factory = sqlite3.Row
if db.execute("SELECT count(DISTINCT userId) FROM Position").fetchone()[0] != 1:
    raise ValueError("Study requires a single account owner")

trades = [dict(row) for row in db.execute("""
    SELECT replace(p.t212Ticker,'_US_EQ','') ticker, p.entryDate start,
           p.exitDate finish, p.entryPrice entry, p.initial_R risk,
           p.entryTrigger trigger, p.realisedPnlR actual, p.currentStop stop,
           p.exitPrice fill, p.exitReason reason, t.regime
    FROM Position p LEFT JOIN TradeLog t ON t.positionId=p.id AND t.tradeType='ENTRY'
    WHERE p.accountType='invest' AND p.t212Ticker LIKE '%_US_EQ'
      AND p.status IN ('OPEN','CLOSED') ORDER BY p.entryDate DESC
""")]
entered = {(day(t["start"]), t["ticker"]) for t in trades}
decisions = {}
skips = omitted = 0
for row in db.execute("""
    SELECT timestamp,details FROM Heartbeat WHERE kind='AUTO_TRADE'
      AND details LIKE '%decisionEvidence%' ORDER BY timestamp
"""):
    evidence = json.loads(row["details"])["decisionEvidence"]
    slate = evidence.get("slate")
    if evidence["stage"] == "regime-SIDEWAYS":
        skips += 1
    if not slate or not slate["graded"]:
        continue
    omitted += slate["omittedNearDetails"] + slate["omittedEligibleDetails"]
    for item in slate["candidates"]:
        key = (day(row["timestamp"]), item["ticker"])
        if item["currency"] != "USD" or "." in item["ticker"]:
            continue
        eligible = item["ticker"] in slate["eligibleOrder"]
        if key in decisions and not eligible:
            continue
        group = "Entered" if key in entered else "Eligible" if eligible else item["grade"]
        decisions[key] = dict(date=key[0], ticker=key[1], group=group,
                              rank=item["rankScore"], regime=evidence["context"].get("regime"))

controls = {}
for row in db.execute("""
    SELECT s.createdAt, t.ticker, t.marketRegime FROM Snapshot s
    JOIN SnapshotTicker t ON t.snapshotId=s.id
    WHERE s.source='sync' AND t.currency='USD' AND t.status='READY'
"""):
    date = day(row[0])
    controls[(date, row[1])] = dict(date=date, ticker=row[1], group="Nightly READY",
                                    rank=None, regime=row[2])

symbols = {t["ticker"] for t in trades} | {key[1] for key in decisions} | {key[1] for key in controls}
bars = {}
sessions = set()
for row in db.execute("""
    SELECT s.createdAt, t.ticker, t.close, t.atr14, t.rsVsBenchmarkPct, t.volRatio, t.adx14
    FROM Snapshot s JOIN SnapshotTicker t ON t.snapshotId=s.id
    WHERE s.source='sync' AND t.currency='USD' ORDER BY s.createdAt
"""):
    date = day(row[0])
    if datetime.fromisoformat(date).weekday() >= 5:
        continue
    sessions.add(date)
    if row[1] in symbols and row[2] and row[2] > 0:
        bars[(row[1], date)] = list(row)

print(json.dumps(dict(version=1, trades=trades, bars=list(bars.values()),
                      sessions=sorted(sessions), decisions=[*decisions.values(), *controls.values()],
                      skips=skips, omitted=omitted), allow_nan=False, ensure_ascii=True))
