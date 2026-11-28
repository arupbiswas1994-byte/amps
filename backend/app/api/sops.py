# SPDX-License-Identifier: MIT
# Copyright (c) 2026 Arup Biswas
# AMPS - Asset & Preventive Maintenance System (https://github.com/arupbiswas1994-byte/amps)

"""SOPs — Standard Operating Procedures, the sibling of checksheet formats.

An SOP is the "how" behind a checksheet's "what": numbered steps, safety/PPE,
tools, and references to the manuals and drawings it relies on. Lifecycle:
    draft → (approve, in-charge) → published
Editing a PUBLISHED SOP forks a new draft version (same slug) that archives the
old one when approved, so the floor always has one live issue. A checksheet
format links its SOP by slug (checksheet_formats.sop_slug). Viewers read only
published SOPs; writers author drafts; INCHARGE/ADMIN approve. Every step is
written to the audit trail. /{id}/print is the A4 sheet the fitter carries,
/{id}/pdf the same sheet as a real PDF download. POST /from-checksheet/{id}
drafts an SOP from a checksheet format's items (app/sop_gen.py, no AI).
POST /draft-from-photo reads a photo of a manual page and/or spoken or typed
steps and returns an SOP DRAFT for the editor (Gemini); nothing is saved until
a writer saves it, and it stays a draft until an in-charge approves."""
import base64
import json
import os
import re
import urllib.error
from datetime import date, datetime
from html import escape

from fastapi import APIRouter, Depends, Form, HTTPException, Request, UploadFile
from fastapi.responses import HTMLResponse, Response
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from app import sop_gen
from app.api import ai
from app.api.auth import current_user, current_writer, is_anonymous, optional_user
from app.api.manuals import find_asset, in_scope, linked_assets, matches_asset, patterns, scoped
from app.db import audit, get_db
from app.models import AuditLog, ChecksheetFormat, ChecksheetStatus, Manual, Sop, UserRole

router = APIRouter()

STATUSES = ("draft", "published", "archived")


# ---- schemas ---------------------------------------------------------------

class Step(BaseModel):
    text: str = Field(min_length=1, max_length=1000)
    note: str = Field("", max_length=500)       # caution / hold point / reading to record


class Ref(BaseModel):
    kind: str = Field("manual", pattern="^(manual|drawing|other)$")
    id: str = Field("", max_length=120)          # manual id, drawing id; blank for free text
    label: str = Field("", max_length=240)


class SopIn(BaseModel):
    title: str = Field(min_length=1, max_length=240)
    number: str | None = Field(None, max_length=40)
    system: str | None = Field(None, max_length=80)
    asset_class: str | None = Field(None, max_length=120)
    asset_codes: str | None = Field(None, max_length=2000)
    task: str | None = Field(None, max_length=160)
    purpose: str | None = Field(None, max_length=4000)
    steps: list[Step] = Field(default_factory=list, max_length=200)
    safety: list[str] = Field(default_factory=list, max_length=50)
    tools: list[str] = Field(default_factory=list, max_length=50)
    refs: list[Ref] = Field(default_factory=list, max_length=50)


class ApproveIn(BaseModel):
    effective_date: date | None = None


class LinkIn(BaseModel):
    format_ids: list[int] = Field(default_factory=list, max_length=100)


# ---- helpers ---------------------------------------------------------------

