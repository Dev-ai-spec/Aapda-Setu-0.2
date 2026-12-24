import JSZip from 'jszip';
import type { Database } from 'sql.js';
import { SCHEMA_SQL, generateSeedSql } from './db.ts';
import type { BundleFile } from '../src/types.ts';

const APP_PY = `"""
AapdaSetu — Python Flask + SQLite3 Disaster Management Server
-------------------------------------------------------------
A lightweight standalone backend matching the AapdaSetu relational DBMS.
Run locally:
    pip install -r requirements.txt
    python app.py
"""
from __future__ import annotations

import os
import sqlite3
from pathlib import Path
from flask import Flask, jsonify, render_template, request

BASE_DIR = Path(__file__).resolve().parent
DB_PATH = BASE_DIR / "aapdasetu.sqlite"
SCHEMA_PATH = BASE_DIR / "schema.sql"
SEED_PATH = BASE_DIR / "seed.sql"

app = Flask(__name__)


def get_connection() -> sqlite3.Connection:
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON;")
    return conn


def init_database() -> None:
    if DB_PATH.exists():
        return
    with get_connection() as conn:
        conn.executescript(SCHEMA_PATH.read_text(encoding="utf-8"))
        conn.executescript(SEED_PATH.read_text(encoding="utf-8"))
        conn.commit()


@app.get("/")
def index():
    with get_connection() as conn:
        summary = conn.execute(
            """
            SELECT
              COUNT(CASE WHEN status = 'Active' THEN 1 END) AS active_incidents,
              COALESCE(SUM(CASE WHEN status != 'Resolved' THEN affected_count ELSE 0 END), 0) AS total_affected,
              (SELECT COUNT(*) FROM ndrf_teams WHERE availability = 'Deployed') AS deployed_teams,
              (SELECT COALESCE(SUM(current_occupancy), 0) FROM relief_camps) AS camp_occupancy
            FROM disasters
            """
        ).fetchone()
        incidents = conn.execute(
            """
            SELECT d.*, s.name AS state_name, s.region
            FROM disasters d
            JOIN states s ON s.state_id = d.state_id
            ORDER BY
              CASE d.severity
                WHEN 'Critical' THEN 1
                WHEN 'High' THEN 2
                WHEN 'Moderate' THEN 3
                ELSE 4
              END,
              d.reported_at DESC
            """
        ).fetchall()
    return render_template("index.html", summary=dict(summary), incidents=[dict(r) for r in incidents])


@app.get("/api/disasters")
def list_disasters():
    severity = request.args.get("severity")
    status = request.args.get("status")
    clauses = []
    params = []

    if severity in {"Critical", "High", "Moderate", "Low"}:
        clauses.append("d.severity = ?")
        params.append(severity)
    if status in {"Active", "Monitoring", "Contained", "Resolved"}:
        clauses.append("d.status = ?")
        params.append(status)

    where_sql = f"WHERE {' AND '.join(clauses)}" if clauses else ""
    sql = f"""
        SELECT d.*, s.name AS state_name, s.region
        FROM disasters d
        JOIN states s ON s.state_id = d.state_id
        {where_sql}
        ORDER BY d.reported_at DESC
    """
    with get_connection() as conn:
        rows = conn.execute(sql, params).fetchall()
    return jsonify([dict(r) for r in rows])


@app.post("/api/disasters")
def create_disaster():
    payload = request.get_json(silent=True) or {}
    required = ["title", "disaster_type", "severity", "state_id", "district", "lat", "lon"]
    missing = [k for k in required if k not in payload]
    if missing:
        return jsonify({"error": f"Missing fields: {', '.join(missing)}"}), 400

    with get_connection() as conn:
        cur = conn.execute(
            """
            INSERT INTO disasters (
              title, disaster_type, severity, status, state_id, district,
              lat, lon, affected_count, casualties, reported_at, summary
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'), ?)
            """,
            (
                str(payload["title"]).strip(),
                str(payload["disaster_type"]),
                str(payload["severity"]),
                str(payload.get("status", "Active")),
                int(payload["state_id"]),
                str(payload["district"]).strip(),
                float(payload["lat"]),
                float(payload["lon"]),
                int(payload.get("affected_count", 0)),
                int(payload.get("casualties", 0)),
                str(payload.get("summary", "Logged via AapdaSetu Python API.")).strip(),
            ),
        )
        conn.commit()
        new_id = cur.lastrowid
        row = conn.execute("SELECT * FROM disasters WHERE disaster_id = ?", (new_id,)).fetchone()
    return jsonify(dict(row)), 201


@app.get("/api/analytics")
def analytics_report():
    with get_connection() as conn:
        by_state = conn.execute(
            """
            SELECT s.name AS state_name, s.seismic_zone, s.baseline_risk_index,
                   COUNT(d.disaster_id) AS incident_count,
                   COALESCE(SUM(d.affected_count), 0) AS total_affected
            FROM states s
            LEFT JOIN disasters d ON d.state_id = s.state_id
            GROUP BY s.state_id
            ORDER BY total_affected DESC, s.baseline_risk_index DESC
            """
        ).fetchall()
        low_stock = conn.execute(
            """
            SELECT item_name, depot_city, quantity_available, reorder_threshold, unit
            FROM resources
            WHERE quantity_available < reorder_threshold
            ORDER BY (quantity_available * 1.0 / reorder_threshold) ASC
            """
        ).fetchall()
    return jsonify({
        "state_risk": [dict(r) for r in by_state],
        "low_stock_resources": [dict(r) for r in low_stock],
    })


if __name__ == "__main__":
    init_database()
    port = int(os.environ.get("PORT", "5000"))
    app.run(debug=False, host="127.0.0.1", port=port)
`;

