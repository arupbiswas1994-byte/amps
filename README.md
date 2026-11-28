# ⚡ AMPS — Asset Maintenance & Preventive Scheduling

**Agentic AMPS: maintenance records for plants and depots.** It includes a QR-first asset register, preventive-maintenance plans and due lists, failures, job cards, a digital log book, checksheets, drawings and letters. An AI agent reads the plant's own records and answers from them. AMPS runs hosted or on a plant box, and works offline first.

| Where | What |
|---|---|
| [amps.binihost.com](https://amps.binihost.com) | Public demo with sample data only. One click: "Enter the demo" |
| [/features-audit/](https://amps.binihost.com/features-audit/) | Dated audit of every feature (live · demo · simulator · planned), generated from `frontend/src/features.jsx` on every build |
| [/pricing/](https://amps.binihost.com/pricing/) | Price list. The prices are proposed, the same as deck slide 12 |
| [/deck/](https://amps.binihost.com/deck/) | Pitch deck |
| support@binihost.com | Support, security reports and pilot enquiries |

**Author:** Arup Biswas, electrical engineer (industrial and rail maintenance) · **License:** MIT core + BSL 1.1 agentic layer, see [LICENSING.md](LICENSING.md).

---

## Why AMPS exists

Most maintenance departments run on scattered spreadsheets: one file per site, no single source of truth, no audit trail and no roll-up. AMPS replaces them with one register:

| Spreadsheet problem | AMPS answer |
|---|---|
| One file per site, endless reconciliation | One database with a location tree (Site → Section → Station → Bay) |
| Nobody knows which asset is which in the field | A QR tag on every asset: scan it to open the record and its history |
| PM tracked from memory | A PM engine with due, lapsed, awaiting-first-service and five-yearly states |
| Silent edits | Role-based access and an append-only audit trail |
| No management view | Dashboards and an agent that answers from the same counts |

## What is built

The current status is at **[/features-audit/](https://amps.binihost.com/features-audit/)**. It is generated from the same list the app shows, so it cannot drift from the app. At the last build, 37 of 45 features were live.

## Architecture

```
 phone / PC ──► React (Vite) ──REST/WS──► FastAPI (Python 3.11) ──► PostgreSQL
                  │                          │
                  │                          ├─ agent tools (ai.py) → Gemini / Gemma
                  │                          └─ MCP server (docs/MCP.md)
                  └─ two looks: Modern (ent/EntApp.jsx, default) · Classic (App.jsx)
 bigquery/  cross-site ML (BSL)   plant connectors (Siemens S7): commercial add-on, not in this repo
```

- Backend: FastAPI, SQLAlchemy and Alembic. Tests are in `backend/tests`.
- Frontend: React and Vite. `npm run build` first runs `scripts/prerender.mjs`, which writes the crawlable pages: pricing, the feature audit, robots and sitemap, and a static summary in `index.html`.
- Deploy: Docker Compose (`deploy/compose*.yaml`), k8s manifests (`deploy/k8s`) and static hosting for the demo.
- API: [docs/API.md](docs/API.md) · data model: [docs/data-model.md](docs/data-model.md) · MCP: [docs/MCP.md](docs/MCP.md).

**One count definition.** On every surface (dashboard, agent, printouts), "PM overdue" means routine *lapsed* PM. Two other states are counted separately: awaiting first service and five-yearly due. The canonical split is in `frontend/src/pmstat.js`, and `t_overdue_pm` in `backend/app/api/ai.py` mirrors it.

## Quickstart

Zero-config demo, using SQLite:
```bash
cd backend && pip install -r requirements.txt
python seed.py && uvicorn app.main:app --reload     # API :8000, docs at /docs
cd ../frontend && npm install && npm run dev          # UI :5173
```

Full stack:
```bash
docker compose -f deploy/compose.yaml up -d --build
```

Tests:
```bash
cd backend && python -m pytest tests -q
```

## Philosophy

1. **The register is the truth.** If it isn't in the system, it didn't happen.
2. **Field first.** The primary user is a technician with a phone and a QR sticker.
3. **Boring technology, dependable records.** Postgres, Python and React, maintainable for a decade.
4. **Generic core, configured instances.** AMPS ships with no operator data. Real operator data never goes into this repository or onto the public demo.

## Contributing

Read [CONTRIBUTING.md](CONTRIBUTING.md), [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md) and [SECURITY.md](SECURITY.md). The contributor agreement in [CLA.md](CLA.md) is a draft and not in force. Arup Biswas authors and maintains AMPS, and the binidev team contributes.

## License

Two licences, one repository. The full map is in [LICENSING.md](LICENSING.md).

- **Core** (asset register, QR, log book, PM plans, checksheets, job cards, roster, roles, audit, install): **MIT**, see [LICENSE](LICENSE). Free forever.
- **Agentic layer** (Ask AMPS agent, Snap & Report, SOP from a photo, letter drafting, similar-failure search, voice, MCP server, BigQuery ML): **Business Source License 1.1**, see [LICENSE-BSL](LICENSE-BSL). Read it, run it for evaluation, research, teaching and non-commercial use; production use needs a commercial licence. Each version turns MIT four years after release.

Each file says which applies in its `SPDX-License-Identifier` line. © 2026 Arup Biswas.
