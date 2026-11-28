# SPDX-License-Identifier: MIT
# Copyright (c) 2026 Arup Biswas
# AMPS - Asset & Preventive Maintenance System (https://github.com/arupbiswas1994-byte/amps)

"""Demo manuals + SOPs for the neutral "Demo Industries" network demo.

Registers the generated PDFs in app/demo/manuals/ (scripts/make_demo_manuals.py)
as uploaded manuals, adds published SOPs that cite them, and links the matching
checksheet formats to their SOP. Synthetic and neutral: fictitious makes, no
real site names. Runs only on the network demo (guarded on its first site) and
is idempotent, so it is safe on every start.

    AMPS_SEED=network python seed.py     # calls add_docs() after the network seed
    python seed_docs.py                  # or on its own
"""
import hashlib
import json
from datetime import date, datetime
from pathlib import Path

from sqlalchemy import select

from app import sop_gen
from app.db import SessionLocal, audit, init_db
from app.models import ChecksheetFormat, Location, LocationKind, Manual, Sop

DEMO_SITE = "Central Works & Depot"   # seed_network.py name (neutral identity, 72054e4)
DEMO_DIR = Path(__file__).resolve().parent / "app" / "demo" / "manuals"

# file, title, mtype, doc_no, make, system, asset_class, version, issued, remarks
MANUALS = [
    ("ht-vcb-om-manual.pdf", "HT VCB operation & maintenance manual", "O&M manual", "KS-VCB-OM-33",
     "Kestrel Switchgear", "Traction / PS", "33kV VCB Panel", "Issue 3", "2024-06-10",
     "Racking, LOTO, maintenance schedule, troubleshooting"),
    ("escalator-oem-service-manual.pdf", "Escalator OEM service manual", "Service manual", "AS-ESC-SM-12",
     "Ascendo", "Lift & Escalator", "Escalator", "Issue 2", "2024-11-20",
     "Step chain, handrail drive, safety switches, brake"),
    ("dg-set-om-manual.pdf", "DG set O&M manual", "O&M manual", "IG-DG-OM-250",
     "Ironbark Gensets", "Utilities", "DG Set", "Issue 4", "2023-08-01",
     "Weekly run, service intervals, fault finding"),
    ("battery-bank-om-manual.pdf", "Battery bank O&M manual", "O&M manual", "SC-BAT-OM-110",
     "Steadycell", "Electrical", "Battery Bank", "Issue 1", "2025-02-14",
     "Float voltage, electrolyte top-up, capacity test"),
]

