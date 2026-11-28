# SPDX-License-Identifier: MIT
# Copyright (c) 2026 Arup Biswas
# AMPS - Asset & Preventive Maintenance System (https://github.com/arupbiswas1994-byte/amps)

"""AMPS_LOGIN_ONLY=1: nothing but the login screen's own routes answers without a session."""
import pytest
from fastapi.testclient import TestClient
from starlette.websockets import WebSocketDisconnect

from app.api import auth
from app.db import init_db
from app.main import app


@pytest.fixture
def client(monkeypatch):
    init_db()
    monkeypatch.setattr(auth, "AUTH_ON", True)
    monkeypatch.setattr(auth, "LOGIN_ONLY", True)
    return TestClient(app)


def test_reads_need_a_session(client):
    for path in ("/api/assets", "/api/logbook", "/api/correspondence", "/api/qr/X1.png", "/docs"):
        assert client.get(path).status_code == 401, path


def test_login_screen_routes_stay_open(client):
    assert client.get("/health").status_code == 200
    me = client.get("/api/auth/me")
    assert me.status_code == 200 and me.json()["login_only"] is True
    assert client.get("/api/auth/demo").status_code == 200


def test_forged_or_missing_cookie_is_refused(client):
    client.cookies.set(auth.COOKIE, "bm9ib2R5fDk5OTk5OTk5OTk=.bad")
    assert client.get("/api/assets").status_code == 401


def test_session_passes(client):
    auth.ensure_admin()
    client.cookies.set(auth.COOKIE, auth.make_token("admin"))
    assert client.get("/api/assets").status_code == 200


def test_real_login_cookie_passes(client):
    """The cookie as a browser sends it back: quoted by set_cookie, since the token holds '='."""
    import os
    auth.ensure_admin()
    pw = os.environ.get("AMPS_ADMIN_PASSWORD", "admin")
    r = client.post("/api/auth/login", json={"username": "admin", "password": pw})
    assert r.status_code == 200
    raw = r.headers["set-cookie"].split(";")[0]
    c2 = TestClient(app)
    assert c2.get("/api/assets", headers={"cookie": raw}).status_code == 200


def test_websocket_refused_without_session(client):
    with pytest.raises(WebSocketDisconnect):
        with client.websocket_connect("/api/ws") as ws:
            ws.receive_text()


def test_off_by_default(monkeypatch):
    init_db()
    monkeypatch.setattr(auth, "AUTH_ON", True)
    monkeypatch.setattr(auth, "LOGIN_ONLY", False)
    assert TestClient(app).get("/api/auth/me").status_code == 200
    assert TestClient(app).get("/api/assets").status_code == 200
