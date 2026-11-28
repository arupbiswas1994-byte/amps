# SPDX-License-Identifier: BUSL-1.1
# Copyright (c) 2026 Arup Biswas
# AMPS - Asset & Preventive Maintenance System (https://github.com/arupbiswas1994-byte/amps)

"""Draft SOPs from checksheet formats — deterministic, no AI.

A checksheet says *what* to check; its SOP says *how*, safely. For each format
this writes one draft SOP:
    purpose + scope · safety / isolation · tools · step-by-step (the checksheet
    items in order, each with an acceptance criterion) · records · references
    (manuals of the same system / class).
Safety and tools come from a keyword table on the format's label/title/system;
acceptance criteria from the item's "prescribed" value, else from the verb of
the activity. The output is a DRAFT pending in-charge approval — a starting
point the section edits, never a published procedure.

Used by seed_docs.py (demo formats), by POST /api/sops/from-checksheet/{id}
and by a site register importer kept outside this repo (live formats, at load time)."""
import json
import re

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import ChecksheetFormat, ChecksheetStatus, Manual, Sop

GENERATOR = "generator"
PENDING = "Draft · pending in-charge approval"

# ---- keyword tables ----------------------------------------------------------
# (pattern on label+title+system, manual keywords, families). Families pick the
# safety and tools blocks below. Patterns are generic equipment words; they match
# both the operator's own labels and the neutral demo renames (rows come from the DB).
RULES = [
    (r"\bvcb\b|33 ?kv|switchgear panel", ["33kv", "33 kv", "vcb", "vacuum", "switchgear", "relay"], {"hv", "relay"}),
    (r"hscb|750 ?v", ["750v", "750 v", "750vdc", "hscb", "dc switchgear"], {"hv", "dc"}),
    (r"\bscd\b|short.?circuit", ["scd", "short-circuiting", "short circuit"], {"hv", "dc"}),
    (r"transformer", ["transformer", "trafo"], {"hv", "thermal"}),
    (r"rectifier", ["rectifier", "750v dc", "750 v dc"], {"hv", "dc"}),
    (r"stringer|\bibl\b|load break|busbar trolley", ["stringer", "ibl", "load break", "busbar trolley"], {"hv", "dc"}),
    (r"disconnector|isolator", ["disconnector", "isolator", "750v dc"], {"hv", "dc"}),
    (r"\bdcdb\b|battery|charger", ["dcdb", "battery", "charger", "dc distribution"], {"battery"}),
    (r"\brtu\b|scada", ["rtu", "scada", "remote terminal", "controller"], {"control"}),
    (r"\bets\b|\bbls\b|emergency (trip|stop)", ["ets", "bls", "emergency trip", "emergency stop", "trip"], {"control", "dc"}),
    (r"third ?rail|conductor rail", ["third rail", "conductor rail", "3rd rail", "power rail"], {"dc", "track"}),
    (r"foot ?patrol|walk ?down|route walk", ["third rail", "conductor rail", "3rd rail", "cable"], {"track", "patrol"}),
    (r"bus ?duct", ["bus duct", "busduct"], {"hv", "thermal"}),
    (r"cable", ["cable"], {"hv", "dc"}),
    (r"bus ?r(a)?iser|hbpt", ["bus raiser", "bus riser", "hbpt", "750v dc"], {"hv", "dc"}),
    (r"\bbet\b|earthing", ["bet", "earthing", "earth"], {"hv"}),
    (r"\bdg\b|diesel|genset|generator", ["dg", "diesel", "genset", "generator", "engine", "emergency supply", "alternator", "alt"], {"dg"}),
    (r"escalator|lift|elevator", ["escalator", "lift", "elevator"], {"mech"}),
    (r"chiller|ahu|\becs\b|cooling|hvac|pump|fan", ["chiller", "ahu", "ecs", "cooling", "pump", "fan"], {"mech"}),
    (r"fire|suppression|detector", ["fire", "suppression", "detector", "gas"], {"fire"}),
    (r"\bups\b", ["ups"], {"battery"}),
    (r"\blt\b|panel|mcc|pcc", ["lt panel", "lt panels", "panel", "breaker"], {"lv"}),
]

