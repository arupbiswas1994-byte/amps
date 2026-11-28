#!/usr/bin/env python3
# SPDX-License-Identifier: MIT
"""Build the synthetic "Demo Industries" O&M manuals for the neutral demo.

Writes small PDFs to backend/app/demo/manuals/. Every page is generated here
from the generic text below: the makes are the demo's fictitious vendors
(Kestrel Switchgear, Ascendo, Ironbark Gensets, Steadycell). Nothing is taken
from a real vendor document or a real site. backend/seed_docs.py registers
these files as uploaded manuals on the demo database.

Needs reportlab (dev only, not a runtime dependency).
Run from the repo root:  python3 scripts/make_demo_manuals.py
"""
from pathlib import Path
from xml.sax.saxutils import escape

from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import mm
from reportlab.platypus import (PageBreak, Paragraph, SimpleDocTemplate, Spacer, Table,
                                TableStyle)

OUT = Path(__file__).resolve().parent.parent / "backend" / "app" / "demo" / "manuals"
ORG = "Demo Industries"

# file, title, make, doc no, issue, chapters [(heading, [paragraphs]|table rows)]
MANUALS = [
    ("ht-vcb-om-manual.pdf", "HT VCB operation & maintenance manual", "Kestrel Switchgear", "KS-VCB-OM-33", "Issue 3 · 2024",
     [("1. Safety", ["Work on a VCB panel only under a permit to work, with the breaker racked out, earthed and locked off (LOTO).",
                     "Wear arc-rated PPE, insulating gloves and a face shield when racking. Never defeat a mechanical interlock.",
                     "Discharge the closing spring before any work on the operating mechanism."]),
      ("2. Racking in and out", ["The truck has three positions: SERVICE, TEST and ISOLATED. Rack only with the breaker OPEN.",
                                 "Insert the racking handle, turn until the position indicator reads the next position and the handle frees.",
                                 "Confirm the shutters close over the spouts when the truck leaves SERVICE."]),
      ("3. Maintenance schedule", [["Activity", "Interval", "Limit / note"],
                                   ["Visual inspection, counter reading", "Quarterly", "Record operations count"],
                                   ["Contact resistance (micro-ohm)", "Yearly", "max 45 micro-ohm per pole"],
                                   ["Insulation resistance, 5 kV", "Yearly", "min 1000 megohm"],
                                   ["Vacuum integrity (HV withstand)", "5-Yearly", "No breakdown at 70 kV, 1 min"],
                                   ["Mechanism lubrication", "Yearly", "Grease grade per section 5"]]),
      ("4. Troubleshooting", [["Symptom", "Check first"],
                              ["Fails to close", "Spring charged? Closing coil continuity, anti-pumping relay, interlock"],
                              ["Fails to trip", "Trip coil supply, trip circuit supervision, shunt release linkage"],
                              ["Spring does not charge", "Motor supply MCB, limit switch, motor brushes"]])]),
    ("escalator-oem-service-manual.pdf", "Escalator OEM service manual", "Ascendo", "AS-ESC-SM-12", "Issue 2 · 2024",
     [("1. Safety", ["Barricade both landings before opening any floor plate. Switch to INSPECTION mode, isolate and lock the main switch.",
                     "Never ride the steps with plates removed. Two persons are required for step-chain work."]),
      ("2. Step chain inspection", ["Measure chain elongation over 10 pitches with the chain under tension; compare with the new-chain length.",
                                    "Replace the chain when elongation reaches 1.5 % or rollers are flat-spotted or cracked.",
                                    "Check chain tension at the tension carriage; the spring length must lie within the marks."]),
      ("3. Maintenance schedule", [["Activity", "Interval", "Limit / note"],
                                   ["Safety switch function test (all)", "Monthly", "Each switch stops the unit"],
                                   ["Step chain elongation", "Half-yearly", "Replace at 1.5 %"],
                                   ["Handrail tension and speed", "Monthly", "Handrail speed within 0–2 % of steps"],
                                   ["Brake torque / stopping distance", "Half-yearly", "0.2–1.0 m at nominal speed"]]),
      ("4. Troubleshooting", [["Symptom", "Check first"],
                              ["Stops: step sag switch", "Step rollers, step chain wear, sag switch alignment"],
                              ["Stops: handrail speed", "Handrail drive belt, pressure rollers, speed sensor"],
                              ["Noise at upper landing", "Drive chain lubrication, sprocket teeth wear"]])]),
    ("dg-set-om-manual.pdf", "DG set O&M manual", "Ironbark Gensets", "IG-DG-OM-250", "Issue 4 · 2023",
     [("1. Safety", ["Keep the enclosure ventilated; never run the set with doors held open in a closed room.",
                     "Set the controller to OFF and remove the start-battery negative before working on the engine."]),
      ("2. Weekly run", ["Check fuel, lube oil and coolant levels before cranking. Run on load for at least 15 minutes.",
                         "Record voltage, frequency, oil pressure, coolant temperature and battery voltage while running.",
                         "Let the set cool down off load for 3–5 minutes before stopping."]),
      ("3. Maintenance schedule", [["Activity", "Interval", "Limit / note"],
                                   ["Weekly run on load", "Weekly", "15 min minimum, record readings"],
                                   ["Lube oil and filter change", "250 h or yearly", "Grade per section 6"],
                                   ["Air filter", "Half-yearly", "Replace if restriction indicator red"],
                                   ["Coolant test", "Yearly", "Freeze point and inhibitor"]]),
      ("4. Troubleshooting", [["Symptom", "Check first"],
                              ["Fails to crank", "Start battery voltage, starter relay, emergency stop reset"],
                              ["Cranks, no start", "Fuel level, fuel solenoid, air in fuel lines"],
                              ["Low oil pressure trip", "Oil level, pressure sender, filter"]])]),
    ("battery-bank-om-manual.pdf", "Battery bank O&M manual", "Steadycell", "SC-BAT-OM-110", "Issue 1 · 2025",
     [("1. Safety", ["Batteries give off hydrogen on charge: no flame or sparks, keep the room ventilated.",
                     "Wear goggles, an apron and acid-resistant gloves. Keep an eyewash and neutraliser at hand.",
                     "Use insulated tools; never lay tools on the cells."]),
      ("2. Electrolyte top-up", ["Top up only with distilled or de-mineralised water, never acid, to the MAX mark.",
                                 "Top up after an equalising charge, not before, so the level does not overflow.",
                                 "Record specific gravity and level of the pilot cells before and after."]),
      ("3. Maintenance schedule", [["Activity", "Interval", "Limit / note"],
                                   ["Float voltage, pilot cell SG", "Monthly", "2.23–2.27 V/cell · SG 1.200–1.220"],
                                   ["Electrolyte level, top-up", "Monthly", "Between MIN and MAX"],
                                   ["Terminal torque, petroleum jelly", "Half-yearly", "Per the torque table"],
                                   ["Capacity discharge test", "Yearly", "80 % of rated capacity, minimum"]]),
      ("4. Troubleshooting", [["Symptom", "Check first"],
                              ["Low cell voltage", "Cell SG, connector resistance, charger float setting"],
                              ["High water use", "Charger boost timer stuck, high room temperature"]])]),
]


