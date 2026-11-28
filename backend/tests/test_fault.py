# SPDX-License-Identifier: MIT
"""Find the fault: rule-based checks, the L0 cause draft with AI off, the L2 draft
with Gemini mocked (citations kept inside what it was shown), throttle → L0."""
import os
from datetime import datetime, timedelta

os.environ.setdefault("AMPS_AUTH", "0")

import pytest  # noqa: E402
from fastapi import HTTPException  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402
from sqlalchemy import select  # noqa: E402

from app.api import ai, fault, similar  # noqa: E402
from app.db import SessionLocal, init_db  # noqa: E402
from app.main import app  # noqa: E402
from app.models import Asset, AssetClass, Location, LocationKind, LogEntry, LogEntryType  # noqa: E402

NOW = datetime(2027, 6, 1, 9, 0)   # after test_similar's story, so these rows never rank there


@pytest.fixture(scope="module")
def client():
    init_db()
    with SessionLocal() as db:
        if db.scalar(select(Asset).where(Asset.code == "FF-PMP-01")) is None:
            site = Location(name="Fault Test Site", kind=LocationKind.SITE)
            cls = AssetClass(name="Fault Test Pump")
            db.add_all([site, cls])
            db.flush()
            a = Asset(code="FF-PMP-01", name="Fault pump", asset_class_id=cls.id, location_id=site.id)
            db.add(a)
            db.flush()
            old = LogEntry(at=NOW - timedelta(days=90), log_date=(NOW - timedelta(days=90)).date(),
                           type=LogEntryType.FAILURE, fault_type="Mechanical seal leak", asset=a,
                           text="pump seal leak water on floor", entered_by="t")
            db.add(old)
            db.flush()
            db.add(LogEntry(at=old.at + timedelta(hours=5), log_date=old.log_date, type=LogEntryType.RECTIFICATION,
                            rectifies_id=old.id, asset=a, action_taken="Seal kit replaced, coupling aligned",
                            text="Seal kit replaced", attended_by="Crew B", entered_by="t"))
            db.add(LogEntry(at=NOW, log_date=NOW.date(), type=LogEntryType.FAILURE, fault_type="Mechanical seal leak",
                            asset=a, text="seal leak again on pump", entered_by="t"))
            db.commit()
    with TestClient(app) as c:
        yield c


@pytest.fixture()
def ai_off(monkeypatch):
    monkeypatch.setattr(ai, "PROVIDER", "")
    monkeypatch.setattr(ai, "GEMINI_KEY", "")


def test_checks_start_with_safety_and_follow_the_symptom(client, ai_off):
    r = client.post("/api/fault/checks", json={"asset_code": "FF-PMP-01", "symptom": "Mechanical seal leak on the pump"})
    assert r.status_code == 200, r.text
    j = r.json()
    assert j["layer"] == "L0" and j["checks"][0]["id"] == "safety"
    assert any("seal" in c["text"].lower() for c in j["checks"]) and "seal" in j["matched"]
    assert len({c["id"] for c in j["checks"]}) == len(j["checks"])   # each check toggles on its own
    g = client.post("/api/fault/checks", json={"asset_code": "FF-PMP-01", "symptom": "something odd"}).json()
    assert len(g["checks"]) == 4 and g["matched"] == []   # safety + generic three
    assert client.post("/api/fault/checks", json={"asset_code": "NOPE-0", "symptom": "x"}).status_code == 404


def test_cause_with_ai_off_is_a_rule_draft(client, ai_off):
    body = {"asset_code": "FF-PMP-01", "symptom": "seal leak",
            "checks": [{"text": "Mechanical seal faces", "result": "fault", "cause": "Worn seal", "fix": "Replace seal kit"},
                       {"text": "Flush line", "result": "ok"}]}
    j = client.post("/api/fault/cause", json=body).json()
    assert j["draft"] is True and j["layer"] == "L0" and j["provider"] == "rules"
    assert j["likely_cause"] == "Worn seal" and "Replace seal kit" in j["next_steps"]
    assert j["similar"] and j["similar"][0]["fix"].startswith("Seal kit replaced")
    assert j["cites_similar"] == [j["similar"][0]["failure_id"]]


def test_cause_l2_keeps_citations_inside_what_it_saw(client, monkeypatch):
    monkeypatch.setattr(ai, "PROVIDER", "gemini")
    monkeypatch.setattr(ai, "GEMINI_KEY", "k-test")
    monkeypatch.setattr(similar, "embed_enabled", lambda: False)
    seen = {}

    def fake(prompt):
        seen["prompt"] = prompt
        return {"likely_cause": "Seal worn by misalignment", "confidence": 1.7, "reasoning": "r",
                "next_steps": ["Isolate", "Align"], "cites_similar": [999999, *ids()], "cites_drawings": ["made-up"]}
    ids = lambda: [m["failure_id"] for m in client.get("/api/similar", params={"asset_code": "FF-PMP-01"}).json()["matches"]]
    monkeypatch.setattr(fault, "_gemini", fake)
    j = client.post("/api/fault/cause", json={"asset_code": "FF-PMP-01", "symptom": "seal leak"}).json()
    assert j["layer"] == "L2" and j["draft"] is True and j["confidence"] == 1.0
    assert 999999 not in j["cites_similar"] and j["cites_drawings"] == []
    assert "Seal kit replaced" in seen["prompt"]


def test_throttle_or_ai_error_falls_back_to_l0(client, monkeypatch):
    monkeypatch.setattr(ai, "PROVIDER", "gemini")
    monkeypatch.setattr(ai, "GEMINI_KEY", "k-test")
    monkeypatch.setattr(similar, "embed_enabled", lambda: False)

    def busy(ip):
        raise HTTPException(429, "Too many questions — try again in a minute.")
    monkeypatch.setattr(ai, "_throttle", busy)
    j = client.post("/api/fault/cause", json={"asset_code": "FF-PMP-01", "symptom": "seal leak"}).json()
    assert j["layer"] == "L0" and "Too many" in j["note"]
    monkeypatch.setattr(ai, "_throttle", lambda ip: None)
    monkeypatch.setattr(fault, "_gemini", lambda p: (_ for _ in ()).throw(ValueError("bad json")))
    j = client.post("/api/fault/cause", json={"asset_code": "FF-PMP-01", "symptom": "seal leak"}).json()
    assert j["layer"] == "L0" and "busy" in j["note"]