def _slugify(s: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", s.lower()).strip("-")[:70] or "sop"


def _j(raw: str | None) -> list:
    try:
        v = json.loads(raw or "[]")
        return v if isinstance(v, list) else []
    except (TypeError, ValueError):
        return []


def _strs(xs: list[str]) -> str:
    return json.dumps([s.strip()[:300] for s in xs if s and s.strip()], ensure_ascii=False)


def _is_writer(user) -> bool:
    return not is_anonymous(user) and getattr(user, "role", None) != UserRole.VIEWER


def _approver(user=Depends(current_user)):
    if user.role not in (UserRole.INCHARGE, UserRole.ADMIN):
        raise HTTPException(403, "approving an SOP needs an in-charge or admin account")
    return user


def _formats(db: Session, s: Sop, user) -> list[dict]:
    q = scoped(select(ChecksheetFormat).where(ChecksheetFormat.sop_slug == s.slug,
                                              ChecksheetFormat.status != ChecksheetStatus.ARCHIVED),
               ChecksheetFormat, user)
    return [{"id": f.id, "label": f.label, "title": f.title, "status": getattr(f.status, "value", f.status), "version": f.version}
            for f in db.scalars(q.order_by(ChecksheetFormat.label))]


def _refs(db: Session, s: Sop) -> list[dict]:
    """References with a resolved title + link target where the id is known."""
    out = []
    for r in _j(s.refs_json):
        if not isinstance(r, dict):
            continue
        r = {"kind": r.get("kind") or "other", "id": str(r.get("id") or ""), "label": r.get("label") or ""}
        if r["kind"] == "manual" and r["id"].isdigit():
            m = db.get(Manual, int(r["id"]))
            if m and not m.retracted:
                r["label"] = r["label"] or m.title
            else:
                r["missing"] = True
        out.append(r)
    return out


def _out(s: Sop, db: Session | None = None, user=None, full: bool = False) -> dict:
    d = {"id": s.id, "slug": s.slug, "number": s.number, "title": s.title, "system": s.system,
         "asset_class": s.asset_class, "asset_codes": s.asset_codes, "task": s.task, "purpose": s.purpose,
         "steps": [x if isinstance(x, dict) else {"text": str(x), "note": ""} for x in _j(s.steps_json)],
         "safety": _j(s.safety_json), "tools": _j(s.tools_json), "refs": _j(s.refs_json),
         "version": s.version, "status": s.status, "supersedes_id": s.supersedes_id,
         "effective_date": s.effective_date.isoformat() if s.effective_date else None,
         "line_id": s.line_id, "created_by": s.created_by,
         "created_at": s.created_at.isoformat() if s.created_at else None,
         "updated_at": s.updated_at.isoformat() if s.updated_at else None,
         "approved_by": s.approved_by, "approved_at": s.approved_at.isoformat() if s.approved_at else None}
    if full and db is not None:
        d["refs"] = _refs(db, s)
        d["checksheets"] = _formats(db, s, user)
        d["linked"] = linked_assets(db, s, user)
    return d


def _get(db: Session, sid: int, user) -> Sop:
    s = db.get(Sop, sid)
    if not s or not in_scope(s, user) or (s.status != "published" and not _is_writer(user)):
        raise HTTPException(404, "SOP not found")
    return s


def _fill(s: Sop, body: SopIn):
    s.title = body.title.strip()
    for k in ("number", "system", "asset_class", "asset_codes", "task", "purpose"):
        setattr(s, k, (getattr(body, k) or "").strip() or None)
    s.steps_json = json.dumps([{"text": x.text.strip(), **({"note": x.note.strip()} if x.note.strip() else {})}
                               for x in body.steps if x.text.strip()], ensure_ascii=False)
    s.safety_json = _strs(body.safety)
    s.tools_json = _strs(body.tools)
    s.refs_json = json.dumps([r.model_dump() for r in body.refs if r.id or r.label], ensure_ascii=False)


def published(db: Session, user) -> list[Sop]:
    q = scoped(select(Sop).where(Sop.status == "published"), Sop, user)
    return list(db.scalars(q.order_by(Sop.system, Sop.title)))


# ---- read ------------------------------------------------------------------

@router.get("")
def list_sops(status: str | None = None, db: Session = Depends(get_db), user=Depends(optional_user)):
    """The SOP library. Anonymous/viewer: published only. Writers also see drafts."""
    q = scoped(select(Sop), Sop, user)
    if status:
        if status not in STATUSES:
            raise HTTPException(422, "unknown status")
        if status != "published" and not _is_writer(user):
            return []
        q = q.where(Sop.status == status)
    elif _is_writer(user):
        q = q.where(Sop.status != "archived")
    else:
        q = q.where(Sop.status == "published")
    rows = db.scalars(q.order_by(Sop.system, Sop.title, Sop.version.desc())).all()
    linked = {}
    for f in db.scalars(select(ChecksheetFormat).where(ChecksheetFormat.sop_slug.isnot(None),
                                                       ChecksheetFormat.status != ChecksheetStatus.ARCHIVED)):
        linked.setdefault(f.sop_slug, []).append(f.label)
    return [{**_out(s), "checksheets": linked.get(s.slug, [])} for s in rows]


@router.get("/ai")
def ai_sops(db: Session = Depends(get_db), user=Depends(current_user)):
    """Published SOPs, compact — what the AI layer may cite (steps as text)."""
    return [{"id": f"sop:{s.id}", "number": s.number, "title": s.title, "asset_class": s.asset_class,
             "asset_codes": patterns(s.asset_codes), "task": s.task,
             "safety": _j(s.safety_json)[:6], "steps": [x.get("text") for x in _j(s.steps_json) if isinstance(x, dict)][:20]}
            for s in published(db, user)]


def for_asset_rows(db: Session, code: str, location: str, user) -> list[dict]:
    a = find_asset(db, code, location, user)
    if not a:
        return []
    return [_out(s) for s in published(db, user) if matches_asset(s, a)]


@router.get("/for-asset")
def for_asset(code: str, location: str = "", db: Session = Depends(get_db), user=Depends(optional_user)):
    """Published SOPs for one asset — the asset page's SOPs card."""
    return for_asset_rows(db, code, location, user)


@router.get("/{sid}")
def get_sop(sid: int, db: Session = Depends(get_db), user=Depends(optional_user)):
    s = _get(db, sid, user)
    return _out(s, db, user, full=True)


@router.get("/{sid}/history")
def history(sid: int, db: Session = Depends(get_db), user=Depends(current_user)):
    s = _get(db, sid, user)
    ids = [x.id for x in db.scalars(select(Sop).where(Sop.slug == s.slug))]
    rows = db.scalars(select(AuditLog).where(AuditLog.entity == "sop", AuditLog.entity_id.in_(ids))
                      .order_by(AuditLog.at.desc()))
    return [{"at": r.at.isoformat(), "actor": r.actor, "action": r.action, "detail": r.detail} for r in rows]


@router.get("/{sid}/print", response_class=HTMLResponse)
def print_sop(sid: int, embed: bool = False, autoprint: bool = False,
              db: Session = Depends(get_db), user=Depends(optional_user)):
    """The printable A4 SOP: header block, safety box, numbered steps with a
    tick + initials column, references, records, linked checksheets, sign-off.
    embed=1 hides the button bar (the in-app viewer); autoprint=1 opens the
    browser's print dialog on load."""
    s = _get(db, sid, user)
    return HTMLResponse(render_print(_out(s, db, user, full=True), embed=embed, autoprint=autoprint))


def _filename(s: Sop) -> str:
    base = re.sub(r"[^A-Za-z0-9._-]+", "-", f"{s.number or s.slug}-v{s.version}").strip("-")
    return f"{base or 'sop'}{'-DRAFT' if s.status != 'published' else ''}.pdf"


@router.get("/{sid}/pdf")
def pdf_sop(sid: int, inline: bool = False, db: Session = Depends(get_db), user=Depends(optional_user)):
    """The SOP as an A4 PDF (the same sheet as /print), for download or archive."""
    from app.sop_pdf import render_pdf
    s = _get(db, sid, user)
    body = render_pdf(_out(s, db, user, full=True), org=os.environ.get("AMPS_ORG", "").strip())
    disp = "inline" if inline else "attachment"
    return Response(body, media_type="application/pdf",
                    headers={"Content-Disposition": f'{disp}; filename="{_filename(s)}"',
                             "Cache-Control": "private, no-store"})


# ---- write -----------------------------------------------------------------

@router.post("", status_code=201)
def create_sop(body: SopIn, db: Session = Depends(get_db), user=Depends(current_writer)):
    s = Sop(slug=_slugify(body.number or body.title), version=1, status="draft",
            line_id=getattr(user, "line_id", None), created_by=user.username)
    if db.scalar(scoped(select(Sop).where(Sop.slug == s.slug), Sop, user)):
        s.slug = f"{s.slug[:60]}-{datetime.utcnow():%H%M%S}"
    _fill(s, body)
    db.add(s); db.flush()
    audit(db, "sop", s.id, "created", detail=f"{s.title} v{s.version} ({len(body.steps)} steps)", actor=user.username)
    db.commit(); db.refresh(s)
    return _out(s, db, user, full=True)


# ---- AI draft from a manual page photo / spoken steps -----------------------

PHOTO_MIME = ("image/jpeg", "image/png", "image/webp")
PHOTO_MAX = 8 * 1024 * 1024
DRAFT_SCHEMA = {
    "type": "OBJECT",
    "properties": {
        "title": {"type": "STRING", "description": "short SOP title, e.g. 'DG set monthly load test'"},
        "task": {"type": "STRING", "description": "the job in a few words, e.g. 'Monthly check'"},
        "purpose": {"type": "STRING", "description": "one or two sentences: what this procedure is for"},
        "steps": {"type": "ARRAY", "items": {"type": "OBJECT", "properties": {
            "text": {"type": "STRING", "description": "one action, imperative"},
            "note": {"type": "STRING", "description": "caution, hold point or reading to record; empty if none"}},
            "required": ["text"]}},
        "safety": {"type": "ARRAY", "items": {"type": "STRING"}, "description": "PPE, isolation, permits"},
        "tools": {"type": "ARRAY", "items": {"type": "STRING"}, "description": "tools, meters, materials"},
        "source_note": {"type": "STRING", "description": "what was unreadable or assumed; empty if nothing"},
    },
    "required": ["title", "steps"],
}
DRAFT_PROMPT = (
    "You are a maintenance engineer's assistant in AMPS, an asset-maintenance system for "
    "electrical and industrial plant. Turn the material below into a Standard Operating "
    "Procedure: numbered, one action per step, in the order the work is done, with the "
    "cautions and hold points from the source kept as step notes. Use ONLY what the photo "
    "of the manual page and the technician's words say; never invent ratings, values or "
    "torque figures. Safety and PPE first. If part of the page is unreadable, say so in "
    "source_note. Reply in English.\n\nSystem: {system}\nAsset class: {asset_class}\n"
    "Technician's words (spoken or typed): {text}"
)


def _draft_call(prompt: str, photo: tuple[bytes, str] | None) -> dict:
    parts = [{"text": prompt}]
    if photo:
        parts.insert(0, {"inline_data": {"mime_type": photo[1], "data": base64.b64encode(photo[0]).decode()}})
    resp = ai.gemini_generate({
        "contents": [{"role": "user", "parts": parts}],
        "generationConfig": {"temperature": 0.2, "maxOutputTokens": 2048,
                             "responseMimeType": "application/json", "responseSchema": DRAFT_SCHEMA,
                             "thinkingConfig": ai.thinking_off()},
    })
    out = (resp.get("candidates") or [{}])[0].get("content", {}).get("parts") or []
    return json.loads("".join(p.get("text", "") for p in out))


def _clean_draft(raw: dict, system: str, asset_class: str) -> dict:
    s = lambda v, n: str(v or "").strip()[:n]
    steps = [{"text": s(x.get("text"), 1000), "note": s(x.get("note"), 500)}
             for x in (raw.get("steps") or [])[:200] if isinstance(x, dict) and s(x.get("text"), 1000)]
    return {"title": s(raw.get("title"), 240) or "Untitled SOP", "task": s(raw.get("task"), 160),
            "purpose": s(raw.get("purpose"), 4000), "system": system[:80], "asset_class": asset_class[:120],
            "steps": steps, "safety": [s(x, 300) for x in (raw.get("safety") or [])[:50] if s(x, 300)],
            "tools": [s(x, 300) for x in (raw.get("tools") or [])[:50] if s(x, 300)],
            "refs": [], "source_note": s(raw.get("source_note"), 400)}


@router.post("/draft-from-photo")
async def draft_from_photo(request: Request, text: str = Form(""), system: str = Form(""),
                           asset_class: str = Form(""), photo: UploadFile | None = None,
                           user=Depends(current_writer)):
    """Photo of a manual page and/or spoken steps → an SOP draft for the editor.
    Writes nothing. No AI or the service busy → 200 with draft=None and a note,
    so the editor opens blank and the person writes it by hand."""
    text, system, asset_class = text.strip()[:4000], system.strip(), asset_class.strip()
    held = None
    if photo is not None and photo.filename:
        if photo.content_type not in PHOTO_MIME:
            raise HTTPException(422, "photo must be JPEG, PNG or WebP")
        data = await photo.read()
        if len(data) > PHOTO_MAX:
            raise HTTPException(413, "photo too large — retake at a lower resolution")
        held = (data, photo.content_type) if data else None
    if not held and len(text) < 10:
        raise HTTPException(422, "add a photo of the manual page or say the steps")
    manual = lambda why: {"draft": None, "model": None, "note": why}
    if not ai._enabled() or not ai.gemini_on():
        return manual("AI drafting is not on for this deployment — write the SOP by hand.")
    ip = request.headers.get("cf-connecting-ip") or (request.client.host if request.client else "?")
    try:
        ai._throttle(ip)
    except HTTPException as e:
        return manual(e.detail)
    prompt = DRAFT_PROMPT.format(system=system or "(not given)", asset_class=asset_class or "(not given)",
                                 text=text or "(none — read the photo)")
    try:
        raw = _draft_call(prompt, held)
    except (urllib.error.URLError, TimeoutError, KeyError, ValueError, IndexError):
        return manual("The AI service is busy — try again, or write the SOP by hand.")
    d = _clean_draft(raw if isinstance(raw, dict) else {}, system, asset_class)
    if not d["steps"]:
        return manual("Could not read steps from that — try a clearer photo, or write it by hand.")
    return {"draft": d, "model": ai._model(), "note": d["source_note"] or None}


@router.post("/from-checksheet/{fid}", status_code=201)
def from_checksheet(fid: int, db: Session = Depends(get_db), user=Depends(current_writer)):
    """Draft an SOP from a checksheet format (its items in order, safety, tools,
    manuals of the same system) and link it when the format has none. Returns
    the existing SOP when this format's generated SOP is already there."""
    f = db.get(ChecksheetFormat, fid)
    if not f or not in_scope(f, user):
        raise HTTPException(404, "checksheet format not found")
    if f.sop_slug:
        cur = db.scalar(select(Sop).where(Sop.slug == f.sop_slug, Sop.status != "archived").order_by(Sop.version.desc()))
        if cur:
            raise HTTPException(409, f"this checksheet already follows {cur.number or cur.title}")
    s = sop_gen.create(db, f, actor=user.username)
    db.commit(); db.refresh(s)
    return _out(s, db, user, full=True)


@router.put("/{sid}")
def edit_sop(sid: int, body: SopIn, db: Session = Depends(get_db), user=Depends(current_writer)):
    """Edit a draft in place; editing a published SOP forks a new draft version."""
    s = _get(db, sid, user)
    if s.status == "archived":
        raise HTTPException(409, "an archived version cannot be edited — edit the current one")
    if s.status == "draft":
        _fill(s, body)
        audit(db, "sop", s.id, "edited", detail=f"{s.title} v{s.version}", actor=user.username)
        db.commit(); db.refresh(s)
        return _out(s, db, user, full=True)
    pending = db.scalar(select(Sop).where(Sop.slug == s.slug, Sop.status == "draft"))
    if pending:
        raise HTTPException(409, f"v{pending.version} is already a draft of this SOP — edit that one")
    latest = max(x.version for x in db.scalars(select(Sop).where(Sop.slug == s.slug)))
    ns = Sop(slug=s.slug, version=latest + 1, status="draft", supersedes_id=s.id,
             line_id=s.line_id, created_by=user.username)
    _fill(ns, body)
    db.add(ns); db.flush()
    audit(db, "sop", ns.id, "revised", detail=f"{ns.title} v{ns.version} (supersedes v{s.version})", actor=user.username)
    db.commit(); db.refresh(ns)
    return _out(ns, db, user, full=True)


@router.post("/{sid}/approve")
def approve_sop(sid: int, body: ApproveIn | None = None, db: Session = Depends(get_db), user=Depends(_approver)):
    s = _get(db, sid, user)
    if s.status != "draft":
        raise HTTPException(409, f"only a draft can be approved (this one is {s.status})")
    if not _j(s.steps_json):
        raise HTTPException(422, "an SOP needs at least one step before approval")
    for old in db.scalars(select(Sop).where(Sop.slug == s.slug, Sop.status == "published", Sop.id != s.id)):
        old.status = "archived"
        audit(db, "sop", old.id, "archived", detail=f"superseded by v{s.version}", actor=user.username)
    s.status = "published"
    s.approved_by, s.approved_at = user.username, datetime.utcnow()
    s.effective_date = (body.effective_date if body else None) or date.today()
    audit(db, "sop", s.id, "approved", detail=f"{s.title} v{s.version} effective {s.effective_date}", actor=user.username)
    db.commit(); db.refresh(s)
    return _out(s, db, user, full=True)


@router.delete("/{sid}")
def delete_sop(sid: int, db: Session = Depends(get_db), user=Depends(current_writer)):
    """A draft is deleted; a published SOP is withdrawn (archived, kept on record)."""
    s = _get(db, sid, user)
    if s.status == "draft":
        audit(db, "sop", s.id, "deleted", detail=f"{s.title} v{s.version} draft", actor=user.username)
        db.delete(s)
    else:
        s.status = "archived"
        audit(db, "sop", s.id, "withdrawn", detail=f"{s.title} v{s.version}", actor=user.username)
    db.commit()
    return {"ok": True, "id": sid}


@router.put("/{sid}/checksheets")
def link_checksheets(sid: int, body: LinkIn, db: Session = Depends(get_db), user=Depends(current_writer)):
    """Set which checksheet formats follow this SOP (checksheet_formats.sop_slug).
    A link is reference metadata, not format content, so it does not fork a new
    format version; it is audited on both sides."""
    s = _get(db, sid, user)
    want = set(body.format_ids)
    q = scoped(select(ChecksheetFormat).where((ChecksheetFormat.sop_slug == s.slug) | (ChecksheetFormat.id.in_(want or {0}))),
               ChecksheetFormat, user)
    for f in db.scalars(q):
        if f.id in want and f.sop_slug != s.slug:
            f.sop_slug = s.slug
            audit(db, "checksheet_format", f.id, "sop linked", detail=s.slug, actor=user.username)
        elif f.id not in want and f.sop_slug == s.slug:
            f.sop_slug = None
            audit(db, "checksheet_format", f.id, "sop unlinked", detail=s.slug, actor=user.username)
    audit(db, "sop", s.id, "checksheets linked", detail=",".join(map(str, sorted(want))) or "none", actor=user.username)
    db.commit()
    return _formats(db, s, user)


# ---- print -----------------------------------------------------------------

def render_print(d: dict, embed: bool = False, autoprint: bool = False) -> str:
    e = lambda v: escape(str(v)) if v not in (None, "") else "—"  # noqa: E731
    org = escape(os.environ.get("AMPS_ORG", "").strip())
    steps = "".join(
        f"<tr><td class=n>{i}</td><td>{escape(st.get('text', ''))}"
        f"{'<div class=note>' + escape(st['note']) + '</div>' if st.get('note') else ''}</td>"
        f"<td class=tick></td><td class=ini></td></tr>"
        for i, st in enumerate(d["steps"], 1))
    li = lambda xs: "".join(f"<li>{escape(str(x))}</li>" for x in xs) or "<li>—</li>"  # noqa: E731
    refs = "".join(f"<li><b>{escape(r.get('kind', '').title())}</b> {escape(r.get('label') or r.get('id') or '')}</li>"
                   for r in d.get("refs") or []) or "<li>—</li>"
    cs = "".join(f"<li>{escape(c['label'])} <span class=mut>{escape(c['title'])}</span></li>" for c in d.get("checksheets") or [])
    draft = d["status"] != "published"
    paras = [p.strip() for p in (d.get("purpose") or "").split("\n\n") if p.strip()]
    purpose = "".join(f"<p style='margin:0 0 4px'>{escape(p)}</p>" for p in paras if not p.lower().startswith("scope:"))
    scope = "".join(f"<p style='margin:0 0 4px'>{escape(p.split(':', 1)[1].strip())}</p>"
                    for p in paras if p.lower().startswith("scope:"))
    records = "".join(f"<li>Checksheet “{escape(c['label'])}” v{escape(str(c.get('version') or 1))} — filled and signed for each job</li>"
                      for c in d.get("checksheets") or []) or "<li>The checksheet for this task — filled and signed for each job</li>"
    records += "<li>Permit-to-work / possession record</li><li>Defect (fault log / job card) for every Not OK item</li>"
    bar = "" if embed else ('<div class="bar"><button type="button" onclick="print()">Print</button>'
                            f'<a class="btn" href="pdf" download>Download PDF</a>'
                            '<button type="button" onclick="history.length > 1 ? history.back() : close()">Back</button></div>')
    auto = "<script>addEventListener('load', () => setTimeout(() => print(), 250))</script>" if autoprint else ""
    return f"""<!doctype html><html lang="en"><head><meta charset="utf-8">
<title>{e(d.get('number') or 'SOP')} · {e(d['title'])}</title>
<meta name="viewport" content="width=device-width, initial-scale=1">
<style>
:root {{ color-scheme: light; }}
* {{ box-sizing: border-box; }}
body {{ margin: 0; background: #eef0f3; color: #15181d; font: 13px/1.45 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; }}
.sheet {{ width: 210mm; max-width: 100%; min-height: 297mm; margin: 16px auto; background: #fff; padding: 14mm 14mm 12mm; box-shadow: 0 1px 6px rgba(0,0,0,.12); position: relative; box-sizing: border-box; }}
.bar {{ display: flex; gap: 8px; justify-content: center; margin: 12px auto 0; }}
.bar button, .bar .btn {{ color: inherit; text-decoration: none; font: inherit; padding: 6px 14px; border: 1px solid #b7bcc6; background: #fff; border-radius: 6px; cursor: pointer; }}
h1 {{ font-size: 18px; margin: 2px 0 0; }}
.org {{ font-size: 11px; letter-spacing: .08em; text-transform: uppercase; color: #5b6270; }}
table {{ width: 100%; border-collapse: collapse; }}
.hd td {{ border: 1px solid #9aa1ad; padding: 4px 6px; vertical-align: top; font-size: 12px; }}
.hd td b {{ display: block; font-size: 10px; text-transform: uppercase; letter-spacing: .05em; color: #5b6270; font-weight: 600; }}
h2 {{ font-size: 12px; text-transform: uppercase; letter-spacing: .06em; margin: 14px 0 5px; color: #2a3240; }}
.safety {{ border: 2px solid #b4231a; border-radius: 4px; padding: 6px 10px; background: #fff6f5; }}
.safety h2 {{ color: #b4231a; margin-top: 2px; }}
.two {{ display: grid; grid-template-columns: 1fr 1fr; gap: 0 18px; }}
ul {{ margin: 0; padding-left: 18px; }}
.steps th, .steps td {{ border: 1px solid #9aa1ad; padding: 5px 6px; text-align: left; vertical-align: top; }}
.steps th {{ background: #f1f3f6; font-size: 11px; }}
.steps .n {{ width: 30px; text-align: center; font-weight: 700; }}
.steps .tick {{ width: 46px; }} .steps .ini {{ width: 70px; }}
.note {{ font-size: 11.5px; color: #8a4b00; margin-top: 2px; }}
.mut {{ color: #5b6270; }}
.sign td {{ border: 1px solid #9aa1ad; padding: 18px 6px 4px; font-size: 11px; color: #5b6270; width: 33%; }}
.wm {{ position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; font-size: 96px; font-weight: 800; color: rgba(180,35,26,.08); transform: rotate(-24deg); pointer-events: none; }}
@media print {{ body {{ background: #fff; }} .bar {{ display: none; }} .sheet {{ margin: 0; box-shadow: none; width: auto; min-height: 0; padding: 0; }} @page {{ size: A4; margin: 12mm; }} .steps tr {{ break-inside: avoid; }} }}
@media (max-width: 640px) {{ .sheet {{ padding: 16px; margin: 0; min-height: 0; }} .two {{ grid-template-columns: 1fr; }} }}
</style></head><body>
{bar}
<div class="sheet">{'<div class=wm>DRAFT</div>' if draft else ''}
<div class="org">{org + ' · ' if org else ''}Standard Operating Procedure</div>
<h1>{e(d['title'])}</h1>
<table class="hd" style="margin-top:8px"><tr>
<td><b>SOP no.</b>{e(d.get('number'))}</td><td><b>Version</b>v{e(d['version'])}{' · DRAFT' if draft else ''}</td>
<td><b>Effective</b>{e(d.get('effective_date')) if not draft else 'Draft · pending in-charge approval'}</td><td><b>Approved by</b>{e(d.get('approved_by'))}</td></tr>
<tr><td><b>System</b>{e(d.get('system'))}</td><td><b>Asset class</b>{e(d.get('asset_class'))}</td>
<td colspan="2"><b>Task</b>{e(d.get('task'))}</td></tr></table>
{f"<h2>Purpose</h2>{purpose}" if purpose else ''}
{f"<h2>Scope</h2>{scope}" if scope else ''}
<div class="safety" style="margin-top:12px"><h2>Safety &amp; PPE</h2><ul>{li(d['safety'])}</ul></div>
<div class="two"><div><h2>Tools &amp; materials</h2><ul>{li(d['tools'])}</ul></div>
<div><h2>References</h2><ul>{refs}</ul></div></div>
<h2>Procedure</h2>
<table class="steps"><thead><tr><th class=n>#</th><th>Step</th><th class=tick>Done ✓</th><th class=ini>Initials</th></tr></thead>
<tbody>{steps or '<tr><td colspan=4 class=mut>No steps yet.</td></tr>'}</tbody></table>
<h2>Records</h2><ul>{records}</ul>
{f"<h2>Checksheets that follow this SOP</h2><ul>{cs}</ul>" if cs else ''}
<h2>Sign-off</h2>
<table class="sign"><tr><td>Carried out by (name, sign)</td><td>Supervised by</td><td>Date / time</td></tr></table>
<p class="mut" style="font-size:10.5px;margin-top:10px">{e(d.get('number'))} v{e(d['version'])} · printed from AMPS. A printed copy is uncontrolled: check the version before use.</p>
</div>{auto}</body></html>"""