# slug, number, title, system, asset_class, task, purpose, safety, tools, steps, manual file, checksheet labels
SOPS = [
    ("sop-el-001-vcb-racking", "SOP-EL-001", "VCB racking-in / racking-out with LOTO", "Traction / PS", "33kV VCB Panel",
     "Isolation for maintenance",
     "Safely rack a 33 kV vacuum circuit breaker between SERVICE, TEST and ISOLATED, and lock it off for work.",
     ["Permit to work issued and read by the whole team",
      "Arc-rated suit, face shield and insulating gloves for racking",
      "Lock-out / tag-out: own padlock and danger tag on the breaker and earth switch",
      "Never defeat a mechanical interlock"],
     ["Racking handle", "Personal padlock and danger tag", "HV test lamp / voltage detector", "Earthing device"],
     [("Confirm the feeder and panel number against the permit.", ""),
      ("Open the breaker from the panel and confirm OPEN on the indicator and the control room.", "Hold point: breaker must read OPEN"),
      ("Set local/remote switch to LOCAL and switch off the closing-spring motor MCB.", ""),
      ("Insert the racking handle and rack the truck from SERVICE to TEST, then to ISOLATED.", "Stop if the handle binds; do not force"),
      ("Check the shutters have closed over the spouts.", ""),
      ("Prove dead on the cable side with the voltage detector (test the detector before and after).", ""),
      ("Close the earth switch and apply LOTO: padlock and danger tag on the truck and earth switch.", "Record padlock number on the permit"),
      ("Racking-in: remove LOTO only after the permit is cancelled; open the earth switch, rack ISOLATED → TEST → SERVICE.", ""),
      ("Switch the spring motor MCB on, set LOCAL/REMOTE back to REMOTE, and report to the control room.", "")],
     "ht-vcb-om-manual.pdf", ["33KV VCB"]),
    ("sop-el-002-battery-topup", "SOP-EL-002", "Battery bank electrolyte top-up", "Electrical", "Battery Bank",
     "Monthly battery care",
     "Restore electrolyte level in a vented lead-acid battery bank and record pilot-cell readings.",
     ["Goggles, apron and acid-resistant gloves", "No flame or sparks: hydrogen risk",
      "Eyewash and neutraliser at hand", "Insulated tools only; nothing laid on the cells"],
     ["Distilled water and filler bottle", "Hydrometer", "Digital multimeter", "Torch", "Cell record sheet"],
     [("Check the room exhaust fan is running.", ""),
      ("Record bank float voltage and the pilot cells' voltage and specific gravity.", "Float 2.23–2.27 V/cell"),
      ("Inspect every cell for level, cracks, leaks and terminal corrosion.", ""),
      ("Top up low cells with distilled water to the MAX mark only.", "Never add acid"),
      ("Wipe spills, refit vent plugs, and apply petroleum jelly to any cleaned terminals.", ""),
      ("Record water used per cell and report any cell taking far more than the rest.", "")],
     "battery-bank-om-manual.pdf", []),
    ("sop-ut-001-dg-weekly-run", "SOP-UT-001", "DG set weekly run on load", "Utilities", "DG Set",
     "Weekly run",
     "Prove the standby generator starts, takes load and records healthy readings every week.",
     ["Ear protection inside the enclosure", "Keep clear of the fan and belts while running",
      "Enclosure ventilation open before starting"],
     ["DG log sheet", "Dipstick rag", "Clamp meter"],
     [("Check fuel level, lube oil on the dipstick and coolant level.", "Do not open a hot radiator cap"),
      ("Check start battery voltage and that the emergency stop is reset.", ""),
      ("Start from the controller in MANUAL and let it warm up for 2 minutes.", ""),
      ("Put the set on load for at least 15 minutes.", ""),
      ("Record voltage, frequency, current, oil pressure, coolant temperature and hour meter.", ""),
      ("Take the load off and run for 3–5 minutes to cool down, then stop.", ""),
      ("Return the controller to AUTO and note any leaks or alarms in the log.", "Controller must be left in AUTO")],
     "dg-set-om-manual.pdf", ["DG 250KVA"]),
    ("sop-vt-001-esc-step-chain", "SOP-VT-001", "Escalator step-chain inspection", "Lift & Escalator", "Escalator",
     "Half-yearly inspection",
     "Measure step-chain elongation and condition and decide whether the chain needs replacing.",
     ["Barricade both landings before opening any floor plate",
      "Main switch isolated and locked; INSPECTION mode for any movement",
      "Two persons for step-chain work; never ride the steps with plates removed"],
     ["Steel tape / chain gauge", "Feeler gauges", "Inspection control box", "Torch", "Lubricant per OEM"],
     [("Barricade both landings and put up the out-of-service notice.", ""),
      ("Isolate and lock the main switch; remove the upper landing floor plates.", ""),
      ("Remove two steps to make an inspection gap, moving the steps in INSPECTION mode only.", ""),
      ("Measure the length over 10 pitches on both chains with the chain under tension.", "Replace at 1.5 % elongation"),
      ("Inspect rollers for flats or cracks and the chain pins for wear.", ""),
      ("Check the tension carriage spring length is within the marks.", ""),
      ("Lubricate, refit steps and plates, test every safety switch, then return to service.", "Hold point: all safety switches proven")],
     "escalator-oem-service-manual.pdf", []),
    ("sop-el-003-charger-check", "SOP-EL-003", "Battery charger float / boost check", "Electrical", "Battery Charger",
     "Monthly check",
     "Confirm the battery charger holds the correct float voltage and switches to boost and back.",
     ["Insulated gloves when measuring at the DC terminals", "Do not open the charger with the AC supply on"],
     ["Digital multimeter", "Clamp meter", "Charger log sheet"],
     [("Read and record AC input voltage and DC output voltage and current.", ""),
      ("Compare float voltage with the setting on the charger plate.", ""),
      ("Select BOOST and confirm the output rises, then return to FLOAT.", "Do not leave the charger in BOOST"),
      ("Check alarms and indications on the front panel and record any active fault.", "")],
     "battery-bank-om-manual.pdf", []),
]


