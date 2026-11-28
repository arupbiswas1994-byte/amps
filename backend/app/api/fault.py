# SPDX-License-Identifier: MIT
# Copyright (c) 2026 Arup Biswas
# AMPS - Asset & Preventive Maintenance System (https://github.com/arupbiswas1994-byte/amps)

"""Find the fault — the guided fault-finding stepper's two helpers.

`POST /checks` turns a symptom into an ordered check list (L0, rules only, no AI):
safety first, then the checks a fitter makes for that kind of fault. `POST /cause`
drafts the likely cause from the symptom, the checks the crew ticked, the asset's
similar past failures (L1, /api/similar) and its drawings: Gemini (L2) through the
same per-IP throttle as the agent, else the deterministic L0 draft. Either way it is
a DRAFT — nothing is written; the person raises the job card from the log book.
"""
import json
import re
import urllib.error

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.api import ai, drawings, manuals, similar, sops
from app.api.assets import visible_asset
from app.api.auth import current_user
from app.db import get_db

router = APIRouter()

SAFETY = {"id": "safety", "text": "Isolate, lock out and tag; prove dead before touching",
          "why": "every check below assumes the equipment is safe to work on",
          "cause": "", "fix": ""}

# (keywords, [(check, why, cause if it fails, fix if it fails)]) — first match wins order.
RULES = [
    (("seal", "leak", "gland", "drip"), [
        ("Mechanical seal faces and sleeve for wear or scoring", "a worn seal face is the usual leak path", "Worn or scored mechanical seal", "Replace the mechanical seal kit"),
        ("Shaft run-out and coupling alignment", "misalignment wears a new seal out fast", "Shaft misalignment wearing the seal", "Re-align the coupling, then replace the seal"),
        ("Flush / quench line flowing and not blocked", "a dry seal overheats and cracks", "Seal flush line blocked", "Clear the flush line"),
    ]),
    (("insulation", "megger", "ir ", "earth fault", "earth leakage"), [
        ("Megger the winding phase-to-earth and phase-to-phase", "confirms where the insulation has dropped", "Winding insulation breakdown", "Dry out the winding; rewind if IR stays low"),
        ("Terminal box for water, dust or tracking marks", "moisture in the box is the common cause", "Moisture ingress at the terminal box", "Dry and reseal the terminal box, replace the gasket"),
        ("Cable from the starter megger on its own", "splits cable fault from motor fault", "Supply cable insulation failure", "Replace or joint the cable section"),
    ]),
    (("temperature", "overheat", "hot", "thermograph"), [
        ("Load current against the nameplate", "overload heats everything downstream", "Running above rated load", "Reduce load or re-rate the protection"),
        ("Terminations torque and discolouration", "a loose lug is the classic hot spot", "Loose or oxidised termination", "Clean, re-lug and torque the joint"),
        ("Cooling: fans, fins, oil level, ventilation", "blocked cooling raises temperature at normal load", "Cooling path blocked or fan failed", "Clean fins, restore fan, top up oil"),
    ]),
    (("sf6", "breaker", "trip", "vcb", "relay", "protection"), [
        ("Relay flag and event record", "tells which protection operated", "Genuine protection operation", "Clear the downstream fault before reclosing"),
        ("SF6 / vacuum pressure gauge and density monitor", "low gas blocks closing", "Low SF6 pressure (leak)", "Find the leak with a detector, top up, recheck"),
        ("Trip / close coil and spring charge motor", "a burnt coil or uncharged spring looks like a breaker fault", "Trip/close coil or spring motor failed", "Replace the coil or charge motor"),
    ]),
    (("ups", "battery", "voltage", "bypass", "charger", "dc "), [
        ("Battery string voltage and each cell", "one weak cell drags the string", "Weak or failed battery cell", "Replace the weak cells, equalise charge"),
        ("Charger output and alarms", "a charger fault drains the bank", "Charger not charging", "Repair the charger rectifier/card"),
        ("Input supply and bypass reason on the UPS log", "the UPS log says why it went to bypass", "Inverter fault forced bypass", "Reset per OEM; replace the inverter card if repeats"),
    ]),
    (("vibration", "bearing", "noise", "noisy"), [
        ("Bearing temperature and vibration (velocity mm/s)", "rising both means the bearing is going", "Bearing wear", "Replace bearings, check lubrication schedule"),
        ("Lubrication: grease quantity and type", "over- or under-greasing both fail bearings", "Lubrication fault", "Purge and re-grease to the OEM quantity"),
        ("Foundation bolts and soft foot", "looseness shows as vibration", "Loose foundation / soft foot", "Shim and torque the base"),
    ]),
    (("belt", "conveyor", "misalign", "slip"), [
        ("Belt tracking at head and tail pulleys", "tracking drifts with a skewed idler", "Idler or pulley out of square", "Square the idlers, re-track the belt"),
        ("Belt tension and take-up travel", "slack belts slip and wander", "Belt under-tensioned", "Re-tension at the take-up"),
        ("Material build-up on pulleys and idlers", "build-up steers the belt", "Carry-back build-up", "Clean and fit/adjust the scraper"),
    ]),
    (("buchholz", "transformer", "oil"), [
        ("Buchholz relay for gas and the alarm vs trip float", "gas means an internal fault", "Internal fault generating gas", "Take a gas sample and DGA before re-energising"),
        ("Oil level, colour, breather silica gel", "low oil or wet oil gives false alarms", "Low or wet oil", "Top up / filter oil, replace silica gel"),
        ("Winding temperature and oil temperature indicators", "confirms overheating", "Transformer overheating", "Check load and cooling"),
    ]),
    (("capacitor", "bulg"), [
        ("Capacitor can for bulging or leaks", "a bulged can is failed", "Failed capacitor unit", "Replace the unit, check the fuse"),
        ("Harmonics and supply voltage", "harmonics overheat capacitors", "Harmonic overload", "Fit a detuned reactor"),
    ]),
    (("water", "level", "low water", "boiler", "pump", "pressure", "flow"), [
        ("Suction strainer and valve positions", "a choked strainer starves the pump", "Choked strainer / valve closed", "Clean the strainer, set valves"),
        ("Level switch / transmitter against a gauge glass", "a stuck float gives a false trip", "Level switch faulty", "Clean or replace the level switch"),
        ("Pump discharge pressure against the curve", "low head means wear or air lock", "Impeller wear or air lock", "Vent the casing; inspect the impeller"),
    ]),
]
GENERIC = [
    ("Visual: burning smell, discolouration, loose parts", "the quickest clue", "Visible damage", "Repair the damaged part"),
    ("Supply and control voltage at the equipment", "no supply looks like an equipment fault", "Supply or control supply missing", "Restore the supply; find why it was lost"),
    ("Last maintenance record and what changed since", "a fault after maintenance is often the maintenance", "Fault introduced at last maintenance", "Re-check the work done at the last PM"),
]


