# SPDX-License-Identifier: MIT
# Copyright (c) 2026 Arup Biswas
# AMPS - Asset & Preventive Maintenance System (https://github.com/arupbiswas1994-byte/amps)

"""Drawing trust: As Built only for the AI, review copies and superseded issues never
served, an unmarked drawing shown as not confirmed until an in-charge confirms it."""
import json

import pytest
from fastapi.testclient import TestClient

from app.api import auth, drawings
from app.db import init_db
from app.main import app


def _d(i, stage="", kind="drawing", superseded=False):
    return {"id": f"drawing{i:04d}xyz", "sn": i, "title": f"T{i}", "kind": kind, "stage": stage, "superseded": superseded,
            "latest": stage == "As Built", "asset_ids": [], "cls": "HT", "system": "HT·33kV", "location": "PS",
            "ext": "pdf", "file": f"{i}.pdf", "size": 1, "date": "", "dtype": "", "section": "", "remarks": "", "folder": ""}


@pytest.fixture
def client(tmp_path, monkeypatch):
    reg = [_d(1, "As Built"), _d(2, "Final", superseded=True), _d(3, "Review copy (with comments)", superseded=True),
           _d(4, "Final"), _d(5), _d(6, kind="manual"), _d(7, "Review copy (with comments)")]
    f = tmp_path / "drawings.json"
    f.write_text(json.dumps({"line": "Green Line", "source": "test", "built": "today", "drawings": reg}))
    monkeypatch.setattr(drawings, "DATA", f)
    drawings._register.cache_clear()
    init_db()
    from app.db import SessionLocal
    with SessionLocal() as db:
        drawings._verdicts(db)
        db.query(drawings.DrawingStage).delete()
        db.commit()
    monkeypatch.setattr(auth, "AUTH_ON", True)
    auth.ensure_admin()
    c = TestClient(app)
    c.cookies.set(auth.COOKIE, auth.make_token("admin"))
    yield c
    drawings._register.cache_clear()


def test_trust_levels_and_hidden_issues(client):
    rows = {r["sn"]: r["trust"] for r in client.get("/api/drawings").json()["drawings"]}
    assert rows == {1: "asbuilt", 4: "final", 5: "unconfirmed", 6: "manual"}
    assert client.get(f"/api/drawings/{_d(3)['id']}").status_code == 404
    assert [r["sn"] for r in client.get("/api/drawings/ai").json()] == [1]


def test_incharge_confirms_as_built_then_ai_reads_it(client):
    did = _d(5)["id"]
    r = client.post(f"/api/drawings/{did}/confirm", json={"stage": "As Built"})
    assert r.status_code == 200 and r.json()["trust"] == "asbuilt" and r.json()["confirmed_by"] == "admin"
    assert sorted(x["sn"] for x in client.get("/api/drawings/ai").json()) == [1, 5]
    assert client.post(f"/api/drawings/{_d(4)['id']}/confirm", json={"stage": "Drop"}).status_code == 200
    assert 4 not in {x["sn"] for x in client.get("/api/drawings").json()["drawings"]}
    assert client.post(f"/api/drawings/{_d(6)['id']}/confirm", json={"stage": "As Built"}).status_code == 422
    assert client.post(f"/api/drawings/{did}/confirm", json={"stage": "Final"}).status_code == 422
