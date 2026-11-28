# SPDX-License-Identifier: MIT
# Copyright (c) 2026 Arup Biswas
# AMPS - Asset & Preventive Maintenance System (https://github.com/arupbiswas1994-byte/amps)

"""Shift-clock helpers — framework-free, like app.engine.

AMPS_SHIFT_TIMES names each shift's clock window as HH-HH (24h, start
inclusive, end exclusive), e.g. the default "M=06-14,E=14-22,N=22-06,G=09-17".
N wraps past midnight (22:00 through 05:59 the next day).

G (General) is a ROSTER designation, not a clock window someone drifts into —
a General-shift person's code comes from the roster, not the clock — so
current_shift() only ever resolves to M/E/N; G is kept in the map purely for
shift_window()/shift_label() to describe it when some other rule (roster/role)
has already decided a user is General for the day.
"""
import os
from datetime import datetime
from zoneinfo import ZoneInfo

KOLKATA = ZoneInfo("Asia/Kolkata")

DEFAULT_SHIFT_TIMES = "M=06-14,E=14-22,N=22-06,G=09-17"

SHIFT_LABELS = {"M": "Morning", "E": "Evening", "N": "Night", "G": "General"}

AUTO_CODES = ("M", "E", "N")  # the clock ever resolves to one of these


def _parse_shift_times(raw: str) -> dict[str, tuple[int, int]]:
    out: dict[str, tuple[int, int]] = {}
    for part in (raw or "").split(","):
        part = part.strip()
        if not part or "=" not in part:
            continue
        code, _, span = part.partition("=")
        code = code.strip().upper()
        a, _, b = span.partition("-")
        try:
            out[code] = (int(a) % 24, int(b) % 24)
        except ValueError:
            continue
    return out


def _shift_times() -> dict[str, tuple[int, int]]:
    raw = os.environ.get("AMPS_SHIFT_TIMES", DEFAULT_SHIFT_TIMES)
    times = _parse_shift_times(raw)
    return times or _parse_shift_times(DEFAULT_SHIFT_TIMES)


def _in_window(minute_of_day: int, start_h: int, end_h: int) -> bool:
    start, end = start_h * 60, end_h * 60
    if start == end:
        return True   # a 24h window (degenerate config) always matches
    if start < end:
        return start <= minute_of_day < end
    return minute_of_day >= start or minute_of_day < end   # wraps midnight


def now_ist() -> datetime:
    return datetime.now(KOLKATA)


def current_shift(now: datetime | None = None) -> str:
    """M/E/N shift code covering `now` (Asia/Kolkata local time if `now` is
    naive or omitted; converted to it if `now` carries another tz). G is never
    auto-selected — see the module docstring."""
    if now is None:
        now = now_ist()
    elif now.tzinfo is not None:
        now = now.astimezone(KOLKATA)
    minute_of_day = now.hour * 60 + now.minute
    times = _shift_times()
    for code in AUTO_CODES:
        span = times.get(code)
        if span and _in_window(minute_of_day, *span):
            return code
    return "G"


def shift_window(code: str) -> tuple[str, str]:
    """HH:MM start/end strings for a shift code, from AMPS_SHIFT_TIMES."""
    a, b = _shift_times().get(code, (0, 0))
    return f"{a:02d}:00", f"{b:02d}:00"


def shift_label(code: str) -> str:
    return SHIFT_LABELS.get(code, code)


def minutes_left(now: datetime, code: str) -> int:
    """Minutes remaining in shift `code`, as seen from `now` (same clock
    `current_shift` used — pass the same `now`)."""
    if now.tzinfo is not None:
        now = now.astimezone(KOLKATA)
    start_h, end_h = _shift_times().get(code, (0, 0))
    minute_of_day = now.hour * 60 + now.minute
    end = end_h * 60
    if end_h <= start_h:              # the window wraps past midnight
        end += 24 * 60
        if minute_of_day < start_h * 60:
            minute_of_day += 24 * 60  # we're in the wrapped tail, past midnight
    return max(0, end - minute_of_day)