def build(path: Path, title, make, doc_no, issue, chapters):
    ss = getSampleStyleSheet()
    h = ParagraphStyle("h", parent=ss["Heading2"], textColor=colors.HexColor("#1d3a5c"), spaceBefore=10)
    body = ParagraphStyle("b", parent=ss["BodyText"], fontSize=10, leading=14)
    doc = SimpleDocTemplate(str(path), pagesize=A4, title=title, author=f"{make} (fictitious demo vendor)",
                            subject=f"{ORG} demo manual", leftMargin=20 * mm, rightMargin=20 * mm,
                            topMargin=20 * mm, bottomMargin=18 * mm, invariant=1)

    def foot(c, d):
        c.saveState()
        c.setFont("Helvetica", 8)
        c.setFillColor(colors.grey)
        c.drawString(20 * mm, 10 * mm, f"{make} · {doc_no} · {issue} · SAMPLE DOCUMENT for the {ORG} demo, not a real manual")
        c.drawRightString(A4[0] - 20 * mm, 10 * mm, f"Page {d.page}")
        c.restoreState()

    story = [Spacer(1, 50 * mm),
             Paragraph(f"<font size=11 color='#5b6270'>{make.upper()}</font>", body), Spacer(1, 4 * mm),
             Paragraph(f"<font size=24><b>{escape(title)}</b></font>", ParagraphStyle("t", parent=body, leading=30)),
             Spacer(1, 8 * mm), Paragraph(f"Document {doc_no} · {issue}", body),
             Paragraph(f"Prepared for {ORG} (synthetic demo data)", body), Spacer(1, 30 * mm),
             Paragraph("Contents", h)] + [Paragraph(escape(c[0]), body) for c in chapters] + [PageBreak()]
    for head, content in chapters:
        story.append(Paragraph(escape(head), h))
        if content and isinstance(content[0], list):
            t = Table(content, repeatRows=1, hAlign="LEFT",
                      colWidths=[70 * mm, 35 * mm, 65 * mm] if len(content[0]) == 3 else [55 * mm, 115 * mm])
            t.setStyle(TableStyle([("FONT", (0, 0), (-1, -1), "Helvetica", 9),
                                   ("FONT", (0, 0), (-1, 0), "Helvetica-Bold", 9),
                                   ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#e8edf3")),
                                   ("GRID", (0, 0), (-1, -1), 0.5, colors.HexColor("#9aa1ad")),
                                   ("VALIGN", (0, 0), (-1, -1), "TOP")]))
            story.append(t)
        else:
            story += [Paragraph(escape(p), body) for p in content]
    doc.build(story, onFirstPage=foot, onLaterPages=foot)


if __name__ == "__main__":
    OUT.mkdir(parents=True, exist_ok=True)
    for f, *rest in MANUALS:
        build(OUT / f, *rest)
        print(f"{f}: {(OUT / f).stat().st_size} bytes")
