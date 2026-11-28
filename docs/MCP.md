# AMPS over MCP

`backend/app/mcp_server.py` exposes the Ask AMPS tools to any MCP client
(Claude, Antigravity, Cursor, …). Same tool list as the in-app agent
(`app.api.ai.TOOLS`). **All tools are read-only**; the one AI write
(`apply_plan`) is never exposed.

| Tool | What it returns | Args |
|---|---|---|
| `list_sites` | every site (line, substation, plant) with asset count | — |
| `search_assets` | assets by site / class / text / criticality (A/B/C) / past design life, with totals | `site, asset_class, text, criticality, past_design_life` |
| `overdue_pm` | overdue preventive maintenance, worst first, counts by site + class | `site, asset_class` |
| `failure_summary` | breakdowns in last N days: count, open, downtime, MTTR, rankings, repeat offenders | `site, asset_class, days` |
| `asset_history` | one asset + its recent logbook entries | `code, site` |
| `draft_pm_plan` | a DRAFT PM plan from failure history, criticality, design life | `site, asset_class` |

## Local (stdio) — recommended for development

Seed a local DB first (see [API.md](API.md)), then:

```bash
cd backend && python -m app.mcp_server
```

Client config (Claude Desktop / Claude Code / Cursor / Antigravity `mcp.json`):

```json
{
  "mcpServers": {
    "amps": {
      "command": "python",
      "args": ["-m", "app.mcp_server"],
      "cwd": "/path/to/amps-agentic/backend",
      "env": { "DATABASE_URL": "sqlite:///./amps.db" }
    }
  }
}
```

Claude Code one-liner (run from `backend/`):
`claude mcp add amps -- python -m app.mcp_server`

## Hosted (streamable HTTP)

Mounted at `/mcp` when the API runs with `AMPS_MCP_HTTP=1`.
`AMPS_MCP_TOKEN` (optional) requires `Authorization: Bearer <token>`.

Tools run as the **anonymous viewer** scope. On a deployment holding real
operator data, always set `AMPS_MCP_TOKEN` — without it `/mcp` would bypass
the login. amps.binihost.com does **not** expose `/mcp` today.
