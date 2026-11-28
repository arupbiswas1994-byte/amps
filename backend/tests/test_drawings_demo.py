# SPDX-License-Identifier: MIT
"""Drawings on the neutral build: no operator register → the synthetic Demo
Industries register, its code patterns resolved to asset ids, sheets served."""
import os

os.environ.setdefault("AMPS_AUTH", "0")

from pathlib import Path  # noqa: E402

import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402
from sqlalchemy import select  # noqa: E402

from app.api import drawings  # noqa: E402
from app.db import SessionLocal, init_db  # noqa: E402
from app.main import app  # noqa: E402
from app.models import Asset, AssetClass, Location, LocationKind  # noqa: E402


@pytest.fixture()
def client(monkeypatch, tmp_path):
    init_db()
    with SessionLocal() as db:
        if db.scalar(select(Asset).where(Asset.code == "CWT-BS-CWP-01")) is None:
            site = Location(name="Booster Station", kind=LocationKind.SITE)
            cls = AssetClass(name="Clear Water Pump (drawings test)")
            db.add_all([site, cls])
            db.flush()
            db.add_all([Asset(code=c, name=c, asset_class_id=cls.id, location_id=site.id)
                        for c in ("CWT-BS-CWP-01", "CWT-BS-CWP-02", "ZZZ-NOT-IN-ANY-01")])
            db.commit()
    monkeypatch.setattr(drawings, "DATA", tmp_path / "absent.json")   # no operator register
    drawings._register.cache_clear()
    with TestClient(app) as c:
        yield c
    drawings._register.cache_clear()


def test_list_is_the_demo_register(client):
    r = client.get("/api/drawings")
    assert r.status_code == 200, r.text
    j = r.json()
    assert "Demo Industries" in j["line"]
    assert len(j["drawings"]) >= 10
    assert all(d["id"].startswith("demo-") and d["on_server"] and d["ext"] == "svg" for d in j["drawings"])
    assert not any("match" in d for d in j["drawings"])


def test_patterns_resolve_to_assets(client):
    rows = client.get("/api/drawings/for-asset", params={"code": "CWT-BS-CWP-01"}).json()
    ids = [d["id"] for d in rows]
    assert "demo-cwt-bs-pid-ab" in ids and "demo-cwt-cwp-om-manual" in ids
    assert "demo-cwt-bs-pid-r1" not in ids   # superseded issue is not served (trust rule, 24 Nov)
    assert client.get("/api/drawings/for-asset", params={"code": "ZZZ-NOT-IN-ANY-01"}).json() == []


def test_viewer_detail_siblings_and_file(client):
    d = client.get("/api/drawings/demo-cwt-bs-pid-ab").json()
    assert {a["code"] for a in d["linked"]} >= {"CWT-BS-CWP-01", "CWT-BS-CWP-02"}
    assert d["siblings"] == []   # superseded r1 hidden by the trust rule
    f = client.get("/api/drawings/demo-cwt-bs-pid-ab/file")
    assert f.status_code == 200 and f.headers["content-type"].startswith("image/svg+xml")
    assert b"Demo Industries" in f.content
    assert client.post("/api/drawings/demo-cwt-bs-pid-ab/fetch").json()["state"] == "ready"


def test_operator_register_wins(client, monkeypatch, tmp_path):
    real = tmp_path / "drawings.json"
    real.write_text('{"line": "Op", "source": "s", "built": "b", "drawings": []}')
    monkeypatch.setattr(drawings, "DATA", real)
    drawings._register.cache_clear()
    assert client.get("/api/drawings").json()["drawings"] == []


def test_demo_sheets_are_synthetic():
    reg = Path(drawings.DEMO / "drawings_demo.json").read_text()
    for word in ("Metro", "KMRCL", "Green Line", "Kolkata"):
        assert word not in reg
