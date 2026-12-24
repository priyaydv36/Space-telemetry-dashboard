import csv, io, math, random, sqlite3, threading, time
from contextlib import closing
from datetime import datetime, timedelta, timezone
from pathlib import Path
from flask import Flask, Response, jsonify, render_template, request

DB = Path(__file__).with_name("telemetry.db")
INTERVAL = 3  # seconds between readings
METRICS = ("temperature", "voltage", "battery")
app = Flask(__name__)

def query(sql, args=()):
    with closing(sqlite3.connect(DB, timeout=10)) as con, con:
        con.row_factory = sqlite3.Row
        return [dict(r) for r in con.execute(sql, args)]

def init_db():
    query("""CREATE TABLE IF NOT EXISTS readings(id INTEGER PRIMARY KEY, ts TEXT,
             temperature REAL, voltage REAL, battery REAL)""")
    query("CREATE TABLE IF NOT EXISTS limits(metric TEXT PRIMARY KEY, low REAL, high REAL)")
    for row in (("temperature", -10, 45), ("voltage", 26, 30), ("battery", 30, 100)):
        query("INSERT OR IGNORE INTO limits VALUES(?,?,?)", row)

def limits():
    return {r["metric"]: r for r in query("SELECT * FROM limits")}

def next_reading(prev):
    """Random walk that drifts back to normal, with occasional faults."""
    def step(key, centre, noise):
        value = prev[key] + (centre - prev[key]) * 0.1 + random.gauss(0, noise)
        if random.random() < 0.02:
            value += random.choice((-1, 1)) * noise * 12
        return round(value, 2)
    # Battery follows a 3-minute sunlight/eclipse cycle
    charge = 0.9 if time.time() % 180 < 110 else -1.5
    battery = min(100, max(0, prev["battery"] + charge + random.gauss(0, 0.3)))
    return {"temperature": step("temperature", 20, 2),
            "voltage": step("voltage", 28, 0.25), "battery": round(battery, 2)}

def simulate():
    last = query("SELECT * FROM readings ORDER BY id DESC LIMIT 1")
    r = last[0] if last else {"temperature": 20, "voltage": 28, "battery": 80}
    while True:
        r = next_reading(r)
        query("INSERT INTO readings(ts,temperature,voltage,battery) VALUES(?,?,?,?)",
              (datetime.now(timezone.utc).isoformat(timespec="seconds"), *(r[m] for m in METRICS)))
        time.sleep(INTERVAL)

@app.get("/")
def index():
    return render_template("index.html")

@app.get("/api/latest")
def latest():
    rows = query("SELECT * FROM readings ORDER BY id DESC LIMIT 60")[::-1]
    return jsonify(readings=rows, limits=limits())

def history_rows(limit):
    minutes = min(max(request.args.get("minutes", 60, type=int), 1), 525600)
    since = (datetime.now(timezone.utc) - timedelta(minutes=minutes)).isoformat(timespec="seconds")
    where, args = "ts >= ?", [since]
    if request.args.get("alerts") == "1":
        lim = limits()
        where += " AND (" + " OR ".join(f"{m} < ? OR {m} > ?" for m in METRICS) + ")"
        for m in METRICS:
            args += [lim[m]["low"], lim[m]["high"]]
    return query(f"SELECT * FROM readings WHERE {where} ORDER BY id DESC LIMIT ?", (*args, limit))

@app.get("/api/history")
def history():
    return jsonify(history_rows(100))

@app.get("/export.csv")
def export():
    out = io.StringIO()
    writer = csv.DictWriter(out, ["id", "ts", *METRICS])
    writer.writeheader()
    writer.writerows(history_rows(-1))
    return Response(out.getvalue(), mimetype="text/csv",
                    headers={"Content-Disposition": "attachment; filename=telemetry.csv"})

@app.post("/api/limits")
def save_limits():
    data = request.get_json(silent=True) or {}
    try:
        rows = [(float(data[m]["low"]), float(data[m]["high"]), m) for m in METRICS]
    except (KeyError, TypeError, ValueError):
        return jsonify(error="Enter a number in every limit box."), 400
    if not all(math.isfinite(a) and math.isfinite(b) and a < b for a, b, _ in rows):
        return jsonify(error="Each minimum must be lower than its maximum."), 400
    for row in rows:
        query("UPDATE limits SET low=?, high=? WHERE metric=?", row)
    return jsonify(ok=True)

if __name__ == "__main__":
    init_db()
    threading.Thread(target=simulate, daemon=True).start()
    app.run(port=5001)
