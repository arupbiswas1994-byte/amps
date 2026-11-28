# SPDX-License-Identifier: BUSL-1.1
# Copyright (c) 2026 Arup Biswas
# AMPS - Asset & Preventive Maintenance System (https://github.com/arupbiswas1994-byte/amps)

"""Draft a letter — a new letter or a reply, grounded in what is on record.

`POST /api/correspondence/draft` gathers the context a clerk would pull by hand:
the letter being answered, the letters it cites and the other letters on the same
asset (the thread), the asset's recent failures, its current drawings and — on an
operator build — the tender clauses already linked to those letters. Gemini (L2,
same per-IP throttle as the agent) writes the draft from that context only; else
the deterministic L0 template does. The answer lists what it cites so the page can
show each reference as a chip. Nothing is written and nothing is sent: the person
edits, then prints or copies it.
"""
import json
import re
import urllib.error
from datetime import date

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.api import ai, drawings
from app.api.assets import visible_asset
from app.api.auth import current_user
from app.api.correspondence import _letter
from app.db import get_db
from app.models import Correspondence, Location, LogEntry, LogEntryType

router = APIRouter()

MODE = {"letter": "letter", "email": "e-mail", "mom": "minutes of meeting"}
CODE = re.compile(r"\b[A-Z0-9]+(?:-[A-Z0-9]+){2,}\b")
# A clerk is waiting at the desk: past this, the template is the answer.
DRAFT_TIMEOUT = 20


class DraftIn(BaseModel):
    reply_to: int | None = None                       # correspondence id being answered
    asset_code: str | None = Field(None, max_length=120)
    failure_id: int | None = None
    to: str | None = Field(None, max_length=300)
    purpose: str = Field("", max_length=1500)          # what the letter should say, in the person's words
    refs: list[int] = Field(default_factory=list, max_length=8)   # letters the person wants cited
    ai: bool = True


def _codes(s: str | None) -> list[str]:
    return list(dict.fromkeys(CODE.findall(s or "")))


def _cites(text: str | None, rows: list[Correspondence], self_id: int | None) -> list[Correspondence]:
    if not text:
        return []
    return [r for r in rows if r.id != self_id and r.ref_no and len(r.ref_no) >= 6
            and re.search(rf"(^|[^A-Za-z0-9/]){re.escape(r.ref_no)}($|[^A-Za-z0-9/])", text)]


def _lt(c: Correspondence) -> dict:
    return {"id": c.id, "mode": c.mode, "ref_no": c.ref_no, "date": c.corr_date.isoformat() if c.corr_date else None,
            "subject": c.subject, "brief": (c.brief or "")[:400], "sender": c.sender, "recipient": c.recipient,
            "related_assets": c.related_assets}


def _ft(e: LogEntry) -> dict:
    return {"id": e.id, "log_date": e.log_date.isoformat(), "asset_code": e.asset.code if e.asset else None,
            "fault_type": e.fault_type, "text": (e.text or "")[:300], "restored": bool(e.ended_at)}


def _dt(d: date | str | None) -> str:
    if not d:
        return "—"
    d = date.fromisoformat(d) if isinstance(d, str) else d
    return d.strftime("%d.%m.%Y")


def _clauses(db: Session, letter_ids: list[int]) -> list[dict]:
    """Tender clauses linked (by a tender issue) to any of these letters — operator
    builds only; the demo build has no tender register, so this is empty there."""
    if not letter_ids:
        return []
    try:
        from app.api.tenders import IssueClause, IssueLink
        issues = select(IssueLink.issue_id).where(IssueLink.kind == "letter", IssueLink.ref_id.in_(letter_ids))
        rows = db.scalars(select(IssueClause).where(IssueClause.issue_id.in_(issues)).order_by(IssueClause.id).limit(5)).all()
    except (ImportError, SQLAlchemyError):
        db.rollback()
        return []
    return [{"id": c.id, "issue_id": c.issue_id, "vol": c.vol, "clause": c.clause, "topic": c.topic,
             "pdf_p": c.pdf_p, "extract": (c.extract or "")[:300]} for c in rows]


