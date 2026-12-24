# Space Telemetry Monitoring Dashboard

A Flask and SQLite app that simulates satellite sensor readings, stores them, graphs them and warns when they leave configurable limits.

## Run
    pip install -r requirements.txt
    python app.py
Open http://127.0.0.1:5001. Internet access is needed to load Chart.js and the font.

## How it works
simulator thread (every 3 s) -> SQLite -> Flask JSON API -> JavaScript charts

- `app.py`: data generation, database, API, CSV export
- `templates/`, `static/`: the dashboard
- `telemetry.db`: created on first run; delete it to reset

Readings are simulated, not from a real satellite.

## Ideas to extend
MySQL support, login, rolling averages and anomaly detection, several satellites, automated tests.
