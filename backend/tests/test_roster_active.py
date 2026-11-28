"""GET /api/roster/active — the active weekly pattern with real names."""
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.api import roster
from app.api.auth import current_user
from app.db import get_db
from app.models import Base, RosterEntry, RosterPattern, ShiftCode, User, UserRole


def _client():
    engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
    Base.metadata.create_all(engine)
    Session = sessionmaker(bind=engine, autoflush=False)

    def _db():
        db = Session()
        try:
            yield db
        finally:
            db.close()

    app = FastAPI()
    app.include_router(roster.router, prefix="/api/roster")
    app.dependency_overrides[get_db] = _db
    app.dependency_overrides[current_user] = lambda: None
    return TestClient(app), Session


def test_no_active_pattern_is_empty():
    c, _ = _client()
    r = c.get("/api/roster/active")
    assert r.status_code == 200 and r.json()["people"] == []


def test_active_pattern_names_and_week():
    c, Session = _client()
    with Session() as db:
        db.add(RosterPattern(name="Old", is_active=False))
        pat = RosterPattern(name="Base", is_active=True, maintenance_window_shifts="N")
        db.add(pat)
        u = User(username="nm", full_name="N. Mehta", role=UserRole.TECHNICIAN)
        db.add(u)
        db.flush()
        db.add(RosterEntry(pattern=pat, user_id=u.id, weekday=0, shift=ShiftCode.NIGHT))
        db.add(RosterEntry(pattern=pat, user_id=u.id, weekday=6, shift=ShiftCode.REST))
        db.commit()
    out = c.get("/api/roster/active").json()
    assert out["name"] == "Base" and out["maintenance_window_shifts"] == ["N"]
    assert out["people"] == [{"name": "N. Mehta", "role": "technician", "week": ["N", "", "", "", "", "", "R"]}]