def gather(body: DraftIn, db: Session, user) -> dict:
    """Everything the draft may cite, line-scoped like the register it comes from."""
    reply = _letter(db, body.reply_to, user) if body.reply_to else None
    picked = []
    for i in body.refs:
        try:
            picked.append(_letter(db, i, user))
        except HTTPException:
            pass
    asset = visible_asset(db, body.asset_code, user) if body.asset_code else None
    failure = None
    if body.failure_id:
        failure = db.get(LogEntry, body.failure_id)
        if not failure or failure.type != LogEntryType.FAILURE or not failure.asset:
            raise HTTPException(404, "no such failure")
        fa = visible_asset(db, failure.asset.code, user, failure.asset.id)
        asset = asset or fa
    codes = list(dict.fromkeys(([asset.code] if asset else []) + _codes(reply.related_assets if reply else "")
                               + [c for p in picked for c in _codes(p.related_assets)]))

    q = select(Correspondence)
    if user.line_id is not None:
        q = q.where(Correspondence.line_id == user.line_id)
    pool = db.scalars(q.order_by(Correspondence.corr_date.desc().nullslast(), Correspondence.id.desc()).limit(400)).all()
    thread: list[Correspondence] = []
    for c in ([reply] if reply else []) + picked + _cites(reply.brief if reply else "", pool, reply.id if reply else None):
        if c and c not in thread:
            thread.append(c)
    for c in pool:   # the other letters on the same assets, newest first
        if len(thread) >= 8:
            break
        if c not in thread and codes and any(k in (c.related_assets or "") for k in codes):
            thread.append(c)

    fails = []
    if failure:
        fails.append(failure)
    if asset:
        for e in db.scalars(select(LogEntry).where(LogEntry.asset_id == asset.id, LogEntry.type == LogEntryType.FAILURE)
                            .order_by(LogEntry.at.desc()).limit(4)):
            if e not in fails:
                fails.append(e)
    dwgs = []
    if asset:
        dwgs = [{"id": d["id"], "title": d["title"], "status": d.get("status")}
                for d in drawings.for_asset(asset.code, "", db, user) if not d.get("superseded")][:5]
    return {"reply": reply, "picked": picked, "asset": asset, "failure": failure, "codes": codes,
            "letters": thread, "failures": fails[:4], "drawings": dwgs, "clauses": _clauses(db, [c.id for c in thread])}


AGENCY = re.compile(r"^\s*(\[[^\]]*\]\s*)?M/s\b", re.I)


def parties(ctx: dict, db: Session) -> tuple[str, str]:
    """Who writes and who receives when the person gave neither: a reply answers its
    sender; a new letter goes to the last outside agency on the thread, from the office
    that dealt with it (else the asset's own depot or site)."""
    reply, asset = ctx["reply"], ctx["asset"]
    if reply:
        return reply.recipient or "", reply.sender or ""
    for c in sorted(ctx["letters"], key=lambda c: (c.corr_date or date.min, c.id), reverse=True):
        if AGENCY.match(c.sender or ""):
            return c.recipient or "", c.sender
        if AGENCY.match(c.recipient or ""):
            return c.sender or "", c.recipient
    office = ""
    if asset:
        loc = db.get(Location, asset.location_id)
        office = asset.depot or (loc.name if loc else "")
    return office, ""


def l0_draft(body: DraftIn, ctx: dict) -> dict:
    """The template a section office uses: reference, what happened, what we ask."""
    reply, asset, failure = ctx["reply"], ctx["asset"], ctx["failure"]
    cite = list(dict.fromkeys(([reply] if reply else []) + ctx["picked"]))
    if not cite and ctx["letters"]:
        cite = ctx["letters"][:1]
    if reply:
        subject = "Re: " + re.sub(r"^\s*re:\s*", "", reply.subject or reply.ref_no or "your letter", flags=re.I)
    elif asset:
        subject = f"{asset.name} ({asset.code})" + (f" — {failure.fault_type}" if failure and failure.fault_type else "")
    else:
        subject = (body.purpose.strip().split(".")[0] or "Letter")[:120]
    paras = []
    if reply:
        paras.append(f"This is with reference to your {MODE.get(reply.mode, 'letter')} No. {reply.ref_no or '—'} "
                     f"dated {_dt(reply.corr_date)} regarding {re.sub(r'^(re:\s*)+', '', reply.subject or '', flags=re.I) or 'the above subject'}.")
    elif cite:
        paras.append("Please refer to the " + ("letter" if len(cite) == 1 else "letters") + " cited above.")
    if failure:
        paras.append(f"On {_dt(failure.log_date)}, {failure.asset.code} ({failure.asset.name}) recorded a failure"
                     + (f": {failure.fault_type}." if failure.fault_type else ".")
                     + (f" {(failure.text or '').strip()[:300]}" if failure.text else ""))
    if body.purpose.strip():
        paras.append(body.purpose.strip())
    if ctx["drawings"]:
        d = ctx["drawings"][0]
        paras.append(f"The relevant drawing is {d['title']}" + (f" ({d['status']})." if d.get("status") else "."))
    paras.append("You are requested to take necessary action and confirm the action taken in writing.")
    return {"subject": subject, "body": "\n\n".join(paras),
            "cites": {"letters": [c.id for c in cite], "failures": [failure.id] if failure else [],
                      "drawings": [ctx["drawings"][0]["id"]] if ctx["drawings"] else [], "clauses": []}}


SCHEMA = {"type": "OBJECT", "properties": {
    "subject": {"type": "STRING"}, "body": {"type": "STRING"},
    "cite_letters": {"type": "ARRAY", "items": {"type": "INTEGER"}},
    "cite_failures": {"type": "ARRAY", "items": {"type": "INTEGER"}},
    "cite_drawings": {"type": "ARRAY", "items": {"type": "STRING"}},
    "cite_clauses": {"type": "ARRAY", "items": {"type": "INTEGER"}}},
    "required": ["subject", "body", "cite_letters"]}