const ANALYTICS_PY = `"""
AapdaSetu — Offline Python Risk & Resource Gap Analytics Script
----------------------------------------------------------------
Reads the SQLite database created by app.py (or seeds it automatically)
and prints state-level severity scores, camp utilization, and supply gaps.
"""
from __future__ import annotations

import sqlite3
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent
DB_PATH = BASE_DIR / "aapdasetu.sqlite"


def ensure_db() -> sqlite3.Connection:
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    tables = {r[0] for r in conn.execute("SELECT name FROM sqlite_master WHERE type='table'")}
    if "disasters" not in tables:
        conn.executescript((BASE_DIR / "schema.sql").read_text(encoding="utf-8"))
        conn.executescript((BASE_DIR / "seed.sql").read_text(encoding="utf-8"))
        conn.commit()
    return conn


def run_report() -> None:
    with ensure_db() as conn:
        print("\\n=== AAPDASETU DISASTER ANALYTICS REPORT ===")

        print("\\n1. State Composite Risk Index")
        print(f"{'State':<20} {'Zone':<9} {'Incidents':>9} {'Affected':>12} {'Score':>8}")
        print("-" * 64)
        rows = conn.execute(
            """
            SELECT
              s.name,
              s.seismic_zone,
              COUNT(d.disaster_id) AS incidents,
              COALESCE(SUM(CASE WHEN d.status != 'Resolved' THEN d.affected_count ELSE 0 END), 0) AS affected,
              ROUND(
                s.baseline_risk_index +
                COALESCE(SUM(CASE d.severity
                  WHEN 'Critical' THEN 3.5
                  WHEN 'High' THEN 2.0
                  WHEN 'Moderate' THEN 1.0
                  ELSE 0.3 END), 0), 2
              ) AS composite_score
            FROM states s
            LEFT JOIN disasters d ON d.state_id = s.state_id
            GROUP BY s.state_id
            ORDER BY composite_score DESC
            LIMIT 10
            """
        ).fetchall()
        for r in rows:
            print(f"{r['name']:<20} {r['seismic_zone']:<9} {r['incidents']:>9} {r['affected']:>12,} {r['composite_score']:>8.2f}")

        print("\\n2. Relief Camp Utilization (> 70%)")
        camps = conn.execute(
            """
            SELECT name, capacity, current_occupancy,
                   ROUND(current_occupancy * 100.0 / capacity, 1) AS pct
            FROM relief_camps
            WHERE (current_occupancy * 1.0 / capacity) >= 0.70
            ORDER BY pct DESC
            """
        ).fetchall()
        for c in camps:
            print(f" - {c['name']}: {c['current_occupancy']:,}/{c['capacity']:,} ({c['pct']}%)")

        print("\\n3. Low-Stock Depot Resources")
        low = conn.execute(
            """
            SELECT item_name, depot_city, quantity_available, reorder_threshold, unit
            FROM resources
            WHERE quantity_available < reorder_threshold
            ORDER BY quantity_available ASC
            """
        ).fetchall()
        if not low:
            print(" - All depots meet reorder thresholds.")
        for item in low:
            gap = item["reorder_threshold"] - item["quantity_available"]
            print(f" - {item['item_name']} ({item['depot_city']}): {item['quantity_available']} {item['unit']} (shortfall: {gap})")


if __name__ == "__main__":
    run_report()
`;