SAFETY = {
    "base": ["Work only under a valid permit-to-work issued by the section in-charge",
             "Site PPE: safety shoes, helmet, high-visibility vest; gloves for the task"],
    "hv": ["Isolate the supply, lock out and tag out (LOTO) every source; apply safety earths",
           "Prove dead with an approved voltage detector (tested before and after use)",
           "Arc-rated PPE and insulated gloves of the right class near live parts",
           "Discharge stored energy (springs, capacitors) before touching the mechanism"],
    "dc": ["Confirm the DC section is switched off and earthed at both ends before work"],
    "track": ["Work only inside the granted possession; keep a lookout and use the designated walkway",
              "Treat the conductor rail as live until the possession and earths are confirmed"],
    "patrol": ["Walk in pairs with a hand lamp and radio; report to the control room on start and finish"],
    "dg": ["Stop the set, select OFF / manual and isolate the starter battery so it cannot auto-start",
           "Let the engine cool before opening the cooling system; no naked flame near fuel",
           "Hearing protection while the set is running"],
    "battery": ["Ventilate the battery area; insulated tools only; face shield and apron for electrolyte",
                "Remove watches and rings; never bridge terminals"],
    "control": ["Inform the control room before testing; put the point in test / inhibit and restore after"],
    "relay": ["Block the trip circuit or inform the control room before secondary injection"],
    "thermal": ["Surfaces may be hot: check temperature before contact"],
    "mech": ["Isolate the drive and lock it; block moving parts before entering the machine"],
    "fire": ["Inhibit the extinguishing release before testing; inform the occupants and control room"],
    "lv": ["Isolate, lock out and tag the incomer; prove dead before work"],
}

TOOLS = {
    "base": ["This SOP and the current checksheet", "Torch / hand lamp", "Lint-free cloth and vacuum cleaner"],
    "hv": ["Approved voltage detector and earthing set", "Insulation resistance tester",
           "Torque wrench and insulated hand tools", "Contact grease as specified by the OEM"],
    "dc": ["DC voltage detector (rated for the system voltage)", "Multimeter"],
    "track": ["Measuring tape / gauge, feeler gauge", "Spanner set for rail fixings"],
    "patrol": ["Radio set", "Patrol register / camera for defects"],
    "dg": ["OEM-specified engine oil, filters and belts", "Coolant tester", "Battery tester / multimeter",
           "Drip tray and spill kit"],
    "battery": ["Battery tester / hydrometer", "Multimeter", "Distilled water and terminal grease"],
    "control": ["Laptop with the configuration tool", "Multimeter"],
    "relay": ["Secondary injection test kit"],
    "thermal": ["IR thermometer or thermal camera"],
    "mech": ["Grease gun and OEM lubricant", "Spanner set"],
    "fire": ["Test smoke / gas aerosol as approved", "Multimeter"],
    "lv": ["Multimeter / clamp meter", "Insulated hand tools"],
}

PRE_ISOLATION = {
    "hv": "Obtain the permit-to-work; isolate, lock out and tag the supply; prove dead and apply safety earths.",
    "track": "Obtain the possession / permit; confirm the section is switched off and earthed; post the lookout.",
    "dg": "Stop the set, select OFF / manual, isolate the starter battery and display “Men at work”.",
    "battery": "Isolate the charger output and the battery breaker; display the caution board.",
    "control": "Inform the control room and put the point in test / inhibit.",
    "mech": "Isolate and lock the drive; block the moving parts.",
    "fire": "Inhibit the extinguishing release and inform the control room.",
    "lv": "Isolate, lock out and tag the incomer; prove dead.",
}

