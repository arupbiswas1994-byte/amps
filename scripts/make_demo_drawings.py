#!/usr/bin/env python3
# SPDX-License-Identifier: MIT
"""Build the synthetic "Demo Industries" drawing register for the neutral demo.

Writes backend/app/demo/drawings_demo.json and one SVG sheet per drawing under
backend/app/demo/drawings/. Every sheet is generated here: a single-line
diagram, a P&ID, a hydraulic circuit, a wiring schematic or a manual cover.
Nothing comes from a real site. The API uses this register only when the
operator's real register (app/data/drawings.json) is absent.

Run from the repo root:  python3 scripts/make_demo_drawings.py
"""
import json
from pathlib import Path

OUT = Path(__file__).resolve().parent.parent / "backend" / "app" / "demo"
ORG = "Demo Industries"

# id, sn, kind, system, cls, location, dtype, stage, date, latest, superseded, title, sheet, match, remarks
REG = [
    ("demo-cwd-wes-rss-sld-ab", 1, "drawing", "Power distribution", "DC Breaker Panel", "Westgate", "Single line diagram", "As Built", "2025-03-14", True, False,
     "Westgate receiving substation · 33 kV / DC single line diagram", "sld", ["CWD-WES-DCB-*", "CWD-WES-RTR-*", "CWD-WES-REC-*", "CWD-WES-ATR-*"], ""),
    ("demo-cwd-wes-rss-sld-r1", 2, "drawing", "Power distribution", "DC Breaker Panel", "Westgate", "Single line diagram", "R1 review", "2024-08-02", False, True,
     "Westgate receiving substation · 33 kV / DC single line diagram", "sld", ["CWD-WES-DCB-*", "CWD-WES-RTR-*", "CWD-WES-REC-*", "CWD-WES-ATR-*"], "Superseded by the As Built issue"),
    ("demo-cwd-dcb-wiring-01", 3, "drawing", "Power distribution", "DC Breaker Panel", "ALL", "Wiring schematic", "As Built", "2025-03-14", True, False,
     "DC breaker panel · control and trip circuit schematic", "wiring", ["CWD-*-DCB-*"], ""),
    ("demo-cwd-esc-om-manual", 4, "manual", "Vertical transport", "Escalator", "ALL", "O&M manual", "Issue 2", "2024-11-20", True, False,
     "Escalator · operation and maintenance manual", "manual", ["CWD-*-ESC-*"], "Chapters: safety, daily checks, step chain, handrail drive, faults"),
    ("demo-cwd-lift-ctrl-01", 5, "drawing", "Vertical transport", "Lift", "ALL", "Wiring schematic", "As Built", "2025-01-09", True, False,
     "Passenger lift · controller and landing door interlock schematic", "wiring", ["CWD-*-LFT-*"], ""),
    ("demo-cwd-ahu-cw-01", 6, "drawing", "HVAC", "AHU", "ALL", "P&ID", "As Built", "2024-12-05", True, False,
     "Air handling unit · chilled water and damper control P&ID", "pid", ["CWD-*-AHU-*"], ""),
    ("demo-cwd-dw-eot-ga-01", 7, "drawing", "Depot plant", "EOT Crane", "Depot Workshop", "General arrangement", "As Built", "2025-02-18", True, False,
     "Depot workshop EOT crane · electrical general arrangement", "wiring", ["CWD-DW-CRN-*"], ""),
    ("demo-egs-132kv-sld-ab", 8, "drawing", "HV switchyard", "132kV Circuit Breaker", "ALL", "Single line diagram", "As Built", "2025-05-30", True, False,
     "132 kV / 33 kV substation · overall single line diagram", "sld", ["EGS-*-CB1-*", "EGS-*-ISO-*", "EGS-*-PTR-*", "EGS-*-LA-*", "EGS-*-CTP-*"], ""),
    ("demo-egs-cb-vcb-prot-ab", 9, "drawing", "MV switchgear", "33kV VCB", "Control Building", "Protection schematic", "As Built", "2025-05-30", True, False,
     "Control building 33 kV VCB · protection and interlock schematic", "wiring", ["EGS-CB-VCB-*", "EGS-CB-RLY-*"], ""),
    ("demo-egs-cb-vcb-prot-r2", 10, "drawing", "MV switchgear", "33kV VCB", "Control Building", "Protection schematic", "R2 review", "2024-10-11", False, True,
     "Control building 33 kV VCB · protection and interlock schematic", "wiring", ["EGS-CB-VCB-*", "EGS-CB-RLY-*"], "Superseded by the As Built issue"),
    ("demo-egs-dc-dist-01", 11, "drawing", "Auxiliary supply", "Battery Bank", "ALL", "Single line diagram", "As Built", "2025-04-22", True, False,
     "110 V DC battery, charger and distribution · single line diagram", "sld", ["EGS-*-BAT-*", "EGS-*-BCH-*"], ""),
    ("demo-egs-relay-om-manual", 12, "manual", "Protection", "Relay Panel", "ALL", "O&M manual", "Issue 1", "2024-09-03", True, False,
     "Numerical relay panel · operation and maintenance manual", "manual", ["EGS-*-RLY-*"], "Chapters: settings, testing, event records, fault codes"),
    ("demo-cwt-bs-pid-ab", 13, "drawing", "Pumping", "Clear Water Pump", "Booster Station", "P&ID", "As Built", "2025-06-12", True, False,
     "Booster station · pumping and valve P&ID", "pid", ["CWT-BS-CWP-*", "CWT-BS-RWP-*", "CWT-BS-VAC-*", "CWT-BS-FLM-*", "CWT-BS-LVL-*"], ""),
    ("demo-cwt-bs-pid-r1", 14, "drawing", "Pumping", "Clear Water Pump", "Booster Station", "P&ID", "R1 review", "2024-12-19", False, True,
     "Booster station · pumping and valve P&ID", "pid", ["CWT-BS-CWP-*", "CWT-BS-RWP-*", "CWT-BS-VAC-*", "CWT-BS-FLM-*", "CWT-BS-LVL-*"], "Superseded by the As Built issue"),
    ("demo-cwt-cwp-om-manual", 15, "manual", "Pumping", "Clear Water Pump", "ALL", "O&M manual", "Issue 3", "2025-01-27", True, False,
     "Clear water pump set · operation and maintenance manual", "manual", ["CWT-*-CWP-*", "CWT-*-RWP-*"], "Chapters: start-up, mechanical seal, bearings, alignment, faults"),
    ("demo-cwt-mcc-wiring-01", 16, "drawing", "Electrical", "MCC Panel", "ALL", "Wiring schematic", "As Built", "2025-02-07", True, False,
     "MCC panel · DOL and star-delta motor starter schematic", "wiring", ["CWT-*-MCC-*", "CWT-*-MTR-*", "CWT-*-VFD-*"], ""),
    ("demo-cwt-chl-dosing-01", 17, "drawing", "Treatment", "Chlorinator", "ALL", "P&ID", "As Built", "2025-03-03", True, False,
     "Chlorination and chemical dosing scheme", "pid", ["CWT-*-CHL-*", "CWT-*-DOS-*"], ""),
    ("demo-bsr-cb-hpp-ckt-ab", 18, "drawing", "Hydraulics", "Hydraulic Power Pack", "Cooling Bed", "Hydraulic circuit", "As Built", "2025-07-01", True, False,
     "Cooling bed hydraulic power pack · circuit diagram", "hyd", ["BSR-CB-HPP-*"], ""),
    ("demo-bsr-cb-hpp-ckt-r1", 19, "drawing", "Hydraulics", "Hydraulic Power Pack", "Cooling Bed", "Hydraulic circuit", "R1 review", "2025-01-15", False, True,
     "Cooling bed hydraulic power pack · circuit diagram", "hyd", ["BSR-CB-HPP-*"], "Superseded by the As Built issue"),
    ("demo-bsr-gbx-om-manual", 20, "manual", "Mill drives", "Gearbox", "ALL", "O&M manual", "Issue 2", "2024-10-28", True, False,
     "Mill gearbox · operation and maintenance manual", "manual", ["BSR-*-GBX-*"], "Chapters: lubrication, oil analysis, backlash, bearings, faults"),
    ("demo-bsr-crn-elec-ga-01", 21, "drawing", "Material handling", "Overhead Crane", "ALL", "General arrangement", "As Built", "2025-04-09", True, False,
     "Overhead crane · electrical general arrangement and limit switches", "wiring", ["BSR-*-CRN-*"], ""),
]

