# SPDX-License-Identifier: MIT
# Copyright (c) 2026 Arup Biswas
# AMPS - Asset & Preventive Maintenance System (https://github.com/arupbiswas1994-byte/amps)

"""Login-only deployments (AMPS_LOGIN_ONLY=1, needs AMPS_AUTH=1).

The default access model keeps READS open (QR walk-up viewer, public line
dashboard, read-only MCP). A deployment holding a real operator's data turns
that off: every HTTP, WebSocket and MCP request needs a valid session cookie,
except the few routes the login screen itself uses. Pure ASGI so it covers
WebSockets too, and it sits inside CORS so a 401 still carries CORS headers.
"""
import json

from starlette.requests import cookie_parser

from app.api import auth

OPEN_PATHS = {
    "/health",
    "/api/auth/login",
    "/api/auth/logout",
    "/api/auth/me",      # answers "viewer" when signed out; the SPA uses it to show the login screen
    "/api/auth/demo",    # reports enabled=false unless AMPS_DEMO_USER is set
}


def _cookie(scope) -> str | None:
    # cookie_parser unquotes: set_cookie quotes a token holding "=", as ours does
    for k, v in scope.get("headers") or []:
        if k == b"cookie":
            return cookie_parser(v.decode("latin-1")).get(auth.COOKIE)
    return None


class LoginGate:
    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if (not auth.LOGIN_ONLY or not auth.AUTH_ON or scope["type"] not in ("http", "websocket")
                or (scope["type"] == "http" and scope.get("method") == "OPTIONS")
                or scope.get("path") in OPEN_PATHS
                or auth.parse_token(_cookie(scope))):
            return await self.app(scope, receive, send)
        if scope["type"] == "websocket":
            return await send({"type": "websocket.close", "code": 4401})
        body = json.dumps({"detail": "login required"}).encode()
        await send({"type": "http.response.start", "status": 401,
                    "headers": [(b"content-type", b"application/json"),
                                (b"content-length", str(len(body)).encode())]})
        await send({"type": "http.response.body", "body": body})
