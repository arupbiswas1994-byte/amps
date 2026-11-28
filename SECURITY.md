# Security policy

## Reporting a vulnerability
Email **support@binihost.com** with "SECURITY" in the subject. Do not open a public issue.
Include what you found, how to reproduce it, and what it exposes.

| Step | Target |
|---|---|
| Acknowledge your report | 2 working days |
| First assessment and severity | 5 working days |
| Fix or mitigation for high/critical | 30 days |
| Credit (if you want it) | in the release notes |

## Supported versions
The latest release on `main` and the version running on amps.binihost.com.

## Scope
In scope: the AMPS backend API, the web app, the MCP server.
Out of scope: the public demo's sample data (it is synthetic), denial-of-service and volume tests, social engineering.

## How AMPS protects plant data
- Role-based access (admin, in-charge, supervisor, technician, viewer), every write in an append-only audit log.
- The edge gateway (Siemens S7 / Modbus) is **read-only** toward plant controllers by design.
- The public showcase runs on generated sample data only; operator data lives on the operator's own install.
- Secrets come from the environment or a vault, never the repository.