def checks_for(symptom: str) -> tuple[list[dict], list[str]]:
    s = f" {symptom.lower()} "
    out, hit = [SAFETY], []
    for keys, rows in RULES:
        found = [k.strip() for k in keys if k in s]
        if found:
            hit += found
            out += [{"id": f"c{len(out) + i}", "text": t, "why": w, "cause": c, "fix": f} for i, (t, w, c, f) in enumerate(rows)]
        if len(out) >= 7:
            break
    if len(out) == 1:
        out += [{"id": f"c{i + 1}", "text": t, "why": w, "cause": c, "fix": f} for i, (t, w, c, f) in enumerate(GENERIC)]
    return out, hit


class ChecksIn(BaseModel):
    asset_code: str
    symptom: str = Field("", max_length=1000)


@router.post("/checks")
def checks(body: ChecksIn, db: Session = Depends(get_db), user=Depends(current_user)):
    visible_asset(db, body.asset_code, user)
    rows, hit = checks_for(body.symptom)
    return {"checks": rows, "matched": hit, "layer": "L0"}


class Done(BaseModel):
    text: str = Field(..., max_length=300)
    result: str = Field("skip", pattern="^(ok|fault|skip)$")
    cause: str = Field("", max_length=300)
    fix: str = Field("", max_length=300)


