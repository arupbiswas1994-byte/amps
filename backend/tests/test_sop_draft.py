# SPDX-License-Identifier: MIT
# Copyright (c) 2026 Arup Biswas
# AMPS - Asset & Preventive Maintenance System (https://github.com/arupbiswas1994-byte/amps)

"""SOP draft from a manual-page photo / spoken steps, Gemini mocked. Writes nothing."""
import os
import tempfile
import urllib.error

_tmp = tempfile.mkdtemp(prefix="amps-sopdraft-")
os.environ.setdefault("DATABASE_URL", f"sqlite:///{_tmp}/t.db")
os.environ.setdefault("AMPS_AUTH", "0")

import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402
from sqlalchemy import func, select  # noqa: E402

from app.api import ai, sops  # noqa: E402
from app.db import SessionLocal, init_db  # noqa: E402
from app.main import app  # noqa: E402
from app.models import Sop  # noqa: E402

JPEG = b"\xff\xd8\xff\xe0" + b"manual-page" * 40
RAW = {"title": "DG set monthly load test", "task": "Monthly check", "purpose": "Prove the set takes load.",
       "steps": [{"text": "Take a work permit and isolate the AMF panel", "note": "Hold point: IC sign"},
                 {"text": "  ", "note": ""}, {"text": "Run on load for 30 min", "note": "Record kW, PF"}],
       "safety": ["Ear defenders", ""], "tools": ["Clamp meter"], "source_note": "torque table unreadable"}


@pytest.fixture(scope="module")
def client():
    init_db()
    with TestClient(app) as c:
        yield c


@pytest.fixture(autouse=True)
def gemini(monkeypatch):
    monkeypatch.setattr(ai, "PROVIDER", "gemini")
    monkeypatch.setattr(ai, "GEMINI_KEY", "test")
    monkeypatch.setattr(ai, "_throttle", lambda ip: None)
    seen = {}

    def fake(prompt, photo):
        seen.update(prompt=prompt, photo=photo)
        return dict(RAW)
    monkeypatch.setattr(sops, "_draft_call", fake)
    return seen


def _count():
    with SessionLocal() as db:
        return db.scalar(select(func.count()).select_from(Sop))


def test_photo_draft_cleaned_and_nothing_saved(client, gemini):
    before = _count()
    r = client.post("/api/sops/draft-from-photo", data={"system": "DG", "text": ""},
                    files={"photo": ("page.jpg", JPEG, "image/jpeg")})
    assert r.status_code == 200, r.text
    d = r.json()["draft"]
    assert [s["text"] for s in d["steps"]] == ["Take a work permit and isolate the AMF panel", "Run on load for 30 min"]
    assert d["safety"] == ["Ear defenders"] and d["system"] == "DG"
    assert r.json()["note"] == "torque table unreadable"
    assert gemini["photo"][1] == "image/jpeg"
    assert _count() == before   # a draft is never written


def test_spoken_steps_without_photo(client, gemini):
    r = client.post("/api/sops/draft-from-photo", data={"text": "first isolate the panel then check the relay"})
    assert r.status_code == 200 and r.json()["draft"]["title"] == "DG set monthly load test"
    assert gemini["photo"] is None and "isolate the panel" in gemini["prompt"]


def test_needs_photo_or_words(client):
    assert client.post("/api/sops/draft-from-photo", data={"text": "hi"}).status_code == 422


def test_rejects_non_image(client):
    r = client.post("/api/sops/draft-from-photo", files={"photo": ("x.pdf", b"%PDF", "application/pdf")})
    assert r.status_code == 422


def test_ai_down_gives_manual_note(client, monkeypatch):
    def boom(p, ph):
        raise urllib.error.URLError("down")
    monkeypatch.setattr(sops, "_draft_call", boom)
    r = client.post("/api/sops/draft-from-photo", data={"text": "isolate, test, restore the breaker"})
    assert r.status_code == 200 and r.json()["draft"] is None and "by hand" in r.json()["note"]


def test_ai_off_gives_manual_note(client, monkeypatch):
    monkeypatch.setattr(ai, "GEMINI_KEY", "")
    monkeypatch.setattr(ai, "PROVIDER", "")
    r = client.post("/api/sops/draft-from-photo", data={"text": "isolate, test, restore the breaker"})
    assert r.status_code == 200 and r.json()["draft"] is None
