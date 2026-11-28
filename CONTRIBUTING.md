# Contributing to AMPS

Thanks for helping. AMPS keeps maintenance records for real plants, so the bar is "a field crew can trust it".

## Before you start
- Open an issue first for anything bigger than a typo, so we can agree the shape.
- Read [LICENSING.md](LICENSING.md): it says which parts are MIT and which are BSL 1.1.
- Contributions to the commercial parts need the contributor agreement in [CLA.md](CLA.md).

## Run it
```bash
docker compose up -d            # backend + frontend + Postgres, sample data
cd backend && python -m pytest tests -q
cd frontend && npm ci && npm run build
```

## House rules
| Rule | Why |
|---|---|
| One change per pull request, with a test that proves it | reviewers can say yes fast |
| Additive database migrations only; never drop a column in the same release | plants upgrade on their own schedule |
| Never commit real plant data, names, phone numbers or keys; use the sample seed | the public demo must stay sample-only |
| Keep the dashboard, agent and landing on one definition for any count (e.g. `PM overdue` = routine PM lapsed) | two numbers for one thing destroys trust |
| Plain words in the UI; no jargon a technician would not use | the user is on a phone in a substation |
| New feature? add a row to `frontend/src/features.jsx` with an honest status | the public [feature audit](https://amps.binihost.com/features-audit/) is generated from it |

## Commit messages
Present tense, what changed and why, one line, then detail if needed.

## Conduct
See [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md). Security issues: [SECURITY.md](SECURITY.md), never a public issue.