class CauseIn(BaseModel):
    asset_code: str
    failure_id: int | None = None
    location: str = ""
    symptom: str = Field("", max_length=1000)
    checks: list[Done] = Field(default_factory=list, max_length=20)
    ai: bool = True


SCHEMA = {"type": "object", "properties": {
    "likely_cause": {"type": "string"}, "confidence": {"type": "number"},
    "reasoning": {"type": "string"}, "next_steps": {"type": "array", "items": {"type": "string"}},
    "cites_similar": {"type": "array", "items": {"type": "integer"}},
    "cites_drawings": {"type": "array", "items": {"type": "string"}}},
    "required": ["likely_cause", "confidence", "reasoning", "next_steps"]}

PROMPT = """You help a maintenance fitter find a fault. Use ONLY the facts below.
Asset: {asset}
Symptom: {symptom}
Checks done (result ok = normal, fault = found a problem, skip = not done):
{checks}
Similar past failures on record and what fixed them (cite by failure_id):
{similar}
Drawings, manuals and SOPs for this asset (cite by id):
{drawings}
Reply in JSON: likely_cause (one sentence), confidence 0..1, reasoning (2-3 short
sentences citing the checks and past failures), next_steps (2-4 short imperative
steps, safety first), cites_similar (failure_ids you relied on), cites_drawings
(drawing ids worth opening). This is a draft a person confirms; say so if unsure. In the text, name a past failure
by asset and date (e.g. "CWT-AM-MTR-01 on 2026-04-21"), never by its failure_id."""


def l0_draft(body: CauseIn, matches: list[dict]) -> dict:
    """The deterministic draft: failed checks name the cause; the closest past
    failure's fix backs it up. Works with AI off."""
    bad = [c for c in body.checks if c.result == "fault"]
    top = matches[0] if matches else None
    if bad:
        cause = bad[0].cause or bad[0].text
        conf = min(0.8, 0.4 + 0.15 * len(bad) + (0.1 if top else 0))
        why = f"{len(bad)} check{'s' if len(bad) > 1 else ''} found a problem: " + "; ".join(c.text for c in bad[:3]) + "."
    elif top:
        cause = f"Same as the {str(top['started_at'])[:10]} failure on {top['asset_code']}: {(top['fix'] or '').strip()[:160]}"
        conf = min(0.6, 0.2 + top["score"] * 0.4)
        why = "No check found a problem yet; the closest past failure is the best lead."
    else:
        cause, conf, why = "Not enough to say yet — finish the checks.", 0.1, "No check found a problem and nothing similar is on record."
    steps = [c.fix for c in bad if c.fix][:3]
    if top and top.get("fix"):
        steps.append(f"Compare with what fixed it last time: {top['fix'].strip()[:160]}")
    if not steps:
        steps = ["Finish the remaining checks", "Ask the agent with the readings you took"]
    if top:
        why += f" Closest past failure: {top['asset_code']} on {str(top['started_at'])[:10]} (match {round(top['score'] * 100)}%)."
    return {"likely_cause": cause, "confidence": round(conf, 2), "reasoning": why,
            "next_steps": steps[:4], "cites_similar": [top["failure_id"]] if top else [],
            "cites_drawings": []}


# A fitter is waiting at the panel: past this, the rule draft is the answer.
CAUSE_TIMEOUT = 20


def _gemini(prompt: str) -> dict:
    resp = ai.gemini_generate({
        "contents": [{"role": "user", "parts": [{"text": prompt}]}],
        "generationConfig": {"temperature": 0.2, "maxOutputTokens": 800,
                             "responseMimeType": "application/json", "responseSchema": SCHEMA,
                             "thinkingConfig": ai.thinking_off()}},
        timeout=CAUSE_TIMEOUT, retries=0)
    parts = (resp.get("candidates") or [{}])[0].get("content", {}).get("parts") or []
    return json.loads("".join(p.get("text", "") for p in parts))


