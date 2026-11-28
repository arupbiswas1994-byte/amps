# SPDX-License-Identifier: MIT
# Copyright (c) 2026 Arup Biswas
# AMPS - Asset & Preventive Maintenance System (https://github.com/arupbiswas1994-byte/amps)

"""'My day' — one call for the signed-in operator's own screen: their shift
clock, the PM due on their line today (plus the overdue backlog), the job
cards still open against their failures, and the open failures themselves.

Every list is reused straight off the modules that already own it and scope
it (maintenance.due_query, logbook's failure/job-card chain maps, failures
_scoped) — nothing here is a second copy of that logic, and nothing is
written: nothing in this file calls db.add/db.commit.
"""
import time
from datetime import date

from fastapi import APIRouter, Depends
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.auth import current_user, scope_location_ids
from app.api.failures import _scoped as _failures_scoped
from app.api.logbook import _drop_superseded, _jobcard_map, _recovery_map
from app.api.maintenance import due_query
from app.db import get_db
from app.models import Asset, Failure, LogEntry, LogEntryType, WorkOrder, WorkOrderType
from app.shifts import current_shift, minutes_left, now_ist, shift_label, shift_window

router = APIRouter()

# Per-user response cache: the whole point is this endpoint gets hammered by
# the landing screen on every nav, and the PM/job-card/failure maps above are
# each a full-table-ish scan. 15s is short enough nothing goes stale that an
# operator would notice, long enough to flatten the repeat-load spikes.
_CACHE_TTL = 15.0
_cache: dict[str, tuple[float, "MeTodayOut"]] = {}


def _cache_get(key: str):
    hit = _cache.get(key)
    if hit and hit[0] > time.monotonic():
        return hit[1]
    _cache.pop(key, None)
    return None


def _cache_set(key: str, value: "MeTodayOut") -> None:
    _cache[key] = (time.monotonic() + _CACHE_TTL, value)


class MeInfo(BaseModel):
    username: str
    full_name: str
    role: str
    line: str | None = None
    depot: str | None = None


class ShiftInfo(BaseModel):
    code: str
    label: str
    start: str
    end: str
    left_min: int


class PMItem(BaseModel):
    id: int
    asset_code: str
    asset_name: str | None = None
    title: str
    due: date


class PMSection(BaseModel):
    today: list[PMItem]
    today_count: int
    overdue: list[PMItem]
    overdue_count: int
    done_today: int


class JobItem(BaseModel):
    id: int
    asset_code: str | None = None
    title: str
    date: date
    status: str
    attended_by: str | None = None


class JobsSection(BaseModel):
    open: list[JobItem]
    open_count: int


class FailureItem(BaseModel):
    id: int
    asset_code: str
    title: str
    raised_at: str
    severity: str


class FailuresSection(BaseModel):
    open: list[FailureItem]
    open_count: int


class MeTodayOut(BaseModel):
    as_of: str
    me: MeInfo
    shift: ShiftInfo
    pm: PMSection
    jobs: JobsSection
    failures: FailuresSection
    note: str


def _pm_section(db: Session, user) -> PMSection:
    items = due_query(db, horizon_days=0)
    scope = scope_location_ids(db, user)
    if scope is not None:
        in_scope = {a.code for a in db.scalars(
            select(Asset).where(Asset.location_id.in_(scope))).all()}
        items = [i for i in items if i.asset_code in in_scope]
    name_q = select(Asset.code, Asset.name)
    if scope is not None:
        name_q = name_q.where(Asset.location_id.in_(scope))
    name_by_code = dict(db.execute(name_q).all())

    today_items = [i for i in items if i.overdue_days == 0]
    # oldest (most overdue) first — the triage order a coordinator works down
    overdue_items = sorted((i for i in items if i.overdue_days > 0),
                          key=lambda i: -i.overdue_days)

    def _out(i):
        return PMItem(id=i.schedule_id, asset_code=i.asset_code,
                     asset_name=name_by_code.get(i.asset_code), title=i.task, due=i.next_due)

    wo_q = select(WorkOrder).where(WorkOrder.type == WorkOrderType.PREVENTIVE,
                                   WorkOrder.closed_at.isnot(None))
    if scope is not None:
        wo_q = wo_q.join(Asset, WorkOrder.asset_id == Asset.id).where(Asset.location_id.in_(scope))
    today = date.today()
    done_today = sum(1 for w in db.scalars(wo_q).all()
                     if w.closed_at and w.closed_at.date() == today)

    return PMSection(today=[_out(i) for i in today_items[:10]], today_count=len(today_items),
                     overdue=[_out(i) for i in overdue_items[:10]], overdue_count=len(overdue_items),
                     done_today=done_today)


def _jobs_section(db: Session, user) -> tuple[JobsSection, list]:
    fail_q = select(LogEntry).where(LogEntry.type == LogEntryType.FAILURE)
    if user.line_id is not None:
        fail_q = fail_q.where((LogEntry.line_id == user.line_id) | (LogEntry.line_id.is_(None)))
    fails = _drop_superseded(db, db.scalars(fail_q).all())
    jc_map = _jobcard_map(db, fails)      # failure head id -> its active job card
    rec_map = _recovery_map(db, fails)    # failure head id -> its active rectification
    # a job card is "open" while its failure is not yet rectified
    open_cards = sorted((jc_map[hid] for hid in jc_map if hid not in rec_map),
                       key=lambda e: e.at)

    def _out(e: LogEntry):
        title = (e.text or "").removeprefix("[JOB CARD] ") or e.text
        return JobItem(id=e.id, asset_code=e.asset.code if e.asset_id else None,
                      title=title, date=e.log_date, status="open", attended_by=e.attended_by)

    return JobsSection(open=[_out(e) for e in open_cards[:10]], open_count=len(open_cards)), open_cards


def _failures_section(db: Session, user) -> tuple[FailuresSection, list]:
    q = _failures_scoped(select(Failure).where(Failure.ended_at.is_(None))
                         .order_by(Failure.started_at.asc()), db, user)
    open_fails = db.scalars(q).all()

    def _out(f: Failure):
        return FailureItem(id=f.id, asset_code=f.asset.code, title=f.description,
                           raised_at=f.started_at.isoformat(), severity=f.asset.criticality.value)

    return FailuresSection(open=[_out(f) for f in open_fails[:10]],
                          open_count=len(open_fails)), open_fails


@router.get("/today", response_model=MeTodayOut)
def me_today(db: Session = Depends(get_db), user=Depends(current_user)):
    """Everything a signed-in operator needs to start their shift, in one call."""
    cached = _cache_get(user.username)
    if cached is not None:
        return cached

    now = now_ist()
    code = current_shift(now)
    start, end = shift_window(code)

    pm = _pm_section(db, user)
    jobs, _open_cards = _jobs_section(db, user)
    failures, open_fails = _failures_section(db, user)

    note = (f"{pm.today_count} PM due today, {pm.overdue_count} overdue, "
            f"{failures.open_count} failures open")
    note += f" — oldest on {open_fails[0].asset.code}." if open_fails else "."

    out = MeTodayOut(
        as_of=now.strftime("%Y-%m-%dT%H:%M"),
        me=MeInfo(username=user.username, full_name=user.full_name, role=user.role.value,
                 line=user.line.name if getattr(user, "line", None) else None,
                 depot=getattr(user, "depot", None)),
        shift=ShiftInfo(code=code, label=shift_label(code), start=start, end=end,
                       left_min=minutes_left(now, code)),
        pm=pm, jobs=jobs, failures=failures, note=note,
    )
    _cache_set(user.username, out)
    return out