const INDEX_HTML = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>AapdaSetu — Python &amp; SQLite Companion</title>
    <style>
      body { font-family: system-ui, sans-serif; background: #0b111a; color: #f1f5f9; margin: 0; padding: 32px; }
      h1 { margin: 0 0 8px; }
      .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 12px; margin: 20px 0 28px; }
      .card { background: #131c2a; border: 1px solid rgba(148,163,184,0.16); padding: 16px; border-radius: 8px; }
      .val { font-size: 26px; font-weight: 700; margin-top: 6px; font-variant-numeric: tabular-nums; }
      table { width: 100%; border-collapse: collapse; background: #131c2a; border: 1px solid rgba(148,163,184,0.16); }
      th, td { text-align: left; padding: 10px 12px; border-bottom: 1px solid rgba(148,163,184,0.1); font-size: 14px; }
      th { color: #94a3b8; font-weight: 600; }
    </style>
  </head>
  <body>
    <h1>AapdaSetu (Flask + SQLite3)</h1>
    <p style="color:#94a3b8;">Standalone Python companion reading the exported SQLite disaster management database.</p>
    <div class="grid">
      <div class="card"><div>Active Incidents</div><div class="val">{{ summary.active_incidents }}</div></div>
      <div class="card"><div>People Affected</div><div class="val">{{ "{:,}".format(summary.total_affected) }}</div></div>
      <div class="card"><div>Deployed NDRF Units</div><div class="val">{{ summary.deployed_teams }}</div></div>
      <div class="card"><div>Camp Occupancy</div><div class="val">{{ "{:,}".format(summary.camp_occupancy) }}</div></div>
    </div>
    <table>
      <thead>
        <tr><th>Incident</th><th>Type</th><th>Severity</th><th>Status</th><th>State</th><th>Affected</th></tr>
      </thead>
      <tbody>
        {% for row in incidents %}
        <tr>
          <td>{{ row.title }}</td>
          <td>{{ row.disaster_type }}</td>
          <td>{{ row.severity }}</td>
          <td>{{ row.status }}</td>
          <td>{{ row.state_name }}</td>
          <td>{{ "{:,}".format(row.affected_count) }}</td>
        </tr>
        {% endfor %}
      </tbody>
    </table>
  </body>
</html>
`;

const REQUIREMENTS_TXT = `Flask>=3.0.0\n`;

const README_MD = `# AapdaSetu — Python & SQLite Project Bundle

This bundle contains a standalone **Python (Flask + sqlite3)** backend and analytics package synced directly with the live AapdaSetu SQLite schema and data.

## Contents

- \`schema.sql\` — Normalized 3NF SQLite relational schema with foreign keys and indexes.
- \`seed.sql\` — Current snapshot of Indian states, disasters, NDRF teams, camps, resources, deployments, and alerts.
- \`app.py\` — Flask web server & REST API (\`/api/disasters\`, \`/api/analytics\`).
- \`analytics.py\` — Standalone CLI script computing state composite risk scores, camp utilization, and low-stock shortfalls.
- \`templates/index.html\` — Clean Jinja2 operational dashboard view.
- \`requirements.txt\` — Python dependency list.

## Quick Start

\`\`\`bash
python -m venv .venv
source .venv/bin/activate   # Windows: .venv\\Scripts\\activate
pip install -r requirements.txt

# Print CLI risk & resource gap analytics report
python analytics.py

# Launch Flask web app & REST API on http://127.0.0.1:5000
python app.py
\`\`\`
`;

export function buildPythonBundleFiles(db: Database): BundleFile[] {
  return [
    {
      path: 'schema.sql',
      language: 'sql',
      description: '3NF relational SQLite schema with foreign keys, CHECK constraints, and indexes.',
      content: SCHEMA_SQL,
    },
    {
      path: 'seed.sql',
      language: 'sql',
      description: 'Live SQL INSERT dump exported from your current AapdaSetu database.',
      content: generateSeedSql(db),
    },
    {
      path: 'app.py',
      language: 'python',
      description: 'Standalone Flask + sqlite3 REST API and dashboard server.',
      content: APP_PY,
    },
    {
      path: 'analytics.py',
      language: 'python',
      description: 'CLI risk scoring, camp capacity, and depot shortfall analytics script.',
      content: ANALYTICS_PY,
    },
    {
      path: 'templates/index.html',
      language: 'html',
      description: 'Jinja2 operational overview template rendered by app.py.',
      content: INDEX_HTML,
    },
    {
      path: 'requirements.txt',
      language: 'text',
      description: 'Python package requirements.',
      content: REQUIREMENTS_TXT,
    },
    {
      path: 'README.md',
      language: 'markdown',
      description: 'Local setup and execution instructions.',
      content: README_MD,
    },
  ];
}

export async function buildPythonBundleZip(db: Database): Promise<Buffer> {
  const zip = new JSZip();
  const root = zip.folder('aapdasetu-python-sqlite');
  for (const file of buildPythonBundleFiles(db)) {
    root?.file(file.path, file.content);
  }
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}