W, H = 1188, 840
INK, MUT, LINE = "#1f2937", "#6b7280", "#9ca3af"


def frame(body: str, d: dict) -> str:
    """A3 sheet: border, zone ticks, title block with the drawing's metadata."""
    tb_x, tb_y = W - 430, H - 150
    rows = [("Title", d["title"][:62]), ("Drawing no.", d["id"].upper()), ("Stage", f'{d["stage"]} · {d["date"]}'),
            ("Station", "All stations" if d["location"] == "ALL" else d["location"]), ("System", f'{d["system"]} · {d["cls"]}')]
    tb = "".join(f'<text x="{tb_x + 12}" y="{tb_y + 46 + i * 19}" font-size="11" fill="{MUT}">{k}</text>'
                 f'<text x="{tb_x + 96}" y="{tb_y + 46 + i * 19}" font-size="11" fill="{INK}">{esc(v)}</text>' for i, (k, v) in enumerate(rows))
    ticks = "".join(f'<text x="{20 + i * (W - 40) / 8 + (W - 40) / 16}" y="17" font-size="10" fill="{MUT}" text-anchor="middle">{i + 1}</text>' for i in range(8))
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {H}" width="{W}" height="{H}" font-family="Helvetica, Arial, sans-serif">'
            f'<rect width="{W}" height="{H}" fill="#fff"/>'
            f'<rect x="20" y="24" width="{W - 40}" height="{H - 44}" fill="none" stroke="{INK}" stroke-width="1.5"/>{ticks}'
            f'<g stroke="{INK}" stroke-width="1.6" fill="none">{body}</g>'
            f'<rect x="{tb_x}" y="{tb_y}" width="410" height="130" fill="#fff" stroke="{INK}" stroke-width="1.2"/>'
            f'<text x="{tb_x + 12}" y="{tb_y + 22}" font-size="14" font-weight="700" fill="{INK}">{ORG}</text>'
            f'<text x="{tb_x + 398}" y="{tb_y + 22}" font-size="10" fill="{MUT}" text-anchor="end">Synthetic demo sheet · not for construction</text>{tb}'
            f'</svg>')


