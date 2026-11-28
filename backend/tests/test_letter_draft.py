# SPDX-License-Identifier: MIT
"""Draft a letter: the L0 template with AI off (reply, thread, failure), the L2 draft
with Gemini mocked (citations kept inside the context it was shown), throttle → L0,
and 404s for letters/failures out of reach. Nothing is written."""
import os
from datetime import date, datetime

os.environ.setdefault("AMPS_AUTH", "0")

import pytest  # noqa: E402
from fastapi import HTTPException  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402
from sqlalchemy import func, select  # noqa: E402

from app.api import ai, letter_draft  # noqa: E402
from app.db import SessionLocal, init_db  # noqa: E402
from app.main import app  # noqa: E402
from app.models import (Asset, AssetClass, Correspondence, Location, LocationKind,  # noqa: E402
                        LogEntry, LogEntryType)

CODE = "LD-TRF-01"
IDS = {}


@pytest.fixture(scope="module")
def client():
    init_db()
    with SessionLocal() as db:
        if db.scalar(select(Asset).where(Asset.code == CODE)) is None:
            site = Location(name="Letter Test Site", kind=LocationKind.SITE)
            cls = AssetClass(name="Letter Test Transformer")
            db.add_all([site, cls])
            db.flush()
            a = Asset(code=CODE, name="Aux transformer 1", asset_class_id=cls.id, location_id=site.id)
            db.add(a)
            db.flush()
            db.add(LogEntry(at=datetime(2027, 7, 2, 10), log_date=date(2027, 7, 2), type=LogEntryType.FAILURE,
                            fault_type="Buchholz alarm", asset=a, text="Buchholz alarm on aux transformer 1", entered_by="t"))
            db.add_all([
                Correspondence(mode="letter", ref_no="LD/TPS/2027/011", corr_date=date(2027, 7, 3),
                               subject="Buchholz alarm on aux transformer", related_assets=CODE,
                               brief="Vendor to attend and take an oil sample.", sender="SSE/Power", recipient="M/s Test Vendor"),
                Correspondence(mode="email", ref_no="TV/SR/2027/090", corr_date=date(2027, 7, 6),
                               subject="Re: Buchholz alarm", related_assets=CODE,
                               brief="Ref: LD/TPS/2027/011. Oil sample taken; DGA report awaited.",
                               sender="M/s Test Vendor", recipient="SSE/Power"),
            ])
            db.commit()
        IDS["first"] = db.scalar(select(Correspondence.id).where(Correspondence.ref_no == "LD/TPS/2027/011"))
        IDS["reply"] = db.scalar(select(Correspondence.id).where(Correspondence.ref_no == "TV/SR/2027/090"))
        IDS["fail"] = db.scalar(select(LogEntry.id).where(LogEntry.fault_type == "Buchholz alarm", LogEntry.text.like("%aux transformer 1")))
    with TestClient(app) as c:
        yield c


@pytest.fixture()
def ai_off(monkeypatch):
    monkeypatch.setattr(ai, "PROVIDER", "")
    monkeypatch.setattr(ai, "GEMINI_KEY", "")


def _count():
    with SessionLocal() as db:
        return db.scalar(select(func.count()).select_from(Correspondence))


def test_reply_template_cites_the_letter_and_its_thread(client, ai_off):
    before = _count()
    r = client.post("/api/correspondence/draft", json={"reply_to": IDS["reply"], "failure_id": IDS["fail"],
                                                        "purpose": "Please send the DGA report within 7 days."})
    assert r.status_code == 200, r.text
    j = r.json()
    assert j["draft"] is True and j["layer"] == "L0" and j["provider"] == "rules"
    assert j["subject"] == "Re: Buchholz alarm" and j["to"] == "M/s Test Vendor"
    ids = [x["id"] for x in j["context"]["letters"]]
    assert ids[:2] == [IDS["reply"], IDS["first"]]          # the reply, then the letter it cites
    assert j["cites"]["letters"] == [IDS["reply"]] and "TV/SR/2027/090" in j["ref_line"]
    assert j["cites"]["failures"] == [IDS["fail"]] and CODE in j["assets"]
    assert "TV/SR/2027/090 dated 06.07.2027 regarding Buchholz alarm." in j["body"] and "DGA report within 7 days" in j["body"]
    assert j["from"] == "SSE/Power"
    assert _count() == before                                # a draft writes nothing


def test_new_letter_on_asset_prefills_from_and_to(client, ai_off):
    j = client.post("/api/correspondence/draft", json={"asset_code": CODE}).json()
    assert j["layer"] == "L0"
    assert j["from"] == "SSE/Power" and j["to"] == "M/s Test Vendor"     # the last agency on the thread
    j = client.post("/api/correspondence/draft", json={"asset_code": CODE, "to": "AEE/Depot"}).json()
    assert j["to"] == "AEE/Depot"                                         # what the person typed wins


def test_l2_keeps_citations_inside_the_context(client, monkeypatch):
    monkeypatch.setattr(ai, "PROVIDER", "gemini")
    monkeypatch.setattr(ai, "GEMINI_KEY", "k-test")
    monkeypatch.setattr(ai, "_throttle", lambda ip: None)
    seen = {}

    def fake(prompt):
        seen["prompt"] = prompt
        return {"subject": "Re: Buchholz alarm — DGA report", "body": "Para one.\n\n\n\nPara two.",
                "cite_letters": [IDS["reply"], 999999, IDS["first"]], "cite_failures": [IDS["fail"], 1],
                "cite_drawings": ["made-up"], "cite_clauses": [7]}
    monkeypatch.setattr(letter_draft, "_gemini", fake)
    j = client.post("/api/correspondence/draft", json={"asset_code": CODE, "purpose": "chase the DGA report"}).json()
    assert j["layer"] == "L2" and j["draft"] is True and j["body"] == "Para one.\n\nPara two."
    assert j["cites"] == {"letters": [IDS["reply"], IDS["first"]], "failures": [IDS["fail"]], "drawings": [], "clauses": []}
    assert "LD/TPS/2027/011" in seen["prompt"] and "(1) E-mail No. TV/SR/2027/090" in j["ref_line"]


def test_throttle_or_ai_error_falls_back_to_template(client, monkeypatch):
    monkeypatch.setattr(ai, "PROVIDER", "gemini")
    monkeypatch.setattr(ai, "GEMINI_KEY", "k-test")

    def busy(ip):
        raise HTTPException(429, "Too many questions — try again in a minute.")
    monkeypatch.setattr(ai, "_throttle", busy)
    j = client.post("/api/correspondence/draft", json={"asset_code": CODE}).json()
    assert j["layer"] == "L0" and "Too many" in j["note"]
    monkeypatch.setattr(ai, "_throttle", lambda ip: None)
    monkeypatch.setattr(letter_draft, "_gemini", lambda p: (_ for _ in ()).throw(TimeoutError()))
    j = client.post("/api/correspondence/draft", json={"asset_code": CODE}).json()
    assert j["layer"] == "L0" and "busy" in j["note"] and j["subject"].startswith("Aux transformer 1")


def test_out_of_reach_is_404(client, ai_off):
    assert client.post("/api/correspondence/draft", json={"reply_to": 99999999}).status_code == 404
    assert client.post("/api/correspondence/draft", json={"failure_id": 99999999}).status_code == 404
    assert client.post("/api/correspondence/draft", json={"asset_code": "NOPE-0-0"}).status_code == 404