PROMPT = """You draft official correspondence for a maintenance section office.
Write {kind}. Use ONLY the facts below; never invent a reference number, date,
figure, name or commitment that is not given. Refer to a letter by its ref_no and
date exactly as given (e.g. "letter No. X dated 12.03.2026"), to a failure by asset
and date, never by an internal id. Formal, plain and short: 120-250 words, 2-4
paragraphs, no salutation, no signature, no "To"/"Ref"/"Subject" header lines (the
page adds those). End with what you ask the addressee to do.

Addressee: {to}
What the letter should say (the officer's words): {purpose}
{reply}
Letters on record (the thread): {letters}
Failures on record: {failures}
Drawings: {drawings}
Contract clauses linked to these letters: {clauses}

Reply in JSON: subject, body (paragraphs separated by a blank line), cite_letters
(ids of letters you referred to), cite_failures, cite_drawings, cite_clauses."""


def _gemini(prompt: str) -> dict:
    resp = ai.gemini_generate({
        "contents": [{"role": "user", "parts": [{"text": prompt}]}],
        "generationConfig": {"temperature": 0.3, "maxOutputTokens": 1200,
                             "responseMimeType": "application/json", "responseSchema": SCHEMA,
                             "thinkingConfig": ai.thinking_off()}},
        timeout=DRAFT_TIMEOUT, retries=0)
    parts = (resp.get("candidates") or [{}])[0].get("content", {}).get("parts") or []
    return json.loads("".join(p.get("text", "") for p in parts))


def _clean(raw: dict, ctx: dict) -> dict:
    keep = lambda xs, ok: list(dict.fromkeys(x for x in (xs or []) if x in ok))
    body = re.sub(r"\n{3,}", "\n\n", str(raw.get("body") or "").strip())[:4000]
    return {"subject": re.sub(r"\s+", " ", str(raw.get("subject") or "")).strip()[:200] or "Letter",
            "body": body or "No draft offered.",
            "cites": {"letters": keep(raw.get("cite_letters"), {c.id for c in ctx["letters"]}),
                      "failures": keep(raw.get("cite_failures"), {e.id for e in ctx["failures"]}),
                      "drawings": keep(raw.get("cite_drawings"), {d["id"] for d in ctx["drawings"]}),
                      "clauses": keep(raw.get("cite_clauses"), {c["id"] for c in ctx["clauses"]})}}


@router.post("/draft")
def draft_letter(body: DraftIn, request: Request, db: Session = Depends(get_db), user=Depends(current_user)):
    ctx = gather(body, db, user)
    reply = ctx["reply"]
    frm, to = parties(ctx, db)
    base = {"draft": True, "from": frm, "to": body.to or to, "assets": ctx["codes"],
            "context": {"letters": [_lt(c) for c in ctx["letters"]], "failures": [_ft(e) for e in ctx["failures"]],
                        "drawings": ctx["drawings"], "clauses": ctx["clauses"]}}

    def done(out: dict, layer: str, note: str | None) -> dict:
        by = {c.id: c for c in ctx["letters"]}
        refs = [by[i] for i in out["cites"]["letters"] if i in by]
        ref_line = "; ".join(f"({n}) {MODE.get(c.mode, 'letter').capitalize()} No. {c.ref_no or '—'} dt. {_dt(c.corr_date)}"
                             for n, c in enumerate(refs, 1))
        return {**base, **out, "ref_line": ref_line, "layer": layer, "note": note,
                "model": ai._model() if layer == "L2" else None, "provider": ai.PROVIDER if layer == "L2" else "rules"}

    l0 = lambda note: done(l0_draft(body, ctx), "L0", note)
    if not body.ai or not ai._enabled():
        return l0(None if not body.ai else "AI is off on this deployment — template draft.")
    try:
        ai._throttle(request.headers.get("cf-connecting-ip") or request.headers.get("x-forwarded-for", "")
                     .split(",")[0].strip() or (request.client.host if request.client else "?"))
    except HTTPException as e:
        return l0(e.detail)
    kind = (f"a reply to {MODE.get(reply.mode, 'letter')} No. {reply.ref_no} dated {_dt(reply.corr_date)}" if reply
            else "a new letter")
    prompt = PROMPT.format(
        kind=kind, to=base["to"] or "(not given)", purpose=body.purpose.strip() or "(not given — summarise the open issue)",
        reply=f"Replying to: {json.dumps(_lt(reply), default=str)}" if reply else "",
        letters=json.dumps([_lt(c) for c in ctx["letters"]], default=str)[:5000],
        failures=json.dumps([_ft(e) for e in ctx["failures"]], default=str)[:2000],
        drawings=json.dumps(ctx["drawings"])[:1000], clauses=json.dumps(ctx["clauses"])[:2000])
    try:
        if not ai.gemini_on():
            return l0("Gemini is not configured — template draft.")
        raw = _gemini(prompt)
    except (urllib.error.URLError, TimeoutError, KeyError, ValueError, IndexError):
        return l0("The AI service is busy — template draft.")
    return done(_clean(raw, ctx), "L2", None)
