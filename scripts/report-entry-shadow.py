"""Report prospective entry rankings from an explicit, read-only SQLite database."""
import argparse
import json
import math
import sqlite3
from collections import Counter, defaultdict
from datetime import date, datetime, timezone
from pathlib import Path
from statistics import mean
from zoneinfo import ZoneInfo


PROTOCOL = "entry-shadow-2026-12-15-v1"
METHODS = ("rank", "volatility", "momentum")
HORIZONS = (5, 10, 20)
COST_BPS = 50
LONDON = ZoneInfo("Europe/London")


def decisions(db):
    seen = set()
    for session, uid, digest, complete, payload, failed in db.execute("""
        SELECT json_extract(details,'$.session'), json_extract(details,'$.decisionEvidence.sessionId'),
               json_extract(details,'$.decisionEvidence.sourceVersion.digest'),
               json_extract(details,'$.decisionEvidence.sourceVersion.complete'),
               json_extract(details,'$.entryShadow'),
               json_extract(details,'$.decisionEvidence.context.entryShadowCaptureFailed')
        FROM Heartbeat
        WHERE kind='AUTO_TRADE' AND (details LIKE '%"entryShadow"%' OR details LIKE '%"entryShadowCaptureFailed"%')
        ORDER BY timestamp, id
    """):
        record = json.loads(payload) if payload else {}
        if not failed and record.get("protocol") != PROTOCOL:
            continue
        if not uid or uid in seen:
            raise ValueError("Missing or duplicate shadow session ID")
        seen.add(uid)
        if failed:
            record = {"status": "CAPTURE_FAILED"}
        yield dict(record, session=session, sessionId=uid, source=digest if complete else None)


def observations(db, tickers, start_ms):
    marks = {}
    latest = {}
    for timestamp, ticker, close, raw in db.execute("""
        SELECT s.createdAt, t.ticker, t.close, json_extract(t.rawJson,'$.shadowDates')
        FROM Snapshot s JOIN SnapshotTicker t ON t.snapshotId=s.id
        WHERE s.source='sync' AND s.rowCount>0 AND s.createdAt>=?
          AND t.ticker IN (SELECT value FROM json_each(?)) AND t.rawJson LIKE '%"shadowDates"%'
        ORDER BY s.createdAt, s.id
    """, (start_ms, json.dumps(sorted(tickers)))):
        sync = datetime.fromtimestamp(timestamp / 1000, timezone.utc).astimezone(LONDON)
        dates = [date.fromisoformat(value) for value in json.loads(raw)]
        if len(dates) != 4 or not all(a > b for a, b in zip(dates, dates[1:])):
            raise ValueError(f"Invalid provider dates for {ticker}")
        if sync.hour < 21 or dates[0] != sync.date() or not math.isfinite(close) or close <= 0:
            continue
        for horizon, anchor in zip(HORIZONS, dates[1:]):
            # A missed nightly sync must not move the endpoint to a later session.
            marks.setdefault((ticker, horizon, anchor), (dates[0].isoformat(), close))
            latest[ticker, horizon] = anchor
    return marks, latest


def report(db):
    records = list(decisions(db))
    recorded = [r for r in records if r["status"] == "RECORDED"]
    tickers = {c["ticker"] for r in recorded for c in r["inputs"]}
    start = min((datetime.fromisoformat(r["capturedAt"].replace("Z", "+00:00")) for r in recorded), default=None)
    marks, latest = observations(db, tickers, int(start.timestamp() * 1000)) if start else ({}, {})
    comparisons = defaultdict(list)
    for record in recorded:
        decision_day = date.fromisoformat(record["capturedAt"][:10])
        picks = record["picks"]
        selected = set()
        for method in METHODS:
            names = picks[method]
            if not 0 < record["slots"] <= 2 or len(set(names)) != record["slots"] or len(names) != record["slots"]:
                raise ValueError(f"Invalid selection for {record['sessionId']}")
            selected.update(names)
        references = {c["ticker"]: (c["reference"], c["plannedRisk"]) for c in record["inputs"]}
        if (selected != references.keys() or len(references) != len(record["inputs"])
                or not all(math.isfinite(p) and p > 0 for pair in references.values() for p in pair)):
            raise ValueError(f"Invalid reference price or risk for {record['sessionId']}")
        record["outcomes"] = {}
        for horizon in HORIZONS:
            values = {}
            missing = []
            for ticker, (price, risk) in references.items():
                mark = marks.get((ticker, horizon, decision_day))
                if mark:
                    day, close = mark
                    values[ticker] = {
                        "day": day, "returnPct": (close / price - 1) * 100,
                        "netR": (close - price - price * COST_BPS / 10000) / risk,
                    }
                elif latest.get((ticker, horizon), date.min) > decision_day:
                    missing.append(ticker)
            result = {"marks": values}
            record["outcomes"][horizon] = result
            if values.keys() != selected:
                result["status"] = "MISSING" if missing else "PENDING"
                result["unobserved"] = sorted(selected - values.keys())
                continue
            result["status"] = "MEASURED"
            result["meanR"] = {
                method: mean(values[t]["netR"] for t in picks[method]) for method in METHODS
            }
            if record["source"] and record["eligible"] > record["slots"]:
                comparisons[record["source"], horizon].append(result["meanR"])

    paired = []
    for (source, horizon), rows in sorted(comparisons.items()):
        averages = {method: mean(row[method] for row in rows) for method in METHODS}
        paired.append({
            "source": source, "sessionsForward": horizon, "sessions": len(rows), "meanR": averages,
            "vsRankR": {m: averages[m] - averages["rank"] for m in METHODS[1:]},
        })
    return {
        "protocol": PROTOCOL, "status": "OBSERVED" if records else "NO_CAPTURE",
        "metric": "Forward marks from decision quotes in planned R, not fills, stops or portfolio P&L",
        "roundTripBps": COST_BPS,
        "counts": Counter(r["status"] for r in records), "paired": paired, "records": records,
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--database", type=Path, required=True)
    args = parser.parse_args()
    connection = sqlite3.connect(args.database.resolve(strict=True).as_uri() + "?mode=ro", uri=True)
    try:
        connection.execute("PRAGMA query_only=ON")
        connection.execute("BEGIN")
        print(json.dumps(report(connection), indent=2, allow_nan=False))
    finally:
        connection.close()
