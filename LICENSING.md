# Licensing map

AMPS is open core. One repository, two licences; every source file names its own in the
`SPDX-License-Identifier` line at the top. Where this page and a file header disagree, the header wins.

| Part | Licence | What you may do |
|---|---|---|
| **Core**: asset register, QR tags, log book, PM plans and due lists, checksheets, job cards, failures, drawings and manuals register, letters register, roster and shifts, roles and audit log, rules-only risk badge and fault-finding checks, CSV import, Docker Compose and k8s install | MIT ([LICENSE](LICENSE)) | Anything, including commercial use. Free forever. |
| **Agentic layer**: the files listed below | BSL 1.1 ([LICENSE-BSL](LICENSE-BSL)) | Read, change, run for evaluation, research, teaching and other non-commercial use. A business or public body running it to maintain its own assets, or anyone hosting it for others, needs a commercial licence. Each version becomes MIT four years after its release. |
| **Not in this repository**: plant connectors (Siemens S7 / Modbus edge gateway), trained models and their training data, prompt and evaluation sets, customer data | Commercial | Sold as add-ons and hosted plans; see `/pricing/` on the demo site. |

## Rules
1. Code released under MIT stays MIT. A part can move from BSL to MIT by a dated note on this page, never the other way.
2. Contributions are accepted under the contributor terms in [CLA.md](CLA.md).
3. The public demo (amps.binihost.com) runs on generated sample data only.

## BSL 1.1 files
- `backend/app/api/ai.py`
- `backend/app/api/autoplan.py`
- `backend/app/api/letter_draft.py`
- `backend/app/api/similar.py`
- scripts/embed_failures.py
- scripts/vertex_check.py
- `backend/app/api/snap.py`
- `backend/app/api/talk.py`
- `backend/app/api/vertex.py`
- `backend/app/mcp_server.py`
- `backend/app/sop_gen.py`
- `bigquery/agent/questions.sql`
- `bigquery/failure_fields_ml.sql`
- `bigquery/failure_fields.sql`
- `bigquery/gemini_go.sh`
- `bigquery/remote_model.sql`
- `bigquery/risk_model.sql`
- `frontend/src/aihub.jsx`
- `frontend/src/ask.jsx`
- `frontend/src/ent/agent.jsx`
- `frontend/src/ent/letterdraft.jsx`
- `frontend/src/ent/snap.jsx`
- `frontend/src/modern/AgentDock.jsx`
- `frontend/src/modern/magic.jsx`
- `frontend/src/similar.jsx`
- `frontend/src/snap.jsx`
- `frontend/src/voice.jsx`
