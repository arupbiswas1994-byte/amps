# SPDX-License-Identifier: MIT
# Copyright (c) 2026 Arup Biswas
# AMPS - Asset & Preventive Maintenance System (https://github.com/arupbiswas1994-byte/amps)

"""The agent's overdue_pm tool quotes the dashboard's headline (frontend/src/pmstat.js):
routine PM lapsed only; awaiting 1st service and 5-Yearly due are counted apart.
Before 29 Nov 2026 the dashboard said 249 and the agent said 339."""
from datetime import date, timedelta
from types import SimpleNamespace

from app.api import ai


def _s(code, state, never_done):
    due = date.today() - timedelta(days=10)
    return SimpleNamespace(asset_code=code, line="Test Line", state=state, never_done=never_done,
                           cycles={"Monthly": "never" if never_done else "overdue"},
                           cycle_due={"Monthly": due}, last_done=None if never_done else due)


class _NoAssets:
    def scalars(self, _q):
        return SimpleNamespace(all=lambda: [])


def test_headline_is_lapsed_only(monkeypatch):
    sched = [_s("A1", "overdue", False), _s("A2", "overdue", False),
             _s("A3", "overdue", True), _s("A4", "long_overdue", False),
             _s("A5", "due_soon", False)]
    monkeypatch.setattr(ai, "schedule_all", lambda db, user: sched)
    out = ai.t_overdue_pm(_NoAssets(), None)
    assert out["total_overdue_assets"] == 4
    assert out["pm_overdue_headline"] == 2
    assert out["split"] == {"lapsed": 2, "awaiting_first_service": 1, "five_yearly_due": 1}