def _clean(raw: dict, sim_ids: set, dwg_ids: set) -> dict:
    try:
        conf = max(0.0, min(1.0, float(raw.get("confidence") or 0)))
    except (TypeError, ValueError):
        conf = 0.0
    steps = [re.sub(r"\s+", " ", str(s)).strip()[:200] for s in (raw.get("next_steps") or []) if str(s).strip()]
    return {"likely_cause": str(raw.get("likely_cause") or "").strip()[:300] or "No cause offered.",
            "confidence": round(conf, 2), "reasoning": str(raw.get("reasoning") or "").strip()[:800],
            "next_steps": steps[:4],
            "cites_similar": [i for i in (raw.get("cites_similar") or []) if i in sim_ids],
            "cites_drawings": [d for d in (raw.get("cites_drawings") or []) if d in dwg_ids]}


@router.post("/cause")
def cause(body: CauseIn, request: Request, db: Session = Depends(get_db), user=Depends(current_user)):
    asset = visible_asset(db, body.asset_code, user)
    try:
        sim = similar.similar_failures(asset.code, body.failure_id, 3, db, user)
    except HTTPException:
        sim = similar.similar_failures(asset.code, None, 3, db, user)
    matches = sim.get("matches") or []
    dwgs = [d for d in drawings.for_asset(asset.code, body.location, db, user) if not d.get("superseded")][:8]
    # uploaded manuals + published SOPs ride along the same way drawings do
    mans = manuals.for_asset_rows(db, asset.code, body.location, user)[:6]
    sps = sops.for_asset_rows(db, asset.code, body.location, user)[:4]
    base = {"draft": True, "similar": matches, "drawings": dwgs, "manuals": mans, "sops": sps,
            "similar_mode": sim.get("mode")}
    docs = ([(d["id"], d["title"]) for d in dwgs] + [(f"manual:{m['id']}", m["title"]) for m in mans]
            + [(f"sop:{x['id']}", f"SOP {x['number'] or ''} {x['title']} — steps: "
                + "; ".join(st.get("text", "") for st in x["steps"][:8])[:600]) for x in sps])
    l0 = lambda note: {**base, **l0_draft(body, matches), "layer": "L0", "model": None, "provider": "rules", "note": note}
    if not body.ai or not ai._enabled():
        return l0(None if not body.ai else "AI is off on this deployment — rule-based draft.")
    try:
        ai._throttle(request.headers.get("cf-connecting-ip") or request.headers.get("x-forwarded-for", "")
                     .split(",")[0].strip() or (request.client.host if request.client else "?"))
    except HTTPException as e:
        return l0(e.detail)
    prompt = PROMPT.format(
        asset=f"{asset.code} {asset.name} ({asset.asset_class.name if asset.asset_class else ''})",
        symptom=body.symptom or "(not given)",
        checks="\n".join(f"- {c.text}: {c.result}" for c in body.checks) or "- none yet",
        similar=json.dumps([{k: m.get(k) for k in ("failure_id", "asset_code", "started_at", "fault_type", "description", "fix")}
                            for m in matches], default=str)[:3000] or "[]",
        drawings="\n".join(f"- {i}: {t}" for i, t in docs) or "- none")
    try:
        if not ai.gemini_on():
            return l0("Gemini is not configured — rule-based draft.")
        raw = _gemini(prompt)
    except (urllib.error.URLError, TimeoutError, KeyError, ValueError, IndexError):
        return l0("The AI service is busy — rule-based draft.")
    out = _clean(raw, {m["failure_id"] for m in matches}, {i for i, _ in docs})
    return {**base, **out, "layer": "L2", "model": ai._model(), "provider": ai.PROVIDER, "note": None}