def esc(s: str) -> str:
    return s.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")


def label(x, y, t, size=12, anchor="middle"):
    return f'<text x="{x}" y="{y}" font-size="{size}" fill="{INK}" stroke="none" text-anchor="{anchor}">{esc(t)}</text>'


def sld(d):
    b = [f'<line x1="140" y1="150" x2="1040" y2="150" stroke-width="5"/>', label(150, 138, "Incoming bus", 12, "start")]
    for i in range(5):
        x = 220 + i * 190
        b += [f'<line x1="{x}" y1="150" x2="{x}" y2="215"/>', f'<rect x="{x - 16}" y="215" width="32" height="32"/>',
              f'<line x1="{x - 11}" y1="220" x2="{x + 11}" y2="242"/>', f'<line x1="{x}" y1="247" x2="{x}" y2="300"/>',
              f'<circle cx="{x}" cy="322" r="22"/><circle cx="{x}" cy="352" r="22"/>', f'<line x1="{x}" y1="374" x2="{x}" y2="440"/>',
              label(x, 205 - 0, f"Q{i + 1}", 11), label(x + 30, 340, f"T{i + 1}", 11, "start")]
    b += [f'<line x1="140" y1="440" x2="1040" y2="440" stroke-width="5"/>', label(150, 465, "Outgoing bus", 12, "start")]
    for i in range(4):
        x = 300 + i * 190
        b += [f'<line x1="{x}" y1="440" x2="{x}" y2="520"/>', f'<rect x="{x - 14}" y="520" width="28" height="28"/>',
              f'<line x1="{x}" y1="548" x2="{x}" y2="610"/>', f'<path d="M{x - 10} 610 L{x + 10} 610 L{x} 625 Z"/>', label(x, 645, f"Feeder {i + 1}", 11)]
    return "".join(b)


def pid(d):
    b = [f'<rect x="110" y="140" width="170" height="250" rx="6"/>', label(195, 270, "Sump / tank", 12),
         f'<line x1="280" y1="360" x2="1060" y2="360"/>', f'<line x1="280" y1="220" x2="1060" y2="220"/>']
    for i in range(4):
        x = 380 + i * 170
        b += [f'<circle cx="{x}" cy="360" r="26"/>', f'<path d="M{x - 10} 346 L{x + 18} 360 L{x - 10} 374 Z"/>', label(x, 410, f"P-{i + 1:02d}", 11),
              f'<line x1="{x}" y1="334" x2="{x}" y2="220"/>', f'<path d="M{x - 12} 270 L{x + 12} 290 L{x + 12} 270 L{x - 12} 290 Z"/>',
              label(x + 20, 284, f"V-{i + 1:02d}", 10, "start")]
    b += [f'<circle cx="980" cy="220" r="18"/>', label(980, 225, "FT", 10), f'<circle cx="195" cy="110" r="18"/>', label(195, 115, "LT", 10),
          f'<line x1="195" y1="128" x2="195" y2="140" stroke-dasharray="4 3"/>', label(1060, 210, "to header", 11, "end")]
    return "".join(b)


