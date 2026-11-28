# SPDX-License-Identifier: MIT
# Copyright (c) 2026 Arup Biswas
# AMPS - Asset & Preventive Maintenance System (https://github.com/arupbiswas1994-byte/amps)

"""One-click demo login: off unless AMPS_DEMO_USER is set; on, it signs in a
whole-department SUPERVISOR (never an admin) without any password."""
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select

from app.api import auth
from app.db import SessionLocal, init_db
from app.main import app
from app.models import User, UserRole


@pytest.fixture
def client():
    init_db()
    return TestClient(app)


def test_demo_off_by_default(client, monkeypatch):
    monkeypatch.setattr(auth, "AUTH_ON", True)
    monkeypatch.setattr(auth, "DEMO_USER", "")
    assert client.get("/api/auth/demo").json()["enabled"] is False
    assert client.post("/api/auth/demo").status_code == 404


def test_demo_login_is_a_supervisor(client, monkeypatch):
    monkeypatch.setattr(auth, "AUTH_ON", True)
    monkeypatch.setattr(auth, "DEMO_USER", "judge")
    auth.ensure_demo_user()
    auth.ensure_demo_user()  # idempotent
    assert client.get("/api/auth/demo").json()["enabled"] is True
    r = client.post("/api/auth/demo")
    assert r.status_code == 200
    assert r.json()["username"] == "judge" and r.json()["role"] == "supervisor"
    assert auth.COOKIE in r.cookies
    with SessionLocal() as db:
        users = db.scalars(select(User).where(User.username == "judge")).all()
        assert len(users) == 1 and users[0].role == UserRole.SUPERVISOR and users[0].line_id is None


# ---- auditor auto-login (evaluation site only) -------------------------------

def test_autologin_refused_on_login_only(monkeypatch):
    import importlib
    monkeypatch.setenv("AMPS_AUTH", "1")
    monkeypatch.setenv("AMPS_DEMO_USER", "judge")
    monkeypatch.setenv("AMPS_DEMO_AUTOLOGIN", "1")
    monkeypatch.setenv("AMPS_LOGIN_ONLY", "1")
    try:
        mod = importlib.reload(auth)
        assert mod.DEMO_AUTOLOGIN is False
    finally:
        for k in ("AMPS_AUTH", "AMPS_DEMO_USER", "AMPS_DEMO_AUTOLOGIN", "AMPS_LOGIN_ONLY"):
            monkeypatch.delenv(k, raising=False)
        importlib.reload(auth)


def test_autologin_off_by_default():
    assert auth.DEMO_AUTOLOGIN is False


def test_role_switch_needs_autologin(client, monkeypatch):
    monkeypatch.setattr(auth, "AUTH_ON", True)
    monkeypatch.setattr(auth, "DEMO_USER", "judge")
    monkeypatch.setattr(auth, "DEMO_AUTOLOGIN", False)
    auth.ensure_demo_user()
    assert "autologin" not in client.get("/api/auth/demo").json()
    assert client.post("/api/auth/demo?role=technician").status_code == 404


def test_autologin_roles_and_guards(client, monkeypatch):
    monkeypatch.setattr(auth, "AUTH_ON", True)
    monkeypatch.setattr(auth, "DEMO_USER", "judge")
    monkeypatch.setattr(auth, "DEMO_AUTOLOGIN", True)
    auth.ensure_demo_user()
    info = client.get("/api/auth/demo").json()
    assert info["autologin"] is True and {r["role"] for r in info["roles"]} == {"incharge", "supervisor", "technician"}
    r = client.post("/api/auth/demo")          # default = the auditor
    assert r.json()["username"] == "demo-auditor" and r.json()["role"] == "incharge"
    me = client.get("/api/auth/me").json()
    assert me["demo"] is True and me["devices_admin"] is True and me["demo_autologin"] is True
    # blocked: user management and password change
    assert client.get("/api/auth/users").status_code == 403
    assert client.post("/api/auth/change-password",
                       json={"current_password": "x", "new_password": "longenough1"}).status_code == 403
    r = client.post("/api/auth/demo?role=technician")
    assert r.json()["role"] == "technician"
    assert client.post("/api/auth/demo?role=admin").status_code == 422