VERBS = set("""check checking checked clean cleaning test testing tested lubricate lubrication replace replacing examine
inspect inspection visual visually measure measuring measurement tighten tightening retighten re-tighten change changing
grease greasing activate perform make general verify ensure record note leaking apply operate operation drain top fill take
carry observe monitor look see the a an all functional function functionality confirm adjust remove open close drive run
start stop charge recharge wipe dust vacuum blow put do repair rectify oil whether wheather""".split())

ACCEPT = [  # (pattern on the activity, acceptance criterion)
    (r"temperat|thermo", "Within the OEM limit (no rise of 10 °C or more over normal); record the reading"),
    (r"insulation|\bir\b|megger|resistance|clearance|measure|gap|voltage|current|gravity|reading", "Within the OEM tolerance; record the value"),
    (r"torque|tight", "No loose connection; torque to the OEM value; mark the joint"),
    (r"replace|change|renew", "Replaced with the OEM part; old part tagged and returned to store"),
    (r"level|concentration|coolant|fuel", "Within the marked range / OEM concentration"),
    (r"lubric|grease|\boil\b", "Thin even film of the OEM lubricant; no dirt or excess"),
    (r"clean|dust|vacuum|wipe", "Clean, dry and free of dust, dirt and moisture"),
    (r"leak|seep", "No leakage or seepage"),
    (r"earth", "Earth connection intact, tight and corrosion-free"),
    (r"test|function|trip|operat|activat|interlock|switching|alarm|indicat", "Operates as designed; trips, interlocks and indications correct"),
    (r"wear|roller|contact|brush|belt", "Wear within the OEM limit; replace when at or past the limit"),
    (r"visual|inspect|damage|abnorm|crack|condition|examine|check", "No damage, cracks, overheating marks or abnormality"),
]
DEFAULT_ACCEPT = "Done as described; any deviation logged as a defect"

ACRONYM = re.compile(r"^(?:[A-Z]{2,5}|[0-9][0-9A-Z]*|[A-Z]+[0-9][0-9A-Z]*)$")
# short capitalised words that are plain English, not acronyms
PLAIN = set("""OF THE AND FOR WITH CUM TO IN ON AT BY OR AN A AS PER NO BUS FOOT RAIL LOAD UNIT PIPE FAN PUMP OIL CELL
DUCT GEAR MAIN LINE ROOM SIDE TEST PART AIR HAND LIFT TANK TYPE BOX WALL DOOR GATE ROOF YARD SHED DATA LAMP
FIRE GAS CAB CAR AUTO HIGH LOW SET KIT""".split())


# ---- text helpers ------------------------------------------------------------

def _clean(s) -> str:
    s = re.sub(r"\s+", " ", str(s or "")).strip()
    s = re.sub(r"\s+([.,;:!?])", r"\1", s)            # "wear ." → "wear."
    return re.sub(r"(?<=[A-Za-z])\((?=[A-Za-z])", " (", s)   # "system(IBL)" → "system (IBL)"


def sentence(title: str) -> str:
    """'33 KV SWITCHGEAR PANEL/VCB MAINTENANCE' -> '33 KV switchgear panel/VCB maintenance'."""
    t = _clean(title)
    if " — " in t:          # "ORG — FORMAT TITLE": drop the organisation prefix
        t = t.split(" — ")[-1]
    keep_caps = t.isupper()
    t = re.sub(r"^checklist of\s+", "", t, flags=re.I)

    def w(m):
        x = m.group(0)
        if x.upper() not in PLAIN and ACRONYM.match(x) and (len(x) <= 4 or any(c.isdigit() for c in x)):
            return x
        return x.lower() if keep_caps else x
    t = re.sub(r"[A-Za-z0-9]+", w, t)
    return t[:1].upper() + t[1:]


def _words(s: str) -> str:
    return " " + re.sub(r"[^a-z0-9]+", " ", s.lower()) + " "


def _hit(text: str, kw: str) -> bool:
    return (" " + re.sub(r"[^a-z0-9]+", " ", kw.lower()).strip() + " ") in text