def _docs(db) -> tuple[int, int, int]:
    site = db.scalar(select(Location).where(Location.kind == LocationKind.SITE, Location.name == DEMO_SITE))
    if not site:
        return 0, 0, 0
    ids = {}
    nm = 0
    for f, title, mtype, doc_no, make, system, cls, ver, issued, remarks in MANUALS:
        stored = f"demo/{f}"
        m = db.scalar(select(Manual).where(Manual.stored_name == stored))
        if not m:
            p = DEMO_DIR / f
            if not p.is_file():
                continue
            data = p.read_bytes()
            m = Manual(title=title, mtype=mtype, doc_no=doc_no, make=make, system=system, asset_class=cls,
                       version=ver, issued=issued, remarks=remarks, filename=f, stored_name=stored,
                       mime="application/pdf", size=len(data), sha256=hashlib.sha256(data).hexdigest(),
                       line_id=None, uploaded_by="system")
            db.add(m); db.flush()
            audit(db, "manual", m.id, "uploaded", detail=f"{title} (demo)", actor="system")
            nm += 1
        ids[f] = m
    ns = 0
    now = datetime.utcnow()
    for slug, number, title, system, cls, task, purpose, safety, tools, steps, mfile, labels in SOPS:
        if db.scalar(select(Sop).where(Sop.slug == slug)):
            continue
        man = ids.get(mfile)
        refs = [{"kind": "manual", "id": str(man.id), "label": man.title}] if man else []
        s = Sop(slug=slug, number=number, title=title, system=system, asset_class=cls, task=task, purpose=purpose,
                steps_json=json.dumps([{"text": t, **({"note": n} if n else {})} for t, n in steps], ensure_ascii=False),
                safety_json=json.dumps(safety, ensure_ascii=False), tools_json=json.dumps(tools, ensure_ascii=False),
                refs_json=json.dumps(refs, ensure_ascii=False), version=1, status="published",
                effective_date=date(2026, 1, 1), line_id=None, created_by="system",
                approved_by="system", approved_at=now)
        db.add(s); db.flush()
        audit(db, "sop", s.id, "approved", detail=f"{title} v1 (demo)", actor="system")
        ns += 1
        for f in db.scalars(select(ChecksheetFormat).where(ChecksheetFormat.label.in_(labels or [""]),
                                                           ChecksheetFormat.sop_slug.is_(None))):
            f.sop_slug = slug
    db.flush()
    # every other checksheet format gets a generated draft SOP (app/sop_gen.py:
    # its items in order + safety/tools by family + manuals of the same system)
    ng = len(sop_gen.generate_all(db, actor="system"))
    return nm, ns, ng


def add_docs():
    """Adds the demo manuals + SOPs to the network demo. Safe to re-run."""
    init_db()
    db = SessionLocal()
    try:
        nm, ns, ng = _docs(db)
        db.commit()
        print(f"Demo manuals: {nm} added · SOPs: {ns} added · generated draft SOPs: {ng}.")
    finally:
        db.close()


if __name__ == "__main__":
    add_docs()
