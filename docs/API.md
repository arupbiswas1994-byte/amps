# AMPS API — developer guide

The AMPS backend is a FastAPI app (`backend/app/main.py`). Every endpoint is
JSON over HTTP under `/api/…`. The full, machine-readable contract is
[`openapi.json`](openapi.json) in this folder (104 operations, regenerate with
the command at the bottom). For MCP (agent) access see [MCP.md](MCP.md).

## Run it locally (gives you live Swagger, no login)

```bash
cd backend && pip install -r requirements.txt
python seed.py                         # SQLite amps.db + synthetic demo data
uvicorn app.main:app --reload          # http://localhost:8000
```

- Swagger UI: http://localhost:8000/docs · ReDoc: `/redoc` · spec: `/openapi.json`
- Frontend: `cd frontend && npm install && npm run dev` (http://localhost:5173).
  Vite proxies `/api`, `/docs`, `/openapi.json` to `AMPS_DEV_API`
  (default `http://localhost:8000`), so the UI calls relative `/api/...` paths.
- `VITE_AMPS_DATA=live` makes the asset screens read the API instead of the
  bundled demo data (`frontend/src/api.js`).

## Auth

| Env | Effect |
|---|---|
| (unset) | Auth off — every request acts as a virtual admin. Local dev + CI default. |
| `AMPS_AUTH=1` | Writes need a session; reads are scoped to the user's line. |
| `AMPS_LOGIN_ONLY=1` | No open reads at all — signed-out callers get **401**. This is how amps.binihost.com runs. |
| `AMPS_SECRET` | Signing key for session tokens (set it, or sessions die on restart). |

Session = signed, expiring token in the HttpOnly cookie `amps_session`.

```bash
curl -c jar -H 'content-type: application/json' \
  -d '{"username":"…","password":"…"}' http://localhost:8000/api/auth/login
curl -b jar http://localhost:8000/api/auth/me
```

Roles: `admin` · `incharge` · `supervisor` · `technician` · `viewer`. Users are
scoped to one line (site) or unscoped (whole department). Scope is enforced in
the routers, not the UI — never rely on the UI to hide data.

## Endpoints by area

| Area (tag) | Main endpoints |
|---|---|
| **auth** | `POST /api/auth/login` · `logout` · `GET /api/auth/me` · `directory` · admin: `GET/POST /api/auth/users`, `POST …/users/{id}/reset-password`, `change-password` |
| **assets** | `GET /api/assets` (filters) · `GET/PATCH /api/assets/{code}` · `…/{code}/history` · `…/{code}/schedule` · `…/{code}/audit` · `PUT …/{code}/plan` · `POST /api/assets` · CSV `POST /api/assets/import` · `GET /api/lines` · `GET /api/risk` |
| **maintenance** (PM) | `GET /api/maintenance/due` · `GET /api/maintenance/schedule` · `POST /api/maintenance/complete/{schedule_id}` |
| **me** | `GET /api/me/today` — one call for the signed-in caller's own day: shift clock, PM due/overdue (own line), open job cards, open failures; 15s per-user cache, requires a session |
| **planned** (work plan + agencies) | `GET/POST /api/planned` · `PATCH/DELETE /api/planned/{pid}` · `POST …/{pid}/done` · `POST /api/planned/done` (bulk) · `summary` · `facets` · auto-plan `POST /api/planned/auto` (preview) → `…/auto/apply` · `GET/POST/PUT/DELETE /api/agencies` |
| **logbook** (log, job cards, failures) | `GET/POST /api/logbook` · `POST /api/logbook/bulk` · `…/{id}/versions` · `PUT …/{failure_id}/resolution` · attachments upload/link/get/delete · `open-failures-by-asset` · `failure-stats` · `bounds` · `checksheet-templates` · import |
| **failures** | `GET/POST /api/failures` · `POST …/{id}/close` · `GET /api/failures/stats` |
| **checksheets** | `GET/POST /api/checksheets/formats` · `GET/PUT/DELETE …/{fid}` · workflow `submit` · `approve` · `reject` · `withdraw` · `history` |
| **correspondence** (letters) | `GET /api/correspondence` · `GET …/{cid}` · `…/{cid}/file` · `POST …/{cid}/fetch` · `POST …/import` |
| **drawings** | `GET /api/drawings` · `…/{did}` · `…/{did}/file` · `for-asset` · `ai` · `POST …/{did}/fetch` · `…/{did}/confirm` |
| **tenders** | search + reader (`/api/tenders/search`, `read/{vol}/page/{n}`, `…/text/{n}`, `…/pdf`) · issues, clauses, links, notes (CRUD) · `issue/{iid}/trail` · `letters` · `failures` |
| **roster** | `GET /api/roster/work-package?for_date&shift` · `POST /api/roster/coverage` |
| **snap** (photo → fault report) | `POST /api/snap/analyze` · `POST /api/snap/submit` · `GET /api/snap/agencies` |
| **ai** | `POST /api/ai/ask` (Ask AMPS agent) · `POST /api/ai/plan/{draft_id}/apply` (the one AI write, confirmed by a person) · `GET /api/ai/status` · `GET /api/similar` |
| **ampsTalk** (IoT) | devices register/list/rotate token · `POST /api/talk/telemetry` · `GET /api/talk/readings` |
| **jobs** · **sync** · **qr** | `POST /api/jobs/enqueue` · `GET /api/jobs/status` · `GET/PUT /api/sync/status` · `GET /api/qr/{asset_code}.png` |
| live | WebSocket `/api/ws` — server pushes change events; UI refreshes on them (`frontend/src/live.jsx`) |
| misc | `GET /health` · `GET /` |

Request/response shapes, query params and enums: see `/docs` locally or
`openapi.json`.

## Rules for UI work

- Call relative `/api/...` paths only — never hard-code a host (`localhost:` in
  a production bundle breaks it).
- Assume **401** can come back on any call (login-only deployments) and send the
  user to login.
- Writes are scoped by the server; show the error message it returns.
- New endpoints: add a router in `backend/app/api/`, include it in `main.py`,
  add a test in `backend/tests/`, then regenerate `openapi.json`.

## Regenerate openapi.json

```bash
cd backend && python -c "import json; from app.main import app; \
json.dump(app.openapi(), open('../docs/openapi.json','w'), indent=1, ensure_ascii=False)"
```