def _blob(f: ChecksheetFormat) -> str:
    return " ".join(x for x in (f.label, f.title, f.system, f.asset_class, f.grp) if x)


def rules_for(f: ChecksheetFormat) -> tuple[list[str], set[str]]:
    blob = _blob(f).lower()
    kws, fams = [], set()
    for pat, kw, fam in RULES:
        if re.search(pat, blob):
            kws += [k for k in kw if k not in kws]
            fams |= fam
            if "dg" in fam or "patrol" in fam:   # a specific match wins over the generic ones after it
                break
    if "hv" in fams:
        fams.discard("lv")
    if not fams:
        fams = {"lv"} if (f.grp or "").upper() == "LT" else {"hv"} if (f.grp or "").upper() == "HT" else set()
    return kws, fams


def _is_heading(text: str) -> bool:
    w = text.split()
    if not 0 < len(w) <= 4 or text.endswith((".", "?")):
        return False
    return text.isupper() or w[0].lower().strip("(") not in VERBS


def accept_for(activity: str, prescribed: str = "") -> str:
    if _clean(prescribed):
        return _clean(prescribed)
    a = activity.lower()
    for pat, crit in ACCEPT:
        if re.search(pat, a):
            return crit
    return DEFAULT_ACCEPT


def _items(f: ChecksheetFormat) -> list[dict]:
    try:
        raw = json.loads(f.items_json or "[]")
    except ValueError:
        raw = []
    out = []
    for it in raw:
        if isinstance(it, str):
            it = {"activity": it}
        if isinstance(it, dict) and _clean(it.get("activity")):
            out.append({"activity": _clean(it["activity"]), "prescribed": _clean(it.get("prescribed")),
                        "freqs": [_clean(x) for x in it.get("freqs") or [] if _clean(x)],
                        "section": _clean(it.get("section"))})
    return out


def _cycles(f: ChecksheetFormat) -> list[str]:
    try:
        fr = [_clean(x) for x in json.loads(f.frequencies_json or "[]") if _clean(x)]
    except (ValueError, TypeError):
        fr = []
    return fr or ([_clean(f.frequency)] if getattr(f, "frequency", None) else [])


# ---- references ----------------------------------------------------------------

def _stem(title: str) -> str:
    return re.sub(r"\(\d+\)|\bcopy\b|[^a-z0-9]+", "", (title or "").lower())


def manual_refs(f: ChecksheetFormat, manuals: list[dict], limit: int = 4) -> list[dict]:
    """Manuals for this format, best first: keyword hits on class (x3) and
    title (x2), same asset class (+4), same system section (+1, tiebreak only).
    One per title (a PDF beats its Word twin). `manuals` = [{id, title, system,
    asset_class, ext}]."""
    kws, _ = rules_for(f)
    sect = _clean(f.system or f.grp).split(" ")[0].lower()
    scored = []
    for m in manuals:
        cls, title = _words(m.get("asset_class") or ""), _words(m.get("title") or "")
        s = sum(3 for k in kws if _hit(cls, k)) + sum(2 for k in kws if _hit(title, k))
        if f.asset_class and m.get("asset_class") and f.asset_class.strip().lower() == m["asset_class"].strip().lower():
            s += 4
        if s < 2:
            continue
        if sect and _clean(m.get("system")).lower().startswith(sect):
            s += 1
        scored.append((-s, 0 if (m.get("ext") or "pdf") == "pdf" else 1, m.get("title") or "", m))
    out, seen = [], set()
    for *_, m in sorted(scored, key=lambda x: x[:3]):
        st = _stem(m.get("title"))
        if st in seen:
            continue
        seen.add(st)
        out.append({"kind": "manual", "id": str(m["id"]), "label": m.get("title") or ""})
        if len(out) >= limit:
            break
    return out


