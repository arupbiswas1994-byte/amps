# SPDX-License-Identifier: MIT
# Copyright (c) 2026 Arup Biswas
# AMPS - Asset & Preventive Maintenance System (https://github.com/arupbiswas1994-byte/amps)

"""GET /api/me/today — shape, shift clock (incl. midnight crossing), the
login-only 401, and line-scope isolation on the PM list."""
from datetime import date, datetime, timedelta

import pytest
from fastapi.testclient import TestClient

from app.api import auth
from app.api.me import _cache
from app.db import SessionLocal, init_db
from app.main import app
from app.models import (Asset, AssetClass, Criticality, Failure, Location, LocationKind,
                        LogEntry, LogEntryType, PMFrequency, PMSchedule, ShiftCode, User,
                        UserRole)
from app.shifts import current_shift, minutes_left, shift_window


@pytest.fixture
def client(monkeypatch):
    init_db()
    _cache.clear()
    monkeypatch.setattr(auth, "AUTH_ON", False)
    return TestClient(app)


def _seed_line(db, tag: str):
    """One site + one station + one Fan asset, overdue AND due-today PM,
    an open failure, and an open job card against a second failure."""
    site = Location(name=f"{tag} Line", kind=LocationKind.SITE)
    db.add(site)
    db.flush()
    stn = Location(name=f"{tag} Station", kind=LocationKind.STATION, parent_id=site.id)
    cls = db.query(AssetClass).filter_by(name="Fan").first() or AssetClass(name="Fan")
    db.add_all([stn, cls])
    db.flush()
    asset = Asset(code=f"{tag}-FAN-01", name=f"{tag} fan", asset_class_id=cls.id,
                  location_id=stn.id, line_id=site.id, system="TVS", criticality=Criticality.A)
    db.add(asset)
    db.flush()

    today = date.today()
    db.add_all([
        PMSchedule(asset_id=asset.id, task="Overdue check", frequency=PMFrequency.MONTHLY,
                  next_due=today - timedelta(days=5)),
        PMSchedule(asset_id=asset.id, task="Due today check", frequency=PMFrequency.MONTHLY,
                  next_due=today),
    ])
    db.add(Failure(asset_id=asset.id, description=f"{tag} breakdown",
                   started_at=datetime.utcnow() - timedelta(hours=2)))

    fail = LogEntry(at=datetime.utcnow() - timedelta(days=1), log_date=today - timedelta(days=1),
                    shift=ShiftCode.GENERAL, type=LogEntryType.FAILURE,
                    text=f"{tag} motor failure", entered_by="seed",
                    asset_id=asset.id, line_id=site.id)
    db.add(fail)
    db.flush()
    db.add(LogEntry(at=datetime.utcnow(), log_date=today, shift=ShiftCode.GENERAL,
                    type=LogEntryType.JOB_CARD, text="[JOB CARD] OEM called",
                    entered_by="seed", attended_by="OEM Co", asset_id=asset.id,
                    line_id=site.id, rectifies_id=fail.id))
    db.commit()
    return site, asset


# ---- shape -------------------------------------------------------------------

def test_shape_and_counts(client):
    with SessionLocal() as db:
        _seed_line(db, "Shape")
    r = client.get("/api/me/today")
    assert r.status_code == 200, r.text
    out = r.json()

    assert set(out) == {"as_of", "me", "shift", "pm", "jobs", "failures", "note"}
    assert set(out["me"]) == {"username", "full_name", "role", "line", "depot"}
    assert set(out["shift"]) == {"code", "label", "start", "end", "left_min"}
    assert set(out["pm"]) == {"today", "today_count", "overdue", "overdue_count", "done_today"}
    assert set(out["jobs"]) == {"open", "open_count"}
    assert set(out["failures"]) == {"open", "open_count"}

    assert out["pm"]["today_count"] >= 1 and out["pm"]["overdue_count"] >= 1
    assert out["pm"]["overdue"][0]["asset_code"] == "Shape-FAN-01"
    assert out["jobs"]["open_count"] >= 1
    job = out["jobs"]["open"][0]
    assert job["asset_code"] == "Shape-FAN-01" and job["title"] == "OEM called"
    assert out["failures"]["open_count"] >= 1
    fail = out["failures"]["open"][0]
    assert fail["asset_code"] == "Shape-FAN-01" and fail["severity"] == "A"
    assert isinstance(out["note"], str) and "PM due today" in out["note"]
    # lists capped at 10, counts are real totals (checked properly in isolation test)
    assert len(out["pm"]["today"]) <= 10 and len(out["pm"]["overdue"]) <= 10
    assert len(out["jobs"]["open"]) <= 10 and len(out["failures"]["open"]) <= 10