def hyd(d):
    b = [f'<rect x="120" y="470" width="300" height="140" rx="4"/>', label(270, 600, "Reservoir", 12),
         f'<circle cx="270" cy="400" r="30"/>', label(270, 405, "M", 14), f'<circle cx="270" cy="320" r="26"/>', f'<path d="M258 330 L270 304 L282 330"/>',
         f'<line x1="270" y1="430" x2="270" y2="470"/>', f'<line x1="270" y1="294" x2="270" y2="200"/>', f'<line x1="270" y1="200" x2="900" y2="200"/>',
         f'<rect x="420" y="170" width="40" height="60"/>', label(440, 160, "Relief", 10), f'<rect x="560" y="170" width="60" height="60"/>', label(590, 160, "Filter", 10),
         f'<rect x="700" y="250" width="180" height="70"/>', f'<line x1="790" y1="250" x2="790" y2="320"/>', label(790, 345, "4/3 valve", 11),
         f'<line x1="745" y1="200" x2="745" y2="250"/>', f'<line x1="835" y1="320" x2="835" y2="420"/>', f'<line x1="835" y1="420" x2="420" y2="420"/>',
         f'<rect x="900" y="160" width="200" height="80"/>', f'<line x1="900" y1="200" x2="1100" y2="200"/>', label(1000, 270, "Lift cylinder", 11),
         f'<circle cx="560" cy="120" r="20"/>', label(560, 125, "PG", 10), f'<line x1="560" y1="140" x2="560" y2="200"/>']
    return "".join(b)


def wiring(d):
    b = [f'<line x1="120" y1="120" x2="120" y2="620"/>', f'<line x1="1060" y1="120" x2="1060" y2="620"/>', label(120, 108, "+ supply", 11), label(1060, 108, "− return", 11)]
    names = ["Close coil", "Trip coil", "Interlock", "Healthy lamp", "Spring charged", "Alarm relay"]
    for i, n in enumerate(names):
        y = 160 + i * 80
        b += [f'<line x1="120" y1="{y}" x2="320" y2="{y}"/>', f'<line x1="320" y1="{y - 12}" x2="320" y2="{y + 12}"/><line x1="340" y1="{y - 12}" x2="340" y2="{y + 12}"/>',
              f'<line x1="340" y1="{y}" x2="560" y2="{y}"/>', f'<line x1="560" y1="{y}" x2="580" y2="{y - 14}"/>', f'<line x1="590" y1="{y}" x2="760" y2="{y}"/>',
              f'<circle cx="790" cy="{y}" r="22"/>', f'<line x1="812" y1="{y}" x2="1060" y2="{y}"/>',
              label(330, y - 20, f"K{i + 1}", 10), label(575, y - 20, f"S{i + 1}", 10), label(790, y + 4, f"{n[:2].upper()}", 10), label(840, y - 8, n, 11, "start")]
    return "".join(b)


def manual(d):
    chapters = (d["remarks"].split(":", 1)[-1] if d["remarks"] else "").split(",")
    b = [f'<rect x="120" y="110" width="560" height="560" rx="4"/>', label(400, 300, d["cls"], 34), label(400, 345, "Operation and maintenance manual", 18),
         label(400, 380, f'{d["stage"]} · {d["date"]}', 13), f'<line x1="200" y1="420" x2="600" y2="420"/>', label(400, 460, ORG, 16),
         label(760, 140, "Contents", 18, "start")]
    b += [label(760, 180 + i * 34, f"{i + 1}.  {c.strip().capitalize()}", 13, "start") for i, c in enumerate(chapters) if c.strip()]
    return "".join(b)


SHEETS = {"sld": sld, "pid": pid, "hyd": hyd, "wiring": wiring, "manual": manual}


def main():
    (OUT / "drawings").mkdir(parents=True, exist_ok=True)
    rows = []
    for (did, sn, kind, system, cls, loc, dtype, stage, date, latest, sup, title, sheet, match, remarks) in REG:
        d = {"id": did, "sn": sn, "kind": kind, "system": system, "cls": cls, "location": loc, "section": "", "dtype": dtype,
             "stage": stage, "date": date, "latest": latest, "superseded": sup, "title": title, "remarks": remarks, "ext": "svg",
             "file": f"{did}.svg", "match": match}
        svg = frame(SHEETS[sheet](d), d)
        (OUT / "drawings" / f"{did}.svg").write_text(svg)
        d["size"] = len(svg.encode())
        rows.append(d)
    reg = {"line": f"{ORG} · all sites", "source": "Synthetic demo register (generated, no real site)", "built": "2026-11-24", "drawings": rows}
    (OUT / "drawings_demo.json").write_text(json.dumps(reg, indent=1) + "\n")
    print(f"{len(rows)} drawings → {OUT}")


if __name__ == "__main__":
    main()