def manual_pool(db: Session) -> list[dict]:
    rows = db.scalars(select(Manual).where(Manual.retracted.isnot(True)))
    return [{"id": m.id, "title": m.title, "system": m.system, "asset_class": m.asset_class,
             "ext": (m.filename.rsplit(".", 1)[-1].lower() if "." in (m.filename or "") else "pdf")} for m in rows]


# ---- the draft ---------------------------------------------------------------

def sop_slug(f: ChecksheetFormat) -> str:
    return ("sop-cs-" + re.sub(r"[^a-z0-9]+", "-", (f.slug or f.label or "format").lower()).strip("-"))[:80]


def sop_number(f: ChecksheetFormat) -> str:
    toks = [t for t in re.split(r"[^A-Z0-9]+", (f.label or f.slug or "").upper()) if t]
    abbr = ""
    for t in toks:
        if abbr and (t in PLAIN or len(abbr) + len(t) + 1 > 16):
            break
        abbr = f"{abbr}-{t}" if abbr else t[:16]
    return f"SOP-{(f.grp or 'GEN').upper()[:4]}-{abbr or 'CS'}"[:40]


def draft(f: ChecksheetFormat, manuals: list[dict] | None = None) -> dict:
    """The SOP body for one format (SopIn fields + slug), deterministic."""
    _, fams = rules_for(f)
    items = _items(f)
    cycles = _cycles(f)
    name = sentence(f.title or f.label)
    what = re.sub(r"\s*\b(maintenance|checklist)\b\s*", " ", name, flags=re.I).strip() or name
    obj = (f.asset_class or what).strip()
    if not ACRONYM.match(obj.split()[0]):
        obj = obj[:1].lower() + obj[1:]
    cyc = ", ".join(cycles)

    safety = list(SAFETY["base"])
    tools = list(TOOLS["base"])
    for fam in ("hv", "lv", "dc", "track", "patrol", "dg", "battery", "control", "relay", "thermal", "mech", "fire"):
        if fam in fams:
            safety += [x for x in SAFETY[fam] if x not in safety]
            tools += [x for x in TOOLS[fam] if x not in tools]
    if "patrol" in fams:   # a walk-down isolates nothing
        safety = [x for x in safety if "LOTO" not in x and "Discharge" not in x and "Prove dead" not in x]
        tools = [x for x in tools if "earthing set" not in x and "Torque" not in x and "grease" not in x.lower()]

    pre = [{"text": f"Collect this SOP and the current “{f.label}” checksheet; read the referenced manual sections "
                    "and the last record for open defects."}]
    iso = next((PRE_ISOLATION[k] for k in ("track", "dg", "hv", "battery", "fire", "mech", "control", "lv")
                if k in fams and not ("patrol" in fams and k != "track")), None)
    if "patrol" in fams:
        iso = "Obtain the patrol permit; inform the control room of the start, the section and the team."
    if iso:
        pre.append({"text": iso, "note": "Hold point — do not start until the permit is issued and isolation is confirmed."})

    steps, head = [], ""
    for it in items:
        if _is_heading(it["activity"]) and not it["prescribed"]:
            head = sentence(it["activity"]) if it["activity"].isupper() else it["activity"]
            continue
        sec = it["section"] or head
        text = f"{sec}: {it['activity']}" if sec and not it["activity"].lower().startswith(sec.lower()) else it["activity"]
        note = [f"Accept: {accept_for(it['activity'], it['prescribed'])}"]
        if it["freqs"] and len(cycles) > 1:
            note.append("Cycle: " + ", ".join(it["freqs"]))
        steps.append({"text": text[:1000], "note": " · ".join(note)[:500]})

    restore = ("Close the patrol with the control room; hand over the defect list." if "patrol" in fams else
               "Remove tools, earths and locks; cancel the permit and restore the supply; confirm normal "
               "indications and no alarms." if iso else "Restore the equipment to normal and confirm it runs.")
    post = [{"text": restore},
            {"text": f"Record the readings and results on the “{f.label}” checksheet — each item OK / Not OK — and sign it.",
             "note": "The checksheet is the record of this procedure."},
            {"text": "Raise a defect (fault log / job card) for every Not OK item and inform the in-charge before leaving."}]

    purpose = (f"To carry out {name[0].lower() + name[1:] if not ACRONYM.match(name.split()[0]) else name} "
               f"safely and to one standard, and to record the result on the “{f.label}” checksheet.\n\n"
               f"Scope: {'every section walked' if 'patrol' in fams else 'every ' + obj + ' maintained'} on this checksheet{(' (' + f.system + ')') if f.system else ''}"
               f"{(', at the ' + cyc + ' cycle' + ('s' if len(cycles) > 1 else '')) if cyc else ''}; "
               f"{len(steps)} check{'s' if len(steps) != 1 else ''} in the order of the checksheet. "
               "Breakdown repair and OEM overhaul follow the OEM manual, not this SOP.")
    refs = manual_refs(f, manuals or [])
    if not refs:
        refs = [{"kind": "other", "id": "", "label": "OEM O&M manual for this equipment (add to the Manuals register)"}]
    refs.append({"kind": "other", "id": "", "label": f"Checksheet “{f.label}” v{f.version or 1} (the record)"})
    return {"slug": sop_slug(f), "number": sop_number(f), "title": f"{name} — procedure"[:240],
            "system": f.system or (f.grp or None), "asset_class": f.asset_class, "asset_codes": f.asset_code,
            "task": ("Preventive maintenance" + (f" · {cyc}" if cyc else ""))[:160],
            "purpose": purpose[:4000], "steps": pre + steps + post,
            "safety": safety, "tools": tools, "refs": refs}