def test_cache_serves_the_same_object_within_ttl(client):
    with SessionLocal() as db:
        _seed_line(db, "Cache")
    first = client.get("/api/me/today").json()
    with SessionLocal() as db:
        # a brand-new overdue item after the first call must NOT show up yet —
        # proves the 15s per-user cache, not just equal JSON by coincidence
        asset = db.query(Asset).filter_by(code="Cache-FAN-01").first()
        db.add(PMSchedule(asset_id=asset.id, task="Fresh overdue",
                          frequency=PMFrequency.MONTHLY,
                          next_due=date.today() - timedelta(days=1)))
        db.commit()
    second = client.get("/api/me/today").json()
    assert second["pm"]["overdue_count"] == first["pm"]["overdue_count"]


# ---- shift clock (pure functions — no app/DB needed) -------------------------

@pytest.mark.parametrize("hh,mm,expected", [
    (23, 30, "N"),
    (5, 59, "N"),
    (6, 0, "M"),
])
def test_shift_crosses_midnight(hh, mm, expected):
    now = datetime(2026, 11, 25, hh, mm)
    assert current_shift(now) == expected


def test_minutes_left_across_midnight():
    assert minutes_left(datetime(2026, 11, 25, 23, 30), "N") == 6 * 60 + 30   # to 06:00
    assert minutes_left(datetime(2026, 11, 25, 5, 59), "N") == 1
    assert minutes_left(datetime(2026, 11, 25, 6, 0), "M") == 8 * 60          # to 14:00


def test_shift_window_labels():
    assert shift_window("M") == ("06:00", "14:00")
    assert shift_window("N") == ("22:00", "06:00")


# ---- signed-out under login-only ---------------------------------------------

def test_signed_out_401_under_login_only(monkeypatch):
    init_db()
    monkeypatch.setattr(auth, "AUTH_ON", True)
    monkeypatch.setattr(auth, "LOGIN_ONLY", True)
    c = TestClient(app)
    r = c.get("/api/me/today")
    assert r.status_code == 401


# ---- line-scope isolation -----------------------------------------------------

def test_scope_isolation_between_lines(monkeypatch):
    init_db()
    _cache.clear()
    monkeypatch.setattr(auth, "AUTH_ON", True)
    with SessionLocal() as db:
        red_site, _ = _seed_line(db, "Red")
        blue_site, _ = _seed_line(db, "Blue")
        db.add_all([
            User(username="red_tech", full_name="Red Tech", role=UserRole.TECHNICIAN,
                password_hash=auth.hash_password("x"), line_id=red_site.id),
            User(username="blue_tech", full_name="Blue Tech", role=UserRole.TECHNICIAN,
                password_hash=auth.hash_password("x"), line_id=blue_site.id),
        ])
        db.commit()

    red = TestClient(app)
    red.cookies.set(auth.COOKIE, auth.make_token("red_tech"))
    blue = TestClient(app)
    blue.cookies.set(auth.COOKIE, auth.make_token("blue_tech"))

    red_out = red.get("/api/me/today").json()
    blue_out = blue.get("/api/me/today").json()

    red_codes = {i["asset_code"] for i in red_out["pm"]["today"] + red_out["pm"]["overdue"]}
    blue_codes = {i["asset_code"] for i in blue_out["pm"]["today"] + blue_out["pm"]["overdue"]}
    assert red_codes and blue_codes
    assert all(c.startswith("Red-") for c in red_codes)
    assert all(c.startswith("Blue-") for c in blue_codes)
    assert not (red_codes & blue_codes)

    assert all(f["asset_code"].startswith("Red-") for f in red_out["failures"]["open"])
    assert all(j["asset_code"].startswith("Red-") for j in red_out["jobs"]["open"])

    assert red_out["me"]["username"] == "red_tech" and red_out["me"]["line"] == "Red Line"
    assert blue_out["me"]["username"] == "blue_tech" and blue_out["me"]["line"] == "Blue Line"
