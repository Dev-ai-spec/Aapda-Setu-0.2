"""
Aapada Setu — ReportLab Disaster Situation Report Generator (Python 3).

Usage:
    python3 server/reportlab_situation_report.py <input_json_path> <output_pdf_path>

Generates a clean, print-ready A4 PDF situation report using ReportLab
containing executive KPIs, active incidents, relief camp occupancy,
NDRF battalion readiness, and low-stock depot alerts.
"""

from __future__ import annotations

import json
import sys
from datetime import datetime, timezone
from pathlib import Path

from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import mm
from reportlab.platypus import (
    HRFlowable,
    Paragraph,
    SimpleDocTemplate,
    Spacer,
    Table,
    TableStyle,
)

TEAL = colors.HexColor("#0F766E")
SLATE = colors.HexColor("#0F172A")
MUTED = colors.HexColor("#475569")
AMBER = colors.HexColor("#D97706")
RED = colors.HexColor("#DC2626")
BORDER = colors.HexColor("#CBD5E1")
SURFACE = colors.HexColor("#F4F6F8")


def build_pdf(payload: dict, output_path: Path) -> None:
    doc = SimpleDocTemplate(
        str(output_path),
        pagesize=A4,
        leftMargin=16 * mm,
        rightMargin=16 * mm,
        topMargin=16 * mm,
        bottomMargin=16 * mm,
        title="Aapada Setu Disaster Situation Report",
    )

    styles = getSampleStyleSheet()
    title_style = ParagraphStyle(
        "TitleStyle",
        parent=styles["Heading1"],
        fontSize=19,
        textColor=SLATE,
        spaceAfter=2,
    )
    sub_style = ParagraphStyle(
        "SubStyle",
        parent=styles["Normal"],
        fontSize=9,
        textColor=MUTED,
        spaceAfter=8,
    )
    section_style = ParagraphStyle(
        "SectionStyle",
        parent=styles["Heading2"],
        fontSize=12,
        textColor=TEAL,
        spaceBefore=12,
        spaceAfter=5,
    )

    generated_at = payload.get("generated_at") or datetime.now(timezone.utc).strftime(
        "%Y-%m-%d %H:%M UTC"
    )
    summary = payload.get("summary", {})
    disasters = payload.get("disasters", [])
    camps = payload.get("camps", [])
    teams = payload.get("teams", [])
    resources = payload.get("resources", [])

    story = [
        Paragraph("Aapada Setu — Disaster Situation Report", title_style),
        Paragraph(
            f"All-India Public Relief &amp; Spatial Command Summary • Generated {generated_at}",
            sub_style,
        ),
        HRFlowable(width="100%", thickness=2, color=TEAL, spaceAfter=10),
    ]

    # Executive KPIs
    kpi_data = [
        [
            "Active Incidents",
            "Critical Alerts",
            "Total Affected",
            "Shelter Occupancy",
            "NDRF Deployed",
            "Low-Stock Depots",
        ],
        [
            str(summary.get("active_incidents", 0)),
            str(summary.get("critical_incidents", 0)),
            f"{int(summary.get('total_affected', 0)):,}",
            f"{summary.get('occupancy_pct', 0)}%",
            f"{summary.get('deployed_teams', 0)}/{summary.get('total_teams', 0)}",
            str(summary.get("low_stock_items", 0)),
        ],
    ]
    kpi_table = Table(kpi_data, colWidths=[29.6 * mm] * 6)
    kpi_table.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, 0), SLATE),
                ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
                ("BACKGROUND", (0, 1), (-1, 1), SURFACE),
                ("TEXTCOLOR", (0, 1), (-1, 1), SLATE),
                ("ALIGN", (0, 0), (-1, -1), "CENTER"),
                ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
                ("FONTSIZE", (0, 0), (-1, 0), 7.5),
                ("FONTNAME", (0, 1), (-1, 1), "Helvetica-Bold"),
                ("FONTSIZE", (0, 1), (-1, 1), 11),
                ("TOPPADDING", (0, 0), (-1, -1), 6),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 6),
                ("GRID", (0, 0), (-1, -1), 0.5, BORDER),
            ]
        )
    )
    story.append(kpi_table)

    # 1. Active Incidents
    story.append(Paragraph("1. Active Disaster Incidents", section_style))
    inc_rows = [["Incident", "State", "Type", "Severity", "Status", "Affected"]]
    for d in disasters[:14]:
        inc_rows.append(
            [
                str(d.get("title", ""))[:36],
                str(d.get("state_name", "")),
                str(d.get("disaster_type", "")),
                str(d.get("severity", "")),
                str(d.get("status", "")),
                f"{int(d.get('affected_count', 0)):,}",
            ]
        )
    inc_tbl = Table(inc_rows, colWidths=[56 * mm, 28 * mm, 24 * mm, 22 * mm, 24 * mm, 24 * mm])
    inc_tbl.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, 0), TEAL),
                ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
                ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
                ("FONTSIZE", (0, 0), (-1, -1), 7.5),
                ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, SURFACE]),
                ("GRID", (0, 0), (-1, -1), 0.4, BORDER),
                ("ALIGN", (5, 0), (5, -1), "RIGHT"),
                ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
                ("TOPPADDING", (0, 0), (-1, -1), 4),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
            ]
        )
    )
    story.append(inc_tbl)

    # 2. Relief Camps
    story.append(Paragraph("2. Relief Camp Occupancy &amp; Contact", section_style))
    camp_rows = [["Shelter Name", "State", "Occupied / Cap.", "Util %", "Coordinator", "Phone"]]
    for c in camps[:14]:
        cap = max(1, int(c.get("capacity", 1)))
        occ = int(c.get("current_occupancy", 0))
        pct = round((occ / cap) * 100)
        camp_rows.append(
            [
                str(c.get("name", ""))[:32],
                str(c.get("state_name", "")),
                f"{occ:,} / {cap:,}",
                f"{pct}%",
                str(c.get("coordinator_name", ""))[:20],
                str(c.get("contact_phone", "")),
            ]
        )
    camp_tbl = Table(camp_rows, colWidths=[50 * mm, 26 * mm, 26 * mm, 16 * mm, 32 * mm, 28 * mm])
    camp_tbl.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, 0), SLATE),
                ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
                ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
                ("FONTSIZE", (0, 0), (-1, -1), 7.5),
                ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, SURFACE]),
                ("GRID", (0, 0), (-1, -1), 0.4, BORDER),
                ("ALIGN", (2, 0), (3, -1), "RIGHT"),
                ("TOPPADDING", (0, 0), (-1, -1), 4),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
            ]
        )
    )
    story.append(camp_tbl)

    # 3. NDRF Battalions
    story.append(Paragraph("3. NDRF Battalion Readiness", section_style))
    ndrf_rows = [["Battalion", "Base City", "Specialty", "Personnel", "Status"]]
    for t in teams[:12]:
        ndrf_rows.append(
            [
                str(t.get("battalion_code", "")),
                f"{t.get('base_city', '')}, {t.get('state_name', '')}",
                str(t.get("specialty", "")),
                str(t.get("personnel_count", 0)),
                str(t.get("availability", "")),
            ]
        )
    ndrf_tbl = Table(ndrf_rows, colWidths=[28 * mm, 44 * mm, 52 * mm, 24 * mm, 30 * mm])
    ndrf_tbl.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, 0), TEAL),
                ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
                ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
                ("FONTSIZE", (0, 0), (-1, -1), 7.5),
                ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, SURFACE]),
                ("GRID", (0, 0), (-1, -1), 0.4, BORDER),
                ("ALIGN", (3, 0), (3, -1), "RIGHT"),
                ("TOPPADDING", (0, 0), (-1, -1), 4),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
            ]
        )
    )
    story.append(ndrf_tbl)

    # 4. Critical Stock Alerts
    story.append(Paragraph("4. Relief Depot Inventory &amp; Reorder Alerts", section_style))
    res_rows = [["Item", "Depot", "Available", "Threshold", "Health"]]
    for r in resources[:14]:
        avail = int(r.get("quantity_available", 0))
        thr = int(r.get("reorder_threshold", 0))
        health = "REORDER" if avail < thr else "NOMINAL"
        res_rows.append(
            [
                str(r.get("item_name", ""))[:36],
                f"{r.get('depot_city', '')}, {r.get('state_name', '')}",
                f"{avail:,} {r.get('unit', '')}",
                f"{thr:,}",
                health,
            ]
        )
    res_tbl = Table(res_rows, colWidths=[56 * mm, 44 * mm, 30 * mm, 24 * mm, 24 * mm])
    res_tbl.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, 0), SLATE),
                ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
                ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
                ("FONTSIZE", (0, 0), (-1, -1), 7.5),
                ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, SURFACE]),
                ("GRID", (0, 0), (-1, -1), 0.4, BORDER),
                ("ALIGN", (2, 0), (3, -1), "RIGHT"),
                ("TOPPADDING", (0, 0), (-1, -1), 4),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
            ]
        )
    )
    story.append(res_tbl)

    story.append(Spacer(1, 10))
    story.append(
        Paragraph(
            "Emergency Helplines: 112 (National Emergency) • 1070 (State Relief) • 1077 (District Control Room) • 108 (Ambulance)",
            sub_style,
        )
    )

    doc.build(story)


def main() -> int:
    if len(sys.argv) != 3:
        sys.stderr.write("Usage: reportlab_situation_report.py <input.json> <output.pdf>\n")
        return 1
    input_path = Path(sys.argv[1])
    output_path = Path(sys.argv[2])
    payload = json.loads(input_path.read_text(encoding="utf-8"))
    build_pdf(payload, output_path)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