def latest_formats(db: Session) -> list[ChecksheetFormat]:
    """One row per format slug: the newest non-archived version."""
    best: dict[str, ChecksheetFormat] = {}
    for f in db.scalars(select(ChecksheetFormat).where(ChecksheetFormat.status != ChecksheetStatus.ARCHIVED)
                        .order_by(ChecksheetFormat.version)):
        best[f.slug] = f
    return sorted(best.values(), key=lambda f: (f.grp or "", f.label or ""))


def create(db: Session, f: ChecksheetFormat, manuals: list[dict] | None = None,
           actor: str = GENERATOR, link: bool = True) -> Sop:
    """Write one draft SOP for `f` (or return the existing one with the same
    slug) and link it from the format when the format has none. No commit."""
    from app.db import audit
    d = draft(f, manual_pool(db) if manuals is None else manuals)
    s = db.scalar(select(Sop).where(Sop.slug == d["slug"], Sop.status != "archived").order_by(Sop.version.desc()))
    if s is None:
        s = Sop(slug=d["slug"], number=d["number"], title=d["title"], system=d["system"],
                asset_class=d["asset_class"], asset_codes=d["asset_codes"], task=d["task"], purpose=d["purpose"],
                steps_json=json.dumps(d["steps"], ensure_ascii=False), safety_json=json.dumps(d["safety"], ensure_ascii=False),
                tools_json=json.dumps(d["tools"], ensure_ascii=False), refs_json=json.dumps(d["refs"], ensure_ascii=False),
                version=1, status="draft", line_id=f.line_id, created_by=actor)
        db.add(s); db.flush()
        audit(db, "sop", s.id, "generated", detail=f"{s.number} draft from checksheet {f.label} v{f.version} "
                                                     f"({len(d['steps'])} steps)", actor=actor)
    if link and not f.sop_slug:
        f.sop_slug = s.slug
        audit(db, "checksheet_format", f.id, "sop linked", detail=s.slug, actor=actor)
    return s


def generate_all(db: Session, manuals: list[dict] | None = None, actor: str = GENERATOR) -> list[Sop]:
    """Drafts for every current format that has no SOP yet. Idempotent. No commit."""
    pool = manual_pool(db) if manuals is None else manuals
    return [create(db, f, pool, actor) for f in latest_formats(db) if not f.sop_slug]
